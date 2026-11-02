"""Insercao: tem de calar na rampa e acusar o degrau.

A diferenca entre os dois e o teste inteiro. Votacao que varia ao longo da
fila de chegada e normal -- quem transmite as 19h e quem transmite as 21h sao
regioes diferentes. O que nao e normal e SALTO entre fatias vizinhas, que e a
marca de um lote contiguo com votacao que nao e a daquela posicao.
"""
from __future__ import annotations

import random
from datetime import datetime, timedelta

from painel.analise import insercao as mod


def _chegadas(n=20_000, uf="SP", semente=3, rampa=0.06, base=0.48, votos=250):
    """Fila com rampa suave: a fatia do alvo sobe devagar do inicio ao fim."""
    r = random.Random(semente)
    inicio = datetime(2026, 10, 25, 19, 0)
    saida = []
    for i in range(n):
        p = i / n
        fatia = base + rampa * p + r.uniform(-0.03, 0.03)
        v = votos + r.randint(-40, 40)
        saida.append(
            mod.Chegada(
                uf=uf, municipio=f"{i % 300:05d}", zona=1, secao=i,
                recebido_em=inicio + timedelta(seconds=i),
                votos=v, do_alvo=int(v * fatia),
            )
        )
    return saida


def _com_lote(n=20_000, posicao=0.5, tamanho=0.05, fatia_do_lote=0.95, **kw):
    """A mesma fila, com um bloco contiguo de votacao destoante."""
    base = _chegadas(n=n, **kw)
    de = int(n * posicao)
    ate = de + int(n * tamanho)
    for i in range(de, ate):
        c = base[i]
        base[i] = mod.Chegada(
            uf=c.uf, municipio=c.municipio, zona=c.zona, secao=c.secao,
            recebido_em=c.recebido_em, votos=c.votos,
            do_alvo=int(c.votos * fatia_do_lote),
        )
    return base


# --- curva e degrau ---------------------------------------------------------


def test_curva_tem_uma_fatia_por_corte():
    f = mod.curva_de_chegada(_chegadas(), fatias=20)
    assert len(f) == 20
    assert [x.ordem for x in f] == list(range(1, 21))
    assert sum(x.secoes for x in f) == 20_000


def test_rampa_suave_nao_produz_degrau():
    f = mod.curva_de_chegada(_chegadas(rampa=0.06))
    d = mod.degraus("SP", f)
    # Rampa de 6 pontos repartida em 20 fatias da 0,3 ponto por fatia.
    assert abs(d[0].salto) < 0.015
    assert f[-1].fatia_alvo > f[0].fatia_alvo


def test_lote_inserido_produz_degrau():
    f = mod.curva_de_chegada(_com_lote(posicao=0.5, tamanho=0.05))
    d = mod.degraus("SP", f)
    assert abs(d[0].salto) > 0.2


def test_degrau_aponta_a_fatia_certa():
    f = mod.curva_de_chegada(_com_lote(posicao=0.5, tamanho=0.05, n=20_000))
    d = mod.degraus("SP", f)
    # O lote comeca na metade: fatia 11 sobe, e a seguinte volta.
    assert d[0].entre in (11, 12)


def test_lote_espalhado_nao_e_pego():
    """Documenta o limite: insercao difusa nao faz degrau e passa.

    Nao e defeito escondido, e a fronteira do metodo -- e ela precisa estar
    escrita num teste, nao so num comentario.
    """
    r = random.Random(9)
    base = _chegadas()
    for i in range(0, len(base), 20):
        c = base[i]
        base[i] = mod.Chegada(
            uf=c.uf, municipio=c.municipio, zona=c.zona, secao=c.secao,
            recebido_em=c.recebido_em, votos=c.votos,
            do_alvo=min(c.votos, int(c.do_alvo * 1.9)),
        )
    d = mod.degraus("SP", mod.curva_de_chegada(base))
    assert abs(d[0].salto) < 0.02
    assert r  # a semente existe para o teste ser reprodutivel


# --- comparacao entre UFs e com o turno de controle -------------------------


def test_uf_pequena_demais_fica_de_fora():
    assert mod.curva_da_uf("RR", _chegadas(n=500, uf="RR")) is None


def test_marca_a_uf_cujo_degrau_destoa():
    curvas = []
    for uf in ("AA", "BB", "CC", "DD", "EE", "FF", "GG"):
        c = mod.curva_da_uf(uf, _chegadas(uf=uf, semente=hash(uf) % 100))
        assert c is not None
        curvas.append(c)
    suja = mod.curva_da_uf("ZZ", _com_lote(uf="ZZ", posicao=0.4, tamanho=0.05))
    assert suja is not None
    marcados = mod.marcar_degraus([*curvas, suja])
    assert marcados
    assert marcados[0].uf == "ZZ"


