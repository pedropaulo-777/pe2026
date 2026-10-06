"""Testes do fetcher: GET condicional, backoff de 404 e janela de bloqueio.

Toda rede e simulada com respx. Nenhum teste toca a CDN do TSE: o proprio TSE
avisa que requisicoes indevidas bloqueiam o IP, e uma suite de testes nao tem
por que gastar cota de um servico publico.
"""
from __future__ import annotations

import hashlib

import httpx
import pytest
import respx

from painel.collector.fetcher import (
    BLOCK_SAFETY_MARGIN_S,
    BLOCK_WINDOW_S,
    NOT_YET_BACKOFF_S,
    TSE_HARD_LIMIT_RPS,
    FetchStatus,
    RateLimiter,
    TseFetcher,
)

URL = "https://resultados.tse.jus.br/oficial/ele2026/6257/dados/br/br-c0001-e006257-u.json"
CORPO = b'{"ele":"6257"}'
HASH = hashlib.sha256(CORPO).hexdigest()


class RelogioFalso:
    """Relogio monotonico controlado pelo teste.

    Injetado no fetcher em vez de remendar `time.monotonic` globalmente, o que
    quebraria o agendamento interno do asyncio.
    """

    def __init__(self, inicio: float = 1000.0) -> None:
        self.agora = inicio

    def __call__(self) -> float:
        return self.agora

    def avancar(self, segundos: float) -> None:
        self.agora += segundos


async def _fetcher(**kwargs) -> tuple[TseFetcher, httpx.AsyncClient]:
    client = httpx.AsyncClient()
    return TseFetcher(client, max_rps=kwargs.pop("max_rps", 50.0), **kwargs), client


class TestRateLimiter:
    def test_recusa_rps_acima_do_limite_do_tse(self):
        with pytest.raises(ValueError, match="excede o limite do TSE"):
            RateLimiter(TSE_HARD_LIMIT_RPS + 1)

    def test_recusa_rps_nao_positivo(self):
        with pytest.raises(ValueError, match="positivo"):
            RateLimiter(0)

    def test_aceita_valor_conservador(self):
        assert RateLimiter(4.0) is not None


class TestGetCondicional:
    @respx.mock
    async def test_200_novo_conteudo_e_changed(self):
        respx.get(URL).mock(
            return_value=httpx.Response(
                200, content=CORPO, headers={"ETag": '"abc"'}
            )
        )
        fetcher, client = await _fetcher()
        async with client:
            r = await fetcher.fetch(URL)
        assert r.status is FetchStatus.CHANGED
        assert r.sha256 == HASH
        assert r.etag == '"abc"'
        assert r.body == CORPO

    @respx.mock
    async def test_envia_cabecalhos_condicionais(self):
        rota = respx.get(URL).mock(return_value=httpx.Response(304))
        fetcher, client = await _fetcher()
        async with client:
            await fetcher.fetch(URL, etag='"abc"', last_modified="Sat, 03 Oct 2026 20:36:49 GMT")
        enviados = rota.calls[0].request.headers
        assert enviados["if-none-match"] == '"abc"'
        assert enviados["if-modified-since"] == "Sat, 03 Oct 2026 20:36:49 GMT"

    @respx.mock
    async def test_304_e_unchanged_e_preserva_hash_conhecido(self):
        respx.get(URL).mock(return_value=httpx.Response(304))
        fetcher, client = await _fetcher()
        async with client:
            r = await fetcher.fetch(URL, etag='"abc"', known_sha256=HASH)
        assert r.status is FetchStatus.UNCHANGED
        assert r.http_status == 304
        assert r.sha256 == HASH

    @respx.mock
    async def test_200_com_hash_identico_e_unchanged(self):
        """A CDN pode devolver 200 mesmo sem mudanca; o hash decide."""
        respx.get(URL).mock(return_value=httpx.Response(200, content=CORPO))
        fetcher, client = await _fetcher()
        async with client:
            r = await fetcher.fetch(URL, known_sha256=HASH)
        assert r.status is FetchStatus.UNCHANGED
        assert r.detail == "hash identico ao anterior"


