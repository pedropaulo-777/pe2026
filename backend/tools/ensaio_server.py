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
import copy
import hashlib
import json
import os
import time
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Response

from painel.ensaio.cenario import avanco_da_uf, expoente_do_candidato
from painel.ensaio.progressao import FLAG_ENSAIO, pct_tse, progredir
from painel.ensaio.resultado import ResultadoAlvo, alvo_natural, aplicar

AMBIENTE = "ensaio2026"

app = FastAPI(title="Ensaio - divulgacao simulada", docs_url=None, redoc_url=None)

_estado: dict = {"finais": {}, "config": {}, "inicio": 0.0, "duracao": 3600.0}


#: Valores de `--resultado` que DESLIGAM a transformacao.
#:
#: Sem isto nao haveria como pedir o 1o turno cru, ja que a ausencia da opcao
#: passou a significar "2o turno natural".
PRIMEIRO_TURNO = {"primeiro-turno", "1t", "original"}


def carregar(
    payloads: Path,
    config: Path,
    alvo: ResultadoAlvo | None = None,
    primeiro_turno: bool = False,
) -> None:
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

    # O ensaio existe para ensaiar o 2o TURNO: e o pleito que ainda vai
    # acontecer, e o unico cujo comportamento ninguem viu. Por isso o padrao
    # transforma o cenario em dois candidatos, e replicar o 1o turno cru
    # passou a ser o caso excepcional, pedido explicitamente.
    #
    # Sem alvo escolhido, o alvo sai do proprio dado: a disputa entre os dois
    # primeiros colocados, na forca que tiveram. Nenhum numero inventado, e
    # um placar apertado -- que e o caso dificil de ensaiar.
    if not primeiro_turno:
        if alvo is None:
            alvo = alvo_natural(finais)
            print(f"cenario de 2o turno derivado do proprio 1o turno")
        # Antes de qualquer outra coisa derivar dos finais: porte, curvas e
        # progressao leem este dicionario, e todos devem ver o cenario ja
        # transformado.
        resultado = aplicar(finais, alvo)
        finais = resultado.finais
        print(
            f"RESULTADO ESCOLHIDO (sintetico): {resultado.numero} com "
            f"{resultado.percentual_obtido}% contra {resultado.adversario}; "
            f"deslocamento {resultado.deslocamento:+.3f} em log-odds, "
            f"{resultado.ufs_viradas} UFs trocam de lado"
        )

    _estado["finais"] = finais
    _estado["config"] = bruto
    _estado["inicio"] = time.monotonic()

    # Porte relativo de cada UF, pelo numero de secoes do proprio payload.
    # Define quando ela comeca a reportar e quao longa e a cauda dela. Vem do
    # dado, nao de tabela nossa, entao continua valendo se a malha mudar.
    secoes = {
        uf: int((corpo.get("s") or {}).get("ts") or 0)
        for (uf, tipo), corpo in finais.items()
        if tipo == "u" and uf != "br"
    }
    maior = max(secoes.values(), default=1) or 1
    _estado["porte"] = {uf: n / maior for uf, n in secoes.items()}
    _estado["ufs"] = sorted(secoes)
    print(f"carregados {len(finais)} payloads de {payloads}")
    print(f"{len(secoes)} UFs no cenario, maior com {maior} secoes")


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


def curvas_da_uf(uf: str, corpo: dict) -> dict[str, Decimal]:
    """Expoente de chegada de cada candidato daquela UF."""
    return {
        str(cand.get("n") or ""): expoente_do_candidato(uf, str(cand.get("n") or ""))
        for carg in corpo.get("carg") or []
        for agr in carg.get("agr") or []
        for par in agr.get("par") or []
        for cand in par.get("cand") or []
    }


def estado_da_uf(uf: str, fracao: Decimal) -> dict:
    """Payload sintetico da UF no instante atual do ensaio."""
    final = _estado["finais"][(uf, "u")]
    porte = _estado["porte"].get(uf, 0.5)
    return progredir(
        final,
        avanco_da_uf(uf, porte, fracao),
        instante=instante_simulado(),
        curvas=curvas_da_uf(uf, final),
    )


def _inteiro(corpo: dict, grupo: str, chave: str) -> int:
    return int((corpo.get(grupo) or {}).get(chave) or 0)


