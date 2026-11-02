"""Procura dado inserido depois e carimbado para dentro do horario.

As outras camadas perguntam se o numero fecha e se o caminho foi o normal.
Esta parte de uma hipotese adversarial explicita: **alguem fabricou boletins
durante a pausa de transmissao e os injetou com carimbo de hora anterior.**

Quem faz isso tem tres problemas, e cada um deixa marca diferente.

## 1. Precisa inventar hora, e hora inventada tem outra textura

O relogio de uma urna real produz segundos uniformes -- nada na realidade
prefere o 7 ao 3. Hora escolhida por pessoa ou gerada por script costuma
arredondar, repetir, ou concentrar. Daqui saem:

- uniformidade do ultimo digito dos segundos (`textura`);
- excesso de segundo zerado;
- latencias de transmissao exatamente repetidas;
- maior numero de secoes compartilhando o mesmo instante.

**Cuidado com o tamanho da amostra.** Com 500 mil secoes, qui-quadrado acusa
desvio de 0,3% como "significativo". Por isso o modulo devolve tambem o
tamanho do efeito, e e ele que decide.

## 2. Precisa que a aritmetica do tempo feche

Boletim nao pode chegar antes de ser emitido, nem ser emitido antes de a urna
encerrar. `impossibilidades` conta essas violacoes. Atencao a uma causa
benigna forte: relogio de urna no exterior corre em outro fuso, e quase toda
violacao real cai ali.

## 3. Precisa inserir o lote em algum lugar da fila

E aqui esta o teste que decide. Ordenando as secoes pelo instante em que o
boletim chegou a totalizacao, a votacao ao longo da fila varia **devagar**:
quem transmite as 19h e quem transmite as 21h sao regioes diferentes, e a
diferenca entre elas e geografica e suave.

Um lote inserido ocupa uma faixa contigua da fila e carrega uma votacao que
nao e a daquela posicao. Isso produz **degrau** -- salto brusco entre fatias
vizinhas --, nao rampa. `curva_de_chegada` mede a rampa; `degrau` procura o
salto.

O teste roda DENTRO de cada UF, e nao so no pais. Nacionalmente a curva mistura
o calendario de transmissao de 27 estados, o que suaviza qualquer degrau. E
roda tambem no 1o turno, como controle: a mesma UF, a mesma geografia, a mesma
ordem de transmissao, numa eleicao em que a hipotese nao esta em exame. Degrau
que aparece nos dois turnos e caracteristica do estado; degrau que aparece so
num e o que interessa.

## O que isto nao alcanca

Se o numero entrou errado na urna, antes de o boletim ser assinado, nenhum
teste de carimbo encontra nada -- os carimbos serao verdadeiros e o conteudo,
falso. E se a fabricacao foi feita com cuidado estatistico (segundos uniformes,
insercao espalhada pela fila em vez de contigua), estes testes tambem calam. O
que eles excluem e a fabricacao apressada, que e a esmagadora maioria dos casos
documentados na literatura.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime

from painel.analise.robusto import classe, mediana, mediana_e_mad

VERSAO = "insercao-1.0.0"

#: Fatias em que a fila de chegada e cortada. Vinte da 5% por fatia -- fino o
#: bastante para um lote de 25 mil secoes aparecer, grosso o bastante para
#: cada fatia ter votos de sobra para uma fatia estavel.
FATIAS = 20

#: UF com menos secoes que isto nao e cortada em vinte: cada fatia ficaria com
#: ruido maior que qualquer degrau.
MINIMO_SECOES_NA_UF = 2_000

#: Segundo zerado esperado numa distribuicao uniforme: 1 em 60.
ESPERADO_SEGUNDO_ZERO = 1 / 60


@dataclass(frozen=True, slots=True)
class Chegada:
    """Uma secao reduzida ao que o teste de fila usa."""

    uf: str
    municipio: str
    zona: int
    secao: int
    recebido_em: datetime
    votos: int
    do_alvo: int


@dataclass(frozen=True)
class Fatia:
    ordem: int
    de: datetime
    ate: datetime
    secoes: int
    votos: int
    fatia_alvo: float


@dataclass(frozen=True)
class Degrau:
    """Salto de votacao entre duas fatias vizinhas da fila."""

    uf: str
    entre: int
    salto: float
    instante: datetime
    votos_depois: int
    escore: float = 0.0
    classe_: str = ""


@dataclass(frozen=True)
class CurvaUf:
    uf: str
    secoes: int
    fatias: list[Fatia]
    amplitude: float
    maior_degrau: float
    #: O mesmo maior degrau medido no turno de controle, quando existe.
    degrau_controle: float | None = None

    @property
    def excesso_sobre_o_controle(self) -> float:
        """Quanto o degrau deste turno passa do degrau do turno de controle.

        E a grandeza que importa. Degrau grande nos dois turnos e o jeito
        daquela UF transmitir; degrau grande so aqui e o que se procura.
        """
        if self.degrau_controle is None:
            return 0.0
        return self.maior_degrau - self.degrau_controle


def curva_de_chegada(
    chegadas: Sequence[Chegada], *, fatias: int = FATIAS
) -> list[Fatia]:
    """Votacao do alvo ao longo da fila de chegada, em fatias iguais.

    A fatia de cada corte e ponderada pelos votos, e nao pela media das secoes:
    o que se quer saber e o que entrou no resultado, e secao de 40 votos nao
    pesa como uma de 400.
    """
    ordenada = sorted(
        chegadas, key=lambda c: (c.recebido_em, c.uf, c.municipio, c.zona, c.secao)
    )
    n = len(ordenada)
    if n < fatias:
        return []

    saida: list[Fatia] = []
    for i in range(fatias):
        corte = ordenada[n * i // fatias : n * (i + 1) // fatias]
        if not corte:
            continue
        votos = sum(c.votos for c in corte)
        saida.append(
            Fatia(
                ordem=i + 1,
                de=corte[0].recebido_em,
                ate=corte[-1].recebido_em,
                secoes=len(corte),
                votos=votos,
                fatia_alvo=sum(c.do_alvo for c in corte) / votos if votos else 0.0,
            )
        )
    return saida


def degraus(uf: str, fatias: Sequence[Fatia]) -> list[Degrau]:
    """Saltos entre fatias vizinhas, do maior para o menor."""
    saida = [
        Degrau(
            uf=uf,
            entre=b.ordem,
            salto=b.fatia_alvo - a.fatia_alvo,
            instante=b.de,
            votos_depois=b.votos,
        )
        for a, b in zip(fatias, fatias[1:])
    ]
    saida.sort(key=lambda d: -abs(d.salto))
    return saida


def curva_da_uf(
    uf: str,
    chegadas: Sequence[Chegada],
    *,
    controle: Sequence[Chegada] | None = None,
    fatias: int = FATIAS,
) -> CurvaUf | None:
    """Curva de uma UF, com o degrau do turno de controle ao lado."""
    if len(chegadas) < MINIMO_SECOES_NA_UF:
        return None
    f = curva_de_chegada(chegadas, fatias=fatias)
    if len(f) < 2:
        return None
    d = degraus(uf, f)
    valores = [x.fatia_alvo for x in f]

    degrau_controle = None
    if controle is not None and len(controle) >= MINIMO_SECOES_NA_UF:
        fc = curva_de_chegada(controle, fatias=fatias)
        if len(fc) >= 2:
            dc = degraus(uf, fc)
            degrau_controle = abs(dc[0].salto) if dc else None

    return CurvaUf(
        uf=uf,
        secoes=len(chegadas),
        fatias=f,
        amplitude=max(valores) - min(valores),
        maior_degrau=abs(d[0].salto) if d else 0.0,
        degrau_controle=degrau_controle,
    )


def marcar_degraus(curvas: Sequence[CurvaUf]) -> list[Degrau]:
    """Classifica os degraus de cada UF contra a distribuicao entre UFs.

    Uma UF cujo maior degrau destoa do maior degrau das outras e o que se
    procura. Quando ha turno de controle, o que entra na comparacao e o
    EXCESSO sobre o proprio controle, nao o degrau bruto.
    """
    if len(curvas) < 5:
        return []
    usa_controle = any(c.degrau_controle is not None for c in curvas)
    grandeza = [
        c.excesso_sobre_o_controle if usa_controle else c.maior_degrau
        for c in curvas
    ]
    centro, mad = mediana_e_mad(grandeza)
    if mad <= 0:
        return []

    marcados: list[Degrau] = []
    for c, g in zip(curvas, grandeza):
        z = 0.6745 * (g - centro) / mad
        nome = classe(z)
        if nome is None or z <= 0:
            continue
        pior = degraus(c.uf, c.fatias)[0]
        marcados.append(
            Degrau(
                uf=c.uf, entre=pior.entre, salto=pior.salto,
                instante=pior.instante, votos_depois=pior.votos_depois,
                escore=z, classe_=nome,
            )
        )
    marcados.sort(key=lambda d: -d.escore)
    return marcados


# ---------------------------------------------------------------------------
# Textura dos carimbos
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Textura:
    """A aparencia estatistica dos carimbos de hora."""

    campo: str
    amostra: int
    #: Qui-quadrado do ultimo digito dos segundos, 9 graus de liberdade.
    qui_quadrado: float
    #: Maior desvio relativo de um digito, em pontos percentuais.
    maior_desvio: float
    segundo_zero: float
    distintos: int
    maior_simultaneidade: int
    versao: str = VERSAO

    @property
    def leitura(self) -> str:
        """Le o tamanho do efeito, nao so a significancia.

        Com meio milhao de observacoes o qui-quadrado passa de 27,9 com
        desvios de um terco de ponto percentual, que nao sao nada. O que
        decide e `maior_desvio`.
        """
        if self.maior_desvio < 0.5:
            return (
                "Segundos indistinguiveis de uniformes. O maior desvio e de "
                f"{self.maior_desvio:.2f} ponto percentual sobre 10% esperados"
                + (
                    f" -- o qui-quadrado de {self.qui_quadrado:.0f} vem do "
                    "tamanho da amostra, nao do tamanho do desvio."
                    if self.qui_quadrado > 27.9 else "."
                )
            )
        if self.maior_desvio < 2.0:
            return (
                f"Desvio de {self.maior_desvio:.2f} ponto percentual num "
                "digito. Pequeno, porem acima do ruido: vale olhar se ele se "
                "concentra em alguma UF ou faixa de horario."
            )
        return (
            f"Desvio de {self.maior_desvio:.2f} pontos percentuais num digito "
            "dos segundos. Merece investigacao adicional: relogio real nao "
            "prefere digito."
        )


def textura(campo: str, instantes: Sequence[datetime]) -> Textura:
    """Mede a aparencia dos carimbos de um campo de hora."""
    if not instantes:
        return Textura(campo, 0, 0.0, 0.0, 0.0, 0, 0)

    digitos: Counter[int] = Counter(i.second % 10 for i in instantes)
    n = len(instantes)
    esperado = n / 10
    qui = sum((digitos.get(d, 0) - esperado) ** 2 / esperado for d in range(10))
    maior = max(abs(digitos.get(d, 0) / n * 100 - 10.0) for d in range(10))

    repetidos: Counter[datetime] = Counter(instantes)
    return Textura(
        campo=campo,
        amostra=n,
        qui_quadrado=qui,
        maior_desvio=maior,
        segundo_zero=sum(1 for i in instantes if i.second == 0) / n,
        distintos=len(repetidos),
        maior_simultaneidade=max(repetidos.values()),
    )


# ---------------------------------------------------------------------------
# Impossibilidades de tempo
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Impossibilidade:
    tipo: str
    secoes: int
    votos: int
    por_uf: dict[str, int]
    pior: str
    explicacao: str


@dataclass(frozen=True)
class Relatorio:
    """Saida completa da camada."""

    secoes: int
    alvo: str
    impossibilidades: list[Impossibilidade]
    texturas: list[Textura]
    curva_nacional: list[Fatia]
    curvas_por_uf: list[CurvaUf]
    degraus_marcados: list[Degrau]
    versao: str = VERSAO
    parametros: dict = field(default_factory=dict)

    @property
    def amplitude_nacional(self) -> float:
        if not self.curva_nacional:
            return 0.0
        v = [f.fatia_alvo for f in self.curva_nacional]
        return max(v) - min(v)

    @property
    def maior_degrau_nacional(self) -> float:
        d = degraus("BR", self.curva_nacional)
        return abs(d[0].salto) if d else 0.0

    @property
    def leitura(self) -> str:
        if not self.curva_nacional:
            return "Sem dados de chegada para montar a fila."
        amp = self.amplitude_nacional * 100
        deg = self.maior_degrau_nacional * 100
        if not self.degraus_marcados:
            return (
                f"A votacao varia {amp:.1f} pontos ao longo da fila de "
                f"chegada, e o maior salto entre fatias vizinhas e de "
                f"{deg:.2f} ponto. Nenhuma UF apresenta degrau fora da curva "
                "das demais. Um lote inserido numa posicao da fila produziria "
                "degrau, e nao rampa."
            )
        ufs = ", ".join(d.uf for d in self.degraus_marcados[:5])
        return (
            f"A votacao varia {amp:.1f} pontos ao longo da fila. "
            f"{len(self.degraus_marcados)} UFs apresentam degrau acima da "
            f"curva das demais ({ufs}). Merece investigacao adicional: olhar "
            "o que chegou naquele instante nessas UFs."
        )


def impossibilidades(
    linhas: Sequence[dict], *, limite_por_uf: int = 10
) -> list[Impossibilidade]:
    """Violacoes da ordem dos instantes.

    Recebe dicionarios crus da consulta em vez de objetos: sao cinco campos de
    hora por secao e construir meio milhao de objetos para contar violacao nao
    se paga.
    """
    regras = (
        (
            "recebido_antes_de_emitido",
            lambda l: l["recebido_em"] and l["emitido_em"]
            and l["recebido_em"] < l["emitido_em"],
            "boletim chegou a totalizacao antes de a urna o emitir",
        ),
        (
            "emitido_antes_de_encerrado",
            lambda l: l["emitido_em"] and l["encerrada_em"]
            and l["emitido_em"] < l["encerrada_em"],
            "boletim emitido antes de a urna encerrar",
        ),
        (
            "encerrado_antes_de_aberto",
            lambda l: l["encerrada_em"] and l["aberta_em"]
            and l["encerrada_em"] < l["aberta_em"],
            "urna encerrada antes de ser aberta",
        ),
        (
            "carga_depois_da_abertura",
            lambda l: l["carga_em"] and l["aberta_em"]
            and l["carga_em"] > l["aberta_em"],
            "urna carregada depois de ja estar aberta para votacao",
        ),
    )

    saida: list[Impossibilidade] = []
    for tipo, viola, explicacao in regras:
        atingidas = [l for l in linhas if viola(l)]
        if not atingidas:
            continue
        por_uf: Counter[str] = Counter(l["uf"] for l in atingidas)
        dominante = por_uf.most_common(1)[0]
        saida.append(
            Impossibilidade(
                tipo=tipo,
                secoes=len(atingidas),
                votos=sum(l["votos_nominais"] for l in atingidas),
                por_uf=dict(por_uf.most_common(limite_por_uf)),
                pior=f"{dominante[0]} com {dominante[1]} de {len(atingidas)}",
                explicacao=explicacao,
            )
        )
    return saida


def analisar(
    chegadas: Sequence[Chegada],
    alvo: str,
    *,
    controle_por_uf: dict[str, Sequence[Chegada]] | None = None,
    texturas: Sequence[Textura] = (),
    impossiveis: Sequence[Impossibilidade] = (),
    fatias: int = FATIAS,
) -> Relatorio:
    """Monta o relatorio da camada a partir das chegadas de um pleito."""
    por_uf: dict[str, list[Chegada]] = defaultdict(list)
    for c in chegadas:
        por_uf[c.uf].append(c)

    curvas: list[CurvaUf] = []
    for uf, lista in sorted(por_uf.items()):
        c = curva_da_uf(
            uf, lista,
            controle=(controle_por_uf or {}).get(uf),
            fatias=fatias,
        )
        if c is not None:
            curvas.append(c)

    return Relatorio(
        secoes=len(chegadas),
        alvo=alvo,
        impossibilidades=list(impossiveis),
        texturas=list(texturas),
        curva_nacional=curva_de_chegada(chegadas, fatias=fatias),
        curvas_por_uf=curvas,
        degraus_marcados=marcar_degraus(curvas),
        parametros={
            "fatias": fatias,
            "minimo_secoes_na_uf": MINIMO_SECOES_NA_UF,
            "com_controle": controle_por_uf is not None,
        },
    )
