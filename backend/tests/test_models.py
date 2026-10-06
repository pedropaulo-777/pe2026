"""Testes do mapeamento das tabelas.

Nao exigem banco: inspecionam os tipos declarados no metadata.
"""
from __future__ import annotations

from sqlalchemy.dialects.postgresql import JSONB

from painel.db.models import (
    Base,
    CandidateResult,
    NationalResult,
    PollLog,
    RawResult,
    Snapshot,
    StateResult,
)


def test_tabelas_previstas_existem():
    esperadas = {
        "raw_results",
        "poll_log",
        "snapshots",
        "national_results",
        "state_results",
        "candidate_results",
    }
    assert esperadas <= set(Base.metadata.tables)


def test_inconsistencias_grava_null_do_sql():
    """Regressao: `None` nao pode virar o escalar JSON `null`.

    Sem `none_as_null`, toda consulta por `inconsistencias IS NOT NULL` casa
    com todas as linhas, produzindo alarme falso de divergencia em 100% dos
    snapshots -- exatamente o erro que este projeto nao pode cometer.
    """
    coluna = Snapshot.__table__.c.inconsistencias
    assert isinstance(coluna.type, JSONB)
    assert coluna.type.none_as_null is True


def test_poll_log_e_separado_de_snapshots():
    """Sem essa separacao nao da para distinguir ausencia de novidade de falha."""
    assert PollLog.__tablename__ != Snapshot.__tablename__
    assert "outcome" in PollLog.__table__.c


def test_bruto_e_unico_por_url_e_hash():
    nomes = {c.name for c in RawResult.__table__.constraints}
    assert "uq_raw_url_hash" in nomes


def test_snapshot_e_unico_por_conteudo():
    nomes = {c.name for c in Snapshot.__table__.constraints}
    assert "uq_snapshot_conteudo" in nomes


def test_bruto_preserva_payload_e_hash():
    colunas = RawResult.__table__.c
    assert "payload" in colunas
    assert "payload_sha256" in colunas
    assert "disk_path" in colunas


def test_rastreabilidade_de_versao_do_processamento():
    assert "processor_version" in RawResult.__table__.c
    assert "processor_version" in Snapshot.__table__.c


def test_snapshot_guarda_os_tres_horarios():
    """Geracao e totalizacao vem do TSE; coleta e nossa. Os tres importam."""
    colunas = Snapshot.__table__.c
    assert {"gerado_em", "totalizado_em", "coletado_em"} <= set(colunas.keys())


def test_resultados_tem_totais_de_voto():
    for modelo in (NationalResult, StateResult):
        colunas = set(modelo.__table__.c.keys())
        assert {"votos_validos", "votos_brancos", "votos_nulos"} <= colunas


def test_candidato_guarda_percentual_do_tse():
    assert "percentual" in CandidateResult.__table__.c
