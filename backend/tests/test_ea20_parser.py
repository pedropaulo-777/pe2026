"""Testes do parser EA20, com payload real do 1o turno de 2026.

A fixture `br-c0001-e006257-u.json` foi baixada do ambiente oficial do TSE em
06/10/2026 (HTTP 200) e e preservada no repositorio. Os testes rodam offline:
nenhum teste faz requisicao a rede.
"""
from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path

import pytest

from painel.processing.parsers.ea20 import (
    Ea20ParseError,
    parse_ea20,
    to_decimal,
    to_datetime,
    to_int,
)

FIXTURES = Path(__file__).parent / "fixtures" / "tse"


@pytest.fixture(scope="module")
def payload_br() -> dict:
    return json.loads(
        (FIXTURES / "br-c0001-e006257-u.json").read_text(encoding="utf-8")
    )


@pytest.fixture(scope="module")
def ea20_br(payload_br):
    return parse_ea20(payload_br)


class TestConversores:
    @pytest.mark.parametrize(
        "entrada,esperado",
        [
            ("95,23", Decimal("95.23")),
            ("95,230487189", Decimal("95.230487189")),
            ("100", Decimal(100)),
            ("0,00", Decimal("0.00")),
            ("", Decimal(0)),
            (None, Decimal(0)),
        ],
    )
    def test_decimal_ptbr(self, entrada, esperado):
        assert to_decimal(entrada) == esperado

    def test_decimal_nunca_vira_float(self):
        assert isinstance(to_decimal("47,03"), Decimal)

    def test_decimal_invalido_falha(self):
        with pytest.raises(Ea20ParseError, match="decimal invalido"):
            to_decimal("quarenta e sete", field_name="pvap")

    @pytest.mark.parametrize(
        "entrada,esperado", [("125275835", 125275835), ("0", 0), ("", 0), (None, 0)]
    )
    def test_inteiros(self, entrada, esperado):
        assert to_int(entrada) == esperado

    def test_inteiro_invalido_falha(self):
        with pytest.raises(Ea20ParseError, match="inteiro invalido"):
            to_int("12,5", field_name="vap")

    def test_datahora_usa_fuso_de_brasilia(self):
        momento = to_datetime("05/10/2026", "12:51:05")
        assert momento is not None
        assert momento.utcoffset().total_seconds() == -3 * 3600

    def test_datahora_ausente_retorna_none(self):
        assert to_datetime(None, "12:00:00") is None
        assert to_datetime("05/10/2026", None) is None

    def test_datahora_invalida_falha(self):
        with pytest.raises(Ea20ParseError, match="data/hora invalida"):
            to_datetime("31/02/2026", "12:00:00")


class TestPayloadRealPrimeiroTurno:
    def test_identificacao(self, ea20_br):
        assert ea20_br.eleicao == 6257
        assert ea20_br.turno == 1
        assert ea20_br.cargo == 1
        assert ea20_br.tipo_abrangencia == "br"
        assert ea20_br.codigo_abrangencia == "br"

    def test_flag_de_ambiente_oficial(self, ea20_br):
        assert ea20_br.ambiente_flag == "o"

    def test_totalizacao_final(self, ea20_br):
        assert ea20_br.final is True
        assert ea20_br.pct_secoes_totalizadas == Decimal("100.00")
        assert ea20_br.secoes_nao_totalizadas == 0

    def test_horarios_sao_distintos(self, ea20_br):
        """Geracao do arquivo e totalizacao nao sao o mesmo instante."""
        assert ea20_br.gerado_em is not None
        assert ea20_br.totalizado_em is not None
        assert ea20_br.gerado_em != ea20_br.totalizado_em

    def test_totais_de_votos(self, ea20_br):
        assert ea20_br.votos_validos == 119_300_788
        assert ea20_br.votos_brancos == 2_300_798
        assert ea20_br.votos_nulos == 3_674_249
        assert ea20_br.eleitorado == 158_745_502

    def test_soma_dos_candidatos_fecha_com_validos(self, ea20_br):
        assert ea20_br.soma_votos_candidatos == ea20_br.votos_validos

    def test_payload_real_e_consistente(self, ea20_br):
        assert ea20_br.validar_consistencia() == []

    def test_candidatos_ordenados_por_voto(self, ea20_br):
        votos = [c.votos for c in ea20_br.candidatos]
        assert votos == sorted(votos, reverse=True)

    def test_hierarquia_de_quatro_niveis_foi_achatada(self, ea20_br):
        """carg -> agr -> par -> cand. Se a hierarquia mudar, isto quebra."""
        assert len(ea20_br.candidatos) >= 2
        assert all(c.numero and c.nome for c in ea20_br.candidatos)

    def test_percentual_vem_do_tse(self, ea20_br):
        """Usamos `pvap` do TSE, nao recalculamos."""
        lider = ea20_br.candidatos[0]
        assert lider.percentual == Decimal("47.03")
        assert lider.partido == "PL"

    def test_dois_candidatos_seguem_para_segundo_turno(self, ea20_br):
        em_segundo_turno = [
            c for c in ea20_br.candidatos if "turno" in c.situacao.lower()
        ]
        assert len(em_segundo_turno) == 2


class TestConsistencia:
    def test_divergencia_de_soma_e_reportada(self, payload_br):
        adulterado = json.loads(json.dumps(payload_br))
        adulterado["v"]["vvc"] = "1"
        problemas = parse_ea20(adulterado).validar_consistencia()
        assert any("soma de votos" in p for p in problemas)

    def test_secoes_que_nao_fecham_sao_reportadas(self, payload_br):
        adulterado = json.loads(json.dumps(payload_br))
        adulterado["s"]["snt"] = "500"
        problemas = parse_ea20(adulterado).validar_consistencia()
        assert any("nao totalizadas" in p for p in problemas)

    def test_final_com_secoes_pendentes_e_reportado(self, payload_br):
        adulterado = json.loads(json.dumps(payload_br))
        adulterado["s"]["snt"] = "10"
        adulterado["s"]["st"] = str(int(adulterado["s"]["ts"]) - 10)
        problemas = parse_ea20(adulterado).validar_consistencia()
        assert any("final" in p for p in problemas)

    def test_parser_nao_classifica_anomalia(self, payload_br):
        """O parser descreve fatos; nao emite juizo sobre fraude ou anomalia."""
        adulterado = json.loads(json.dumps(payload_br))
        adulterado["v"]["vvc"] = "1"
        problemas = parse_ea20(adulterado).validar_consistencia()
        texto = " ".join(problemas).lower()
        for palavra in ("fraude", "anomalia", "suspeito", "irregular"):
            assert palavra not in texto


class TestPayloadInvalido:
    def test_nao_dicionario_falha(self):
        with pytest.raises(Ea20ParseError, match="objeto JSON"):
            parse_ea20([])  # type: ignore[arg-type]

    @pytest.mark.parametrize("campo", ["ele", "carg", "s", "e", "v"])
    def test_campo_obrigatorio_ausente_falha(self, payload_br, campo):
        incompleto = json.loads(json.dumps(payload_br))
        del incompleto[campo]
        with pytest.raises(Ea20ParseError, match="campo obrigatorio ausente"):
            parse_ea20(incompleto)

    def test_sem_cargos_falha(self, payload_br):
        vazio = json.loads(json.dumps(payload_br))
        vazio["carg"] = []
        with pytest.raises(Ea20ParseError, match="sem cargos"):
            parse_ea20(vazio)
