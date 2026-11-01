"""Estatistica robusta, compartilhada pelas camadas de analise.

Mediana e MAD em vez de media e desvio padrao, por um motivo que importa aqui:
media e desvio padrao sao arrastados pelo proprio ponto que se quer detectar.
Uma secao com voto inventado puxa a media na direcao dela e infla o desvio, e
o resultado e que ela deixa de parecer distante da referencia que ela mesma
contaminou. A mediana nao se move por isso.

O fator 0.6745 converte o MAD para a escala do desvio padrao de uma normal,
de modo que o escore seja lido na regua habitual. O corte de 3.5 e a
recomendacao de Iglewicz e Hoaglin para o escore modificado.

## Quando o MAD e zero

Acontece quando mais da metade das unidades tem exatamente o mesmo valor --
comum em contagem pequena e inteira. Dividir por zero daria infinito e
marcaria toda a amostra como desvio. Ha duas saidas, e as duas estao aqui
porque servem a casos diferentes:

- `escore` devolve 0.0, isto e, "esta amostra nao tem dispersao e eu nao
  classifico nada nela". Conservador, e o certo quando um falso positivo
  custa credibilidade.
- `escore_com_sigma` cai para o desvio padrao. Estimador pior, mas devolve
  alguma ordenacao em vez de nenhuma -- util quando a amostra inteira e um
  bloco igual com poucos pontos fora.
"""
from __future__ import annotations

from collections.abc import Sequence

#: Converte MAD para a escala do desvio padrao de uma normal.
FATOR_MAD = 0.6745

#: Iglewicz e Hoaglin para o escore modificado; o segundo e corte do painel.
Z_ATENCAO = 3.5
Z_DESVIO = 6.0


def mediana(valores: Sequence[float]) -> float:
    s = sorted(valores)
    n = len(s)
    if n == 0:
        return 0.0
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def mediana_e_mad(valores: Sequence[float]) -> tuple[float, float]:
    m = mediana(valores)
    return m, mediana([abs(x - m) for x in valores])


def escore(x: float, centro: float, mad: float) -> float:
    """Escore robusto modificado. Zero quando a amostra nao tem dispersao."""
    if mad <= 0:
        return 0.0
    return FATOR_MAD * (x - centro) / mad


def escore_com_sigma(x: float, valores: Sequence[float]) -> float:
    """Como `escore`, mas cai para o desvio padrao quando o MAD e zero."""
    centro, mad = mediana_e_mad(valores)
    if mad > 0:
        return FATOR_MAD * (x - centro) / mad
    if not valores:
        return 0.0
    media = sum(valores) / len(valores)
    variancia = sum((v - media) ** 2 for v in valores) / len(valores)
    sigma = variancia**0.5
    return (x - media) / sigma if sigma > 0 else 0.0


def classe(z: float) -> str | None:
    """Classificacao do painel. Nunca "fraude"/"sem fraude"."""
    a = abs(z)
    if a >= Z_DESVIO:
        return "DESVIO ESTATISTICO"
    if a >= Z_ATENCAO:
        return "ATENCAO"
    return None


def pearson(a: Sequence[float], b: Sequence[float]) -> float:
    """Correlacao linear. Zero quando um dos lados nao varia."""
    n = len(a)
    if n < 3 or n != len(b):
        return 0.0
    ma, mb = sum(a) / n, sum(b) / n
    num = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    da = sum((x - ma) ** 2 for x in a) ** 0.5
    db = sum((y - mb) ** 2 for y in b) ** 0.5
    return num / (da * db) if da > 0 and db > 0 else 0.0
