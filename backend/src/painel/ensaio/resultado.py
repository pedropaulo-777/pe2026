"""Resultado escolhido: reescreve os payloads finais como um 2o turno dado.

**Dado sintetico.** Serve so ao ensaio. Nada aqui toca a coleta oficial: o
ensaio roda em schema proprio e com `RAW_DIR` proprio, e todo payload sai com
o flag de ensaio (ver `progressao.FLAG_ENSAIO`). Resultado escolhido a mao
nunca pode aparecer como apuracao -- e o motivo de este modulo viver sob
`ensaio/` e nao ter nenhum chamador fora dele.

## Por que transformar o payload FINAL

Todo o resto do ensaio deriva dos finais: a progressao interpola ate eles, e o
nacional e a soma das UFs. Mexer aqui, uma vez, no carregamento, deixa a
progressao, a ordem de chegada, os lotes e a conferencia de integridade
exatamente como estao -- e preserva a invariante que sustenta o ensaio: em
`fracao = 1` cada UF devolve o payload final, e a soma delas devolve o
nacional.

Mexer na progressao, por outro lado, exigiria uma segunda curva so para
chegar ao alvo, e essa curva teria de ser nao monotonica em algum trecho.
Voto andando para tras no painel e justamente o que o ensaio existe para
evitar.

## Por que oscilacao uniforme, e em log-odds

O 2o turno tem dois candidatos, e cada UF entra com a preferencia relativa
que ela JA demonstrou no 1o turno entre esses dois. Sobre essa base aplica-se
um deslocamento unico, igual para o pais inteiro, calibrado para o nacional
cair no percentual pedido.

Uniforme porque e a transformacao que nao inventa geografia: o Nordeste
continua mais a esquerda que o Sul, a ordem entre as UFs e preservada, e o
que muda e so o nivel geral. Inventar oscilacao por regiao seria escolher,
alem do resultado, o mapa -- e o mapa e justamente o que se quer OBSERVAR no
ensaio.

Em log-odds, e nao em pontos percentuais, porque somar pontos estoura os
extremos: uma UF com 92% nao pode receber +15 pontos. A mesma soma em
log-odds comprime perto das bordas, mantem tudo dentro de (0, 1) e desloca
mais onde a disputa e mais equilibrada, que e como uma viragem real se
distribui.

## O que esta simulacao NAO e

Nao e previsao, nao e projecao e nao tem modelo por tras: e um numero que
alguem escolheu, espalhado pelos estados de um jeito plausivel, para
exercitar a tela. O painel so deve servi-lo sob o rotulo de ensaio.
"""
from __future__ import annotations

import copy
import math
from dataclasses import dataclass
from decimal import Decimal

from .progressao import pct_tse

#: Afasta de 0 e de 1 antes do log, que e infinito nas duas bordas. Uma UF em
#: que um dos dois nao teve voto nenhum entra como quase-zero em vez de
#: quebrar a conta.
_MARGEM = 1e-6

#: Intervalo da busca do deslocamento. +-20 em log-odds cobre do quase-zero ao
#: quase-um com folga; alvo fora disso seria 0% ou 100% nacional.
_LIMITE = 20.0


@dataclass(frozen=True)
class ResultadoAlvo:
    """Percentual nacional de UM candidato sobre os votos validos."""

    numero: str
    percentual: Decimal

    @classmethod
    def de_texto(cls, texto: str) -> "ResultadoAlvo":
        """Le `22=63` ou `22=63,4`, como vem da linha de comando."""
        numero, _, valor = texto.partition("=")
        numero, valor = numero.strip(), valor.strip().replace(",", ".")
        if not numero or not valor:
            raise ValueError(f"resultado invalido: {texto!r}; esperado 22=63")
        pct = Decimal(valor)
        if not (Decimal(0) < pct < Decimal(100)):
            raise ValueError(f"percentual fora de (0, 100): {pct}")
        return cls(numero=numero, percentual=pct)


@dataclass(frozen=True)
class Aplicacao:
    """O que saiu da transformacao, para registro no log do ensaio."""

    finais: dict[tuple[str, str], dict]
    numero: str
    adversario: str
    deslocamento: float
    percentual_obtido: Decimal
    ufs_viradas: int


def _candidatos(corpo: dict) -> list[dict]:
    return [
        cand
        for carg in corpo.get("carg") or []
        for agr in carg.get("agr") or []
        for par in agr.get("par") or []
        for cand in par.get("cand") or []
    ]


def _votos(corpo: dict) -> dict[str, int]:
    return {str(c.get("n") or ""): int(c.get("vap") or 0) for c in _candidatos(corpo)}


def _validos(corpo: dict) -> int:
    """Votos validos da abrangencia.

    Prefere `v.vv`, que e o numero que o painel exibe; cai na soma dos
    candidatos se o grupo faltar, para o modulo continuar util em payload
    recortado de teste.
    """
    declarado = int((corpo.get("v") or {}).get("vv") or 0)
    return declarado or sum(_votos(corpo).values())


def _logit(p: float) -> float:
    p = min(max(p, _MARGEM), 1 - _MARGEM)
    return math.log(p / (1 - p))


