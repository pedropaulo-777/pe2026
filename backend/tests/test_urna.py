"""Urna: tem de calar no normal e acusar o plantado.

Cada teste monta uma populacao sintetica com uma propriedade conhecida. O par
cala/acusa e o que importa: detector que nunca acusa e inutil, e detector que
acusa sempre e pior que inutil -- queima a credibilidade do painel inteiro.

Um teste aqui vale destacar: `test_fuso_nao_gera_falso_positivo`. O Brasil tem
quatro fusos e o relogio da urna e local, entao comparar o encerramento contra
uma hora fixa acusaria estados inteiros. A comparacao e dentro da propria UF
justamente para isso, e o teste prova que funciona.
"""
from __future__ import annotations

import random
from datetime import datetime, timedelta

from painel.analise import urna as mod


def _urna(
    i, *, uf="SP", municipio="71072", comparecimento=300, bio=20,
    fatia_vencedor=0.5, tipo=1, numero=None, junta=-1, carga_em=None,
    encerrada=None, emissao_min=3, transmissao_min=120, agregadas=None,
):
    nominais = int(comparecimento * 0.95)
    do_vencedor = int(nominais * fatia_vencedor)
    fecha = encerrada or datetime(2026, 10, 25, 17, 5)
    emite = fecha + timedelta(minutes=emissao_min)
    return mod.Urna(
        uf=uf, municipio=municipio, municipio_nome="CIDADE", zona=1, secao=i,
        aptos=int(comparecimento / 0.8), comparecimento=comparecimento,
        votos_nominais=nominais, brancos=2, nulos=3,
        por_candidato={"13": do_vencedor, "22": nominais - do_vencedor},
        local=100 + i % 7, tipo_urna=tipo, biometria_sem_habilitacao=bio,
        abstencoes=int(comparecimento / 0.8) - comparecimento,
        numero=numero or f"22{i:05d}", carga="465.657" + f"{i:06d}",
        flashcard=f"LOTE{i % 20:02X}", carga_em=carga_em,
        aberta_em=fecha - timedelta(hours=9), encerrada_em=fecha,
        emitido_em=emite,
        recebido_em=emite + timedelta(minutes=transmissao_min),
        junta=junta, turma=junta, agregadas=agregadas,
    )


# --- censo ------------------------------------------------------------------


def test_censo_separa_o_que_nao_foi_apurado():
    urnas = (
        [_urna(i) for i in range(10)]
        + [_urna(100 + i, tipo=4) for i in range(3)]
        + [_urna(200 + i, tipo=5, comparecimento=0) for i in range(2)]
    )
    c = mod.censo(urnas)
    assert c.secoes == 15
    assert c.por_tipo["Apurada"] == 10
    assert c.por_tipo["Anulada"] == 3
    assert c.por_tipo["Nao instalada"] == 2
    assert c.fora_do_ordinario == 5


def test_censo_conta_junta_e_agregadas():
    urnas = (
        [_urna(i) for i in range(8)]
        + [_urna(50 + i, junta=12) for i in range(2)]
        + [_urna(60, agregadas="10 / 114")]
    )
    c = mod.censo(urnas)
    assert c.com_junta == 2
    assert c.comparecimento_com_junta == 600
    assert c.com_agregadas == 1


def test_censo_nao_inventa_tipo_para_secao_sem_metadado():
    urnas = [_urna(0), mod.Urna(
        uf="SP", municipio="71072", municipio_nome="CIDADE", zona=1, secao=99,
        aptos=100, comparecimento=80, votos_nominais=78, brancos=1, nulos=1,
        por_candidato={"13": 40, "22": 38},
    )]
    c = mod.censo(urnas)
    assert c.sem_metadado == 1
    assert sum(c.por_tipo.values()) == 1


# --- biometria ---------------------------------------------------------------


def _populacao_biometria(n=400, semente=7, ligar=0.0):
    """Taxa de biometria aleatoria; `ligar` acopla o voto a ela.

    Com `ligar=0` o voto nao sabe nada da taxa -- e o caso limpo. Com
    `ligar=0.4` a secao onde a biometria falhou mais vota ate 40 pontos a mais
    no vencedor, que e a assinatura da hipotese sob teste.
    """
    r = random.Random(semente)
    saida = []
    for i in range(n):
        comp = r.randint(200, 400)
        taxa = r.uniform(0.0, 0.30)
        saida.append(
            _urna(
                i, comparecimento=comp, bio=int(comp * taxa),
                fatia_vencedor=0.50 + ligar * (taxa - 0.15),
            )
        )
    return saida


