"""Roda a bateria contra dado inserido e grava a execucao.

Hipotese sob teste: boletins fabricados durante a pausa de transmissao e
injetados com carimbo de hora anterior.

## Uso

    ./.venv/bin/python tools/auditoria_insercao.py --eleicao 6258 --turno 2 \
        --controle 6257

Sem `--controle` a comparacao entre turnos nao acontece, e o degrau de cada
UF fica sem a referencia que separa "esta UF transmite assim" de "esta UF
transmitiu assim desta vez".
"""
from __future__ import annotations

import argparse
import json
import logging
import time
from pathlib import Path

from painel.api import queries
from painel.db.session import session_scope

logger = logging.getLogger("auditoria_insercao")


def pct(v: float, casas: int = 2) -> str:
    return f"{v * 100:.{casas}f}%"


def pp(v: float) -> str:
    return f"{v * 100:+.2f} pp"


def imprimir(d: dict) -> None:
    if not d.get("disponivel"):
        print("Sem secoes carregadas para este pleito.")
        return

    print(f"{d['secoes']:,} secoes | alvo {d['alvo']} | {d['versao']}"
          .replace(",", "."))

    print()
    print("1. IMPOSSIBILIDADES DE TEMPO")
    print("-" * 60)
    if not d["impossibilidades"]:
        print("   Nenhuma.")
    for i in d["impossibilidades"]:
        print(f"   {i['tipo']}")
        print(f"      {i['secoes']:,} secoes, {i['votos']:,} votos".replace(",", "."))
        print(f"      {i['explicacao']}")
        print(f"      concentracao: {i['pior']}")
        print(f"      por UF: {i['por_uf']}")

    print()
    print("2. TEXTURA DOS CARIMBOS")
    print("-" * 60)
    for t in d["texturas"]:
        print(f"   {t['campo']}")
        print(f"      qui-quadrado {t['qui_quadrado']:>8}   "
              f"maior desvio {t['maior_desvio']:.3f} pp")
        print(f"      segundo zero {pct(t['segundo_zero'], 2)} "
              f"(esperado 1,67%)   instantes distintos {t['distintos']:,}"
              .replace(",", "."))
        print(f"      maior simultaneidade: {t['maior_simultaneidade']:,} secoes "
              "no mesmo segundo".replace(",", "."))
        print(f"      {t['leitura']}")

    print()
    print("3. CURVA NACIONAL DA FILA DE CHEGADA")
    print("-" * 60)
    print("   fatia  de        ate         secoes        votos    alvo")
    for f in d["curva_nacional"]:
        print(f"    {f['ordem']:>3}   {f['de'][11:19]}  {f['ate'][11:19]}  "
              f"{f['secoes']:>8,}  {f['votos']:>11,}  {pct(f['fatia_alvo'])}"
              .replace(",", "."))
    print()
    print(f"   amplitude da curva      {pp(d['amplitude_nacional'])}")
    print(f"   maior salto entre fatias {pp(d['maior_degrau_nacional'])}")
    print("   maiores saltos:")
    for s in d["degraus_nacionais"][:5]:
        print(f"      fatia {s['entre']-1} -> {s['entre']}  {pp(s['salto'])}  "
              f"em {s['instante'][11:19]}")

    print()
    print("4. DEGRAU DENTRO DE CADA UF")
    print("-" * 60)
    tem_controle = any(u["degrau_controle"] is not None for u in d["por_uf"])
    cab = "   UF    secoes   amplitude   degrau"
    print(cab + ("   controle   excesso" if tem_controle else ""))
    for u in d["por_uf"]:
        linha = (f"   {u['uf']:4s} {u['secoes']:>8,}   {pp(u['amplitude']):>9}  "
                 f"{pp(u['maior_degrau']):>8}").replace(",", ".")
        if tem_controle and u["degrau_controle"] is not None:
            linha += f"   {pp(u['degrau_controle']):>8}  {pp(u['excesso']):>8}"
        print(linha)

    print()
    print(f"   UFs marcadas: {len(d['degraus_marcados'])}")
    for m in d["degraus_marcados"]:
        print(f"      {m['uf']}  z{m['escore']:>6.1f}  {m['classe']}  "
              f"salto {pp(m['salto'])} na fatia {m['entre']} "
              f"({m['instante'][11:19]}, {m['votos_depois']:,} votos)"
              .replace(",", "."))

    print()
    print(f"LEITURA: {d['leitura']}")


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--eleicao", type=int, required=True)
    p.add_argument("--turno", type=int, required=True)
    p.add_argument("--cargo", type=int, default=1)
    p.add_argument("--alvo", default=None)
    p.add_argument("--controle", type=int, default=None)
    p.add_argument("--turno-controle", type=int, default=1)
    p.add_argument("--json", type=Path, default=None)
    p.add_argument("--sem-gravar", action="store_true")
    args = p.parse_args()

    with session_scope() as sessao:
        comeco = time.monotonic()
        d = queries.insercao_do_pleito(
            sessao, args.eleicao, args.turno, args.cargo, args.alvo,
            eleicao_controle=args.controle,
            turno_controle=args.turno_controle,
        )
        gasto = time.monotonic() - comeco
        if not args.sem_gravar and d.get("disponivel"):
            queries.gravar_analise(
                sessao, "insercao", args.eleicao, args.turno, args.cargo, d,
                parametros={
                    "alvo": args.alvo,
                    "eleicao_controle": args.controle,
                    "turno_controle": args.turno_controle,
                },
                segundos=round(gasto, 2),
            )
        logger.info("insercao: %.1fs", gasto)

    imprimir(d)
    if args.json:
        args.json.write_text(json.dumps(d, indent=2, default=str), encoding="utf-8")
        print(f"\nbruto em {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
