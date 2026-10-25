"""Precisao dos percentuais na resposta da API.

O projeto exibe percentual do TSE como string, com a precisao publicada, para
que nenhum arredondamento nosso apareca na tela. Esse contrato vale para
qualquer lugar onde um percentual saia -- inclusive dentro de dicionarios.
"""
from __future__ import annotations

import json
from decimal import Decimal

from painel.api import schemas


def _resumo(**extra) -> schemas.ResumoUf:
    base = dict(
        uf="ba",
        final=True,
        totalizado_em=None,
        percentual_totalizado=Decimal("100.0000"),
        secoes_totais=4,
        secoes_totalizadas=4,
        votos_validos=10,
        lider_numero="13",
        lider_nome="LULA",
        lider_partido="PT",
        lider_votos=7,
        lider_percentual=Decimal("66.1700"),
        diferenca_para_segundo=4,
        por_candidato={"13": 7, "22": 3},
        percentual_por_candidato={
            "13": Decimal("66.1700"),
            "22": Decimal("28.5300"),
        },
    )
    base.update(extra)
    return schemas.ResumoUf(**base)


def test_percentual_dentro_de_dicionario_sai_com_duas_casas():
    """Regressao: o serializador so tratava campo escalar.

    Num `dict[str, Decimal]` ele recebia o DICIONARIO, nao o Decimal, e os
    valores internos saiam com a escala da coluna do banco. A tela mostrava
    `66,1700%` no detalhe do estado ao lado de `45,17%` no placar -- o mesmo
    tipo de numero com precisoes diferentes, sugerindo exatidao que a origem
    nao publicou.
    """
    d = json.loads(_resumo().model_dump_json())
    assert d["percentual_por_candidato"] == {"13": "66.17", "22": "28.53"}


def test_percentual_escalar_continua_com_duas_casas():
    d = json.loads(_resumo().model_dump_json())
    assert d["lider_percentual"] == "66.17"
    assert d["percentual_totalizado"] == "100.00"


def test_percentual_nao_vira_ponto_flutuante():
    """String, nao numero: float introduziria erro de representacao."""
    bruto = _resumo().model_dump_json()
    assert '"66.17"' in bruto
    assert "66.17000" not in bruto


def test_dicionario_de_inteiros_passa_intacto():
    """So Decimal e formatado; contagem de votos continua numero."""
    d = json.loads(_resumo().model_dump_json())
    assert d["por_candidato"] == {"13": 7, "22": 3}
