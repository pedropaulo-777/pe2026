"""Deteccao de mudanca de padrao na serie de blocos.

**Nada aqui afirma fraude.** Os eventos dizem "este lote destoa dos anteriores"
e nada alem disso. Lote que destoa tem causas benignas frequentes e bem
conhecidas -- uma capital inteira totalizando de uma vez muda a composicao do
lote legitimamente, porque capital vota diferente do interior; o voto do
exterior chega em bloco e vota muito diferente do pais; municipios pequenos
fecham cedo e grandes fecham tarde. Por isso cada evento carrega, no proprio
texto, as causas benignas do seu tipo.

O valor do modulo nao esta em concluir, e em **registrar com timestamp e
parametros** o momento em que algo mudou, para que a conferencia posterior
tenha onde olhar em vez de depender de alguem ter reparado ao vivo.

## As tecnicas, e por que estas

**Escore-z robusto (mediana e MAD).** Media e desvio-padrao sao arrastados
pelo proprio ponto extremo que se quer detectar: um lote gigantesco infla o
desvio-padrao e passa a parecer normal. Mediana e desvio absoluto mediano nao
se movem com ate metade da amostra contaminada. O fator 0,6745 converte MAD
para a escala do desvio-padrao de uma normal, e 3,5 e o limiar classico de
Iglewicz e Hoaglin.

**Deteccao de degrau por duas janelas.** Escore-z pega o ponto fora da
curva; nao pega a mudanca de PATAMAR, que e o padrao que mais importa numa
apuracao. Compara-se a mediana dos lotes logo antes de um ponto com a dos
logo depois: deriva lenta deixa as duas janelas parecidas e nao dispara,
mudanca de patamar as separa.

A primeira versao usava CUSUM contra o inicio da apuracao, e estava errada
por construcao aqui -- numa apuracao a composicao DEVE mudar ao longo da
noite, porque as regioes nao totalizam no mesmo ritmo. O detector acusava
deslocamento sustentado em sete de oito series bem-comportadas de teste.

**Aquecimento.** Nenhum detector opera antes de `MINIMO_HISTORICO` blocos. No
comeco da apuracao a referencia e feita de meia duzia de lotes e qualquer
coisa parece desvio -- e o comeco e justamente quando poucos municipios
pequenos dominam a amostra.
"""
from __future__ import annotations

import statistics
from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum

from .blocos import Bloco, candidatos_relevantes

VERSAO = "anomalias-1.0.0"


class Classe(str, Enum):
    NORMAL = "NORMAL"
    ATENCAO = "ATENCAO"
    DESVIO_ESTATISTICO = "DESVIO_ESTATISTICO"


#: Blocos necessarios antes de qualquer detector opinar.
#:
#: 30, e nao uma duzia. O MAD de doze pontos colapsa por acaso com frequencia
#: -- uma serie limpa de teste produziu MAD de 1,7 onde a dispersao real era
#: cinco vezes maior, e um lote a 5% da mediana virou "5,4 desvios". A pratica
#: de carta de controle pede ao menos 25 observacoes para estimar limites, e
#: pela mesma razao.
#:
#: O custo e atraso: os primeiros trinta lotes nao sao julgados. E o custo
#: certo a pagar -- no comeco da apuracao poucos municipios pequenos dominam a
#: amostra, e julgar ali seria julgar o que ainda nao e representativo.
MINIMO_HISTORICO = 30

#: Converte MAD para a escala do desvio-padrao de uma normal.
FATOR_MAD = 0.6745

#: Iglewicz e Hoaglin. Acima de 3,5 o ponto e atipico; 6 e grosseiro.
Z_ATENCAO = 3.5
Z_DESVIO = 6.0

#: Lotes de cada lado do ponto, na deteccao de degrau.
#:
#: 15 e um compromisso: janela curta confunde ruido com degrau, janela longa
#: perde o degrau que acontece perto do comeco ou do fim da apuracao.
JANELA_DEGRAU = 15

#: Salto entre as medianas das duas janelas, em desvios. Mais alto que o
#: limiar de ponto isolado (3,5) porque aqui se compara DUAS medianas, cada
#: uma ja estavel -- um salto de 4 desvios entre elas e muito mais raro que um
#: ponto a 4 desvios da serie.
DEGRAU_ATENCAO = 4.0
DEGRAU_DESVIO = 7.0


