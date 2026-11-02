"""API de leitura do painel.

Os caminhos sao separados por natureza do dado, nao por conveniencia:

* `/oficial/*`  -- apenas numeros do TSE, mais calculos nossos isolados sob a
  chave `derivado` de cada resposta.
* `/analise/*`  -- interpretacao estatistica. Nunca e resultado oficial.
* `/projecao/*` -- simulacoes. Ainda nao implementado.

Um cliente que consome apenas `/oficial/*` nunca recebe interpretacao
misturada com resultado.
"""
from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from painel.api import queries, schemas
from painel.config import get_settings
from painel.db.session import get_sessionmaker

logger = logging.getLogger(__name__)

app = FastAPI(
    title="Painel Eleitoral - API de leitura",
    description=(
        "Dados oficiais do TSE. Calculos derivados aparecem sempre isolados "
        "sob a chave `derivado`. Projecoes nao fazem parte desta API."
    ),
    version="0.1.0",
)

# O frontend roda em outra porta durante o desenvolvimento.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=False,
    allow_methods=["GET"],
    allow_headers=["*"],
)


def get_session() -> Session:
    factory = get_sessionmaker()
    session = factory()
    try:
        yield session
    finally:
        session.close()


def _contexto() -> tuple[int, int]:
    """Eleicao e cargo correntes, vindos da configuracao do ambiente."""
    settings = get_settings()
    if settings.tse_eleicao is None:
        raise HTTPException(
            status_code=503,
            detail=(
                "TSE_ELEICAO nao definido para a API. O collector descobre o "
                "codigo sozinho, mas a API precisa saber qual pleito servir."
            ),
        )
    return settings.tse_eleicao, settings.tse_cargo


@app.get("/saude", tags=["infra"])
async def saude(session: Session = Depends(get_session)) -> dict:
    session.execute(__import__("sqlalchemy").text("select 1"))
    return {"status": "ok"}


@app.get("/oficial/status", response_model=schemas.StatusColeta, tags=["oficial"])
async def status(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
) -> schemas.StatusColeta:
    """Saude da coleta: distingue 'TSE sem novidade' de 'coletor parado'.

    `eleicao` precisa existir aqui: o painel sempre a envia, e sem o parametro
    declarado o FastAPI a descartava em silencio -- a aba do 2o turno exibia
    os snapshots do 1o como se fossem dela.
    """
    return queries.status_coleta(session, eleicao=eleicao)


@app.get(
    "/oficial/nacional",
    response_model=schemas.ResultadoAbrangencia,
    tags=["oficial"],
)
async def nacional(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    cargo: int | None = Query(default=None),
) -> schemas.ResultadoAbrangencia:
    padrao_eleicao, padrao_cargo = _contexto()
    resultado = queries.resultado_abrangencia(
        session, eleicao or padrao_eleicao, cargo or padrao_cargo, "br"
    )
    if resultado is None:
        raise HTTPException(status_code=404, detail="sem dados para este pleito")
    return resultado


@app.get(
    "/oficial/uf/{uf}",
    response_model=schemas.ResultadoAbrangencia,
    tags=["oficial"],
)
async def uf(
    uf: str,
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    cargo: int | None = Query(default=None),
) -> schemas.ResultadoAbrangencia:
    padrao_eleicao, padrao_cargo = _contexto()
    resultado = queries.resultado_abrangencia(
        session, eleicao or padrao_eleicao, cargo or padrao_cargo, uf.lower()
    )
    if resultado is None:
        raise HTTPException(status_code=404, detail=f"sem dados para a UF {uf}")
    return resultado


@app.get(
    "/oficial/ufs",
    response_model=list[schemas.ResumoUf],
    tags=["oficial"],
)
async def ufs(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    cargo: int | None = Query(default=None),
) -> list[schemas.ResumoUf]:
    padrao_eleicao, padrao_cargo = _contexto()
    return queries.resumo_ufs(session, eleicao or padrao_eleicao, cargo or padrao_cargo)