def test_degrau_que_existe_nos_dois_turnos_nao_e_marcado():
    """Se a UF sempre transmite assim, o degrau e dela, nao do pleito.

    Esta e a razao de o 1o turno entrar como controle: sem ele, uma UF com
    calendario de transmissao peculiar seria acusada todo pleito.
    """
    curvas = []
    for uf in ("AA", "BB", "CC", "DD", "EE", "FF"):
        c = mod.curva_da_uf(uf, _chegadas(uf=uf, semente=hash(uf) % 100))
        assert c is not None
        curvas.append(c)
    # Mesma UF, mesmo degrau nos dois turnos.
    teimosa = mod.curva_da_uf(
        "ZZ",
        _com_lote(uf="ZZ", posicao=0.4, tamanho=0.05, semente=1),
        controle=_com_lote(uf="ZZ", posicao=0.4, tamanho=0.05, semente=2),
    )
    assert teimosa is not None
    assert teimosa.degrau_controle is not None
    assert abs(teimosa.excesso_sobre_o_controle) < 0.05
    assert "ZZ" not in {d.uf for d in mod.marcar_degraus([*curvas, teimosa])}


# --- textura dos carimbos ---------------------------------------------------


def _instantes(n=50_000, semente=4, segundos=None):
    r = random.Random(semente)
    base = datetime(2026, 10, 25, 19, 0)
    return [
        base + timedelta(seconds=(segundos(i, r) if segundos else r.randint(0, 7200)))
        for i in range(n)
    ]


def test_textura_de_relogio_real_passa():
    t = mod.textura("encerrada_em", _instantes())
    assert t.maior_desvio < 0.5
    assert "indistinguiveis de uniformes" in t.leitura


def test_textura_acusa_hora_arredondada():
    """Carimbo gerado por script costuma cair em minuto redondo."""
    r = random.Random(7)
    base = datetime(2026, 10, 25, 19, 0)
    instantes = [
        base + timedelta(seconds=r.randrange(0, 7200, 60)) for _ in range(50_000)
    ]
    t = mod.textura("emitido_em", instantes)
    assert t.segundo_zero > 0.9
    assert t.maior_desvio > 2.0
    assert "investigacao adicional" in t.leitura


def test_textura_vazia_nao_quebra():
    t = mod.textura("recebido_em", [])
    assert t.amostra == 0
    assert t.maior_simultaneidade == 0


def test_textura_conta_simultaneidade():
    base = datetime(2026, 10, 25, 19, 3, 40)
    t = mod.textura("recebido_em", [base] * 400 + _instantes(n=1000))
    assert t.maior_simultaneidade >= 400


# --- impossibilidades de tempo ----------------------------------------------


def _linha(uf="SP", **kw):
    d = {
        "uf": uf, "votos_nominais": 200,
        "aberta_em": datetime(2026, 10, 25, 8, 0),
        "encerrada_em": datetime(2026, 10, 25, 17, 1),
        "emitido_em": datetime(2026, 10, 25, 17, 3),
        "recebido_em": datetime(2026, 10, 25, 19, 30),
        "carga_em": datetime(2026, 9, 20, 9, 0),
    }
    d.update(kw)
    return d


def test_impossibilidades_calam_no_normal():
    assert mod.impossibilidades([_linha() for _ in range(50)]) == []


def test_recebido_antes_de_emitido_e_achado():
    linhas = [_linha() for _ in range(50)]
    linhas.append(_linha(uf="ZZ", recebido_em=datetime(2026, 10, 25, 16, 0)))
    achados = mod.impossibilidades(linhas)
    assert [a.tipo for a in achados] == ["recebido_antes_de_emitido"]
    assert achados[0].secoes == 1
    assert achados[0].por_uf == {"ZZ": 1}
    assert "ZZ com 1 de 1" == achados[0].pior


def test_carga_depois_da_abertura_e_achado():
    linhas = [_linha() for _ in range(10)]
    linhas.append(_linha(carga_em=datetime(2026, 10, 25, 12, 0)))
    assert [a.tipo for a in mod.impossibilidades(linhas)] == [
        "carga_depois_da_abertura"
    ]


def test_impossibilidade_tolera_campo_vazio():
    assert mod.impossibilidades([_linha(recebido_em=None, emitido_em=None)]) == []


# --- relatorio --------------------------------------------------------------


def test_relatorio_cala_quando_a_fila_e_rampa():
    ufs = {uf: _chegadas(uf=uf, semente=hash(uf) % 50) for uf in ("AA", "BB", "CC",
                                                                  "DD", "EE", "FF")}
    todas = [c for lista in ufs.values() for c in lista]
    r = mod.analisar(todas, "13")
    assert r.degraus_marcados == []
    assert "Nenhuma UF apresenta degrau" in r.leitura


def test_relatorio_acusa_a_uf_suja():
    ufs = {uf: _chegadas(uf=uf, semente=hash(uf) % 50) for uf in ("AA", "BB", "CC",
                                                                  "DD", "EE", "FF")}
    ufs["ZZ"] = _com_lote(uf="ZZ", posicao=0.6, tamanho=0.05)
    todas = [c for lista in ufs.values() for c in lista]
    r = mod.analisar(todas, "13")
    assert "ZZ" in {d.uf for d in r.degraus_marcados}
    assert "investigacao adicional" in r.leitura
