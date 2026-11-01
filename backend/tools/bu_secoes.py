"""Carrega o resultado de cada urna, a partir dos boletins de dados abertos.

Irmao do `bu_abertos.py`, que agrega por minuto para reconstruir a curva de
chegada. Este guarda a **secao**, que e a unidade onde o voto e contado e o
boletim e assinado, e sem a qual metade dos testes de auditoria nao existe:
cauda do comparecimento, secao com mais voto que eleitor, margem implausivel,
concentracao geografica de uma anomalia. A divulgacao para no municipio.

## O que vem alem da contagem

O boletim traz tambem a identidade do equipamento e a historia dele: numero
da urna efetivada, codigo da carga, flashcard, e os instantes de carga,
abertura, encerramento, emissao e recebimento. Traz ainda o tipo de urna
(apurada, nao apurada, anulada, nao instalada), a junta apuradora, as secoes
agregadas, e a quantidade de eleitores **com biometria cadastrada que nao
foram habilitados por ela**.

Isso muda a classe de pergunta que o banco responde. A contagem responde "o
numero fecha?". Estas colunas respondem "o caminho do dado foi o caminho
normal?" -- e e a segunda pergunta que uma auditoria precisa fazer.

## Por que em fluxo, e por que apagando

Os 28 pacotes do 1o turno somam 4,7 GB comprimidos -- Sao Paulo sozinho tem
1,4 GB --, e varias dezenas descompactados. A VM tem 2 GB de RAM e 25 GB
livres. Extrair nao e uma opcao mais lenta, e uma opcao que nao cabe: o CSV e
lido de dentro do zip sem extrair, uma linha por vez, e cada zip e apagado
assim que a UF entra no banco. Pico de disco e o tamanho de um estado, nao o
dos vinte e oito.

O 2o turno e dez vezes menor -- 28 MB em Sao Paulo, medido -- porque tem dois
cargos em vez de cinco, e nao cinquenta e tantos candidatos a deputado. Mesmo
numero de secoes, uma fracao das linhas.

O acumulado em memoria e por UF, nunca nacional. Sao Paulo tem ~90 mil
secoes, que cabem; o Brasil inteiro em memoria, nao.

## Verificacao de integridade

O TSE publica um `.sha512` ao lado de cada pacote. O arquivo e conferido
contra ele antes de qualquer leitura, e o hash calculado fica registrado.
**Isto nao prova que o conteudo e verdadeiro** -- prova so que o que baixamos
e o que o TSE publicou. A distincao importa e esta no relatorio.

## Sobre o arquivo baixado

E dado de terceiro. Fica em `var/bu/`, sozinho, e este script -- que mora em
`backend/tools/` -- recebe o caminho por argumento. Nada e executado de
dentro daquele diretorio.

## Uso

    ./.venv/bin/python tools/bu_secoes.py --ufs RR,AC
    ./.venv/bin/python tools/bu_secoes.py --todas
    ./.venv/bin/python tools/bu_secoes.py --todas --turno 2 --carimbo <carimbo>
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import logging
import sys
import urllib.request
import zipfile
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from sqlalchemy.dialects.postgresql import insert

from painel.db.models import SecaoResultado
from painel.db.session import session_scope

logger = logging.getLogger("bu_secoes")

BASE = "https://cdn.tse.jus.br/estatistica/sead/eleicoes/eleicoes2026/buweb"

#: Carimbo do pacote do 1o turno, como o portal de dados abertos publica.
#: **Nao e derivavel** -- vem do nome do arquivo no portal, e por isso e
#: argumento para o 2o turno, em vez de palpite.
CARIMBO_1T = "051020261403"

UFS = (
    "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC "
    "SP SE TO ZZ"
).split()

CARGO_PRESIDENTE = "1"
NOMINAL, BRANCO, NULO = "1", "2", "3"

#: Linhas acumuladas antes de cada gravacao.
#:
#: O teto nao e de memoria, e do protocolo: o Postgres aceita no maximo 65535
#: parametros por comando. Cada secao ocupava 15 colunas e agora ocupa 29,
#: com a identidade da urna -- 2000 linhas passariam de 58 mil parametros e
#: sobraria pouco para a proxima coluna. 1500 recoloca a folga.
LOTE = 1_500


def url_zip(uf: str, turno: int, carimbo: str) -> str:
    return f"{BASE}/bweb_{turno}t_{uf}_{carimbo}.zip"


def baixar(uf: str, turno: int, carimbo: str, destino: Path) -> tuple[Path, str]:
    """Baixa o pacote, confere contra o `.sha512` publicado e devolve o hash."""
    destino.mkdir(parents=True, exist_ok=True)
    alvo = destino / f"bweb_{turno}t_{uf}_{carimbo}.zip"
    endereco = url_zip(uf, turno, carimbo)

    if not alvo.exists():
        logger.info("%s: baixando %s", uf, endereco)
        urllib.request.urlretrieve(endereco, alvo)

    h = hashlib.sha512()
    with alvo.open("rb") as f:
        for pedaco in iter(lambda: f.read(1 << 20), b""):
            h.update(pedaco)
    calculado = h.hexdigest()

    try:
        with urllib.request.urlopen(f"{endereco}.sha512", timeout=60) as r:
            publicado = r.read().decode("utf-8").split()[0].strip().lower()
    except Exception:
        logger.warning("%s: sha512 publicado indisponivel; seguindo sem conferir", uf)
        return alvo, calculado

    if publicado != calculado:
        raise RuntimeError(
            f"{uf}: hash nao confere.\n  publicado  {publicado}\n  calculado  {calculado}"
        )
    logger.info("%s: hash confere com o publicado", uf)
    return alvo, calculado


def _instante(valor: str) -> datetime | None:
    valor = (valor or "").strip()
    if not valor:
        return None
    try:
        return datetime.strptime(valor[:19], "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None


def _inteiro(valor: str) -> int | None:
    """Converte, tolerando o vazio e o `#NULO#` que o TSE usa como ausencia."""
    valor = (valor or "").strip()
    if not valor or valor == "#NULO#":
        return None
    try:
        return int(valor)
    except ValueError:
        return None


def _texto(valor: str, limite: int) -> str | None:
    valor = (valor or "").strip()
    if not valor or valor == "#NULO#":
        return None
    return valor[:limite]


#: Campos que descrevem a secao, nao o votavel: repetem-se identicos em todas
#: as linhas da mesma urna, e por isso sao lidos uma vez, na primeira delas.
#: A chave e a coluna no banco; o valor, como extrair da linha do CSV.
DA_SECAO: dict[str, object] = {
    "municipio_nome": lambda l: (l.get("NM_MUNICIPIO") or "")[:128],
    "turno": lambda l: int(l["NR_TURNO"]),
    "aptos": lambda l: int(l["QT_APTOS"] or 0),
    "comparecimento": lambda l: int(l["QT_COMPARECIMENTO"] or 0),
    "abstencoes": lambda l: _inteiro(l.get("QT_ABSTENCOES", "")),
    "recebido_em": lambda l: _instante(l.get("DT_BU_RECEBIDO", "")),
    "local": lambda l: _inteiro(l.get("NR_LOCAL_VOTACAO", "")),
    "tipo_urna": lambda l: _inteiro(l.get("CD_TIPO_URNA", "")),
    "biometria_sem_habilitacao": lambda l: _inteiro(
        l.get("QT_ELEI_BIOM_SEM_HABILITACAO", "")
    ),
    "urna": lambda l: _texto(l.get("NR_URNA_EFETIVADA", ""), 16),
    "carga": lambda l: _texto(
        (l.get("CD_CARGA_1_URNA_EFETIVADA") or "")
        + (l.get("CD_CARGA_2_URNA_EFETIVADA") or ""),
        32,
    ),
    "flashcard": lambda l: _texto(l.get("CD_FLASHCARD_URNA_EFETIVADA", ""), 32),
    "carga_em": lambda l: _instante(l.get("DT_CARGA_URNA_EFETIVADA", "")),
    "aberta_em": lambda l: _instante(l.get("DT_ABERTURA", "")),
    "encerrada_em": lambda l: _instante(l.get("DT_ENCERRAMENTO", "")),
    "emitido_em": lambda l: _instante(l.get("DT_EMISSAO_BU", "")),
    "junta": lambda l: _inteiro(l.get("NR_JUNTA_APURADORA", "")),
    "turma": lambda l: _inteiro(l.get("NR_TURMA_APURADORA", "")),
    "agregadas": lambda l: _texto(l.get("DS_SECOES_AGREGADAS", ""), 256),
}


def secoes(caminho: Path, cargo: str):
    """Gera uma linha por secao, lendo o CSV de dentro do zip em fluxo.

    O CSV traz uma linha por (secao x votavel). A agregacao por secao e feita
    aqui, e o dicionario e mantido inteiro porque dentro de uma UF ele cabe --
    a maior, Sao Paulo, tem ~90 mil secoes.
    """
    acumulado: dict[tuple, dict] = defaultdict(
        lambda: {
            "nominais": 0, "brancos": 0, "nulos": 0,
            "por_candidato": defaultdict(int), "secao_lida": False,
        }
    )
    with zipfile.ZipFile(caminho) as z:
        nome = next(
            i.filename for i in z.infolist() if i.filename.lower().endswith(".csv")
        )
        with z.open(nome) as bruto:
            texto = io.TextIOWrapper(bruto, encoding="latin-1", newline="")
            for linha in csv.DictReader(texto, delimiter=";"):
                if linha["CD_CARGO_PERGUNTA"] != cargo:
                    continue
                chave = (
                    linha["SG_UF"],
                    linha["CD_MUNICIPIO"],
                    int(linha["NR_ZONA"]),
                    int(linha["NR_SECAO"]),
                )
                alvo = acumulado[chave]
                if not alvo["secao_lida"]:
                    alvo["secao_lida"] = True
                    for coluna, extrair in DA_SECAO.items():
                        alvo[coluna] = extrair(linha)

                votos = int(linha["QT_VOTOS"] or 0)
                tipo = linha["CD_TIPO_VOTAVEL"]
                if tipo == NOMINAL:
                    alvo["nominais"] += votos
                    alvo["por_candidato"][linha["NR_VOTAVEL"]] += votos
                elif tipo == BRANCO:
                    alvo["brancos"] += votos
                elif tipo == NULO:
                    alvo["nulos"] += votos

    for (uf, municipio, zona, secao), v in acumulado.items():
        yield {
            "uf": uf, "municipio": municipio, "zona": zona, "secao": secao,
            "votos_nominais": v["nominais"], "brancos": v["brancos"],
            "nulos": v["nulos"],
            "por_candidato": dict(v["por_candidato"]),
            **{coluna: v[coluna] for coluna in DA_SECAO},
        }


def gravar(sessao, eleicao: int, cargo: int, linhas: list[dict]) -> None:
    """Upsert em lote: reprocessar uma UF substitui, nunca duplica."""
    valores = [
        {
            "eleicao": eleicao, "cargo": cargo,
            **{k: v for k, v in l.items()},
        }
        for l in linhas
    ]
    stmt = insert(SecaoResultado).values(valores)
    #: Tudo menos a propria chave. Recarregar uma UF substitui a carga antiga
    #: inteira -- incluindo as colunas de urna, que na carga do 1o turno
    #: entraram nulas e so se preenchem numa releitura.
    atualizaveis = (
        "votos_nominais", "brancos", "nulos", "por_candidato", *DA_SECAO
    )
    sessao.execute(
        stmt.on_conflict_do_update(
            constraint="uq_secao_resultado",
            set_={c: stmt.excluded[c] for c in atualizaveis if c != "turno"},
        )
    )


def processar(
    uf: str, eleicao: int, turno: int, cargo: int, carimbo: str,
    diretorio: Path, manter: bool,
) -> int:
    caminho, sha = baixar(uf, turno, carimbo, diretorio)
    total = 0
    lote: list[dict] = []
    try:
        with session_scope() as sessao:
            for linha in secoes(caminho, str(cargo)):
                lote.append(linha)
                if len(lote) >= LOTE:
                    gravar(sessao, eleicao, cargo, lote)
                    total += len(lote)
                    lote = []
            if lote:
                gravar(sessao, eleicao, cargo, lote)
                total += len(lote)
    finally:
        if not manter:
            caminho.unlink(missing_ok=True)
    logger.info("%s: %d secoes gravadas (sha512 %s...)", uf, total, sha[:16])
    return total


def main() -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
    )
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--ufs", default="")
    p.add_argument("--todas", action="store_true")
    p.add_argument("--eleicao", type=int, default=6257)
    p.add_argument("--turno", type=int, default=1)
    p.add_argument("--cargo", type=int, default=1)
    p.add_argument("--carimbo", default=CARIMBO_1T)
    p.add_argument("--dir", type=Path, default=Path("/home/pp/pe2026/var/bu"))
    p.add_argument("--manter", action="store_true")
    args = p.parse_args()

    alvos = UFS if args.todas else [u.strip().upper() for u in args.ufs.split(",") if u.strip()]
    if not alvos:
        p.error("informe --ufs ou --todas")

    total = 0
    falhas: list[str] = []
    for uf in alvos:
        try:
            total += processar(
                uf, args.eleicao, args.turno, args.cargo, args.carimbo,
                args.dir, args.manter,
            )
        except Exception as e:
            logger.error("%s: %s", uf, e)
            falhas.append(uf)
    logger.info("concluido: %d secoes | falhas: %s", total, falhas or "nenhuma")
    return 1 if falhas else 0


if __name__ == "__main__":
    raise SystemExit(main())