def test_biometria_cala_quando_o_voto_nao_sabe_da_taxa():
    a = mod.biometria(_populacao_biometria(ligar=0.0), "13")
    assert a.secoes_consideradas == 400
    assert abs(a.correlacao) < 0.15
    assert abs(a.amplitude_entre_decis) < 0.02
    assert "praticamente" in a.leitura


def test_biometria_acusa_quando_a_taxa_puxa_o_voto():
    a = mod.biometria(_populacao_biometria(ligar=0.4), "13")
    assert a.correlacao > 0.8
    assert a.amplitude_entre_decis > 0.05
    assert "investigacao adicional" in a.leitura


def test_biometria_acha_o_aritmeticamente_impossivel():
    urnas = [_urna(i) for i in range(20)]
    urnas.append(_urna(99, comparecimento=200, bio=250))
    a = mod.biometria(urnas, "13")
    assert len(a.impossiveis) == 1
    assert a.impossiveis[0].tipo == "biometria_maior_que_comparecimento"


def test_biometria_ignora_secao_pequena_demais():
    """Dez presentes e cinco falhas dao 50% por acidente, nao por padrao."""
    urnas = [_urna(i) for i in range(20)] + [
        _urna(99, comparecimento=10, bio=5)
    ]
    a = mod.biometria(urnas, "13")
    assert a.secoes_consideradas == 20


def test_discrepante_e_medido_contra_o_proprio_municipio():
    """Cidade com taxa alta inteira nao e achado; a secao fora dela e."""
    alta = [
        _urna(i, municipio="99999", comparecimento=300, bio=90)
        for i in range(30)
    ]
    normal = [
        _urna(i, municipio="71072", comparecimento=300, bio=20 + i % 3)
        for i in range(30)
    ]
    fora = _urna(77, municipio="71072", comparecimento=300, bio=200)
    a = mod.biometria(alta + normal + [fora], "13")
    achados = {x.secao for x in a.discrepantes}
    assert 77 in achados
    assert not achados & {x.secao for x in alta}


# --- equipamento -------------------------------------------------------------


def test_urna_repetida_em_duas_secoes_e_achado():
    urnas = [_urna(i) for i in range(10)]
    urnas.append(_urna(50, numero=urnas[0].numero))
    e = mod.equipamento(urnas)
    assert len(e.repetidas) == 1
    assert len(e.repetidas[0][1]) == 2


def test_equipamento_cala_quando_cada_secao_tem_sua_urna():
    e = mod.equipamento([_urna(i) for i in range(50)])
    assert e.repetidas == []
    assert e.urnas_distintas == 50


def test_carga_no_dia_do_pleito_e_achado_e_a_da_vespera_e_contagem():
    """O corte era na vespera e enterrava o sinal.

    Medido no 2o turno: 709 secoes carregadas na vespera contra 5 no dia. Com
    o corte antigo a tela mostrava 714 achados para um sinal de 5.
    """
    pleito = datetime(2026, 10, 25)
    urnas = (
        [_urna(i, carga_em=datetime(2026, 9, 20, 8, 0)) for i in range(10)]
        + [_urna(50 + i, carga_em=datetime(2026, 10, 24, 9, 0)) for i in range(3)]
        + [_urna(99, carga_em=datetime(2026, 10, 25, 6, 30))]
    )
    e = mod.equipamento(urnas, pleito=pleito)
    assert [a.secao for a in e.carga_tardia] == [99]
    assert e.carga_na_vespera == 3


def test_flashcard_entra_como_lote_nao_como_serie():
    e = mod.equipamento([_urna(i) for i in range(100)])
    assert e.lotes == 20
    assert e.maior_lote == 5


# --- cronologia --------------------------------------------------------------


def test_encerramento_tardio_e_achado_dentro_da_uf():
    base = datetime(2026, 10, 25, 17, 0)
    urnas = [
        _urna(i, encerrada=base + timedelta(minutes=i % 5)) for i in range(60)
    ]
    urnas.append(_urna(99, encerrada=base + timedelta(hours=4)))
    c = mod.cronologia(urnas)
    assert 99 in {a.secao for a in c.encerramento_tardio}


