"""Forense eleitoral: os testes tem de acusar o plantado e calar no limpo.

Cada caso constroi uma populacao sintetica com uma propriedade conhecida. O
que importa nao e o numero que sai, e a direcao: teste que nunca acusa e
inutil, e teste que acusa sempre e pior que inutil.
"""
from __future__ import annotations

import random

from painel.analise import forense


def _secao(i, aptos, comparecimento, v13, v22, brancos=0, nulos=0):
    return forense.Secao(
        uf="SP", municipio="71072", zona=1, secao=i,
        aptos=aptos, comparecimento=comparecimento,
        votos_nominais=v13 + v22, brancos=brancos, nulos=nulos,
        por_candidato={"13": v13, "22": v22},
    )


def _limpa(n=600, semente=7):
    """Comparecimento e preferencia independentes, que e o caso nulo."""
    r = random.Random(semente)
    saida = []
    for i in range(n):
        aptos = r.randint(200, 400)
        comp = int(aptos * r.uniform(0.70, 0.90))
        fatia = r.uniform(0.40, 0.60)
        v13 = int(comp * 0.95 * fatia)
        v22 = int(comp * 0.95) - v13
        saida.append(_secao(i, aptos, comp, v13, v22, brancos=int(comp * 0.02)))
    return saida


def test_impossibilidades_nao_acusa_populacao_limpa():
    assert forense.impossibilidades(_limpa()) == []


def test_impossibilidade_comparecimento_acima_dos_aptos():
    s = [_secao(1, aptos=300, comparecimento=317, v13=160, v22=150)]
    achados = forense.impossibilidades(s)
    tipos = {a.tipo for a in achados}
    assert "comparecimento_maior_que_aptos" in tipos


def test_impossibilidade_votos_acima_do_comparecimento():
    s = [_secao(1, aptos=400, comparecimento=300, v13=200, v22=150)]
    achados = forense.impossibilidades(s)
    assert any(a.tipo == "votos_maiores_que_comparecimento" for a in achados)


def test_correlacao_cala_quando_nao_ha_relacao():
    r = forense.correlacao_comparecimento(_limpa(), "13")
    assert r.classe == "NORMAL"
    assert abs(r.valor) < 0.3


def test_correlacao_acusa_enchimento_de_urna():
    """Votos somados ao vencedor sobem comparecimento E fatia juntos."""
    base = _limpa(semente=11)
    adulterada = []
    for i, s in enumerate(base):
        if i % 3 == 0:  # um terco das secoes recebe enchimento
            extra = int(s.aptos * 0.15)
            adulterada.append(
                forense.Secao(
                    uf=s.uf, municipio=s.municipio, zona=s.zona, secao=s.secao,
                    aptos=s.aptos, comparecimento=s.comparecimento + extra,
                    votos_nominais=s.votos_nominais + extra,
                    brancos=s.brancos, nulos=s.nulos,
                    por_candidato={
                        "13": s.por_candidato["13"] + extra,
                        "22": s.por_candidato["22"],
                    },
                )
            )
        else:
            adulterada.append(s)
    r = forense.correlacao_comparecimento(adulterada, "13")
    assert r.valor > 0.3
    assert r.classe in ("ATENCAO", "DESVIO_ESTATISTICO")


def test_correlacao_nao_aplicavel_com_poucas_secoes():
    r = forense.correlacao_comparecimento(_limpa(n=10), "13")
    assert r.classe == "NAO_APLICAVEL"


def test_ultimo_digito_cala_no_uniforme():
    r = random.Random(3)
    valores = [r.randint(100, 9999) for _ in range(5000)]
    assert forense.ultimo_digito(valores).classe == "NORMAL"


def test_ultimo_digito_acusa_preferencia_humana():
    """Fabricante que gosta de 0 e 7 deixa rastro no ultimo digito."""
    r = random.Random(5)
    valores = [r.randint(100, 9999) for _ in range(4000)]
    valores += [r.randrange(100, 9999, 10) for _ in range(900)]
    valores += [r.randrange(107, 9997, 10) for _ in range(900)]
    assert forense.ultimo_digito(valores).classe == "DESVIO_ESTATISTICO"


def test_numeros_redondos_cala_no_aleatorio():
    r = random.Random(13)
    valores = [r.randint(100, 9999) for _ in range(8000)]
    assert forense.numeros_redondos(valores).classe == "NORMAL"


def test_numeros_redondos_acusa_arredondamento():
    r = random.Random(17)
    valores = [r.randint(100, 9999) for _ in range(5000)]
    valores += [r.randrange(100, 9999, 5) for _ in range(2500)]
    assert forense.numeros_redondos(valores).classe == "DESVIO_ESTATISTICO"


def test_impressao_digital_limpa_nao_povoa_o_canto():
    d = forense.impressao_digital(_limpa(), "13")
    assert d["secoes"] > 500
    assert d["pct_canto"] == 0.0


def test_impressao_digital_acusa_aglomerado_no_canto():
    """Secoes substituidas: comparecimento quase total e voto quase unanime."""
    secoes = _limpa(semente=23)
    for i in range(80):
        aptos = 300
        secoes.append(_secao(9000 + i, aptos, int(aptos * 0.98),
                             v13=int(aptos * 0.95), v22=int(aptos * 0.03)))
    d = forense.impressao_digital(secoes, "13")
    assert d["canto"] >= 80
    assert d["pct_canto"] > 10
