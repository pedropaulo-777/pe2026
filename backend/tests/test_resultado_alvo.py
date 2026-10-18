"""Testes do resultado escolhido para o ensaio.

O risco aqui nao e estetico. Um cenario que nao fecha a conta faz o painel
acusar divergencia a noite inteira e treina quem opera a ignorar o alarme --
justamente o alarme que no dia 25 precisa ser levado a serio.
"""
from __future__ import annotations

from decimal import Decimal

import pytest

from painel.ensaio.resultado import ResultadoAlvo, aplicar


def uf(sigla: str, validos: int, votos: dict[str, int]) -> dict:
    """Payload minimo com a forma que o TSE publica.

    Uma agremiacao por candidato, cada uma com o seu partido -- que e como o
    arquivo real vem. O fixture antigo empilhava todos num `par` so, e por
    isso nao pegou o bug de o segundo colocado herdar o partido do primeiro.
    """
    return {
        "v": {"vv": str(validos), "vvc": str(validos)},
        "s": {"ts": "1000", "st": "1000"},
        "carg": [
            {
                "agr": [
                    {
                        "n": f"agr-{numero}",
                        "nm": f"PARTIDO {numero}",
                        "com": SIGLA[numero],
                        "tp": "i",
                        "par": [
                            {
                                "n": numero,
                                "sg": SIGLA[numero],
                                "nm": f"PARTIDO {numero}",
                                "tvtn": str(v),
                                "tvan": str(v),
                                "cand": [
                                    {
                                        "n": numero,
                                        "nm": f"CANDIDATO {numero}",
                                        "nmu": f"CANDIDATO {numero}",
                                        "vap": str(v),
                                        "pvap": "0,00",
                                        "pvapn": "0",
                                    }
                                ],
                            }
                        ],
                    }
                    for numero, v in votos.items()
                ]
            }
        ],
    }


#: Sigla de cada numero usado nos testes. O ponto e so haver sigla DIFERENTE
#: por candidato, para que trocar uma pela outra apareca.
SIGLA = {"13": "PT", "22": "PL", "70": "AVANTE"}


#: Tres UFs com inclinacoes bem diferentes, mais uma terceira via, que e o que
#: o 1o turno tem de verdade e o 2o turno nao pode manter.
def cenario() -> dict[tuple[str, str], dict]:
    ufs = {
        "ba": uf("ba", 1000, {"13": 600, "22": 350, "70": 50}),
        "sp": uf("sp", 2000, {"13": 800, "22": 1100, "70": 100}),
        "rs": uf("rs", 500, {"13": 150, "22": 330, "70": 20}),
    }
    finais = {(sigla, "u"): corpo for sigla, corpo in ufs.items()}
    finais[("br", "u")] = uf("br", 3500, {"13": 1550, "22": 1780, "70": 170})
    return finais


def candidatos(corpo: dict) -> dict[str, int]:
    return {
        str(c["n"]): int(c["vap"])
        for carg in corpo["carg"]
        for agr in carg["agr"]
        for par in agr["par"]
        for c in par["cand"]
    }


def siglas(corpo: dict) -> dict[str, str]:
    """Partido de cada candidato, como o parser o le: do `par` que o contem."""
    return {
        str(c["n"]): par["sg"]
        for carg in corpo["carg"]
        for agr in carg["agr"]
        for par in agr["par"]
        for c in par["cand"]
    }


def entradas(corpo: dict) -> list[dict]:
    """Candidatos em ordem de aparicao, atravessando a arvore."""
    return [
        c
        for carg in corpo["carg"]
        for agr in carg["agr"]
        for par in agr["par"]
        for c in par["cand"]
    ]


def aplicado(percentual: str = "63"):
    return aplicar(cenario(), ResultadoAlvo(numero="22", percentual=Decimal(percentual)))


def test_o_nacional_cai_no_percentual_pedido():
    """O ponto do recurso: 63 pedido, 63 entregue."""
    r = aplicado("63")
    assert r.percentual_obtido == Decimal("63.00")


@pytest.mark.parametrize("alvo", ["37", "50", "63", "80.5"])
def test_funciona_em_qualquer_alvo_plausivel(alvo: str):
    r = aplicado(alvo)
    assert abs(r.percentual_obtido - Decimal(alvo)) <= Decimal("0.01")


