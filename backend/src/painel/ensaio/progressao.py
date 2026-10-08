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


def pct_tse(parte: int, todo: int) -> str:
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


def _fracao_do_candidato(
    fracao: Decimal, curvas: dict[str, Decimal] | None, cand: dict
) -> Decimal:
    """Fracao dos votos desse candidato que ja chegou.

    `fracao ** expoente`, que e monotonica e vale 0 e 1 nos extremos para
    qualquer expoente positivo. Sem curva declarada, cai na propria fracao --
    o comportamento antigo.
    """
    if not curvas:
        return fracao
    expoente = curvas.get(str(cand.get("n") or cand.get("numero") or ""))
    if expoente is None or fracao <= 0 or fracao >= 1:
        return fracao
    return Decimal(str(round(float(fracao) ** float(expoente), 10)))


def progredir(
    payload_final: dict,
    fracao: Decimal,
    *,
    instante: datetime | None = None,
    curvas: dict[str, Decimal] | None = None,
) -> dict:
    """Estado intermediario correspondente a `fracao` da totalizacao.

    `fracao` vai de 0 a 1. Em 1 o resultado equivale ao payload final, com a
    diferenca do flag de ambiente.

    `instante` define os horarios de geracao e de totalizacao do payload. Sem
    ele, todos os estados sintetizados teriam o mesmo `dt`/`ht`, a serie
    temporal nao progrediria e qualquer calculo de velocidade dividiria por
    intervalo zero.

    `curvas` da, por numero de candidato, o expoente da curva de chegada dos
    votos dele: a fracao aplicada passa a ser `fracao ** expoente` em vez de
    `fracao`. Expoente menor que 1 faz os votos chegarem cedo, maior que 1
    tarde, e qualquer expoente positivo e monotonico com extremos exatos --
    em `fracao = 1` todo candidato volta ao resultado real.

    Esse e o mecanismo que faz o percentual variar durante a apuracao. A
    versao anterior somava um vies ao acumulado, o que podia fazer o total de
    um candidato DIMINUIR entre dois ciclos. Voto nao retrocede: um painel que
    mostra o contador andando para tras esta mentindo sobre o dado, ainda que
    o dado seja sintetico.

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
    secoes["pst"] = pct_tse(totalizadas, total_secoes)
    secoes["psnt"] = pct_tse(total_secoes - totalizadas, total_secoes)

    # -- candidatos ------------------------------------------------------
    # Vem ANTES dos votos de proposito: com curva por candidato, a soma deles
    # deixa de ser `validos_finais * fracao`, e e a soma que manda. Voto valido
    # E a soma dos votos nominais; derivar o contrario obrigaria a despejar a
    # diferenca em alguem, e essa diferenca, variando a cada ciclo, fazia o
    # total de um candidato cair de um ciclo para o outro.
    candidatos = [
        cand
        for carg in p.get("carg") or []
        for agr in carg.get("agr") or []
        for par in agr.get("par") or []
        for cand in par.get("cand") or []
    ]
    escalados = [
        _escalar(c.get("vap"), _fracao_do_candidato(fracao, curvas, c))
        for c in candidatos
    ]

    # -- votos -----------------------------------------------------------
    votos = p.get("v") or {}
    if candidatos:
        validos = sum(escalados)
    else:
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
    votos["pvvc"] = pct_tse(validos, total)
    votos["pvb"] = pct_tse(brancos, total)
    votos["ptvn"] = pct_tse(nulos, total)

    for cand, votos_cand in zip(candidatos, escalados):
        cand["vap"] = str(votos_cand)
        cand["pvap"] = pct_tse(votos_cand, validos)

    # -- eleitorado ------------------------------------------------------
    # Comparecimento e o total de votos apurados, nao uma escala propria:
    # validos + brancos + nulos tem de fechar com ele, como fecha no dado do
    # TSE. Aptos nunca pode ficar abaixo do comparecimento, senao a abstencao
    # sairia negativa.
    eleitorado = p.get("e") or {}
    comparecimento = total
    aptos = max(_escalar(eleitorado.get("te"), fracao), comparecimento)
    eleitorado["te"] = str(aptos)
    eleitorado["est"] = str(aptos)
    eleitorado["c"] = str(comparecimento)
    eleitorado["a"] = str(aptos - comparecimento)
    eleitorado["pc"] = pct_tse(comparecimento, aptos)
    eleitorado["pa"] = pct_tse(aptos - comparecimento, aptos)

    # -- estado da totalizacao -------------------------------------------
    final = fracao == Decimal(1)
    p["and"] = "f" if final else "p"
    p["tf"] = "s" if final else "n"

    return p
