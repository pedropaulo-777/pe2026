"""As URLs construidas tem de bater com os exemplos publicados pelo TSE.

Os exemplos abaixo foram copiados literalmente da aba "Simulados" da pagina de
informacoes tecnicas sobre a divulgacao de resultados 2026. Este teste existe
para que uma mudanca acidental no montador de URLs seja pega na hora: errar a
URL gera 404, e multiplos 404 bloqueiam o IP.
"""
from __future__ import annotations

import pytest

from painel.collector.sources.tse import (
    OFICIAL,
    SIMULADO,
    TseSource,
    get_profile,
)

SIM = TseSource(profile=SIMULADO, ciclo="ele2026")
OFI = TseSource(profile=OFICIAL, ciclo="ele2026")

BASE_SIM = "https://resultados-sim.tse.jus.br/simulado/simulado2026"


class TestExemplosDocumentadosPeloTse:
    def test_config_de_eleicoes(self):
        assert SIM.ele_config_url() == f"{BASE_SIM}/comum/config/ele-c.json"

    def test_acompanhamento_brasil(self):
        assert SIM.acompanhamento_url(21270, "br") == (
            f"{BASE_SIM}/ele2026/21270/dados/br/br-e021270-ab.json"
        )

    def test_acompanhamento_uf(self):
        assert SIM.acompanhamento_url(21270, "ac") == (
            f"{BASE_SIM}/ele2026/21270/dados/ac/ac-e021270-ab.json"
        )

    def test_presidente_brasil(self):
        assert SIM.unificado_url(21270, 1, "br") == (
            f"{BASE_SIM}/ele2026/21270/dados/br/br-c0001-e021270-u.json"
        )

    def test_governador_uf(self):
        assert SIM.unificado_url(21272, 3, "ac") == (
            f"{BASE_SIM}/ele2026/21272/dados/ac/ac-c0003-e021272-u.json"
        )

    def test_senador_por_municipio(self):
        assert SIM.unificado_url(21272, 5, "ac", municipio=1120) == (
            f"{BASE_SIM}/ele2026/21272/dados/ac/ac01120-c0005-e021272-u.json"
        )

    def test_config_de_municipios(self):
        assert SIM.municipios_config_url(21270) == (
            f"{BASE_SIM}/ele2026/21270/config/mun-e021270-cm.json"
        )


class TestAmbienteOficial:
    def test_presidente_primeiro_turno(self):
        """URL verificada com HTTP 200 em 06/10/2026."""
        assert OFI.unificado_url(6257, 1, "br") == (
            "https://resultados.tse.jus.br/oficial/ele2026/6257/dados/br/"
            "br-c0001-e006257-u.json"
        )

    def test_presidente_segundo_turno(self):
        """Eleicao 6258 vem do campo `cdt2` do ele-c.json.

        Retorna 404 ate que o TSE gere os arquivos do 2o turno.
        """
        assert OFI.unificado_url(6258, 1, "br") == (
            "https://resultados.tse.jus.br/oficial/ele2026/6258/dados/br/"
            "br-c0001-e006258-u.json"
        )

    def test_flag_de_ambiente_do_oficial(self):
        assert OFI.expected_ambiente_flag == "o"

    def test_flag_do_simulado_nao_foi_verificado(self):
        """Nao asserimos o que nao verificamos."""
        assert SIM.expected_ambiente_flag is None


class TestZeroPadding:
    def test_municipio_preserva_zeros_a_esquerda(self):
        """O TSE avisa que omitir zeros a esquerda gera 404."""
        assert "ac01120-" in SIM.unificado_url(21272, 5, "ac", municipio=1120)
        assert "ac00001-" in SIM.unificado_url(21272, 5, "ac", municipio=1)

    def test_eleicao_com_seis_digitos(self):
        assert "-e006257-" in OFI.unificado_url(6257, 1, "br")

    def test_cargo_com_quatro_digitos(self):
        assert "-c0001-" in OFI.unificado_url(6257, 1, "br")

    def test_diretorio_usa_codigo_sem_padding(self):
        assert "/6257/dados/" in OFI.unificado_url(6257, 1, "br")


class TestValidacao:
    @pytest.mark.parametrize("uf", ["xx", "brasil", "", "s p"])
    def test_abrangencia_invalida_falha(self, uf):
        with pytest.raises(ValueError, match="abrangencia invalida"):
            OFI.unificado_url(6257, 1, uf)

    @pytest.mark.parametrize("codigo", [0, -1, 100000])
    def test_municipio_fora_da_faixa_falha(self, codigo):
        with pytest.raises(ValueError, match="municipio"):
            OFI.unificado_url(6257, 1, "ac", municipio=codigo)

    def test_eleicao_fora_da_faixa_falha(self):
        with pytest.raises(ValueError, match="eleicao"):
            OFI.unificado_url(1000000, 1, "br")

    def test_cargo_fora_da_faixa_falha(self):
        with pytest.raises(ValueError, match="cargo"):
            OFI.unificado_url(6257, 10000, "br")

    def test_abrangencia_aceita_maiuscula(self):
        assert OFI.unificado_url(6257, 1, "SP") == OFI.unificado_url(6257, 1, "sp")

    def test_perfil_desconhecido_falha(self):
        with pytest.raises(ValueError, match="perfil TSE desconhecido"):
            get_profile("producao")

    def test_perfis_conhecidos(self):
        assert get_profile("oficial") is OFICIAL
        assert get_profile("simulado") is SIMULADO
