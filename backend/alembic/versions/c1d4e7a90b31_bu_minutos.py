"""bu_minutos: recebimento de boletins de urna

Tabela separada de proposito. O dado vem dos dados abertos do TSE, publicado
depois do pleito, e mede outro relogio: `DT_BU_RECEBIDO` e quando o boletim
chegou a totalizacao, nao quando o resultado foi totalizado e divulgado.
Misturar com `snapshots` apagaria essa distincao.

Revision ID: c1d4e7a90b31
Revises: b548ca27229b
Create Date: 2026-10-18
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "c1d4e7a90b31"
down_revision: str | None = "b548ca27229b"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "bu_minutos",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("eleicao", sa.Integer(), nullable=False),
        sa.Column("turno", sa.Integer(), nullable=False),
        sa.Column("cargo", sa.Integer(), nullable=False),
        sa.Column("uf", sa.String(length=2), nullable=False),
        # Sem fuso: o TSE publica em horario de Brasilia, e gravar com fuso
        # sugeriria uma conversao que nao fizemos.
        sa.Column("minuto", sa.DateTime(timezone=False), nullable=False),
        sa.Column("secoes", sa.Integer(), nullable=False),
        sa.Column("aptos", sa.BigInteger(), nullable=False),
        sa.Column("comparecimento", sa.BigInteger(), nullable=False),
        sa.Column("votos_nominais", sa.BigInteger(), nullable=False),
        sa.Column("votos_brancos", sa.BigInteger(), nullable=False),
        sa.Column("votos_nulos", sa.BigInteger(), nullable=False),
        sa.Column(
            "por_candidato",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
        ),
        sa.Column("arquivo", sa.String(length=128), nullable=False),
        # SHA-512 publicado pelo TSE e conferido no download. E o que liga a
        # serie reconstruida ao bruto de onde ela saiu.
        sa.Column("sha512", sa.String(length=128), nullable=False),
        sa.Column(
            "processado_em",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "eleicao", "turno", "cargo", "uf", "minuto", name="uq_bu_minuto"
        ),
    )
    op.create_index("ix_bu_minutos_eleicao", "bu_minutos", ["eleicao"])
    op.create_index("ix_bu_minutos_cargo", "bu_minutos", ["cargo"])
    op.create_index("ix_bu_minutos_uf", "bu_minutos", ["uf"])
    op.create_index("ix_bu_minutos_minuto", "bu_minutos", ["minuto"])
    op.create_index(
        "ix_bu_serie", "bu_minutos", ["eleicao", "turno", "cargo", "minuto"]
    )


def downgrade() -> None:
    op.drop_index("ix_bu_serie", table_name="bu_minutos")
    op.drop_index("ix_bu_minutos_minuto", table_name="bu_minutos")
    op.drop_index("ix_bu_minutos_uf", table_name="bu_minutos")
    op.drop_index("ix_bu_minutos_cargo", table_name="bu_minutos")
    op.drop_index("ix_bu_minutos_eleicao", table_name="bu_minutos")
    op.drop_table("bu_minutos")