def test_fuso_nao_gera_falso_positivo():
    """Acre encerra duas horas antes de Sao Paulo e nada disso e achado.

    Se o teste comparasse contra hora fixa, o Acre inteiro apareceria. Como a
    referencia e a mediana da propria UF, as duas distribuicoes sao normais
    cada uma no seu fuso.
    """
    sp = datetime(2026, 10, 25, 17, 0)
    ac = datetime(2026, 10, 25, 15, 0)
    urnas = [
        _urna(i, uf="SP", encerrada=sp + timedelta(minutes=i % 5))
        for i in range(40)
    ] + [
        _urna(i, uf="AC", encerrada=ac + timedelta(minutes=i % 5))
        for i in range(40)
    ]
    c = mod.cronologia(urnas)
    assert c.encerramento_tardio == []
    assert {u.uf for u in c.por_uf} == {"AC", "SP"}


def test_transmissao_lenta_e_achado():
    urnas = [_urna(i, transmissao_min=100 + i % 20) for i in range(60)]
    urnas.append(_urna(99, transmissao_min=900))
    c = mod.cronologia(urnas)
    assert 99 in {a.secao for a in c.transmissao_lenta}


def test_chegada_agrupa_em_caixas_de_dez_minutos():
    base = datetime(2026, 10, 25, 17, 0)
    urnas = [
        _urna(i, encerrada=base, transmissao_min=m)
        for i, m in enumerate([1, 2, 3, 61, 62, 200])
    ]
    c = mod.cronologia(urnas)
    assert sum(n for _, n in c.chegada) == 6
    assert max(n for _, n in c.chegada) == 3


# --- janela ------------------------------------------------------------------


def test_janela_mede_quem_chegou_dentro():
    base = datetime(2026, 10, 25, 17, 0)
    dentro = [
        _urna(i, encerrada=base, transmissao_min=130, fatia_vencedor=0.90)
        for i in range(10)
    ]
    fora = [
        _urna(100 + i, encerrada=base, transmissao_min=10, fatia_vencedor=0.50)
        for i in range(90)
    ]
    j = mod.janela(
        dentro + fora, "13",
        datetime(2026, 10, 25, 19, 0), datetime(2026, 10, 25, 19, 30),
    )
    assert j.secoes_dentro == 10
    assert j.secoes_fora == 90
    assert j.diferenca > 0.35
    assert "10 secoes chegaram" in j.leitura


def test_janela_vazia_nao_quebra():
    urnas = [_urna(i) for i in range(10)]
    j = mod.janela(
        urnas, "13",
        datetime(2026, 10, 26, 3, 0), datetime(2026, 10, 26, 4, 0),
    )
    assert j.secoes_dentro == 0
    assert "Nenhum boletim" in j.leitura


# --- deteccao da pausa de transmissao ---------------------------------------
#
# Mora na camada de consulta porque depende da serie de chegada ja agregada,
# mas a funcao e pura e o teste nao precisa de banco.


def test_silencio_devolve_o_lote_que_veio_depois():
    """A janela comeca quando a transmissao volta, nao quando ela para.

    Dentro do silencio nao chegou nada -- comparar com o vazio nao mede coisa
    alguma. O que se compara e o lote que voltou, pelo mesmo tanto de tempo
    que ficou parado.
    """
    from painel.api.queries import _maior_silencio

    serie = [
        (datetime(2026, 10, 25, 17, 0), 10),
        (datetime(2026, 10, 25, 17, 10), 20),
        (datetime(2026, 10, 25, 19, 10), 99),
        (datetime(2026, 10, 25, 19, 20), 5),
    ]
    assert _maior_silencio(serie) == (
        datetime(2026, 10, 25, 19, 10),
        datetime(2026, 10, 25, 21, 0),
    )


def test_silencio_ignora_respiro_de_uma_caixa():
    from painel.api.queries import _maior_silencio

    serie = [
        (datetime(2026, 10, 25, 17, 0), 10),
        (datetime(2026, 10, 25, 17, 20), 20),
        (datetime(2026, 10, 25, 17, 30), 30),
    ]
    assert _maior_silencio(serie) is None


def test_silencio_sem_serie_nao_quebra():
    from painel.api.queries import _maior_silencio

    assert _maior_silencio([]) is None
    assert _maior_silencio([(datetime(2026, 10, 25, 17, 0), 1)]) is None


# --- biometria pareada ------------------------------------------------------


