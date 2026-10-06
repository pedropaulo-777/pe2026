"""Parser do arquivo EA20 (resultado unificado) do TSE.

Regras de conversao verificadas contra payload real do 1o turno de 2026
(`tests/fixtures/tse/br-c0001-e006257-u.json`):

* Todo valor vem como **string**.
* Percentuais usam **virgula** como separador decimal ("95,23"), inclusive as
  variantes de alta precisao ("95,230487189").
* Contagens de voto sao strings de inteiro, sem separador de milhar.
* `Decimal` sempre; nunca `float`. Aritmetica de voto nao admite erro binario.
* Hierarquia dos candidatos: carg[] -> agr[] -> par[] -> cand[] (quatro niveis).
* Horario autoritativo para analise temporal e `dt`+`ht` (totalizacao), nao
  `dg`+`hg` (geracao do arquivo).

Ver `docs/tse/NOTAS.md` para o contrato completo.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

#: Horarios publicados pelo TSE sao de Brasilia.
TSE_TZ = ZoneInfo("America/Sao_Paulo")

PARSER_VERSION = "ea20/1.0.0"


class Ea20ParseError(ValueError):
    """Payload nao corresponde ao layout EA20 esperado."""


def to_int(value: str | None, *, field_name: str = "") -> int:
    if value in (None, ""):
        return 0
    try:
        return int(str(value).strip())
    except ValueError as exc:
        raise Ea20ParseError(f"inteiro invalido em {field_name!r}: {value!r}") from exc


def to_decimal(value: str | None, *, field_name: str = "") -> Decimal:
    """Converte decimal em formato pt-BR (virgula decimal) para `Decimal`."""
    if value in (None, ""):
        return Decimal(0)
    txt = str(value).strip().replace(".", "").replace(",", ".")
    try:
        return Decimal(txt)
    except Exception as exc:
        raise Ea20ParseError(f"decimal invalido em {field_name!r}: {value!r}") from exc


def to_datetime(
    data: str | None, hora: str | None, *, field_name: str = ""
) -> datetime | None:
    """Combina dd/mm/aaaa + hh:mm:ss num datetime com fuso de Brasilia."""
    if not data or not hora:
        return None
    try:
        naive = datetime.strptime(f"{data} {hora}", "%d/%m/%Y %H:%M:%S")
    except ValueError as exc:
        raise Ea20ParseError(
            f"data/hora invalida em {field_name!r}: {data!r} {hora!r}"
        ) from exc
    return naive.replace(tzinfo=TSE_TZ)


@dataclass(frozen=True)
class Candidato:
    numero: str
    nome: str
    sq_candidato: str
    partido: str
    votos: int
    percentual: Decimal
    situacao: str
    eleito: bool


@dataclass(frozen=True)
class Ea20:
    """Resultado unificado de um cargo numa abrangencia, num instante."""

    eleicao: int
    turno: int
    ambiente_flag: str
    tipo_abrangencia: str
    codigo_abrangencia: str
    idg: str
    gerado_em: datetime | None
    totalizado_em: datetime | None
    final: bool
    cargo: int

    secoes_totais: int
    secoes_totalizadas: int
    secoes_nao_totalizadas: int
    pct_secoes_totalizadas: Decimal

    eleitorado: int
    comparecimento: int
    pct_comparecimento: Decimal
    abstencao: int
    pct_abstencao: Decimal

    total_votos: int
    votos_validos: int
    votos_brancos: int
    votos_nulos: int

    candidatos: tuple[Candidato, ...] = field(default=())
    parser_version: str = PARSER_VERSION

    @property
    def soma_votos_candidatos(self) -> int:
        return sum(c.votos for c in self.candidatos)

    def validar_consistencia(self) -> list[str]:
        """Checagens internas ao proprio payload.

        Retorna a lista de divergencias; lista vazia significa consistente.

        Uma divergencia NAO significa irregularidade: pode ser retificacao em
        curso ou arquivo capturado em transicao. Quem classifica e a camada de
        analise estatistica, nunca o parser.
        """
        problemas: list[str] = []
        if self.candidatos and self.soma_votos_candidatos != self.votos_validos:
            problemas.append(
                f"soma de votos dos candidatos ({self.soma_votos_candidatos}) "
                f"difere de votos validos ({self.votos_validos})"
            )
        if self.secoes_totalizadas + self.secoes_nao_totalizadas != self.secoes_totais:
            problemas.append(
                f"secoes totalizadas mais nao totalizadas diferem do total "
                f"({self.secoes_totalizadas} + {self.secoes_nao_totalizadas} "
                f"vs {self.secoes_totais})"
            )
        if self.final and self.secoes_nao_totalizadas != 0:
            problemas.append("payload marcado como final mas ha secoes nao totalizadas")
        return problemas


def _candidatos(carg: dict) -> tuple[Candidato, ...]:
    """Achata carg -> agr -> par -> cand, ordenando por votos decrescentes."""
    out: list[Candidato] = []
    for agr in carg.get("agr") or []:
        for par in agr.get("par") or []:
            sigla = str(par.get("sg") or par.get("nm") or "").strip()
            for cand in par.get("cand") or []:
                out.append(
                    Candidato(
                        numero=str(cand.get("n") or "").strip(),
                        nome=str(cand.get("nm") or "").strip(),
                        sq_candidato=str(cand.get("sqcand") or "").strip(),
                        partido=sigla,
                        votos=to_int(cand.get("vap"), field_name="cand.vap"),
                        percentual=to_decimal(cand.get("pvap"), field_name="cand.pvap"),
                        situacao=str(cand.get("st") or "").strip(),
                        eleito=str(cand.get("e") or "").strip().lower() == "s",
                    )
                )
    return tuple(sorted(out, key=lambda c: c.votos, reverse=True))


def parse_ea20(payload: dict) -> Ea20:
    """Converte um payload EA20 cru no modelo de dominio."""
    if not isinstance(payload, dict):
        raise Ea20ParseError("payload EA20 deve ser um objeto JSON")
    for obrigatorio in ("ele", "carg", "s", "e", "v"):
        if obrigatorio not in payload:
            raise Ea20ParseError(f"campo obrigatorio ausente no EA20: {obrigatorio!r}")

    cargos = payload.get("carg") or []
    if not cargos:
        raise Ea20ParseError("EA20 sem cargos em `carg`")
    carg = cargos[0]

    secoes = payload.get("s") or {}
    eleitorado = payload.get("e") or {}
    votos = payload.get("v") or {}

    return Ea20(
        eleicao=to_int(payload.get("ele"), field_name="ele"),
        turno=to_int(payload.get("t"), field_name="t"),
        ambiente_flag=str(payload.get("f") or "").strip(),
        tipo_abrangencia=str(payload.get("tpabr") or "").strip(),
        codigo_abrangencia=str(payload.get("cdabr") or "").strip(),
        idg=str(payload.get("idg") or "").strip(),
        gerado_em=to_datetime(payload.get("dg"), payload.get("hg"), field_name="dg/hg"),
        totalizado_em=to_datetime(
            payload.get("dt"), payload.get("ht"), field_name="dt/ht"
        ),
        final=str(payload.get("and") or "").strip().lower() == "f",
        cargo=to_int(carg.get("cd"), field_name="carg.cd"),
        secoes_totais=to_int(secoes.get("ts"), field_name="s.ts"),
        secoes_totalizadas=to_int(secoes.get("st"), field_name="s.st"),
        secoes_nao_totalizadas=to_int(secoes.get("snt"), field_name="s.snt"),
        pct_secoes_totalizadas=to_decimal(secoes.get("pst"), field_name="s.pst"),
        eleitorado=to_int(eleitorado.get("te"), field_name="e.te"),
        comparecimento=to_int(eleitorado.get("c"), field_name="e.c"),
        pct_comparecimento=to_decimal(eleitorado.get("pc"), field_name="e.pc"),
        abstencao=to_int(eleitorado.get("a"), field_name="e.a"),
        pct_abstencao=to_decimal(eleitorado.get("pa"), field_name="e.pa"),
        total_votos=to_int(votos.get("tv"), field_name="v.tv"),
        votos_validos=to_int(votos.get("vvc"), field_name="v.vvc"),
        votos_brancos=to_int(votos.get("vb"), field_name="v.vb"),
        votos_nulos=to_int(votos.get("tvn"), field_name="v.tvn"),
        candidatos=_candidatos(carg),
    )
