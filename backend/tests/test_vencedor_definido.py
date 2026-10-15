"""Testes da conclusao de que a eleicao ja esta decidida.

E o calculo mais consequente do painel: dizer que alguem venceu e ter de
desdizer destroi a credibilidade de tudo o que a tela mostrar depois.

A regra e **maioria absoluta dos votos validos**, e nao liderar de forma
inalcancavel. As duas coisas coincidem quando ha dois candidatos e divergem
quando ha mais -- e foi exatamente onde a versao anterior errava.

O que a conclusao nao e: proclamacao. Quem diploma e a Justica Eleitoral. O
painel so afirma que a aritmetica fechou, e afirma isso sob rotulo de calculo.
"""
from __future__ import annotations

import pytest

from painel.api.queries import _derivar


class Cand:
    """Duble do resultado por candidato, com o que `_derivar` le."""

    def __init__(self, numero: str, votos: int, percentual: str = "0.00"):
        self.numero = numero
        self.votos = votos
        self.percentual = percentual
        self.nome = numero
        self.partido = "XX"


def derivar(votos: list[int], totalizadas: int, totais: int, validos: int | None = None):
    """`votos` em ordem decrescente; `validos` default e a soma deles."""
    cands = [Cand(str(10 + i), v) for i, v in enumerate(votos)]
    return _derivar(
        cands,
        secoes_nao_totalizadas=totais - totalizadas,
        secoes_totais=totais,
        votos_validos=sum(votos) if validos is None else validos,
    )


def dois(primeiro: int, segundo: int, totalizadas: int, totais: int, validos: int):
    return _derivar(
        [Cand("22", primeiro), Cand("13", segundo)],
        secoes_nao_totalizadas=totais - totalizadas,
        secoes_totais=totais,
        votos_validos=validos,
    )


class TestDoisCandidatos:
    """Com dois nomes, inalcancavel e maioria absoluta sao a mesma coisa."""

    def test_no_comeco_nao_ha_vencedor(self):
        assert dois(700, 300, 10, 1000, 1000).vencedor_definido is None

    def test_com_tudo_totalizado_quem_lidera_venceu(self):
        assert dois(700, 300, 1000, 1000, 1000).vencedor_definido == "22"

    def test_um_voto_acima_da_metade_ja_decide(self):
        """Regressao do caso real do ensaio.

        Diferenca de 2.197.774 contra 2.191.061 restantes: todos os restantes
        indo para o segundo o deixariam 6.713 atras. Esta decidido.
        """
        d = dois(50_001, 39_999, 900, 1000, 90_000)
        assert d.votos_restantes_estimados == 10_000
        assert d.vencedor_definido == "22"

    def test_empate_no_limite_nao_decide(self):
        """Se todos os restantes derem empate, nao ha vencedor."""
        d = dois(50_000, 40_000, 900, 1000, 90_000)
        assert d.votos_restantes_estimados == 10_000
        assert d.vencedor_definido is None

    def test_empate_nao_decide(self):
        assert dois(45_000, 45_000, 999, 1000, 90_000).vencedor_definido is None

    def test_zero_voto_nao_decide(self):
        assert dois(0, 0, 0, 1000, 0).vencedor_definido is None

    @pytest.mark.parametrize("totalizadas", [1, 50, 200, 500, 800])
    def test_nunca_decide_cedo_com_disputa_equilibrada(self, totalizadas: int):
        d = dois(46_000, 44_000, totalizadas, 1000, 90_000)
        assert d.vencedor_definido is None


class TestMaisDeDoisCandidatos:
    """Onde a regra antiga errava: primeiro lugar nao e o cargo."""

    def test_lider_inalcancavel_sem_maioria_nao_decide(self):
        """Caso real do 1o turno de 2026, em escala.

        99,8% apurado, lider com 47% dos validos e 2,2 milhoes de vantagem
        sobre o segundo. Primeiro lugar matematicamente garantido -- e segundo
        turno, nao eleicao.
        """
        d = derivar([55_995_694, 53_772_264, 9_288_780], 998, 1000,
                    validos=119_056_738)
        assert d.lider_numero == "10"
        assert d.diferenca_absoluta == 2_223_430
        assert d.vencedor_definido is None

    def test_maioria_absoluta_decide_mesmo_com_doze_nomes(self):
        """Mais de 50% dos validos elege no 1o turno."""
        d = derivar([60_000, 20_000, 10_000], 990, 1000, validos=90_000)
        assert d.vencedor_definido == "10"

    def test_exatamente_metade_nao_decide(self):
        """Maioria ABSOLUTA: metade nao basta."""
        d = derivar([45_000, 30_000, 15_000], 1000, 1000, validos=90_000)
        assert d.vencedor_definido is None

    def test_os_votos_que_faltam_entram_no_denominador(self):
        """Pior caso: tudo que falta e valido e vai para outra pessoa.

        Com 60.000 de 90.000 validos o lider tem dois tercos; somando 40.000
        restantes ao denominador, ele deixa de ter maioria garantida.
        """
        d = derivar([60_000, 20_000, 10_000], 700, 1000, validos=90_000)
        assert d.votos_restantes_estimados == 38_571
        assert d.vencedor_definido is None


class TestContrato:
    def test_candidato_unico_com_maioria_decide(self):
        d = _derivar([Cand("22", 100)], secoes_nao_totalizadas=0,
                     secoes_totais=1, votos_validos=100)
        assert d.vencedor_definido == "22"

    def test_lista_vazia_nao_quebra(self):
        d = _derivar([], secoes_nao_totalizadas=0, secoes_totais=1, votos_validos=0)
        assert d.vencedor_definido is None
