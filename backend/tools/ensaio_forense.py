"""Ensaio da bateria forense: planta fraude conhecida e mede quem acorda.

Detector que nunca foi testado contra fraude nao e detector, e uma promessa.
Esta ferramenta pega os boletins REAIS do 1o turno, injeta manipulacoes de
tamanho conhecido, e registra qual teste dispara e a partir de que magnitude.

O resultado e a **curva de poder** de cada teste: o menor desvio que ele pega.
Sem isso, "nenhum teste disparou" e uma frase sem conteudo -- pode significar
que nada aconteceu ou que os testes nao pegariam nada.

## Os quatro cenarios, e por que estes

Cada um corresponde a uma forma real de manipulacao, com assinatura distinta:

1. `enchimento` -- somar votos ao beneficiario em secoes existentes. Sobe o
   comparecimento E a fatia dele ao mesmo tempo. E a fraude classica de urna,
   e e justamente a que a correlacao e a impressao digital foram desenhadas
   para pegar.

2. `troca` -- mover votos de um candidato para o outro. O comparecimento NAO
   muda, o total de votos NAO muda, so a divisao entre os dois. **Este e o
   ponto cego**, e medir o tamanho do ponto cego e metade do valor deste
   ensaio.

3. `substituicao` -- trocar o conteudo de secoes inteiras por comparecimento
   quase total e voto quase unanime. Deixa aglomerado no canto da impressao
   digital.

4. `difuso` -- somar pouquissimos votos em muitas secoes. E a forma de evitar
   deteccao por outlier, e o ensaio mede se ela consegue.

## Magnitudes

Expressas em fracao do que seria preciso para virar o resultado nacional, que
e a unica escala com significado: 1,0 significa "manipulacao suficiente para
mudar o vencedor". Testar com menos de 0,1 e academico; com mais de 1,0, nao
interessa, porque ja venceu.

## Uso

    ./.venv/bin/python tools/ensaio_forense.py --ufs SP,RS,RR
    ./.venv/bin/python tools/ensaio_forense.py --ufs SP --cenario troca
"""
from __future__ import annotations

import argparse
import logging
import random
from dataclasses import replace

from sqlalchemy import select

from painel.analise import forense
from painel.db.models import SecaoResultado
from painel.db.session import session_scope

logger = logging.getLogger("ensaio_forense")

#: Fracoes do necessario-para-virar que serao testadas.
MAGNITUDES = (0.1, 0.25, 0.5, 1.0)

#: Margem e votos-para-virar do 2o turno de 2026, que e o caso que interessa.
#: O ensaio roda sobre o 1o turno porque e o dado que existe, mas a escala de
#: magnitude vem do pleito que se quer auditar -- senao os numeros nao dizem
#: nada sobre a pergunta real.
VOTOS_PARA_VIRAR_NACIONAL = 2_215_096
VALIDOS_NACIONAL = 124_082_273


def carregar(sessao, eleicao: int, turno: int, cargo: int, uf: str):
    linhas = sessao.execute(
        select(SecaoResultado).where(
            SecaoResultado.eleicao == eleicao,
            SecaoResultado.turno == turno,
            SecaoResultado.cargo == cargo,
            SecaoResultado.uf == uf,
        )
    ).scalars()
    return [
        forense.Secao(
            uf=l.uf, municipio=l.municipio, zona=l.zona, secao=l.secao,
            aptos=l.aptos, comparecimento=l.comparecimento,
            votos_nominais=l.votos_nominais, brancos=l.brancos, nulos=l.nulos,
            por_candidato={k: int(v) for k, v in (l.por_candidato or {}).items()},
        )
        for l in linhas
    ]


def _alvo_de_votos(secoes, magnitude: float) -> int:
    """Quantos votos manipular nesta UF, na escala nacional.

    A UF recebe a fatia da manipulacao proporcional ao seu tamanho. Injetar o
    alvo nacional inteiro em Roraima produziria um absurdo que qualquer teste
    pega, e nao diria nada sobre deteccao.
    """
    votos_uf = sum(s.votos_nominais for s in secoes)
    fatia = votos_uf / VALIDOS_NACIONAL if VALIDOS_NACIONAL else 0
    return int(VOTOS_PARA_VIRAR_NACIONAL * magnitude * fatia)


