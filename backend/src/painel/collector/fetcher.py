"""Cliente HTTP para a CDN de resultados do TSE.

Restricoes publicadas pelo TSE que este modulo precisa respeitar
(ver `docs/tse/NOTAS.md`):

* Maximo de **100 requisicoes por IP por segundo**. Exceder provoca bloqueio de
  10 minutos, e **nova tentativa durante o bloqueio reinicia o contador**.
  Por isso, ao detectar bloqueio nao reagendamos nada antes do fim da janela.
* **Multiplos HTTP 404 provocam bloqueio temporario do IP.** Arquivos que ainda
  nao foram gerados (2o turno antes de 25/10, EA10 antes da 1a UF final)
  retornam 404 de verdade, nao 200 vazio. Backoff exponencial por URL.
* **ETag e Last-Modified sao suportados**, entao usamos GET condicional. Mas
  respostas 304 **tambem contam** para o rate limit: economizam banda, nao cota.
"""
from __future__ import annotations

import asyncio
import hashlib
import time
from dataclasses import dataclass
from enum import Enum
from typing import Callable

import httpx

#: Limite publicado pelo TSE. Nunca usamos isso como alvo, apenas como teto.
TSE_HARD_LIMIT_RPS = 100.0

#: Janela de bloqueio declarada pelo TSE ao exceder o rate limit.
BLOCK_WINDOW_S = 600.0

#: Folga aplicada sobre a janela de bloqueio, ja que retentar durante o
#: bloqueio reinicia o contador. Melhor esperar demais que esperar de menos.
BLOCK_SAFETY_MARGIN_S = 60.0

#: Backoff por URL que responde 404 (arquivo ainda nao gerado).
NOT_YET_BACKOFF_S = (30.0, 60.0, 120.0, 300.0)


class FetchStatus(str, Enum):
    """Resultado de uma tentativa de coleta.

    A distincao entre `UNCHANGED`, `NOT_YET` e `ERROR` e essencial: sem ela a
    camada de analise nao consegue diferenciar "o TSE nao publicou nada novo"
    de "o collector falhou", e trataria uma queda nossa como interrupcao da
    apuracao.
    """

    CHANGED = "changed"
    UNCHANGED = "unchanged"
    NOT_YET = "not_yet"
    BLOCKED = "blocked"
    ERROR = "error"
    SKIPPED = "skipped"


@dataclass(frozen=True)
class FetchOutcome:
    url: str
    status: FetchStatus
    http_status: int | None = None
    body: bytes | None = None
    sha256: str | None = None
    etag: str | None = None
    last_modified: str | None = None
    duration_ms: int = 0
    detail: str | None = None

    @property
    def ok(self) -> bool:
        return self.status in (FetchStatus.CHANGED, FetchStatus.UNCHANGED)


#: Relogio monotonico padrao. Injetavel para permitir teste do backoff e da
#: janela de bloqueio sem esperar tempo real e sem remendar o modulo `time`,
#: o que quebraria o agendamento do proprio asyncio.
Clock = Callable[[], float]


class RateLimiter:
    """Token bucket assincrono simples."""

    def __init__(
        self,
        rps: float,
        *,
        burst: float | None = None,
        clock: Clock = time.monotonic,
    ) -> None:
        if rps <= 0:
            raise ValueError("rps deve ser positivo")
        if rps > TSE_HARD_LIMIT_RPS:
            raise ValueError(
                f"rps={rps} excede o limite do TSE ({TSE_HARD_LIMIT_RPS}/s)"
            )
        self._rps = rps
        self._capacity = burst if burst is not None else max(1.0, rps)
        self._tokens = self._capacity
        self._clock = clock
        self._updated = clock()
        self._lock = asyncio.Lock()

    async def acquire(self) -> None:
        async with self._lock:
            while True:
                now = self._clock()
                decorrido = max(0.0, now - self._updated)
                self._tokens = min(
                    self._capacity, self._tokens + decorrido * self._rps
                )
                self._updated = now
                if self._tokens >= 1.0:
                    self._tokens -= 1.0
                    return
                await asyncio.sleep((1.0 - self._tokens) / self._rps)


