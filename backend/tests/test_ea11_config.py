"""Testes do parser EA11 e da descoberta de codigos de eleicao.

A fixture `ele-c.json` foi baixada do ambiente oficial do TSE em 06/10/2026.
Estes testes travam o entendimento que temos da configuracao oficial: se o TSE
publicar o 2o turno com outro codigo, ou mudar os templates de diretorio, a
suite acusa em vez de o collector montar URL invalida em producao.
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from painel.collector.sources.tse import OFICIAL, TseSource
from painel.processing.parsers.ea11 import (
    Ea11ParseError,
    parse_ea11,
    resolver_eleicao,
)

FIXTURES = Path(__file__).parent / "fixtures" / "tse"

CICLO = "ele2026"
CARGO_PRESIDENTE = 1
CARGO_GOVERNADOR = 3


@pytest.fixture(scope="module")
def payload() -> dict:
    return json.loads((FIXTURES / "ele-c.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def config(payload):
    return parse_ea11(payload)


class TestConfiguracaoOficial:
    def test_ambiente_oficial(self, config):
        assert config.ambiente_flag == "o"

    def test_pleito_de_2026(self, config):
        pleito = config.pleito_por_ciclo(CICLO)
        assert pleito.codigo == 3220
        assert pleito.data is not None
        assert (pleito.data.day, pleito.data.month, pleito.data.year) == (4, 10, 2026)

    def test_ciclo_inexistente_falha_com_lista(self, config):
        with pytest.raises(Ea11ParseError, match="Disponiveis"):
            config.pleito_por_ciclo("ele2099")


class TestDescobertaDosCodigos:
    def test_presidente_primeiro_turno(self, config):
        assert resolver_eleicao(config, CICLO, CARGO_PRESIDENTE, turno=1) == 6257

    def test_presidente_segundo_turno(self, config):
        """O 6258 nunca e escrito a mao: vem do cdt2 da eleicao de 1o turno."""
        assert resolver_eleicao(config, CICLO, CARGO_PRESIDENTE, turno=2) == 6258

    def test_governador_primeiro_turno(self, config):
        assert resolver_eleicao(config, CICLO, CARGO_GOVERNADOR, turno=1) == 6259

    def test_governador_segundo_turno(self, config):
        assert resolver_eleicao(config, CICLO, CARGO_GOVERNADOR, turno=2) == 6260

    def test_presidente_e_governador_sao_eleicoes_distintas(self, config):
        presidente = resolver_eleicao(config, CICLO, CARGO_PRESIDENTE, turno=1)
        governador = resolver_eleicao(config, CICLO, CARGO_GOVERNADOR, turno=1)
        assert presidente != governador

    @pytest.mark.parametrize("turno", [0, 3, -1])
    def test_turno_invalido_falha(self, config, turno):
        with pytest.raises(ValueError, match="turno deve ser 1 ou 2"):
            resolver_eleicao(config, CICLO, CARGO_PRESIDENTE, turno=turno)

    def test_cargo_inexistente_falha(self, config):
        with pytest.raises(Ea11ParseError, match="nenhuma eleicao"):
            resolver_eleicao(config, CICLO, 999, turno=1)


class TestCargosDeclarados:
    def test_presidente_e_de_abrangencia_nacional(self, config):
        eleicao = config.pleito_por_ciclo(CICLO).eleicao_com_cargo(CARGO_PRESIDENTE)
        assert [a.codigo for a in eleicao.abrangencias] == ["br"]

    def test_eleicao_estadual_reune_varios_cargos(self, config):
        eleicao = config.pleito_por_ciclo(CICLO).eleicao_com_cargo(CARGO_GOVERNADOR)
        codigos = {c.codigo for a in eleicao.abrangencias for c in a.cargos}
        assert {3, 5, 6, 7, 8} <= codigos

    def test_cargo_tem_descricao(self, config):
        eleicao = config.pleito_por_ciclo(CICLO).eleicao_com_cargo(CARGO_PRESIDENTE)
        cargo = eleicao.abrangencias[0].cargos[0]
        assert cargo.descricao.lower() == "presidente"


class TestTemplatesDeDiretorio:
    """O montador de URLs tem de concordar com o que o proprio TSE declara."""

    @pytest.mark.parametrize(
        "tipo,esperado",
        [
            ("u", "<base>/<ambiente>/<ciclo>/<cd_eleicao>/dados/<uf>"),
            ("ab", "<base>/<ambiente>/<ciclo>/<cd_eleicao>/dados/<uf>"),
            ("cm", "<base>/<ambiente>/<ciclo>/<cd_eleicao>/config"),
            ("e", "<base>/<ambiente>/<ciclo>/<cd_eleicao>/dados/<uf>"),
        ],
    )
    def test_template_declarado_pelo_tse(self, config, tipo, esperado):
        assert config.template(tipo) == esperado

    def test_template_ausente_falha(self, config):
        with pytest.raises(Ea11ParseError, match="ausente"):
            config.template("inexistente")

    def test_url_montada_segue_o_template_do_tse(self, config):
        """Expande o template oficial e compara com o que o TseSource gera."""
        source = TseSource(profile=OFICIAL, ciclo=CICLO)
        eleicao = resolver_eleicao(config, CICLO, CARGO_PRESIDENTE, turno=1)

        esperado_dir = (
            config.template("u")
            .replace("<base>", OFICIAL.base_url)
            .replace("<ambiente>", OFICIAL.ambiente)
            .replace("<ciclo>", CICLO)
            .replace("<cd_eleicao>", str(eleicao))
            .replace("<uf>", "br")
        )
        gerada = source.unificado_url(eleicao, CARGO_PRESIDENTE, "br")
        assert gerada.rsplit("/", 1)[0] == esperado_dir


class TestPayloadInvalido:
    def test_nao_dicionario_falha(self):
        with pytest.raises(Ea11ParseError, match="objeto JSON"):
            parse_ea11([])  # type: ignore[arg-type]

    def test_sem_pleitos_falha(self, payload):
        incompleto = {k: v for k, v in payload.items() if k != "pl"}
        with pytest.raises(Ea11ParseError, match="campo obrigatorio ausente"):
            parse_ea11(incompleto)

    def test_eleicao_sem_cdt2_nao_tem_segundo_turno(self, config):
        """A eleicao municipal de 2026 tem cdt2 vazio."""
        pleito = config.pleito_por_ciclo(CICLO)
        sem_2turno = [e for e in pleito.eleicoes if not e.tem_segundo_turno]
        assert sem_2turno, "esperado ao menos uma eleicao sem 2o turno"
        assert all(e.codigo_2turno is None for e in sem_2turno)
