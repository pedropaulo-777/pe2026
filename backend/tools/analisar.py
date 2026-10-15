"""Roda a camada de analise sobre payloads do TSE e imprime um relatorio.

**So leitura.** Nao escreve no banco, nao toca em servico e nao faz requisicao
a lugar nenhum: le arquivos ja coletados e imprime. Pode ser rodado durante a
apuracao sem risco.

Enquanto `/analise/*` nao existe na API, esta e a forma de ver o que a camada
diz. Uso:

    ./.venv/bin/python tools/analisar.py --payloads /home/pp/pe2026/var/raw/oficial/6257

Opcoes uteis:

    --so-problemas    omite o que conferiu, mostra so o que desviou
    --benford         inclui a analise de digitos (ver as ressalvas no modulo)
    --uf sp           restringe a uma abrangencia

O codigo de saida e 1 quando ha alguma conferencia GRAVE, para encadear em
script de verificacao.
"""
from __future__ import annotations

import argparse
import json
import sys
from decimal import Decimal, InvalidOperation
from pathlib import Path

from painel.analise.benford import analisar as benford
from painel.analise.consistencia import (
    Candidato,
    Conferencia,
    Severidade,
    Totais,
    conferir_soma_das_ufs,
    conferir_totais,
)

CORES = {
    Severidade.OK: "\033[32m",
    Severidade.ATENCAO: "\033[33m",
    Severidade.GRAVE: "\033[31m",
}
RESET = "\033[0m"


def _int(corpo: dict, grupo: str, chave: str) -> int:
    try:
        return int((corpo.get(grupo) or {}).get(chave) or 0)
    except (TypeError, ValueError):
        return 0


def _dec(valor) -> Decimal:
    """Decimal do TSE: virgula decimal, e campo ausente vale zero."""
    try:
        return Decimal(str(valor or "0").replace(",", "."))
    except InvalidOperation:
        return Decimal(0)


def totais_de(corpo: dict) -> Totais:
    return Totais(
        secoes_totais=_int(corpo, "s", "ts"),
        secoes_totalizadas=_int(corpo, "s", "st"),
        secoes_nao_totalizadas=_int(corpo, "s", "snt"),
        pct_secoes_totalizadas=_dec((corpo.get("s") or {}).get("pst")),
        eleitorado=_int(corpo, "e", "te"),
        comparecimento=_int(corpo, "e", "c"),
        abstencao=_int(corpo, "e", "a"),
        eleitorado_instalado=_int(corpo, "e", "esi") or None,
        eleitorado_nao_instalado=_int(corpo, "e", "esni"),
        total_votos=_int(corpo, "v", "tv"),
        votos_validos=_int(corpo, "v", "vv"),
        votos_brancos=_int(corpo, "v", "vb"),
        votos_nulos=_int(corpo, "v", "tvn"),
    )


def candidatos_de(corpo: dict) -> list[Candidato]:
    return [
        Candidato(
            numero=str(c.get("n") or ""),
            votos=int(c.get("vap") or 0),
            percentual=_dec(c.get("pvap")),
        )
        for carg in corpo.get("carg") or []
        for agr in carg.get("agr") or []
        for par in agr.get("par") or []
        for c in par.get("cand") or []
    ]


def carregar(diretorio: Path) -> dict[str, dict]:
    """Ultimo payload de cada abrangencia encontrado na arvore.

    `sorted` garante que, havendo varias coletas, fique a mais recente pelo
    nome do arquivo -- que carrega o horario de geracao.
    """
    encontrados: dict[str, dict] = {}
    for arquivo in sorted(diretorio.rglob("*.json")):
        partes = arquivo.name.split("-")
        if len(partes) < 2 or partes[1] != "u":
            continue
        try:
            encontrados[partes[0]] = json.loads(arquivo.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            print(f"  ! payload ilegivel, ignorado: {arquivo.name}", file=sys.stderr)
    return encontrados


def imprimir(conferencias: list[Conferencia], so_problemas: bool, recuo: str = "    "):
    for c in conferencias:
        if so_problemas and c.severidade is Severidade.OK:
            continue
        cor = CORES[c.severidade]
        print(f"{recuo}{cor}[{c.severidade.value:7}]{RESET} {c.tipo}: {c.explicacao}")


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--payloads",
        type=Path,
        required=True,
        help="diretorio com os JSON coletados (procura recursivamente)",
    )
    p.add_argument("--uf", help="restringe a uma abrangencia, ex.: sp")
    p.add_argument("--so-problemas", action="store_true")
    p.add_argument(
        "--benford",
        action="store_true",
        help="inclui a analise de digitos; leia as ressalvas em analise/benford.py",
    )
    args = p.parse_args()

    payloads = carregar(args.payloads.expanduser())
    if not payloads:
        print(f"nenhum payload em {args.payloads}", file=sys.stderr)
        return 2

    nacional = payloads.pop("br", None)
    if args.uf:
        payloads = {k: v for k, v in payloads.items() if k == args.uf.lower()}
        if args.uf.lower() == "br":
            payloads, nacional = {}, nacional

    graves = 0
    print(f"\n=== CONSISTENCIA INTERNA — {len(payloads)} UF(s) ===\n")
    for sigla, corpo in sorted(payloads.items()):
        cs = conferir_totais(totais_de(corpo), candidatos_de(corpo))
        ruins = [c for c in cs if c.severidade is not Severidade.OK]
        graves += sum(1 for c in cs if c.severidade is Severidade.GRAVE)
        if ruins or not args.so_problemas:
            print(f"  {sigla.upper()}")
            imprimir(cs, args.so_problemas)

    if nacional:
        print("\n=== NACIONAL ===\n")
        cs = conferir_totais(totais_de(nacional), candidatos_de(nacional))
        graves += sum(1 for c in cs if c.severidade is Severidade.GRAVE)
        imprimir(cs, args.so_problemas)

        if payloads:
            print("\n=== SOMA DAS UFs x NACIONAL ===\n")
            cs = conferir_soma_das_ufs(
                totais_de(nacional),
                {k: totais_de(v) for k, v in payloads.items()},
            )
            graves += sum(1 for c in cs if c.severidade is Severidade.GRAVE)
            imprimir(cs, args.so_problemas)

    if args.benford:
        print("\n=== BENFORD ===")
        print(
            "  Leia antes: em contagem de votos este teste acusa desvio em\n"
            "  eleicao limpa. Nao e evidencia de irregularidade.\n"
        )
        valores = [
            c.votos
            for corpo in payloads.values()
            for c in candidatos_de(corpo)
            if c.votos > 0
        ]
        for digito in (1, 2):
            r = benford(valores, digito=digito)
            cor = (
                CORES[Severidade.OK]
                if r.classificacao.value == "NORMAL"
                else CORES[Severidade.ATENCAO]
            )
            mad = f"{r.mad:.4f}" if r.mad is not None else "--"
            print(f"  digito {digito}: {cor}{r.classificacao.value}{RESET}  MAD {mad}")
            print(f"    {r.explicacao}")

    print(f"\n{'-' * 60}")
    print(f"conferencias GRAVES: {graves}")
    return 1 if graves else 0


if __name__ == "__main__":
    raise SystemExit(main())
