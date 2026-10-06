"""Materializacao de snapshots a partir do dado bruto.

Camada 2 do fluxo: dado -> **processamento** -> analise -> apresentacao.

Nada aqui classifica comportamento como normal ou anomalo. O processamento
apenas registra fatos e divergencias mecanicas; interpretacao estatistica
pertence a `painel.analysis` e opera sobre os snapshots ja gravados.
"""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from painel.db.models import (
    CandidateResult,
    NationalResult,
    RawResult,
    Snapshot,
    StateResult,
)
from painel.processing.parsers.ea20 import PARSER_VERSION, Ea20, parse_ea20

PROCESSOR_VERSION = f"snapshots/1.0.0+{PARSER_VERSION}"


class PayloadDesatualizado(ValueError):
    """Payload mais antigo que o ultimo ja gravado para a mesma abrangencia.

    Secao 18 da especificacao: uma resposta nao pode substituir uma mais nova.
    """


@dataclass(frozen=True)
class ResultadoMaterializacao:
    snapshot: Snapshot
    divergencias: list[str]
    criado: bool


def _ultimo_snapshot(session: Session, ea20: Ea20) -> Snapshot | None:
    return session.scalars(
        select(Snapshot)
        .where(
            Snapshot.eleicao == ea20.eleicao,
            Snapshot.cargo == ea20.cargo,
            Snapshot.codigo_abrangencia == ea20.codigo_abrangencia,
        )
        .order_by(Snapshot.totalizado_em.desc().nullslast(), Snapshot.id.desc())
        .limit(1)
    ).first()


def _totais_anteriores(session: Session, snapshot: Snapshot) -> dict | None:
    """Le os totais materializados de um snapshot, nacional ou estadual."""
    linha = session.scalars(
        select(NationalResult).where(NationalResult.snapshot_id == snapshot.id)
    ).first()
    if linha is None:
        linha = session.scalars(
            select(StateResult).where(StateResult.snapshot_id == snapshot.id)
        ).first()
    if linha is None:
        return None
    return {
        "secoes_totalizadas": linha.secoes_totalizadas,
        "votos_validos": linha.votos_validos,
    }


def _divergencias_temporais(
    session: Session, anterior: Snapshot | None, ea20: Ea20
) -> list[str]:
    """Compara com o snapshot anterior da mesma abrangencia e descreve retrocessos.

    Retrocesso de totalizacao e legitimo (retificacao, recontagem, urna com
    defeito). Registramos como fato para a analise avaliar; nao e anomalia
    por si. Ja um payload mais antigo que o ultimo gravado e recusado: nunca
    substituir dado novo por dado velho.
    """
    if anterior is None:
        return []

    if (
        anterior.totalizado_em is not None
        and ea20.totalizado_em is not None
        and ea20.totalizado_em < anterior.totalizado_em
    ):
        raise PayloadDesatualizado(
            f"payload totalizado em {ea20.totalizado_em} e anterior ao ultimo "
            f"snapshot ({anterior.totalizado_em})"
        )

    fora: list[str] = []
    totais = _totais_anteriores(session, anterior)
    if totais is not None:
        if ea20.secoes_totalizadas < totais["secoes_totalizadas"]:
            fora.append(
                f"secoes totalizadas retrocederam de "
                f"{totais['secoes_totalizadas']} para {ea20.secoes_totalizadas}"
            )
        if ea20.votos_validos < totais["votos_validos"]:
            fora.append(
                f"votos validos retrocederam de {totais['votos_validos']} "
                f"para {ea20.votos_validos}"
            )
    return fora


def materializar(
    session: Session, bruto: RawResult, *, marcar_processado: bool = True
) -> ResultadoMaterializacao:
    """Transforma um `RawResult` EA20 em snapshot e tabelas derivadas."""
    ea20 = parse_ea20(bruto.payload)

    divergencias = ea20.validar_consistencia()
    anterior = _ultimo_snapshot(session, ea20)
    divergencias += _divergencias_temporais(session, anterior, ea20)

    existente = session.scalars(
        select(Snapshot).where(
            Snapshot.eleicao == ea20.eleicao,
            Snapshot.cargo == ea20.cargo,
            Snapshot.codigo_abrangencia == ea20.codigo_abrangencia,
            Snapshot.payload_sha256 == bruto.payload_sha256,
        )
    ).first()
    if existente is not None:
        return ResultadoMaterializacao(existente, divergencias, criado=False)

    snapshot = Snapshot(
        raw_result_id=bruto.id,
        source=bruto.source,
        ambiente=bruto.ambiente,
        eleicao=ea20.eleicao,
        turno=ea20.turno,
        cargo=ea20.cargo,
        tipo_abrangencia=ea20.tipo_abrangencia,
        codigo_abrangencia=ea20.codigo_abrangencia,
        idg=ea20.idg,
        gerado_em=ea20.gerado_em,
        totalizado_em=ea20.totalizado_em,
        final=ea20.final,
        payload_sha256=bruto.payload_sha256,
        processor_version=PROCESSOR_VERSION,
        inconsistencias=divergencias or None,
    )
    session.add(snapshot)
    session.flush()

    totais = dict(
        secoes_totais=ea20.secoes_totais,
        secoes_totalizadas=ea20.secoes_totalizadas,
        secoes_nao_totalizadas=ea20.secoes_nao_totalizadas,
        pct_secoes_totalizadas=ea20.pct_secoes_totalizadas,
        eleitorado=ea20.eleitorado,
        comparecimento=ea20.comparecimento,
        abstencao=ea20.abstencao,
        total_votos=ea20.total_votos,
        votos_validos=ea20.votos_validos,
        votos_brancos=ea20.votos_brancos,
        votos_nulos=ea20.votos_nulos,
    )

    if ea20.tipo_abrangencia == "br":
        session.add(NationalResult(snapshot_id=snapshot.id, **totais))
    else:
        session.add(
            StateResult(
                snapshot_id=snapshot.id,
                uf=ea20.codigo_abrangencia.upper()[:2],
                **totais,
            )
        )

    for cand in ea20.candidatos:
        session.add(
            CandidateResult(
                snapshot_id=snapshot.id,
                numero=cand.numero,
                nome=cand.nome,
                sq_candidato=cand.sq_candidato or None,
                partido=cand.partido or None,
                votos=cand.votos,
                percentual=cand.percentual,
                situacao=cand.situacao or None,
                eleito=cand.eleito,
            )
        )

    if marcar_processado:
        bruto.processed = True
        bruto.processor_version = PROCESSOR_VERSION

    session.flush()
    return ResultadoMaterializacao(snapshot, divergencias, criado=True)