class TestBackoffDe404:
    @respx.mock
    async def test_404_e_not_yet_nao_erro(self):
        """2o turno antes de 25/10 retorna 404 de verdade, nao 200 vazio."""
        respx.get(URL).mock(return_value=httpx.Response(404))
        fetcher, client = await _fetcher()
        async with client:
            r = await fetcher.fetch(URL)
        assert r.status is FetchStatus.NOT_YET
        assert r.http_status == 404

    @respx.mock
    async def test_segunda_tentativa_imediata_e_pulada_sem_request(self):
        """Nao insistimos: multiplos 404 bloqueiam o IP."""
        rota = respx.get(URL).mock(return_value=httpx.Response(404))
        fetcher, client = await _fetcher()
        async with client:
            await fetcher.fetch(URL)
            segunda = await fetcher.fetch(URL)
        assert segunda.status is FetchStatus.SKIPPED
        assert rota.call_count == 1, "nao deve bater na CDN durante o backoff"

    @respx.mock
    async def test_backoff_cresce_e_satura(self):
        respx.get(URL).mock(return_value=httpx.Response(404))
        relogio = RelogioFalso()
        fetcher, client = await _fetcher(clock=relogio)
        async with client:
            esperas = []
            for _ in range(len(NOT_YET_BACKOFF_S) + 1):
                r = await fetcher.fetch(URL)
                assert r.status is FetchStatus.NOT_YET
                esperas.append(r.detail or "")
                relogio.avancar(10_000.0)
        assert f"{NOT_YET_BACKOFF_S[0]:.0f}s" in esperas[0]
        assert f"{NOT_YET_BACKOFF_S[1]:.0f}s" in esperas[1]
        assert f"{NOT_YET_BACKOFF_S[-1]:.0f}s" in esperas[-1]

    @respx.mock
    async def test_sucesso_limpa_o_backoff(self):
        rota = respx.get(URL)
        rota.side_effect = [httpx.Response(404), httpx.Response(200, content=CORPO)]
        fetcher, client = await _fetcher()
        async with client:
            await fetcher.fetch(URL)
            fetcher._retry_after.clear()  # simula fim da janela de espera
            segunda = await fetcher.fetch(URL)
        assert segunda.status is FetchStatus.CHANGED
        assert URL not in fetcher._retry_after


class TestJanelaDeBloqueio:
    @pytest.mark.parametrize("codigo", [403, 429])
    @respx.mock
    async def test_bloqueio_e_detectado(self, codigo):
        respx.get(URL).mock(return_value=httpx.Response(codigo))
        fetcher, client = await _fetcher()
        async with client:
            r = await fetcher.fetch(URL)
        assert r.status is FetchStatus.BLOCKED
        assert fetcher.blocked is True

    @respx.mock
    async def test_nao_reenvia_durante_o_bloqueio(self):
        """Retentar durante o bloqueio reinicia os 10 minutos do TSE."""
        rota = respx.get(URL).mock(return_value=httpx.Response(429))
        fetcher, client = await _fetcher()
        async with client:
            await fetcher.fetch(URL)
            segunda = await fetcher.fetch(URL)
        assert segunda.status is FetchStatus.BLOCKED
        assert rota.call_count == 1

    @respx.mock
    async def test_espera_maior_que_a_janela_declarada(self):
        """Ha margem sobre os 10 minutos: retentar cedo reinicia o bloqueio."""
        respx.get(URL).mock(return_value=httpx.Response(429))
        relogio = RelogioFalso()
        fetcher, client = await _fetcher(clock=relogio)
        async with client:
            await fetcher.fetch(URL)
            relogio.avancar(BLOCK_WINDOW_S + 1)
            assert fetcher.blocked is True

    @respx.mock
    async def test_volta_a_funcionar_depois_do_bloqueio(self):
        rota = respx.get(URL)
        rota.side_effect = [httpx.Response(429), httpx.Response(200, content=CORPO)]
        relogio = RelogioFalso()
        fetcher, client = await _fetcher(clock=relogio)
        async with client:
            await fetcher.fetch(URL)
            relogio.avancar(BLOCK_WINDOW_S + BLOCK_SAFETY_MARGIN_S + 1)
            assert fetcher.blocked is False
            segunda = await fetcher.fetch(URL)
        assert segunda.status is FetchStatus.CHANGED


class TestErros:
    @respx.mock
    async def test_erro_de_rede_e_error(self):
        respx.get(URL).mock(side_effect=httpx.ConnectError("sem DNS"))
        fetcher, client = await _fetcher()
        async with client:
            r = await fetcher.fetch(URL)
        assert r.status is FetchStatus.ERROR
        assert "ConnectError" in (r.detail or "")

    @respx.mock
    async def test_500_e_error_nao_not_yet(self):
        respx.get(URL).mock(return_value=httpx.Response(500))
        fetcher, client = await _fetcher()
        async with client:
            r = await fetcher.fetch(URL)
        assert r.status is FetchStatus.ERROR
        assert r.http_status == 500

    @respx.mock
    async def test_erro_nao_e_confundido_com_unchanged(self):
        """A analise precisa distinguir falha nossa de ausencia de novidade."""
        respx.get(URL).mock(return_value=httpx.Response(500))
        fetcher, client = await _fetcher()
        async with client:
            r = await fetcher.fetch(URL)
        assert r.ok is False
        assert r.status is not FetchStatus.UNCHANGED