def _par(i, *, dt=0.0, df=0.0, uf="SP", base_taxa=0.06, base_fatia=0.45,
         comp=300, votos=285):
    return mod.ParDeUrna(
        chave=f"{uf}-71072-1-{i}", uf=uf, municipio_nome="CIDADE", zona=1,
        secao=i, taxa_1=base_taxa, taxa_2=base_taxa + dt,
        fatia_1=base_fatia, fatia_2=base_fatia + df,
        comparecimento_1=comp, comparecimento_2=comp,
        votos_finalistas_2=votos,
    )


def _pareado(n=400, semente=11, ligar=0.0):
    """Aumento de biometria aleatorio; `ligar` acopla o voto a ele."""
    r = random.Random(semente)
    saida = []
    for i in range(n):
        dt = r.uniform(-0.04, 0.08)
        ruido = r.uniform(-0.03, 0.03)
        saida.append(_par(i, dt=dt, df=0.03 + ruido + ligar * dt))
    return saida


def test_pareado_cala_quando_o_voto_nao_segue_a_biometria():
    a = mod.biometria_pareada(_pareado(ligar=0.0))
    assert a.secoes == 400
    assert abs(a.correlacao) < 0.2
    assert abs(a.amplitude_entre_decis) < 0.02
    assert "nao moveu voto" in a.leitura


def test_pareado_acusa_quando_o_voto_segue_a_biometria():
    a = mod.biometria_pareada(_pareado(ligar=2.0))
    assert a.correlacao > 0.7
    assert a.amplitude_entre_decis > 0.05
    assert "investigacao adicional" in a.leitura


def test_pareado_so_marca_quando_as_duas_grandezas_sobem():
    """Biometria em alta sem voto andando e mesa com trabalho, nao achado."""
    base = [_par(i, dt=0.001 * (i % 3), df=0.0) for i in range(60)]
    so_biometria = _par(901, dt=0.40, df=-0.05)
    as_duas = _par(902, dt=0.40, df=0.12)
    a = mod.biometria_pareada(base + [so_biometria, as_duas])
    marcadas = {x.secao for x in a.discrepantes}
    assert 902 in marcadas
    assert 901 not in marcadas


def test_pareado_ignora_secao_com_poucos_votos():
    pares = _pareado(n=40) + [_par(999, dt=0.5, df=0.5, votos=10)]
    a = mod.biometria_pareada(pares)
    assert a.secoes == 40


def test_carga_tolera_fuso_de_um_lado_so():
    """O banco devolve com fuso; um marco de teste, sem.

    Sem a normalizacao, a comparacao levantava TypeError no meio da bateria
    nacional -- e levantou, na primeira execucao real.
    """
    from datetime import timezone

    tz = timezone(timedelta(hours=-3))
    pleito = datetime(2026, 10, 25, tzinfo=tz)
    urnas = [
        _urna(i, carga_em=datetime(2026, 9, 20, 8, 0)) for i in range(10)
    ] + [_urna(99, carga_em=datetime(2026, 10, 25, 6, 30))]
    e = mod.equipamento(urnas, pleito=pleito)
    assert [a.secao for a in e.carga_tardia] == [99]


def test_secao_apurada_por_junta_nao_entra_no_teste_de_urna_repetida():
    """Descoberto no 2o turno real, e a razao de o teste existir.

    Vinte e cinco "urnas repetidas" apareceram, todas no exterior: um mesmo
    numero em dezoito consulados de treze a cinquenta e dois eleitores. Os
    boletins eram todos diferentes -- nao era dado duplicado. O que elas tinham
    em comum era junta preenchida e horarios de urna vazios: secao contada a
    mao, onde o numero e marcador e nao serie.
    """
    consulado = [
        mod.Urna(
            uf="ZZ", municipio=f"297{i:02d}", municipio_nome=f"CONSULADO {i}",
            zona=1, secao=i, aptos=80, comparecimento=40,
            votos_nominais=38, brancos=1, nulos=1,
            por_candidato={"13": 20 + i, "22": 18 - i},
            numero="1808076", junta=1, turma=1,
            aberta_em=None, encerrada_em=None,
        )
        for i in range(6)
    ]
    e = mod.equipamento(consulado)
    assert e.repetidas == []
    assert len(e.repetidas_sem_urna) == 1
    assert len(e.repetidas_sem_urna[0][1]) == 6


def test_urna_eletronica_repetida_continua_sendo_achado():
    """A excecao da junta nao pode engolir o teste que importa."""
    urnas = [_urna(i) for i in range(5)]
    urnas.append(_urna(50, numero=urnas[0].numero))
    e = mod.equipamento(urnas)
    assert len(e.repetidas) == 1
    assert e.repetidas_sem_urna == []
