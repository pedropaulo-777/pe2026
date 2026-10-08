"""Cenario sintetico: quando cada UF totaliza e em que ordem os votos chegam.

**Dado sintetico.** Serve so ao ensaio; ver `progressao.py` para as travas que
impedem contaminar a coleta oficial.

## Por que o ensaio anterior era uma linha reta

Cada abrangencia era escalada por um multiplicador constante (`ritmo`) e o
nacional era gerado isoladamente, com o mesmo tipo de escala. Multiplicador
constante sobre payload final e, por definicao, uma reta: os percentuais
nasciam praticamente no resultado final e ficavam ali. O vies sintetico
decaia linearmente, o que tambem e uma reta. Nao havia lote, nao havia ordem
de chegada, e o nacional nao tinha relacao aritmetica com os estados.

## O que produz variacao aqui

1. **O nacional e a soma das UFs**, calculado em `ensaio_server`, nao uma
   escala propria. Como os payloads finais por UF sao os resultados REAIS do
   1o turno, a composicao regional do pais entra no ensaio de graca: enquanto
   predominam as UFs que ja fecharam, o placar nacional reflete essas UFs. A
   oscilacao deixa de ser inventada e passa a ser consequencia da ordem de
   chegada -- que e a causa benigna mais comum de variacao brusca numa
   apuracao real.

2. **Ordem de chegada por porte.** UFs pequenas totalizam cedo e rapido; as
   grandes comecam depois e arrastam uma cauda longa. O porte vem do numero
   de secoes do proprio payload, nao de tabela nossa.

3. **Lotes irregulares.** A totalizacao nao e continua: ela anda em saltos, de
   tamanhos diferentes. Cada UF tem sua propria grade de lotes, entao os
   degraus de estados distintos nao coincidem e o nacional ganha textura.

4. **Curva de chegada por candidato.** Dentro de uma UF os votos de cada
   candidato nao chegam na mesma ordem -- capital e interior totalizam em
   ritmos diferentes e votam diferente. Cada candidato tem seu expoente de
   chegada, o que faz o percentual dentro do estado variar ao longo da noite.

## A trava que vale mais que todas

**Voto nao retrocede.** Toda curva aqui e monotonica nao decrescente por
construcao -- sao potencias de `p` com expoente positivo, compostas com uma
grade de lotes crescente -- e termina exatamente em 1. Nao ha senoide somada
ao acumulado, que e o jeito facil de "dar oscilacao" e o jeito certo de fazer
o contador do painel andar para tras. A variacao vem da ordem de chegada, nao
de ruido somado ao total.

Consequencia: em `fracao = 1` toda UF devolve exatamente o payload final, e a
soma delas devolve o nacional real.
"""
from __future__ import annotations

import hashlib
from decimal import Decimal

#: Regiao de cada UF. So e usada para dar inclinacao de chegada por bloco:
#: nenhuma decisao de resultado depende disto, porque o resultado final de
#: cada UF e o real.
REGIAO: dict[str, str] = {
    "ac": "norte", "am": "norte", "ap": "norte", "pa": "norte",
    "ro": "norte", "rr": "norte", "to": "norte",
    "al": "nordeste", "ba": "nordeste", "ce": "nordeste", "ma": "nordeste",
    "pb": "nordeste", "pe": "nordeste", "pi": "nordeste", "rn": "nordeste",
    "se": "nordeste",
    "df": "centro-oeste", "go": "centro-oeste", "mt": "centro-oeste",
    "ms": "centro-oeste",
    "es": "sudeste", "mg": "sudeste", "rj": "sudeste", "sp": "sudeste",
    "pr": "sul", "rs": "sul", "sc": "sul",
    "zz": "exterior",
}


def _semente(*partes: str) -> int:
    """Inteiro estavel para a chave. Mesmo ensaio, mesmo cenario."""
    bruto = "|".join(partes).encode("utf-8")
    return int(hashlib.sha256(bruto).hexdigest()[:8], 16)


def _sorteio(chave: str, *, de: float, ate: float, passos: int = 1000) -> float:
    """Valor deterministico em [de, ate)."""
    return de + (ate - de) * ((_semente(chave) % passos) / passos)


# --------------------------------------------------------------------------
# Quando a UF totaliza
# --------------------------------------------------------------------------


def _inicio(uf: str, porte: float) -> float:
    """Fracao global em que a UF comeca a reportar.

    Proporcional ao porte: uma UF com poucas secoes fecha as urnas e transmite
    quase de imediato; uma com dezenas de milhares leva para comecar a
    aparecer em volume.
    """
    return max(0.0, 0.01 + 0.15 * porte + _sorteio(f"inicio|{uf}", de=-0.03, ate=0.04))


def _fim(uf: str, porte: float) -> float:
    """Fracao global em que a UF conclui a totalizacao.

    Declarado, e nao derivado de um multiplicador de velocidade. Com
    multiplicador, as UFs pequenas terminavam por volta de 70% do ciclo e o
    pais inteiro fechava em 88%, deixando o ultimo oitavo de cada ciclo com o
    painel congelado em 100% -- sete minutos parados num ciclo de uma hora.

    O espalhamento e largo de proposito: as pequenas fecham por volta da
    metade do ciclo e as grandes arrastam ate quase o fim. E esse descompasso
    que mantem a composicao regional mudando a noite inteira -- se todas
    terminassem juntas, a media se estabilizaria cedo e o placar nacional
    ficaria parado no resultado final por mais da metade do ensaio, que foi o
    que a primeira versao deste cenario fez.
    """
    return min(
        0.99, 0.55 + 0.42 * porte + _sorteio(f"fim|{uf}", de=-0.05, ate=0.05)
    )


