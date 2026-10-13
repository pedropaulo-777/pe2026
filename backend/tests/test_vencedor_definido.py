"""Testes da conclusao de que a disputa ja esta decidida.

E o calculo mais consequente do painel: dizer que alguem venceu e ter de
desdizer destroi a credibilidade de tudo o que a tela mostrar depois. Por isso
os testes aqui pesam mais para o lado de NAO concluir cedo do que para o de
concluir rapido.

O que a conclusao nao e: proclamacao. Quem diploma e a Justica Eleitoral. O
painel so afirma que a aritmetica fechou, e afirma isso sob rotulo de calculo.
"""
from __future__ import annotations

from decimal import Decimal

import pytest

from painel.api.queries import MARGEM_DEFINIDO, _derivar


class Cand:
    """Dublê do resultado por candidato, com o que `_derivar` lê."""

    def __init__(self, numero: str, votos: int, percentual: str = "0.00"):
        self.numero = numero
        self.votos = votos
        self.percentual = percentual
        self.nome = numero
        self.partido = "XX"


def derivar(primeiro: int, segundo: int, totalizadas: int, totais: int, validos: int):
    return _derivar(
        [Cand("22", primeiro), Cand("13", segundo)],
        secoes_nao_totalizadas=totais - totalizadas,
        secoes_totais=totais,
        votos_validos=validos,
    )


def test_no_comeco_nao_ha_vencedor_definido():
    """1% apurado e diferenca grande ainda nao decide nada."""
    d = derivar(primeiro=700, segundo=300, totalizadas=10, totais=1000, validos=1000)
    assert d.vencedor_definido is None


def test_com_tudo_totalizado_quem_lidera_venceu():
    """Sem secao pendente nao ha voto para entrar."""
    d = derivar(primeiro=700, segundo=300, totalizadas=1000, totais=1000, validos=1000)
    assert d.vencedor_definido == "22"


def test_diferenca_maior_que_o_que_falta_com_folga_decide():
    # 900 secoes totalizadas, 100 faltando; media de 100 votos por secao
    # totalizada => ~10.000 restantes. Diferenca de 20.000 supera a folga.
    d = derivar(
        primeiro=55_000, segundo=35_000, totalizadas=900, totais=1000, validos=90_000
    )
    assert d.vencedor_definido == "22"


def test_diferenca_apenas_igual_ao_que_falta_nao_decide():
    """Sem a folga, a conclusao dependeria de a estimativa estar certa.

    A estimativa supoe que as secoes que faltam tem o tamanho medio. As do
    exterior e as de dificil acesso totalizam por ultimo e nao tem esse perfil.
    """
    # ~10.000 restantes, diferenca de exatamente 10.000.
    d = derivar(
        primeiro=50_000, segundo=40_000, totalizadas=900, totais=1000, validos=90_000
    )
    assert d.vencedor_definido is None


def test_a_folga_e_de_vinte_e_cinco_por_cento():
    """Trava o valor: afrouxar isto e uma decisao, nao um detalhe."""
    assert MARGEM_DEFINIDO == Decimal("1.25")
    # Restantes ~10.000, entao o limiar e 12.500 de diferenca. Mover um voto
    # de um candidato para o outro mexe DOIS na diferenca: 1.200 de cada lado
    # da 12.400, logo abaixo; 1.300 da 12.600, logo acima.
    assert derivar(
        primeiro=50_000 + 1_200, segundo=40_000 - 1_200,
        totalizadas=900, totais=1000, validos=90_000,
    ).vencedor_definido is None
    assert derivar(
        primeiro=50_000 + 1_300, segundo=40_000 - 1_300,
        totalizadas=900, totais=1000, validos=90_000,
    ).vencedor_definido == "22"


def test_empate_nao_decide():
    d = derivar(
        primeiro=45_000, segundo=45_000, totalizadas=999, totais=1000, validos=90_000
    )
    assert d.vencedor_definido is None


def test_empate_no_fim_tambem_nao_decide():
    """Nem com tudo apurado: empate nao tem vencedor, tem criterio de desempate."""
    d = derivar(
        primeiro=45_000, segundo=45_000, totalizadas=1000, totais=1000, validos=90_000
    )
    assert d.vencedor_definido is None


def test_zero_voto_nao_decide():
    """No minuto zero ninguem venceu, por mais que a lista tenha uma ordem."""
    d = derivar(primeiro=0, segundo=0, totalizadas=0, totais=1000, validos=0)
    assert d.vencedor_definido is None


def test_candidato_unico_nao_decide_por_aqui():
    """Sem segundo colocado nao ha diferenca a comparar."""
    d = _derivar([Cand("22", 100)], secoes_nao_totalizadas=0, secoes_totais=1, votos_validos=100)
    assert d.vencedor_definido is None


def test_a_conclusao_nao_depende_de_para_quem_os_votos_irao():
    """Pior caso: todos os votos que faltam vao para o segundo colocado.

    Se mesmo assim ele nao alcanca, a conclusao vale sem supor tendencia
    nenhuma -- que e o que separa isto de uma projecao.
    """
    d = derivar(
        primeiro=60_000, segundo=30_000, totalizadas=900, totais=1000, validos=90_000
    )
    restantes = d.votos_restantes_estimados or 0
    assert d.vencedor_definido == "22"
    assert 60_000 > 30_000 + restantes


@pytest.mark.parametrize("totalizadas", [1, 50, 200, 500, 800])
def test_nunca_decide_cedo_com_disputa_equilibrada(totalizadas: int):
    """Caso mais perigoso: diferenca pequena e muita secao por totalizar."""
    d = derivar(
        primeiro=46_000, segundo=44_000,
        totalizadas=totalizadas, totais=1000, validos=90_000,
    )
    assert d.vencedor_definido is None