def _sigmoide(x: float) -> float:
    return 1 / (1 + math.exp(-x))


def _nacional(bases: list[tuple[int, float]], deslocamento: float) -> float:
    """Percentual nacional que um dado deslocamento produz."""
    total = sum(v for v, _ in bases)
    if total <= 0:
        return 0.0
    return sum(v * _sigmoide(_logit(p) + deslocamento) for v, p in bases) / total


def _resolver(bases: list[tuple[int, float]], alvo: float) -> float:
    """Deslocamento em log-odds que leva o nacional ao alvo.

    Bisseccao, e nao formula fechada: soma de sigmoides nao inverte
    analiticamente. Como `_nacional` e monotonica crescente no deslocamento, a
    bisseccao converge sempre, e 80 passos sobre +-20 deixam o erro muito
    abaixo da segunda casa decimal, que e toda a precisao que o TSE publica.
    """
    baixo, alto = -_LIMITE, _LIMITE
    for _ in range(80):
        meio = (baixo + alto) / 2
        if _nacional(bases, meio) < alvo:
            baixo = meio
        else:
            alto = meio
    return (baixo + alto) / 2


def _pct_longo(parte: int, todo: int) -> str:
    """Percentual sem arredondar, como o `pvapn` do TSE."""
    if todo <= 0:
        return "0"
    valor = Decimal(parte) * 100 / Decimal(todo)
    texto = f"{valor:.9f}".rstrip("0").rstrip(".")
    return texto.replace(".", ",") or "0"


def _moldes(
    finais: dict[tuple[str, str], dict], numeros: tuple[str, str]
) -> dict[str, dict]:
    """Agremiacao de cada candidato, para reusar onde ele nao aparece.

    Uma UF pode nao trazer um dos dois -- voto zerado, ou abrangencia sem
    aquela candidatura. Sem molde, a entrada teria de ser inventada a partir
    de outra, e foi assim que o Lula apareceu no PL: o candidato era colocado
    dentro da agremiacao de quem estava ali. Cada um carrega a sua.

    Prefere o nacional, que tem todos.
    """
    ordem = sorted(
        (ch for ch in finais if ch[1] == "u"),
        key=lambda ch: (ch[0] != "br", ch[0]),
    )
    moldes: dict[str, dict] = {}
    for chave in ordem:
        for carg in finais[chave].get("carg") or []:
            for agr in carg.get("agr") or []:
                for par in agr.get("par") or []:
                    for cand in par.get("cand") or []:
                        numero = str(cand.get("n") or "")
                        if numero in numeros and numero not in moldes:
                            so_dele = copy.deepcopy(agr)
                            so_dele["par"] = [
                                {
                                    **{k: v for k, v in par.items() if k != "cand"},
                                    "cand": [copy.deepcopy(cand)],
                                }
                            ]
                            moldes[numero] = so_dele
    return moldes


def _escrever_votos(agr: dict, votos: int, validos: int) -> None:
    """Grava o resultado do candidato e propaga para partido e agremiacao.

    `tvtn` e `tvan` sao os totais do partido e da coligacao. Deixa-los com o
    numero antigo produziria um payload internamente inconsistente -- e e
    exatamente o tipo de divergencia que o ensaio existe para NAO ter.
    """
    for par in agr.get("par") or []:
        for cand in par.get("cand") or []:
            cand["vap"] = str(votos)
            cand["pvap"] = pct_tse(votos, validos)
            cand["pvapn"] = _pct_longo(votos, validos)
        for chave in ("tvtn", "tvan"):
            if chave in par:
                par[chave] = str(votos)
    for chave in ("tvtn", "tvan"):
        if chave in agr:
            agr[chave] = str(votos)


def _com_dois(
    corpo: dict,
    moldes: dict[str, dict],
    primeiro: tuple[str, int],
    segundo: tuple[str, int],
) -> dict:
    """Copia do payload com exatamente duas agremiacoes, maior primeiro.

    Reconstroi no nivel da AGREMIACAO, e nao no do candidato. Cada candidato
    pertence a uma agremiacao, que carrega o partido ou a coligacao dele; a
    versao anterior enfiava os dois na primeira agremiacao encontrada, e o
    segundo passava a exibir o partido do primeiro.
    """
    novo = copy.deepcopy(corpo)
    validos = primeiro[1] + segundo[1]

    # Agremiacao de cada um, preferindo a que ja esta neste payload para
    # preservar os identificadores proprios da abrangencia.
    locais: dict[str, dict] = {}
    for carg in novo.get("carg") or []:
        for agr in carg.get("agr") or []:
            for par in agr.get("par") or []:
                for cand in par.get("cand") or []:
                    numero = str(cand.get("n") or "")
                    if numero in (primeiro[0], segundo[0]) and numero not in locais:
                        so_dele = copy.deepcopy(agr)
                        so_dele["par"] = [
                            {
                                **{k: v for k, v in par.items() if k != "cand"},
                                "cand": [copy.deepcopy(cand)],
                            }
                        ]
                        locais[numero] = so_dele

    escolhidas: list[dict] = []
    for numero, votos in sorted((primeiro, segundo), key=lambda par: -par[1]):
        agr = locais.get(numero) or copy.deepcopy(moldes.get(numero) or {})
        if not agr:
            continue
        _escrever_votos(agr, votos, validos)
        escolhidas.append(agr)

    for carg in novo.get("carg") or []:
        carg["agr"] = escolhidas
        escolhidas = []
    return novo


