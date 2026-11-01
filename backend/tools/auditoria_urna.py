"""Roda a bateria de urna sobre um pleito e imprime o relatorio.

Mesma consulta que o endpoint `/analise/urna` serve a tela, chamada da linha
de comando. Existe porque o relatorio inteiro cabe no terminal e porque a
auditoria precisa poder ser refeita sem servidor no ar -- reprodutibilidade e
requisito do projeto, nao conveniencia.

## Uso

    ./.venv/bin/python tools/auditoria_urna.py --eleicao 6258 --turno 2
    ./.venv/bin/python tools/auditoria_urna.py --eleicao 6257 --turno 1
    ./.venv/bin/python tools/auditoria_urna.py --eleicao 6258 --turno 2 \
        --anterior 6257
    ./.venv/bin/python tools/auditoria_urna.py --eleicao 6258 --turno 2 \
        --janela "2026-10-25 19:00" "2026-10-25 21:00"

Sem `--janela`, a propria serie de chegada aponta uma: o maior silencio da
transmissao, comparando o lote que voltou DEPOIS dele com todo o resto.
"""
from __future__ import annotations

import argparse
import json
import logging
import sys
import time
from datetime import datetime
from pathlib import Path

from painel.api import queries
from painel.db.session import session_scope

LARGURA = 78
logger = logging.getLogger("auditoria_urna")


def titulo(texto: str) -> None:
    print()
    print(texto.upper())
    print("-" * min(len(texto), LARGURA))


def pct(v: float, casas: int = 2) -> str:
    return f"{v * 100:.{casas}f}%"


def pp(v: float) -> str:
    return f"{v * 100:+.2f} pp"