@dataclass(frozen=True)
class Evento:
    """Um achado, com tudo que a especificacao (§ Analise) exige."""

    tipo: str
    classe: Classe
    score: float
    explicacao: str
    snapshot_id: int
    instante: datetime
    parametros: dict = field(default_factory=dict)
    versao: str = VERSAO
    #: Causas benignas conhecidas para este tipo de achado. Vai junto do
    #: evento, e nao num rodape da tela, porque quem le o achado precisa ler
    #: as duas coisas no mesmo olhar.
    causas_benignas: tuple[str, ...] = ()


def _mediana_e_mad(valores: list[float]) -> tuple[float, float]:
    mediana = statistics.median(valores)
    mad = statistics.median([abs(v - mediana) for v in valores])
    return mediana, mad


def _escore(valor: float, mediana: float, mad: float) -> float:
    """Escore-z robusto. Zero quando a amostra nao tem dispersao."""
    if mad <= 0:
        return 0.0
    return FATOR_MAD * (valor - mediana) / mad


def _classe_por_escore(z: float) -> Classe | None:
    a = abs(z)
    if a >= Z_DESVIO:
        return Classe.DESVIO_ESTATISTICO
    if a >= Z_ATENCAO:
        return Classe.ATENCAO
    return None


#: Lotes recentes que formam a referencia de cada ponto.
#:
#: Janela MOVEL, e nao todo o historico. Descoberto rodando os detectores
#: contra o 1o turno real de 2026: o ritmo de chegada acelera de 9 para 110
#: secoes por minuto na primeira hora, e comparar as 18h com a mediana desde
#: as 17h fazia a rampa inicial parecer anomalia -- sete achados seguidos,
#: todos descrevendo a apuracao comecando normalmente.
#:
#: Ritmo tem tendencia por construcao: sobe, estabiliza e cai. Referencia que
#: acumula desde o inicio briga com essa estrutura em vez de medir desvio
#: dentro dela. A janela movel mede o ponto contra o que acabou de acontecer,
#: que e a pergunta certa: "este lote destoa dos que vieram agora?".
JANELA_RECENTE = 40


def _janela(blocos: list[Bloco], i: int) -> list[Bloco]:
    """Os `JANELA_RECENTE` lotes antes de `i`, exclusivo.

    Exclusivo de proposito: incluir o proprio ponto na referencia que o julga
    atenua o desvio dele, e o efeito cresce quanto maior o desvio -- o
    detector ficaria mais cego justamente nos casos extremos.
    """
    return blocos[max(0, i - JANELA_RECENTE) : i]


CAUSAS_COMPOSICAO = (
    "uma capital totalizando de uma vez muda a composicao do lote, porque "
    "capital vota diferente do interior",
    "o voto do exterior chega concentrado e tem perfil proprio",
    "municipios pequenos fecham cedo e grandes fecham tarde, entao a "
    "composicao muda ao longo da noite por construcao",
)

CAUSAS_RITMO = (
    "o TSE publica em janelas, e o intervalo entre publicacoes varia",
    "lotes grandes de uma UF populosa entram de uma vez",
    "o fim da apuracao concentra as secoes de dificil transmissao",
)


def _detectar_composicao(blocos: list[Bloco], numero: str) -> list[Evento]:
    """Fatia do candidato dentro do lote, contra os lotes anteriores."""
    eventos: list[Evento] = []
    for i, bloco in enumerate(blocos):
        hist = _janela(blocos, i)
        if len(hist) < MINIMO_HISTORICO:
            continue
        fracoes = [b.fracao(numero) for b in hist]
        mediana, mad = _mediana_e_mad(fracoes)
        z = _escore(bloco.fracao(numero), mediana, mad)
        classe = _classe_por_escore(z)
        if classe is None:
            continue
        eventos.append(
            Evento(
                tipo="composicao_do_bloco",
                classe=classe,
                score=abs(z),
                snapshot_id=bloco.snapshot_id,
                instante=bloco.fim,
                explicacao=(
                    f"o candidato {numero} ficou com "
                    f"{bloco.fracao(numero):.2%} deste lote, contra "
                    f"{mediana:.2%} na mediana dos {len(hist)} lotes "
                    f"anteriores (escore robusto {z:+.1f})"
                ),
                parametros={
                    "candidato": numero,
                    "fracao": round(bloco.fracao(numero), 6),
                    "mediana_historica": round(mediana, 6),
                    "mad": round(mad, 6),
                    "escore": round(z, 3),
                    "historico": len(hist),
                    "votos_do_bloco": bloco.votos,
                },
                causas_benignas=CAUSAS_COMPOSICAO,
            )
        )
    return eventos


