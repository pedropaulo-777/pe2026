"""correspondencias_esperadas: o documento de antes do pleito

Todo o resto do banco e posterior a votacao. A correspondencia esperada e
publicada antes, e diz qual urna com qual carga deveria atender cada secao.
Cruza-la com o boletim e o unico confronto entre um documento de antes e um
de depois -- nao e circular como boletim x divulgacao, que sao dois produtos
do mesmo totalizador.

Guarda tambem a cadeia de preparacao: maquina que gerou a midia, serie do TPM
dela e flash card usado. Indices em maquina e flashcard porque a pergunta
interessante e "as anomalias se concentram em algum elo?", e ela e uma
agregacao por esses campos.

Revision ID: c7d1e4a92b58
Revises: b6c9d3f85a24
Create Date: 2026-11-02
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "c7d1e4a92b58"
down_revision: str | None = "b6c9d3f85a24"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "correspondencias_esperadas",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("turno", sa.Integer(), nullable=False),
        sa.Column("uf", sa.String(length=2), nullable=False),
        sa.Column("municipio", sa.String(length=8), nullable=False),
        sa.Column("municipio_nome", sa.String(length=128), nullable=False),
        sa.Column("zona", sa.Integer(), nullable=False),
        sa.Column("secao", sa.Integer(), nullable=False),
        sa.Column("local", sa.Integer(), nullable=True),
        sa.Column("urna", sa.String(length=16), nullable=True),
        sa.Column("carga", sa.String(length=32), nullable=True),
        sa.Column("flashcard", sa.String(length=32), nullable=True),
        sa.Column("carga_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("alterada", sa.String(length=1), nullable=True),
        sa.Column("maquina_geracao", sa.String(length=64), nullable=True),
        sa.Column("tpm_geracao", sa.String(length=64), nullable=True),
        sa.Column("maquina_transmissao", sa.String(length=64), nullable=True),
        sa.Column("tpm_transmissao", sa.String(length=64), nullable=True),
        sa.Column(
            "coletado_em", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "turno", "uf", "municipio", "zona", "secao",
            name="uq_correspondencia_esperada",
        ),
    )
    op.create_index(
        "ix_correspondencia_recorte", "correspondencias_esperadas", ["turno", "uf"]
    )
    op.create_index(
        "ix_correspondencia_maquina", "correspondencias_esperadas",
        ["maquina_geracao"],
    )
    op.create_index(
        "ix_correspondencia_flashcard", "correspondencias_esperadas", ["flashcard"]
    )


def downgrade() -> None:
    op.drop_index(
        "ix_correspondencia_flashcard", table_name="correspondencias_esperadas"
    )
    op.drop_index(
        "ix_correspondencia_maquina", table_name="correspondencias_esperadas"
    )
    op.drop_index(
        "ix_correspondencia_recorte", table_name="correspondencias_esperadas"
    )
    op.drop_table("correspondencias_esperadas")
