"""Lei de Benford aplicada a contagem de votos, com as ressalvas que ela exige.

**Isto nao e detector de fraude.** O modulo mede o quanto a distribuicao dos
digitos de um conjunto de contagens se afasta do esperado por Benford, e nada
mais. Afastamento tem muitas causas benignas, e a ausencia dele nao atesta
lisura. A classificacao que sai daqui e `NORMAL`, `ATENCAO` ou
`DESVIO_ESTATISTICO` -- nunca "fraude", que e conclusao juridica e depende de
apuracao, nao de aritmetica.

## Por que o teste e fragil justamente em votacao

Benford descreve a distribuicao do primeiro digito de grandezas que se
espalham por varias ordens de grandeza. Contagem de votos por secao nao faz
isso: a secao eleitoral brasileira tem teto legal de eleitores, entao os
valores se concentram numa faixa estreita -- tipicamente entre dezenas e
centenas. Dentro de uma faixa estreita, a distribuicao dos digitos depende de
onde a faixa cai, e nao de haver ou nao manipulacao.

Deckert, Myagkov e Ordeshook (*Political Analysis* 19:3, 2011) mostraram que o
teste de primeiro digito em voto e "problematico na melhor das hipoteses": em
simulacao, ele acusa desvio em eleicoes limpas e deixa passar fraude
introduzida de proposito. Mebane, que propos o teste de SEGUNDO digito (2BL)
para este dominio, tambem documentou extensamente seus limites e objetou ao
uso do seu trabalho como prova de fraude.

A consequencia de projeto esta em `aplicabilidade()`: antes de qualquer
veredito, o modulo verifica se o conjunto satisfaz as premissas. Quando nao
satisfaz -- e com dado eleitoral frequentemente nao satisfaz --, ele devolve
`NAO_APLICAVEL` e nenhuma classificacao. Preferimos nao responder a responder
com um numero que parece conclusao.

## Por que MAD, e nao p-valor do qui-quadrado

O qui-quadrado cresce com o tamanho da amostra. Com 400 mil secoes, qualquer
afastamento minusculo e "estatisticamente significativo", e o p-valor perde
utilidade: ele mede se ha desvio detectavel, nao se o desvio importa. O MAD
(desvio absoluto medio entre proporcao observada e esperada) nao depende de
`n` e e o que Nigrini recomenda em amostras grandes.

O qui-quadrado continua sendo calculado e devolvido, com o valor critico ao
lado, porque e o numero que se espera ver num relatorio -- mas a
classificacao nao se apoia nele.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from enum import Enum

#: Versao do algoritmo. Vai junto de todo evento gravado, para que uma
#: reanalise futura nao se confunda com a analise feita ao vivo.
VERSAO = "benford-1.0.0"


class Classificacao(str, Enum):
    """Vocabulario fixado pela especificacao do projeto (§ Analise)."""

    NORMAL = "NORMAL"
    ATENCAO = "ATENCAO"
    DESVIO_ESTATISTICO = "DESVIO_ESTATISTICO"
    #: O conjunto nao satisfaz as premissas do teste. Nao e um resultado
    #: intermediario entre normal e desvio: e a recusa de opinar.
    NAO_APLICAVEL = "NAO_APLICAVEL"


# ─────────────────────────────────────────── distribuicoes esperadas


def esperado_primeiro_digito() -> dict[int, float]:
    """P(d) = log10(1 + 1/d), para d de 1 a 9."""
    return {d: math.log10(1 + 1 / d) for d in range(1, 10)}


def esperado_segundo_digito() -> dict[int, float]:
    """P(d) = soma sobre o primeiro digito f de log10(1 + 1/(10f+d)).

    Zero entra: o segundo digito pode ser 0, o primeiro nao.
    """
    return {
        d: sum(math.log10(1 + 1 / (10 * f + d)) for f in range(1, 10))
        for d in range(0, 10)
    }


def primeiro_digito(valor: int) -> int | None:
    """Primeiro digito significativo. `None` para zero e negativos.

    Zero nao tem primeiro digito significativo, e voto negativo nao existe --
    descartar e mais honesto que tratar como 0 e torcer os resultados.
    """
    if valor <= 0:
        return None
    return int(str(valor)[0])


def segundo_digito(valor: int) -> int | None:
    """Segundo digito. `None` quando o numero tem uma casa so."""
    if valor <= 0:
        return None
    texto = str(valor)
    return int(texto[1]) if len(texto) >= 2 else None


# ─────────────────────────────────────────── aplicabilidade


#: Minimo de observacoes. Abaixo disto o ruido amostral domina qualquer
#: desvio: com 27 UFs, por exemplo, uma unica contagem mudando de 950 para
#: 1050 desloca o primeiro digito de 9 para 1 e move a distribuicao inteira.
MINIMO_OBSERVACOES = 300

#: Ordens de grandeza que o conjunto precisa cobrir.
#:
#: E a premissa central de Benford, e a que o dado eleitoral costuma violar.
#: Medimos por quantas decadas distintas (1-9, 10-99, 100-999, ...) tem
#: representacao relevante, e nao pela razao entre maximo e minimo, que um
#: unico outlier satisfaria sozinho.
MINIMO_DECADAS = 3

#: Fracao minima do conjunto para uma decada contar como representada.
PESO_MINIMO_DECADA = 0.05


@dataclass(frozen=True)
class Aplicabilidade:
    """O conjunto satisfaz as premissas do teste?"""

    aplicavel: bool
    observacoes: int
    decadas_representadas: int
    motivos: tuple[str, ...] = ()


def decadas(valores: list[int]) -> dict[int, int]:
    """Quantas observacoes caem em cada ordem de grandeza."""
    contagem: dict[int, int] = {}
    for v in valores:
        if v <= 0:
            continue
        ordem = len(str(v))
        contagem[ordem] = contagem.get(ordem, 0) + 1
    return contagem


def aplicabilidade(valores: list[int]) -> Aplicabilidade:
    """Verifica as premissas ANTES de qualquer veredito.

    Esta funcao e a razao de ser do modulo. Rodar Benford sobre qualquer lista
    e trivial; o que separa uma analise util de um numero enganoso e recusar o
    teste quando o dado nao o sustenta.
    """
    positivos = [v for v in valores if v > 0]
    por_decada = decadas(positivos)
    n = len(positivos)
    representadas = (
        sum(1 for c in por_decada.values() if c >= n * PESO_MINIMO_DECADA)
        if n
        else 0
    )

    motivos: list[str] = []
    if n < MINIMO_OBSERVACOES:
        motivos.append(
            f"{n} observacoes positivas; o minimo e {MINIMO_OBSERVACOES}"
        )
    if representadas < MINIMO_DECADAS:
        motivos.append(
            f"o conjunto cobre {representadas} ordem(ns) de grandeza com peso "
            f"relevante; Benford pressupoe ao menos {MINIMO_DECADAS}"
        )

    return Aplicabilidade(
        aplicavel=not motivos,
        observacoes=n,
        decadas_representadas=representadas,
        motivos=tuple(motivos),
    )


# ─────────────────────────────────────────── o teste


#: Limiares de MAD para o primeiro digito (Nigrini).
#:
#: Vieram da auditoria contabil, nao da eleitoral, e nao ha equivalente
#: consagrado para voto. Ficam explicitos aqui para que sejam discutiveis, e o
#: evento gravado carrega a versao do algoritmo justamente porque mexer neles
#: depois da apuracao invalidaria a comparacao.
MAD_PRIMEIRO = ((0.006, Classificacao.NORMAL), (0.012, Classificacao.ATENCAO))

#: Para o segundo digito a escala e outra: sao 10 categorias, mais proximas
#: entre si, entao o mesmo afastamento relativo produz MAD menor.
MAD_SEGUNDO = ((0.004, Classificacao.NORMAL), (0.008, Classificacao.ATENCAO))

#: Qui-quadrado critico a 5%, com 8 e 9 graus de liberdade.
CRITICO_5PCT = {8: 15.507, 9: 16.919}


@dataclass(frozen=True)
class Resultado:
    """Saida completa do teste, pronta para virar evento e virar grafico."""

    digito: int
    versao: str
    aplicabilidade: Aplicabilidade
    classificacao: Classificacao
    observado: dict[int, int] = field(default_factory=dict)
    proporcao_observada: dict[int, float] = field(default_factory=dict)
    proporcao_esperada: dict[int, float] = field(default_factory=dict)
    mad: float | None = None
    qui_quadrado: float | None = None
    qui_quadrado_critico: float | None = None
    #: Texto pronto para a tela. Diz o que o numero significa e o que nao
    #: significa, porque o grafico sozinho convida a conclusao que o teste
    #: nao sustenta.
    explicacao: str = ""


def _classificar(mad: float, limiares) -> Classificacao:
    for limite, classe in limiares:
        if mad < limite:
            return classe
    return Classificacao.DESVIO_ESTATISTICO


def analisar(valores: list[int], digito: int = 1) -> Resultado:
    """Roda o teste de Benford sobre um conjunto de contagens.

    `digito` 1 ou 2. O segundo digito (2BL) e o que Mebane propos para dado
    eleitoral; o primeiro e o mais conhecido e o mais fragil aqui.
    """
    if digito not in (1, 2):
        raise ValueError("digito deve ser 1 ou 2")

    extrair = primeiro_digito if digito == 1 else segundo_digito
    esperado = (
        esperado_primeiro_digito() if digito == 1 else esperado_segundo_digito()
    )
    limiares = MAD_PRIMEIRO if digito == 1 else MAD_SEGUNDO

    apto = aplicabilidade(valores)

    digitos = [d for v in valores if (d := extrair(v)) is not None]
    n = len(digitos)

    observado = {d: 0 for d in esperado}
    for d in digitos:
        observado[d] += 1
    proporcao = {d: (c / n if n else 0.0) for d, c in observado.items()}

    if not apto.aplicavel or n == 0:
        return Resultado(
            digito=digito,
            versao=VERSAO,
            aplicabilidade=apto,
            classificacao=Classificacao.NAO_APLICAVEL,
            observado=observado,
            proporcao_observada=proporcao,
            proporcao_esperada=esperado,
            explicacao=(
                "Teste nao aplicavel a este conjunto: "
                + "; ".join(apto.motivos or ("sem observacoes validas",))
                + ". A distribuicao observada e exibida apenas como descricao "
                "do dado, e nao sustenta conclusao sobre regularidade."
            ),
        )

    mad = sum(abs(proporcao[d] - esperado[d]) for d in esperado) / len(esperado)
    qui = sum(
        (observado[d] - n * esperado[d]) ** 2 / (n * esperado[d]) for d in esperado
    )
    gl = len(esperado) - 1
    classe = _classificar(mad, limiares)

    return Resultado(
        digito=digito,
        versao=VERSAO,
        aplicabilidade=apto,
        classificacao=classe,
        observado=observado,
        proporcao_observada=proporcao,
        proporcao_esperada=esperado,
        mad=mad,
        qui_quadrado=qui,
        qui_quadrado_critico=CRITICO_5PCT[gl],
        explicacao=_explicar(classe, digito, mad, n),
    )


def _explicar(classe: Classificacao, digito: int, mad: float, n: int) -> str:
    """Texto que acompanha o numero na tela.

    Escrito aqui, e nao no frontend, porque a ressalva e parte do resultado:
    um grafico de Benford sem ela convida exatamente a leitura que o teste nao
    sustenta.
    """
    qual = "primeiro" if digito == 1 else "segundo"
    base = (
        f"Distribuicao do {qual} digito em {n} contagens. "
        f"Desvio absoluto medio de {mad:.4f}. "
    )
    fim = {
        Classificacao.NORMAL: "Compativel com a distribuicao de Benford.",
        Classificacao.ATENCAO: (
            "Afastamento moderado. Afastamento tem causas benignas frequentes "
            "-- faixa estreita de tamanho das unidades, concentracao regional "
            "do voto, arredondamento -- e por si so nao indica irregularidade."
        ),
        Classificacao.DESVIO_ESTATISTICO: (
            "Afastamento alem do limiar adotado. Isto e um ponto de partida "
            "para conferencia, nao um achado: em contagem de votos o teste "
            "produz afastamento por motivos estruturais, e nao sustenta "
            "conclusao sobre fraude."
        ),
    }[classe]
    return base + fim