def test_o_nacional_e_a_soma_das_ufs():
    """Invariante do ensaio.

    Se o nacional divergir da soma, o painel passa a noite acusando
    inconsistencia sintetica e a conferencia de integridade perde o sentido.
    """
    r = aplicado()
    soma: dict[str, int] = {}
    for (sigla, _), corpo in r.finais.items():
        if sigla == "br":
            continue
        for n, v in candidatos(corpo).items():
            soma[n] = soma.get(n, 0) + v
    assert candidatos(r.finais[("br", "u")]) == soma


def test_cada_uf_preserva_os_votos_validos():
    """So a divisao entre os dois muda; o total da UF e dado, nao palpite."""
    base = cenario()
    r = aplicado()
    for chave, corpo in r.finais.items():
        if chave[0] == "br":
            continue
        esperado = int(base[chave]["v"]["vv"])
        assert sum(candidatos(corpo).values()) == esperado


def test_sobram_exatamente_dois_candidatos():
    """2o turno tem dois nomes. A terceira via do 1o turno sai."""
    r = aplicado()
    for corpo in r.finais.values():
        assert set(candidatos(corpo)) == {"13", "22"}


def test_o_adversario_e_deduzido_do_dado():
    """Quem disputa o 2o turno e consequencia do 1o, nao escolha de quem roda."""
    assert aplicado().adversario == "13"


def test_a_ordem_entre_as_ufs_e_preservada():
    """A oscilacao e uniforme: ela muda o nivel, nao a geografia.

    Se a ordem invertesse, o ensaio estaria inventando o mapa alem do placar --
    e o mapa e o que se quer observar.
    """
    r = aplicado()

    def fracao(chave):
        c = candidatos(r.finais[chave])
        return c["22"] / sum(c.values())

    # No cenario, o 22 e mais fraco na BA, intermediario em SP e mais forte no
    # RS. Depois do deslocamento essa ordem tem de continuar valendo.
    assert fracao(("ba", "u")) < fracao(("sp", "u")) < fracao(("rs", "u"))


def test_percentuais_saem_no_formato_do_tse():
    """Virgula decimal e duas casas, como o painel espera ler."""
    r = aplicado()
    cand = entradas(r.finais[("ba", "u")])
    assert all("," in c["pvap"] for c in cand)
    assert all(len(c["pvap"].split(",")[1]) == 2 for c in cand)


def test_os_dois_percentuais_somam_cem():
    r = aplicado()
    for corpo in r.finais.values():
        soma = sum(
            Decimal(c["pvap"].replace(",", ".")) for c in entradas(corpo)
        )
        assert abs(soma - Decimal(100)) <= Decimal("0.01")


def test_o_maior_vem_primeiro():
    """Ordem do TSE. O painel nao depende disso, mas o payload deve parecer real."""
    r = aplicado()
    for corpo in r.finais.values():
        cand = entradas(corpo)
        assert int(cand[0]["vap"]) >= int(cand[1]["vap"])


def test_uf_onde_o_candidato_nao_teve_voto_nao_quebra():
    """Divisao por zero e log de zero sao os dois jeitos obvios de falhar."""
    finais = cenario()
    finais[("ap", "u")] = uf("ap", 100, {"13": 100})
    r = aplicar(finais, ResultadoAlvo(numero="22", percentual=Decimal("63")))
    assert set(candidatos(r.finais[("ap", "u")])) == {"13", "22"}
    assert sum(candidatos(r.finais[("ap", "u")]).values()) == 100


class TestLeituraDoTexto:
    def test_le_numero_e_percentual(self):
        alvo = ResultadoAlvo.de_texto("22=63")
        assert (alvo.numero, alvo.percentual) == ("22", Decimal("63"))

    def test_aceita_virgula_decimal(self):
        """Quem digita isso escreve como fala."""
        assert ResultadoAlvo.de_texto("13=50,4").percentual == Decimal("50.4")

    @pytest.mark.parametrize("texto", ["22", "=63", "22=", "22=0", "22=100", "22=120"])
    def test_recusa_entrada_sem_sentido(self, texto: str):
        with pytest.raises(ValueError):
            ResultadoAlvo.de_texto(texto)


