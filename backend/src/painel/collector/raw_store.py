"""Preservacao do dado bruto.

O payload e gravado **em disco e no banco**. A redundancia e deliberada: a
apuracao do 2o turno acontece uma unica vez e nao se repete. Se o PostgreSQL
falhar durante a noite da apuracao, os JSONs em disco permitem reconstruir
tudo; o inverso tambem vale.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from painel.collector.fetcher import FetchOutcome, FetchStatus
from painel.db.models import PollLog, RawResult


@dataclass(frozen=True)
class AlvoColeta:
    """Identifica um arquivo a ser coletado e o contexto para rastreabilidade."""

    url: str
    source: str
    ambiente: str
    ciclo: str
    eleicao: int
    file_type: str
    abrangencia: str
    cargo: int | None = None


def caminho_em_disco(raiz: Path, alvo: AlvoColeta, sha256: str, momento: datetime) -> Path:
    """Caminho particionado por data, com o hash no nome.

    O hash no nome torna a gravacao idempotente: o mesmo conteudo nunca gera
    dois arquivos diferentes.
    """
    dia = momento.astimezone(timezone.utc).strftime("%Y-%m-%d")
    nome = (
        f"{alvo.abrangencia}-{alvo.file_type}"
        f"-e{alvo.eleicao:06d}"
        f"-{momento.astimezone(timezone.utc).strftime('%H%M%S')}"
        f"-{sha256[:12]}.json"
    )
    return raiz / alvo.ambiente / str(alvo.eleicao) / dia / nome


def registrar_poll(session: Session, outcome: FetchOutcome) -> PollLog:
    """Registra a tentativa, qualquer que tenha sido o desfecho."""
    entrada = PollLog(
        url=outcome.url,
        outcome=outcome.status.value,
        http_status=outcome.http_status,
        payload_sha256=outcome.sha256,
        duration_ms=outcome.duration_ms,
        detail=outcome.detail,
    )
    session.add(entrada)
    return entrada


def ultimo_bruto(session: Session, url: str) -> RawResult | None:
    """Ultimo bruto gravado para a URL, usado para GET condicional."""
    return session.scalars(
        select(RawResult)
        .where(RawResult.url == url)
        .order_by(RawResult.received_at.desc())
        .limit(1)
    ).first()


def preservar(
    session: Session,
    alvo: AlvoColeta,
    outcome: FetchOutcome,
    *,
    raw_dir: Path,
) -> RawResult | None:
    """Grava o bruto em disco e no banco. Retorna None se nada mudou.

    Dedup pelo hash do conteudo: payload identico a um ja gravado para a mesma
    URL nao gera linha nova, mas o `poll_log` registra a tentativa.
    """
    if outcome.status is not FetchStatus.CHANGED or outcome.body is None:
        return None
    if outcome.sha256 is None:
        raise ValueError("payload alterado sem hash calculado")

    existente = session.scalars(
        select(RawResult).where(
            RawResult.url == alvo.url,
            RawResult.payload_sha256 == outcome.sha256,
        )
    ).first()
    if existente is not None:
        return None

    try:
        payload = json.loads(outcome.body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        # Resposta invalida nunca substitui uma valida (secao 18 da especificacao).
        raise ValueError(f"payload nao e JSON UTF-8 valido: {exc}") from exc

    agora = datetime.now(timezone.utc)
    destino = caminho_em_disco(raw_dir, alvo, outcome.sha256, agora)
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_bytes(outcome.body)

    bruto = RawResult(
        source=alvo.source,
        ambiente=alvo.ambiente,
        ciclo=alvo.ciclo,
        eleicao=alvo.eleicao,
        file_type=alvo.file_type,
        abrangencia=alvo.abrangencia,
        cargo=alvo.cargo,
        url=alvo.url,
        http_status=outcome.http_status or 200,
        etag=outcome.etag,
        last_modified=outcome.last_modified,
        payload_sha256=outcome.sha256,
        payload=payload,
        disk_path=str(destino),
        processed=False,
    )
    session.add(bruto)
    session.flush()
    return bruto
