"""Auditoria do resultado: as contas que fecham, e o peso do que destoa.

Esta camada responde a uma pergunta diferente da de `anomalias`. La se pergunta
"este lote destoa dos anteriores?". Aqui se pergunta "o que destoa teria como
mudar o resultado?" -- que e a pergunta que uma auditoria eleitoral de verdade
faz, e a unica cuja resposta tem consequencia.

A distincao importa porque desvio estatistico sem peso nao conclui nada. Um
lote com composicao muito fora do padrao, mas com 0,03% dos votos, nao muda
desfecho nem se for inteiramente fraudulento. Dizer "achamos 15 desvios" sem
dizer quanto eles pesam e produzir alarme sem informacao.

## As tres contas

1. **Fluxo do eleitorado** (`fluxo_do_eleitorado`). De onde vieram os votos
   validos novos entre dois turnos. Abstencao, brancos e nulos que deixaram de
   existir tem de aparecer como validos; o residuo dessa conta e verificavel e
   deve ser zero.

2. **Reconciliacao da bolsa** (`reconciliacao`). Os votos dos candidatos
   eliminados mais os validos novos formam tudo o que estava disponivel para
   os dois finalistas ganharem. A soma dos ganhos tem de bater com essa bolsa,
   e o residuo tambem deve ser zero.

3. **Alavancagem** (`alavancagem`). Quantos votos precisariam trocar de lado
   para empatar, e quanto volume os lotes marcados realmente carregam. A razao
   entre as duas coisas e o unico numero que diz se um achado e material.

## O que este modulo NAO faz

Nao conclui fraude, nem a descarta. Residuo zero prova que a aritmetica
publicada e internamente consistente -- nao prova que os votos que entraram
nela correspondem a vontade de quem votou, o que nenhuma estatistica sobre
totais agregados pode provar. Auditoria de urna, log e BU responde a isso;
este modulo responde ao que da para responder com o que o TSE publica.
"""
from __future__ import annotations

from dataclasses import dataclass, field

VERSAO = "auditoria-1.0.0"


@dataclass(frozen=True)
class FluxoDoEleitorado:
    """De onde sairam os votos validos novos entre dois turnos."""

    queda_abstencao: int
    queda_brancos: int
    queda_nulos: int
    aumento_validos: int

    @property
    def soma_das_origens(self) -> int:
        return self.queda_abstencao + self.queda_brancos + self.queda_nulos

    @property
    def residuo(self) -> int:
        """Zero quando a conta fecha. Qualquer outro valor e voto sem origem."""
        return self.soma_das_origens - self.aumento_validos

    @property
    def fecha(self) -> bool:
        return self.residuo == 0


@dataclass(frozen=True)
class Reconciliacao:
    """Tudo o que estava em disputa, contra tudo o que foi ganho."""

    votos_eliminados: int
    validos_novos: int
    ganhos: dict[str, int] = field(default_factory=dict)

    @property
    def bolsa(self) -> int:
        """Votos disponiveis para os finalistas ganharem no 2o turno."""
        return self.votos_eliminados + self.validos_novos

    @property
    def residuo(self) -> int:
        return self.bolsa - sum(self.ganhos.values())

    @property
    def fecha(self) -> bool:
        return self.residuo == 0

    def reparticao(self) -> dict[str, float]:
        """Fatia da bolsa que coube a cada finalista, em pontos percentuais."""
        if self.bolsa <= 0:
            return {}
        return {n: v * 100 / self.bolsa for n, v in self.ganhos.items()}


