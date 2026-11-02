"""Coleta a serie de eleicoes passadas, reduzida ao que os testes usam.

## O problema que este coletor resolve

A auditoria de 2026 produz numeros sem escala. Um degrau de 1,41 pp na curva
de chegada, 11,16% de secoes com eleitorado alterado, 0,54% de urnas trocadas
-- cada um desses parece grande ou pequeno conforme o humor de quem le. Falta
a pergunta que torna o numero verificavel: **o mesmo codigo, rodado nos
pleitos de 1998 a 2022, da quanto?**

Se 2026 cai dentro da faixa historica, o numero e como o Brasil sempre foi.
Se cai fora, ha o que explicar. E a unica forma de distinguir anomalia de
caracteristica.

## A reducao

O arquivo do TSE tem uma linha por candidato por secao -- dezenas de milhoes
de linhas por pleito. Os testes forenses de eleicao usam, no fundo, cinco
contagens por secao (aptos, comparecimento, nominais, brancos, nulos) e os
votos dos dois ou tres mais votados. E isso que fica gravado.

Os numeros dos mais votados sao decididos **na circunscricao**, nao na secao,
para que `votos_a` signifique o mesmo candidato em todas as linhas do pleito.

## As duas fontes por ano

- `detalhe_votacao_secao_{ano}.zip` -> dentro dele, `..._BRASIL.csv` tem
  comparecimento de todos os cargos, inclusive presidente. Os arquivos por UF
  **nao** trazem presidente.
- `votacao_secao_{ano}_BR.zip` -> os votos de presidente. Os arquivos por UF
  trazem governador e abaixo, nao presidente.

1998 vem em layout antigo: `.txt`, sem cabecalho, 15 colunas, e com
`SG_UF = "BR"` no arquivo nacional. Por isso a juncao e por codigo de
municipio (unico no pais) e a UF vem do arquivo de comparecimento.

## Uso

    ./.venv/bin/python tools/coletor_historico.py --anos 1998,2002,2006
"""
from __future__ import annotations

import argparse
import csv
import io
import logging
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

from sqlalchemy import text

from painel.db.session import session_scope

logger = logging.getLogger("coletor_historico")

CDN = "https://cdn.tse.jus.br/estatistica/sead/odsele"
VOTOS = CDN + "/votacao_secao/votacao_secao_{ano}_BR.zip"
DETALHE = CDN + "/detalhe_votacao_secao/detalhe_votacao_secao_{ano}.zip"

#: Anos com urna eletronica e eleicao presidencial. 1996 nao tem arquivo por
#: secao no portal, so por municipio/zona, e por isso nao entra.
ANOS = (1998, 2002, 2006, 2010, 2014, 2018, 2022)

PRESIDENTE = 1

#: 95 e branco e 96 e nulo no arquivo de secao; nenhum partido brasileiro usa
#: numero nessa faixa, entao o corte e seguro.
PRIMEIRO_CODIGO_ESPECIAL = 95

#: Layout de 1998: sem cabecalho, 15 colunas.
ANTIGO = {
    "NR_TURNO": 3, "CD_MUNICIPIO": 7, "NR_ZONA": 9, "NR_SECAO": 10,
    "CD_CARGO": 11, "NR_VOTAVEL": 13, "QT_VOTOS": 14,
}

COLUNAS = (
    "ano", "turno", "cargo", "uf", "municipio", "zona", "secao",
    "aptos", "comparecimento", "nominais", "brancos", "nulos",
    "nr_a", "votos_a", "nr_b", "votos_b", "nr_c", "votos_c",
)


def _baixar(url: str, destino: Path) -> Path:
    destino.parent.mkdir(parents=True, exist_ok=True)
    if not destino.exists():
        logger.info("baixando %s", url)
        urllib.request.urlretrieve(url, destino)
    return destino


def _dentro(zf: zipfile.ZipFile, *sufixos: str) -> str:
    """Primeiro membro do zip que termine em um dos sufixos."""
    nomes = [i.filename for i in zf.infolist()]
    for s in sufixos:
        for n in nomes:
            if n.endswith(s):
                return n
    raise LookupError(f"nenhum de {sufixos} em {nomes}")


def _texto(zf: zipfile.ZipFile, membro: str) -> io.TextIOWrapper:
    return io.TextIOWrapper(zf.open(membro), "latin-1", newline="")


def _int(v: str) -> int:
    v = (v or "").strip()
    try:
        return int(v)
    except ValueError:
        return 0


def comparecimento(caminho: Path, ano: int, cargo: int) -> dict:
    """(turno, municipio, zona, secao) -> (uf, aptos, comp, nom, br, nulo).

    A chave nao inclui UF porque o arquivo de votos de 1998 traz SG_UF="BR".
    Codigo de municipio e unico no pais, entao a chave sem UF ja identifica a
    secao, e a UF vem daqui.
    """
    with zipfile.ZipFile(caminho) as z:
        membro = _dentro(z, f"_{ano}_BRASIL.csv", f"_{ano}_BR.csv")
        logger.info("comparecimento: %s", membro)
        fora: dict = {}
        with _texto(z, membro) as t:
            for l in csv.DictReader(t, delimiter=";"):
                if _int(l["CD_CARGO"]) != cargo:
                    continue
                fora[(
                    _int(l["NR_TURNO"]), l["CD_MUNICIPIO"].lstrip("0"),
                    _int(l["NR_ZONA"]), _int(l["NR_SECAO"]),
                )] = (
                    l["SG_UF"], _int(l["QT_APTOS"]), _int(l["QT_COMPARECIMENTO"]),
                    _int(l["QT_VOTOS_NOMINAIS"]), _int(l["QT_VOTOS_BRANCOS"]),
                    _int(l["QT_VOTOS_NULOS"]),
                )
    return fora


