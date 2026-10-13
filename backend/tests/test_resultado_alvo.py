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
    """Payload minimo com a forma que o TSE publica."""
    return {
        "v": {"vv": str(validos), "vvc": str(validos)},
        "s": {"ts": "1000", "st": "1000"},
        "carg": [
            {
                "agr": [
                    {
                        "par": [
                            {
                                "cand": [
                                    {
                                        "n": numero,
                                        "nm": f"CANDIDATO {numero}",
                                        "nmu": f"CANDIDATO {numero}",
                                        "vap": str(v),
                                        "pvap": "0,00",
                                        "pvapn": "0",
                                    }
                                    for numero, v in votos.items()
                                ]
                            }
                        ]
                    }
                ]
            }
        ],
    }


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
    cand = r.finais[("ba", "u")]["carg"][0]["agr"][0]["par"][0]["cand"]
    assert all("," in c["pvap"] for c in cand)
    assert all(len(c["pvap"].split(",")[1]) == 2 for c in cand)


def test_os_dois_percentuais_somam_cem():
    r = aplicado()
    for corpo in r.finais.values():
        cand = corpo["carg"][0]["agr"][0]["par"][0]["cand"]
        soma = sum(Decimal(c["pvap"].replace(",", ".")) for c in cand)
        assert abs(soma - Decimal(100)) <= Decimal("0.01")


def test_o_maior_vem_primeiro():
    """Ordem do TSE. O painel nao depende disso, mas o payload deve parecer real."""
    r = aplicado()
    for corpo in r.finais.values():
        cand = corpo["carg"][0]["agr"][0]["par"][0]["cand"]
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
