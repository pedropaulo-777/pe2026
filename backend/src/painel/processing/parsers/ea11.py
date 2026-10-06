"""Parser do arquivo EA11 (configuracao de eleicoes) do TSE.

Este e o arquivo `ele-c.json`, a raiz de descoberta de toda a divulgacao. Ele
carrega os templates de diretorio e, para cada eleicao de 1o turno, o campo
`cdt2` com o codigo do 2o turno correspondente.

Importa porque o TSE nao publicou os codigos do 2o turno na pagina de
informacoes tecnicas: a FAQ oficial responde que os valores de ciclo, eleicao
e pleito "poderao ser obtidos por meio do arquivo de configuracao de eleicoes
ele-c.json". Descobrir daqui e a unica forma de nao chutar numero.

Verificado contra `tests/fixtures/tse/ele-c.json`, baixado do ambiente oficial
em 06/10/2026.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

PARSER_VERSION = "ea11/1.0.0"


class Ea11ParseError(ValueError):
    """Payload nao corresponde ao layout EA11 esperado."""


def _data(valor: str | None) -> date | None:
    if not valor:
        return None
    try:
        return datetime.strptime(valor.strip(), "%d/%m/%Y").date()
    except ValueError as exc:
        raise Ea11ParseError(f"data invalida: {valor!r}") from exc


def _inteiro(valor: str | None, *, campo: str) -> int:
    try:
        return int(str(valor).strip())
    except (TypeError, ValueError) as exc:
        raise Ea11ParseError(f"inteiro invalido em {campo!r}: {valor!r}") from exc


@dataclass(frozen=True)
class Cargo:
    codigo: int
    descricao: str


@dataclass(frozen=True)
class Abrangencia:
    codigo: str
    cargos: tuple[Cargo, ...]

    def tem_cargo(self, codigo: int) -> bool:
        return any(c.codigo == codigo for c in self.cargos)


@dataclass(frozen=True)
class Eleicao:
    codigo: int
    #: Codigo da eleicao de 2o turno, quando houver. `None` quando nao se aplica.
    codigo_2turno: int | None
    nome: str
    turno: int
    tipo: str
    abrangencias: tuple[Abrangencia, ...]

    def tem_cargo(self, codigo: int) -> bool:
        return any(a.tem_cargo(codigo) for a in self.abrangencias)

    @property
    def tem_segundo_turno(self) -> bool:
        return self.codigo_2turno is not None


@dataclass(frozen=True)
class Pleito:
    codigo: int
    ciclo: str
    data: date | None
    eleicoes: tuple[Eleicao, ...]

    def eleicao_com_cargo(self, cargo: int) -> Eleicao:
        """Unica eleicao do pleito que disputa esse cargo."""
        achadas = [e for e in self.eleicoes if e.tem_cargo(cargo)]
        if not achadas:
            raise Ea11ParseError(
                f"nenhuma eleicao do pleito {self.codigo} disputa o cargo {cargo}"
            )
        if len(achadas) > 1:
            raise Ea11ParseError(
                f"cargo {cargo} aparece em mais de uma eleicao do pleito "
                f"{self.codigo}: {[e.codigo for e in achadas]}"
            )
        return achadas[0]


@dataclass(frozen=True)
class TemplateArquivo:
    tipo: str
    diretorio: str


@dataclass(frozen=True)
class ConfigEleicoes:
    gerado_em: date | None
    ambiente_flag: str
    idg: str
    templates: tuple[TemplateArquivo, ...]
    pleitos: tuple[Pleito, ...]

    def pleito_por_ciclo(self, ciclo: str) -> Pleito:
        for p in self.pleitos:
            if p.ciclo == ciclo:
                return p
        disponiveis = sorted({p.ciclo for p in self.pleitos})
        raise Ea11ParseError(
            f"ciclo {ciclo!r} ausente na configuracao. Disponiveis: {disponiveis}"
        )

    def template(self, tipo: str) -> str:
        for t in self.templates:
            if t.tipo == tipo:
                return t.diretorio
        raise Ea11ParseError(f"template de arquivo {tipo!r} ausente na configuracao")


def _cargos(abr: dict) -> tuple[Cargo, ...]:
    return tuple(
        Cargo(
            codigo=_inteiro(c.get("cd"), campo="abr.cp.cd"),
            descricao=str(c.get("ds") or "").strip(),
        )
        for c in abr.get("cp") or []
    )


def _eleicao(bruto: dict) -> Eleicao:
    cdt2 = str(bruto.get("cdt2") or "").strip()
    return Eleicao(
        codigo=_inteiro(bruto.get("cd"), campo="pl.e.cd"),
        codigo_2turno=int(cdt2) if cdt2 else None,
        nome=str(bruto.get("nm") or "").strip(),
        turno=_inteiro(bruto.get("t"), campo="pl.e.t"),
        tipo=str(bruto.get("tp") or "").strip(),
        abrangencias=tuple(
            Abrangencia(
                codigo=str(a.get("cd") or "").strip().lower(),
                cargos=_cargos(a),
            )
            for a in bruto.get("abr") or []
        ),
    )


def parse_ea11(payload: dict) -> ConfigEleicoes:
    """Converte o `ele-c.json` cru no modelo de dominio."""
    if not isinstance(payload, dict):
        raise Ea11ParseError("payload EA11 deve ser um objeto JSON")
    if "pl" not in payload:
        raise Ea11ParseError("campo obrigatorio ausente no EA11: 'pl'")

    return ConfigEleicoes(
        gerado_em=_data(payload.get("dg")),
        ambiente_flag=str(payload.get("f") or "").strip(),
        idg=str(payload.get("idg") or "").strip(),
        templates=tuple(
            TemplateArquivo(
                tipo=str(a.get("tp") or "").strip(),
                diretorio=str(a.get("dir") or "").strip(),
            )
            for a in payload.get("arq") or []
        ),
        pleitos=tuple(
            Pleito(
                codigo=_inteiro(p.get("cd"), campo="pl.cd"),
                ciclo=str(p.get("c") or "").strip(),
                data=_data(p.get("dt")),
                eleicoes=tuple(_eleicao(e) for e in p.get("e") or []),
            )
            for p in payload.get("pl") or []
        ),
    )


def resolver_eleicao(
    config: ConfigEleicoes, ciclo: str, cargo: int, turno: int
) -> int:
    """Codigo da eleicao para um cargo e turno, lido da configuracao oficial.

    Para o turno 2 devolve o `cdt2` da eleicao de 1o turno. Falha alto se o
    pleito nao previr 2o turno para aquele cargo -- e melhor quebrar do que
    montar uma URL inexistente, porque 404 repetido bloqueia o IP.
    """
    if turno not in (1, 2):
        raise ValueError(f"turno deve ser 1 ou 2, recebido {turno}")

    eleicao = config.pleito_por_ciclo(ciclo).eleicao_com_cargo(cargo)
    if turno == 1:
        return eleicao.codigo
    if eleicao.codigo_2turno is None:
        raise Ea11ParseError(
            f"a eleicao {eleicao.codigo} ({eleicao.nome}) nao preve 2o turno "
            f"para o cargo {cargo}"
        )
    return eleicao.codigo_2turno
