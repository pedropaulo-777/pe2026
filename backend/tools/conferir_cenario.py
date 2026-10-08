"""Imprime a trajetoria sintetica do ensaio, sem subir servidor.

Serve para olhar o cenario antes de coloca-lo no ar: se o nacional oscila, se
as UFs chegam em ordens diferentes, se algo retrocede e se o fim bate com o
resultado real.

    ./.venv/bin/python tools/conferir_cenario.py --payloads ~/pe2026/var/raw/oficial/6257
"""
from __future__ import annotations

import argparse
import json
import sys
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from painel.ensaio.cenario import avanco_da_uf, expoente_do_candidato  # noqa: E402
from painel.ensaio.progressao import progredir  # noqa: E402

PRINCIPAIS = ("13", "22")


def candidatos(corpo: dict) -> dict[str, int]:
    return {
        str(c.get("n") or ""): int(c.get("vap") or 0)
        for carg in corpo.get("carg") or []
        for agr in carg.get("agr") or []
        for par in agr.get("par") or []
        for c in par.get("cand") or []
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--payloads", type=Path, required=True)
    ap.add_argument("--passos", type=int, default=40)
    args = ap.parse_args()

    # Mesma leitura de nome que o servidor de ensaio faz: {uf}-{tipo}-...
    finais: dict[str, dict] = {}
    for arquivo in sorted(args.payloads.rglob("*.json")):
        partes = arquivo.name.split("-")
        if len(partes) < 2 or partes[1] != "u":
            continue
        finais[partes[0]] = json.loads(arquivo.read_text(encoding="utf-8"))

    ufs = sorted(u for u in finais if u != "br")
    secoes = {u: int((finais[u].get("s") or {}).get("ts") or 0) for u in ufs}
    maior = max(secoes.values(), default=1) or 1
    porte = {u: secoes[u] / maior for u in ufs}

    print(f"{len(ufs)} UFs | maior {maior} secoes")
    print(f"{'f':>5} {'apur%':>7} {'13':>12} {'22':>12} {'13%':>7} {'22%':>7} {'dif p.p.':>9} {'ufs>0':>6}")

    anterior = {"13": 0, "22": 0}
    quedas = 0
    serie: list[tuple[float, float]] = []

    for i in range(args.passos + 1):
        f = Decimal(i) / Decimal(args.passos)
        soma = {"13": 0, "22": 0}
        secoes_tot = 0
        validos = 0
        ativas = 0
        for uf in ufs:
            p = avanco_da_uf(uf, porte[uf], f)
            if p > 0:
                ativas += 1
            corpo = progredir(
                finais[uf],
                p,
                curvas={
                    n: expoente_do_candidato(uf, n)
                    for n in candidatos(finais[uf])
                },
            )
            c = candidatos(corpo)
            for n in PRINCIPAIS:
                soma[n] += c.get(n, 0)
            secoes_tot += int(corpo["s"]["st"])
            validos += int(corpo["v"]["vvc"])

        for n in PRINCIPAIS:
            if soma[n] < anterior[n]:
                quedas += 1
        anterior = dict(soma)

        p13 = soma["13"] / validos * 100 if validos else 0
        p22 = soma["22"] / validos * 100 if validos else 0
        apur = secoes_tot / sum(secoes.values()) * 100
        serie.append((apur, p13 - p22))
        print(
            f"{float(f):5.2f} {apur:7.2f} {soma['13']:12,} {soma['22']:12,} "
            f"{p13:7.2f} {p22:7.2f} {p13 - p22:9.2f} {ativas:6d}"
        )

    difs = [d for _, d in serie if abs(d) > 0]
    print()
    print(f"quedas de voto (tem de ser 0): {quedas}")
    if difs:
        print(f"diferenca 13-22: min {min(difs):+.2f} p.p. | max {max(difs):+.2f} p.p. | amplitude {max(difs) - min(difs):.2f} p.p.")
    viradas = sum(1 for a, b in zip(difs, difs[1:]) if (a > 0) != (b > 0))
    print(f"viradas de lideranca: {viradas}")

    final_soma = {n: sum(candidatos(finais[u]).get(n, 0) for u in ufs) for n in PRINCIPAIS}
    final_br = candidatos(finais.get("br", {}))
    print()
    print("conferencia em f=1:")
    for n in PRINCIPAIS:
        print(f"  {n}: soma das UFs {final_soma[n]:,} | nacional oficial {final_br.get(n, 0):,} | bate: {final_soma[n] == final_br.get(n, 0)}")


if __name__ == "__main__":
    main()