@app.get(
    "/oficial/timeline",
    response_model=list[schemas.PontoTimeline],
    tags=["oficial"],
)
async def linha_do_tempo(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    cargo: int | None = Query(default=None),
    abrangencia: str = Query(default="br"),
    limite: int = Query(default=500, le=5000),
) -> list[schemas.PontoTimeline]:
    padrao_eleicao, padrao_cargo = _contexto()
    return queries.timeline(
        session,
        eleicao or padrao_eleicao,
        cargo or padrao_cargo,
        abrangencia.lower(),
        limite,
    )


@app.get(
    "/oficial/exterior",
    response_model=list[schemas.ResumoPais],
    tags=["oficial"],
)
async def exterior(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    cargo: int | None = Query(default=None),
) -> list[schemas.ResumoPais]:
    """Cidades do exterior, recorte da abrangencia `zz` do TSE.

    Alimentado por `tools/coletor_exterior.py`, que roda em processo
    separado. Lista vazia enquanto ele nao tiver feito a primeira passada --
    e um estado legitimo, nao um erro.
    """
    padrao_eleicao, padrao_cargo = _contexto()
    return queries.resumo_paises(
        session, eleicao or padrao_eleicao, cargo or padrao_cargo
    )


@app.get(
    "/analise/padrao",
    response_model=schemas.AnaliseResposta,
    tags=["analise"],
)
async def analise_padrao(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    cargo: int | None = Query(default=None),
    abrangencia: str = Query(default="br"),
    limite: int = Query(default=2000, le=10000),
) -> schemas.AnaliseResposta:
    """Blocos da apuracao e os achados da deteccao de padrao.

    **Nao e resultado oficial.** A resposta sai com `origem: "analise"`, e
    cada achado carrega as causas benignas do seu tipo. Nada aqui afirma
    irregularidade: os eventos dizem que um lote destoa dos anteriores, e
    lote que destoa tem causas comuns e inocentes.
    """
    padrao_eleicao, padrao_cargo = _contexto()
    return queries.analise_de_padrao(
        session,
        eleicao or padrao_eleicao,
        cargo or padrao_cargo,
        abrangencia.lower(),
        limite,
    )


@app.get(
    "/analise/auditoria",
    response_model=schemas.AuditoriaResposta,
    tags=["analise"],
)
async def analise_auditoria(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    cargo: int | None = Query(default=None),
    abrangencia: str = Query(default="br"),
    eleicao_anterior: int | None = Query(default=None),
) -> schemas.AuditoriaResposta:
    """Relatorio de auditoria: contas que fecham e peso do que destoa.

    **Nao e resultado oficial e nao conclui fraude.** Verifica identidades
    contabeis do que o TSE publicou e mede quanto volume os lotes marcados
    como desvio carregam, contra quanto volume seria preciso para mudar o
    desfecho. A resposta carrega os proprios limites, que vao para a tela.

    `eleicao_anterior` habilita as contas entre turnos. Sem ela, sai so a
    parte que depende de um turno so.
    """
    padrao_eleicao, padrao_cargo = _contexto()
    return queries.auditoria_do_resultado(
        session,
        eleicao or padrao_eleicao,
        cargo or padrao_cargo,
        abrangencia.lower(),
        eleicao_anterior,
    )


@app.get(
    "/oficial/municipios",
    response_model=list[schemas.ResumoMunicipio],
    tags=["oficial"],
)
async def municipios(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    turno: int = Query(default=2),
    cargo: int | None = Query(default=None),
) -> list[schemas.ResumoMunicipio]:
    """Resultado por municipio, para a aba CIDADES do mapa.

    Exige a coleta municipal (`tools/coletor_municipios.py`), que e uma
    passada unica rodada depois do fim da apuracao -- nao e alimentada pelo
    collector da noite, que para em UF.
    """
    padrao_eleicao, padrao_cargo = _contexto()
    return queries.resumo_municipios(
        session, eleicao or padrao_eleicao, turno, cargo or padrao_cargo
    )


@app.get("/analise/forense", tags=["analise"])
async def analise_forense(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    turno: int = Query(default=1),
    cargo: int | None = Query(default=None),
    numero: str | None = Query(default=None),
) -> dict:
    """Bateria forense sobre os dados de secao dos boletins.

    **Nao e resultado oficial e nao conclui fraude.** Implementa testes
    consagrados na literatura de *election forensics* -- impressao digital de
    Klimek, correlacao comparecimento x voto, ultimo digito de Beber e Scacco,
    numeros redondos -- mais as checagens aritmeticas por secao.

    Exige que os boletins tenham sido carregados (`tools/bu_secoes.py`).
    """
    padrao_eleicao, padrao_cargo = _contexto()
    return queries.forense_do_pleito(
        session, eleicao or padrao_eleicao, turno, cargo or padrao_cargo, numero
    )