def enchimento(secoes, alvo: int, beneficiario: str, semente: int):
    """Soma votos ao beneficiario; comparecimento sobe junto."""
    r = random.Random(semente)
    saida = list(secoes)
    indices = list(range(len(saida)))
    r.shuffle(indices)
    restante = alvo
    for i in indices:
        if restante <= 0:
            break
        s = saida[i]
        # Teto: nao ultrapassar os aptos da secao, que seria impossibilidade
        # aritmetica e portanto deteccao trivial. Fraude competente respeita
        # o teto, e e contra ela que o ensaio tem de medir.
        folga = s.aptos - s.comparecimento
        if folga <= 0:
            continue
        soma = min(folga, max(1, alvo // (len(saida) // 2 or 1)), restante)
        saida[i] = replace(
            s,
            comparecimento=s.comparecimento + soma,
            votos_nominais=s.votos_nominais + soma,
            por_candidato={
                **s.por_candidato,
                beneficiario: s.por_candidato.get(beneficiario, 0) + soma,
            },
        )
        restante -= soma
    return saida, alvo - restante


def troca(secoes, alvo: int, beneficiario: str, vitima: str, semente: int):
    """Move votos de um para o outro. Nada mais muda -- o ponto cego."""
    r = random.Random(semente)
    saida = list(secoes)
    indices = list(range(len(saida)))
    r.shuffle(indices)
    restante = alvo
    for i in indices:
        if restante <= 0:
            break
        s = saida[i]
        disponivel = s.por_candidato.get(vitima, 0)
        if disponivel <= 0:
            continue
        move = min(disponivel, max(1, alvo // (len(saida) // 2 or 1)), restante)
        saida[i] = replace(
            s,
            por_candidato={
                **s.por_candidato,
                vitima: disponivel - move,
                beneficiario: s.por_candidato.get(beneficiario, 0) + move,
            },
        )
        restante -= move
    return saida, alvo - restante


def substituicao(secoes, alvo: int, beneficiario: str, vitima: str, semente: int):
    """Troca secoes inteiras por comparecimento quase total e voto unanime."""
    r = random.Random(semente)
    saida = list(secoes)
    indices = list(range(len(saida)))
    r.shuffle(indices)
    ganho = 0
    for i in indices:
        if ganho >= alvo:
            break
        s = saida[i]
        if s.aptos < 50:
            continue
        comp = int(s.aptos * 0.98)
        nominais = int(comp * 0.97)
        novo_b = int(nominais * 0.95)
        antes = s.por_candidato.get(beneficiario, 0)
        saida[i] = replace(
            s,
            comparecimento=comp,
            votos_nominais=nominais,
            brancos=0,
            nulos=comp - nominais,
            por_candidato={
                **s.por_candidato,
                beneficiario: novo_b,
                vitima: nominais - novo_b,
            },
        )
        ganho += max(0, novo_b - antes)
    return saida, ganho


def difuso(secoes, alvo: int, beneficiario: str, semente: int):
    """Pouquissimos votos em muitas secoes, para fugir de outlier."""
    por_secao = max(1, alvo // max(1, len(secoes)))
    saida = []
    somado = 0
    for s in secoes:
        folga = s.aptos - s.comparecimento
        soma = min(por_secao, max(0, folga))
        if soma <= 0 or somado >= alvo:
            saida.append(s)
            continue
        saida.append(
            replace(
                s,
                comparecimento=s.comparecimento + soma,
                votos_nominais=s.votos_nominais + soma,
                por_candidato={
                    **s.por_candidato,
                    beneficiario: s.por_candidato.get(beneficiario, 0) + soma,
                },
            )
        )
        somado += soma
    return saida, somado


def avaliar(secoes, beneficiario: str) -> dict:
    """Roda a bateria e devolve so o que interessa para a tabela."""
    imp = forense.impossibilidades(secoes)
    corr = forense.correlacao_comparecimento(secoes, beneficiario)
    dig = forense.impressao_digital(secoes, beneficiario)
    contagens = [
        s.por_candidato.get(beneficiario, 0) for s in secoes if s.votos_nominais > 0
    ]
    ud = forense.ultimo_digito(contagens)
    nr = forense.numeros_redondos(contagens)
    return {
        "impossiveis": len(imp),
        "correlacao": corr.valor,
        "classe_corr": corr.classe,
        "pct_canto": dig["pct_canto"],
        "ultimo_digito": ud.classe,
        "redondos": nr.classe,
    }


def _pegou(base: dict, teste: dict) -> list[str]:
    """Quais detectores mudaram de estado em relacao ao dado limpo."""
    acusou = []
    if teste["impossiveis"] > base["impossiveis"]:
        acusou.append("impossibilidade")
    ordem = {"NORMAL": 0, "NAO_APLICAVEL": 0, "ATENCAO": 1, "DESVIO_ESTATISTICO": 2}
    if ordem.get(teste["classe_corr"], 0) > ordem.get(base["classe_corr"], 0):
        acusou.append("correlacao")
    # Canto: subir acima de 1% das secoes e o sinal de substituicao; abaixo
    # disso o ruido de secoes genuinamente unanimes domina.
    if teste["pct_canto"] >= 1.0 and teste["pct_canto"] > base["pct_canto"] * 3:
        acusou.append("klimek")
    for chave, nome in (("ultimo_digito", "digito"), ("redondos", "redondos")):
        if ordem.get(teste[chave], 0) > ordem.get(base[chave], 0):
            acusou.append(nome)
    return acusou


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--ufs", default="SP,RS,RR")
    p.add_argument("--eleicao", type=int, default=6257)
    p.add_argument("--turno", type=int, default=1)
    p.add_argument("--cargo", type=int, default=1)
    p.add_argument("--beneficiario", default="13")
    p.add_argument("--vitima", default="22")
    p.add_argument("--cenario", default="todos")
    p.add_argument("--semente", type=int, default=20261026)
    args = p.parse_args()

    cenarios = (
        ["enchimento", "troca", "substituicao", "difuso"]
        if args.cenario == "todos" else [args.cenario]
    )

    for uf in [u.strip().upper() for u in args.ufs.split(",") if u.strip()]:
        with session_scope() as sessao:
            secoes = carregar(sessao, args.eleicao, args.turno, args.cargo, uf)
        if not secoes:
            logger.info("%s: sem secoes carregadas", uf)
            continue

        base = avaliar(secoes, args.beneficiario)
        votos_uf = sum(s.votos_nominais for s in secoes)
        print(f"\n{'='*78}")
        print(f"{uf} — {len(secoes):,} secoes, {votos_uf:,} votos nominais")
        print(f"LIMPO: correlacao {base['correlacao']:+.3f} [{base['classe_corr']}] | "
              f"canto {base['pct_canto']}% | digito {base['ultimo_digito']} | "
              f"redondos {base['redondos']} | impossiveis {base['impossiveis']}")
        print(f"{'-'*78}")
        print(f"{'cenario':14} {'magnitude':>9} {'votos':>10} {'corr':>7} "
              f"{'canto%':>7}  detectores que acusaram")
        print(f"{'-'*78}")

        for nome in cenarios:
            for m in MAGNITUDES:
                alvo = _alvo_de_votos(secoes, m)
                if alvo <= 0:
                    continue
                if nome == "enchimento":
                    mod, feito = enchimento(secoes, alvo, args.beneficiario, args.semente)
                elif nome == "troca":
                    mod, feito = troca(secoes, alvo, args.beneficiario, args.vitima, args.semente)
                elif nome == "substituicao":
                    mod, feito = substituicao(secoes, alvo, args.beneficiario, args.vitima, args.semente)
                else:
                    mod, feito = difuso(secoes, alvo, args.beneficiario, args.semente)

                r = avaliar(mod, args.beneficiario)
                acusou = _pegou(base, r)
                marca = ", ".join(acusou) if acusou else "NENHUM  <<< passou"
                print(f"{nome:14} {m:>9.2f} {feito:>10,} {r['correlacao']:>+7.3f} "
                      f"{r['pct_canto']:>7.3f}  {marca}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