@dataclass(frozen=True)
class Alavancagem:
    """Peso do que foi marcado, contra o que seria preciso para virar."""

    margem: int
    validos: int
    lotes_marcados: int
    lotes_totais: int
    secoes_marcadas: int
    secoes_totais: int
    votos_marcados: int
    #: Votos de cada finalista dentro dos lotes marcados.
    marcados_por_candidato: dict[str, int] = field(default_factory=dict)

    @property
    def votos_para_empatar(self) -> int:
        """Votos que teriam de trocar de lado, nao de aparecer.

        E metade da margem: cada voto que muda de lado conta duas vezes, tira
        de um e poe no outro. Usar a margem inteira dobraria a exigencia e
        tornaria qualquer achado artificialmente inofensivo.
        """
        return abs(self.margem) // 2 + 1

    @property
    def fator(self) -> float:
        """Quantas vezes os lotes marcados cabem no necessario para empatar.

        Abaixo de 1, o achado nao tem como mudar o resultado nem no pior caso
        imaginavel -- aquele em que todo voto marcado e fraudulento e estava
        no lado errado.
        """
        if self.votos_para_empatar <= 0:
            return 0.0
        return self.votos_marcados / self.votos_para_empatar

    @property
    def material(self) -> bool:
        return self.fator >= 1.0

    def cenario_anular(self, lider: str, segundo: str) -> int:
        """Margem que sobraria se todo lote marcado fosse descartado."""
        return self.margem - (
            self.marcados_por_candidato.get(lider, 0)
            - self.marcados_por_candidato.get(segundo, 0)
        )

    def cenario_inverter(self, lider: str, segundo: str) -> int:
        """Margem que sobraria se todo voto marcado fosse para o segundo.

        E o pior caso possivel, e nao um cenario plausivel: supoe que cada voto
        dentro de um lote que destoou pertencia ao outro candidato. Existe para
        dar um limite superior ao estrago, nao para sugerir que foi assim.
        """
        do_lider = self.marcados_por_candidato.get(lider, 0)
        return self.margem - 2 * do_lider


def fluxo_do_eleitorado(primeiro: dict, segundo: dict) -> FluxoDoEleitorado:
    """Compara os agregados de dois turnos.

    Cada argumento e o corpo de `ResultadoAbrangencia` como a API devolve:
    `eleitorado.abstencao` e `votos.{brancos,nulos,validos}`.
    """
    e1, e2 = primeiro["eleitorado"], segundo["eleitorado"]
    v1, v2 = primeiro["votos"], segundo["votos"]
    return FluxoDoEleitorado(
        queda_abstencao=e1["abstencao"] - e2["abstencao"],
        queda_brancos=v1["brancos"] - v2["brancos"],
        queda_nulos=v1["nulos"] - v2["nulos"],
        aumento_validos=v2["validos"] - v1["validos"],
    )


def reconciliacao(primeiro: dict, segundo: dict) -> Reconciliacao:
    """Bolsa disponivel no 2o turno contra o que os finalistas ganharam."""
    finalistas = [c["numero"] for c in segundo["candidatos"]]
    por_numero_1 = {c["numero"]: c["votos"] for c in primeiro["candidatos"]}
    por_numero_2 = {c["numero"]: c["votos"] for c in segundo["candidatos"]}

    eliminados = sum(
        v for n, v in por_numero_1.items() if n not in finalistas
    )
    return Reconciliacao(
        votos_eliminados=eliminados,
        validos_novos=segundo["votos"]["validos"] - primeiro["votos"]["validos"],
        ganhos={
            n: por_numero_2.get(n, 0) - por_numero_1.get(n, 0) for n in finalistas
        },
    )


def alavancagem(
    blocos: list,
    marcados: set[int],
    *,
    margem: int,
    validos: int,
    secoes_totais: int,
    finalistas: tuple[str, str],
) -> Alavancagem:
    """Soma o volume dos lotes marcados e o compara com a margem.

    `blocos` sao os lotes de `analise.blocos`, `marcados` os `snapshot_id` que
    a deteccao classificou como desvio.
    """
    suspeitos = [b for b in blocos if b.snapshot_id in marcados]
    por_candidato = {
        n: sum(b.por_candidato.get(n, 0) for b in suspeitos) for n in finalistas
    }
    return Alavancagem(
        margem=margem,
        validos=validos,
        lotes_marcados=len(suspeitos),
        lotes_totais=len(blocos),
        secoes_marcadas=sum(b.secoes for b in suspeitos),
        secoes_totais=secoes_totais,
        votos_marcados=sum(b.votos for b in suspeitos),
        marcados_por_candidato=por_candidato,
    )
