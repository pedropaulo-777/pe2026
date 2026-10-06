"""Enderecamento dos arquivos de divulgacao do TSE para as Eleicoes 2026.

Todos os templates vem da documentacao oficial e do campo `arq[]` do proprio
arquivo `ele-c.json`. Ver `docs/tse/NOTAS.md`. Nenhuma URL e inventada.

    tp=u   ->  <base>/<ambiente>/<ciclo>/<cd_eleicao>/dados/<uf>
    tp=ab  ->  <base>/<ambiente>/<ciclo>/<cd_eleicao>/dados/<uf>
    tp=cm  ->  <base>/<ambiente>/<ciclo>/<cd_eleicao>/config
    tp=e   ->  <base>/<ambiente>/<ciclo>/<cd_eleicao>/dados/<uf>
    ele-c  ->  <base>/<ambiente>/comum/config/ele-c.json
"""
from __future__ import annotations

from dataclasses import dataclass, replace

#: UFs validas como abrangencia. `br` = pais, `zz` = exterior.
_ABRANGENCIAS = frozenset(
    "br zz ac al am ap ba ce df es go ma mg ms mt pa pb pe pi pr rj rn ro rr rs sc se sp to".split()
)


@dataclass(frozen=True)
class TseProfile:
    """Parametros de acesso de um ambiente de divulgacao."""

    name: str
    base_url: str
    ambiente: str
    #: Valor esperado do campo `f` no payload. `None` quando nao verificado.
    expected_ambiente_flag: str | None

    def com_base_url(self, base_url: str) -> TseProfile:
        """Mesmo perfil apontando para outro host.

        Usado pelo ensaio, que sobe um servidor local. O flag de ambiente
        esperado nao muda, entao apontar o perfil oficial para um host local
        continua sendo recusado na conferencia do payload.
        """
        return replace(self, base_url=base_url.rstrip("/"))


#: Confirmado em 06/10/2026 na pagina de informacoes tecnicas do TSE.
OFICIAL = TseProfile(
    name="oficial",
    base_url="https://resultados.tse.jus.br",
    ambiente="oficial",
    expected_ambiente_flag="o",
)

#: Documentado pelo TSE para as janelas de simulado de setembro/2026.
#: ATENCAO: em 06/10/2026 este host nao resolve em DNS (simulados encerrados).
#: O flag `f` do simulado nao foi verificado -> None, nao asserimos.
SIMULADO = TseProfile(
    name="simulado",
    base_url="https://resultados-sim.tse.jus.br/simulado",
    ambiente="simulado2026",
    expected_ambiente_flag=None,
)

#: Ensaio de carga contra servidor local, com dado sintetico. O flag `e` difere
#: do `o` do ambiente oficial, e o collector recusa payload cujo flag nao
#: corresponda ao perfil -- entao um ensaio nao contamina a coleta oficial.
ENSAIO = TseProfile(
    name="ensaio",
    base_url="http://127.0.0.1:8099",
    ambiente="ensaio2026",
    expected_ambiente_flag="e",
)

PROFILES: dict[str, TseProfile] = {p.name: p for p in (OFICIAL, SIMULADO, ENSAIO)}


def get_profile(name: str) -> TseProfile:
    try:
        return PROFILES[name]
    except KeyError:
        raise ValueError(
            f"perfil TSE desconhecido: {name!r}. Validos: {sorted(PROFILES)}"
        ) from None


def _abrangencia(uf: str) -> str:
    low = uf.strip().lower()
    if low not in _ABRANGENCIAS:
        raise ValueError(f"abrangencia invalida: {uf!r}")
    return low


def _municipio(codigo: int) -> str:
    """Codigo de municipio com 5 digitos e zeros a esquerda.

    O TSE avisa explicitamente que omitir zeros a esquerda gera 404, e que
    multiplos 404 bloqueiam o IP.
    """
    if not 0 < codigo <= 99999:
        raise ValueError(f"codigo de municipio fora da faixa de 5 digitos: {codigo}")
    return f"{codigo:05d}"


def _eleicao(codigo: int) -> str:
    if not 0 < codigo <= 999999:
        raise ValueError(f"codigo de eleicao fora da faixa de 6 digitos: {codigo}")
    return f"{codigo:06d}"


def _cargo(codigo: int) -> str:
    if not 0 < codigo <= 9999:
        raise ValueError(f"codigo de cargo fora da faixa de 4 digitos: {codigo}")
    return f"{codigo:04d}"


@dataclass(frozen=True)
class TseSource:
    """Fonte de dados do TSE. Pura: constroi URLs, nao faz I/O."""

    profile: TseProfile = OFICIAL
    ciclo: str = "ele2026"

    @property
    def name(self) -> str:
        return self.profile.name

    @property
    def expected_ambiente_flag(self) -> str | None:
        return self.profile.expected_ambiente_flag

    # -- diretorios -------------------------------------------------------
    def _root(self) -> str:
        return f"{self.profile.base_url}/{self.profile.ambiente}"

    def _dados_dir(self, eleicao: int, uf: str) -> str:
        return f"{self._root()}/{self.ciclo}/{eleicao}/dados/{uf}"

    def _config_dir(self, eleicao: int) -> str:
        return f"{self._root()}/{self.ciclo}/{eleicao}/config"

    # -- arquivos ---------------------------------------------------------
    def ele_config_url(self) -> str:
        """EA11. Raiz de descoberta: traz pleitos, eleicoes e `cdt2` (2o turno)."""
        return f"{self._root()}/comum/config/ele-c.json"

    def unificado_url(
        self, eleicao: int, cargo: int, uf: str = "br", municipio: int | None = None
    ) -> str:
        """EA20 - resultado unificado de um cargo numa abrangencia."""
        abr = _abrangencia(uf)
        prefix = abr if municipio is None else f"{abr}{_municipio(municipio)}"
        nome = f"{prefix}-c{_cargo(cargo)}-e{_eleicao(eleicao)}-u.json"
        return f"{self._dados_dir(eleicao, abr)}/{nome}"

    def acompanhamento_url(self, eleicao: int, uf: str = "br") -> str:
        """EA14 (Brasil) / EA15 (UF) - acompanhamento da totalizacao."""
        abr = _abrangencia(uf)
        nome = f"{abr}-e{_eleicao(eleicao)}-ab.json"
        return f"{self._dados_dir(eleicao, abr)}/{nome}"

    def municipios_config_url(self, eleicao: int) -> str:
        """EA12 - configuracao de municipios."""
        return f"{self._config_dir(eleicao)}/mun-e{_eleicao(eleicao)}-cm.json"

    def eleitos_url(self, eleicao: int, uf: str = "br") -> str:
        """EA10 - eleitos. Retorna 404 antes da 1a totalizacao final de UF.

        Nao existe EA10 para Presidente: usar `unificado_url` de abrangencia `br`.
        """
        abr = _abrangencia(uf)
        nome = f"{abr}-e{_eleicao(eleicao)}-e.json"
        return f"{self._dados_dir(eleicao, abr)}/{nome}"