def imprimir(d: dict) -> None:
    if not d.get("secoes"):
        print("Nenhuma secao carregada para este pleito.")
        return

    print(
        f"{d['secoes']:,} secoes | {len(d['ufs'])} UFs | referencia "
        f"{d['referencia']} | {d['versao']}".replace(",", ".")
    )

    c = d["censo"]
    titulo("1. censo: por onde o voto entrou")
    for nome, n in sorted(c["por_tipo"].items(), key=lambda p: -p[1]):
        comp = c["comparecimento_por_tipo"].get(nome, 0)
        print(f"  {nome:34s} {n:>9,} secoes   {comp:>12,} presentes".replace(",", "."))
    print(f"  {'fora da urna apurada':34s} {c['fora_do_ordinario']:>9,}".replace(",", "."))
    print(f"  {'com junta apuradora':34s} {c['com_junta']:>9,}".replace(",", "."))
    print(f"  {'com secao agregada':34s} {c['com_agregadas']:>9,}".replace(",", "."))
    print(f"  {'sem metadado de urna':34s} {c['sem_metadado']:>9,}".replace(",", "."))

    e = d["equipamento"]
    titulo("2. equipamento")
    print(f"  numeros de urna distintos   {e['urnas_distintas']:,}".replace(",", "."))
    print(f"  urna em mais de uma secao   {len(e['repetidas'])}")
    for r in e["repetidas"][:10]:
        print(f"      {r['urna']}  ->  {', '.join(r['secoes'])}")
    print(f"  lotes de flashcard          {e['lotes_de_flashcard']:,}".replace(",", "."))
    print(f"  carga na vespera            {e['carga_na_vespera']:,}".replace(",", "."))
    print(f"  carga no dia do pleito      {len(e['carga_tardia'])}"
          f"   (pleito {(d.get('pleito') or '')[:10]})")
    print(f"  secoes sem urna eletronica  {e['sem_urna_eletronica']}")
    for a in e["carga_tardia"][:10]:
        print(f"      {a['uf']} {a['municipio']} z{a['zona']} s{a['secao']}: {a['detalhe']}")

    b = d["biometria"]
    titulo("3. biometria: eleitor com cadastro nao habilitado por ela")
    print(f"  secoes utilizaveis          {b['secoes']:,}".replace(",", "."))
    print(f"  taxa sobre os presentes     {pct(b['taxa'])}")
    print(f"  correlacao com o voto       {b['correlacao']:+.4f}")
    print(f"  decil 10 menos decil 1      {pp(b['amplitude_entre_decis'])}")
    print()
    print("  decil    faixa da taxa        secoes      presentes   voto da referencia")
    for x in b["decis"]:
        print(
            f"   {x['ordem']:>3}   {pct(x['taxa_minima'], 1):>6} a {pct(x['taxa_maxima'], 1):>6}"
            f"   {x['secoes']:>9,}   {x['comparecimento']:>12,}   {pct(x['fatia_vencedor']):>8}".replace(",", ".")
        )
    print()
    print(f"  secoes com biometria > comparecimento: "
          f"{sum(u['impossiveis'] for u in b['por_uf'])}")
    print(f"  secoes acima da curva do proprio municipio: "
          f"{sum(u['discrepantes'] for u in b['por_uf']):,}".replace(",", "."))
    for a in b["discrepantes"][:10]:
        print(f"      z{a['escore']:>6.1f}  {a['uf']} {a['municipio']} "
              f"z{a['zona']} s{a['secao']}: {a['detalhe']}")

    cr = d["cronologia"]
    titulo("4. cronologia, cada UF contra ela mesma")
    print("  UF      secoes   encerra   emissao   transmissao   fora da curva")
    por_uf_bio = {u["uf"]: u for u in b["por_uf"]}
    for x in sorted(cr["por_uf"], key=lambda y: y["uf"]):
        h = int(x["encerramento_mediano"] // 60), int(x["encerramento_mediano"] % 60)
        disc = por_uf_bio.get(x["uf"], {}).get("discrepantes", 0)
        print(
            f"  {x['uf']:4s} {x['secoes']:>9,}   {h[0]:02d}h{h[1]:02d}"
            f"   {x['emissao_mediana']:>6.0f}min   {x['transmissao_mediana'] / 60:>8.1f}h"
            f"   {disc:>9,}".replace(",", ".")
        )
    print()
    for nome, chave in (
        ("encerramento fora da curva", "encerramento_tardio"),
        ("emissao lenta", "emissao_lenta"),
        ("transmissao lenta", "transmissao_lenta"),
    ):
        print(f"  {nome:30s} {len(cr[chave]):>6}")
        for a in cr[chave][:5]:
            print(f"      z{a['escore']:>6.1f}  {a['uf']} {a['municipio']} "
                  f"z{a['zona']} s{a['secao']}: {a['detalhe']}")

    serie = cr["chegada"]
    if serie:
        pico = max(x["secoes"] for x in serie)
        print()
        print(f"  chegada: {serie[0]['instante']} -> {serie[-1]['instante']}")
        print(f"  pico de {pico:,} secoes numa caixa de dez minutos".replace(",", "."))

    j = d.get("janela")
    titulo("5. janela: o lote que chegou depois da maior pausa")
    if not j:
        print("  Nenhuma pausa de transmissao acima de vinte minutos.")
    else:
        dentro, fora = j["dentro"], j["fora"]
        total = dentro["secoes"] + fora["secoes"]
        print(f"  intervalo        {j['inicio']}  ->  {j['fim']}")
        print(f"  dentro           {dentro['secoes']:,} secoes "
              f"({dentro['secoes'] / total * 100:.2f}% do total), "
              f"{dentro['comparecimento']:,} presentes".replace(",", "."))
        print(f"  voto dentro      {pct(j['fatia_dentro'])}")
        print(f"  voto fora        {pct(j['fatia_fora'])}")
        print(f"  diferenca        {pp(j['fatia_dentro'] - j['fatia_fora'])}")


def imprimir_pareado(d: dict) -> None:
    titulo("6. biometria pareada: a mesma secao nos dois turnos")
    if not d.get("disponivel"):
        print(f"  Indisponivel: {d.get('motivo', 'sem pares')}.")
        return
    print(f"  pares formados              {d['pares']:,}".replace(",", "."))
    print(f"  utilizaveis                 {d['utilizaveis']:,}".replace(",", "."))
    print(f"  secoes sem par no 1o turno  {d['secoes_sem_par']:,}".replace(",", "."))
    print(f"  secoes sem biometria        {d['secoes_sem_biometria']:,}".replace(",", "."))
    print(f"  taxa 1o turno               {pct(d['taxa_1'])}")
    print(f"  taxa 2o turno               {pct(d['taxa_2'])}")
    print(f"  variacao mediana da taxa    {pp(d['delta_taxa_mediano'])}")
    print(f"  deslocamento mediano        {pp(d['delta_fatia_mediano'])}  "
          f"(fatia de {d['alvo']} entre os finalistas)")
    print(f"  correlacao entre as duas    {d['correlacao']:+.4f}")
    print(f"  decil 10 menos decil 1      {pp(d['amplitude_entre_decis'])}")
    print()
    print("  decil   variacao da taxa        secoes          votos   deslocamento")
    for x in d["decis"]:
        print(
            f"   {x['ordem']:>3}   {pp(x['delta_taxa_minimo']):>9} a "
            f"{pp(x['delta_taxa_maximo']):>9}   {x['secoes']:>8,}   "
            f"{x['votos']:>12,}   {pp(x['delta_fatia']):>9}".replace(",", ".")
        )
    print()
    print(f"  secoes com as DUAS grandezas subindo fora da curva: "
          f"{d['discrepantes_total']:,}".replace(",", "."))
    for a in d["discrepantes"][:10]:
        print(f"      z{a['escore']:>6.1f}  {a['uf']} {a['municipio']} "
              f"z{a['zona']} s{a['secao']}: {a['detalhe']}")
    print()
    print(f"  LEITURA: {d['leitura']}")


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--eleicao", type=int, required=True)
    p.add_argument("--turno", type=int, required=True)
    p.add_argument("--cargo", type=int, default=1)
    p.add_argument("--numero", default=None)
    p.add_argument(
        "--anterior", type=int, default=None,
        help="eleicao do turno anterior; liga a bateria pareada",
    )
    p.add_argument("--turno-anterior", type=int, default=1)
    p.add_argument(
        "--janela", nargs=2, metavar=("INICIO", "FIM"), default=None,
        help="instantes no formato 'AAAA-MM-DD HH:MM'",
    )
    p.add_argument("--json", type=Path, default=None, help="grava o bruto aqui")
    p.add_argument(
        "--sem-gravar", action="store_true",
        help="nao registra em analise_runs; a tela continua com o registro antigo",
    )
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    args = p.parse_args()

    janela = (
        [datetime.fromisoformat(x) for x in args.janela] if args.janela else [None, None]
    )

    with session_scope() as sessao:
        comeco = time.monotonic()
        d = queries.urna_do_pleito(
            sessao, args.eleicao, args.turno, args.cargo, args.numero,
            janela_inicio=janela[0], janela_fim=janela[1],
        )
        gasto = time.monotonic() - comeco
        if not args.sem_gravar and not args.janela:
            queries.gravar_analise(
                sessao, "urna", args.eleicao, args.turno, args.cargo, d,
                parametros={"numero": args.numero}, segundos=round(gasto, 2),
            )
        logger.info("urna: %.1fs", gasto)

        par = None
        if args.anterior:
            comeco = time.monotonic()
            par = queries.urna_pareada(
                sessao, args.cargo, args.eleicao, args.turno,
                args.anterior, args.turno_anterior,
            )
            gasto = time.monotonic() - comeco
            if not args.sem_gravar:
                queries.gravar_analise(
                    sessao, "urna_pareada", args.eleicao, args.turno,
                    args.cargo, par,
                    parametros={
                        "eleicao_anterior": args.anterior,
                        "turno_anterior": args.turno_anterior,
                    },
                    segundos=round(gasto, 2),
                )
            logger.info("pareado: %.1fs", gasto)

    imprimir(d)
    if par is not None:
        imprimir_pareado(par)
    if args.json:
        args.json.write_text(
            json.dumps({"pleito": d, "pareado": par}, indent=2, default=str),
            encoding="utf-8",
        )
        print(f"\nbruto em {args.json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