class TestAlvoNatural:
    """2o turno derivado do proprio 1o, sem numero escolhido por ninguem.

    E o padrao do ensaio: o simulado existe para ensaiar o 2o turno, entao
    replicar o 1o cru virou o caso excepcional.
    """

    def test_usa_so_os_dois_primeiros(self):
        """A terceira via sai da conta, como sai no 2o turno de verdade."""
        from painel.ensaio.resultado import alvo_natural

        a = alvo_natural(cenario())
        # ba+sp+rs: 22 tem 350+1100+330 = 1780; 13 tem 600+800+150 = 1550.
        # 1780 / (1780+1550) = 53,45%.
        assert a.numero == "22"
        assert a.percentual == Decimal("53.45")

    def test_o_resultado_bate_com_o_alvo_derivado(self):
        from painel.ensaio.resultado import alvo_natural

        finais = cenario()
        r = aplicar(finais, alvo_natural(finais))
        assert abs(r.percentual_obtido - Decimal("53.45")) <= Decimal("0.01")

    def test_nenhuma_uf_vira_de_lado_sem_deslocamento(self):
        """Sem alvo escolhido nao ha oscilacao: o mapa fica como estava.

        E o que distingue o padrao de um cenario inventado -- ele nao decide
        geografia nenhuma.
        """
        from painel.ensaio.resultado import alvo_natural

        finais = cenario()
        r = aplicar(finais, alvo_natural(finais))
        assert r.ufs_viradas == 0
        assert abs(r.deslocamento) < 0.01

    def test_exige_dois_candidatos(self):
        from painel.ensaio.resultado import alvo_natural

        finais = {("ba", "u"): uf("ba", 100, {"13": 100})}
        with pytest.raises(ValueError):
            alvo_natural(finais)


class TestIdentidadeDosCandidatos:
    """Regressao: o Lula apareceu no PL no ensaio.

    A versao anterior reconstruia no nivel do CANDIDATO e empilhava os dois no
    primeiro `par` que encontrava -- e `par` e o partido. O segundo colocado
    passava a exibir a sigla do primeiro.
    """

    def test_cada_um_mantem_o_proprio_partido(self):
        r = aplicado()
        for chave, corpo in r.finais.items():
            assert siglas(corpo) == {"13": "PT", "22": "PL"}, chave

    def test_cada_um_mantem_a_propria_agremiacao(self):
        """Duas agremiacoes, uma por candidato -- nao uma com os dois."""
        agrs = aplicado().finais[("ba", "u")]["carg"][0]["agr"]
        assert len(agrs) == 2
        assert {a["com"] for a in agrs} == {"PT", "PL"}

    def test_cada_um_mantem_o_proprio_nome(self):
        corpo = aplicado().finais[("br", "u")]
        nomes = {str(c["n"]): c["nm"] for c in entradas(corpo)}
        assert nomes == {"13": "CANDIDATO 13", "22": "CANDIDATO 22"}

    def test_os_totais_do_partido_acompanham_os_votos(self):
        """`tvtn` e `tvan` com numero velho dariam payload inconsistente."""
        corpo = aplicado().finais[("sp", "u")]
        votos = candidatos(corpo)
        for carg in corpo["carg"]:
            for agr in carg["agr"]:
                for par in agr["par"]:
                    numero = str(par["cand"][0]["n"])
                    assert par["tvtn"] == str(votos[numero])
                    assert par["tvan"] == str(votos[numero])

    def test_a_terceira_via_desaparece_inteira(self):
        """Nao basta tirar o candidato: a agremiacao dele sai junto."""
        corpo = aplicado().finais[("ba", "u")]
        assert "70" not in siglas(corpo)
        for carg in corpo["carg"]:
            for agr in carg["agr"]:
                assert agr["com"] != "AVANTE"

    def test_uf_sem_um_dos_dois_recebe_a_agremiacao_certa(self):
        """O molde vem de onde o candidato existe, nao de quem esta ali."""
        finais = cenario()
        finais[("ap", "u")] = uf("ap", 100, {"13": 100})
        r = aplicar(finais, ResultadoAlvo(numero="22", percentual=Decimal("63")))
        assert siglas(r.finais[("ap", "u")]) == {"13": "PT", "22": "PL"}
