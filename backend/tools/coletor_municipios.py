"""Coleta o resultado de cada municipio, da divulgacao do TSE.

A apuracao que o painel acompanha para em UF. O arquivo por municipio existe
e e publicado no mesmo lugar, mas sao ~5.570 por turno contra 30 da coleta
principal -- numero que nao cabe num ciclo de 25 segundos e que nao faz
sentido repetir: depois de totalizado, o municipio nao muda mais.

Por isso esta ferramenta faz **uma passada**, e nao um laco. Ela e rodada
quando a apuracao termina, nao durante.

## O codigo do IBGE

A malha do IBGE e desenhada com o codigo dele; o TSE usa codigo proprio. O elo
e o campo `cdi` da configuracao de municipios do TSE, lido aqui e gravado
junto do resultado. Sem ele a tela tem o numero e nao tem onde pinta-lo.

## Sobre 404

A lista de municipios vem da configuracao do proprio TSE, nao de palpite. Um
municipio sem arquivo gerado devolve 404, que e contado e nao repetido em
rajada -- o `TseFetcher` aplica a espera que a documentacao do TSE pede.

## Uso

    ./.venv/bin/python tools/coletor_municipios.py --eleicao 6258 --turno 2
    ./.venv/bin/python tools/coletor_municipios.py --eleicao 6258 --turno 2 --ufs sp,rj
"""
from __future__ import annotations

import argparse
import asyncio
import json
import logging
from datetime import datetime
from decimal import Decimal

import httpx
from sqlalchemy.dialects.postgresql import insert

from painel.collector.fetcher import TseFetcher
from painel.collector.sources.tse import TseSource, get_profile
from painel.config import get_settings
from painel.db.models import MunicipioResultado
from painel.db.session import session_scope

logger = logging.getLogger("coletor_municipios")

#: Municipios gravados por transacao. Lotes grandes seguram a transacao aberta
#: por minutos; pequenos multiplicam commit. 200 e o meio-termo que mantem o
#: progresso visivel no log sem transacao longa.
LOTE = 200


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


async def lista_de_municipios(fetcher, source, eleicao: int, ufs: set[str] | None):
    """(uf, codigo_tse, codigo_ibge, nome) da configuracao do proprio TSE."""
    r = await fetcher.fetch(source.municipios_config_url(eleicao))
    if r.body is None:
        raise RuntimeError("configuracao de municipios indisponivel")
    dados = json.loads(r.body.decode("utf-8"))
    saida = []
    for abr in dados.get("abr") or []:
        uf = str(abr.get("cd", "")).lower()
        # O exterior tem coletor proprio e nao tem geometria na malha do IBGE.
        if uf == "zz" or (ufs and uf not in ufs):
            continue
        for m in abr.get("mu") or []:
            saida.append(
                (uf, str(m["cd"]), str(m.get("cdi") or ""), str(m.get("nm") or m["cd"]))
            )
    return saida


def gravar(sessao, valores: list[dict]) -> None:
    stmt = insert(MunicipioResultado).values(valores)
    sessao.execute(
        stmt.on_conflict_do_update(
            constraint="uq_municipio_resultado",
            set_={
                c: stmt.excluded[c]
                for c in (
                    "codigo_ibge", "nome", "secoes_totais", "secoes_totalizadas",
                    "pct_secoes_totalizadas", "eleitorado", "comparecimento",
                    "votos_validos", "votos_brancos", "votos_nulos",
                    "por_candidato", "origem", "totalizado_em", "coletado_em",
                )
            },
        )
    )


async def executar(eleicao: int, turno: int, cargo: int, ufs: set[str] | None) -> dict:
    settings = get_settings()
    source = TseSource(profile=get_profile(settings.tse_profile),
                       ciclo=settings.tse_ciclo)
    contagem = {"ok": 0, "sem_arquivo": 0, "falha": 0}

    async with httpx.AsyncClient(timeout=25.0) as client:
        fetcher = TseFetcher(client, max_rps=settings.tse_max_rps)
        municipios = await lista_de_municipios(fetcher, source, eleicao, ufs)
        logger.info("municipios a coletar: %d", len(municipios))

        lote: list[dict] = []
        for i, (uf, codigo, ibge, nome) in enumerate(municipios, 1):
            r = await fetcher.fetch(
                source.unificado_url(eleicao, cargo, uf, int(codigo))
            )
            if r.body is None:
                contagem["sem_arquivo" if r.status.value in {"not_yet", "not_found"}
                         else "falha"] += 1
                continue
            corpo = json.loads(r.body.decode("utf-8"))
            lote.append(
                dict(
                    eleicao=eleicao, turno=turno, cargo=cargo,
                    uf=uf.upper(), codigo=codigo, codigo_ibge=ibge, nome=nome,
                    secoes_totais=_int(corpo, "s", "ts"),
                    secoes_totalizadas=_int(corpo, "s", "st"),
                    pct_secoes_totalizadas=_dec((corpo.get("s") or {}).get("pst")),
                    eleitorado=_int(corpo, "e", "te"),
                    comparecimento=_int(corpo, "e", "c"),
                    votos_validos=_int(corpo, "v", "vv"),
                    votos_brancos=_int(corpo, "v", "vb"),
                    votos_nulos=_int(corpo, "v", "tvn"),
                    por_candidato=_candidatos(corpo),
                    origem="divulgacao",
                    totalizado_em=_instante(corpo.get("dt"), corpo.get("ht")),
                    coletado_em=datetime.now(),
                )
            )
            contagem["ok"] += 1
            if len(lote) >= LOTE:
                with session_scope() as s:
                    gravar(s, lote)
                logger.info("%d/%d gravados", i, len(municipios))
                lote = []
        if lote:
            with session_scope() as s:
                gravar(s, lote)
    return contagem


def main() -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
    )
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--eleicao", type=int, required=True)
    p.add_argument("--turno", type=int, required=True)
    p.add_argument("--cargo", type=int, default=1)
    p.add_argument("--ufs", default="")
    args = p.parse_args()
    ufs = {u.strip().lower() for u in args.ufs.split(",") if u.strip()} or None
    r = asyncio.run(executar(args.eleicao, args.turno, args.cargo, ufs))
    logger.info("concluido: %s", r)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
