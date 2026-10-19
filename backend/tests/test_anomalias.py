"""Testes da deteccao de mudanca de padrao.

Os dois riscos sao opostos e os dois sao caros. Nao detectar o que mudou
esvazia a camada. Detectar o que nao mudou e pior: num painel eleitoral, um
alarme sem causa vira captura de tela e circula como prova de irregularidade.

Por isso a maioria dos testes abaixo verifica que, em apuracao bem-comportada,
NAO sai evento nenhum.
"""
from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone

import pytest

from painel.analise.anomalias import (
    MINIMO_HISTORICO,
    Classe,
    analisar,
    resumo,
)
from painel.analise.blocos import Bloco, Leitura, candidatos_relevantes, montar

T0 = datetime(2026, 10, 25, 17, 0, tzinfo=timezone.utc)


def bloco(i: int, votos: int, fatia_22: float, secoes: int = 400, duracao: float = 60.0):
    v22 = int(votos * fatia_22)
    return Bloco(
        snapshot_id=i,
        inicio=T0 + timedelta(seconds=duracao * i),
        fim=T0 + timedelta(seconds=duracao * (i + 1)),
        duracao_s=duracao,
        secoes=secoes,
        votos=votos,
        por_candidato={"22": v22, "13": votos - v22},
    )


def serie(n: int, fatia: float = 0.52, semente: int = 1) -> list[Bloco]:
    """Apuracao bem-comportada: ruido pequeno em torno de uma fatia estavel."""
    rnd = random.Random(semente)
    return [
        bloco(
            i,
            votos=rnd.randint(95_000, 105_000),
            fatia_22=fatia + rnd.uniform(-0.01, 0.01),
            secoes=rnd.randint(380, 420),
        )
        for i in range(n)
    ]


class TestMontagemDeBlocos:
    def leitura(self, i: int, secoes: int, votos: int, v22: int, min_: int):
        return Leitura(
            snapshot_id=i,
            totalizado_em=T0 + timedelta(minutes=min_),
            secoes_totalizadas=secoes,
            votos_validos=votos,
            por_candidato={"22": v22, "13": votos - v22},
        )

    def test_diferenca_entre_leituras_consecutivas(self):
        bs = montar([
            self.leitura(1, 100, 1000, 520, 0),
            self.leitura(2, 180, 1800, 940, 5),
        ])
        assert len(bs) == 1
        assert bs[0].secoes == 80
        assert bs[0].votos == 800
        assert bs[0].por_candidato == {"22": 420, "13": 380}
        assert bs[0].duracao_s == 300

    def test_leitura_repetida_nao_vira_bloco_de_zero(self):
        """O painel consulta mais rapido do que o TSE publica.

        Contar leitura sem dado novo como lote de zero votos afundaria
        qualquer mediana de ritmo e de composicao.
        """
        l = self.leitura(1, 100, 1000, 520, 0)
        assert montar([l, self.leitura(2, 100, 1000, 520, 5)]) == []

    def test_mesmo_instante_de_totalizacao_nao_vira_bloco(self):
        bs = montar([
            self.leitura(1, 100, 1000, 520, 0),
            self.leitura(2, 180, 1800, 940, 0),
        ])
        assert bs == []

    def test_leitura_fora_de_ordem_e_reordenada(self):
        bs = montar([
            self.leitura(2, 180, 1800, 940, 5),
            self.leitura(1, 100, 1000, 520, 0),
        ])
        assert len(bs) == 1 and bs[0].votos == 800

    def test_retrocesso_de_candidato_descarta_o_bloco(self):
        """Retificacao existe; a camada de consistencia e que a registra.

        Deixar passar produziria fatia negativa e contaminaria as medianas.
        """
        bs = montar([
            self.leitura(1, 100, 1000, 600, 0),
            self.leitura(2, 180, 1800, 500, 5),
        ])
        assert bs == []

    def test_sem_horario_de_totalizacao_nao_entra(self):
        sem = Leitura(1, None, 100, 1000, {"22": 520})
        assert montar([sem, self.leitura(2, 180, 1800, 940, 5)]) == []

    def test_fracao_e_dentro_do_bloco(self):
        b = bloco(0, votos=1000, fatia_22=0.6)
        assert b.fracao("22") == pytest.approx(0.6)
        assert b.fracao("99") == 0.0

    def test_ritmo_usa_o_relogio_do_tse(self):
        b = bloco(0, votos=1000, fatia_22=0.5, secoes=120, duracao=60)
        assert b.secoes_por_minuto == pytest.approx(120)
        assert b.votos_por_minuto == pytest.approx(1000)


class TestSilencioEmApuracaoNormal:
    """O caso que mais importa: nao inventar achado."""

    def test_serie_bem_comportada_nao_gera_evento(self):
        assert analisar(serie(80)) == []

    @pytest.mark.parametrize("semente", [1, 2, 3, 4, 5, 6, 7, 8])
    def test_varias_sementes_seguem_silenciosas(self, semente: int):
        assert analisar(serie(60, semente=semente)) == []

    def test_aquecimento_impede_evento_no_inicio(self):
        """Com poucos lotes a referencia e fraca e tudo parece desvio."""
        assert analisar(serie(MINIMO_HISTORICO)) == []

    def test_serie_curta_nao_opina(self):
        assert analisar(serie(3)) == []

    def test_lista_vazia_nao_quebra(self):
        assert analisar([]) == []


