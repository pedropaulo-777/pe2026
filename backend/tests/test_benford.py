"""Testes da analise de Benford.

O risco deste modulo nao e errar uma conta: e dar veredito onde nao cabe
veredito. Por isso boa parte dos testes abaixo verifica que ele RECUSA
analisar, e nao que ele analisa bem.
"""
from __future__ import annotations

import math
import random

import pytest

from painel.analise.benford import (
    Classificacao,
    aplicabilidade,
    analisar,
    esperado_primeiro_digito,
    esperado_segundo_digito,
    primeiro_digito,
    segundo_digito,
)


def amostra_benford(n: int, semente: int = 7) -> list[int]:
    """Conjunto que segue Benford por construcao.

    Numeros log-uniformes entre 1 e 100.000 -- cinco ordens de grandeza, que e
    exatamente a condicao que dado eleitoral nao costuma ter.
    """
    rnd = random.Random(semente)
    return [int(10 ** rnd.uniform(0, 5)) for _ in range(n)]


class TestDistribuicoesEsperadas:
    def test_primeiro_digito_soma_um(self):
        assert math.isclose(sum(esperado_primeiro_digito().values()), 1.0, abs_tol=1e-12)

    def test_segundo_digito_soma_um(self):
        assert math.isclose(sum(esperado_segundo_digito().values()), 1.0, abs_tol=1e-12)

    def test_o_um_aparece_em_trinta_por_cento(self):
        assert round(esperado_primeiro_digito()[1], 3) == 0.301

    def test_segundo_digito_e_quase_uniforme(self):
        """A diferenca entre o mais e o menos provavel e pequena.

        E por isso que o 2BL precisa de limiar proprio: as dez categorias ficam
        perto umas das outras, e o mesmo afastamento relativo da MAD menor.
        """
        p = esperado_segundo_digito()
        # De 0,1197 (digito 0) a 0,0850 (digito 9): 3,5 pontos de amplitude,
        # contra 28 no primeiro digito, que vai de 0,301 a 0,046.
        assert round(p[0], 4) == 0.1197
        assert round(p[9], 4) == 0.0850
        assert max(p.values()) - min(p.values()) < 0.04

    def test_o_segundo_digito_inclui_zero(self):
        assert 0 in esperado_segundo_digito()
        assert 0 not in esperado_primeiro_digito()


class TestExtracaoDeDigitos:
    @pytest.mark.parametrize("valor,esperado", [(7, 7), (42, 4), (1234, 1), (900, 9)])
    def test_primeiro_digito(self, valor: int, esperado: int):
        assert primeiro_digito(valor) == esperado

    @pytest.mark.parametrize("valor,esperado", [(42, 2), (1234, 2), (900, 0)])
    def test_segundo_digito(self, valor: int, esperado: int):
        assert segundo_digito(valor) == esperado

    def test_numero_de_uma_casa_nao_tem_segundo_digito(self):
        assert segundo_digito(7) is None

    @pytest.mark.parametrize("valor", [0, -1, -500])
    def test_zero_e_negativo_sao_descartados(self, valor: int):
        """Zero nao tem digito significativo, e voto negativo nao existe.

        Tratar zero como digito 0 inflaria artificialmente uma categoria.
        """
        assert primeiro_digito(valor) is None
        assert segundo_digito(valor) is None


class TestAplicabilidade:
    """O coracao do modulo: quando NAO opinar."""

    def test_poucas_observacoes_nao_passam(self):
        # 27 UFs e o que o painel tem hoje em abrangencia estadual.
        assert not aplicabilidade(amostra_benford(27)).aplicavel

    def test_faixa_estreita_nao_passa(self):
        """O caso real: secao eleitoral tem teto legal de eleitores.

        Milhares de observacoes, todas entre 100 e 400 -- uma ordem de
        grandeza. Benford nao se aplica, por mais dado que haja.
        """
        rnd = random.Random(3)
        valores = [rnd.randint(100, 400) for _ in range(5000)]
        apto = aplicabilidade(valores)
        assert not apto.aplicavel
        assert apto.observacoes == 5000
        assert "ordem" in " ".join(apto.motivos)

    def test_conjunto_amplo_e_numeroso_passa(self):
        assert aplicabilidade(amostra_benford(2000)).aplicavel

    def test_um_outlier_nao_cria_ordem_de_grandeza(self):
        """Razao entre maximo e minimo enganaria; peso por decada nao.

        Mil valores na casa das centenas mais um unico valor na dos milhoes
        dariam cinco ordens de grandeza por razao, e continuam sendo um
        conjunto de faixa estreita.
        """
        valores = [250] * 1000 + [9_000_000]
        assert not aplicabilidade(valores).aplicavel

    def test_motivos_sao_explicitos(self):
        apto = aplicabilidade([250] * 10)
        assert not apto.aplicavel
        assert len(apto.motivos) == 2


class TestAnalise:
    def test_recusa_veredito_quando_nao_aplicavel(self):
        r = analisar([250] * 1000)
        assert r.classificacao is Classificacao.NAO_APLICAVEL
        assert r.mad is None
        assert "nao aplicavel" in r.explicacao.lower()

    def test_mostra_a_distribuicao_mesmo_recusando(self):
        """Descrever o dado e legitimo; concluir sobre ele e que nao e."""
        r = analisar([250] * 1000)
        assert sum(r.observado.values()) == 1000
        assert r.observado[2] == 1000

    def test_amostra_benford_sai_normal(self):
        r = analisar(amostra_benford(3000))
        assert r.aplicabilidade.aplicavel
        assert r.classificacao is Classificacao.NORMAL
        assert r.mad is not None and r.mad < 0.006

    def test_amostra_deformada_sai_como_desvio(self):
        """Metade do conjunto forcada a comecar com 5."""
        base = amostra_benford(3000)
        deformada = base[:1500] + [int("5" + str(v)[1:] or "5") for v in base[1500:]]
        r = analisar(deformada)
        assert r.classificacao is Classificacao.DESVIO_ESTATISTICO

    def test_a_explicacao_nunca_afirma_fraude(self):
        """Trava explicita: a palavra nao pode sair deste modulo.

        A especificacao do projeto proibe afirmar fraude com base estatistica,
        e e justamente no texto de apoio que isso escaparia.
        """
        for valores in ([250] * 1000, amostra_benford(3000)):
            for digito in (1, 2):
                texto = analisar(valores, digito=digito).explicacao.lower()
                assert "fraude" not in texto or "nao sustenta" in texto

    def test_segundo_digito_roda_e_tem_dez_categorias(self):
        r = analisar(amostra_benford(3000), digito=2)
        assert r.digito == 2
        assert set(r.observado) == set(range(10))

    def test_qui_quadrado_vem_com_o_critico_ao_lado(self):
        """Sozinho, o qui-quadrado nao diz nada em amostra grande."""
        r = analisar(amostra_benford(3000))
        assert r.qui_quadrado is not None
        assert r.qui_quadrado_critico == 15.507

    def test_proporcoes_somam_um(self):
        r = analisar(amostra_benford(3000))
        assert math.isclose(sum(r.proporcao_observada.values()), 1.0, abs_tol=1e-9)

    def test_versao_acompanha_o_resultado(self):
        """Limiar mexido depois da apuracao invalidaria a comparacao."""
        assert analisar(amostra_benford(500)).versao.startswith("benford-")

    def test_digito_invalido_e_recusado(self):
        with pytest.raises(ValueError):
            analisar([1, 2, 3], digito=3)

    def test_lista_vazia_nao_quebra(self):
        r = analisar([])
        assert r.classificacao is Classificacao.NAO_APLICAVEL
