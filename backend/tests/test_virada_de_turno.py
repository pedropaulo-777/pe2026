"""Testes da virada automatica para o 2o turno.

O ponto nao e a aritmetica de data: e nao precisar de ninguem editando `.env`
e reiniciando servico no domingo a noite. Se esta logica falhar, ou o painel
fica mudo na apuracao, ou o collector poda o 2o turno cedo demais -- e 404
repetido bloqueia o IP do TSE justamente quando os dados comecam a sair.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from painel.config import FUSO, Settings


def em(ano: int, mes: int, dia: int, hora: int, minuto: int = 0) -> datetime:
    return datetime(ano, mes, dia, hora, minuto, tzinfo=FUSO)


VIRADA = datetime(2026, 10, 25, 17, 0)


def cfg(**extra) -> Settings:
    """Configuracao do teste, isolada do ambiente.

    `_env_file=None` e deliberado. Sem isso o `Settings` le o `.env` do
    diretorio corrente, e na VM esse arquivo JA tem a virada agendada -- o
    mesmo teste passava na maquina de desenvolvimento, onde nao ha `.env`, e
    falhava em producao. Teste que depende de configuracao de ambiente so
    descobre isso no pior momento.
    """
    campos = dict(tse_turno=1, tse_turno2_a_partir_de=VIRADA)
    campos.update(extra)
    return Settings(_env_file=None, **campos)


def test_sem_data_marcada_nada_muda():
    """Comportamento antigo preservado para quem nao usar o agendamento."""
    s = cfg(tse_turno2_a_partir_de=None)
    assert s.turno_alvo(em(2026, 10, 25, 23)) == 1


def test_o_padrao_e_nao_agendar():
    """Sem configuracao, o collector nao vira turno sozinho."""
    assert Settings(_env_file=None).tse_turno2_a_partir_de is None


def test_antes_da_hora_segue_no_primeiro_turno():
    assert cfg().turno_alvo(em(2026, 10, 25, 16, 59)) == 1


def test_na_hora_exata_ja_vira():
    assert cfg().turno_alvo(em(2026, 10, 25, 17, 0)) == 2


def test_depois_da_hora_fica_no_segundo():
    assert cfg().turno_alvo(em(2026, 10, 26, 3)) == 2


def test_dias_antes_nao_antecipa():
    """Antecipar e o jeito de perder o IP: o 2o turno devolve 404 ate o dia."""
    assert cfg().turno_alvo(em(2026, 10, 18, 12)) == 1


def test_data_sem_fuso_vale_como_horario_de_brasilia():
    """O `.env` sera preenchido a mao; exigir fuso explicito convida a erro."""
    s = cfg()
    assert s.tse_turno2_a_partir_de.tzinfo is None
    assert s.turno_alvo(em(2026, 10, 25, 16, 59)) == 1
    assert s.turno_alvo(em(2026, 10, 25, 17, 1)) == 2


def test_data_com_fuso_e_respeitada():
    """Uma hora antes em UTC e ainda 1o turno em Brasilia."""
    s = cfg(tse_turno2_a_partir_de=datetime(2026, 10, 25, 20, 0, tzinfo=timezone.utc))
    assert s.turno_alvo(em(2026, 10, 25, 16, 59)) == 1
    assert s.turno_alvo(em(2026, 10, 25, 17, 1)) == 2


def test_cadencia_acelera_na_apuracao():
    """Esperar pode ser lento; apurar nao."""
    s = cfg(tse_poll_interval_s=300, tse_poll_interval_apuracao_s=25)
    assert s.intervalo_para(1) == 300
    assert s.intervalo_para(2) == 25


def test_virada_nao_depende_de_reinicio():
    """A decisao e tomada por instante, nao guardada no arranque.

    Garante que o mesmo objeto de configuracao devolve respostas diferentes
    conforme o relogio anda -- que e o que permite ao loop virar sozinho sem
    ninguem reiniciar o servico.
    """
    s = cfg()
    antes = em(2026, 10, 25, 16, 50)
    assert s.turno_alvo(antes) == 1
    assert s.turno_alvo(antes + timedelta(minutes=20)) == 2
