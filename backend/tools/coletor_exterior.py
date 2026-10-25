"""Coletor do exterior: uma leitura por cidade, em processo separado.

O TSE publica o voto de fora do país na abrangência `zz`. Dentro dela cada
cidade é um "município" — 186 em 2026 —, e cada uma tem arquivo próprio.

## Por que processo separado, e não mais alvos no collector principal

São 186 arquivos por ciclo contra 30 da coleta principal. Juntos, uma
lentidão ou uma falha no exterior atrasaria o nacional e as UFs, que é a
leitura que não pode parar na noite da apuração. Separado, o pior caso é o
recorte por país ficar desatualizado enquanto o placar segue.

Por isso também o intervalo é maior: o exterior é 0,3% do eleitorado e
termina cedo. Ler a cada 25 segundos, como o nacional, seria gastar
requisição onde quase nada muda.

## Sobre 404

A lista de cidades vem do arquivo de configuração de municípios do próprio
TSE, não de palpite. Ainda assim uma cidade pode não ter arquivo gerado
antes da primeira totalização: 404 aqui é esperado, é contado e **não** é
repetido em rajada — o `TseFetcher` já aplica a espera que a documentação do
TSE pede, e um 404 numa cidade não interrompe as outras.

## Uso

    ./.venv/bin/python tools/coletor_exterior.py              # loop
    ./.venv/bin/python tools/coletor_exterior.py --ciclos 1   # uma passada
"""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import logging
from datetime import datetime
from decimal import Decimal

import httpx
from sqlalchemy.dialects.postgresql import insert

from painel.collector.fetcher import TseFetcher
from painel.collector.sources.tse import TseSource, get_profile
from painel.config import get_settings
from painel.db.models import PaisResultado
from painel.db.session import session_scope

logger = logging.getLogger("coletor_exterior")

#: Intervalo entre passadas. Maior que o do nacional de propósito: ver o
#: cabeçalho sobre por que o exterior não precisa de 25 segundos.
INTERVALO_PADRAO_S = 90.0


def _int(corpo: dict, grupo: str, chave: str) -> int:
    try:
        return int((corpo.get(grupo) or {}).get(chave) or 0)
    except (TypeError, ValueError):
        return 0


def _dec(valor) -> Decimal:
    try:
        return Decimal(str(valor or "0").replace(",", "."))
    except Exception:
        return Decimal(0)


def _instante(data: str | None, hora: str | None) -> datetime | None:
    """`dt`/`ht` do TSE. Vazio enquanto nada foi totalizado."""
    if not data or not hora or not data.strip() or not hora.strip():
        return None
    try:
        return datetime.strptime(f"{data.strip()} {hora.strip()}", "%d/%m/%Y %H:%M:%S")
    except ValueError:
        return None


def _candidatos(corpo: dict) -> dict[str, int]:
    return {
        str(c.get("n") or ""): int(c.get("vap") or 0)
        for carg in corpo.get("carg") or []
        for agr in carg.get("agr") or []
        for par in agr.get("par") or []
        for c in par.get("cand") or []
    }


async def cidades(fetcher: TseFetcher, source: TseSource, eleicao: int):
    """Lista de cidades do exterior, do arquivo de configuração do TSE."""
    r = await fetcher.fetch(source.municipios_config_url(eleicao))
    if r.body is None:
        raise RuntimeError("configuração de municípios indisponível")
    dados = json.loads(r.body.decode("utf-8"))
    zz = next(
        (a for a in dados.get("abr") or [] if str(a.get("cd", "")).lower() == "zz"),
        None,
    )
    if zz is None:
        raise RuntimeError("abrangência zz ausente na configuração de municípios")
    return [(str(m["cd"]), str(m.get("nm") or m["cd"])) for m in zz.get("mu") or []]


