"""Auditoria do equipamento e do caminho do dado, secao por secao.

As outras camadas perguntam se o numero fecha. Esta pergunta outra coisa: se
o dado chegou pelo caminho normal. O boletim de urna responde isso porque
traz, junto da contagem, a identidade da urna que a produziu, a carga que ela
recebeu, os instantes em que foi aberta e encerrada, quando o boletim saiu e
quando chegou -- e quantos eleitores com biometria cadastrada **nao** foram
habilitados por ela.

## Os testes, e o que cada um procura

1. **Censo** (`censo`). Quantas secoes em cada tipo de urna (apurada, nao
   apurada, anulada, nao instalada), quantas passaram por junta apuradora,
   quantas tem secao agregada. Nao e estatistica, e contagem -- mas e a
   contagem que delimita por onde a manipulacao poderia ter entrado sem
   aparecer na aritmetica. Secao anulada e secao apurada por junta sao os dois
   pontos onde a lei admite intervencao humana no resultado.

2. **Biometria** (`biometria`). A coluna
   `QT_ELEI_BIOM_SEM_HABILITACAO` conta, por secao, os eleitores que tinham
   biometria cadastrada e **nao** foram liberados por ela -- a conferencia
   falhou e a liberacao veio por outro meio, tipicamente o presidente da mesa.
   Nao mede fraude: mede quantas vezes a conferencia de identidade foi
   contornada, legalmente. A pergunta auditavel e se as secoes onde ela foi
   mais contornada votaram diferente das outras. Se votaram igual, a hipotese
   de uso dessa porta para inserir voto morre ali.

3. **Equipamento** (`equipamento`). A mesma urna aparecendo em duas secoes,
   ou carga datada depois da vespera do pleito. A primeira e impossibilidade
   fisica; a segunda, anomalia de procedimento.

4. **Cronologia** (`cronologia`). Encerramento fora da hora da propria UF,
   demora entre encerrar e emitir o boletim, demora entre emitir e chegar a
   totalizacao. E aqui que uma pausa na divulgacao deixa de ser rumor e passa
   a ser medida: cada secao tem o seu proprio horario de chegada.

5. **Janela** (`janela`). Dado um intervalo, separa as secoes que chegaram
   dentro dele e compara a votacao delas com a de todas as outras. Serve para
   testar diretamente a suspeita "o que entrou durante a pausa veio diferente".

6. **Biometria pareada** (`biometria_pareada`). O teste mais forte daqui. A
   MESMA secao nos dois turnos: mesma populacao, mesma digital, mesmo
   cadastro, quinze dias de distancia. Pergunta se as secoes onde a
   conferencia de identidade passou a ser mais contornada sao as secoes onde o
   voto mais andou. Pareando, a variacao estrutural que afoga o teste nacional
   cancela.

## O que o flashcard nao e

`CD_FLASHCARD_URNA_EFETIVADA` parece numero de serie e **nao e**. Medido nos
dados do 2o turno: 229.788 secoes para 10.250 codigos distintos, o mais
comum repetido 125 vezes. E codigo de lote, nao de peca. Um teste de
"flashcard duplicado" acusaria 220 mil secoes e nao significaria nada; por
isso aqui o flashcard entra como **agrupador** -- se uma anomalia se concentra
num lote de equipamento, isso e um achado de hardware --, nunca como
identificador unico.

O numero da urna, esse sim, foi medido unico: 229.788 secoes, 229.788 urnas
distintas. O teste de urna repetida e valido, e dar zero e resultado.

## O que nenhum deles faz

Nenhum prova fraude. Biometria contornada tem causa benigna abundante --
digital gasta, idoso, trabalhador manual, cadastro antigo -- e varia por
regiao de forma legitima. Por isso a comparacao principal e DENTRO do
municipio, onde a populacao e o equipamento sao parecidos, e nunca entre
municipios distantes.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from painel.analise.robusto import (
    Z_ATENCAO,
    classe,
    mediana,
    mediana_e_mad,
    pearson,
)

VERSAO = "urna-1.0.0"

#: Secoes com menos presentes que isto ficam fora das taxas: a razao
#: biometria/comparecimento num denominador pequeno salta por acidente.
MINIMO_COMPARECIMENTO = 50

#: Municipios com menos secoes que isto nao servem de referencia interna --
#: mediana e MAD sobre tres pontos nao descrevem nada.
MINIMO_SECOES_NO_MUNICIPIO = 10

#: Tipos de urna, como o TSE define em `_leiame-boletimurnaweb.pdf`.
TIPO_URNA = {
    1: "Apurada",
    2: "Nao apurada",
    3: "Anulada e apurada em separado",
    4: "Anulada",
    5: "Nao instalada",
}

#: Junta e turma vem com -1 quando a secao nao passou por apuracao humana.
SEM_JUNTA = -1


@dataclass(frozen=True, slots=True)
class Urna:
    """Uma secao com o equipamento que a atendeu e os horarios dela.

    `slots=True` nao e enfeite: sao meio milhao de instancias por pleito, e o
    `__dict__` de cada uma custaria algumas centenas de MB numa VM de 2 GB
    que tambem roda o Postgres.
    """

    uf: str
    municipio: str
    municipio_nome: str
    zona: int
    secao: int
    aptos: int
    comparecimento: int
    votos_nominais: int
    brancos: int
    nulos: int
    por_candidato: dict[str, int]

    local: int | None = None
    tipo_urna: int | None = None
    biometria_sem_habilitacao: int | None = None
    abstencoes: int | None = None
    numero: str | None = None
    carga: str | None = None
    flashcard: str | None = None
    carga_em: datetime | None = None
    aberta_em: datetime | None = None
    encerrada_em: datetime | None = None
    emitido_em: datetime | None = None
    recebido_em: datetime | None = None
    junta: int | None = None
    turma: int | None = None
    agregadas: str | None = None

    @property
    def chave(self) -> str:
        return f"{self.uf}-{self.municipio}-{self.zona}-{self.secao}"

    @property
    def taxa_biometria(self) -> float | None:
        """Fracao dos presentes que nao foi habilitada pela biometria."""
        if self.biometria_sem_habilitacao is None or self.comparecimento <= 0:
            return None
        return self.biometria_sem_habilitacao / self.comparecimento

    def fatia(self, numero: str) -> float:
        if self.votos_nominais <= 0:
            return 0.0
        return self.por_candidato.get(numero, 0) / self.votos_nominais

    @property
    def espera_emissao(self) -> float | None:
        """Minutos entre encerrar a urna e emitir o boletim."""
        return _minutos(self.encerrada_em, self.emitido_em)

    @property
    def espera_transmissao(self) -> float | None:
        """Minutos entre emitir o boletim e ele chegar a totalizacao."""
        return _minutos(self.emitido_em, self.recebido_em)


def _minutos(de: datetime | None, ate: datetime | None) -> float | None:
    if de is None or ate is None:
        return None
    return (ate - de).total_seconds() / 60.0


def _antes(quando: datetime, marco: datetime) -> bool:
    """Compara dois instantes tolerando um ingenuo e o outro com fuso.

    O banco devolve com fuso; um marco construido em teste, sem. Os dois lados
    descrevem o mesmo relogio -- o da urna, local --, entao a conversao certa
    e empresta o fuso de quem tem para quem nao tem. Sem isto a comparacao
    levanta TypeError no meio da bateria, que foi exatamente o que aconteceu.
    """
    if (quando.tzinfo is None) != (marco.tzinfo is None):
        if quando.tzinfo is None:
            quando = quando.replace(tzinfo=marco.tzinfo)
        else:
            marco = marco.replace(tzinfo=quando.tzinfo)
    return quando < marco


@dataclass(frozen=True)
class Achado:
    """Uma secao sinalizada, com o porque em numero e em palavra."""

    chave: str
    uf: str
    municipio_nome: str
    zona: int
    secao: int
    tipo: str
    escore: float
    classe: str
    detalhe: str
    comparecimento: int = 0


# ---------------------------------------------------------------------------
# 1. Censo
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Censo:
    """Contagem factual. Nenhuma inferencia."""

    secoes: int
    por_tipo: dict[str, int]
    comparecimento_por_tipo: dict[str, int]
    com_junta: int
    comparecimento_com_junta: int
    com_agregadas: int
    sem_metadado: int

    @property
    def fora_do_ordinario(self) -> int:
        """Secoes cujo voto nao entrou pelo caminho de uma urna apurada."""
        return self.secoes - self.por_tipo.get(TIPO_URNA[1], 0)


def censo(urnas: Sequence[Urna]) -> Censo:
    por_tipo: Counter[str] = Counter()
    comp_tipo: Counter[str] = Counter()
    com_junta = comp_junta = com_agregadas = sem_metadado = 0

    for u in urnas:
        if u.tipo_urna is None:
            sem_metadado += 1
            continue
        nome = TIPO_URNA.get(u.tipo_urna, f"Desconhecido ({u.tipo_urna})")
        por_tipo[nome] += 1
        comp_tipo[nome] += u.comparecimento
        if u.junta is not None and u.junta != SEM_JUNTA:
            com_junta += 1
            comp_junta += u.comparecimento
        if u.agregadas:
            com_agregadas += 1

    return Censo(
        secoes=len(urnas),
        por_tipo=dict(por_tipo),
        comparecimento_por_tipo=dict(comp_tipo),
        com_junta=com_junta,
        comparecimento_com_junta=comp_junta,
        com_agregadas=com_agregadas,
        sem_metadado=sem_metadado,
    )


# ---------------------------------------------------------------------------
# 2. Biometria
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class Ponto:
    """Uma secao reduzida ao par (taxa, voto), para o teste nacional.

    Existe por memoria. O teste de decis e a correlacao precisam de TODAS as
    secoes do pais ordenadas juntas, mas nao precisam do resto do objeto:
    cinco numeros por secao em vez de vinte e seis campos e um dicionario. A
    camada de API acumula estes pontos UF a UF e chama `decis_de` e
    `correlacao_de` no fim, sem nunca ter o pais inteiro em `Urna`.
    """

    taxa: float
    fatia: float
    nominais: int
    do_vencedor: int
    comparecimento: int


@dataclass(frozen=True)
class Decil:
    """Uma fatia de dez por cento das secoes, ordenadas pela taxa."""

    ordem: int
    taxa_minima: float
    taxa_maxima: float
    secoes: int
    comparecimento: int
    fatia_vencedor: float


def pontos(
    urnas: Sequence[Urna],
    vencedor: str,
    *,
    minimo_comparecimento: int = MINIMO_COMPARECIMENTO,
) -> list[Ponto]:
    """Reduz as secoes utilizaveis ao par (taxa de biometria, voto)."""
    return [
        Ponto(
            taxa=u.taxa_biometria or 0.0,
            fatia=u.fatia(vencedor),
            nominais=u.votos_nominais,
            do_vencedor=u.por_candidato.get(vencedor, 0),
            comparecimento=u.comparecimento,
        )
        for u in urnas
        if u.taxa_biometria is not None
        and u.comparecimento >= minimo_comparecimento
        and u.votos_nominais > 0
    ]


def correlacao_de(amostra: Sequence[Ponto]) -> float:
    return pearson([p.taxa for p in amostra], [p.fatia for p in amostra])


def decis_de(amostra: Sequence[Ponto]) -> list[Decil]:
    """Ordena pela taxa e compara a votacao de cada decimo.

    E a forma mais direta de responder a pergunta: as secoes onde a identidade
    foi menos conferida votaram diferente? A tabela mostra, nao argumenta.

    A fatia de cada decil e ponderada pelos votos, nao pela media das fatias
    das secoes: secao de 40 votos e secao de 400 nao contam igual para o
    resultado, e e do resultado que se trata.
    """
    ordenada = sorted(amostra, key=lambda p: p.taxa)
    n = len(ordenada)
    if n < 10:
        return []

    saida: list[Decil] = []
    for i in range(10):
        corte = ordenada[n * i // 10 : n * (i + 1) // 10]
        if not corte:
            continue
        nominais = sum(p.nominais for p in corte)
        do_vencedor = sum(p.do_vencedor for p in corte)
        saida.append(
            Decil(
                ordem=i + 1,
                taxa_minima=corte[0].taxa,
                taxa_maxima=corte[-1].taxa,
                secoes=len(corte),
                comparecimento=sum(p.comparecimento for p in corte),
                fatia_vencedor=do_vencedor / nominais if nominais else 0.0,
            )
        )
    return saida


@dataclass(frozen=True)
class AnaliseBiometria:
    """A biometria contornada, e se ela anda junto com o voto."""

    secoes_consideradas: int
    taxa_nacional: float
    taxa_mediana: float
    por_uf: dict[str, float]
    #: Mais nao habilitados que presentes: aritmeticamente impossivel.
    impossiveis: list[Achado]
    #: Secoes muito acima da mediana DO PROPRIO MUNICIPIO.
    discrepantes: list[Achado]
    #: Correlacao entre taxa e fatia do vencedor, nacional e dentro de cada UF.
    correlacao: float
    correlacao_por_uf: dict[str, float]
    decis: list[Decil]
    versao: str = VERSAO

    @property
    def amplitude_entre_decis(self) -> float:
        """Diferenca de votacao entre o decil de maior e o de menor taxa.

        E o numero que decide a hipotese. Se as secoes onde a conferencia de
        identidade mais falhou votaram igual as outras, essa porta nao foi
        usada para mover voto -- qualquer que seja a taxa absoluta.
        """
        if len(self.decis) < 2:
            return 0.0
        return self.decis[-1].fatia_vencedor - self.decis[0].fatia_vencedor

    @property
    def leitura(self) -> str:
        d = self.amplitude_entre_decis * 100
        if abs(d) < 1.0:
            return (
                "As secoes onde a biometria mais falhou votaram praticamente "
                "igual as demais. A diferenca entre o decimo mais afetado e o "
                f"menos afetado e de {d:+.2f} ponto percentual."
            )
        if abs(d) < 3.0:
            return (
                f"Diferenca de {d:+.2f} ponto percentual entre os decis "
                "extremos da taxa de biometria contornada. Pequena, e "
                "compativel com diferenca regional de perfil."
            )
        return (
            f"Diferenca de {d:+.2f} pontos percentuais entre os decis extremos "
            "da taxa de biometria contornada. Merece investigacao adicional: "
            "confira se o padrao sobrevive dentro de cada municipio."
        )


def biometria(
    urnas: Sequence[Urna],
    vencedor: str,
    *,
    minimo_comparecimento: int = MINIMO_COMPARECIMENTO,
) -> AnaliseBiometria:
    """Mede a biometria contornada e testa se ela acompanha o voto."""
    impossiveis = [
        Achado(
            u.chave, u.uf, u.municipio_nome, u.zona, u.secao,
            "biometria_maior_que_comparecimento", 0.0, "DESVIO ESTATISTICO",
            f"{u.biometria_sem_habilitacao} nao habilitados para "
            f"{u.comparecimento} presentes",
            u.comparecimento,
        )
        for u in urnas
        if u.biometria_sem_habilitacao is not None
        and u.comparecimento > 0
        and u.biometria_sem_habilitacao > u.comparecimento
    ]

    uteis = [
        u for u in urnas
        if u.taxa_biometria is not None
        and u.comparecimento >= minimo_comparecimento
        and u.votos_nominais > 0
    ]
    if not uteis:
        return AnaliseBiometria(
            0, 0.0, 0.0, {}, impossiveis, [], 0.0, {}, []
        )

    amostra = pontos(uteis, vencedor, minimo_comparecimento=0)
    soma_bio = sum(u.biometria_sem_habilitacao or 0 for u in uteis)
    soma_comp = sum(u.comparecimento for u in uteis)

    por_uf: dict[str, list[Ponto]] = defaultdict(list)
    for u, p in zip(uteis, amostra):
        por_uf[u.uf].append(p)

    return AnaliseBiometria(
        secoes_consideradas=len(uteis),
        taxa_nacional=soma_bio / soma_comp if soma_comp else 0.0,
        taxa_mediana=mediana([p.taxa for p in amostra]),
        por_uf={
            uf: mediana([p.taxa for p in v]) for uf, v in sorted(por_uf.items())
        },
        impossiveis=impossiveis,
        discrepantes=_discrepantes_no_municipio(uteis),
        correlacao=correlacao_de(amostra),
        correlacao_por_uf={
            uf: correlacao_de(v) for uf, v in sorted(por_uf.items())
        },
        decis=decis_de(amostra),
    )


def _discrepantes_no_municipio(urnas: Sequence[Urna]) -> list[Achado]:
    """Secoes com taxa muito acima da mediana do proprio municipio.

    A comparacao e interna de proposito. Entre municipios, a taxa varia por
    motivo legitimo -- idade da populacao, epoca do cadastro biometrico,
    trabalho manual -- e um ranking nacional acusaria o interior inteiro. Duas
    secoes da mesma cidade atendem populacao parecida com equipamento
    parecido, e ai a diferenca precisa de explicacao.
    """
    agrupado: dict[tuple[str, str], list[Urna]] = defaultdict(list)
    for u in urnas:
        agrupado[(u.uf, u.municipio)].append(u)

    achados: list[Achado] = []
    for grupo in agrupado.values():
        if len(grupo) < MINIMO_SECOES_NO_MUNICIPIO:
            continue
        taxas = [u.taxa_biometria or 0.0 for u in grupo]
        centro, mad = mediana_e_mad(taxas)
        if mad <= 0:
            continue
        for u, t in zip(grupo, taxas):
            z = 0.6745 * (t - centro) / mad
            c = classe(z)
            if c is None or z <= 0:
                continue
            achados.append(
                Achado(
                    u.chave, u.uf, u.municipio_nome, u.zona, u.secao,
                    "biometria_acima_do_municipio", z, c,
                    f"{t * 100:.1f}% dos presentes, contra mediana de "
                    f"{centro * 100:.1f}% no municipio",
                    u.comparecimento,
                )
            )
    achados.sort(key=lambda a: -a.escore)
    return achados


# ---------------------------------------------------------------------------
# 3. Equipamento
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class AnaliseEquipamento:
    urnas_distintas: int
    #: Mesmo numero de urna em mais de uma secao, entre as secoes que TIVERAM
    #: urna eletronica. Ali e impossibilidade fisica.
    repetidas: list[tuple[str, list[str]]]
    #: Mesmo numero entre secoes apuradas por junta. Nao e achado: ver
    #: `_tem_urna_eletronica`.
    repetidas_sem_urna: list[tuple[str, list[str]]]
    #: Carga datada do dia do pleito ou depois. A da vespera e rotina e vai
    #: so na contagem.
    carga_tardia: list[Achado]
    carga_na_vespera: int
    #: Lotes de flashcard, para olhar concentracao por hardware.
    lotes: int
    maior_lote: int
    versao: str = VERSAO


def _tem_urna_eletronica(u: Urna) -> bool:
    """A secao foi atendida por urna eletronica, ou contada a mao?

    Descoberto rodando sobre o 2o turno real: vinte e cinco "urnas repetidas"
    apareceram, todas no exterior -- um mesmo numero em dezoito consulados de
    treze a cinquenta e dois eleitores cada, de Accra a Katmandu. Os boletins
    sao todos diferentes, portanto nao e dado duplicado; o que eles tem em
    comum e `junta` preenchida e `aberta_em`/`encerrada_em` vazios. Sao secoes
    apuradas por junta, sem urna eletronica, onde o numero e marcador
    compartilhado e nao serie de equipamento.

    Sem esta distincao o painel apontaria "impossibilidade fisica" em 831
    eleitores de consulado -- exatamente o tipo de falso positivo que custa a
    credibilidade de tudo o mais que a auditoria afirma.
    """
    if u.junta is not None and u.junta != SEM_JUNTA:
        return False
    return u.aberta_em is not None or u.encerrada_em is not None


def equipamento(
    urnas: Sequence[Urna], *, pleito: datetime | None = None
) -> AnaliseEquipamento:
    """Identidade do equipamento e data da carga.

    `pleito` e a meia-noite do dia da eleicao. Carga a partir dali e achado;
    carga na vespera e so contada.

    **O corte era na vespera e estava errado.** Medido no 2o turno: 709 secoes
    carregadas em 24/10 contra 5 em 25/10. A vespera e a onda final de
    preparacao e contingencia, e marcar 714 achados para um sinal de 5 e o
    oposto de informar -- enterra o que importa debaixo do que e rotina.
    """
    por_numero: dict[str, list[str]] = defaultdict(list)
    sem_urna: dict[str, list[str]] = defaultdict(list)
    for u in urnas:
        if not u.numero:
            continue
        alvo = por_numero if _tem_urna_eletronica(u) else sem_urna
        alvo[u.numero].append(u.chave)

    def repetidos(d: dict[str, list[str]]) -> list[tuple[str, list[str]]]:
        return sorted(
            ((n, s) for n, s in d.items() if len(s) > 1),
            key=lambda p: -len(p[1]),
        )

    repetidas = repetidos(por_numero)

    tardias: list[Achado] = []
    na_vespera = 0
    if pleito is not None:
        vespera = pleito - timedelta(days=1)
        for u in urnas:
            if u.carga_em is None:
                continue
            if _antes(u.carga_em, vespera):
                continue
            if _antes(u.carga_em, pleito):
                na_vespera += 1
                continue
            tardias.append(
                Achado(
                    u.chave, u.uf, u.municipio_nome, u.zona, u.secao,
                    "carga_no_dia_do_pleito", 0.0, "ATENCAO",
                    f"carga em {u.carga_em:%d/%m %H:%M}, no proprio dia",
                    u.comparecimento,
                )
            )

    lotes = Counter(u.flashcard for u in urnas if u.flashcard)
    return AnaliseEquipamento(
        urnas_distintas=len(por_numero),
        repetidas=repetidas[:50],
        repetidas_sem_urna=repetidos(sem_urna)[:50],
        carga_tardia=tardias[:200],
        carga_na_vespera=na_vespera,
        lotes=len(lotes),
        maior_lote=max(lotes.values(), default=0),
    )


# ---------------------------------------------------------------------------
# 4. Cronologia
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class EsperaUf:
    uf: str
    secoes: int
    #: Hora mediana de encerramento, em minutos desde a meia-noite local.
    encerramento_mediano: float
    emissao_mediana: float
    transmissao_mediana: float


@dataclass(frozen=True)
class AnaliseCronologia:
    """Os quatro instantes de cada secao, e quem saiu da curva.

    Nada aqui e comparado contra uma hora legal fixa, e e deliberado: o
    relogio da urna e local, e o Brasil tem quatro fusos. Cada secao e
    comparada com a distribuicao da PROPRIA UF, o que torna a pergunta do fuso
    irrelevante em vez de arriscada.
    """

    por_uf: list[EsperaUf]
    encerramento_tardio: list[Achado]
    emissao_lenta: list[Achado]
    transmissao_lenta: list[Achado]
    #: Chegada dos boletins, em caixas de dez minutos.
    chegada: list[tuple[datetime, int]]
    versao: str = VERSAO


def cronologia(urnas: Sequence[Urna]) -> AnaliseCronologia:
    por_uf: dict[str, list[Urna]] = defaultdict(list)
    for u in urnas:
        por_uf[u.uf].append(u)

    resumo: list[EsperaUf] = []
    tardio: list[Achado] = []
    emissao: list[Achado] = []
    transmissao: list[Achado] = []

    for uf, grupo in sorted(por_uf.items()):
        fechamentos = [
            _minuto_do_dia(u.encerrada_em) for u in grupo if u.encerrada_em
        ]
        esperas_e = [u.espera_emissao for u in grupo]
        esperas_t = [u.espera_transmissao for u in grupo]
        resumo.append(
            EsperaUf(
                uf=uf,
                secoes=len(grupo),
                encerramento_mediano=mediana(fechamentos),
                emissao_mediana=mediana([e for e in esperas_e if e is not None]),
                transmissao_mediana=mediana(
                    [e for e in esperas_t if e is not None]
                ),
            )
        )
        tardio += _fora_da_curva(
            grupo,
            [_minuto_do_dia(u.encerrada_em) if u.encerrada_em else None
             for u in grupo],
            "encerramento_tardio",
            lambda v, c: f"encerrou {(v - c) / 60:+.1f} h do normal na UF",
        )
        emissao += _fora_da_curva(
            grupo, esperas_e, "emissao_lenta",
            lambda v, c: f"{v:.0f} min entre encerrar e emitir "
                         f"(mediana da UF {c:.0f})",
        )
        transmissao += _fora_da_curva(
            grupo, esperas_t, "transmissao_lenta",
            lambda v, c: f"{v / 60:.1f} h entre emitir e chegar "
                         f"(mediana da UF {c / 60:.1f} h)",
        )

    for lista in (tardio, emissao, transmissao):
        lista.sort(key=lambda a: -a.escore)

    return AnaliseCronologia(
        por_uf=resumo,
        encerramento_tardio=tardio[:200],
        emissao_lenta=emissao[:200],
        transmissao_lenta=transmissao[:200],
        chegada=_chegada(urnas),
    )


def _minuto_do_dia(quando: datetime) -> float:
    return quando.hour * 60 + quando.minute + quando.second / 60


def _fora_da_curva(
    grupo: Sequence[Urna],
    valores: Sequence[float | None],
    tipo: str,
    texto,
) -> list[Achado]:
    """Pontos acima da curva da propria UF. So o lado alto interessa."""
    validos = [v for v in valores if v is not None]
    if len(validos) < MINIMO_SECOES_NO_MUNICIPIO:
        return []
    centro, mad = mediana_e_mad(validos)
    if mad <= 0:
        return []
    achados: list[Achado] = []
    for u, v in zip(grupo, valores):
        if v is None:
            continue
        z = 0.6745 * (v - centro) / mad
        if z < Z_ATENCAO:
            continue
        achados.append(
            Achado(
                u.chave, u.uf, u.municipio_nome, u.zona, u.secao, tipo,
                z, classe(z) or "ATENCAO", texto(v, centro), u.comparecimento,
            )
        )
    return achados


def _chegada(urnas: Sequence[Urna], *, minutos: int = 10) -> list[tuple[datetime, int]]:
    caixas: Counter[datetime] = Counter()
    for u in urnas:
        if u.recebido_em is None:
            continue
        q = u.recebido_em.replace(
            minute=(u.recebido_em.minute // minutos) * minutos,
            second=0, microsecond=0,
        )
        caixas[q] += 1
    return sorted(caixas.items())


# ---------------------------------------------------------------------------
# 5. Janela
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Janela:
    """O que chegou dentro de um intervalo, contra o que chegou fora dele."""

    inicio: datetime
    fim: datetime
    secoes_dentro: int
    secoes_fora: int
    comparecimento_dentro: int
    comparecimento_fora: int
    fatia_dentro: float
    fatia_fora: float
    versao: str = VERSAO

    @property
    def diferenca(self) -> float:
        return self.fatia_dentro - self.fatia_fora

    @property
    def leitura(self) -> str:
        d = self.diferenca * 100
        if self.secoes_dentro == 0:
            return "Nenhum boletim chegou dentro da janela."
        peso = self.secoes_dentro / (self.secoes_dentro + self.secoes_fora)
        return (
            f"{self.secoes_dentro} secoes chegaram na janela "
            f"({peso * 100:.2f}% do total) e votaram {d:+.2f} pontos "
            "percentuais diferente das demais."
        )


def janela(
    urnas: Sequence[Urna], vencedor: str, inicio: datetime, fim: datetime
) -> Janela:
    """Compara o voto das secoes que chegaram no intervalo com o das outras."""
    dentro = [
        u for u in urnas
        if u.recebido_em is not None and inicio <= u.recebido_em <= fim
    ]
    fora = [
        u for u in urnas
        if u.recebido_em is not None and not (inicio <= u.recebido_em <= fim)
    ]

    def fatia(grupo: Sequence[Urna]) -> float:
        nominais = sum(u.votos_nominais for u in grupo)
        do_vencedor = sum(u.por_candidato.get(vencedor, 0) for u in grupo)
        return do_vencedor / nominais if nominais else 0.0

    return Janela(
        inicio=inicio,
        fim=fim,
        secoes_dentro=len(dentro),
        secoes_fora=len(fora),
        comparecimento_dentro=sum(u.comparecimento for u in dentro),
        comparecimento_fora=sum(u.comparecimento for u in fora),
        fatia_dentro=fatia(dentro),
        fatia_fora=fatia(fora),
    )


# ---------------------------------------------------------------------------
# 6. Biometria pareada entre turnos
# ---------------------------------------------------------------------------
#
# E o teste mais forte desta camada, e vale dizer por que.
#
# A taxa de biometria contornada varia muito entre lugares por motivo
# legitimo: digital gasta de trabalho manual, populacao idosa, cadastro antigo,
# equipamento de lote pior. Comparar o Jardim Paulista com Cruzeiro do Sul
# mistura tudo isso com o que se quer medir, e e por isso que a correlacao
# nacional e um teste fraco.
#
# A MESMA secao, nos dois turnos, tem a mesma populacao, a mesma digital, o
# mesmo cadastro -- quinze dias depois. O que muda entre os dois e, quase
# inteiramente, o que aconteceu na mesa naquele dia. Pareando, a variacao
# estrutural cancela e sobra o que interessa.
#
# A pergunta fica: as secoes onde a conferencia de identidade foi MAIS
# contornada no 2o turno que no 1o sao as secoes onde o voto MAIS andou? Se
# sim, a porta foi usada. Se nao, ela existiu e nao levou a nada.


@dataclass(frozen=True, slots=True)
class ParDeUrna:
    """A mesma secao nos dois turnos."""

    chave: str
    uf: str
    municipio_nome: str
    zona: int
    secao: int
    taxa_1: float
    taxa_2: float
    #: Fatia ENTRE OS DOIS FINALISTAS, nao sobre os validos: no 1o turno havia
    #: doze candidatos, e dividir pelos validos de cada turno compararia uma
    #: disputa de doze com uma de dois.
    fatia_1: float
    fatia_2: float
    comparecimento_1: int
    comparecimento_2: int
    votos_finalistas_2: int

    @property
    def delta_taxa(self) -> float:
        return self.taxa_2 - self.taxa_1

    @property
    def delta_fatia(self) -> float:
        return self.fatia_2 - self.fatia_1


@dataclass(frozen=True)
class DecilPareado:
    ordem: int
    delta_taxa_minimo: float
    delta_taxa_maximo: float
    secoes: int
    votos: int
    delta_fatia: float


@dataclass(frozen=True)
class AnaliseBiometriaPareada:
    """A mesma secao contra ela mesma, nas duas grandezas."""

    secoes: int
    taxa_1: float
    taxa_2: float
    delta_taxa_mediano: float
    delta_fatia_mediano: float
    correlacao: float
    correlacao_por_uf: dict[str, float]
    decis: list[DecilPareado]
    discrepantes: list[Achado]
    versao: str = VERSAO

    @property
    def amplitude_entre_decis(self) -> float:
        if len(self.decis) < 2:
            return 0.0
        return self.decis[-1].delta_fatia - self.decis[0].delta_fatia

    @property
    def leitura(self) -> str:
        a = self.amplitude_entre_decis * 100
        r = self.correlacao
        if abs(r) < 0.1 and abs(a) < 1.0:
            return (
                "As secoes onde a biometria passou a falhar mais nao sao as "
                "secoes onde o voto andou mais. A diferenca entre os decis "
                f"extremos e de {a:+.2f} ponto percentual e a correlacao e de "
                f"{r:+.3f}. Pela medida pareada, essa porta nao moveu voto."
            )
        if abs(r) < 0.3:
            return (
                f"Correlacao de {r:+.3f} entre o aumento da biometria "
                f"contornada e o deslocamento do voto, com {a:+.2f} ponto "
                "percentual entre os decis extremos. Fraca, porem nao nula: "
                "vale olhar os municipios marcados."
            )
        return (
            f"Correlacao de {r:+.3f} entre o aumento da biometria contornada "
            f"e o deslocamento do voto, com {a:+.2f} pontos percentuais entre "
            "os decis extremos. Merece investigacao adicional."
        )


def biometria_pareada(
    pares: Sequence[ParDeUrna], *, minimo_votos: int = 100
) -> AnaliseBiometriaPareada:
    """Correlaciona o aumento da biometria contornada com o do voto."""
    uteis = [
        p for p in pares
        if p.comparecimento_1 >= MINIMO_COMPARECIMENTO
        and p.comparecimento_2 >= MINIMO_COMPARECIMENTO
        and p.votos_finalistas_2 >= minimo_votos
    ]
    if len(uteis) < 10:
        return AnaliseBiometriaPareada(
            len(uteis), 0.0, 0.0, 0.0, 0.0, 0.0, {}, [], []
        )

    dt = [p.delta_taxa for p in uteis]
    df = [p.delta_fatia for p in uteis]
    comp_1 = sum(p.comparecimento_1 for p in uteis)
    comp_2 = sum(p.comparecimento_2 for p in uteis)

    por_uf: dict[str, list[ParDeUrna]] = defaultdict(list)
    for p in uteis:
        por_uf[p.uf].append(p)

    return AnaliseBiometriaPareada(
        secoes=len(uteis),
        taxa_1=(
            sum(p.taxa_1 * p.comparecimento_1 for p in uteis) / comp_1
            if comp_1 else 0.0
        ),
        taxa_2=(
            sum(p.taxa_2 * p.comparecimento_2 for p in uteis) / comp_2
            if comp_2 else 0.0
        ),
        delta_taxa_mediano=mediana(dt),
        delta_fatia_mediano=mediana(df),
        correlacao=pearson(dt, df),
        correlacao_por_uf={
            uf: pearson([p.delta_taxa for p in v], [p.delta_fatia for p in v])
            for uf, v in sorted(por_uf.items())
        },
        decis=_decis_pareados(uteis),
        discrepantes=_pares_fora_da_curva(por_uf),
    )


def _decis_pareados(pares: Sequence[ParDeUrna]) -> list[DecilPareado]:
    """Decis pelo aumento da taxa; em cada um, quanto o voto andou.

    O deslocamento de cada decil e ponderado pelos votos dos finalistas, e
    nao pela media simples das secoes: secao de 50 votos e secao de 400 nao
    contam igual para o resultado nacional.
    """
    ordenada = sorted(pares, key=lambda p: p.delta_taxa)
    n = len(ordenada)
    if n < 10:
        return []
    saida: list[DecilPareado] = []
    for i in range(10):
        corte = ordenada[n * i // 10 : n * (i + 1) // 10]
        if not corte:
            continue
        peso = sum(p.votos_finalistas_2 for p in corte)
        soma = sum(p.delta_fatia * p.votos_finalistas_2 for p in corte)
        saida.append(
            DecilPareado(
                ordem=i + 1,
                delta_taxa_minimo=corte[0].delta_taxa,
                delta_taxa_maximo=corte[-1].delta_taxa,
                secoes=len(corte),
                votos=peso,
                delta_fatia=soma / peso if peso else 0.0,
            )
        )
    return saida


def _pares_fora_da_curva(
    por_uf: dict[str, list[ParDeUrna]],
) -> list[Achado]:
    """Secoes com aumento de biometria fora da curva da propria UF.

    Marcadas apenas quando o voto tambem andou na mesma direcao: aumento de
    biometria sem deslocamento de voto nao e achado de auditoria, e so uma
    mesa que teve mais trabalho naquele dia.
    """
    achados: list[Achado] = []
    for grupo in por_uf.values():
        if len(grupo) < MINIMO_SECOES_NO_MUNICIPIO:
            continue
        deltas = [p.delta_taxa for p in grupo]
        centro, mad = mediana_e_mad(deltas)
        if mad <= 0:
            continue
        for p in grupo:
            z = 0.6745 * (p.delta_taxa - centro) / mad
            c = classe(z)
            if c is None or z <= 0 or p.delta_fatia <= 0:
                continue
            achados.append(
                Achado(
                    p.chave, p.uf, p.municipio_nome, p.zona, p.secao,
                    "biometria_subiu_e_voto_andou", z, c,
                    f"biometria {p.taxa_1 * 100:.1f}% -> {p.taxa_2 * 100:.1f}% "
                    f"e voto {p.delta_fatia * 100:+.1f} pp",
                    p.comparecimento_2,
                )
            )
    achados.sort(key=lambda a: -a.escore)
    return achados
