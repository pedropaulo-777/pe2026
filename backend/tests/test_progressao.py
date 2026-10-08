"""Testes da geracao de estados sinteticos para o ensaio.

O ponto critico: o payload sintetico tem de passar pelas mesmas checagens de
consistencia do payload real. Se nao passar, o ensaio registraria milhares de
divergencias falsas e nao testaria nada.
"""
from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path

import pytest

from painel.ensaio.progressao import FLAG_ENSAIO, progredir
from painel.processing.parsers.ea20 import parse_ea20

FIXTURES = Path(__file__).parent / "fixtures" / "tse"

FRACOES = [
    Decimal("0"),
    Decimal("0.001"),
    Decimal("0.05"),
    Decimal("0.25"),
    Decimal("0.5"),
    Decimal("0.7317"),
    Decimal("0.99"),
    Decimal("1"),
]


@pytest.fixture(scope="module")
def final() -> dict:
    return json.loads(
        (FIXTURES / "br-c0001-e006257-u.json").read_text(encoding="utf-8")
    )


class TestConsistenciaInterna:
    @pytest.mark.parametrize("fracao", FRACOES)
    def test_payload_sintetico_e_consistente(self, final, fracao):
        """Mesma checagem aplicada ao dado real do TSE."""
        ea20 = parse_ea20(progredir(final, fracao))
        assert ea20.validar_consistencia() == []

    @pytest.mark.parametrize("fracao", FRACOES)
    def test_soma_dos_candidatos_fecha_com_validos(self, final, fracao):
        ea20 = parse_ea20(progredir(final, fracao))
        assert ea20.soma_votos_candidatos == ea20.votos_validos

    @pytest.mark.parametrize("fracao", FRACOES)
    def test_secoes_fecham(self, final, fracao):
        ea20 = parse_ea20(progredir(final, fracao))
        assert (
            ea20.secoes_totalizadas + ea20.secoes_nao_totalizadas
            == ea20.secoes_totais
        )


class TestNaoSeConfundeComOficial:
    @pytest.mark.parametrize("fracao", FRACOES)
    def test_flag_de_ambiente_nunca_e_oficial(self, final, fracao):
        gerado = progredir(final, fracao)
        assert gerado["f"] == FLAG_ENSAIO
        assert gerado["f"] != "o"

    def test_payload_original_nao_e_alterado(self, final):
        antes = json.dumps(final, sort_keys=True)
        progredir(final, Decimal("0.5"))
        assert json.dumps(final, sort_keys=True) == antes


class TestProgressao:
    def test_fracao_zero_nao_tem_nada_totalizado(self, final):
        ea20 = parse_ea20(progredir(final, Decimal(0)))
        assert ea20.secoes_totalizadas == 0
        assert ea20.votos_validos == 0
        assert ea20.final is False

    def test_fracao_um_reproduz_o_final(self, final):
        original = parse_ea20(final)
        gerado = parse_ea20(progredir(final, Decimal(1)))
        assert gerado.secoes_totalizadas == original.secoes_totalizadas
        assert gerado.votos_validos == original.votos_validos
        assert gerado.secoes_nao_totalizadas == 0
        assert gerado.final is True

    def test_apenas_a_fracao_final_marca_totalizacao_final(self, final):
        for fracao in FRACOES[:-1]:
            assert parse_ea20(progredir(final, fracao)).final is False
        assert parse_ea20(progredir(final, Decimal(1))).final is True

    def test_totalizacao_cresce_monotonicamente(self, final):
        anteriores = [
            parse_ea20(progredir(final, f)).secoes_totalizadas for f in FRACOES
        ]
        assert anteriores == sorted(anteriores)

    def test_votos_crescem_monotonicamente(self, final):
        votos = [parse_ea20(progredir(final, f)).votos_validos for f in FRACOES]
        assert votos == sorted(votos)

    def test_ordem_dos_candidatos_se_mantem(self, final):
        """A sobra de arredondamento vai para o lider e nao inverte a disputa."""
        ordem_final = [c.numero for c in parse_ea20(final).candidatos]
        for fracao in [Decimal("0.25"), Decimal("0.5"), Decimal("0.99")]:
            ordem = [c.numero for c in parse_ea20(progredir(final, fracao)).candidatos]
            assert ordem[:2] == ordem_final[:2]