def _detectar_degrau(blocos: list[Bloco], numero: str) -> list[Evento]:
    """Mudanca ABRUPTA e sustentada na fatia do candidato: um degrau.

    Compara a mediana das `JANELA_DEGRAU` leituras logo antes de um ponto com
    a das logo depois, e sinaliza quando a diferenca e grande em relacao a
    dispersao de dentro das janelas.

    ## Por que nao CUSUM contra o inicio da apuracao

    Foi a primeira versao, e estava errada por construcao neste dominio. CUSUM
    acumula desvios em relacao a uma referencia fixa e dispara quando eles
    persistem -- otimo numa linha de producao, onde o processo em controle nao
    tem tendencia. Numa apuracao, a composicao dos lotes DEVE mudar ao longo
    da noite: as regioes nao totalizam no mesmo ritmo, e o Nordeste e o Sul
    votam diferente. Comparar o fim da noite com o comeco dela acusa
    deslocamento sustentado em toda eleicao limpa.

    Os testes mostraram isso: a serie bem-comportada disparava CUSUM em sete
    de oito sementes. Um detector que acusa quase sempre nao informa nada, e
    num painel eleitoral vira captura de tela.

    O degrau nao tem esse defeito. Deriva lenta -- que e o padrao benigno --
    deixa as duas janelas vizinhas parecidas e nao dispara; mudanca de patamar
    de um lote para o outro separa as janelas e dispara.
    """
    if len(blocos) < JANELA_DEGRAU * 2 + 1:
        return []

    candidatos: list[tuple[int, float, float, float]] = []
    for i in range(JANELA_DEGRAU, len(blocos) - JANELA_DEGRAU):
        antes = [b.fracao(numero) for b in blocos[i - JANELA_DEGRAU : i]]
        depois = [b.fracao(numero) for b in blocos[i : i + JANELA_DEGRAU]]
        m_antes, mad_antes = _mediana_e_mad(antes)
        m_depois, mad_depois = _mediana_e_mad(depois)
        # Dispersao de DENTRO das janelas: e contra ela que o salto entre as
        # duas tem de ser grande. Usar a dispersao da serie inteira embutiria
        # o proprio degrau na referencia e o esconderia.
        mad = max((mad_antes + mad_depois) / 2, 1e-9)
        sigma = mad / FATOR_MAD
        salto = (m_depois - m_antes) / sigma
        if abs(salto) >= DEGRAU_ATENCAO:
            candidatos.append((i, salto, m_antes, m_depois))

    eventos: list[Evento] = []
    for i, salto, m_antes, m_depois in _apenas_os_picos(candidatos):
        bloco = blocos[i]
        eventos.append(
            Evento(
                tipo="degrau_na_composicao",
                classe=Classe.DESVIO_ESTATISTICO
                if abs(salto) >= DEGRAU_DESVIO
                else Classe.ATENCAO,
                score=abs(salto),
                snapshot_id=bloco.snapshot_id,
                instante=bloco.fim,
                explicacao=(
                    f"a fatia do candidato {numero} nos lotes passou de "
                    f"{m_antes:.2%} para {m_depois:.2%} a partir de "
                    f"{bloco.fim:%H:%M}, e permaneceu no novo patamar "
                    f"({JANELA_DEGRAU} lotes de cada lado, salto de "
                    f"{salto:+.1f} desvios)"
                ),
                parametros={
                    "candidato": numero,
                    "antes": round(m_antes, 6),
                    "depois": round(m_depois, 6),
                    "salto_em_desvios": round(salto, 3),
                    "janela": JANELA_DEGRAU,
                },
                causas_benignas=CAUSAS_COMPOSICAO
                + (
                    "uma UF grande entrando de uma vez desloca o patamar e o "
                    "mantem enquanto ela totaliza",
                ),
            )
        )
    return eventos


def _apenas_os_picos(
    candidatos: list[tuple[int, float, float, float]],
) -> list[tuple[int, float, float, float]]:
    """Um evento por degrau, no ponto de maior salto.

    Um degrau real faz varias posicoes vizinhas cruzarem o limiar, porque as
    janelas deslizam sobre ele. Sem isto, uma mudanca geraria vinte eventos
    quase identicos e a tela viraria lista de ruido.
    """
    escolhidos: list[tuple[int, float, float, float]] = []
    for cand in sorted(candidatos, key=lambda c: -abs(c[1])):
        if all(abs(cand[0] - e[0]) > JANELA_DEGRAU for e in escolhidos):
            escolhidos.append(cand)
    return sorted(escolhidos, key=lambda c: c[0])


