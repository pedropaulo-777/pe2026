"""Modelos de resposta da API.

A separacao entre dado oficial e calculo derivado e estrutural, nao
convencional: todo numero vindo do TSE fica sob `oficial`, e todo numero
calculado por nos fica sob `derivado`. O frontend nao precisa saber a origem de
cada campo -- a forma da resposta ja diz.

Percentuais saem como string com a mesma precisao publicada pelo TSE, para que
nenhum arredondamento de ponto flutuante apareca na tela.
"""
from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, field_serializer


def _em_duas_casas(valor):  # noqa: ANN001, ANN201
    """Formata Decimal com duas casas, inclusive dentro de dict e list.

    A versao anterior so tratava campo escalar. Num `dict[str, Decimal]` o
    serializador recebe o DICIONARIO, nao o Decimal, e os valores internos
    saiam com a escala da coluna do banco -- `66.1700` ao lado de `66.17` na
    mesma tela, para o mesmo numero. Percentual do TSE tem de sair com a mesma
    precisao em todo lugar, senao a tela sugere exatidao que a origem nao
    publicou.
    """
    if isinstance(valor, Decimal):
        return f"{valor:.2f}"
    if isinstance(valor, dict):
        return {k: _em_duas_casas(v) for k, v in valor.items()}
    if isinstance(valor, list):
        return [_em_duas_casas(v) for v in valor]
    return valor


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    @field_serializer("*", when_used="json")
    def _decimal_como_string(self, valor):  # noqa: ANN001
        return _em_duas_casas(valor)


class Candidato(_Base):
    numero: str
    nome: str
    #: Chave da foto oficial publicada pelo TSE.
    sq_candidato: str | None
    partido: str | None
    votos: int
    percentual: Decimal
    situacao: str | None
    eleito: bool


class Secoes(_Base):
    totais: int
    totalizadas: int
    nao_totalizadas: int
    percentual: Decimal


class Eleitorado(_Base):
    aptos: int
    comparecimento: int
    abstencao: int


class Votos(_Base):
    total: int
    validos: int
    brancos: int
    nulos: int


class Derivado(_Base):
    """Calculado por nos a partir dos numeros oficiais. Nunca e dado do TSE."""

    diferenca_absoluta: int | None
    diferenca_percentual: Decimal | None
    votos_restantes_estimados: int | None
    lider_numero: str | None
    #: Numero do candidato cuja vitoria os votos que faltam ja nao podem
    #: reverter, ou `None` enquanto puderem. E conclusao nossa, nao
    #: proclamacao: quem diploma e a Justica Eleitoral.
    vencedor_definido: str | None = None


class ResultadoAbrangencia(_Base):
    """Estado da apuracao numa abrangencia, num instante."""

    origem: str = "oficial"
    snapshot_id: int
    eleicao: int
    turno: int
    cargo: int
    abrangencia: str
    tipo_abrangencia: str
    final: bool
    #: Horario da totalizacao informado pelo TSE. Autoritativo.
    totalizado_em: datetime | None
    #: Horario em que nos recebemos. Nunca usar para analise temporal.
    coletado_em: datetime
    secoes: Secoes
    eleitorado: Eleitorado
    votos: Votos
    candidatos: list[Candidato]
    derivado: Derivado
    inconsistencias: list[str] | None = None


class PontoTimeline(_Base):
    """Um instante da serie historica, para graficos de evolucao."""

    snapshot_id: int
    totalizado_em: datetime | None
    percentual_totalizado: Decimal
    votos_validos: int
    por_candidato: dict[str, int]


class ResumoUf(_Base):
    uf: str
    final: bool
    totalizado_em: datetime | None
    percentual_totalizado: Decimal
    #: Contagem de secoes desta UF, do proprio snapshot.
    #:
    #: Existe para que a tela possa somar regiao: percentual de apuracao nao
    #: se soma nem se tira media entre UFs de tamanhos diferentes -- SP e AC
    #: entrariam com o mesmo peso. Com as contagens, a soma e exata.
    secoes_totais: int
    secoes_totalizadas: int
    votos_validos: int
    lider_numero: str | None
    lider_nome: str | None
    lider_partido: str | None
    lider_votos: int | None
    lider_percentual: Decimal | None
    diferenca_para_segundo: int | None
    #: Votos por numero de candidato nesta UF.
    #:
    #: Necessario para que a tela saiba a quem os votos de um bloco foram, e
    #: nao apenas quem lidera o acumulado. Sem isso, qualquer animacao de
    #: direcao estaria afirmando algo que o dado nao sustenta.
    por_candidato: dict[str, int]
    #: Percentual OFICIAL de cada candidato nesta UF, como o TSE publicou.
    #:
    #: Calcular `votos / validos` na tela daria um numero proximo mas nosso,
    #: e o painel exibe percentual do TSE como string, sem reformatar. Com o
    #: detalhe por estado mostrando os dois candidatos, os dois percentuais
    #: precisam vir da origem -- antes so o do lider vinha.
    percentual_por_candidato: dict[str, Decimal]


class StatusColeta(_Base):
    """Saude da coleta. Permite a tela distinguir 'TSE parado' de 'coletor caiu'."""

    ultima_coleta: datetime | None
    ultimo_dado_oficial: datetime | None
    coletas_ultima_hora: int
    desfechos_ultima_hora: dict[str, int]
    snapshots_total: int
    #: Intervalo configurado entre ciclos de coleta. A tela precisa dele para
    #: julgar atraso: um limiar fixo acusaria falha durante operacao normal
    #: sempre que o intervalo ocioso fosse maior que esse limiar.
    intervalo_coleta_s: int


