"""Testes da janela da serie historica.

Nao exigem banco: compilam a consulta e inspecionam o SQL. Os modelos usam
JSONB e nao sobem em SQLite, entao este e o nivel de verificacao disponivel
sem subir PostgreSQL.
"""
from __future__ import annotations

from painel.api.queries import consulta_ultimos_snapshots


def _sql(limite: int = 500) -> str:
    return str(
        consulta_ultimos_snapshots(6258, 1, "br", limite).compile(
            compile_kwargs={"literal_binds": True}
        )
    )


def test_pega_os_mais_recentes_e_nao_os_mais_antigos():
    """Regressao: a serie precisa alcancar o presente.

    A consulta ordenava `totalizado_em` crescente e cortava no limite, o que
    entrega os snapshots MAIS ANTIGOS. Com 61 mil snapshots no ensaio, o
    grafico de evolucao desenhava as primeiras horas de coleta e parava ali:
    uma serie que nunca chegava na apuracao em curso e, portanto, nao batia
    com o placar exibido ao lado.
    """
    sql = _sql().upper()
    ordem = sql[sql.index("ORDER BY") :]
    assert "TOTALIZADO_EM DESC" in ordem
    assert "TOTALIZADO_EM ASC" not in ordem


def test_desempata_por_id_no_mesmo_sentido_da_ordenacao():
    """Snapshots do mesmo instante nao podem sair embaralhados.

    O TSE publica varias abrangencias com o mesmo horario de totalizacao; com
    o desempate em sentido oposto ao da ordenacao, a janela dos mais recentes
    poderia incluir um e excluir outro do mesmo instante.
    """
    ordem = _sql().upper()
    ordem = ordem[ordem.index("ORDER BY") :]
    assert ordem.count("DESC") == 2


def test_respeita_o_limite_pedido():
    assert "LIMIT 7" in _sql(7).upper()
