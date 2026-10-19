"""Baixa e processa os boletins de urna dos dados abertos do TSE.

**Outro dado, outro relogio.** Isto nao e a apuracao que o collector coleta.
Vem do portal de dados abertos, publicado depois do pleito, e o campo que
interessa -- `DT_BU_RECEBIDO` -- marca quando o boletim CHEGOU a totalizacao,
nao quando o resultado foi totalizado e divulgado. Por isso tudo aqui vai
para `bu_minutos` e nunca para `snapshots`.

## O que ele faz

1. Baixa `bweb_1t_{UF}_*.zip` e o `.sha512` que o TSE publica ao lado.
2. **Confere o hash.** Arquivo que nao bate com o publicado nao e processado.
3. Le o CSV de dentro do zip EM FLUXO, sem extrair.
4. Agrega por minuto e por UF, e grava.

O passo 3 nao e detalhe de desempenho. Os CSVs somam dezenas de gigabytes
descompactados, bem mais do que a VM tem livre; extrair para processar nao e
uma opcao mais lenta, e uma opcao que nao cabe no disco.

## Sobre o arquivo baixado

E dado de terceiro. Fica em `var/bu/`, sozinho, e este script -- que mora em
`backend/tools/` -- recebe o caminho por argumento. Nada e executado de
dentro daquele diretorio.

## Uso

    ./.venv/bin/python tools/bu_abertos.py --ufs RR,AC        # algumas
    ./.venv/bin/python tools/bu_abertos.py --todas            # as 28
    ./.venv/bin/python tools/bu_abertos.py --todas --manter   # guarda os zips
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import os
import sys
import urllib.request
import zipfile
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from sqlalchemy import delete
from sqlalchemy.orm import Session

from painel.db.models import BoletimMinuto
from painel.db.session import build_engine

BASE = "https://cdn.tse.jus.br/estatistica/sead/eleicoes/eleicoes2026/buweb"
CARIMBO_1T = "051020261403"

UFS = (
    "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC "
    "SP SE TO ZZ"
).split()

#: Codigo do cargo Presidente no arquivo do TSE, conferido no proprio dado.
CARGO_PRESIDENTE = "1"

#: `CD_TIPO_VOTAVEL`, conferido no proprio dado: 1 nominal, 2 branco, 3 nulo,
#: 4 legenda. Legenda nao existe para Presidente.
NOMINAL, BRANCO, NULO = "1", "2", "3"


def url_zip(uf: str, turno: int) -> str:
    return f"{BASE}/bweb_{turno}t_{uf}_{CARIMBO_1T}.zip"


def baixar(uf: str, turno: int, destino: Path) -> Path:
    """Baixa o zip e confere contra o SHA-512 publicado pelo TSE.

    A conferencia nao e zelo extra: e o que permite afirmar, depois, que a
    serie reconstruida saiu exatamente do arquivo que o TSE publicou. O hash
    vai gravado em cada linha.
    """
    destino.mkdir(parents=True, exist_ok=True)
    alvo = destino / f"bweb_{turno}t_{uf}_{CARIMBO_1T}.zip"
    endereco = url_zip(uf, turno)

    if not alvo.exists():
        print(f"  baixando {uf}...", end="", flush=True)
        with urllib.request.urlopen(endereco, timeout=300) as r, alvo.open("wb") as f:
            while bloco := r.read(1 << 20):
                f.write(bloco)
        print(f" {alvo.stat().st_size / 1e6:.0f} MB")

    with urllib.request.urlopen(endereco + ".sha512", timeout=60) as r:
        publicado = r.read().decode("ascii").split()[0].lower()

    h = hashlib.sha512()
    with alvo.open("rb") as f:
        while bloco := f.read(1 << 20):
            h.update(bloco)
    calculado = h.hexdigest()

    if calculado != publicado:
        alvo.unlink(missing_ok=True)
        raise SystemExit(
            f"{uf}: hash nao confere com o publicado pelo TSE. Arquivo descartado."
        )
    return alvo


def agregar(caminho: Path, cargo: str = CARGO_PRESIDENTE) -> tuple[dict, str, int, int]:
    """Le o CSV em fluxo e agrega por minuto.

    `QT_COMPARECIMENTO` e `QT_APTOS` sao da SECAO e se repetem em cada linha
    dela. Somar linha a linha multiplicaria o eleitorado pelo numero de
    candidatos -- por isso cada secao so contribui uma vez, na primeira vez
    que aparece.
    """
    por_minuto: dict[datetime, dict] = defaultdict(
        lambda: {
            "secoes": 0,
            "aptos": 0,
            "comparecimento": 0,
            "nominais": 0,
            "brancos": 0,
            "nulos": 0,
            "por_candidato": defaultdict(int),
        }
    )
    secoes_vistas: set[tuple] = set()
    turno = 1
    linhas = 0

    with zipfile.ZipFile(caminho) as z:
        nome = next(
            i.filename for i in z.infolist() if i.filename.lower().endswith(".csv")
        )
        with z.open(nome) as bruto:
            texto = io.TextIOWrapper(bruto, encoding="latin-1", newline="")
            for linha in csv.DictReader(texto, delimiter=";"):
                linhas += 1
                if linha["CD_CARGO_PERGUNTA"] != cargo:
                    continue
                turno = int(linha["NR_TURNO"])

                recebido = linha["DT_BU_RECEBIDO"].strip()
                if not recebido:
                    continue
                minuto = datetime.strptime(recebido[:16], "%Y-%m-%d %H:%M")
                alvo = por_minuto[minuto]

                chave = (
                    linha["CD_MUNICIPIO"],
                    linha["NR_ZONA"],
                    linha["NR_SECAO"],
                )
                if chave not in secoes_vistas:
                    secoes_vistas.add(chave)
                    alvo["secoes"] += 1
                    alvo["aptos"] += int(linha["QT_APTOS"] or 0)
                    alvo["comparecimento"] += int(linha["QT_COMPARECIMENTO"] or 0)

                votos = int(linha["QT_VOTOS"] or 0)
                tipo = linha["CD_TIPO_VOTAVEL"]
                if tipo == NOMINAL:
                    alvo["nominais"] += votos
                    alvo["por_candidato"][linha["NR_VOTAVEL"]] += votos
                elif tipo == BRANCO:
                    alvo["brancos"] += votos
                elif tipo == NULO:
                    alvo["nulos"] += votos

    return por_minuto, nome, turno, linhas


def gravar(
    sessao: Session,
    uf: str,
    turno: int,
    por_minuto: dict,
    arquivo: str,
    sha512: str,
    eleicao: int,
    cargo: int,
) -> int:
    """Substitui o que houver daquela UF. Reprocessar nao duplica."""
    sessao.execute(
        delete(BoletimMinuto).where(
            BoletimMinuto.eleicao == eleicao,
            BoletimMinuto.turno == turno,
            BoletimMinuto.cargo == cargo,
            BoletimMinuto.uf == uf.lower(),
        )
    )
    for minuto, d in sorted(por_minuto.items()):
        sessao.add(
            BoletimMinuto(
                eleicao=eleicao,
                turno=turno,
                cargo=cargo,
                uf=uf.lower(),
                minuto=minuto,
                secoes=d["secoes"],
                aptos=d["aptos"],
                comparecimento=d["comparecimento"],
                votos_nominais=d["nominais"],
                votos_brancos=d["brancos"],
                votos_nulos=d["nulos"],
                por_candidato=dict(d["por_candidato"]),
                arquivo=arquivo,
                sha512=sha512,
            )
        )
    sessao.commit()
    return len(por_minuto)


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--ufs", help="lista separada por virgula, ex.: RR,AC")
    p.add_argument("--todas", action="store_true")
    p.add_argument("--turno", type=int, default=1)
    p.add_argument("--eleicao", type=int, default=6257)
    p.add_argument("--cargo", type=int, default=1)
    p.add_argument("--dir", type=Path, default=Path("/home/pp/pe2026/var/bu"))
    p.add_argument(
        "--manter",
        action="store_true",
        help="nao apaga o zip depois de processar (ocupa disco)",
    )
    args = p.parse_args()

    if args.todas:
        ufs = UFS
    elif args.ufs:
        ufs = [u.strip().upper() for u in args.ufs.split(",") if u.strip()]
    else:
        p.error("informe --ufs ou --todas")

    engine = build_engine()
    total_minutos = 0
    with Session(engine) as sessao:
        for uf in ufs:
            try:
                zip_path = baixar(uf, args.turno, args.dir)
            except Exception as e:  # rede, 404, hash
                print(f"  {uf}: FALHOU -- {e}", file=sys.stderr)
                continue

            h = hashlib.sha512()
            with zip_path.open("rb") as f:
                while b := f.read(1 << 20):
                    h.update(b)

            por_minuto, nome_csv, turno, linhas = agregar(zip_path, str(args.cargo))
            n = gravar(
                sessao, uf, turno, por_minuto, nome_csv, h.hexdigest(),
                args.eleicao, args.cargo,
            )
            total_minutos += n
            secoes = sum(d["secoes"] for d in por_minuto.values())
            votos = sum(d["nominais"] for d in por_minuto.values())
            print(
                f"  {uf}: {linhas:,} linhas -> {n} minutos, "
                f"{secoes:,} secoes, {votos:,} votos nominais"
            )

            if not args.manter:
                zip_path.unlink(missing_ok=True)
                Path(str(zip_path) + ".sha512").unlink(missing_ok=True)

    print(f"\n{total_minutos} minutos gravados em bu_minutos")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