def _cauda(uf: str, porte: float) -> float:
    """Expoente da cauda. Maior = os ultimos pontos percentuais demoram mais.

    A cauda longa e o fenomeno mais caracteristico de uma apuracao: os 95%
    saem rapido e os ultimos 5% levam horas, porque sobram as secoes de
    dificil transmissao.
    """
    return 1.7 + 1.5 * porte + _sorteio(f"cauda|{uf}", de=-0.2, ate=0.35)


def _grade_de_lotes(uf: str) -> list[float]:
    """Pontos em que a UF salta, de 0 a 1, em espacamentos irregulares.

    Totalizacao anda em lote, nao em fluxo. Sem a grade, a curva seria lisa e
    o grafico de evolucao nao teria degrau nenhum para mostrar -- que e
    exatamente o detalhe que se quer ver.
    """
    quantos = 26 + _semente("lotes", uf) % 55
    pesos: list[float] = []
    estado = _semente("grade", uf) or 1
    for i in range(quantos):
        # Congruencial linear: so precisa ser estavel e irregular.
        estado = (estado * 1103515245 + 12345) % (2**31)
        # Lotes encolhem ao longo da noite: no fim sobram as secoes de
        # transmissao dificil, que chegam a conta-gotas. Com lotes de tamanho
        # uniforme o ultimo deles era grande e a UF ficava parada a um passo
        # do fim por um quinto do ciclo.
        pesos.append((0.35 + (estado % 1000) / 1000) * (1.0 - 0.6 * (i / quantos)))

    total = sum(pesos)
    grade: list[float] = []
    acumulado = 0.0
    for peso in pesos:
        acumulado += peso / total
        grade.append(min(1.0, acumulado))
    grade[-1] = 1.0
    return grade


def avanco_da_uf(uf: str, porte: float, fracao: Decimal) -> Decimal:
    """Quanto da UF ja totalizou, em [0, 1], na fracao global do ensaio.

    Monotonica nao decrescente em `fracao`, e exatamente 1 quando `fracao` e 1
    -- sem isso o ensaio nunca reproduziria o resultado oficial no fim.
    """
    f = float(fracao)
    if f >= 1:
        return Decimal(1)

    inicio = _inicio(uf, porte)
    fim = _fim(uf, porte)
    u = (f - inicio) / max(1e-6, fim - inicio)
    if u <= 0:
        return Decimal(0)
    if u >= 1:
        u = 1.0

    # Logistica generalizada em [0,1]: arranque lento, meio rapido, cauda
    # longa. `a` controla o arranque e `b` a cauda.
    a = 1.5
    b = _cauda(uf, porte)
    p = u**a / (u**a + (1 - u) ** b) if u < 1 else 1.0

    # Quantiza na grade de lotes: a UF fica parada e salta, como na vida real.
    #
    # Arredonda para BAIXO: so conta o lote que ja chegou. Arredondando para
    # cima, cada UF exibia votos de um lote ainda nao recebido, terminava um
    # lote antes do previsto e o pais fechava em 75% do ciclo, com o painel
    # parado no resultado final no quarto restante.
    piso = 0.0
    for ponto in _grade_de_lotes(uf):
        if ponto > p:
            break
        piso = ponto
    p = piso

    return Decimal(str(round(min(1.0, p), 6)))


# --------------------------------------------------------------------------
# Em que ordem chegam os votos de cada candidato dentro da UF
# --------------------------------------------------------------------------

#: Inclinacao de chegada por regiao, do ponto de vista do candidato 13.
#: Negativo = os votos dele chegam ANTES nessa regiao; positivo = depois.
#: Nao altera o resultado final da UF, que e o real: altera so o caminho.
_INCLINACAO = {
    "norte": -0.16,
    "nordeste": -0.26,
    "centro-oeste": 0.22,
    "sudeste": 0.10,
    "sul": 0.28,
    "exterior": 0.30,
}


def expoente_do_candidato(uf: str, numero: str) -> Decimal:
    """Expoente da curva de chegada dos votos desse candidato nessa UF.

    Menor que 1 faz os votos chegarem cedo; maior que 1, tarde. Qualquer
    expoente positivo leva de 0 a 1 de forma monotonica, entao o total do
    candidato nunca cai -- e em `p = 1` todos valem o resultado real.

    Modela capital e interior totalizando em ritmos diferentes e votando
    diferente, que e o que faz o percentual dentro de um estado oscilar
    enquanto ele apura.
    """
    base = _INCLINACAO.get(REGIAO.get(uf, ""), 0.0)
    if numero == "22":
        base = -base
    ruido = _sorteio(f"exp|{uf}|{numero}", de=-0.12, ate=0.12)
    return Decimal(str(round(max(0.45, 1.0 + base + ruido), 4)))
