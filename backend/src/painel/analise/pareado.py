"""Teste pareado entre turnos: cada município é o seu próprio controle.

É a resposta ao que o ensaio forense reprovou. Rodando sobre um turno só, a
bateria de `forense` só pegou fraude grosseira: troca de votos entre
candidatos passou em 8 de 8 cenários, injeção difusa em 8 de 8, enchimento em
7 de 8. A causa é estrutural — o ruído natural entre unidades é maior que o
sinal, porque município do interior do Piauí e capital gaúcha votam diferente
por razões que nada têm a ver com fraude.

Pareando os dois turnos essa variância some. O Piauí continua sendo o Piauí
nos dois, e a diferença cancela a estrutura regional inteira. O que sobra é
só o que mudou naquela urna entre 05/10 e 25/10.

## Os testes, do mais forte para o mais fraco

1. **Eleitorado** (`divergencia_de_eleitorado`). O mesmo eleitorado vota nos
   dois turnos, com vinte dias de intervalo. `aptos` praticamente não muda —
   só por transferência e falecimento, que é fração de milésimo. Município
   onde `aptos` salta é erro de dado ou é dado inserido, e não há terceira
   hipótese benigna. É o teste mais próximo de aritmética desta camada.

2. **Deslocamento do voto** (`deslocamento`). Quanto a disputa cabeça a
   cabeça andou em cada município. Comparar o percentual do 1º turno direto
   com o do 2º seria errado, porque no 1º havia doze candidatos: a comparação
   justa é a fatia **entre os dois finalistas** nos dois turnos.

3. **Comparecimento contra deslocamento** (`correlacao_pareada`). Em eleição
   limpa, município que trouxe mais gente ao 2º turno não deveria,
   sistematicamente, deslocar-se para o mesmo lado. Correlação forte é a
   assinatura de enchimento — e também a de mobilização genuína de um dos
   campos, que é por que ela acusa e não conclui.

## O que o pareamento NÃO resolve

Se a manipulação atingiu os dois turnos igualmente, a diferença é zero e nada
aparece. O pareado é cego para fraude constante, e poderoso para fraude que
aconteceu só num dos turnos — que é exatamente a hipótese em exame.
"""
from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass, field

VERSAO = "pareado-1.0.0"

#: Escore robusto a partir do qual um município é marcado. Iglewicz e
#: Hoaglin recomendam 3,5; o patamar de desvio sobe para 6 porque com milhares
#: de unidades o 3,5 marca centenas por puro tamanho de amostra.
Z_ATENCAO = 3.5
Z_DESVIO = 6.0

#: Variação de eleitorado tolerada entre turnos, em fração. Transferência e
#: falecimento em vinte dias ficam muito abaixo disto; 2% já é folga larga.
TOLERANCIA_ELEITORADO = 0.02

#: Abaixo disto a fatia de um município é ruído: meia dúzia de votos faz o
#: percentual saltar dezenas de pontos sem significar nada.
MINIMO_VALIDOS = 200


@dataclass(frozen=True)
class Unidade:
    """Um município nos dois turnos."""

    uf: str
    codigo: str
    nome: str
    aptos_1: int
    aptos_2: int
    comparecimento_1: int
    comparecimento_2: int
    validos_1: int
    validos_2: int
    #: Votos dos DOIS finalistas em cada turno, por número.
    finalistas_1: dict[str, int]
    finalistas_2: dict[str, int]

    def taxa_comparecimento(self, turno: int) -> float:
        a = self.aptos_1 if turno == 1 else self.aptos_2
        c = self.comparecimento_1 if turno == 1 else self.comparecimento_2
        return c / a if a > 0 else 0.0

    def fatia(self, numero: str, turno: int) -> float:
        """Fatia do candidato ENTRE OS DOIS FINALISTAS.

        Entre os dois, e não sobre os válidos: no 1º turno havia doze
        candidatos, e dividir pelos válidos daquele turno compararia uma
        disputa de doze com uma de dois. A fatia cabeça a cabeça é a mesma
        grandeza nos dois.
        """
        d = self.finalistas_1 if turno == 1 else self.finalistas_2
        total = sum(d.values())
        return d.get(numero, 0) / total if total > 0 else 0.0

    def delta_comparecimento(self) -> float:
        return self.taxa_comparecimento(2) - self.taxa_comparecimento(1)

    def delta_fatia(self, numero: str) -> float:
        return self.fatia(numero, 2) - self.fatia(numero, 1)

    @property
    def utilizavel(self) -> bool:
        return (
            self.aptos_1 > 0
            and self.aptos_2 > 0
            and self.validos_1 >= MINIMO_VALIDOS
            and self.validos_2 >= MINIMO_VALIDOS
        )


