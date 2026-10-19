"""Compara a curva reconstruida dos boletins com o que a coleta registrou.

**Sao dois relogios, e a comparacao e justamente entre eles.**

- `DT_BU_RECEBIDO`, dos dados abertos: quando o boletim CHEGOU a totalizacao.
- `totalizado_em`, da divulgacao: quando o resultado foi totalizado e
  publicado.

O primeiro e um evento da urna; o segundo, do sistema de totalizacao. A
distancia entre eles e o tempo de processamento, e nao ha razao para que
sejam iguais.

## Para que serve

Primeiro, medir o que a coleta perdeu. No 1o turno de 2026 ela comecou dois
dias depois do pleito, entao o banco tem UM snapshot nacional -- o resultado
final -- e nenhuma curva. Os boletins devolvem a curva.

Segundo, e mais importante: dar aos detectores de anomalia uma noite de
eleicao DE VERDADE para rodar. Ate aqui eles foram calibrados contra serie
sintetica, que e util para nao disparar com ruido e inutil para saber como se
comportam diante da textura real de uma apuracao.

**A serie reconstruida nao e a apuracao divulgada.** E o fluxo de chegada dos
boletins. Nenhuma tela deve apresenta-la como percentual apurado.

## Uso

    ./.venv/bin/python tools/comparar_bu.py
    ./.venv/bin/python tools/comparar_bu.py --uf rr --detectores
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from painel.analise.anomalias import analisar
from painel.analise.blocos import Bloco
from painel.db.models import BoletimMinuto, NationalResult, Snapshot
from painel.db.session import build_engine


def curva(sessao: Session, eleicao: int, turno: int, cargo: int, uf: str | None):
    """Serie por minuto, somando as UFs pedidas."""
    q = select(BoletimMinuto).where(
        BoletimMinuto.eleicao == eleicao,
        BoletimMinuto.turno == turno,
        BoletimMinuto.cargo == cargo,
    )
    if uf:
        q = q.where(BoletimMinuto.uf == uf.lower())

    por_minuto: dict = defaultdict(
        lambda: {"secoes": 0, "votos": 0, "cand": defaultdict(int)}
    )
    ufs = set()
    for linha in sessao.scalars(q):
        ufs.add(linha.uf)
        alvo = por_minuto[linha.minuto]
        alvo["secoes"] += linha.secoes
        alvo["votos"] += linha.votos_nominais
        for numero, v in (linha.por_candidato or {}).items():
            alvo["cand"][numero] += int(v)
    return dict(sorted(por_minuto.items())), sorted(ufs)


def como_blocos(serie: dict) -> list[Bloco]:
    """Cada minuto vira um bloco, para os detectores rodarem sobre ele.

    Minutos vazios sao pulados em vez de virarem bloco de zero votos, pela
    mesma razao do modulo de blocos: ausencia de lote nao e lote vazio.
    """
    blocos: list[Bloco] = []
    for i, (minuto, d) in enumerate(serie.items()):
        if d["votos"] <= 0:
            continue
        blocos.append(
            Bloco(
                snapshot_id=i,
                inicio=minuto,
                fim=minuto + timedelta(minutes=1),
                duracao_s=60.0,
                secoes=d["secoes"],
                votos=d["votos"],
                por_candidato=dict(d["cand"]),
            )
        )
    return blocos


def percentil(acumulado: list[tuple], total: int, p: float):
    alvo = total * p
    for minuto, soma in acumulado:
        if soma >= alvo:
            return minuto
    return None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--eleicao", type=int, default=6257)
    ap.add_argument("--turno", type=int, default=1)
    ap.add_argument("--cargo", type=int, default=1)
    ap.add_argument("--uf", help="restringe a uma UF; sem isto, soma as carregadas")
    ap.add_argument("--detectores", action="store_true", help="roda a analise")
    args = ap.parse_args()

    with Session(build_engine()) as sessao:
        serie, ufs = curva(sessao, args.eleicao, args.turno, args.cargo, args.uf)
        if not serie:
            print("nenhum minuto em bu_minutos — rode tools/bu_abertos.py antes")
            return 2

        total_votos = sum(d["votos"] for d in serie.values())
        total_secoes = sum(d["secoes"] for d in serie.values())
        minutos = sorted(serie)
        inicio, fim = minutos[0], minutos[-1]

        acum, soma = [], 0
        for m in minutos:
            soma += serie[m]["secoes"]
            acum.append((m, soma))

        print("=" * 68)
        print(f"CURVA RECONSTRUIDA DOS BOLETINS — {len(ufs)} UF(s): {', '.join(ufs)}")
        print("=" * 68)
        print(f"  primeiro boletim : {inicio:%d/%m %H:%M}")
        print(f"  ultimo boletim   : {fim:%d/%m %H:%M}")
        print(f"  duracao          : {(fim - inicio).total_seconds() / 3600:.1f} h")
        print(f"  secoes           : {total_secoes:,}")
        print(f"  votos nominais   : {total_votos:,}")
        print(f"  minutos com fluxo: {len(serie):,}")

        print("\n  marcos de chegada das secoes:")
        for p in (0.5, 0.9, 0.95, 0.99):
            m = percentil(acum, total_secoes, p)
            if m:
                decorrido = (m - inicio).total_seconds() / 60
                print(f"    {p:>5.0%}  {m:%H:%M}  (+{decorrido:.0f} min do primeiro)")

        pico = max(serie.items(), key=lambda kv: kv[1]["secoes"])
        print(
            f"\n  pico: {pico[1]['secoes']:,} secoes em {pico[0]:%H:%M} "
            f"({pico[1]['votos']:,} votos no minuto)"
        )

        # ── o que a coleta registrou ────────────────────────────────────
        snaps = list(
            sessao.scalars(
                select(Snapshot)
                .where(
                    Snapshot.eleicao == args.eleicao,
                    Snapshot.codigo_abrangencia == "br",
                )
                .order_by(Snapshot.totalizado_em)
            )
        )
        print("\n" + "=" * 68)
        print("O QUE A NOSSA COLETA REGISTROU, PARA COMPARAR")
        print("=" * 68)
        if not snaps:
            print("  nenhum snapshot nacional desta eleicao.")
        else:
            instantes = sorted({s.totalizado_em for s in snaps if s.totalizado_em})
            print(f"  snapshots nacionais  : {len(snaps):,}")
            print(f"  instantes distintos  : {len(instantes)}")
            if instantes:
                print(f"  primeiro totalizado  : {instantes[0]:%d/%m %H:%M:%S}")
                print(f"  ultimo totalizado    : {instantes[-1]:%d/%m %H:%M:%S}")
                atraso = (
                    instantes[0].replace(tzinfo=None) - fim
                ).total_seconds() / 3600
                print(
                    f"\n  O primeiro registro que temos e de {atraso:.1f} h DEPOIS do"
                )
                print("  ultimo boletim chegar. Nao ha curva nossa do 1o turno:")
                print("  a coleta comecou com a apuracao ja encerrada, e a")
                print("  divulgacao do TSE nao arquiva historico -- cada arquivo e")
                print("  sobrescrito com o estado atual.")
            nac = sessao.scalars(
                select(NationalResult).where(
                    NationalResult.snapshot_id == snaps[-1].id
                )
            ).first()
            if nac:
                print(f"\n  secoes totalizadas (oficial): {nac.secoes_totalizadas:,}")
                print(f"  votos validos (oficial)     : {nac.votos_validos:,}")
                if not args.uf:
                    print(
                        f"  secoes nos boletins carregados: {total_secoes:,} "
                        f"({total_secoes / max(nac.secoes_totalizadas, 1):.1%} do pais)"
                    )

        # ── detectores sobre a noite real ───────────────────────────────
        if args.detectores:
            blocos = como_blocos(serie)
            eventos = analisar(blocos)
            print("\n" + "=" * 68)
            print(f"DETECTORES SOBRE A NOITE REAL — {len(blocos)} lotes de 1 minuto")
            print("=" * 68)
            if not eventos:
                print("  nenhum achado.")
            for e in eventos[:40]:
                print(
                    f"  [{e.classe.value:<19}] {e.instante:%H:%M} {e.tipo}\n"
                    f"      {e.explicacao}"
                )
            if len(eventos) > 40:
                print(f"  ... e mais {len(eventos) - 40}")
            print(
                "\n  Lembrete: achado nao e irregularidade. Esta serie e o fluxo"
                "\n  de CHEGADA dos boletins, e ele varia por motivo logistico --"
                "\n  transmissao, fuso, tamanho do municipio."
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
