"""Carrega a correspondencia ESPERADA de cada secao, do pacote CESP.

## Por que este conjunto importa mais que o tamanho dele sugere

Tudo o que a auditoria fazia ate aqui comparava dado do TSE com dado do TSE
depois do pleito. A correspondencia esperada e publicada **antes** da votacao
e diz, para cada secao, qual urna, com qual carga e carregada por qual midia
deveria atende-la. O boletim, depois, diz o que de fato aconteceu.

Comparar os dois nao e circular. E o unico cruzamento disponivel entre um
documento de antes e um de depois.

## A cadeia de custodia que ele revela

    maquina de geracao (nome + serie do TPM)
      -> flash card (serie)
        -> carga (codigo do GEDAI)
          -> urna (serie)
            -> resultado da secao

Cada elo e um ponto onde um ataque teria de passar, e cada elo tem
identificador no dado. Anomalia que se concentre num elo -- todas as secoes
de uma maquina, ou de um flash card -- e achado de outra natureza que
anomalia espalhada.

## Uso

    ./.venv/bin/python tools/coletor_correspondencias.py --turno 2 --todas
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import logging
import re
import urllib.request
import zipfile
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from sqlalchemy.dialects.postgresql import insert

from painel.db.models import CorrespondenciaEsperada
from painel.db.session import session_scope

logger = logging.getLogger("coletor_correspondencias")

CKAN = "https://dadosabertos.tse.jus.br/api/3/action/package_show?id="
PACOTE = "resultados-2026-correspondencias-esperadas-e-efetivadas-{turno}-turno"

#: 21 colunas por secao, 19 por urna de contingencia. Aqui so a de secao.
PREFIXO_SECAO = "csec_"

LOTE = 2_000


def _limpo(v: str) -> str:
    """Normaliza codigo: o CESP vem sem pontos, o boletim vem com."""
    return (v or "").replace(".", "").replace("-", "").strip()


def _instante(valor: str) -> datetime | None:
    valor = (valor or "").strip()
    if not valor or valor == "#NULO#":
        return None
    try:
        return datetime.strptime(valor[:19], "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None


def descobrir(turno: int) -> dict[str, str]:
    """Ultimo carimbo publicado de cada UF.

    O portal publica a mesma UF varias vezes -- RR teve tres no 2o turno --
    porque a lista e regerada quando alguma correspondencia muda. Interessa a
    ultima, e o carimbo ordena cronologicamente por construcao.
    """
    with urllib.request.urlopen(CKAN + PACOTE.format(turno=turno), timeout=120) as r:
        pacote = json.load(r)

    por_uf: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for recurso in pacote["result"]["resources"]:
        url = recurso.get("url") or ""
        m = re.search(rf"CESP_{turno}t_([A-Z]{{2}})_(\d{{12}})\.zip$", url)
        if m:
            por_uf[m.group(1)].append((m.group(2), url))
    return {uf: max(v)[1] for uf, v in por_uf.items()}


def ler(caminho: Path, turno: int):
    """Gera uma linha por secao esperada, lendo de dentro do zip."""
    with zipfile.ZipFile(caminho) as z:
        nome = next(
            i.filename for i in z.infolist()
            if i.filename.startswith(PREFIXO_SECAO) and i.filename.endswith(".csv")
        )
        with z.open(nome) as bruto:
            texto = io.TextIOWrapper(bruto, encoding="latin-1", newline="")
            for l in csv.DictReader(texto, delimiter=";"):
                yield {
                    "turno": turno,
                    "uf": l["SG_UF"],
                    # O boletim guarda o codigo sem zero a esquerda; o CESP,
                    # com. Normalizar aqui evita que o join falhe em silencio.
                    "municipio": l["CD_MUNICIPIO"].lstrip("0"),
                    "municipio_nome": (l.get("NM_MUNICIPIO") or "")[:128],
                    "zona": int(l["NR_ZONA"]),
                    "secao": int(l["NR_SECAO"]),
                    "local": int(l["NR_LOCAL_VOTACAO"] or 0) or None,
                    "urna": _limpo(l["NR_URNA_ESPERADA"])[:16] or None,
                    "carga": _limpo(l["CD_CARGA_URNA_ESPERADA"])[:32] or None,
                    "flashcard": _limpo(l["CD_FLASHCARD_URNA_ESPERADA"])[:32] or None,
                    "carga_em": _instante(l["DT_CARGA_URNA_ESPERADA"]),
                    "alterada": (l.get("ST_CORRESP_ALTERADA") or "")[:1] or None,
                    "maquina_geracao": (l.get("NM_MAQUINA_GERACAO_MIDIA") or "")[:64]
                    or None,
                    "tpm_geracao": (l.get("NR_SRI_TPM_GERACAO_MIDIA") or "")[:64]
                    or None,
                    "maquina_transmissao": (
                        l.get("NM_MAQUINA_TRANSM_CORRESP") or ""
                    )[:64] or None,
                    "tpm_transmissao": (l.get("NR_SRI_TPM_TRANSM_CORRESP") or "")[:64]
                    or None,
                }


def gravar(sessao, linhas: list[dict]) -> None:
    stmt = insert(CorrespondenciaEsperada).values(linhas)
    sessao.execute(
        stmt.on_conflict_do_update(
            constraint="uq_correspondencia_esperada",
            set_={
                c: stmt.excluded[c]
                for c in (
                    "municipio_nome", "local", "urna", "carga", "flashcard",
                    "carga_em", "alterada", "maquina_geracao", "tpm_geracao",
                    "maquina_transmissao", "tpm_transmissao",
                )
            },
        )
    )


def processar(uf: str, url: str, turno: int, destino: Path, manter: bool) -> int:
    destino.mkdir(parents=True, exist_ok=True)
    alvo = destino / url.rsplit("/", 1)[-1]
    if not alvo.exists():
        logger.info("%s: baixando %s", uf, url)
        urllib.request.urlretrieve(url, alvo)

    total = 0
    lote: list[dict] = []
    try:
        with session_scope() as sessao:
            for linha in ler(alvo, turno):
                lote.append(linha)
                if len(lote) >= LOTE:
                    gravar(sessao, lote)
                    total += len(lote)
                    lote = []
            if lote:
                gravar(sessao, lote)
                total += len(lote)
    finally:
        if not manter:
            alvo.unlink(missing_ok=True)
    logger.info("%s: %d correspondencias", uf, total)
    return total


def main() -> int:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)-7s %(message)s"
    )
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--turno", type=int, default=2)
    p.add_argument("--ufs", default="")
    p.add_argument("--todas", action="store_true")
    p.add_argument("--dir", type=Path, default=Path("/home/pp/pe2026/var/cesp"))
    p.add_argument("--manter", action="store_true")
    args = p.parse_args()

    catalogo = descobrir(args.turno)
    logger.info("UFs publicadas: %d", len(catalogo))

    alvos = (
        sorted(catalogo)
        if args.todas
        else [u.strip().upper() for u in args.ufs.split(",") if u.strip()]
    )
    if not alvos:
        p.error("informe --ufs ou --todas")

    total = 0
    falhas: list[str] = []
    for uf in alvos:
        url = catalogo.get(uf)
        if url is None:
            logger.error("%s: nao publicada", uf)
            falhas.append(uf)
            continue
        try:
            total += processar(uf, url, args.turno, args.dir, args.manter)
        except Exception as e:  # noqa: BLE001
            logger.error("%s: %s", uf, e)
            falhas.append(uf)
    logger.info("concluido: %d linhas | falhas: %s", total, falhas or "nenhuma")
    return 1 if falhas else 0


if __name__ == "__main__":
    raise SystemExit(main())
