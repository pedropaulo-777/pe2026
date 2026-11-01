"""secao_resultados: identidade e historia da urna

O boletim de urna nao traz so a contagem. Traz a urna que produziu a
contagem, quando ela foi carregada, aberta e encerrada, quando o boletim foi
emitido, e quantos eleitores com biometria cadastrada nao foram habilitados
por ela. A carga anterior guardava apenas os votos, e por isso respondia a
pergunta "o numero fecha?" sem responder "o caminho do dado foi o caminho
normal?" -- que e a pergunta que estas colunas permitem.

Tudo nulavel: a carga antiga fica no banco sem precisar ser apagada, e as
secoes do 1o turno so ganham estes campos quando forem recarregadas.

Revision ID: a5b8c2e74f13
Revises: f4a7b1d93e62
Create Date: 2026-11-01
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "a5b8c2e74f13"
down_revision: str | None = "f4a7b1d93e62"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COLUNAS = (
    ("local", sa.Integer()),
    ("tipo_urna", sa.SmallInteger()),
    ("biometria_sem_habilitacao", sa.Integer()),
    ("abstencoes", sa.Integer()),
    ("urna", sa.String(length=16)),
    ("carga", sa.String(length=32)),
    ("flashcard", sa.String(length=32)),
    ("carga_em", sa.DateTime(timezone=True)),
    ("aberta_em", sa.DateTime(timezone=True)),
    ("encerrada_em", sa.DateTime(timezone=True)),
    ("emitido_em", sa.DateTime(timezone=True)),
    ("junta", sa.Integer()),
    ("turma", sa.Integer()),
    ("agregadas", sa.String(length=256)),
)


def upgrade() -> None:
    for nome, tipo in COLUNAS:
        op.add_column("secao_resultados", sa.Column(nome, tipo, nullable=True))

    # O numero da urna e o flashcard sao procurados por valor, para achar o
    # mesmo equipamento em duas secoes. Sem indice isso e varredura de meio
    # milhao de linhas por consulta.
    op.create_index("ix_secao_urna", "secao_resultados", ["urna"])
    op.create_index("ix_secao_flashcard", "secao_resultados", ["flashcard"])


def downgrade() -> None:
    op.drop_index("ix_secao_flashcard", table_name="secao_resultados")
    op.drop_index("ix_secao_urna", table_name="secao_resultados")
    for nome, _ in reversed(COLUNAS):
        op.drop_column("secao_resultados", nome)
