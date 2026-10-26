"""Forense eleitoral sobre dados de secao.

Implementa a bateria consagrada na literatura de *election forensics*. Todos
estes testes exigem a distribuicao entre secoes; nenhum deles existe sobre o
agregado nacional, que e onde o painel vinha operando.

## Os testes, e o que cada um procura

1. **Impossibilidades** (`impossibilidades`). Secao com mais comparecimento do
   que eleitor apto, ou mais voto do que comparecimento. Nao e estatistica, e
   aritmetica: qualquer ocorrencia e erro de dado ou adulteracao, sem terceira
   hipotese. E o unico teste desta lista cujo achado nao admite causa benigna.

2. **Impressao digital de Klimek** (`impressao_digital`). Distribuicao
   conjunta de comparecimento e votacao do vencedor, por secao. Em eleicao
   limpa forma uma nuvem unica, aproximadamente gaussiana. Fraude incremental
   -- encher urnas existentes -- estica a nuvem na diagonal rumo ao canto de
   100%/100%. Fraude extrema -- substituir secoes inteiras -- cria um segundo
   aglomerado destacado naquele canto.

3. **Correlacao comparecimento x voto** (`correlacao_comparecimento`). Em
   eleicao limpa o comparecimento nao prediz em quem se vota, e a correlacao
   fica perto de zero. Correlacao alta e positiva com o vencedor e a
   assinatura classica de enchimento de urna. Atencao a uma armadilha: em pais
   com heterogeneidade regional forte, parte da correlacao e genuina -- regiao
   com comparecimento alto pode simplesmente votar diferente. Por isso o teste
   tambem roda DENTRO de cada UF, onde essa confusao e menor.

4. **Ultimo digito** (`ultimo_digito`). Beber e Scacco: o ultimo digito de uma
   contagem grande deve ser uniforme, porque nada na realidade prefere o 7 ao
   3. Numero inventado por pessoa tende a repetir digitos de preferencia. Tem
   poder estatistico baixo -- detecta fabricacao manual grosseira, nao
   manipulacao por programa -- e por isso nunca decide sozinho.

5. **Numeros redondos** (`numeros_redondos`). Excesso de contagens terminadas
   em 0 ou 5, ou de percentuais redondos, sugere arredondamento humano ou
   preenchimento por meta.

## O que nenhum deles faz

Nenhum prova fraude, e nenhum prova ausencia de fraude. Sao peneiras: dizem
onde olhar. Manipulacao feita no totalizador, depois que a urna assinou o
boletim, nao aparece em teste nenhum sobre os numeros publicados -- so a
comparacao com o boletim assinado alcanca isso.

E ha uma armadilha estatistica que vale nomear: com 500 mil secoes, qualquer
teste encontra desvios significativos, porque poder estatistico cresce com a
amostra. O que importa nao e se o desvio e significativo, e se ele e grande e
se tem volume para mudar algo -- que e o que a camada de auditoria mede.
"""
from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass, field

VERSAO = "forense-1.0.0"


@dataclass(frozen=True)
class Secao:
    """Uma urna, reduzida ao que os testes usam."""

    uf: str
    municipio: str
    zona: int
    secao: int
    aptos: int
    comparecimento: int
    votos_nominais: int
    brancos: int
    nulos: int
    por_candidato: dict[str, int]

    @property
    def total_votos(self) -> int:
        return self.votos_nominais + self.brancos + self.nulos

    @property
    def taxa_comparecimento(self) -> float:
        return self.comparecimento / self.aptos if self.aptos > 0 else 0.0

    def fatia(self, numero: str) -> float:
        """Fatia do candidato nos votos nominais desta secao."""
        if self.votos_nominais <= 0:
            return 0.0
        return self.por_candidato.get(numero, 0) / self.votos_nominais


@dataclass(frozen=True)
class Impossibilidade:
    uf: str
    municipio: str
    zona: int
    secao: int
    tipo: str
    detalhe: str


@dataclass(frozen=True)
class ResultadoTeste:
    """Saida comum: um numero, uma leitura e a faixa esperada."""

    nome: str
    valor: float
    esperado: str
    leitura: str
    #: Classificacao propria do painel, nunca "fraude"/"sem fraude".
    classe: str = "NORMAL"
    detalhes: dict = field(default_factory=dict)


