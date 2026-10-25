"""pais_resultados: recorte por cidade do exterior

O TSE publica o voto de fora do pais na abrangencia `zz` e modela cada cidade
como um "municipio" dentro dela. Tabela propria porque a coleta e propria:
186 arquivos por ciclo, contra 30 da coleta principal.

Revision ID: d2e5f8b41c70
Revises: c1d4e7a90b31
Create Date: 2026-10-25
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "d2e5f8b41c70"
down_revision: str | None = "c1d4e7a90b31"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "pais_resultados",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("eleicao", sa.Integer(), nullable=False),
        sa.Column("turno", sa.Integer(), nullable=False),
        sa.Column("cargo", sa.Integer(), nullable=False),
        sa.Column("codigo", sa.String(length=8), nullable=False),
        sa.Column("nome", sa.String(length=128), nullable=False),
        sa.Column("secoes_totais", sa.Integer(), nullable=False),
        sa.Column("secoes_totalizadas", sa.Integer(), nullable=False),
        sa.Column("pct_secoes_totalizadas", sa.Numeric(7, 4), nullable=False),
        sa.Column("eleitorado", sa.BigInteger(), nullable=False),
        sa.Column("comparecimento", sa.BigInteger(), nullable=False),
        sa.Column("total_votos", sa.BigInteger(), nullable=False),
        sa.Column("votos_validos", sa.BigInteger(), nullable=False),
        sa.Column("votos_brancos", sa.BigInteger(), nullable=False),
        sa.Column("votos_nulos", sa.BigInteger(), nullable=False),
        sa.Column(
            "por_candidato",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
        ),
        sa.Column("totalizado_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "coletado_em",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("payload_sha256", sa.String(length=64), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "eleicao", "turno", "cargo", "codigo", name="uq_pais_resultado"
        ),
    )
    op.create_index("ix_pais_resultados_eleicao", "pais_resultados", ["eleicao"])
    op.create_index("ix_pais_resultados_cargo", "pais_resultados", ["cargo"])
    op.create_index(
        "ix_pais_eleicao", "pais_resultados", ["eleicao", "turno", "cargo"]
    )


def downgrade() -> None:
    op.drop_index("ix_pais_eleicao", table_name="pais_resultados")
    op.drop_index("ix_pais_resultados_cargo", table_name="pais_resultados")
    op.drop_index("ix_pais_resultados_eleicao", table_name="pais_resultados")
    op.drop_table("pais_resultados")