@app.get("/analise/pareado", tags=["analise"])
async def analise_pareada(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    eleicao_anterior: int = Query(...),
    cargo: int | None = Query(default=None),
) -> dict:
    """Bateria pareada entre dois turnos, municipio a municipio.

    **Nao e resultado oficial e nao conclui fraude.** Cada municipio e
    comparado consigo mesmo, o que cancela a heterogeneidade regional que
    afoga o sinal quando se roda sobre um turno so.

    Exige a coleta municipal dos DOIS pleitos
    (`tools/coletor_municipios.py`).
    """
    padrao_eleicao, padrao_cargo = _contexto()
    return queries.auditoria_pareada(
        session,
        cargo or padrao_cargo,
        eleicao or padrao_eleicao,
        eleicao_anterior,
    )


@app.get("/analise/urna", tags=["analise"])
async def analise_urna(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    turno: int = Query(default=1),
    cargo: int | None = Query(default=None),
    numero: str | None = Query(default=None),
    janela_inicio: datetime | None = Query(default=None),
    janela_fim: datetime | None = Query(default=None),
    ao_vivo: bool = Query(default=False),
) -> dict:
    """Equipamento, biometria e cronologia de cada secao.

    **Nao e resultado oficial e nao conclui fraude.** Le as colunas que o
    boletim traz alem da contagem: tipo de urna, junta apuradora, numero e
    carga do equipamento, horarios de abertura, encerramento, emissao e
    recebimento, e a quantidade de eleitores com biometria cadastrada que nao
    foram habilitados por ela.

    `janela_inicio` e `janela_fim` comparam a votacao das secoes que chegaram
    a totalizacao dentro do intervalo com a de todas as outras -- e como se
    testa, com dado, a suspeita de que uma pausa na divulgacao teria servido
    para inserir resultado.

    **Serve a execucao gravada**, de `analise_runs`, porque a bateria le meio
    milhao de secoes UF a UF e leva dezenas de segundos -- e o dado de um
    pleito encerrado nao muda mais. `ao_vivo=true` recalcula, e so faz sentido
    fora da tela. Pedir janela tambem forca o calculo, porque a execucao
    gravada tem a janela dela.

    Exige a carga de secoes com os campos de urna (`tools/bu_secoes.py`) e a
    gravacao da analise (`tools/auditoria_urna.py`).
    """
    padrao_eleicao, padrao_cargo = _contexto()
    ele, carg = eleicao or padrao_eleicao, cargo or padrao_cargo
    pediu_janela = janela_inicio is not None or janela_fim is not None
    if not ao_vivo and not pediu_janela:
        gravada = queries.analise_gravada(session, "urna", ele, turno, carg)
        if gravada is not None:
            return gravada
    return {
        **queries.urna_do_pleito(
            session, ele, turno, carg, numero,
            janela_inicio=janela_inicio, janela_fim=janela_fim,
        ),
        "ao_vivo": True,
    }


@app.get("/analise/urna-pareada", tags=["analise"])
async def analise_urna_pareada(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    turno: int = Query(default=2),
    eleicao_anterior: int = Query(...),
    turno_anterior: int = Query(default=1),
    cargo: int | None = Query(default=None),
    ao_vivo: bool = Query(default=False),
) -> dict:
    """Biometria contornada pareada entre dois turnos, secao a secao.

    **Nao e resultado oficial e nao conclui fraude.** E o teste mais sensivel
    desta camada: a mesma secao tem a mesma populacao e a mesma digital nos
    dois turnos, e pareando cancela-se a variacao estrutural que afoga o
    teste nacional. Pergunta se as secoes onde a conferencia de identidade
    passou a ser mais contornada sao as secoes onde o voto mais andou.

    **Serve a execucao gravada**, pelo mesmo motivo do endpoint de urna.

    Exige a carga de secoes com os campos de urna nos DOIS pleitos e a
    gravacao da analise (`tools/auditoria_urna.py --anterior`).
    """
    padrao_eleicao, padrao_cargo = _contexto()
    ele, carg = eleicao or padrao_eleicao, cargo or padrao_cargo
    if not ao_vivo:
        gravada = queries.analise_gravada(
            session, "urna_pareada", ele, turno, carg
        )
        if gravada is not None:
            return gravada
    return {
        **queries.urna_pareada(
            session, carg, ele, turno, eleicao_anterior, turno_anterior
        ),
        "ao_vivo": True,
    }


