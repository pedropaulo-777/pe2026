"""municipio_resultados: resultado por cidade

A divulgacao publica por municipio, e a malha do IBGE e desenhada por
municipio -- mas as duas usam codigos diferentes. O elo e o campo `cdi` da
configuracao do proprio TSE, que da o codigo IBGE de cada municipio dele, e
por isso ele e guardado aqui: sem ele a tela nao tem como pintar o poligono.

Revision ID: f4a7b1d93e62
Revises: e3f6a9c25d81
Create Date: 2026-10-26
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "f4a7b1d93e62"
down_revision: str | None = "e3f6a9c25d81"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "municipio_resultados",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("eleicao", sa.Integer(), nullable=False),
        sa.Column("turno", sa.Integer(), nullable=False),
        sa.Column("cargo", sa.Integer(), nullable=False),
        sa.Column("uf", sa.String(length=2), nullable=False),
        sa.Column("codigo", sa.String(length=8), nullable=False),
        sa.Column("codigo_ibge", sa.String(length=8), nullable=False),
        sa.Column("nome", sa.String(length=128), nullable=False),
        sa.Column("secoes_totais", sa.Integer(), nullable=False),
        sa.Column("secoes_totalizadas", sa.Integer(), nullable=False),
        sa.Column("pct_secoes_totalizadas", sa.Numeric(7, 4), nullable=False),
        sa.Column("eleitorado", sa.BigInteger(), nullable=False),
        sa.Column("comparecimento", sa.BigInteger(), nullable=False),
        sa.Column("votos_validos", sa.BigInteger(), nullable=False),
        sa.Column("votos_brancos", sa.BigInteger(), nullable=False),
        sa.Column("votos_nulos", sa.BigInteger(), nullable=False),
        sa.Column(
            "por_candidato", postgresql.JSONB(astext_type=sa.Text()), nullable=False
        ),
        sa.Column("origem", sa.String(length=16), nullable=False),
        sa.Column("totalizado_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "coletado_em", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "eleicao", "turno", "cargo", "uf", "codigo",
            name="uq_municipio_resultado",
        ),
    )
    op.create_index(
        "ix_municipio_recorte", "municipio_resultados",
        ["eleicao", "turno", "cargo"],
    )
    op.create_index(
        "ix_municipio_ibge", "municipio_resultados", ["codigo_ibge"]
    )


def downgrade() -> None:
    op.drop_index("ix_municipio_ibge", table_name="municipio_resultados")
    op.drop_index("ix_municipio_recorte", table_name="municipio_resultados")
    op.drop_table("municipio_resultados")
