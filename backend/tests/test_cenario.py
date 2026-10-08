"""Testes do cenario sintetico do ensaio.

O que se verifica aqui nao e estetica da curva: sao as duas propriedades que,
se quebrarem, fazem o painel mentir sobre o dado -- ainda que o dado seja
sintetico.

1. **Voto nao retrocede.** Qualquer curva usada no ensaio tem de ser
   monotonica nao decrescente. Foi exatamente isso que o vies somado ao
   acumulado nao garantia.
2. **O fim e o oficial.** Em `fracao = 1` o ensaio tem de reproduzir o
   resultado real, senao ele deixa de ser ensaio da apuracao de verdade.
"""
from __future__ import annotations

from decimal import Decimal

import pytest

from painel.ensaio.cenario import (
    REGIAO,
    avanco_da_uf,
    expoente_do_candidato,
)

UFS = sorted(u for u in REGIAO if u != "zz")
PASSOS = [Decimal(i) / Decimal(400) for i in range(401)]


@pytest.mark.parametrize("uf", UFS)
def test_avanco_nunca_retrocede(uf: str):
    porte = (UFS.index(uf) + 1) / len(UFS)
    anterior = Decimal(-1)
    for f in PASSOS:
        atual = avanco_da_uf(uf, porte, f)
        assert atual >= anterior, f"{uf} retrocedeu em {f}: {anterior} -> {atual}"
        anterior = atual


@pytest.mark.parametrize("uf", UFS)
def test_avanco_termina_exatamente_em_um(uf: str):
    """Sem isso o ensaio nunca fecharia com o resultado oficial."""
    assert avanco_da_uf(uf, 0.5, Decimal(1)) == Decimal(1)


@pytest.mark.parametrize("uf", UFS)
def test_avanco_comeca_em_zero(uf: str):
    assert avanco_da_uf(uf, 0.5, Decimal(0)) == Decimal(0)


def test_ufs_nao_totalizam_juntas():
    """Se todas andassem igual, mapa e tabela por UF nao mostrariam nada."""
    meio = {
        uf: avanco_da_uf(uf, (i + 1) / len(UFS), Decimal("0.45"))
        for i, uf in enumerate(UFS)
    }
    assert len(set(meio.values())) > len(UFS) // 2


def test_avanco_anda_em_degraus():
    """Totalizacao e lote, nao fluxo: tem de haver patamar e salto.

    Sem degrau a curva e lisa e o grafico de evolucao nao tem o que mostrar --
    foi essa a reclamacao que originou este cenario.
    """
    valores = [avanco_da_uf("sp", 1.0, f) for f in PASSOS]
    parados = sum(1 for a, b in zip(valores, valores[1:]) if a == b)
    saltos = sum(1 for a, b in zip(valores, valores[1:]) if b > a)
    assert parados > 0, "curva lisa: nao ha patamar entre lotes"
    assert saltos > 5, "poucos lotes para formar degraus visiveis"


def test_expoentes_opostos_entre_os_dois_principais():
    """Num mesmo estado os votos dos dois nao chegam na mesma ordem.

    E daqui que vem a variacao do percentual DENTRO da UF ao longo da noite.
    """
    diferentes = [
        uf
        for uf in UFS
        if expoente_do_candidato(uf, "13") != expoente_do_candidato(uf, "22")
    ]
    assert len(diferentes) == len(UFS)


@pytest.mark.parametrize("uf", ["ba", "sp", "rs", "ac"])
def test_expoente_e_positivo(uf: str):
    """Expoente nao positivo quebraria a monotonia da curva de chegada."""
    for numero in ("13", "22"):
        assert expoente_do_candidato(uf, numero) > 0
