"""Servidor local que simula a divulgacao do TSE para o ensaio de carga.

**Serve dado sintetico.** Todo payload sai com `f="e"`, e o collector recusa
payload cujo flag nao corresponda ao perfil, entao e impossivel um ensaio
contaminar a coleta oficial por engano.

Reproduz a progressao da totalizacao a partir dos payloads finais do 1o turno
que ja preservamos em disco, avancando de 0 a 100% ao longo de uma duracao
configuravel. Suporta ETag, para que o caminho de GET condicional do fetcher
seja exercitado como em producao.

Uso:

    ./.venv/bin/python tools/ensaio_server.py \
        --payloads ~/pe2026/var/raw/oficial/6257 \
        --config  tests/fixtures/tse/ele-c.json \
        --duracao 3600 --porta 8099
"""
from __future__ import annotations

import argparse
import hashlib
import json
import time
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Response

from painel.ensaio.progressao import FLAG_ENSAIO, progredir

AMBIENTE = "ensaio2026"

app = FastAPI(title="Ensaio - divulgacao simulada", docs_url=None, redoc_url=None)

_estado: dict = {"finais": {}, "config": {}, "inicio": 0.0, "duracao": 3600.0}


def carregar(payloads: Path, config: Path) -> None:
    """Indexa os payloads finais por abrangencia e tipo."""
    finais: dict[tuple[str, str], dict] = {}
    for arquivo in sorted(payloads.rglob("*.json")):
        partes = arquivo.name.split("-")
        if len(partes) < 2:
            continue
        abrangencia, tipo = partes[0], partes[1]
        finais[(abrangencia, tipo)] = json.loads(arquivo.read_text(encoding="utf-8"))

    if not finais:
        raise SystemExit(f"nenhum payload encontrado em {payloads}")

    bruto = json.loads(config.read_text(encoding="utf-8"))
    bruto["f"] = FLAG_ENSAIO

    _estado["finais"] = finais
    _estado["config"] = bruto
    _estado["inicio"] = time.monotonic()
    print(f"carregados {len(finais)} payloads de {payloads}")


#: Janela da apuracao simulada. O ensaio comprime estas horas na sua duracao
#: real, para que os payloads tenham horarios de totalizacao que progridem.
INICIO_SIMULADO = datetime(2026, 10, 25, 17, 0, 0)
JANELA_SIMULADA = timedelta(hours=6)


#: Ancora do relogio ciclico: 2026-10-08T00:00:00Z, em segundos Unix.
#:
#: Fixa no codigo de proposito. Derivar o ciclo do instante em que o processo
#: subiu faria cada reinicio recomecar do ciclo zero, e os snapshots do ensaio
#: novo cairiam exatamente sobre os horarios simulados do anterior --
#: intercalados na mesma serie temporal, sem como separar um do outro.
#:
#: Perto da data de uso, e nao no inicio do ano, porque o numero do ciclo entra
#: na data simulada: com ancora em janeiro o indice ja passava de 6700 e a
#: apuracao sintetica aparecia datada em 2045.
EPOCA_CICLO = 1_791_417_600


