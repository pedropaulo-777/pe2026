"""Loop de coleta.

Como o TSE **nao publica arquivos de indice**, nao ha como descobrir o que
mudou: o conjunto de alvos tem de ser enumerado explicitamente. Este modulo
monta essa lista e executa o ciclo preservar -> materializar.
"""
from __future__ import annotations

import asyncio
import logging

import httpx

from painel.collector.fetcher import FetchStatus, TseFetcher
from painel.collector.raw_store import AlvoColeta, preservar, registrar_poll, ultimo_bruto
from painel.collector.sources.tse import TseSource, get_profile
from painel.config import Settings, get_settings
from painel.db.session import session_scope
from painel.processing.snapshots import PayloadDesatualizado, materializar

logger = logging.getLogger(__name__)

#: UFs mais o Distrito Federal e o exterior, como o TSE enderecca.
UFS = tuple(
    "ac al am ap ba ce df es go ma mg ms mt pa pb pe pi pr rj rn ro rr rs sc se sp to zz".split()
)


def montar_alvos(
    source: TseSource,
    eleicao: int,
    cargo: int,
    *,
    incluir_ufs: bool = True,
) -> list[AlvoColeta]:
    """Lista os arquivos a polar: EA20 nacional, EA20 por UF e acompanhamento."""
    comum = dict(
        source=source.name,
        ambiente=source.profile.ambiente,
        ciclo=source.ciclo,
        eleicao=eleicao,
    )
    alvos = [
        AlvoColeta(
            url=source.unificado_url(eleicao, cargo, "br"),
            file_type="u",
            abrangencia="br",
            cargo=cargo,
            **comum,
        ),
        AlvoColeta(
            url=source.acompanhamento_url(eleicao, "br"),
            file_type="ab",
            abrangencia="br",
            **comum,
        ),
    ]
    if incluir_ufs:
        alvos += [
            AlvoColeta(
                url=source.unificado_url(eleicao, cargo, uf),
                file_type="u",
                abrangencia=uf,
                cargo=cargo,
                **comum,
            )
            for uf in UFS
        ]
    return alvos


async def coletar_uma_vez(
    fetcher: TseFetcher, alvos: list[AlvoColeta], settings: Settings
) -> dict[str, int]:
    """Executa um ciclo completo de coleta. Retorna contagem por desfecho."""
    contagem: dict[str, int] = {}

    for alvo in alvos:
        with session_scope() as session:
            anterior = ultimo_bruto(session, alvo.url)
            outcome = await fetcher.fetch(
                alvo.url,
                etag=anterior.etag if anterior else None,
                last_modified=anterior.last_modified if anterior else None,
                known_sha256=anterior.payload_sha256 if anterior else None,
            )
            registrar_poll(session, outcome)
            contagem[outcome.status.value] = contagem.get(outcome.status.value, 0) + 1

            if outcome.status is FetchStatus.BLOCKED:
                logger.error("bloqueio detectado: %s", outcome.detail)
                break

            if outcome.status is not FetchStatus.CHANGED:
                if outcome.detail:
                    logger.debug("%s -> %s (%s)", alvo.url, outcome.status.value, outcome.detail)
                continue

            try:
                bruto = preservar(session, alvo, outcome, raw_dir=settings.raw_dir)
            except ValueError as exc:
                logger.warning("payload recusado em %s: %s", alvo.url, exc)
                continue

            if bruto is None or alvo.file_type != "u":
                continue

            try:
                resultado = materializar(session, bruto)
            except PayloadDesatualizado as exc:
                logger.warning("payload desatualizado em %s: %s", alvo.url, exc)
                continue

            if resultado.divergencias:
                logger.warning(
                    "snapshot %s com divergencias: %s",
                    resultado.snapshot.id,
                    resultado.divergencias,
                )
            logger.info(
                "snapshot %s criado: abr=%s eleicao=%s totalizado_em=%s final=%s",
                resultado.snapshot.id,
                alvo.abrangencia,
                alvo.eleicao,
                resultado.snapshot.totalizado_em,
                resultado.snapshot.final,
            )

    return contagem


async def executar(
    settings: Settings | None = None,
    *,
    ciclos: int | None = None,
    incluir_ufs: bool = True,
) -> None:
    """Roda o collector. `ciclos=None` roda indefinidamente."""
    settings = settings or get_settings()
    source = TseSource(profile=get_profile(settings.tse_profile), ciclo=settings.tse_ciclo)
    alvos = montar_alvos(
        source, settings.tse_eleicao, settings.tse_cargo, incluir_ufs=incluir_ufs
    )

    logger.info(
        "collector iniciado: perfil=%s eleicao=%s cargo=%s alvos=%d intervalo=%ss",
        source.name,
        settings.tse_eleicao,
        settings.tse_cargo,
        len(alvos),
        settings.tse_poll_interval_s,
    )

    limits = httpx.Limits(max_connections=10, max_keepalive_connections=10)
    async with httpx.AsyncClient(timeout=20.0, limits=limits, http2=False) as client:
        fetcher = TseFetcher(client, max_rps=settings.tse_max_rps)
        restantes = ciclos
        while restantes is None or restantes > 0:
            contagem = await coletar_uma_vez(fetcher, alvos, settings)
            logger.info("ciclo concluido: %s", contagem)
            if restantes is not None:
                restantes -= 1
                if restantes == 0:
                    break
            await asyncio.sleep(settings.tse_poll_interval_s)


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser(description="Collector de resultados do TSE")
    parser.add_argument(
        "--ciclos",
        type=int,
        default=None,
        help="numero de ciclos a executar; omitido roda indefinidamente",
    )
    parser.add_argument(
        "--sem-ufs",
        action="store_true",
        help="coleta apenas a abrangencia nacional, util para teste rapido",
    )
    args = parser.parse_args()

    settings = get_settings()
    logging.basicConfig(
        level=settings.log_level.upper(),
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
    )
    asyncio.run(executar(settings, ciclos=args.ciclos, incluir_ufs=not args.sem_ufs))


if __name__ == "__main__":
    main()
