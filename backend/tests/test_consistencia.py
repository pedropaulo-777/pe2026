"""Testes das conferencias de consistencia.

Dois riscos opostos, e os dois sao caros:

- Nao acusar o que e erro de verdade. O painel passaria a noite exibindo
  numero quebrado com cara de numero bom.
- Acusar o que e normal. Alarme que toca a noite inteira treina quem opera a
  ignora-lo, e aí ele deixa de servir justamente quando importa.

O segundo e o mais provavel aqui, por causa da nao atomicidade das leituras do
TSE -- e e o que mais teste cobre abaixo.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest

from painel.analise.consistencia import (
    Candidato,
    Conferencia,
    Severidade,
    Totais,
    conferir_progressao,
    conferir_soma_das_ufs,
    conferir_totais,
    pior_severidade,
)


def totais(**ajustes) -> Totais:
    """UF coerente, para os testes mexerem num campo de cada vez."""
    base = dict(
        secoes_totais=1000,
        secoes_totalizadas=900,
        secoes_nao_totalizadas=100,
        pct_secoes_totalizadas=Decimal("90.0000"),
        eleitorado=100_000,
        comparecimento=80_000,
        abstencao=20_000,
        total_votos=80_000,
        votos_validos=75_000,
        votos_brancos=2_000,
        votos_nulos=3_000,
    )
    base.update(ajustes)
    return Totais(**base)


def do_tipo(cs: list[Conferencia], tipo: str) -> Conferencia:
    return next(c for c in cs if c.tipo == tipo)


class TestIdentidadesInternas:
    def test_conjunto_coerente_passa_inteiro(self):
        cs = conferir_totais(totais())
        assert pior_severidade(cs) is Severidade.OK

    def test_votos_que_nao_fecham_sao_graves(self):
        cs = conferir_totais(totais(votos_nulos=3_001))
        c = do_tipo(cs, "votos_fecham")
        assert c.severidade is Severidade.GRAVE
        assert c.parametros["diferenca"] == 1

    def test_secoes_que_nao_fecham_sao_graves(self):
        cs = conferir_totais(totais(secoes_nao_totalizadas=99))
        assert do_tipo(cs, "secoes_fecham").severidade is Severidade.GRAVE

    def test_eleitorado_que_sobra_e_grave(self):
        """Sobrar e impossivel: nao ha a quem atribuir esses eleitores."""
        cs = conferir_totais(totais(abstencao=20_001))
        assert do_tipo(cs, "eleitorado_fecha").severidade is Severidade.GRAVE


class TestEleitoradoInstalado:
    """Regressao do caso real do exterior, 1o turno de 2026.

    `comparecimento + abstencao` ficava 423 abaixo do eleitorado total, e a
    diferenca era exatamente o eleitorado de secoes nao instaladas. A versao
    anterior acusava GRAVE -- e o nacional inclui o exterior, entao o painel
    teria mostrado alarme a noite inteira.
    """

    def test_falta_sem_instalado_conhecido_e_esperado(self):
        cs = conferir_totais(totais(abstencao=19_577))  # 423 a menos
        c = do_tipo(cs, "eleitorado_fecha")
        assert c.severidade is Severidade.OK
        assert "nao instaladas" in c.explicacao

    def test_com_instalado_conhecido_volta_a_ser_identidade(self):
        cs = conferir_totais(
            totais(
                abstencao=19_577,
                eleitorado_instalado=99_577,
                eleitorado_nao_instalado=423,
            )
        )
        assert do_tipo(cs, "eleitorado_fecha").severidade is Severidade.OK
        assert do_tipo(cs, "eleitorado_instalado_fecha").severidade is Severidade.OK

    def test_identidade_exata_pega_erro_que_a_desigualdade_deixaria_passar(self):
        """Com o instalado conhecido, 1 eleitor a menos ja e erro."""
        cs = conferir_totais(
            totais(abstencao=19_576, eleitorado_instalado=99_577)
        )
        assert do_tipo(cs, "eleitorado_fecha").severidade is Severidade.GRAVE

    def test_instalado_mais_nao_instalado_tem_de_dar_o_total(self):
        cs = conferir_totais(
            totais(
                abstencao=19_577,
                eleitorado_instalado=99_577,
                eleitorado_nao_instalado=400,
            )
        )
        assert do_tipo(cs, "eleitorado_instalado_fecha").severidade is Severidade.GRAVE

    def test_numeros_reais_do_exterior_passam(self):
        """ZZ, 1o turno de 2026, numeros do payload do TSE."""
        cs = conferir_totais(
            Totais(
                eleitorado=916_534,
                comparecimento=341_766,
                abstencao=574_345,
                eleitorado_instalado=916_111,
                eleitorado_nao_instalado=423,
            )
        )
        assert do_tipo(cs, "eleitorado_fecha").severidade is Severidade.OK
        assert do_tipo(cs, "eleitorado_instalado_fecha").severidade is Severidade.OK

    def test_secoes_totalizadas_acima_do_total(self):
        cs = conferir_totais(totais(secoes_totalizadas=1001, secoes_nao_totalizadas=-1))
        assert do_tipo(cs, "secoes_excedem_o_total").severidade is Severidade.GRAVE

    def test_votos_acima_do_comparecimento(self):
        """Impossivel por construcao da urna: ninguem vota duas vezes."""
        cs = conferir_totais(
            totais(total_votos=80_001, votos_validos=75_001)
        )
        assert do_tipo(cs, "votos_excedem_comparecimento").severidade is Severidade.GRAVE

    def test_identidade_nao_e_estimativa(self):
        """A explicacao precisa dizer isso, senao vira 'provavelmente ok'."""
        cs = conferir_totais(totais(votos_nulos=3_050))
        assert "identidade" in do_tipo(cs, "votos_fecham").explicacao


class TestCandidatos:
    def test_soma_dos_candidatos_bate_com_validos(self):
        cands = [Candidato("13", 40_000), Candidato("22", 35_000)]
        cs = conferir_totais(totais(), cands)
        assert do_tipo(cs, "candidatos_somam_validos").severidade is Severidade.OK

    def test_soma_que_nao_bate_e_grave(self):
        cands = [Candidato("13", 40_000), Candidato("22", 34_999)]
        cs = conferir_totais(totais(), cands)
        assert do_tipo(cs, "candidatos_somam_validos").severidade is Severidade.GRAVE

    def test_percentual_publicado_confere(self):
        cands = [
            Candidato("13", 40_000, Decimal("53.33")),
            Candidato("22", 35_000, Decimal("46.67")),
        ]
        cs = conferir_totais(totais(), cands)
        assert do_tipo(cs, "percentual_por_candidato").severidade is Severidade.OK

    def test_percentual_muito_fora_vira_atencao_nao_grave(self):
        """Arredondamento da origem e causa possivel; grave seria exagero."""
        cands = [
            Candidato("13", 40_000, Decimal("60.00")),
            Candidato("22", 35_000, Decimal("46.67")),
        ]
        cs = conferir_totais(totais(), cands)
        c = do_tipo(cs, "percentual_por_candidato")
        assert c.severidade is Severidade.ATENCAO
        assert "13" in c.explicacao

    def test_candidato_sem_percentual_nao_quebra(self):
        cands = [Candidato("13", 40_000), Candidato("22", 35_000)]
        cs = conferir_totais(totais(), cands)
        assert pior_severidade(cs) is Severidade.OK


class TestPercentualDeSecoes:
    def test_confere_com_a_razao(self):
        assert do_tipo(conferir_totais(totais()), "pct_secoes").severidade is Severidade.OK

    def test_arredondamento_da_origem_e_tolerado(self):
        cs = conferir_totais(totais(pct_secoes_totalizadas=Decimal("90.0100")))
        assert do_tipo(cs, "pct_secoes").severidade is Severidade.OK

    def test_divergencia_real_vira_atencao(self):
        cs = conferir_totais(totais(pct_secoes_totalizadas=Decimal("95.0000")))
        assert do_tipo(cs, "pct_secoes").severidade is Severidade.ATENCAO

    def test_zero_secoes_nao_divide_por_zero(self):
        cs = conferir_totais(totais(secoes_totais=0, secoes_totalizadas=0,
                                    secoes_nao_totalizadas=0))
        assert do_tipo(cs, "pct_secoes").severidade is Severidade.OK


class TestSomaDasUfs:
    """A armadilha principal: as leituras nao sao do mesmo instante."""

    def ufs(self, n: int = 27, **ajustes) -> dict[str, Totais]:
        return {f"u{i}": totais(**ajustes) for i in range(n)}

    def test_soma_exata_passa(self):
        us = self.ufs()
        nac = totais(
            secoes_totais=27_000,
            secoes_totalizadas=24_300,
            total_votos=2_160_000,
            votos_validos=2_025_000,
        )
        cs = conferir_soma_das_ufs(nac, us)
        assert pior_severidade(cs) is Severidade.OK

    def test_defasagem_pequena_e_atencao_e_nao_grave(self):
        """1% de diferenca em votos e o normal durante a apuracao.

        Se isto virasse GRAVE, o painel acusaria divergencia a noite inteira.
        """
        us = self.ufs()
        nac = totais(
            secoes_totais=27_000,
            secoes_totalizadas=24_300,
            total_votos=2_138_400,  # 1% abaixo da soma
            votos_validos=2_004_750,
        )
        cs = conferir_soma_das_ufs(nac, us, defasagem_s=35)
        assert do_tipo(cs, "soma_ufs_total_votos").severidade is Severidade.ATENCAO
        assert "instantes diferentes" in do_tipo(cs, "soma_ufs_total_votos").explicacao

    def test_divergencia_grande_e_grave(self):
        us = self.ufs()
        nac = totais(
            secoes_totais=27_000,
            secoes_totalizadas=24_300,
            total_votos=1_700_000,  # ~21% abaixo
            votos_validos=2_025_000,
        )
        assert do_tipo(
            conferir_soma_das_ufs(nac, us), "soma_ufs_total_votos"
        ).severidade is Severidade.GRAVE

    def test_secoes_totais_divergentes_sao_sempre_graves(self):
        """Esse numero nao muda durante a apuracao.

        Divergir nele nao tem explicacao temporal: ou o cadastro mudou no meio
        da noite, ou ha erro de leitura. Qualquer das duas precisa aparecer.
        """
        us = self.ufs()
        nac = totais(secoes_totais=26_999, secoes_totalizadas=24_300)
        assert do_tipo(
            conferir_soma_das_ufs(nac, us), "soma_ufs_secoes_totais"
        ).severidade is Severidade.GRAVE

    def test_cobertura_incompleta_e_sinalizada(self):
        """Sem isto, faltar UF apareceria como divergencia inexplicada."""
        cs = conferir_soma_das_ufs(totais(), self.ufs(20))
        assert do_tipo(cs, "cobertura_das_ufs").severidade is Severidade.ATENCAO

    def test_vinte_e_oito_e_valido_por_causa_do_exterior(self):
        cs = conferir_soma_das_ufs(totais(), self.ufs(28))
        assert not any(c.tipo == "cobertura_das_ufs" for c in cs)


class TestProgressao:
    def test_avanco_normal_passa(self):
        cs = conferir_progressao(totais(secoes_totalizadas=900), totais(secoes_totalizadas=950))
        assert pior_severidade(cs) is Severidade.OK

    def test_estabilidade_passa(self):
        """Leitura sem dado novo e normal: nada mudou, nada a acusar."""
        cs = conferir_progressao(totais(), totais())
        assert pior_severidade(cs) is Severidade.OK

    def test_secoes_que_retrocedem_sao_graves(self):
        cs = conferir_progressao(
            totais(secoes_totalizadas=900), totais(secoes_totalizadas=880)
        )
        assert do_tipo(cs, "progressao_secoes_totalizadas").severidade is Severidade.GRAVE

    def test_votos_que_retrocedem_sao_graves(self):
        cs = conferir_progressao(
            totais(votos_validos=75_000), totais(votos_validos=74_000)
        )
        assert do_tipo(cs, "progressao_votos_validos").severidade is Severidade.GRAVE

    def test_a_explicacao_admite_retificacao(self):
        """Retificacao e recontagem existem e sao legitimas.

        O evento registra o fato e a magnitude; afirmar causa nao e daqui.
        """
        cs = conferir_progressao(
            totais(votos_validos=75_000), totais(votos_validos=74_000)
        )
        assert "retificacao" in do_tipo(cs, "progressao_votos_validos").explicacao

    def test_candidato_que_perde_voto_e_grave(self):
        cs = conferir_progressao(
            totais(), totais(),
            candidatos_antes={"13": 40_000, "22": 35_000},
            candidatos_agora={"13": 39_900, "22": 35_000},
        )
        c = do_tipo(cs, "progressao_por_candidato")
        assert c.severidade is Severidade.GRAVE
        assert "13" in c.explicacao

    def test_candidatos_que_so_crescem_passam(self):
        cs = conferir_progressao(
            totais(), totais(),
            candidatos_antes={"13": 40_000, "22": 35_000},
            candidatos_agora={"13": 41_000, "22": 35_500},
        )
        assert do_tipo(cs, "progressao_por_candidato").severidade is Severidade.OK

    def test_horario_que_volta_e_grave(self):
        t = datetime(2026, 10, 25, 20, 0, tzinfo=timezone.utc)
        cs = conferir_progressao(
            totais(), totais(),
            totalizado_antes=t,
            totalizado_agora=t - timedelta(minutes=5),
        )
        assert do_tipo(cs, "horario_retrocedeu").severidade is Severidade.GRAVE

    def test_horario_que_avanca_nao_gera_evento(self):
        t = datetime(2026, 10, 25, 20, 0, tzinfo=timezone.utc)
        cs = conferir_progressao(
            totais(), totais(),
            totalizado_antes=t,
            totalizado_agora=t + timedelta(minutes=5),
        )
        assert not any(c.tipo == "horario_retrocedeu" for c in cs)


class TestContrato:
    def test_toda_conferencia_carrega_a_versao(self):
        for c in conferir_totais(totais()):
            assert c.versao.startswith("consistencia-")

    def test_toda_conferencia_tem_explicacao(self):
        for c in conferir_totais(totais(), [Candidato("13", 75_000)]):
            assert c.explicacao

    def test_ok_implica_score_zero(self):
        for c in conferir_totais(totais()):
            if c.severidade is Severidade.OK:
                assert c.score == 0.0

    def test_a_palavra_fraude_nao_sai_daqui(self):
        """Mesma trava do modulo de Benford, pela mesma razao."""
        cs = conferir_totais(totais(votos_nulos=9_999), [Candidato("13", 1)])
        cs += conferir_progressao(totais(votos_validos=9), totais(votos_validos=1))
        for c in cs:
            assert "fraude" not in c.explicacao.lower()


@pytest.mark.parametrize(
    "conjunto,esperado",
    [
        ([], Severidade.OK),
        ([Conferencia("a", Severidade.OK, 0, "x")], Severidade.OK),
        (
            [Conferencia("a", Severidade.OK, 0, "x"),
             Conferencia("b", Severidade.ATENCAO, 1, "y")],
            Severidade.ATENCAO,
        ),
        (
            [Conferencia("a", Severidade.ATENCAO, 1, "y"),
             Conferencia("b", Severidade.GRAVE, 1, "z")],
            Severidade.GRAVE,
        ),
    ],
)
def test_pior_severidade(conjunto, esperado):
    assert pior_severidade(conjunto) is esperado