def _detectar_ritmo(blocos: list[Bloco]) -> list[Evento]:
    """Velocidade de entrada: secoes por minuto fora do padrao."""
    eventos: list[Evento] = []
    for i, bloco in enumerate(blocos):
        hist = _janela(blocos, i)
        if len(hist) < MINIMO_HISTORICO:
            continue
        ritmos = [b.secoes_por_minuto for b in hist]
        mediana, mad = _mediana_e_mad(ritmos)
        z = _escore(bloco.secoes_por_minuto, mediana, mad)
        classe = _classe_por_escore(z)
        if classe is None:
            continue
        eventos.append(
            Evento(
                tipo="ritmo_da_apuracao",
                classe=classe,
                score=abs(z),
                snapshot_id=bloco.snapshot_id,
                instante=bloco.fim,
                explicacao=(
                    f"entraram {bloco.secoes_por_minuto:.0f} secoes por minuto "
                    f"neste lote, contra {mediana:.0f} na mediana dos "
                    f"{len(hist)} anteriores (escore robusto {z:+.1f})"
                ),
                parametros={
                    "secoes_por_minuto": round(bloco.secoes_por_minuto, 2),
                    "mediana_historica": round(mediana, 2),
                    "escore": round(z, 3),
                    "secoes_do_bloco": bloco.secoes,
                    "duracao_s": round(bloco.duracao_s, 1),
                },
                causas_benignas=CAUSAS_RITMO,
            )
        )
    return eventos


def _detectar_tamanho_de_secao(blocos: list[Bloco]) -> list[Evento]:
    """Votos por secao do lote.

    Secao eleitoral tem teto legal de eleitores, entao esta razao vive numa
    faixa estreita. Lote muito fora dela sugere, antes de tudo, que a nossa
    leitura de secoes ou de votos esta errada -- e por isso vale registrar.
    """
    eventos: list[Evento] = []
    for i, bloco in enumerate(blocos):
        if bloco.secoes <= 0:
            continue
        hist = [b for b in _janela(blocos, i) if b.secoes > 0]
        if len(hist) < MINIMO_HISTORICO:
            continue
        razoes = [b.votos_por_secao for b in hist]
        mediana, mad = _mediana_e_mad(razoes)
        z = _escore(bloco.votos_por_secao, mediana, mad)
        classe = _classe_por_escore(z)
        if classe is None:
            continue
        eventos.append(
            Evento(
                tipo="votos_por_secao",
                classe=classe,
                score=abs(z),
                snapshot_id=bloco.snapshot_id,
                instante=bloco.fim,
                explicacao=(
                    f"{bloco.votos_por_secao:.0f} votos por secao neste lote, "
                    f"contra {mediana:.0f} na mediana dos anteriores "
                    f"(escore robusto {z:+.1f})"
                ),
                parametros={
                    "votos_por_secao": round(bloco.votos_por_secao, 2),
                    "mediana_historica": round(mediana, 2),
                    "escore": round(z, 3),
                },
                causas_benignas=(
                    "secoes do exterior e de zonas rurais tem eleitorado bem "
                    "menor que a media",
                    "comparecimento varia entre regioes",
                    "um lote com poucas secoes tem razao instavel por "
                    "construcao",
                ),
            )
        )
    return eventos


def analisar(blocos: list[Bloco]) -> list[Evento]:
    """Roda todos os detectores e devolve os eventos em ordem de tempo."""
    if len(blocos) <= MINIMO_HISTORICO:
        return []

    eventos: list[Evento] = []
    eventos += _detectar_ritmo(blocos)
    eventos += _detectar_tamanho_de_secao(blocos)
    for numero in candidatos_relevantes(blocos):
        eventos += _detectar_composicao(blocos, numero)
        eventos += _detectar_degrau(blocos, numero)

    eventos.sort(key=lambda e: (e.instante, e.tipo))
    return eventos


def resumo(eventos: list[Evento]) -> dict:
    """Contagem por classe e por tipo, para o cabecalho da tela."""
    por_classe: dict[str, int] = {c.value: 0 for c in Classe}
    por_tipo: dict[str, int] = {}
    for e in eventos:
        por_classe[e.classe.value] = por_classe.get(e.classe.value, 0) + 1
        por_tipo[e.tipo] = por_tipo.get(e.tipo, 0) + 1
    return {
        "total": len(eventos),
        "por_classe": por_classe,
        "por_tipo": por_tipo,
        "versao": VERSAO,
    }