def _adversario(
    finais: dict[tuple[str, str], dict],
    chaves_uf: list[tuple[str, str]],
    numero: str,
) -> str:
    """O segundo colocado nacional, somando as UFs.

    Deduzido do dado em vez de pedido na linha de comando: o adversario do 2o
    turno nao e uma escolha, e uma consequencia do 1o.
    """
    somados: dict[str, int] = {}
    for chave in chaves_uf:
        for n, v in _votos(finais[chave]).items():
            somados[n] = somados.get(n, 0) + v
    somados.pop(numero, None)
    if not somados:
        raise ValueError(f"nenhum adversario para o numero {numero}")
    return max(somados, key=lambda n: somados[n])


def alvo_natural(finais: dict[tuple[str, str], dict]) -> ResultadoAlvo:
    """2o turno sem numero inventado: os dois primeiros, na forca que tiveram.

    O percentual do lider sai da disputa entre OS DOIS primeiros colocados no
    1o turno, ignorando os demais -- que e exatamente a conta que o 2o turno
    faz. Nenhum deslocamento e aplicado: o cenario e o que o proprio 1o turno
    projeta se ninguem mudar de lado.

    E o ensaio mais util que existe, por dois motivos. Nao depende de alguem
    escolher um numero, entao nao treina a tela para um desfecho imaginado. E
    cai numa disputa apertada -- no 1o turno de 2026, 47,03 contra 45,18 da
    51,0% para o lider --, que e o caso dificil: e perto da metade que o selo
    de eleito, a regua do cabo de guerra e a virada de lado no mapa sao postos
    a prova.
    """
    chaves_uf = sorted(ch for ch in finais if ch[1] == "u" and ch[0] != "br")
    somados: dict[str, int] = {}
    for chave in chaves_uf:
        for n, v in _votos(finais[chave]).items():
            somados[n] = somados.get(n, 0) + v
    if len(somados) < 2:
        raise ValueError("menos de dois candidatos para montar um 2o turno")

    (n1, v1), (n2, v2) = sorted(somados.items(), key=lambda kv: -kv[1])[:2]
    pct = Decimal(v1) * 100 / Decimal(v1 + v2)
    return ResultadoAlvo(numero=n1, percentual=pct.quantize(Decimal("0.01")))


def aplicar(finais: dict[tuple[str, str], dict], alvo: ResultadoAlvo) -> Aplicacao:
    """Reescreve os finais como um 2o turno terminando no percentual pedido.

    Preserva, em cada UF, o total de votos validos e a ordem relativa entre as
    UFs; muda so a divisao entre os dois candidatos.
    """
    chaves_uf = sorted(ch for ch in finais if ch[1] == "u" and ch[0] != "br")
    if not chaves_uf:
        raise ValueError("nenhum payload de UF para aplicar o resultado")

    adversario = _adversario(finais, chaves_uf, alvo.numero)
    moldes = _moldes(finais, (alvo.numero, adversario))

    bases: list[tuple[tuple[str, str], int, float]] = []
    for chave in chaves_uf:
        votos = _votos(finais[chave])
        a, b = votos.get(alvo.numero, 0), votos.get(adversario, 0)
        p = a / (a + b) if (a + b) > 0 else 0.5
        bases.append((chave, _validos(finais[chave]), p))

    deslocamento = _resolver(
        [(v, p) for _, v, p in bases], float(alvo.percentual) / 100
    )

    novos: dict[tuple[str, str], dict] = {}
    soma_a = soma_b = 0
    viradas = 0
    for chave, validos, p in bases:
        ajustado = _sigmoide(_logit(p) + deslocamento)
        a = int(round(validos * ajustado))
        b = validos - a
        if (p >= 0.5) != (a >= b):
            viradas += 1
        novos[chave] = _com_dois(
            finais[chave], moldes, (alvo.numero, a), (adversario, b)
        )
        soma_a += a
        soma_b += b

    for chave, corpo in finais.items():
        if chave in novos:
            continue
        # O nacional vem da SOMA das UFs, nao de uma oscilacao propria: e o
        # unico jeito de a conferencia de integridade do painel continuar
        # fechando em qualquer instante do ensaio.
        novos[chave] = (
            _com_dois(corpo, moldes, (alvo.numero, soma_a), (adversario, soma_b))
            if chave[0] == "br"
            else corpo
        )

    total = soma_a + soma_b
    obtido = (
        (Decimal(soma_a) * 100 / Decimal(total)).quantize(Decimal("0.01"))
        if total
        else Decimal(0)
    )
    return Aplicacao(
        finais=novos,
        numero=alvo.numero,
        adversario=adversario,
        deslocamento=deslocamento,
        percentual_obtido=obtido,
        ufs_viradas=viradas,
    )