def nacional_somando_ufs(fracao: Decimal) -> dict:
    """Nacional como soma das UFs, e nao como escala propria.

    E daqui que vem a variacao do ensaio. Os payloads finais por UF sao os
    resultados REAIS do 1o turno, entao somar as que ja totalizaram reproduz a
    composicao regional do pais naquele instante: enquanto predominam as UFs
    que fecham cedo, o placar nacional reflete essas UFs, e ele se desloca
    conforme as grandes chegam. A oscilacao deixa de ser inventada e passa a
    ser consequencia da ordem de chegada.

    De quebra, a soma dos estados bate com o nacional em qualquer instante, o
    que faz o ensaio exercitar de verdade a conferencia de integridade do
    painel em vez de produzir divergencia sintetica o tempo todo.
    """
    base = copy.deepcopy(_estado["finais"][("br", "u")])
    base["f"] = FLAG_ENSAIO
    instante = instante_simulado()
    base["dt"] = base["dg"] = instante.strftime("%d/%m/%Y")
    base["ht"] = base["hg"] = instante.strftime("%H:%M:%S")

    estados = [estado_da_uf(uf, fracao) for uf in _estado["ufs"]]

    soma: dict[str, int] = {}
    for grupo, chaves in (
        ("s", ("ts", "st", "snt")),
        ("e", ("te", "est", "c", "a")),
        ("v", ("vvc", "vv", "vnom", "vb", "tvn", "vn", "tv")),
    ):
        for chave in chaves:
            soma[f"{grupo}.{chave}"] = sum(_inteiro(e, grupo, chave) for e in estados)

    por_candidato: dict[str, int] = {}
    for e in estados:
        for carg in e.get("carg") or []:
            for agr in carg.get("agr") or []:
                for par in agr.get("par") or []:
                    for cand in par.get("cand") or []:
                        numero = str(cand.get("n") or "")
                        por_candidato[numero] = por_candidato.get(numero, 0) + int(
                            cand.get("vap") or 0
                        )

    for grupo in ("s", "e", "v"):
        destino = base.setdefault(grupo, {})
        for chave, valor in soma.items():
            g, _, k = chave.partition(".")
            if g == grupo:
                destino[k] = str(valor)

    secoes = base["s"]
    total_secoes = int(secoes["ts"])
    secoes["pst"] = pct_tse(int(secoes["st"]), total_secoes)
    secoes["psnt"] = pct_tse(int(secoes["snt"]), total_secoes)

    eleitorado = base["e"]
    aptos = int(eleitorado["te"])
    eleitorado["pc"] = pct_tse(int(eleitorado["c"]), aptos)
    eleitorado["pa"] = pct_tse(int(eleitorado["a"]), aptos)

    votos = base["v"]
    total_votos = int(votos["tv"])
    validos = int(votos["vvc"])
    votos["pvvc"] = pct_tse(validos, total_votos)
    votos["pvb"] = pct_tse(int(votos["vb"]), total_votos)
    votos["ptvn"] = pct_tse(int(votos["tvn"]), total_votos)

    for carg in base.get("carg") or []:
        for agr in carg.get("agr") or []:
            for par in agr.get("par") or []:
                for cand in par.get("cand") or []:
                    numero = str(cand.get("n") or "")
                    v = por_candidato.get(numero, 0)
                    cand["vap"] = str(v)
                    cand["pvap"] = pct_tse(v, validos)

    final = fracao >= Decimal(1)
    base["and"] = "f" if final else "p"
    base["tf"] = "s" if final else "n"
    return base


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
    elif uf == "br":
        corpo = nacional_somando_ufs(fracao_atual())
    else:
        corpo = estado_da_uf(uf, fracao_atual())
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
    parser.add_argument(
        "--resultado",
        # Cai na variavel de ambiente quando a opcao nao vem na linha de
        # comando: na VM o ensaio roda por systemd, e assim trocar o cenario
        # e editar um arquivo de ambiente em vez da unidade.
        default=os.environ.get("ENSAIO_RESULTADO") or None,
        help=(
            "2o turno sintetico terminando no percentual dado, ex.: 22=63. "
            "Tambem lido de ENSAIO_RESULTADO. Sem isto, o 2o turno e derivado "
            "da disputa entre os dois primeiros do 1o turno. Use "
            "'primeiro-turno' para replicar o 1o turno cru, com todos os "
            "candidatos."
        ),
    )
    args = parser.parse_args()

    _estado["duracao"] = args.duracao
    pedido = (args.resultado or "").strip().lower()
    primeiro_turno = pedido in PRIMEIRO_TURNO
    alvo = (
        None if (primeiro_turno or not pedido) else ResultadoAlvo.de_texto(args.resultado)
    )
    carregar(
        args.payloads.expanduser(),
        args.config.expanduser(),
        alvo,
        primeiro_turno=primeiro_turno,
    )
    ciclo, fracao = fase_atual()
    print(f"ciclo de 0 a 100% em {args.duracao:.0f}s, reiniciando em seguida")
    print(f"entrando no ciclo {ciclo} em {fracao:.2%} ({instante_simulado():%d/%m %H:%M})")

    uvicorn.run(app, host="127.0.0.1", port=args.porta, log_level="warning")


if __name__ == "__main__":
    main()