def fase_atual() -> tuple[int, Decimal]:
    """Ciclo em curso e a fracao ja percorrida dele.

    O ensaio e ciclico: ao chegar em 100% recomeca, em vez de ficar parado no
    fim. Antes `fracao_atual` saturava em 1 e o painel exibia 100% congelado
    para sempre -- inutil tanto para demonstrar a tela quanto para exercitar o
    pipeline, que e a razao de o ensaio existir.

    Derivado do relogio de parede, nao de `time.monotonic()`: assim a fase e
    funcao pura do horario e sobrevive a reinicio do processo sem repetir
    ciclo.
    """
    decorrido = time.time() - EPOCA_CICLO
    duracao = Decimal(_estado["duracao"])
    ciclo = int(decorrido // _estado["duracao"])
    fracao = (Decimal(decorrido) % duracao) / duracao
    return ciclo, min(Decimal(1), max(Decimal(0), fracao)).quantize(Decimal("0.0001"))


def fracao_atual() -> Decimal:
    return fase_atual()[1]


def instante_simulado() -> datetime:
    """Relogio da apuracao sintetica, proporcional ao avanco do ensaio.

    Cada ciclo ganha um dia simulado proprio, de modo que o horario de
    totalizacao sempre cresce. Sem isso, dois ciclos produziriam o mesmo
    intervalo de horarios e suas series ficariam embaralhadas no banco.
    """
    ciclo, fracao = fase_atual()
    return (
        INICIO_SIMULADO
        + timedelta(days=ciclo)
        + JANELA_SIMULADA * float(fracao)
    )


def _semente(uf: str) -> int:
    """Valor estavel por abrangencia, para que cada ensaio seja reproduzivel."""
    return int(hashlib.sha256(uf.encode("utf-8")).hexdigest()[:8], 16)


def ritmo(uf: str) -> Decimal:
    """Velocidade relativa de totalizacao da abrangencia.

    UFs reais nao totalizam juntas: as menores fecham antes, as maiores
    arrastam. Sem essa variacao o ensaio mostraria todos os estados com o
    mesmo percentual, e nao exercitaria mapa nem tabela por UF.
    """
    if uf == "br":
        return Decimal(1)
    return Decimal(70 + _semente(uf) % 61) / Decimal(100)


def vies(uf: str) -> Decimal:
    """Deslocamento sintetico entre os dois primeiros colocados.

    Imita a ordem de chegada das regioes, causa benigna mais comum de variacao
    brusca durante a apuracao.
    """
    # Faixa larga de proposito. Numa apuracao real os primeiros boletins vem de
    # regioes que nao representam o pais, e o placar so converge perto do fim.
    # Com vies pequeno os percentuais ficam praticamente colados no resultado
    # final desde o primeiro ciclo, e o ensaio nao exercita grafico de evolucao,
    # virada de lideranca nem a futura camada estatistica.
    bruto = _semente("brasil" if uf == "br" else uf) % 41 - 20
    # Nunca zero: vies nulo faria o sintetico coincidir com o oficial.
    if abs(bruto) < 6:
        bruto = 12 if bruto >= 0 else -12
    return Decimal(bruto) / Decimal(100)


def _responder(corpo: dict, request: Request) -> Response:
    """Serializa com ETag e honra If-None-Match, como a CDN do TSE."""
    texto = json.dumps(corpo, ensure_ascii=False, separators=(",", ":"))
    etag = '"' + hashlib.sha256(texto.encode("utf-8")).hexdigest()[:32] + '"'

    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers={"ETag": etag})

    return Response(
        content=texto,
        media_type="application/json",
        headers={"ETag": etag, "Cache-Control": "no-cache"},
    )


@app.get("/" + AMBIENTE + "/comum/config/ele-c.json")
async def ele_config(request: Request) -> Response:
    return _responder(_estado["config"], request)


@app.get("/" + AMBIENTE + "/{ciclo}/{eleicao}/dados/{uf}/{arquivo}")
async def dados(
    ciclo: str, eleicao: str, uf: str, arquivo: str, request: Request
) -> Response:
    tipo = "u" if arquivo.endswith("-u.json") else "ab"
    final = _estado["finais"].get((uf, tipo))
    if final is None:
        # Mesma resposta da CDN do TSE para arquivo ainda nao gerado.
        raise HTTPException(status_code=404, detail="arquivo nao gerado")

    if tipo != "u":
        corpo = dict(final, f=FLAG_ENSAIO)
    else:
        avanco = min(Decimal(1), fracao_atual() * ritmo(uf))
        corpo = progredir(
            final,
            avanco,
            instante=instante_simulado(),
            vies=vies(uf),
        )
    return _responder(corpo, request)


@app.get("/estado")
async def estado() -> dict:
    """Introspeccao do ensaio, para acompanhar o avanco."""
    ciclo, fracao = fase_atual()
    return {
        "ciclo": ciclo,
        "fracao": str(fracao),
        "instante_simulado": instante_simulado().isoformat(),
        "no_ar_s": round(time.monotonic() - _estado["inicio"], 1),
        "duracao_s": _estado["duracao"],
        "payloads": len(_estado["finais"]),
    }


def main() -> None:
    import uvicorn

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--payloads", type=Path, required=True)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--duracao", type=float, default=3600.0)
    parser.add_argument("--porta", type=int, default=8099)
    args = parser.parse_args()

    _estado["duracao"] = args.duracao
    carregar(args.payloads.expanduser(), args.config.expanduser())
    ciclo, fracao = fase_atual()
    print(f"ciclo de 0 a 100% em {args.duracao:.0f}s, reiniciando em seguida")
    print(f"entrando no ciclo {ciclo} em {fracao:.2%} ({instante_simulado():%d/%m %H:%M})")

    uvicorn.run(app, host="127.0.0.1", port=args.porta, log_level="warning")


if __name__ == "__main__":
    main()
