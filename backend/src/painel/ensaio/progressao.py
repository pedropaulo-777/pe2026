"""Geracao de estados intermediarios sinteticos para ensaio de carga.

**Isto nao e dado oficial e nunca pode ser servido como tal.** Os payloads
gerados aqui carregam `f="e"` no lugar de `f="o"`, e o collector recusa
qualquer payload cujo flag de ambiente nao corresponda ao perfil configurado.
O ensaio tambem roda contra schema separado no banco.

Motivacao: os arquivos que preservamos do 1o turno estao todos no estado final,
com 100% das secoes totalizadas. Nao ha progressao real para reproduzir, porque
comecamos a coletar depois do fim da apuracao. Para exercitar o pipeline sob
carga -- payload mudando a cada ciclo, snapshot novo a cada mudanca,
materializacao em volume -- e preciso sintetizar os estados intermediarios.

A sintese preserva a consistencia interna do EA20: a soma dos votos dos
candidatos fecha exatamente com os votos validos, e as secoes totalizadas mais
as nao totalizadas fecham com o total. Sem isso o ensaio registraria milhares
de divergencias falsas e nao testaria nada.
"""
from __future__ import annotations

import copy
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP

#: Flag de ambiente dos payloads de ensaio. Distinto de "o" (oficial).
FLAG_ENSAIO = "e"


def _pct(parte: int, todo: int) -> str:
    """Percentual no formato do TSE: string com virgula decimal."""
    if todo <= 0:
        return "0,00"
    valor = (Decimal(parte) * 100 / Decimal(todo)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    return f"{valor:.2f}".replace(".", ",")


def _escalar(valor: str | None, fracao: Decimal) -> int:
    if not valor:
        return 0
    return int((Decimal(int(valor)) * fracao).to_integral_value(ROUND_HALF_UP))


def progredir(
    payload_final: dict,
    fracao: Decimal,
    *,
    instante: datetime | None = None,
    vies: Decimal = Decimal(0),
) -> dict:
    """Estado intermediario correspondente a `fracao` da totalizacao.

    `fracao` vai de 0 a 1. Em 1 o resultado equivale ao payload final, com a
    diferenca do flag de ambiente.

    `instante` define os horarios de geracao e de totalizacao do payload. Sem
    ele, todos os estados sintetizados teriam o mesmo `dt`/`ht`, a serie
    temporal nao progrediria e qualquer calculo de velocidade dividiria por
    intervalo zero.

    Levanta ValueError para fracao fora da faixa.
    """
    if not Decimal(0) <= fracao <= Decimal(1):
        raise ValueError(f"fracao deve estar entre 0 e 1, recebido {fracao}")

    p = copy.deepcopy(payload_final)
    p["f"] = FLAG_ENSAIO

    if instante is not None:
        p["dt"] = p["dg"] = instante.strftime("%d/%m/%Y")
        p["ht"] = p["hg"] = instante.strftime("%H:%M:%S")

    # -- secoes ----------------------------------------------------------
    secoes = p.get("s") or {}
    total_secoes = int(secoes.get("ts") or 0)
    totalizadas = int((Decimal(total_secoes) * fracao).to_integral_value(ROUND_HALF_UP))
    secoes["st"] = str(totalizadas)
    secoes["snt"] = str(total_secoes - totalizadas)
    secoes["pst"] = _pct(totalizadas, total_secoes)
    secoes["psnt"] = _pct(total_secoes - totalizadas, total_secoes)

    # -- eleitorado ------------------------------------------------------
    eleitorado = p.get("e") or {}
    aptos = _escalar(eleitorado.get("te"), fracao)
    comparecimento = _escalar(eleitorado.get("c"), fracao)
    eleitorado["te"] = str(aptos)
    eleitorado["est"] = str(aptos)
    eleitorado["c"] = str(comparecimento)
    eleitorado["a"] = str(max(0, aptos - comparecimento))
    eleitorado["pc"] = _pct(comparecimento, aptos)
    eleitorado["pa"] = _pct(max(0, aptos - comparecimento), aptos)

    # -- votos -----------------------------------------------------------
    votos = p.get("v") or {}
    validos = _escalar(votos.get("vvc"), fracao)
    brancos = _escalar(votos.get("vb"), fracao)
    nulos = _escalar(votos.get("tvn"), fracao)
    total = validos + brancos + nulos
    votos["vvc"] = str(validos)
    votos["vv"] = str(validos)
    votos["vnom"] = str(validos)
    votos["vb"] = str(brancos)
    votos["tvn"] = str(nulos)
    votos["vn"] = str(nulos)
    votos["tv"] = str(total)
    votos["pvvc"] = _pct(validos, total)
    votos["pvb"] = _pct(brancos, total)
    votos["ptvn"] = _pct(nulos, total)

    # -- candidatos ------------------------------------------------------
    # A soma precisa fechar exatamente com os votos validos. Escalar cada um e
    # arredondar deixa sobra; a diferenca vai para o mais votado, que e onde
    # ela e proporcionalmente menos relevante.
    candidatos = [
        cand
        for carg in p.get("carg") or []
        for agr in carg.get("agr") or []
        for par in agr.get("par") or []
        for cand in par.get("cand") or []
    ]
    if candidatos:
        escalados = [_escalar(c.get("vap"), fracao) for c in candidatos]

        # Vies regional sintetico. Escalar todo mundo pela mesma fracao faria os
        # percentuais ficarem congelados do inicio ao fim, e o ensaio nao
        # exercitaria grafico de evolucao, mudanca de lideranca nem a futura
        # camada estatistica. O vies desloca votos entre os dois primeiros,
        # decaindo conforme a totalizacao avanca -- imitando a ordem de chegada
        # das regioes, que e a causa benigna mais comum de variacao brusca.
        if vies and len(escalados) >= 2:
            intensidade = vies * (Decimal(1) - fracao)
            desloca = int(
                (Decimal(escalados[0] + escalados[1]) * intensidade).to_integral_value(
                    ROUND_HALF_UP
                )
            )
            escalados[0] = max(0, escalados[0] + desloca)
            escalados[1] = max(0, escalados[1] - desloca)

        sobra = validos - sum(escalados)
        maior = max(range(len(escalados)), key=lambda i: escalados[i])
        escalados[maior] = max(0, escalados[maior] + sobra)

        for cand, votos_cand in zip(candidatos, escalados):
            cand["vap"] = str(votos_cand)
            cand["pvap"] = _pct(votos_cand, validos)

    # -- estado da totalizacao -------------------------------------------
    final = fracao == Decimal(1)
    p["and"] = "f" if final else "p"
    p["tf"] = "s" if final else "n"

    return p
