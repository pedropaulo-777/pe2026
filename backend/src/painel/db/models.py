"""Modelo de dados.

Regra de ouro do projeto: primeiro preservar o dado, depois processar.
Por isso `raw_results` e append-only e e a unica fonte de verdade. Todas as
tabelas derivadas carregam `processor_version` e podem ser descartadas e
reconstruidas a partir do bruto.

`poll_log` existe separada de `snapshots` de proposito. Sem ela e impossivel
distinguir "o TSE nao publicou nada novo" de "o collector estava fora do ar",
e a camada de analise leria uma falha nossa como interrupcao da apuracao.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class RawResult(Base):
    """Payload original recebido do TSE, antes de qualquer transformacao."""

    __tablename__ = "raw_results"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)

    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), index=True
    )
    source: Mapped[str] = mapped_column(String(32))
    ambiente: Mapped[str] = mapped_column(String(32))
    ciclo: Mapped[str] = mapped_column(String(16))
    eleicao: Mapped[int] = mapped_column(Integer, index=True)
    file_type: Mapped[str] = mapped_column(String(8))
    abrangencia: Mapped[str] = mapped_column(String(8))
    cargo: Mapped[int | None] = mapped_column(Integer, nullable=True)

    url: Mapped[str] = mapped_column(Text)
    http_status: Mapped[int] = mapped_column(Integer)
    etag: Mapped[str | None] = mapped_column(String(128), nullable=True)
    last_modified: Mapped[str | None] = mapped_column(String(64), nullable=True)

    payload_sha256: Mapped[str] = mapped_column(String(64), index=True)
    payload: Mapped[dict] = mapped_column(JSONB)
    disk_path: Mapped[str | None] = mapped_column(Text, nullable=True)

    processed: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    processor_version: Mapped[str | None] = mapped_column(String(32), nullable=True)

    snapshots: Mapped[list["Snapshot"]] = relationship(back_populates="raw_result")

    __table_args__ = (
        # Mesmo conteudo para a mesma URL nao gera linha nova.
        UniqueConstraint("url", "payload_sha256", name="uq_raw_url_hash"),
    )


class PollLog(Base):
    """Toda tentativa de coleta, inclusive as que nao mudaram nada ou falharam."""

    __tablename__ = "poll_log"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    polled_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), index=True
    )
    url: Mapped[str] = mapped_column(Text)
    outcome: Mapped[str] = mapped_column(String(16), index=True)
    http_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    payload_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)


class Snapshot(Base):
    """Estado da apuracao de um cargo numa abrangencia, num instante do TSE.

    Nao existe instantaneo atomico do pais: o `idg` do TSE e unico por arquivo
    gerado, nao por carga. Cada snapshot vale para a abrangencia do seu arquivo.
    """

    __tablename__ = "snapshots"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    raw_result_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("raw_results.id"), index=True
    )
    raw_result: Mapped[RawResult] = relationship(back_populates="snapshots")

    source: Mapped[str] = mapped_column(String(32))
    ambiente: Mapped[str] = mapped_column(String(32))
    eleicao: Mapped[int] = mapped_column(Integer, index=True)
    turno: Mapped[int] = mapped_column(Integer)
    cargo: Mapped[int] = mapped_column(Integer, index=True)
    tipo_abrangencia: Mapped[str] = mapped_column(String(8))
    codigo_abrangencia: Mapped[str] = mapped_column(String(8), index=True)

    idg: Mapped[str] = mapped_column(String(32))
    #: Horario de geracao do arquivo, informado pelo TSE.
    gerado_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    #: Horario da totalizacao. Autoritativo para analise temporal.
    totalizado_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    #: Horario em que *nos* recebemos. Nunca usar para calculo de velocidade.
    coletado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    final: Mapped[bool] = mapped_column(Boolean, default=False)
    payload_sha256: Mapped[str] = mapped_column(String(64))
    processor_version: Mapped[str] = mapped_column(String(32))
    #: `none_as_null` e obrigatorio aqui. Sem ele, o SQLAlchemy grava o escalar
    #: JSON `null` em vez de NULL do SQL, e qualquer consulta por
    #: `inconsistencias IS NOT NULL` passa a casar com todas as linhas --
    #: um alarme falso de divergencia em 100% dos snapshots.
    inconsistencias: Mapped[list | None] = mapped_column(
        JSONB(none_as_null=True), nullable=True
    )

    __table_args__ = (
        UniqueConstraint(
            "eleicao",
            "cargo",
            "codigo_abrangencia",
            "payload_sha256",
            name="uq_snapshot_conteudo",
        ),
        Index("ix_snapshot_serie", "eleicao", "cargo", "codigo_abrangencia",
              "totalizado_em"),
    )


class _TotaisMixin:
    secoes_totais: Mapped[int] = mapped_column(Integer, default=0)
    secoes_totalizadas: Mapped[int] = mapped_column(Integer, default=0)
    secoes_nao_totalizadas: Mapped[int] = mapped_column(Integer, default=0)
    pct_secoes_totalizadas: Mapped[float] = mapped_column(
        Numeric(7, 4), default=0
    )

    eleitorado: Mapped[int] = mapped_column(BigInteger, default=0)
    comparecimento: Mapped[int] = mapped_column(BigInteger, default=0)
    abstencao: Mapped[int] = mapped_column(BigInteger, default=0)

    total_votos: Mapped[int] = mapped_column(BigInteger, default=0)
    votos_validos: Mapped[int] = mapped_column(BigInteger, default=0)
    votos_brancos: Mapped[int] = mapped_column(BigInteger, default=0)
    votos_nulos: Mapped[int] = mapped_column(BigInteger, default=0)


class NationalResult(Base, _TotaisMixin):
    """Totais de abrangencia `br` para um snapshot."""

    __tablename__ = "national_results"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    snapshot_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("snapshots.id"), unique=True, index=True
    )


class StateResult(Base, _TotaisMixin):
    """Totais de uma UF para um snapshot."""

    __tablename__ = "state_results"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    snapshot_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("snapshots.id"), index=True
    )
    uf: Mapped[str] = mapped_column(String(2), index=True)

    __table_args__ = (UniqueConstraint("snapshot_id", "uf", name="uq_state_snapshot"),)


class CandidateResult(Base):
    """Votos de um candidato dentro de um snapshot.

    `percentual` e o valor publicado pelo TSE (`pvap`), nao um recalculo nosso.
    Qualquer percentual derivado por nos pertence a camada de analise e deve
    ser rotulado como calculo, nunca como dado oficial.
    """

    __tablename__ = "candidate_results"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    snapshot_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("snapshots.id"), index=True
    )

    numero: Mapped[str] = mapped_column(String(8), index=True)
    nome: Mapped[str] = mapped_column(String(128))
    sq_candidato: Mapped[str | None] = mapped_column(String(32), nullable=True)
    partido: Mapped[str | None] = mapped_column(String(32), nullable=True)

    votos: Mapped[int] = mapped_column(BigInteger, default=0)
    percentual: Mapped[float] = mapped_column(Numeric(7, 4), default=0)
    situacao: Mapped[str | None] = mapped_column(String(64), nullable=True)
    eleito: Mapped[bool] = mapped_column(Boolean, default=False)

    __table_args__ = (
        UniqueConstraint("snapshot_id", "numero", name="uq_cand_snapshot"),
    )


class BoletimMinuto(Base):
    """Recebimento de boletins de urna, agregado por minuto e por UF.

    **Nao e a apuracao.** Vem dos dados abertos do TSE, publicados depois do
    pleito, e mede outro relogio: `DT_BU_RECEBIDO` e o instante em que o
    boletim CHEGOU a totalizacao, nao o instante em que o resultado foi
    totalizado e divulgado. As duas curvas sao parecidas e nao sao a mesma --
    e a diferenca entre elas e justamente o que vale comparar.

    Por isso vive em tabela propria e nunca alimenta `snapshots`,
    `national_results` ou `state_results`. Dado de origem diferente, relogio
    diferente e momento de publicacao diferente nao se misturam com a coleta
    ao vivo; qualquer leitura que una os dois tem de ser explicita.

    A granularidade e o minuto porque e onde o dado para de ser identificavel:
    por secao, cada linha aponta um grupo pequeno de eleitores. Minuto por UF
    agrega o suficiente para a serie temporal sem guardar o caminho de volta.
    """

    __tablename__ = "bu_minutos"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)

    eleicao: Mapped[int] = mapped_column(Integer, index=True)
    turno: Mapped[int] = mapped_column(Integer)
    cargo: Mapped[int] = mapped_column(Integer, index=True)
    uf: Mapped[str] = mapped_column(String(2), index=True)

    #: Minuto de `DT_BU_RECEBIDO`, truncado. Horario de Brasilia, como o TSE
    #: publica -- gravado sem fuso para nao sugerir conversao que nao fizemos.
    minuto: Mapped[datetime] = mapped_column(DateTime(timezone=False), index=True)

    #: Secoes cujo boletim chegou neste minuto.
    secoes: Mapped[int] = mapped_column(Integer, default=0)
    aptos: Mapped[int] = mapped_column(BigInteger, default=0)
    comparecimento: Mapped[int] = mapped_column(BigInteger, default=0)

    votos_nominais: Mapped[int] = mapped_column(BigInteger, default=0)
    votos_brancos: Mapped[int] = mapped_column(BigInteger, default=0)
    votos_nulos: Mapped[int] = mapped_column(BigInteger, default=0)

    #: Votos por numero de candidato neste minuto.
    por_candidato: Mapped[dict] = mapped_column(JSONB, default=dict)

    #: Arquivo de origem e o SHA-512 PUBLICADO PELO TSE, conferido no
    #: download. E a rastreabilidade que a regra de ouro do projeto exige: o
    #: dado derivado aponta para o bruto de onde saiu, e para a prova de que
    #: aquele bruto e o que o TSE publicou.
    arquivo: Mapped[str] = mapped_column(String(128))
    sha512: Mapped[str] = mapped_column(String(128))
    processado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint(
            "eleicao", "turno", "cargo", "uf", "minuto", name="uq_bu_minuto"
        ),
        Index("ix_bu_serie", "eleicao", "turno", "cargo", "minuto"),
    )


class PaisResultado(Base):
    """Resultado de uma cidade/país do exterior, no 2º turno ou no 1º.

    O TSE publica o voto de fora do país na abrangência `zz` e, dentro dela,
    modela cada cidade como um "município" -- 186 deles em 2026. O arquivo
    agregado `zz` já era coletado; aqui fica o recorte por cidade.

    **Tabela própria, e processo de coleta próprio.** São 186 arquivos por
    ciclo, contra 30 da coleta principal. Misturar os dois faria uma falha no
    exterior atrasar o nacional, que é a leitura que não pode parar. A última
    leitura de cada cidade sobrescreve a anterior: aqui não se guarda série,
    porque série nacional já existe em `snapshots` e o exterior é 0,3% do
    eleitorado.
    """

    __tablename__ = "pais_resultados"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)

    eleicao: Mapped[int] = mapped_column(Integer, index=True)
    turno: Mapped[int] = mapped_column(Integer)
    cargo: Mapped[int] = mapped_column(Integer, index=True)

    #: Código da cidade no cadastro do TSE (o "município" dentro de `zz`).
    codigo: Mapped[str] = mapped_column(String(8))
    nome: Mapped[str] = mapped_column(String(128))

    secoes_totais: Mapped[int] = mapped_column(Integer, default=0)
    secoes_totalizadas: Mapped[int] = mapped_column(Integer, default=0)
    pct_secoes_totalizadas: Mapped[float] = mapped_column(Numeric(7, 4), default=0)

    eleitorado: Mapped[int] = mapped_column(BigInteger, default=0)
    comparecimento: Mapped[int] = mapped_column(BigInteger, default=0)

    total_votos: Mapped[int] = mapped_column(BigInteger, default=0)
    votos_validos: Mapped[int] = mapped_column(BigInteger, default=0)
    votos_brancos: Mapped[int] = mapped_column(BigInteger, default=0)
    votos_nulos: Mapped[int] = mapped_column(BigInteger, default=0)

    #: Votos por número de candidato.
    por_candidato: Mapped[dict] = mapped_column(JSONB, default=dict)

    #: Horário de totalização informado pelo TSE. Autoritativo.
    totalizado_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    coletado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    payload_sha256: Mapped[str] = mapped_column(String(64))

    __table_args__ = (
        UniqueConstraint(
            "eleicao", "turno", "cargo", "codigo", name="uq_pais_resultado"
        ),
        Index("ix_pais_eleicao", "eleicao", "turno", "cargo"),
    )


class SecaoResultado(Base):
    """Resultado de uma urna, vindo do boletim dos dados abertos.

    **Outra origem, outro relogio.** Nao e a divulgacao que o collector le: vem
    do pacote BWEB, publicado depois do pleito. `recebido_em` marca quando o
    boletim CHEGOU a totalizacao, nao quando o resultado foi divulgado.

    Existe para os testes que exigem distribuicao e nao sobrevivem ao
    agregado: cauda do comparecimento, secao com mais voto que eleitor,
    margem implausivel, concentracao geografica de uma anomalia. A divulgacao
    para no municipio; o voto e contado e assinado na secao.
    """

    __tablename__ = "secao_resultados"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    eleicao: Mapped[int] = mapped_column(Integer)
    turno: Mapped[int] = mapped_column(Integer)
    cargo: Mapped[int] = mapped_column(Integer)

    uf: Mapped[str] = mapped_column(String(2))
    municipio: Mapped[str] = mapped_column(String(8))
    municipio_nome: Mapped[str] = mapped_column(String(128))
    zona: Mapped[int] = mapped_column(Integer)
    secao: Mapped[int] = mapped_column(Integer)

    aptos: Mapped[int] = mapped_column(Integer, default=0)
    comparecimento: Mapped[int] = mapped_column(Integer, default=0)
    votos_nominais: Mapped[int] = mapped_column(Integer, default=0)
    brancos: Mapped[int] = mapped_column(Integer, default=0)
    nulos: Mapped[int] = mapped_column(Integer, default=0)
    por_candidato: Mapped[dict] = mapped_column(JSONB, default=dict)

    recebido_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    # --- identidade e historia do equipamento ------------------------------
    #
    # O boletim nao traz so o resultado: traz a urna que o produziu, quando
    # ela foi carregada, aberta, encerrada, e quando o boletim saiu e chegou.
    # Sao estas colunas, e nao a contagem, que respondem se o caminho do dado
    # foi o caminho normal.

    #: Codigo do local de votacao. Agrupa secoes sob o mesmo teto, que e a
    #: unidade onde uma mesa receptora opera -- granularidade entre a secao e
    #: o municipio, e a escala em que uma anomalia de mesa apareceria.
    local: Mapped[int | None] = mapped_column(Integer, nullable=True)

    #: 1 apurada, 2 nao apurada, 3 anulada e apurada em separado, 4 anulada,
    #: 5 nao instalada. Qualquer valor diferente de 1 e uma secao cujo voto
    #: nao entrou no total pelo caminho ordinario.
    tipo_urna: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)

    #: Eleitores COM biometria cadastrada que nao foram habilitados por ela.
    #: Definicao do TSE, literal. Nao mede fraude: mede quantas vezes a
    #: conferencia biometrica falhou e a liberacao veio por outro meio.
    biometria_sem_habilitacao: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )

    #: Abstencoes como o TSE publica. Guardadas em vez de derivadas de
    #: `aptos - comparecimento` justamente para poder conferir uma contra a
    #: outra: divergencia aqui e defeito no dado, nao arredondamento.
    abstencoes: Mapped[int | None] = mapped_column(Integer, nullable=True)

    #: Urna efetivada: a que realmente funcionou, original ou de contingencia.
    urna: Mapped[str | None] = mapped_column(String(16), nullable=True)
    #: Carga original, as duas metades do codigo concatenadas.
    carga: Mapped[str | None] = mapped_column(String(32), nullable=True)
    flashcard: Mapped[str | None] = mapped_column(String(32), nullable=True)
    carga_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    aberta_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    encerrada_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    emitido_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    #: Junta e turma apuradora. -1 nos dois significa que a secao nao passou
    #: por apuracao humana; qualquer outro valor significa que passou.
    junta: Mapped[int | None] = mapped_column(Integer, nullable=True)
    turma: Mapped[int | None] = mapped_column(Integer, nullable=True)

    #: Secoes agregadas a esta urna, como o TSE lista ("10 / 114 / 117").
    agregadas: Mapped[str | None] = mapped_column(String(256), nullable=True)

    __table_args__ = (
        UniqueConstraint(
            "eleicao", "turno", "cargo", "uf", "municipio", "zona", "secao",
            name="uq_secao_resultado",
        ),
        Index("ix_secao_recorte", "eleicao", "turno", "cargo", "uf"),
    )


class MunicipioResultado(Base):
    """Resultado de um municipio.

    Duas origens possiveis, registradas em `origem`:

    - `divulgacao`: o arquivo por municipio de `resultados.tse.jus.br`;
    - `boletim`: soma das secoes do pacote de dados abertos.

    Guardar qual foi importa porque elas nao sao intercambiaveis -- e a
    divergencia entre as duas, quando existirem as duas para o mesmo
    municipio, e um achado de auditoria, nao um detalhe de proveniencia.

    `codigo_ibge` existe porque a malha do IBGE e desenhada com o codigo dele,
    e o TSE usa um codigo proprio. O elo vem do campo `cdi` da configuracao do
    proprio TSE; sem ele a tela nao tem como pintar o poligono.
    """

    __tablename__ = "municipio_resultados"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    eleicao: Mapped[int] = mapped_column(Integer)
    turno: Mapped[int] = mapped_column(Integer)
    cargo: Mapped[int] = mapped_column(Integer)

    uf: Mapped[str] = mapped_column(String(2))
    codigo: Mapped[str] = mapped_column(String(8))
    codigo_ibge: Mapped[str] = mapped_column(String(8))
    nome: Mapped[str] = mapped_column(String(128))

    secoes_totais: Mapped[int] = mapped_column(Integer, default=0)
    secoes_totalizadas: Mapped[int] = mapped_column(Integer, default=0)
    pct_secoes_totalizadas: Mapped[float] = mapped_column(Numeric(7, 4), default=0)
    eleitorado: Mapped[int] = mapped_column(BigInteger, default=0)
    comparecimento: Mapped[int] = mapped_column(BigInteger, default=0)
    votos_validos: Mapped[int] = mapped_column(BigInteger, default=0)
    votos_brancos: Mapped[int] = mapped_column(BigInteger, default=0)
    votos_nulos: Mapped[int] = mapped_column(BigInteger, default=0)
    por_candidato: Mapped[dict] = mapped_column(JSONB, default=dict)

    origem: Mapped[str] = mapped_column(String(16), default="divulgacao")
    totalizado_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    coletado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint(
            "eleicao", "turno", "cargo", "uf", "codigo",
            name="uq_municipio_resultado",
        ),
        Index("ix_municipio_recorte", "eleicao", "turno", "cargo"),
        Index("ix_municipio_ibge", "codigo_ibge"),
    )


class AnaliseRun(Base):
    """Uma execucao de uma camada de analise, gravada com versao e parametros.

    **Nao e cache, e registro.** A diferenca importa: cache se joga fora sem
    perda, e aqui o que se grava e a afirmacao que o painel fez, com o
    algoritmo e os parametros que a produziram. Rodar de novo com versao nova
    cria linha nova em vez de apagar a antiga.

    Existe tambem por um motivo prosaico: a bateria le meio milhao de secoes
    UF a UF, e medido no 2o turno leva 24s a de urna e 18s a pareada. Nenhuma
    pagina espera 42 segundos, e o pleito terminou -- o numero nao muda mais.
    O tempo de cada execucao fica em `segundos`, para saber se ainda cabe
    rodar ao vivo quando o volume crescer.
    """

    __tablename__ = "analise_runs"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    #: Nome curto da camada: "urna", "urna_pareada", "forense", "pareado".
    camada: Mapped[str] = mapped_column(String(32))
    versao: Mapped[str] = mapped_column(String(32))

    eleicao: Mapped[int] = mapped_column(Integer)
    turno: Mapped[int] = mapped_column(Integer)
    cargo: Mapped[int] = mapped_column(Integer)

    parametros: Mapped[dict] = mapped_column(JSONB, default=dict)
    resultado: Mapped[dict] = mapped_column(JSONB, default=dict)
    #: Quanto a execucao levou, para saber se ainda cabe rodar ao vivo.
    segundos: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)

    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint(
            "camada", "eleicao", "turno", "cargo", "versao",
            name="uq_analise_run",
        ),
        Index("ix_analise_run_recorte", "camada", "eleicao", "turno", "cargo"),
    )


class CorrespondenciaEsperada(Base):
    """Qual urna, com qual carga, deveria atender cada secao.

    **Publicada antes do pleito.** E a unica fonte do TSE anterior a votacao
    que diz algo verificavel sobre o que aconteceria depois; todo o resto do
    banco e posterior. Comparar esta tabela com `secao_resultados` e o unico
    cruzamento disponivel entre um documento de antes e um de depois, e por
    isso nao e circular como a conferencia boletim x divulgacao.

    Guarda tambem a cadeia de custodia da preparacao -- maquina que gerou a
    midia, serie do TPM dela, flash card usado --, que e onde um ataque a
    preparacao teria de passar e, portanto, onde ele se concentraria.
    """

    __tablename__ = "correspondencias_esperadas"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    turno: Mapped[int] = mapped_column(Integer)

    uf: Mapped[str] = mapped_column(String(2))
    municipio: Mapped[str] = mapped_column(String(8))
    municipio_nome: Mapped[str] = mapped_column(String(128), default="")
    zona: Mapped[int] = mapped_column(Integer)
    secao: Mapped[int] = mapped_column(Integer)
    local: Mapped[int | None] = mapped_column(Integer, nullable=True)

    urna: Mapped[str | None] = mapped_column(String(16), nullable=True)
    carga: Mapped[str | None] = mapped_column(String(32), nullable=True)
    flashcard: Mapped[str | None] = mapped_column(String(32), nullable=True)
    carga_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    #: '*' nova, 'N' nao alterada, 'S' alterada -- entre a primeira e a
    #: segunda geracao da lista, nao no dia do pleito.
    alterada: Mapped[str | None] = mapped_column(String(1), nullable=True)

    maquina_geracao: Mapped[str | None] = mapped_column(String(64), nullable=True)
    tpm_geracao: Mapped[str | None] = mapped_column(String(64), nullable=True)
    maquina_transmissao: Mapped[str | None] = mapped_column(
        String(64), nullable=True
    )
    tpm_transmissao: Mapped[str | None] = mapped_column(String(64), nullable=True)

    coletado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint(
            "turno", "uf", "municipio", "zona", "secao",
            name="uq_correspondencia_esperada",
        ),
        Index("ix_correspondencia_recorte", "turno", "uf"),
        Index("ix_correspondencia_maquina", "maquina_geracao"),
        Index("ix_correspondencia_flashcard", "flashcard"),
    )


class HistoricoSecao(Base):
    """Uma secao de uma eleicao passada, no formato minimo que os testes usam.

    ## Por que guardar historico

    Todo numero de auditoria precisa de uma pergunta implicita: "grande
    comparado a que?". Sem serie historica, a resposta vira opiniao -- 1,41 pp
    de degrau parece pouco, +5,01 pp de excesso parece muito, e nao ha como
    saber. Com a serie, a pergunta fica respondivel: o 2o turno de 2026 cai
    dentro ou fora da distribuicao dos pleitos de 1998 a 2022, medidos pelo
    mesmo codigo?

    ## Por que esta forma e nao o dado bruto

    O arquivo de secao do TSE tem uma linha por candidato por secao. Guardar
    tudo seria dezenas de milhoes de linhas num servidor de 2 GB de RAM. Os
    testes forenses de eleicao usam, no fundo, cinco numeros por secao:
    quantos podiam votar, quantos votaram, e quantos votos cada um dos dois
    primeiros colocados teve. Entao e isso que a tabela guarda, com o terceiro
    colocado a mais para os primeiros turnos.

    A reducao e feita no coletor e e ela que permite 1998-2022 caber junto de
    2026. O dado bruto continua no TSE: o coletor pode ser rodado de novo.
    """

    __tablename__ = "historico_secoes"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)

    ano: Mapped[int] = mapped_column(Integer)
    turno: Mapped[int] = mapped_column(Integer)
    #: 1 Presidente, 3 Governador, 11 Prefeito -- codigo do TSE.
    cargo: Mapped[int] = mapped_column(Integer)

    uf: Mapped[str] = mapped_column(String(2))
    municipio: Mapped[str] = mapped_column(String(8))
    zona: Mapped[int] = mapped_column(Integer)
    secao: Mapped[int] = mapped_column(Integer)

    aptos: Mapped[int] = mapped_column(Integer, default=0)
    comparecimento: Mapped[int] = mapped_column(Integer, default=0)
    nominais: Mapped[int] = mapped_column(Integer, default=0)
    brancos: Mapped[int] = mapped_column(Integer, default=0)
    nulos: Mapped[int] = mapped_column(Integer, default=0)

    #: Numeros dos tres mais votados na circunscricao (nao na secao), para que
    #: a mesma coluna signifique o mesmo candidato em todas as secoes.
    nr_a: Mapped[int | None] = mapped_column(Integer, nullable=True)
    votos_a: Mapped[int] = mapped_column(Integer, default=0)
    nr_b: Mapped[int | None] = mapped_column(Integer, nullable=True)
    votos_b: Mapped[int] = mapped_column(Integer, default=0)
    nr_c: Mapped[int | None] = mapped_column(Integer, nullable=True)
    votos_c: Mapped[int] = mapped_column(Integer, default=0)

    coletado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint(
            "ano", "turno", "cargo", "uf", "municipio", "zona", "secao",
            name="uq_historico_secao",
        ),
        Index("ix_historico_pleito", "ano", "turno", "cargo"),
        Index("ix_historico_uf", "ano", "turno", "cargo", "uf"),
    )