class TestValidacao:
    @pytest.mark.parametrize("fracao", [Decimal("-0.1"), Decimal("1.1"), Decimal(2)])
    def test_fracao_fora_da_faixa_falha(self, final, fracao):
        with pytest.raises(ValueError, match="entre 0 e 1"):
            progredir(final, fracao)


class TestHorarios:
    """Sem horario progressivo, a serie temporal nao progride e qualquer
    calculo de velocidade dividiria por intervalo zero."""

    def test_instante_define_data_e_hora(self, final):
        from datetime import datetime

        momento = datetime(2026, 10, 25, 19, 42, 7)
        ea20 = parse_ea20(progredir(final, Decimal("0.5"), instante=momento))
        assert ea20.totalizado_em is not None
        assert ea20.totalizado_em.strftime("%d/%m/%Y %H:%M:%S") == "25/10/2026 19:42:07"

    def test_horarios_distintos_geram_serie_que_avanca(self, final):
        from datetime import datetime, timedelta

        base = datetime(2026, 10, 25, 17, 0, 0)
        momentos = [
            parse_ea20(
                progredir(final, Decimal("0.1") * i, instante=base + timedelta(minutes=10 * i))
            ).totalizado_em
            for i in range(1, 6)
        ]
        assert momentos == sorted(momentos)
        assert len(set(momentos)) == len(momentos)

    def test_sem_instante_mantem_o_horario_original(self, final):
        original = parse_ea20(final).totalizado_em
        gerado = parse_ea20(progredir(final, Decimal("0.5"))).totalizado_em
        assert gerado == original


class TestCurvasDeChegada:
    """As curvas sao o que faz os percentuais se moverem ao longo do ensaio.

    Sem elas a progressao escala todo mundo igual, os percentuais nascem no
    resultado final e ficam ali, e o ensaio nao exercita grafico de evolucao,
    virada de lideranca nem a camada estatistica.

    Substituem o vies somado ao acumulado. Aquele mecanismo deslocava votos
    entre os dois primeiros sobre o total ja acumulado e, por isso, podia
    fazer o total de um candidato DIMINUIR de um ciclo para o outro. Voto nao
    retrocede: um contador andando para tras mente sobre o dado, ainda que o
    dado seja sintetico.
    """

    #: Os dois do 2o turno, com ordens de chegada opostas.
    CURVAS = {"13": Decimal("0.6"), "22": Decimal("1.7")}

    @pytest.mark.parametrize("fracao", FRACOES)
    def test_curvas_preservam_consistencia(self, final, fracao):
        ea20 = parse_ea20(progredir(final, fracao, curvas=self.CURVAS))
        assert ea20.validar_consistencia() == []
        assert ea20.soma_votos_candidatos == ea20.votos_validos

    def test_curvas_movem_o_percentual(self, final):
        percentuais = [
            parse_ea20(progredir(final, f, curvas=self.CURVAS)).candidatos[0].percentual
            for f in [Decimal("0.1"), Decimal("0.4"), Decimal("0.8")]
        ]
        assert len(set(percentuais)) > 1, "o percentual deveria variar ao longo da apuracao"

    def test_voto_de_candidato_nunca_cai(self, final):
        """Regressao do vies: o acumulado por candidato so pode crescer."""
        anterior: dict[str, int] = {}
        for i in range(0, 201):
            fracao = Decimal(i) / Decimal(200)
            ea20 = parse_ea20(progredir(final, fracao, curvas=self.CURVAS))
            for cand in ea20.candidatos:
                assert cand.votos >= anterior.get(cand.numero, -1), (
                    f"{cand.numero} caiu em {fracao}"
                )
            anterior = {c.numero: c.votos for c in ea20.candidatos}

    def test_em_cem_por_cento_converge_para_o_oficial(self, final):
        """A trava central: o ensaio termina no resultado real."""
        com_curva = parse_ea20(progredir(final, Decimal(1), curvas=self.CURVAS))
        oficial = parse_ea20(final)
        assert [c.votos for c in com_curva.candidatos] == [
            c.votos for c in oficial.candidatos
        ]

    def test_sem_curvas_e_igual_ao_comportamento_anterior(self, final):
        a = parse_ea20(progredir(final, Decimal("0.5")))
        b = parse_ea20(progredir(final, Decimal("0.5"), curvas=None))
        assert [c.votos for c in a.candidatos] == [c.votos for c in b.candidatos]