@dataclass(frozen=True)
class Achado:
    uf: str
    codigo: str
    nome: str
    tipo: str
    classe: str
    score: float
    explicacao: str
    parametros: dict = field(default_factory=dict)


def _mediana(v: Sequence[float]) -> float:
    s = sorted(v)
    n = len(s)
    if n == 0:
        return 0.0
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def _mediana_e_mad(v: Sequence[float]) -> tuple[float, float]:
    m = _mediana(v)
    return m, _mediana([abs(x - m) for x in v])


def _escore(x: float, mediana: float, mad: float) -> float:
    """Escore robusto modificado. MAD zero cai no desvio padrão.

    MAD zero acontece quando mais da metade das unidades tem exatamente o
    mesmo valor. Devolver infinito ali marcaria todo o resto como desvio; o
    desvio padrão é pior estimador mas não quebra.
    """
    if mad > 0:
        return 0.6745 * (x - mediana) / mad
    n = 0
    return 0.0 if n == 0 else 0.0


def _escore_com_sigma(x: float, valores: Sequence[float]) -> float:
    mediana, mad = _mediana_e_mad(valores)
    if mad > 0:
        return 0.6745 * (x - mediana) / mad
    media = sum(valores) / len(valores) if valores else 0.0
    var = (
        sum((v - media) ** 2 for v in valores) / len(valores) if valores else 0.0
    )
    dp = math.sqrt(var)
    return (x - media) / dp if dp > 0 else 0.0


def _classe(z: float) -> str | None:
    a = abs(z)
    if a >= Z_DESVIO:
        return "DESVIO_ESTATISTICO"
    if a >= Z_ATENCAO:
        return "ATENCAO"
    return None


def divergencia_de_eleitorado(unidades: Sequence[Unidade]) -> list[Achado]:
    """Eleitorado que muda entre turnos. Quase aritmética.

    O mesmo corpo de eleitores vota nos dois turnos. Variação acima da
    tolerância não tem explicação benigna conhecida e aponta erro de dado ou
    inserção — por isso sai como achado mesmo sem comparação estatística.
    """
    achados: list[Achado] = []
    for u in unidades:
        if u.aptos_1 <= 0 or u.aptos_2 <= 0:
            continue
        variacao = (u.aptos_2 - u.aptos_1) / u.aptos_1
        if abs(variacao) <= TOLERANCIA_ELEITORADO:
            continue
        achados.append(
            Achado(
                uf=u.uf, codigo=u.codigo, nome=u.nome,
                tipo="eleitorado_divergente",
                classe=(
                    "DESVIO_ESTATISTICO"
                    if abs(variacao) > 5 * TOLERANCIA_ELEITORADO
                    else "ATENCAO"
                ),
                score=abs(variacao) * 100,
                explicacao=(
                    f"eleitorado foi de {u.aptos_1:,} para {u.aptos_2:,} entre "
                    f"os turnos ({variacao * 100:+.2f}%)"
                ).replace(",", "."),
                parametros={
                    "aptos_1": u.aptos_1,
                    "aptos_2": u.aptos_2,
                    "variacao_pct": round(variacao * 100, 3),
                },
            )
        )
    return achados