def impossibilidades(secoes: Sequence[Secao]) -> list[Impossibilidade]:
    """Violacoes aritmeticas. Sem causa benigna possivel."""
    achados: list[Impossibilidade] = []
    for s in secoes:
        if s.aptos > 0 and s.comparecimento > s.aptos:
            achados.append(
                Impossibilidade(
                    s.uf, s.municipio, s.zona, s.secao,
                    "comparecimento_maior_que_aptos",
                    f"{s.comparecimento} compareceram em secao de {s.aptos} aptos",
                )
            )
        if s.comparecimento > 0 and s.total_votos > s.comparecimento:
            achados.append(
                Impossibilidade(
                    s.uf, s.municipio, s.zona, s.secao,
                    "votos_maiores_que_comparecimento",
                    f"{s.total_votos} votos para {s.comparecimento} presentes",
                )
            )
    return achados


def _pearson(a: Sequence[float], b: Sequence[float]) -> float:
    n = len(a)
    if n < 3:
        return 0.0
    ma, mb = sum(a) / n, sum(b) / n
    num = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    da = math.sqrt(sum((x - ma) ** 2 for x in a))
    db = math.sqrt(sum((y - mb) ** 2 for y in b))
    return num / (da * db) if da > 0 and db > 0 else 0.0


def correlacao_comparecimento(
    secoes: Sequence[Secao], numero: str, *, minimo_aptos: int = 50
) -> ResultadoTeste:
    """Correlacao entre taxa de comparecimento e fatia do candidato.

    `minimo_aptos` descarta secoes minusculas, onde a fatia e ruido: uma secao
    de 12 eleitores produz percentuais de 0 ou 100 que dominariam a conta sem
    dizer nada sobre comportamento eleitoral.
    """
    uteis = [s for s in secoes if s.aptos >= minimo_aptos and s.votos_nominais > 0]
    if len(uteis) < 30:
        return ResultadoTeste(
            nome="correlacao comparecimento x voto",
            valor=0.0,
            esperado="perto de 0",
            leitura="secoes insuficientes para o teste",
            classe="NAO_APLICAVEL",
        )
    r = _pearson(
        [s.taxa_comparecimento for s in uteis], [s.fatia(numero) for s in uteis]
    )
    # Limiares deliberadamente frouxos. A literatura associa enchimento de urna
    # a correlacoes fortes (0,5 e acima); valores modestos sao esperados por
    # heterogeneidade regional genuina e nao dizem nada sozinhos.
    if abs(r) >= 0.5:
        classe, leitura = "DESVIO_ESTATISTICO", (
            "correlacao forte: e a assinatura associada a enchimento de urna, "
            "mas tambem ao caso em que regioes de comparecimento alto votam "
            "mesmo diferente. Precisa ser verificada dentro de cada UF."
        )
    elif abs(r) >= 0.3:
        classe, leitura = "ATENCAO", (
            "correlacao moderada: compativel com heterogeneidade regional, "
            "comum em pais continental"
        )
    else:
        classe, leitura = "NORMAL", (
            "comparecimento praticamente nao prediz em quem se vota, que e o "
            "esperado numa eleicao sem enchimento de urna"
        )
    return ResultadoTeste(
        nome="correlacao comparecimento x voto",
        valor=round(r, 4),
        esperado="perto de 0",
        leitura=leitura,
        classe=classe,
        detalhes={"secoes": len(uteis), "candidato": numero},
    )


