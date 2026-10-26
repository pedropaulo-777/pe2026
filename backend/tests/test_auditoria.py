"""Auditoria: as contas tem de fechar, e o peso tem de ser medido direito.

Os numeros usados nos testes de ponta a ponta sao os do 2o turno de 2026, como
o TSE publicou. Servem de regressao: se alguma conta mudar de resultado, foi
porque o codigo mudou, nao o dado.
"""
from __future__ import annotations

from dataclasses import dataclass

from painel.analise import auditoria


def _resultado(abstencao, brancos, nulos, validos, candidatos):
    return {
        "eleitorado": {"abstencao": abstencao},
        "votos": {"brancos": brancos, "nulos": nulos, "validos": validos},
        "candidatos": [{"numero": n, "votos": v} for n, v in candidatos],
    }


# Numeros oficiais do 1o e do 2o turno de 2026, presidente.
T1 = _resultado(
    abstencao=33_469_244,
    brancos=2_300_798,
    nulos=3_674_249,
    validos=119_300_788,
    candidatos=[
        ("22", 56_104_503), ("13", 53_879_538), ("70", 3_448_569),
        ("14", 2_675_887), ("55", 2_605_148), ("30", 326_488),
        ("80", 122_911), ("16", 43_103), ("27", 40_043),
        ("21", 22_693), ("35", 16_881), ("29", 15_024),
    ],
)
T2 = _resultado(
    abstencao=30_509_005,
    brancos=1_430_496,
    nulos=2_723_305,
    validos=124_082_273,
    candidatos=[("13", 64_256_232), ("22", 59_826_041)],
)


def test_fluxo_do_eleitorado_fecha_no_dado_real():
    """Abstencao, brancos e nulos que sumiram viram validos, sem sobra."""
    f = auditoria.fluxo_do_eleitorado(T1, T2)
    assert f.queda_abstencao == 2_960_239
    assert f.queda_brancos == 870_302
    assert f.queda_nulos == 950_944
    assert f.aumento_validos == 4_781_485
    assert f.residuo == 0
    assert f.fecha


def test_fluxo_acusa_voto_sem_origem():
    """Residuo diferente de zero e o sinal que a conta existe para dar."""
    adulterado = _resultado(
        abstencao=30_509_005, brancos=1_430_496, nulos=2_723_305,
        validos=124_082_273 + 500_000,
        candidatos=[("13", 64_756_232), ("22", 59_826_041)],
    )
    f = auditoria.fluxo_do_eleitorado(T1, adulterado)
    assert f.residuo == -500_000
    assert not f.fecha


def test_reconciliacao_fecha_no_dado_real():
    r = auditoria.reconciliacao(T1, T2)
    assert r.votos_eliminados == 9_316_747
    assert r.validos_novos == 4_781_485
    assert r.bolsa == 14_098_232
    assert r.ganhos == {"13": 10_376_694, "22": 3_721_538}
    assert r.residuo == 0
    assert r.fecha


def test_reconciliacao_reparticao():
    r = auditoria.reconciliacao(T1, T2)
    rep = r.reparticao()
    assert round(rep["13"], 1) == 73.6
    assert round(rep["22"], 1) == 26.4


@dataclass
class _Bloco:
    snapshot_id: int
    secoes: int
    votos: int
    por_candidato: dict


def test_alavancagem_mede_peso_e_nao_contagem():
    """Sete lotes marcados nao dizem nada; 0,03% dos votos diz."""
    blocos = [
        _Bloco(1, 100, 30_000, {"13": 21_000, "22": 9_000}),
        _Bloco(2, 35, 6_653, {"13": 5_148, "22": 1_505}),
        *[_Bloco(i, 2_000, 600_000, {"13": 300_000, "22": 300_000})
          for i in range(3, 20)],
    ]
    a = auditoria.alavancagem(
        blocos, {1, 2},
        margem=4_430_191, validos=124_082_273,
        secoes_totais=499_248, finalistas=("13", "22"),
    )
    assert a.lotes_marcados == 2
    assert a.votos_marcados == 36_653
    assert a.secoes_marcadas == 135
    # Metade da margem, nao a margem: voto que troca de lado conta duas vezes.
    assert a.votos_para_empatar == 2_215_096
    assert a.fator < 0.02
    assert not a.material


def test_alavancagem_pior_caso_nao_vira_o_resultado():
    """Mesmo dando cada voto marcado ao segundo, a margem sobrevive."""
    blocos = [_Bloco(1, 135, 36_653, {"13": 26_148, "22": 10_505})]
    a = auditoria.alavancagem(
        blocos, {1},
        margem=4_430_191, validos=124_082_273,
        secoes_totais=499_248, finalistas=("13", "22"),
    )
    assert a.cenario_anular("13", "22") == 4_430_191 - 15_643
    assert a.cenario_inverter("13", "22") == 4_430_191 - 2 * 26_148
    assert a.cenario_inverter("13", "22") > 0


def test_alavancagem_reconhece_achado_material():
    """O detector nao e cego: volume suficiente e marcado como material."""
    blocos = [_Bloco(1, 90_000, 25_000_000, {"13": 13_000_000, "22": 12_000_000})]
    a = auditoria.alavancagem(
        blocos, {1},
        margem=1_000_000, validos=124_082_273,
        secoes_totais=499_248, finalistas=("13", "22"),
    )
    assert a.fator > 1
    assert a.material
    assert a.cenario_inverter("13", "22") < 0


def test_alavancagem_sem_lote_marcado():
    a = auditoria.alavancagem(
        [_Bloco(1, 10, 100, {"13": 60, "22": 40})], set(),
        margem=4_430_191, validos=124_082_273,
        secoes_totais=499_248, finalistas=("13", "22"),
    )
    assert a.votos_marcados == 0
    assert a.fator == 0.0
    assert not a.material
