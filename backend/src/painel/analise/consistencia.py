"""Conferencias de consistencia interna sobre os numeros publicados.

Ao contrario de Benford, aqui nao ha interpretacao: sao **identidades**. Votos
validos somados a brancos e nulos dao o total, ou nao dao. Quando nao dao, ha
algo errado -- no nosso parser, na nossa gravacao, ou no arquivo recebido --,
e saber qual dos tres e trabalho de conferencia, nao de estatistica.

E por isso que esta camada vale mais que a de Benford na noite da apuracao: o
que ela acusa e verificavel, e o que ela nao acusa nao precisa de ressalva.

## Severidade

- `GRAVE`: identidade aritmetica quebrada. Nao ha causa benigna conhecida.
- `ATENCAO`: divergencia dentro do que a origem pode produzir legitimamente --
  arredondamento publicado, ou abrangencias geradas em instantes diferentes.
- `OK`: conferido e fechado.

## A nao atomicidade, que e a armadilha principal

O TSE nao publica um instantaneo atomico do pais: cada arquivo de abrangencia
e gerado no seu proprio momento. Somar as 27 UFs e comparar com o nacional
PRECISA tolerar diferenca, porque as 28 leituras nao sao do mesmo instante.
Tratar isso como erro faria o painel acusar divergencia a noite inteira e
treinaria quem opera a ignorar o alarme -- que e o oposto do que a camada
existe para fazer.

Por isso a conferencia entre abrangencias devolve a MAGNITUDE da divergencia
e a distancia temporal entre as leituras, e so escala a severidade quando a
diferenca e grande demais para ser explicada pela defasagem.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from enum import Enum

#: Versao do algoritmo, gravada em todo evento. Mexer nos limiares depois da
#: apuracao invalidaria a comparacao entre eventos da mesma noite.
VERSAO = "consistencia-1.0.0"


class Severidade(str, Enum):
    OK = "OK"
    ATENCAO = "ATENCAO"
    GRAVE = "GRAVE"


@dataclass(frozen=True)
class Conferencia:
    """Uma verificacao, com tudo que a especificacao (§ Analise) exige."""

    tipo: str
    severidade: Severidade
    score: float
    explicacao: str
    parametros: dict = field(default_factory=dict)
    versao: str = VERSAO

    @property
    def ok(self) -> bool:
        return self.severidade is Severidade.OK


@dataclass(frozen=True)
class Candidato:
    numero: str
    votos: int
    #: Percentual publicado pelo TSE. Nunca recalculado por nos.
    percentual: Decimal | None = None


@dataclass(frozen=True)
class Totais:
    """Espelha `_TotaisMixin`, sem depender do SQLAlchemy.

    Desacoplado de proposito: a conferencia deve poder rodar sobre um payload
    recem-lido, sobre uma linha do banco ou sobre um caso de teste escrito a
    mao, sem que nenhum dos tres precise do outro.
    """

    secoes_totais: int = 0
    secoes_totalizadas: int = 0
    secoes_nao_totalizadas: int = 0
    pct_secoes_totalizadas: Decimal = Decimal(0)
    eleitorado: int = 0
    comparecimento: int = 0
    abstencao: int = 0
    #: Eleitorado das secoes INSTALADAS (`e.esi` no payload do TSE).
    #:
    #: Comparecimento e abstencao fecham contra ESTE numero, nao contra o
    #: eleitorado total: quem esta numa secao que nao foi instalada nao
    #: comparece nem se abstem. No exterior do 1o turno de 2026 eram 423
    #: eleitores, e tratar isso como erro produziria alarme a noite inteira.
    eleitorado_instalado: int | None = None
    #: Eleitorado das secoes NAO instaladas (`e.esni`).
    eleitorado_nao_instalado: int | None = None
    total_votos: int = 0
    votos_validos: int = 0
    votos_brancos: int = 0
    votos_nulos: int = 0


#: Tolerancia do percentual publicado, em pontos. O TSE publica com duas
#: casas; 0,01 cobre o arredondamento sem esconder erro de verdade.
TOLERANCIA_PCT = Decimal("0.011")

#: Divergencia entre a soma das UFs e o nacional, como fracao do nacional.
#: Abaixo disto a defasagem entre leituras explica; acima, nao.
TOLERANCIA_SOMA = 0.02


def _identidade(
    tipo: str, esquerda: int, direita: int, texto: str, parametros: dict
) -> Conferencia:
    """Conferencia de igualdade exata entre dois inteiros."""
    delta = esquerda - direita
    if delta == 0:
        return Conferencia(
            tipo=tipo,
            severidade=Severidade.OK,
            score=0.0,
            explicacao=f"{texto}: confere.",
            parametros=parametros,
        )
    base = max(abs(direita), 1)
    return Conferencia(
        tipo=tipo,
        severidade=Severidade.GRAVE,
        score=abs(delta) / base,
        explicacao=(
            f"{texto}: diferenca de {delta:+d}. E identidade aritmetica, "
            "nao estimativa -- nao ha causa benigna conhecida."
        ),
        parametros={**parametros, "diferenca": delta},
    )


def conferir_totais(
    totais: Totais, candidatos: list[Candidato] | None = None
) -> list[Conferencia]:
    """Identidades internas de uma abrangencia, num instante."""
    c: list[Conferencia] = []

    c.append(
        _identidade(
            "votos_fecham",
            totais.votos_validos + totais.votos_brancos + totais.votos_nulos,
            totais.total_votos,
            "validos + brancos + nulos = total de votos",
            {
                "validos": totais.votos_validos,
                "brancos": totais.votos_brancos,
                "nulos": totais.votos_nulos,
                "total": totais.total_votos,
            },
        )
    )

    c.append(
        _identidade(
            "secoes_fecham",
            totais.secoes_totalizadas + totais.secoes_nao_totalizadas,
            totais.secoes_totais,
            "totalizadas + nao totalizadas = secoes totais",
            {
                "totalizadas": totais.secoes_totalizadas,
                "nao_totalizadas": totais.secoes_nao_totalizadas,
                "totais": totais.secoes_totais,
            },
        )
    )

    c.extend(_conferir_eleitorado(totais))

    # Desigualdades: nao sao identidades, mas violar qualquer uma delas e
    # impossivel por construcao da urna.
    if totais.secoes_totalizadas > totais.secoes_totais:
        c.append(
            Conferencia(
                tipo="secoes_excedem_o_total",
                severidade=Severidade.GRAVE,
                score=(totais.secoes_totalizadas - totais.secoes_totais)
                / max(totais.secoes_totais, 1),
                explicacao=(
                    f"{totais.secoes_totalizadas} secoes totalizadas contra "
                    f"{totais.secoes_totais} existentes."
                ),
                parametros={
                    "totalizadas": totais.secoes_totalizadas,
                    "totais": totais.secoes_totais,
                },
            )
        )

    if totais.total_votos > totais.comparecimento > 0:
        c.append(
            Conferencia(
                tipo="votos_excedem_comparecimento",
                severidade=Severidade.GRAVE,
                score=(totais.total_votos - totais.comparecimento)
                / max(totais.comparecimento, 1),
                explicacao=(
                    f"{totais.total_votos} votos contra "
                    f"{totais.comparecimento} comparecimentos."
                ),
                parametros={
                    "votos": totais.total_votos,
                    "comparecimento": totais.comparecimento,
                },
            )
        )

    if candidatos:
        c.append(
            _identidade(
                "candidatos_somam_validos",
                sum(x.votos for x in candidatos),
                totais.votos_validos,
                "soma dos candidatos = votos validos",
                {
                    "soma_candidatos": sum(x.votos for x in candidatos),
                    "validos": totais.votos_validos,
                },
            )
        )
        c.extend(_conferir_percentuais(totais, candidatos))

    c.append(_conferir_pct_secoes(totais))
    return c


def _conferir_eleitorado(totais: Totais) -> list[Conferencia]:
    """Comparecimento e abstencao fecham contra o eleitorado INSTALADO.

    Descoberto rodando a conferencia contra o 1o turno real: no exterior,
    `comparecimento + abstencao` ficava 423 abaixo do eleitorado total, e a
    diferenca e exatamente `e.esni` -- eleitores de secoes que nao chegaram a
    ser instaladas. Nao comparecem nem se abstem, e nenhuma das duas colunas
    os contem.

    A versao anterior desta funcao tratava isso como identidade quebrada. Teria
    acusado GRAVE no nacional a noite inteira, pela unica razao de o pais
    incluir o exterior -- e alarme permanente ensina a ignorar alarme.

    Quando o eleitorado instalado e conhecido, a conferencia volta a ser
    identidade exata. Quando nao e, resta a desigualdade: faltar e explicavel,
    sobrar nao.
    """
    comparecidos = totais.comparecimento + totais.abstencao
    base = {
        "comparecimento": totais.comparecimento,
        "abstencao": totais.abstencao,
        "eleitorado": totais.eleitorado,
        "instalado": totais.eleitorado_instalado,
    }

    if totais.eleitorado_instalado is not None:
        c = [
            _identidade(
                "eleitorado_fecha",
                comparecidos,
                totais.eleitorado_instalado,
                "comparecimento + abstencao = eleitorado instalado",
                base,
            )
        ]
        if totais.eleitorado_nao_instalado is not None:
            c.append(
                _identidade(
                    "eleitorado_instalado_fecha",
                    totais.eleitorado_instalado + totais.eleitorado_nao_instalado,
                    totais.eleitorado,
                    "instalado + nao instalado = eleitorado total",
                    base,
                )
            )
        return c

    # Sem o numero de instalados, so cabe a desigualdade.
    sobra = comparecidos - totais.eleitorado
    if sobra > 0:
        return [
            Conferencia(
                tipo="eleitorado_fecha",
                severidade=Severidade.GRAVE,
                score=sobra / max(totais.eleitorado, 1),
                explicacao=(
                    f"comparecimento + abstencao excede o eleitorado em {sobra}. "
                    "Sobrar e impossivel: nao ha a quem atribuir esses eleitores."
                ),
                parametros={**base, "diferenca": sobra},
            )
        ]
    if sobra == 0:
        return [
            Conferencia(
                tipo="eleitorado_fecha",
                severidade=Severidade.OK,
                score=0.0,
                explicacao="comparecimento + abstencao = eleitorado: confere.",
                parametros=base,
            )
        ]
    return [
        Conferencia(
            tipo="eleitorado_fecha",
            severidade=Severidade.OK,
            score=0.0,
            explicacao=(
                f"comparecimento + abstencao fica {-sobra} abaixo do eleitorado. "
                "Esperado: e o eleitorado de secoes nao instaladas, que nao "
                "comparece nem se abstem."
            ),
            parametros={**base, "diferenca": sobra},
        )
    ]


def _conferir_pct_secoes(totais: Totais) -> Conferencia:
    """O percentual publicado bate com a razao das secoes?

    `ATENCAO` e nao `GRAVE` quando foge: o TSE publica arredondado, e a
    diferenca pode ser dele, nao nossa.
    """
    if totais.secoes_totais <= 0:
        return Conferencia(
            tipo="pct_secoes",
            severidade=Severidade.OK,
            score=0.0,
            explicacao="sem secoes para conferir.",
            parametros={},
        )
    calculado = (
        Decimal(totais.secoes_totalizadas) * 100 / Decimal(totais.secoes_totais)
    )
    delta = abs(calculado - Decimal(totais.pct_secoes_totalizadas))
    if delta <= TOLERANCIA_PCT:
        return Conferencia(
            tipo="pct_secoes",
            severidade=Severidade.OK,
            score=0.0,
            explicacao="percentual de secoes confere com a razao publicada.",
            parametros={"publicado": str(totais.pct_secoes_totalizadas)},
        )
    return Conferencia(
        tipo="pct_secoes",
        severidade=Severidade.ATENCAO,
        score=float(delta),
        explicacao=(
            f"percentual publicado {totais.pct_secoes_totalizadas} contra "
            f"{calculado:.4f} calculado da razao. Diferenca de {delta:.4f} "
            "ponto(s); acima do arredondamento esperado."
        ),
        parametros={
            "publicado": str(totais.pct_secoes_totalizadas),
            "calculado": f"{calculado:.4f}",
        },
    )


def _conferir_percentuais(
    totais: Totais, candidatos: list[Candidato]
) -> list[Conferencia]:
    """Percentual publicado por candidato contra votos sobre validos."""
    if totais.votos_validos <= 0:
        return []
    fora: list[str] = []
    pior = Decimal(0)
    for cand in candidatos:
        if cand.percentual is None:
            continue
        calculado = Decimal(cand.votos) * 100 / Decimal(totais.votos_validos)
        delta = abs(calculado - cand.percentual)
        if delta > TOLERANCIA_PCT:
            fora.append(f"{cand.numero} ({delta:.4f})")
            pior = max(pior, delta)
    if not fora:
        return [
            Conferencia(
                tipo="percentual_por_candidato",
                severidade=Severidade.OK,
                score=0.0,
                explicacao="percentuais publicados conferem com votos/validos.",
                parametros={},
            )
        ]
    return [
        Conferencia(
            tipo="percentual_por_candidato",
            severidade=Severidade.ATENCAO,
            score=float(pior),
            explicacao=(
                "percentual publicado diverge de votos/validos em: "
                + ", ".join(fora)
                + ". Pode ser arredondamento da origem."
            ),
            parametros={"candidatos": fora},
        )
    ]


def conferir_soma_das_ufs(
    nacional: Totais,
    ufs: dict[str, Totais],
    defasagem_s: float | None = None,
) -> list[Conferencia]:
    """A soma das UFs bate com o nacional?

    **Tolera diferenca de proposito.** As 28 leituras nao sao do mesmo
    instante: o TSE gera cada arquivo de abrangencia no seu proprio momento, e
    enquanto a apuracao corre o nacional e a soma das UFs estao sempre um
    pouco defasados. Exigir igualdade aqui produziria alarme a noite inteira.
    """
    c: list[Conferencia] = []
    campos = (
        ("votos_validos", "votos validos"),
        ("total_votos", "total de votos"),
        ("secoes_totalizadas", "secoes totalizadas"),
        ("secoes_totais", "secoes totais"),
    )

    for campo, rotulo in campos:
        soma = sum(getattr(t, campo) for t in ufs.values())
        alvo = getattr(nacional, campo)
        delta = soma - alvo
        fracao = abs(delta) / max(abs(alvo), 1)

        if delta == 0:
            sev, texto = Severidade.OK, f"soma das UFs confere com o nacional em {rotulo}."
        elif campo == "secoes_totais" or fracao > TOLERANCIA_SOMA:
            # `secoes_totais` nao muda durante a apuracao: divergir nele nao
            # tem explicacao temporal, so erro.
            sev = Severidade.GRAVE
            texto = (
                f"soma das UFs em {rotulo} difere do nacional em {delta:+d} "
                f"({fracao:.2%}), alem do que a defasagem entre leituras "
                "explica."
            )
        else:
            sev = Severidade.ATENCAO
            texto = (
                f"soma das UFs em {rotulo} difere do nacional em {delta:+d} "
                f"({fracao:.2%}). Compativel com leituras de instantes "
                "diferentes, que e o normal durante a apuracao."
            )

        c.append(
            Conferencia(
                tipo=f"soma_ufs_{campo}",
                severidade=sev,
                score=fracao,
                explicacao=texto,
                parametros={
                    "soma_ufs": soma,
                    "nacional": alvo,
                    "diferenca": delta,
                    "ufs": len(ufs),
                    "defasagem_s": defasagem_s,
                },
            )
        )

    if len(ufs) not in (0, 27, 28):
        # 27 UFs, ou 28 com o exterior (`zz`).
        c.append(
            Conferencia(
                tipo="cobertura_das_ufs",
                severidade=Severidade.ATENCAO,
                score=abs(27 - len(ufs)) / 27,
                explicacao=(
                    f"{len(ufs)} unidades somadas; esperado 27, ou 28 com o "
                    "exterior. A soma esta incompleta e as conferencias acima "
                    "divergem por isso."
                ),
                parametros={"ufs": sorted(ufs)},
            )
        )
    return c


def conferir_progressao(
    anterior: Totais,
    atual: Totais,
    candidatos_antes: dict[str, int] | None = None,
    candidatos_agora: dict[str, int] | None = None,
    totalizado_antes: datetime | None = None,
    totalizado_agora: datetime | None = None,
) -> list[Conferencia]:
    """Entre duas leituras da MESMA abrangencia, nada pode retroceder.

    Voto apurado nao volta atras, e secao totalizada nao destotaliza. Se o
    painel mostrar o contador andando para tras, ou a origem corrigiu algo --
    o que e noticia e precisa de registro -- ou nos embaralhamos a ordem dos
    snapshots, que e defeito nosso.

    Retificacao e recontagem EXISTEM e sao legitimas. Por isso o evento
    registra o fato e a magnitude; interpretar e de quem olha, nao daqui.
    """
    c: list[Conferencia] = []

    for campo, rotulo in (
        ("secoes_totalizadas", "secoes totalizadas"),
        ("votos_validos", "votos validos"),
        ("total_votos", "total de votos"),
    ):
        antes, agora = getattr(anterior, campo), getattr(atual, campo)
        if agora >= antes:
            c.append(
                Conferencia(
                    tipo=f"progressao_{campo}",
                    severidade=Severidade.OK,
                    score=0.0,
                    explicacao=f"{rotulo} nao retrocedeu.",
                    parametros={"antes": antes, "agora": agora},
                )
            )
        else:
            c.append(
                Conferencia(
                    tipo=f"progressao_{campo}",
                    severidade=Severidade.GRAVE,
                    score=(antes - agora) / max(antes, 1),
                    explicacao=(
                        f"{rotulo} caiu de {antes} para {agora}. Pode ser "
                        "retificacao da origem ou snapshot fora de ordem; o "
                        "fato fica registrado, a interpretacao nao e daqui."
                    ),
                    parametros={"antes": antes, "agora": agora},
                )
            )

    if candidatos_antes and candidatos_agora:
        caidos = {
            n: (v, candidatos_agora.get(n, 0))
            for n, v in candidatos_antes.items()
            if candidatos_agora.get(n, 0) < v
        }
        c.append(
            Conferencia(
                tipo="progressao_por_candidato",
                severidade=Severidade.OK if not caidos else Severidade.GRAVE,
                score=0.0
                if not caidos
                else max((a - d) / max(a, 1) for a, d in caidos.values()),
                explicacao=(
                    "nenhum candidato perdeu votos entre as leituras."
                    if not caidos
                    else "candidatos com queda de votos: "
                    + ", ".join(f"{n} ({a} -> {d})" for n, (a, d) in caidos.items())
                ),
                parametros={"caidos": {n: list(v) for n, v in caidos.items()}},
            )
        )

    if totalizado_antes and totalizado_agora and totalizado_agora < totalizado_antes:
        c.append(
            Conferencia(
                tipo="horario_retrocedeu",
                severidade=Severidade.GRAVE,
                score=(totalizado_antes - totalizado_agora).total_seconds(),
                explicacao=(
                    f"horario de totalizacao voltou de {totalizado_antes} para "
                    f"{totalizado_agora}. Quase sempre e leitura nossa fora de "
                    "ordem, e nao a origem."
                ),
                parametros={
                    "antes": totalizado_antes.isoformat(),
                    "agora": totalizado_agora.isoformat(),
                },
            )
        )

    return c


def pior_severidade(conferencias: list[Conferencia]) -> Severidade:
    """A severidade que resume um conjunto."""
    if any(x.severidade is Severidade.GRAVE for x in conferencias):
        return Severidade.GRAVE
    if any(x.severidade is Severidade.ATENCAO for x in conferencias):
        return Severidade.ATENCAO
    return Severidade.OK