class TestComposicaoDoBloco:
    def test_lote_com_composicao_muito_diferente_e_sinalizado(self):
        bs = serie(40)
        bs[30] = bloco(30, votos=100_000, fatia_22=0.95)
        eventos = [e for e in analisar(bs) if e.tipo == "composicao_do_bloco"]
        assert any(e.parametros["candidato"] == "22" for e in eventos)
        assert any(e.classe is Classe.DESVIO_ESTATISTICO for e in eventos)

    def test_o_evento_aponta_o_snapshot_e_o_instante(self):
        bs = serie(40)
        bs[30] = bloco(30, votos=100_000, fatia_22=0.95)
        e = next(e for e in analisar(bs) if e.tipo == "composicao_do_bloco")
        assert e.snapshot_id == 30
        assert e.instante == bs[30].fim

    def test_candidato_irrelevante_fica_fora(self):
        """Fatia minuscula tem serie dominada por arredondamento."""
        bs = []
        for i, b in enumerate(serie(40)):
            d = dict(b.por_candidato)
            d["99"] = 3 if i % 2 else 40
            bs.append(Bloco(b.snapshot_id, b.inicio, b.fim, b.duracao_s,
                            b.secoes, b.votos + d["99"], d))
        assert "99" not in candidatos_relevantes(bs)
        assert not any(
            e.parametros.get("candidato") == "99" for e in analisar(bs)
        )


class TestDegrauNaComposicao:
    def test_mudanca_de_patamar_e_detectada(self):
        """O caso que o escore-z nao pega.

        Nenhum lote isolado fica fora da curva; o que mudou foi o patamar, e
        ele mudou de um lote para o outro e ficou.
        """
        bs = serie(40) + serie(50, fatia=0.58, semente=9)
        for i, b in enumerate(bs):
            bs[i] = Bloco(i, b.inicio, b.fim, b.duracao_s, b.secoes, b.votos,
                          b.por_candidato)
        eventos = [e for e in analisar(bs) if e.tipo == "degrau_na_composicao"]
        assert eventos
        e = eventos[0]
        assert e.parametros["salto_em_desvios"] > 0
        assert e.parametros["depois"] > e.parametros["antes"]

    def test_um_degrau_gera_um_evento_e_nao_vinte(self):
        """As janelas deslizam sobre o degrau e varias cruzam o limiar.

        Sem supressao de vizinhos, uma mudanca viraria uma lista de eventos
        quase identicos e a tela seria ruido.
        """
        bs = serie(40) + serie(60, fatia=0.60, semente=11)
        bs = [Bloco(i, b.inicio, b.fim, b.duracao_s, b.secoes, b.votos,
                    b.por_candidato) for i, b in enumerate(bs)]
        eventos = [e for e in analisar(bs) if e.tipo == "degrau_na_composicao"]
        assert len(eventos) <= 6

    def test_deriva_lenta_nao_e_degrau(self):
        """Deriva ao longo da noite e o padrao benigno: as regioes nao
        totalizam no mesmo ritmo, e isso desloca a composicao por construcao.
        """
        bs = [
            bloco(i, votos=100_000, fatia_22=0.46 + 0.0012 * i, secoes=400)
            for i in range(90)
        ]
        assert not [e for e in analisar(bs) if e.tipo == "degrau_na_composicao"]

    def test_serie_estavel_nao_dispara(self):
        bs = serie(90, semente=13)
        assert not [e for e in analisar(bs) if e.tipo == "degrau_na_composicao"]


class TestRitmoETamanho:
    def test_parada_brusca_de_ritmo_e_sinalizada(self):
        bs = serie(40)
        bs[32] = bloco(32, votos=100_000, fatia_22=0.52, secoes=3, duracao=60)
        assert any(e.tipo == "ritmo_da_apuracao" for e in analisar(bs))

    def test_votos_por_secao_fora_da_faixa_e_sinalizado(self):
        bs = serie(40)
        bs[33] = bloco(33, votos=100_000, fatia_22=0.52, secoes=20)
        assert any(e.tipo == "votos_por_secao" for e in analisar(bs))

    def test_bloco_sem_secoes_nao_divide_por_zero(self):
        bs = serie(40)
        bs[34] = bloco(34, votos=50_000, fatia_22=0.52, secoes=0)
        analisar(bs)


class TestContratoDoEvento:
    def eventos(self):
        bs = serie(40)
        bs[30] = bloco(30, votos=100_000, fatia_22=0.95)
        bs[33] = bloco(33, votos=100_000, fatia_22=0.52, secoes=20)
        return analisar(bs)

    def test_todo_evento_tem_versao_e_explicacao(self):
        for e in self.eventos():
            assert e.versao.startswith("anomalias-")
            assert e.explicacao

    def test_todo_evento_traz_causas_benignas(self):
        """Vai junto do achado, e nao num rodape.

        Quem le "desvio estatistico" precisa ler, no mesmo olhar, que desvio
        tem causa comum e inocente.
        """
        for e in self.eventos():
            assert e.causas_benignas

    def test_a_palavra_fraude_nao_sai_daqui(self):
        for e in self.eventos():
            texto = (e.explicacao + " ".join(e.causas_benignas)).lower()
            assert "fraude" not in texto

    def test_eventos_saem_em_ordem_de_tempo(self):
        instantes = [e.instante for e in self.eventos()]
        assert instantes == sorted(instantes)

    def test_resumo_conta_por_classe_e_por_tipo(self):
        r = resumo(self.eventos())
        assert r["total"] == len(self.eventos())
        assert sum(r["por_classe"].values()) == r["total"]
        assert sum(r["por_tipo"].values()) == r["total"]
