"""Blocos: o que entrou entre duas leituras consecutivas.

Toda a analise de padrao deste painel trabalha sobre blocos, e nao sobre o
acumulado. A razao e simples: o acumulado e uma media corrida de tudo que ja
entrou, e media corrida esconde o que se quer ver. Um lote de um milhao de
votos com composicao muito diferente do resto mal mexe num acumulado de cem
milhoes -- e e exatamente esse lote que uma auditoria quer olhar.

E a mesma logica da carta de controle em auditoria de processo: observa-se a
amostra que acabou de sair da linha, nao a media historica da fabrica.

## O relogio e o do TSE

A duracao de um bloco sai de `totalizado_em`, nunca do horario em que nos
coletamos. Se a nossa coleta travar cinco minutos e voltar, o `coletado_em`
registra um salto que nao existiu na apuracao -- e a camada de analise leria
uma falha nossa como mudanca de ritmo do TSE.

## O que e um bloco valido

Duas leituras consecutivas da MESMA abrangencia, com `totalizado_em`
estritamente crescente e pelo menos um voto a mais. Leitura repetida sem dado
novo -- o caso mais comum, porque o painel consulta mais rapido do que o TSE
publica -- nao gera bloco: ela nao e um lote de zero votos, e sim ausencia de
lote, e conta-la como zero afundaria qualquer media.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

VERSAO = "blocos-1.0.0"


@dataclass(frozen=True)
class Leitura:
    """Um snapshot, reduzido ao que a analise de padrao usa."""

    snapshot_id: int
    totalizado_em: datetime | None
    secoes_totalizadas: int
    votos_validos: int
    por_candidato: dict[str, int] = field(default_factory=dict)


@dataclass(frozen=True)
class Bloco:
    """O lote que entrou entre duas leituras."""

    #: Snapshot que fecha o bloco. E a ele que um evento se ancora.
    snapshot_id: int
    inicio: datetime
    fim: datetime
    duracao_s: float
    secoes: int
    votos: int
    por_candidato: dict[str, int]

    @property
    def votos_por_minuto(self) -> float:
        return self.votos * 60 / self.duracao_s if self.duracao_s > 0 else 0.0

    @property
    def secoes_por_minuto(self) -> float:
        return self.secoes * 60 / self.duracao_s if self.duracao_s > 0 else 0.0

    @property
    def votos_por_secao(self) -> float:
        return self.votos / self.secoes if self.secoes > 0 else 0.0

    def fracao(self, numero: str) -> float:
        """Fatia do candidato DENTRO deste bloco.

        E a medida central da analise de padrao. O percentual acumulado anda
        devagar por construcao; a fatia por bloco mexe a cada lote e mostra de
        onde veio cada deslocamento do placar.
        """
        return self.por_candidato.get(numero, 0) / self.votos if self.votos else 0.0


def montar(leituras: list[Leitura]) -> list[Bloco]:
    """Serie de blocos a partir de leituras da mesma abrangencia.

    Ordena por `totalizado_em` antes de diferenciar: snapshot fora de ordem
    produziria bloco negativo, e voto negativo nao existe.
    """
    validas = [l for l in leituras if l.totalizado_em is not None]
    validas.sort(key=lambda l: (l.totalizado_em, l.snapshot_id))

    blocos: list[Bloco] = []
    for antes, agora in zip(validas, validas[1:]):
        assert antes.totalizado_em and agora.totalizado_em
        duracao = (agora.totalizado_em - antes.totalizado_em).total_seconds()
        if duracao <= 0:
            # Mesmo instante de totalizacao: e a mesma foto publicada de novo,
            # nao um lote instantaneo.
            continue

        votos = agora.votos_validos - antes.votos_validos
        if votos <= 0:
            continue

        numeros = set(antes.por_candidato) | set(agora.por_candidato)
        delta = {
            n: agora.por_candidato.get(n, 0) - antes.por_candidato.get(n, 0)
            for n in numeros
        }
        # Candidato com delta negativo indica retificacao da origem ou leitura
        # fora de ordem. O bloco e descartado da analise de padrao, mas o fato
        # nao se perde: a camada de consistencia o registra como evento.
        if any(v < 0 for v in delta.values()):
            continue

        blocos.append(
            Bloco(
                snapshot_id=agora.snapshot_id,
                inicio=antes.totalizado_em,
                fim=agora.totalizado_em,
                duracao_s=duracao,
                secoes=max(0, agora.secoes_totalizadas - antes.secoes_totalizadas),
                votos=votos,
                por_candidato=delta,
            )
        )
    return blocos


def candidatos_relevantes(blocos: list[Bloco], minimo: float = 0.05) -> list[str]:
    """Quem tem peso suficiente para a analise por bloco fazer sentido.

    Candidato com fracao minuscula tem serie dominada por ruido de
    arredondamento: um voto a mais ou a menos move a fatia dele em varios por
    cento, e todo detector acusaria desvio o tempo todo.
    """
    total = sum(b.votos for b in blocos)
    if total <= 0:
        return []
    somado: dict[str, int] = {}
    for b in blocos:
        for n, v in b.por_candidato.items():
            somado[n] = somado.get(n, 0) + v
    return sorted(
        (n for n, v in somado.items() if v / total >= minimo),
        key=lambda n: -somado[n],
    )
