"""Pareado: tem de calar no normal e acusar o plantado.

Cada teste constrói uma população sintética com uma propriedade conhecida. O
par cala/acusa é o que importa: detector que nunca acusa é inútil, e detector
que acusa sempre é pior que inútil.
"""
from __future__ import annotations

import random

from painel.analise import pareado


def _unidade(i, aptos=5000, comp1=0.80, comp2=0.82, f13_1=0.45, f13_2=0.48,
             uf="SP", aptos2=None):
    a2 = aptos if aptos2 is None else aptos2
    c1 = int(aptos * comp1)
    c2 = int(a2 * comp2)
    v1, v2 = int(c1 * 0.95), int(c2 * 0.96)
    return pareado.Unidade(
        uf=uf, codigo=f"{i:05d}", nome=f"CIDADE {i}",
        aptos_1=aptos, aptos_2=a2,
        comparecimento_1=c1, comparecimento_2=c2,
        validos_1=v1, validos_2=v2,
        finalistas_1={"13": int(v1 * f13_1), "22": v1 - int(v1 * f13_1)},
        finalistas_2={"13": int(v2 * f13_2), "22": v2 - int(v2 * f13_2)},
    )


def _normal(n=300, semente=5):
    """Deslocamento com ruído, comparecimento independente dele."""
    r = random.Random(semente)
    return [
        _unidade(
            i,
            aptos=r.randint(2000, 90_000),
            comp1=r.uniform(0.76, 0.86),
            comp2=r.uniform(0.78, 0.88),
            f13_1=r.uniform(0.35, 0.55),
            f13_2=r.uniform(0.38, 0.58),
        )
        for i in range(n)
    ]


def test_eleitorado_estavel_nao_gera_achado():
    assert pareado.divergencia_de_eleitorado(_normal()) == []


def test_eleitorado_que_salta_e_acusado():
    """Eleitorado não muda entre turnos: saltar é dado inserido ou erro."""
    us = _normal(semente=9)
    us.append(_unidade(999, aptos=10_000, aptos2=13_000))
    achados = pareado.divergencia_de_eleitorado(us)
    assert len(achados) == 1
    a = achados[0]
    assert a.tipo == "eleitorado_divergente"
    assert a.classe == "DESVIO_ESTATISTICO"
    assert a.parametros["variacao_pct"] == 30.0


def test_eleitorado_microvariacao_e_tolerada():
    """Transferência e falecimento existem e não podem virar alarme."""
    us = [_unidade(1, aptos=100_000, aptos2=100_800)]  # +0,8%
    assert pareado.divergencia_de_eleitorado(us) == []


def test_deslocamento_homogeneo_nao_gera_achado():
    """Todo mundo andando junto é dinâmica de 2º turno, não anomalia."""
    us = [
        _unidade(i, aptos=20_000, f13_1=0.45, f13_2=0.52, uf="SP")
        for i in range(60)
    ]
    assert pareado.deslocamento(us, "13") == []


def test_deslocamento_isolado_e_acusado():
    us = [
        _unidade(i, aptos=20_000, f13_1=0.45, f13_2=0.47, uf="SP")
        for i in range(60)
    ]
    us.append(_unidade(999, aptos=20_000, f13_1=0.45, f13_2=0.93, uf="SP"))
    achados = [a for a in pareado.deslocamento(us, "13") if a.codigo == "00999"]
    assert len(achados) == 1
    assert achados[0].classe == "DESVIO_ESTATISTICO"


def test_deslocamento_compara_dentro_da_uf():
    """UF grande deslocada não pode condenar a UF pequena que ficou parada.

    Os tamanhos são desiguais de propósito, porque é assim na realidade: a
    Bahia tem 417 municípios e o Rio tem 92. Com 200 baianos andando +30
    pontos juntos, a mediana nacional segue a Bahia, e os gaúchos — que não
    se moveram — viram outlier sem terem feito nada.

    Duas populações do MESMO tamanho não produziriam isso: a mediana cairia
    entre as duas e o MAD absorveria a diferença. O risco mora na assimetria.
    """
    # Com ruído, e não valores idênticos: população sem dispersão nenhuma dá
    # MAD zero, o escore robusto cai no desvio padrão e o teste mediria outra
    # coisa. Município real nunca se move em bloco exato.
    r = random.Random(77)
    us = [
        _unidade(
            i, aptos=20_000, uf="BA",
            f13_1=0.40, f13_2=0.70 + r.uniform(-0.015, 0.015),
        )
        for i in range(200)
    ] + [
        _unidade(
            1000 + i, aptos=20_000, uf="RS",
            f13_1=0.50, f13_2=0.49 + r.uniform(-0.015, 0.015),
        )
        for i in range(25)
    ]
    # Dentro da própria UF, cada grupo é homogêneo: ninguém destoa.
    assert pareado.deslocamento(us, "13", por_uf=True) == []
    # Comparando tudo junto, o Rio Grande do Sul inteiro vira "anomalia".
    sem_recorte = pareado.deslocamento(us, "13", por_uf=False)
    assert len(sem_recorte) == 25
    assert all(a.uf == "RS" for a in sem_recorte)


def test_correlacao_pareada_cala_no_independente():
    r, n = pareado.correlacao_pareada(_normal(semente=21), "13")
    assert n > 200
    assert abs(r) < 0.3


def test_correlacao_pareada_acusa_enchimento():
    """Votos somados sobem comparecimento E fatia na mesma unidade."""
    r0 = random.Random(31)
    us = []
    for i in range(300):
        aptos = r0.randint(5000, 50_000)
        extra = 0.12 if i % 2 == 0 else 0.0
        us.append(
            _unidade(
                i, aptos=aptos,
                comp1=0.80, comp2=0.80 + extra,
                f13_1=0.45, f13_2=0.45 + extra * 2,
            )
        )
    r, _ = pareado.correlacao_pareada(us, "13")
    assert r > 0.5


def test_peso_mede_volume_e_nao_contagem():
    us = [_unidade(i, aptos=20_000) for i in range(100)]
    marcados = [
        pareado.Achado(
            uf="SP", codigo=us[0].codigo, nome=us[0].nome,
            tipo="t", classe="ATENCAO", score=4.0, explicacao="",
        )
    ]
    p = pareado.peso_dos_achados(us, marcados, "13")
    assert p["municipios_marcados"] == 1
    assert p["municipios_totais"] == 100
    assert 0 < p["pct_votos"] < 2


def test_fatia_usa_so_os_dois_finalistas():
    """No 1º turno havia doze; comparar sobre os válidos compararia coisas
    diferentes."""
    u = pareado.Unidade(
        uf="SP", codigo="1", nome="X",
        aptos_1=1000, aptos_2=1000,
        comparecimento_1=800, comparecimento_2=800,
        validos_1=800, validos_2=780,
        finalistas_1={"13": 300, "22": 300},  # 600 de 800 validos
        finalistas_2={"13": 400, "22": 380},
    )
    assert u.fatia("13", 1) == 0.5
    assert round(u.fatia("13", 2), 4) == round(400 / 780, 4)