class TseFetcher:
    """Busca arquivos da CDN do TSE com GET condicional e backoff defensivo."""

    def __init__(
        self,
        client: httpx.AsyncClient,
        *,
        max_rps: float = 4.0,
        user_agent: str = "painel-eleitoral/0.1 (collector independente)",
        clock: Clock = time.monotonic,
    ) -> None:
        self._client = client
        self._clock = clock
        self._limiter = RateLimiter(max_rps, clock=clock)
        self._user_agent = user_agent
        self._blocked_until: float = 0.0
        self._not_yet: dict[str, int] = {}
        self._retry_after: dict[str, float] = {}

    @property
    def blocked(self) -> bool:
        return self._clock() < self._blocked_until

    def _note_block(self, detail: str) -> FetchOutcome:
        self._blocked_until = self._clock() + BLOCK_WINDOW_S + BLOCK_SAFETY_MARGIN_S
        return FetchOutcome(
            url="", status=FetchStatus.BLOCKED, detail=detail
        )

    async def fetch(
        self,
        url: str,
        *,
        etag: str | None = None,
        last_modified: str | None = None,
        known_sha256: str | None = None,
    ) -> FetchOutcome:
        now = self._clock()

        if now < self._blocked_until:
            return FetchOutcome(
                url=url,
                status=FetchStatus.BLOCKED,
                detail=f"em janela de bloqueio por {self._blocked_until - now:.0f}s",
            )

        retry_at = self._retry_after.get(url)
        if retry_at is not None and now < retry_at:
            return FetchOutcome(
                url=url,
                status=FetchStatus.SKIPPED,
                detail=f"backoff de 404 ativo por {retry_at - now:.0f}s",
            )

        headers = {"User-Agent": self._user_agent, "Accept": "application/json"}
        if etag:
            headers["If-None-Match"] = etag
        if last_modified:
            headers["If-Modified-Since"] = last_modified

        await self._limiter.acquire()
        started = time.perf_counter()
        try:
            response = await self._client.get(url, headers=headers)
        except httpx.HTTPError as exc:
            return FetchOutcome(
                url=url,
                status=FetchStatus.ERROR,
                duration_ms=int((time.perf_counter() - started) * 1000),
                detail=f"{type(exc).__name__}: {exc}",
            )
        elapsed_ms = int((time.perf_counter() - started) * 1000)

        if response.status_code in (403, 429):
            outcome = self._note_block(
                f"HTTP {response.status_code} - provavel bloqueio por rate limit"
            )
            return FetchOutcome(
                url=url,
                status=FetchStatus.BLOCKED,
                http_status=response.status_code,
                duration_ms=elapsed_ms,
                detail=outcome.detail,
            )

        if response.status_code == 404:
            tentativas = self._not_yet.get(url, 0)
            espera = NOT_YET_BACKOFF_S[min(tentativas, len(NOT_YET_BACKOFF_S) - 1)]
            self._not_yet[url] = tentativas + 1
            self._retry_after[url] = self._clock() + espera
            return FetchOutcome(
                url=url,
                status=FetchStatus.NOT_YET,
                http_status=404,
                duration_ms=elapsed_ms,
                detail=(
                    f"arquivo ainda nao gerado; {tentativas + 1}o 404, "
                    f"proxima tentativa em {espera:.0f}s"
                ),
            )

        if response.status_code == 304:
            self._not_yet.pop(url, None)
            self._retry_after.pop(url, None)
            return FetchOutcome(
                url=url,
                status=FetchStatus.UNCHANGED,
                http_status=304,
                etag=etag,
                last_modified=last_modified,
                sha256=known_sha256,
                duration_ms=elapsed_ms,
                detail="304 Not Modified",
            )

        if response.status_code >= 400:
            return FetchOutcome(
                url=url,
                status=FetchStatus.ERROR,
                http_status=response.status_code,
                duration_ms=elapsed_ms,
                detail=f"HTTP {response.status_code}",
            )

        body = response.content
        digest = hashlib.sha256(body).hexdigest()
        self._not_yet.pop(url, None)
        self._retry_after.pop(url, None)

        unchanged = known_sha256 is not None and digest == known_sha256
        return FetchOutcome(
            url=url,
            status=FetchStatus.UNCHANGED if unchanged else FetchStatus.CHANGED,
            http_status=response.status_code,
            body=body,
            sha256=digest,
            etag=response.headers.get("etag"),
            last_modified=response.headers.get("last-modified"),
            duration_ms=elapsed_ms,
            detail="hash identico ao anterior" if unchanged else None,
        )