@app.get("/analise/insercao", tags=["analise"])
async def analise_insercao(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    turno: int = Query(default=2),
    cargo: int | None = Query(default=None),
    alvo: str | None = Query(default=None),
    eleicao_controle: int | None = Query(default=None),
    turno_controle: int = Query(default=1),
    ao_vivo: bool = Query(default=False),
) -> dict:
    """Procura dado inserido depois e carimbado para dentro do horario.

    **Nao e resultado oficial e nao conclui fraude.** Parte de uma hipotese
    adversarial: boletins fabricados durante a pausa de transmissao e
    injetados com hora anterior. Mede a textura dos carimbos, as
    impossibilidades de ordem entre os instantes, e sobretudo o **degrau** na
    fila de chegada -- um lote inserido ocupa faixa contigua da fila e carrega
    votacao que nao e a daquela posicao.

    `eleicao_controle` liga a comparacao com o outro turno, que separa "esta
    UF transmite assim" de "esta UF transmitiu assim desta vez".

    **Serve a execucao gravada**, pelo mesmo motivo dos demais.
    """
    padrao_eleicao, padrao_cargo = _contexto()
    ele, carg = eleicao or padrao_eleicao, cargo or padrao_cargo
    if not ao_vivo and eleicao_controle is None:
        gravada = queries.analise_gravada(session, "insercao", ele, turno, carg)
        if gravada is not None:
            return gravada
    return {
        **queries.insercao_do_pleito(
            session, ele, turno, carg, alvo,
            eleicao_controle=eleicao_controle,
            turno_controle=turno_controle,
        ),
        "ao_vivo": True,
    }


@app.get("/analise/boletins", tags=["analise"])
async def analise_boletins(
    session: Session = Depends(get_session),
    eleicao: int | None = Query(default=None),
    turno: int = Query(default=1),
    cargo: int | None = Query(default=None),
) -> dict:
    """Soma dos boletins por secao contra o que a divulgacao publicou.

    Compara duas origens distintas do mesmo tribunal. Divergencia e achado
    forte; convergencia e necessaria e nao suficiente.
    """
    padrao_eleicao, padrao_cargo = _contexto()
    return queries.conferir_boletins(
        session, eleicao or padrao_eleicao, turno, cargo or padrao_cargo
    )


@app.get("/oficial/stream", tags=["oficial"])
async def stream(
    eleicao: int | None = Query(default=None),
    cargo: int | None = Query(default=None),
    intervalo: float = Query(default=3.0, ge=1.0, le=60.0),
) -> StreamingResponse:
    """SSE: empurra o resultado nacional quando o snapshot muda.

    Reconsulta o banco em intervalo curto e so emite quando o `snapshot_id`
    difere do ultimo enviado, para nao inundar o cliente.
    """
    padrao_eleicao, padrao_cargo = _contexto()
    alvo_eleicao = eleicao or padrao_eleicao
    alvo_cargo = cargo or padrao_cargo
    factory = get_sessionmaker()

    async def eventos():
        ultimo_id: int | None = None
        while True:
            session = factory()
            try:
                resultado = queries.resultado_abrangencia(
                    session, alvo_eleicao, alvo_cargo, "br"
                )
            finally:
                session.close()

            if resultado is not None and resultado.snapshot_id != ultimo_id:
                ultimo_id = resultado.snapshot_id
                corpo = resultado.model_dump_json()
                yield f"event: nacional\ndata: {corpo}\n\n"
            else:
                yield ": keep-alive\n\n"

            await asyncio.sleep(intervalo)

    return StreamingResponse(
        eventos(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