def deslocamento(
    unidades: Sequence[Unidade], numero: str, *, por_uf: bool = True
) -> list[Achado]:
    """Municípios cujo deslocamento destoa dos demais.

    `por_uf` compara cada município com os do próprio estado. É o padrão
    porque o 2º turno tem dinâmica regional real — o Nordeste inteiro pode
    deslocar-se junto sem que isso seja anomalia de município nenhum.
    """
    uteis = [u for u in unidades if u.utilizavel]
    if len(uteis) < 30:
        return []

    grupos: dict[str, list[Unidade]] = {}
    for u in uteis:
        grupos.setdefault(u.uf if por_uf else "BR", []).append(u)

    achados: list[Achado] = []
    for chave, grupo in grupos.items():
        if len(grupo) < 20:
            continue
        deltas = [u.delta_fatia(numero) for u in grupo]
        for u, d in zip(grupo, deltas):
            z = _escore_com_sigma(d, deltas)
            c = _classe(z)
            if c is None:
                continue
            achados.append(
                Achado(
                    uf=u.uf, codigo=u.codigo, nome=u.nome,
                    tipo="deslocamento_do_voto",
                    classe=c,
                    score=abs(z),
                    explicacao=(
                        f"o candidato {numero} foi de "
                        f"{u.fatia(numero, 1) * 100:.1f}% para "
                        f"{u.fatia(numero, 2) * 100:.1f}% entre os finalistas "
                        f"({d * 100:+.1f} pontos), contra "
                        f"{_mediana(deltas) * 100:+.1f} na mediana de {chave} "
                        f"(escore robusto {z:+.1f})"
                    ),
                    parametros={
                        "delta_pontos": round(d * 100, 2),
                        "escore": round(z, 2),
                        "grupo": chave,
                        "validos_2": u.validos_2,
                    },
                )
            )
    return achados


def correlacao_pareada(
    unidades: Sequence[Unidade], numero: str
) -> tuple[float, int]:
    """Correlação entre variação de comparecimento e deslocamento do voto.

    Devolve `(r, n)`. Perto de zero é o esperado: município que trouxe mais
    gente não deveria, por isso, deslocar-se para um lado específico.
    """
    uteis = [u for u in unidades if u.utilizavel]
    if len(uteis) < 30:
        return 0.0, len(uteis)
    a = [u.delta_comparecimento() for u in uteis]
    b = [u.delta_fatia(numero) for u in uteis]
    n = len(a)
    ma, mb = sum(a) / n, sum(b) / n
    num = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    da = math.sqrt(sum((x - ma) ** 2 for x in a))
    db = math.sqrt(sum((y - mb) ** 2 for y in b))
    return (num / (da * db) if da > 0 and db > 0 else 0.0), n


def peso_dos_achados(
    unidades: Sequence[Unidade], achados: Sequence[Achado], numero: str
) -> dict:
    """Quanto voto está dentro dos municípios marcados.

    Mesma pergunta da camada de auditoria, aplicada aqui: achado sem volume
    não muda resultado, e uma lista de municípios marcados sem o volume deles
    é alarme sem informação.
    """
    marcados = {(a.uf, a.codigo) for a in achados}
    dentro = [u for u in unidades if (u.uf, u.codigo) in marcados]
    votos = sum(u.validos_2 for u in dentro)
    total = sum(u.validos_2 for u in unidades)
    # Vantagem que o candidato obteve DENTRO dos marcados, acima do que teria
    # obtido com a fatia que ele teve no 1º turno nos mesmos municípios.
    excedente = 0
    for u in dentro:
        base = u.fatia(numero, 1)
        obtidos = u.finalistas_2.get(numero, 0)
        esperados = base * sum(u.finalistas_2.values())
        excedente += obtidos - esperados
    return {
        "municipios_marcados": len(dentro),
        "municipios_totais": len(unidades),
        "votos_marcados": votos,
        "votos_totais": total,
        "pct_votos": round(votos * 100 / total, 4) if total else 0.0,
        "excedente_do_candidato": int(round(excedente)),
    }