def ultimo_digito(valores: Sequence[int], *, minimo: int = 10) -> ResultadoTeste:
    """Uniformidade do ultimo digito (Beber e Scacco).

    `minimo` exclui contagens pequenas: em numero de um digito o "ultimo
    digito" e o proprio numero, e a distribuicao dele reflete o tamanho das
    secoes, nao preferencia de quem o escreveu.
    """
    uteis = [v for v in valores if v >= minimo]
    n = len(uteis)
    if n < 100:
        return ResultadoTeste(
            nome="ultimo digito",
            valor=0.0,
            esperado="qui-quadrado abaixo de 21,67 (9 g.l., 1%)",
            leitura="observacoes insuficientes",
            classe="NAO_APLICAVEL",
        )
    contagem = [0] * 10
    for v in uteis:
        contagem[v % 10] += 1
    esperado = n / 10
    qui = sum((c - esperado) ** 2 / esperado for c in contagem)
    # 9 graus de liberdade: 16,92 a 5%, 21,67 a 1%.
    if qui > 21.67:
        classe = "DESVIO_ESTATISTICO"
        leitura = (
            "ultimo digito desviou do uniforme. Com centenas de milhares de "
            "secoes o teste fica sensivel a qualquer irregularidade, inclusive "
            "benigna: veja o tamanho do desvio, nao so a significancia."
        )
    elif qui > 16.92:
        classe = "ATENCAO"
        leitura = "desvio leve do uniforme"
    else:
        classe = "NORMAL"
        leitura = "ultimo digito compativel com uniforme, como se espera"
    return ResultadoTeste(
        nome="ultimo digito",
        valor=round(qui, 2),
        esperado="qui-quadrado abaixo de 21,67 (9 g.l., 1%)",
        leitura=leitura,
        classe=classe,
        detalhes={
            "observacoes": n,
            "frequencias": {str(d): contagem[d] for d in range(10)},
        },
    )


def numeros_redondos(valores: Sequence[int], *, minimo: int = 10) -> ResultadoTeste:
    """Excesso de contagens terminadas em 0 ou 5.

    Preenchimento humano por meta deixa esse rastro. O esperado e 20% das
    observacoes, que e a fatia de dois digitos entre dez.
    """
    uteis = [v for v in valores if v >= minimo]
    n = len(uteis)
    if n < 100:
        return ResultadoTeste(
            nome="numeros redondos",
            valor=0.0,
            esperado="perto de 20%",
            leitura="observacoes insuficientes",
            classe="NAO_APLICAVEL",
        )
    redondos = sum(1 for v in uteis if v % 10 in (0, 5))
    pct = redondos * 100 / n
    # Desvio padrao da proporcao sob o nulo, em pontos percentuais.
    sigma = math.sqrt(0.2 * 0.8 / n) * 100
    z = (pct - 20) / sigma if sigma > 0 else 0.0
    if abs(z) > 5:
        classe = "DESVIO_ESTATISTICO"
    elif abs(z) > 3:
        classe = "ATENCAO"
    else:
        classe = "NORMAL"
    return ResultadoTeste(
        nome="numeros redondos",
        valor=round(pct, 3),
        esperado="perto de 20%",
        leitura=(
            f"{pct:.2f}% das contagens terminam em 0 ou 5, contra 20% "
            f"esperados (escore {z:+.1f})"
        ),
        classe=classe,
        detalhes={"observacoes": n, "escore": round(z, 2)},
    )


def impressao_digital(
    secoes: Sequence[Secao], numero: str, *, passos: int = 20,
    minimo_aptos: int = 50,
) -> dict:
    """Histograma conjunto de comparecimento e votacao, para a tela.

    Grade `passos` x `passos` sobre [0,1] nos dois eixos. Em eleicao limpa, uma
    nuvem unica; fraude incremental estica rumo ao canto superior direito, e
    substituicao de secoes cria um aglomerado destacado la.

    Devolve tambem `canto`, a fracao de secoes com comparecimento e votacao
    ambos acima de 90% -- o numero que resume o canto suspeito.
    """
    grade = [[0] * passos for _ in range(passos)]
    uteis = [s for s in secoes if s.aptos >= minimo_aptos and s.votos_nominais > 0]
    canto = 0
    for s in uteis:
        t = min(0.999, max(0.0, s.taxa_comparecimento))
        v = min(0.999, max(0.0, s.fatia(numero)))
        grade[int(v * passos)][int(t * passos)] += 1
        if t >= 0.9 and v >= 0.9:
            canto += 1
    return {
        "passos": passos,
        "grade": grade,
        "secoes": len(uteis),
        "canto": canto,
        "pct_canto": round(canto * 100 / len(uteis), 4) if uteis else 0.0,
        "candidato": numero,
    }