# ───────────────────────────────── camada de analise


class BlocoAnalise(_Base):
    """Um lote de votos entre duas leituras. Calculo nosso, nao dado do TSE.

    As fracoes saem como `float`, e nao `Decimal`, de proposito: o
    serializador do projeto formata todo `Decimal` com duas casas, que e a
    precisao em que o TSE publica percentual. Aqui nao ha percentual
    publicado -- e medida nossa, e duas casas achatariam a serie que o grafico
    desenha.
    """

    snapshot_id: int
    inicio: datetime
    fim: datetime
    duracao_s: float
    secoes: int
    votos: int
    por_candidato: dict[str, int]
    fracao_por_candidato: dict[str, float]
    secoes_por_minuto: float
    votos_por_secao: float


class EventoAnalise(_Base):
    """Um achado da deteccao de padrao.

    `causas_benignas` nao e enfeite: viaja junto do achado porque quem le
    "desvio estatistico" precisa ler, no mesmo olhar, que desvio tem causa
    comum e inocente.
    """

    tipo: str
    classe: str
    score: float
    explicacao: str
    snapshot_id: int
    instante: datetime
    parametros: dict
    versao: str
    causas_benignas: list[str]


class AnaliseResposta(_Base):
    """Resposta de `/analise/padrao`.

    `origem` e `analise`, nunca `oficial`: a especificacao (§17) exige a
    distincao, e e aqui que ela mais importa -- esta e a unica parte do painel
    que interpreta em vez de reproduzir.
    """

    origem: str = "analise"
    eleicao: int
    cargo: int
    abrangencia: str
    blocos: list[BlocoAnalise]
    eventos: list[EventoAnalise]
    resumo: dict


class ContaFechada(_Base):
    """Uma identidade contabil e o seu residuo.

    `residuo` zero significa que a aritmetica publicada e internamente
    consistente. Nao significa que os votos correspondem a vontade de quem
    votou -- isso nenhuma conta sobre agregados pode dizer, e o painel nao
    deixa a conclusao escorregar de uma coisa para a outra.
    """

    nome: str
    descricao: str
    parcelas: dict[str, int]
    esperado: int
    obtido: int
    residuo: int
    fecha: bool


class CenarioDeEstresse(_Base):
    """Um "e se" aplicado ao resultado, com a margem que sobraria."""

    nome: str
    descricao: str
    margem_restante: int
    muda_o_vencedor: bool


class AuditoriaResposta(_Base):
    """Resposta de `/analise/auditoria`.

    **Nao e resultado oficial e nao conclui fraude.** Mede consistencia
    aritmetica e peso: quanto volume o que destoa carrega, contra quanto
    volume seria preciso para mudar o desfecho.
    """

    origem: str = "analise"
    eleicao: int
    cargo: int
    abrangencia: str
    versao: str
    gerado_em: datetime
    #: Numero e nome dos dois finalistas, lider primeiro.
    lider_numero: str | None = None
    lider_nome: str | None = None
    segundo_numero: str | None = None
    segundo_nome: str | None = None
    margem_votos: int = 0
    margem_pontos: Decimal = Decimal(0)
    votos_validos: int = 0
    pct_apurado: Decimal = Decimal(0)
    #: As identidades contabeis verificadas.
    contas: list[ContaFechada] = []
    #: Fatia da bolsa do 2o turno que coube a cada finalista.
    reparticao: dict[str, Decimal] = {}
    #: Peso dos lotes marcados como desvio.
    lotes_marcados: int = 0
    lotes_totais: int = 0
    secoes_marcadas: int = 0
    votos_marcados: int = 0
    pct_votos_marcados: Decimal = Decimal(0)
    votos_para_empatar: int = 0
    fator_de_alavancagem: Decimal = Decimal(0)
    achado_material: bool = False
    cenarios: list[CenarioDeEstresse] = []
    #: Contagem de eventos por classe, como em `/analise/padrao`.
    eventos_por_classe: dict[str, int] = {}
    #: O que esta analise NAO consegue responder. Vai para a tela.
    limites: list[str] = []


class ResumoMunicipio(_Base):
    """Um município, no mínimo que a malha precisa para ser pintada.

    Magro de propósito: são ~5.570 linhas num retorno só, e cada campo a mais
    multiplica por 5.570. `codigo_ibge` é a chave de junção com a malha, que
    usa o código do IBGE e não o do TSE.
    """

    uf: str
    codigo_ibge: str
    nome: str
    percentual_totalizado: Decimal
    votos_validos: int
    lider_numero: str | None
    #: Margem do líder sobre o segundo, em pontos dos válidos. Modula a
    #: intensidade da cor: liderança apertada não pode parecer goleada.
    margem_pontos: Decimal
    por_candidato: dict[str, int]


class ResumoPais(_Base):
    """Uma cidade do exterior. Recorte da abrangência `zz` do TSE."""

    codigo: str
    nome: str
    secoes_totais: int
    secoes_totalizadas: int
    percentual_totalizado: Decimal
    eleitorado: int
    comparecimento: int
    votos_validos: int
    por_candidato: dict[str, int]
    lider_numero: str | None
    totalizado_em: datetime | None