def _linhas_de_votos(caminho: Path, ano: int, cargo: int):
    """Gera (turno, municipio, zona, secao, numero, votos) do arquivo de votos."""
    with zipfile.ZipFile(caminho) as z:
        membro = _dentro(z, f"_{ano}_BR.csv", f"_{ano}_BR.txt")
        antigo = membro.endswith(".txt")
        with _texto(z, membro) as t:
            leitor = csv.reader(t, delimiter=";")
            cab = ANTIGO if antigo else {c: i for i, c in enumerate(next(leitor))}
            for campos in leitor:
                if len(campos) <= cab["QT_VOTOS"]:
                    continue
                if _int(campos[cab["CD_CARGO"]]) != cargo:
                    continue
                numero = _int(campos[cab["NR_VOTAVEL"]])
                if numero >= PRIMEIRO_CODIGO_ESPECIAL:
                    continue
                yield (
                    _int(campos[cab["NR_TURNO"]]),
                    campos[cab["CD_MUNICIPIO"]].lstrip("0"),
                    _int(campos[cab["NR_ZONA"]]),
                    _int(campos[cab["NR_SECAO"]]),
                    numero,
                    _int(campos[cab["QT_VOTOS"]]),
                )


def mais_votados(caminho: Path, ano: int, cargo: int) -> dict[int, list[int]]:
    """Os tres mais votados de cada turno, decididos no total nacional."""
    total: dict[int, Counter] = defaultdict(Counter)
    for turno, _m, _z, _s, numero, votos in _linhas_de_votos(caminho, ano, cargo):
        total[turno][numero] += votos
    return {t: [n for n, _ in c.most_common(3)] for t, c in total.items()}


def votos_por_secao(
    caminho: Path, ano: int, cargo: int, topo: dict[int, list[int]]
) -> dict:
    """(turno, municipio, zona, secao) -> [votos_a, votos_b, votos_c]."""
    posicao = {
        (t, n): i for t, nums in topo.items() for i, n in enumerate(nums)
    }
    fora: dict = {}
    for turno, mun, zona, secao, numero, votos in _linhas_de_votos(
        caminho, ano, cargo
    ):
        i = posicao.get((turno, numero))
        if i is None:
            continue
        chave = (turno, mun, zona, secao)
        linha = fora.get(chave)
        if linha is None:
            linha = fora[chave] = [0, 0, 0]
        linha[i] += votos
    return fora


def gravar(sessao, linhas: list[tuple]) -> None:
    """COPY em vez de INSERT: sao milhoes de linhas por pleito."""
    cru = sessao.connection().connection
    colunas = ", ".join(COLUNAS)
    with cru.cursor() as cur, cur.copy(
        f"copy historico_secoes ({colunas}) from stdin"
    ) as copia:
        for l in linhas:
            copia.write_row(l)


def processar(ano: int, cargo: int, destino: Path, manter: bool) -> int:
    det = _baixar(DETALHE.format(ano=ano), destino / f"detalhe_{ano}.zip")
    vot = _baixar(VOTOS.format(ano=ano), destino / f"votos_{ano}.zip")

    presencas = comparecimento(det, ano, cargo)
    logger.info("%d: %d secoes com comparecimento", ano, len(presencas))

    topo = mais_votados(vot, ano, cargo)
    for turno, nums in sorted(topo.items()):
        logger.info("%d turno %d: mais votados %s", ano, turno, nums)

    urnas = votos_por_secao(vot, ano, cargo, topo)
    logger.info("%d: %d secoes com votos", ano, len(urnas))

    linhas: list[tuple] = []
    for chave, (uf, aptos, comp, nom, br, nulo) in presencas.items():
        turno, mun, zona, secao = chave
        v = urnas.get(chave, [0, 0, 0])
        nums = topo.get(turno, [])
        linhas.append((
            ano, turno, cargo, uf, mun, zona, secao,
            aptos, comp, nom, br, nulo,
            nums[0] if len(nums) > 0 else None, v[0],
            nums[1] if len(nums) > 1 else None, v[1],
            nums[2] if len(nums) > 2 else None, v[2],
        ))

    with session_scope() as sessao:
        sessao.execute(
            text("delete from historico_secoes where ano=:a and cargo=:c"),
            {"a": ano, "c": cargo},
        )
        gravar(sessao, linhas)

    if not manter:
        det.unlink(missing_ok=True)
        vot.unlink(missing_ok=True)
    logger.info("%d: %d linhas gravadas", ano, len(linhas))
    return len(linhas)


def main() -> int:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)-7s %(message)s"
    )
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--anos", default=",".join(str(a) for a in ANOS))
    p.add_argument("--cargo", type=int, default=PRESIDENTE)
    p.add_argument("--dir", type=Path, default=Path("/home/pp/pe2026/var/hist"))
    p.add_argument("--manter", action="store_true")
    args = p.parse_args()

    total = 0
    falhas: list[int] = []
    for ano in (int(a) for a in args.anos.split(",") if a.strip()):
        try:
            total += processar(ano, args.cargo, args.dir, args.manter)
        except Exception as e:  # noqa: BLE001
            logger.error("%d: %s", ano, e)
            falhas.append(ano)
    logger.info("concluido: %d linhas | falhas: %s", total, falhas or "nenhuma")
    return 1 if falhas else 0


if __name__ == "__main__":
    raise SystemExit(main())
