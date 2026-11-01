"""analise_runs: a analise gravada, com versao e parametros

A bateria le meio milhao de secoes UF a UF: medido no 2o turno, 24s a de urna
e 18s a pareada. Recalcular 42 segundos a cada visita de pagina e desperdicio
-- o pleito terminou e o numero nao muda mais.

Gravar tambem e o que o projeto pede: toda analise deve registrar metodo,
versao, parametros e resultado, para poder ser refeita e conferida depois. Uma
analise que so existe dentro de uma resposta HTTP nao e reproduzivel.

A chave e (camada, eleicao, turno, cargo, versao). Mudar a versao do algoritmo
cria um registro novo em vez de sobrescrever o antigo, o que preserva o que
foi afirmado com a versao anterior.

Revision ID: b6c9d3f85a24
Revises: a5b8c2e74f13
Create Date: 2026-11-01
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "b6c9d3f85a24"
down_revision: str | None = "a5b8c2e74f13"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "analise_runs",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("camada", sa.String(length=32), nullable=False),
        sa.Column("versao", sa.String(length=32), nullable=False),
        sa.Column("eleicao", sa.Integer(), nullable=False),
        sa.Column("turno", sa.Integer(), nullable=False),
        sa.Column("cargo", sa.Integer(), nullable=False),
        sa.Column(
            "parametros", postgresql.JSONB(astext_type=sa.Text()), nullable=False
        ),
        sa.Column(
            "resultado", postgresql.JSONB(astext_type=sa.Text()), nullable=False
        ),
        sa.Column("segundos", sa.Numeric(10, 2), nullable=True),
        sa.Column(
            "criado_em", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "camada", "eleicao", "turno", "cargo", "versao",
            name="uq_analise_run",
        ),
    )
    op.create_index(
        "ix_analise_run_recorte", "analise_runs",
        ["camada", "eleicao", "turno", "cargo"],
    )


def downgrade() -> None:
    op.drop_index("ix_analise_run_recorte", table_name="analise_runs")
    op.drop_table("analise_runs")