def gravar(sessao, eleicao: int, turno: int, cargo: int, codigo: str, nome: str,
           corpo: dict, sha: str) -> None:
    """Upsert: a última leitura de cada cidade substitui a anterior."""
    valores = dict(
        eleicao=eleicao,
        turno=turno,
        cargo=cargo,
        codigo=codigo,
        nome=nome,
        secoes_totais=_int(corpo, "s", "ts"),
        secoes_totalizadas=_int(corpo, "s", "st"),
        pct_secoes_totalizadas=_dec((corpo.get("s") or {}).get("pst")),
        eleitorado=_int(corpo, "e", "te"),
        comparecimento=_int(corpo, "e", "c"),
        total_votos=_int(corpo, "v", "tv"),
        votos_validos=_int(corpo, "v", "vv"),
        votos_brancos=_int(corpo, "v", "vb"),
        votos_nulos=_int(corpo, "v", "tvn"),
        por_candidato=_candidatos(corpo),
        totalizado_em=_instante(corpo.get("dt"), corpo.get("ht")),
        payload_sha256=sha,
        coletado_em=datetime.now(),
    )
    stmt = insert(PaisResultado).values(**valores)
    sessao.execute(
        stmt.on_conflict_do_update(
            constraint="uq_pais_resultado",
            set_={k: v for k, v in valores.items()
                  if k not in ("eleicao", "turno", "cargo", "codigo")},
        )
    )


async def uma_passada(fetcher, source, settings, eleicao: int, turno: int) -> dict:
    lista = await cidades(fetcher, source, eleicao)
    contagem = {"ok": 0, "sem_arquivo": 0, "falha": 0, "cidades": len(lista)}

    with session_scope() as sessao:
        for codigo, nome in lista:
            url = source.unificado_url(eleicao, settings.tse_cargo, "zz", int(codigo))
            r = await fetcher.fetch(url)
            if r.body is None:
                # 404 antes da primeira totalização é esperado.
                chave = "sem_arquivo" if r.status.value in {"not_yet", "not_found"} else "falha"
                contagem[chave] += 1
                continue
            sha = hashlib.sha256(r.body).hexdigest()
            gravar(sessao, eleicao, turno, settings.tse_cargo, codigo, nome,
                   json.loads(r.body.decode("utf-8")), sha)
            contagem["ok"] += 1
    return contagem


async def executar(ciclos: int | None, intervalo: float) -> None:
    settings = get_settings()
    source = TseSource(profile=get_profile(settings.tse_profile),
                       ciclo=settings.tse_ciclo)
    turno = settings.turno_alvo()

    from painel.collector.runner import descobrir_eleicao

    async with httpx.AsyncClient(timeout=20.0) as client:
        fetcher = TseFetcher(client, max_rps=settings.tse_max_rps)
        eleicao = await descobrir_eleicao(fetcher, source, settings, turno=turno)
        logger.info("coletor do exterior: eleicao=%s turno=%s intervalo=%.0fs",
                    eleicao, turno, intervalo)

        feitos = 0
        while ciclos is None or feitos < ciclos:
            # O turno é relido a cada passada: a virada acontece por relógio,
            # e este processo não pode ficar no turno antigo porque subiu antes.
            novo_turno = settings.turno_alvo()
            if novo_turno != turno:
                turno = novo_turno
                eleicao = await descobrir_eleicao(fetcher, source, settings,
                                                  turno=turno)
                logger.info("virada: eleicao=%s turno=%s", eleicao, turno)
            try:
                r = await uma_passada(fetcher, source, settings, eleicao, turno)
                logger.info("passada concluida: %s", r)
            except Exception:
                logger.exception("passada falhou; tentando de novo no proximo ciclo")
            feitos += 1
            if ciclos is None or feitos < ciclos:
                await asyncio.sleep(intervalo)


def main() -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
    )
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--ciclos", type=int, default=None)
    p.add_argument("--intervalo", type=float, default=INTERVALO_PADRAO_S)
    args = p.parse_args()
    asyncio.run(executar(args.ciclos, args.intervalo))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
