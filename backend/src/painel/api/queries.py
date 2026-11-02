"""Consultas de leitura.

Camada separada dos routers para que as consultas sejam testaveis sem HTTP.
Nenhuma funcao aqui interpreta ou classifica: devolve o que esta gravado.
"""
from __future__ import annotations

import math

from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy import types as sqltypes
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from painel.api import schemas
from painel.analise import anomalias
from painel.analise import auditoria as auditoria_mod
from painel.analise import blocos as blocos_mod
from painel.analise import forense
from painel.analise import insercao
from painel.analise import pareado
from painel.analise import urna as urna_mod
from painel.config import get_settings
from painel.db.models import (
    AnaliseRun,
    MunicipioResultado,
    PaisResultado,
    CandidateResult,
    NationalResult,
    PollLog,
    SecaoResultado,
    Snapshot,
    StateResult,
)


def _ultimo_snapshot(
    session: Session, eleicao: int, cargo: int, abrangencia: str
) -> Snapshot | None:
    return session.scalars(
        select(Snapshot)
        .where(
            Snapshot.eleicao == eleicao,
            Snapshot.cargo == cargo,
            Snapshot.codigo_abrangencia == abrangencia,
        )
        .order_by(Snapshot.totalizado_em.desc().nullslast(), Snapshot.id.desc())
        .limit(1)
    ).first()


def _candidatos(session: Session, snapshot_id: int) -> list[CandidateResult]:
    return list(
        session.scalars(
            select(CandidateResult)
            .where(CandidateResult.snapshot_id == snapshot_id)
            .order_by(CandidateResult.votos.desc())
        )
    )


def _vencedor_definido(
    primeiro: CandidateResult,
    restantes: int | None,
    votos_validos: int,
) -> str | None:
    """Ja esta garantida a MAIORIA ABSOLUTA dos votos validos?

    Regra: `votos do lider x 2 > votos validos ao final`. Eleger-se exige mais
    da metade dos validos, e o pior caso concebivel e todos os votos que ainda
    faltam serem validos e irem para outra pessoa.

    ## Por que nao basta liderar de forma inalcancavel

    Era a regra anterior, e ela confundia duas coisas. Ficar inalcancavel pelo
    segundo colocado garante o PRIMEIRO LUGAR; garante o cargo so quando ha
    apenas dois nomes. No 1o turno de 2026, o lider chegou a 99,78% apurado com
    47,03% dos validos e diferenca de 2,2 milhoes sobre o segundo -- primeiro
    lugar matematicamente garantido, e ainda assim segundo turno.

    A versao anterior respondia "22" nesse caso. So nao apareceu na tela
    porque o frontend tinha um atalho que exigia exatamente dois candidatos --
    e atalho na apresentacao nao conserta regra errada no calculo, so esconde.

    Esta formula dispensa o atalho e vale nos dois turnos: havendo dois nomes,
    quem termina na frente tem mais da metade por construcao, entao a mesma
    conta decide.

    Nao e projecao e nao usa tendencia: nada aqui supoe PARA QUEM os votos
    restantes irao. E aritmetica sobre o que o TSE ja publicou.

    ## Por que nao ha folga aqui

    Uma versao anterior exigia que a diferenca superasse os restantes com 25%
    de folga. Estava errado, e o erro era conceitual, nao de calibragem: a
    folga protegia contra a ESTIMATIVA de restantes estar baixa, e embuti-la
    no limiar transformava um fato aritmetico numa opiniao sobre quanto
    confiamos na estimativa -- opiniao que o painel afirmava como se fosse a
    conta. Com diferenca de 2.197.774 contra 2.191.061 restantes, a disputa
    estava decidida e o painel dizia que nao.

    A incerteza da estimativa continua existindo e esta dita onde deve estar:
    `votos_restantes_estimados` e extrapolacao pela media de votos por secao
    ja totalizada, e o nome do campo diz isso. Quem le a conclusao le tambem
    de que numero ela saiu.

    **Isto nao e diplomacao.** O painel conclui que a aritmetica fechou; quem
    proclama eleito e a Justica Eleitoral, e recurso, recontagem ou secao
    anulada sao da competencia dela. Por isso a conclusao sai sob o rotulo de
    calculo, nunca sob o de dado oficial.
    """
    if primeiro.votos <= 0:
        return None
    # `restantes is None` significa nada pendente: os validos ao final sao os
    # de agora.
    validos_ao_final = votos_validos + (restantes or 0)
    return primeiro.numero if primeiro.votos * 2 > validos_ao_final else None


def _derivar(
    candidatos: list[CandidateResult], secoes_nao_totalizadas: int, secoes_totais: int,
    votos_validos: int,
) -> schemas.Derivado:
    """Calculos nossos. Explicitamente separados do dado oficial.

    `votos_restantes_estimados` e uma extrapolacao simples: a media de votos por
    secao ja totalizada, aplicada as secoes que faltam. Nao e projecao de
    resultado e nao diz nada sobre em quem esses votos irao.
    """
    # Zero voto nao tem lider.
    #
    # A lista chega ordenada por votos, e no inicio da apuracao todos estao em
    # zero -- entao o primeiro da lista e so quem ficou em primeiro no
    # desempate da ordenacao, nao quem esta na frente. Declarar lider ali faz o
    # painel pintar o pais inteiro da cor de um candidato no minuto zero do
    # pleito, afirmando uma lideranca que o dado nao sustenta.
    if not candidatos or max(c.votos for c in candidatos) <= 0:
        return schemas.Derivado(
            diferenca_absoluta=0 if candidatos else None,
            diferenca_percentual=Decimal(0) if candidatos else None,
            votos_restantes_estimados=None,
            lider_numero=None,
        )

    if len(candidatos) < 2:
        # Sem segundo colocado nao ha diferenca a calcular, mas a maioria
        # absoluta continua definida -- e e ela que decide.
        return schemas.Derivado(
            diferenca_absoluta=None,
            diferenca_percentual=None,
            votos_restantes_estimados=None,
            lider_numero=candidatos[0].numero,
            vencedor_definido=_vencedor_definido(
                candidatos[0], None, votos_validos
            ),
        )

    primeiro, segundo = candidatos[0], candidatos[1]
    totalizadas = secoes_totais - secoes_nao_totalizadas
    restantes = None
    if totalizadas > 0 and secoes_nao_totalizadas > 0:
        restantes = int(votos_validos / totalizadas * secoes_nao_totalizadas)

    return schemas.Derivado(
        diferenca_absoluta=primeiro.votos - segundo.votos,
        diferenca_percentual=Decimal(primeiro.percentual) - Decimal(segundo.percentual),
        votos_restantes_estimados=restantes,
        lider_numero=primeiro.numero,
        vencedor_definido=_vencedor_definido(primeiro, restantes, votos_validos),
    )


def resultado_abrangencia(
    session: Session, eleicao: int, cargo: int, abrangencia: str
) -> schemas.ResultadoAbrangencia | None:
    """Ultimo estado conhecido de uma abrangencia."""
    snapshot = _ultimo_snapshot(session, eleicao, cargo, abrangencia)
    if snapshot is None:
        return None

    if snapshot.tipo_abrangencia == "br":
        totais = session.scalars(
            select(NationalResult).where(NationalResult.snapshot_id == snapshot.id)
        ).first()
    else:
        totais = session.scalars(
            select(StateResult).where(StateResult.snapshot_id == snapshot.id)
        ).first()
    if totais is None:
        return None

    candidatos = _candidatos(session, snapshot.id)

    return schemas.ResultadoAbrangencia(
        snapshot_id=snapshot.id,
        eleicao=snapshot.eleicao,
        turno=snapshot.turno,
        cargo=snapshot.cargo,
        abrangencia=snapshot.codigo_abrangencia,
        tipo_abrangencia=snapshot.tipo_abrangencia,
        final=snapshot.final,
        totalizado_em=snapshot.totalizado_em,
        coletado_em=snapshot.coletado_em,
        secoes=schemas.Secoes(
            totais=totais.secoes_totais,
            totalizadas=totais.secoes_totalizadas,
            nao_totalizadas=totais.secoes_nao_totalizadas,
            percentual=Decimal(totais.pct_secoes_totalizadas),
        ),
        eleitorado=schemas.Eleitorado(
            aptos=totais.eleitorado,
            comparecimento=totais.comparecimento,
            abstencao=totais.abstencao,
        ),
        votos=schemas.Votos(
            total=totais.total_votos,
            validos=totais.votos_validos,
            brancos=totais.votos_brancos,
            nulos=totais.votos_nulos,
        ),
        candidatos=[schemas.Candidato.model_validate(c) for c in candidatos],
        derivado=_derivar(
            candidatos,
            totais.secoes_nao_totalizadas,
            totais.secoes_totais,
            totais.votos_validos,
        ),
        inconsistencias=snapshot.inconsistencias,
    )


def consulta_ultimos_snapshots(
    eleicao: int, cargo: int, abrangencia: str, limite: int
):
    """Seleciona os `limite` snapshots mais recentes da abrangencia.

    Separada de `timeline` para poder ser verificada sem banco: os modelos
    usam JSONB e nao sobem em SQLite, entao o teste compila a consulta e
    confere o sentido da ordenacao.
    """
    return (
        select(Snapshot)
        .where(
            Snapshot.eleicao == eleicao,
            Snapshot.cargo == cargo,
            Snapshot.codigo_abrangencia == abrangencia,
        )
        .order_by(Snapshot.totalizado_em.desc().nullslast(), Snapshot.id.desc())
        .limit(limite)
    )


def timeline(
    session: Session, eleicao: int, cargo: int, abrangencia: str = "br", limite: int = 500
) -> list[schemas.PontoTimeline]:
    """Serie historica ordenada pelo horario de totalizacao do TSE.

    Devolve os `limite` snapshots MAIS RECENTES, em ordem cronologica.

    A consulta ordenava crescente e cortava no limite, o que entregava os mais
    ANTIGOS: com 61 mil snapshots no ensaio, o grafico desenhava as primeiras
    horas de coleta e nunca a apuracao em curso -- uma serie que nao alcancava
    o presente e, por isso, nao batia com o placar ao lado.

    O corte e feito decrescente e a lista e invertida depois, de modo que o
    consumidor sempre recebe a janela mais recente em ordem crescente.
    """
    snapshots = list(
        session.scalars(
            consulta_ultimos_snapshots(eleicao, cargo, abrangencia, limite)
        )
    )
    if not snapshots:
        return []

    snapshots.reverse()

    ids = [s.id for s in snapshots]

    totais = {
        linha.snapshot_id: linha
        for linha in session.scalars(
            select(NationalResult).where(NationalResult.snapshot_id.in_(ids))
        )
    }
    totais.update(
        {
            linha.snapshot_id: linha
            for linha in session.scalars(
                select(StateResult).where(StateResult.snapshot_id.in_(ids))
            )
        }
    )

    por_snapshot: dict[int, dict[str, int]] = {}
    for cand in session.scalars(
        select(CandidateResult).where(CandidateResult.snapshot_id.in_(ids))
    ):
        por_snapshot.setdefault(cand.snapshot_id, {})[cand.numero] = cand.votos

    pontos = []
    for s in snapshots:
        linha = totais.get(s.id)
        if linha is None:
            continue
        pontos.append(
            schemas.PontoTimeline(
                snapshot_id=s.id,
                totalizado_em=s.totalizado_em,
                percentual_totalizado=Decimal(linha.pct_secoes_totalizadas),
                votos_validos=linha.votos_validos,
                por_candidato=por_snapshot.get(s.id, {}),
            )
        )
    return pontos


def resumo_ufs(session: Session, eleicao: int, cargo: int) -> list[schemas.ResumoUf]:
    """Ultimo estado de cada UF, para o mapa e a tabela por estado."""
    mais_recentes = (
        select(
            Snapshot.codigo_abrangencia.label("abr"),
            func.max(Snapshot.id).label("snapshot_id"),
        )
        .where(
            Snapshot.eleicao == eleicao,
            Snapshot.cargo == cargo,
            Snapshot.tipo_abrangencia != "br",
        )
        .group_by(Snapshot.codigo_abrangencia)
        .subquery()
    )

    snapshots = list(
        session.scalars(
            select(Snapshot).join(mais_recentes, Snapshot.id == mais_recentes.c.snapshot_id)
        )
    )
    if not snapshots:
        return []

    ids = [s.id for s in snapshots]
    totais = {
        linha.snapshot_id: linha
        for linha in session.scalars(
            select(StateResult).where(StateResult.snapshot_id.in_(ids))
        )
    }
    candidatos: dict[int, list[CandidateResult]] = {}
    for cand in session.scalars(
        select(CandidateResult)
        .where(CandidateResult.snapshot_id.in_(ids))
        .order_by(CandidateResult.votos.desc())
    ):
        candidatos.setdefault(cand.snapshot_id, []).append(cand)

    resumos = []
    for s in sorted(snapshots, key=lambda x: x.codigo_abrangencia):
        linha = totais.get(s.id)
        if linha is None:
            continue
        lista = candidatos.get(s.id, [])
        # Mesma regra do nacional: sem voto nao ha lider. E o que mantem a UF
        # em cinza no mapa enquanto ela nao totaliza, em vez de nascer pintada
        # da cor de quem calhou de encabecar a ordenacao.
        houve_voto = bool(lista) and max(c.votos for c in lista) > 0
        lider = lista[0] if houve_voto else None
        segundo = lista[1] if houve_voto and len(lista) > 1 else None
        resumos.append(
            schemas.ResumoUf(
                uf=linha.uf,
                final=s.final,
                totalizado_em=s.totalizado_em,
                percentual_totalizado=Decimal(linha.pct_secoes_totalizadas),
                secoes_totais=linha.secoes_totais,
                secoes_totalizadas=linha.secoes_totalizadas,
                votos_validos=linha.votos_validos,
                lider_numero=lider.numero if lider else None,
                lider_nome=lider.nome if lider else None,
                lider_partido=lider.partido if lider else None,
                lider_votos=lider.votos if lider else None,
                lider_percentual=Decimal(lider.percentual) if lider else None,
                diferenca_para_segundo=(
                    lider.votos - segundo.votos if lider and segundo else None
                ),
                por_candidato={c.numero: c.votos for c in lista},
                percentual_por_candidato={
                    c.numero: Decimal(c.percentual) for c in lista
                },
            )
        )
    return resumos


def status_coleta(
    session: Session, eleicao: int | None = None
) -> schemas.StatusColeta:
    """Saude da coleta, para a tela distinguir TSE parado de coletor caido.

    `eleicao` filtra o que e DO PLEITO; o resto e do COLETOR e fica global.

    A distincao importa. Sem ela, a aba do 2o turno exibia os 29 snapshots e o
    horario de totalizacao do 1o turno como se fossem dela -- numeros reais,
    atribuidos ao pleito errado. No dia 25 isso significaria o cabecalho
    mostrando dado velho do 1o turno ate o primeiro snapshot do 2o cair.

    Ja `ultima_coleta` e o histograma de desfechos respondem "o coletor esta
    vivo?", que nao e pergunta sobre pleito nenhum: o processo e o mesmo e
    pola um pleito de cada vez. Filtra-los por eleicao faria a aba do pleito
    que ainda nao comecou parecer coletor morto.
    """
    uma_hora_atras = datetime.now(timezone.utc) - timedelta(hours=1)

    desfechos = {
        outcome: quantidade
        for outcome, quantidade in session.execute(
            select(PollLog.outcome, func.count())
            .where(PollLog.polled_at >= uma_hora_atras)
            .group_by(PollLog.outcome)
        )
    }

    def do_pleito(consulta):
        return consulta if eleicao is None else consulta.where(Snapshot.eleicao == eleicao)

    return schemas.StatusColeta(
        ultima_coleta=session.scalar(select(func.max(PollLog.polled_at))),
        ultimo_dado_oficial=session.scalar(
            do_pleito(select(func.max(Snapshot.totalizado_em)))
        ),
        coletas_ultima_hora=sum(desfechos.values()),
        desfechos_ultima_hora=desfechos,
        snapshots_total=session.scalar(do_pleito(select(func.count(Snapshot.id)))) or 0,
        intervalo_coleta_s=get_settings().tse_poll_interval_s,
    )


def analise_de_padrao(
    session: Session,
    eleicao: int,
    cargo: int,
    abrangencia: str = "br",
    limite: int = 2000,
) -> schemas.AnaliseResposta:
    """Monta os blocos da serie e roda os detectores sobre eles.

    Le os mesmos snapshots da timeline, acrescidos das secoes totalizadas --
    que a timeline nao precisa e a analise de ritmo precisa.

    O limite e alto de proposito: a deteccao de degrau compara janelas de
    quinze lotes de cada lado, e uma janela curta demais nao chega a formar o
    historico minimo. Cortar a serie aqui cegaria o detector.
    """
    snapshots = list(
        session.scalars(
            consulta_ultimos_snapshots(eleicao, cargo, abrangencia, limite)
        )
    )
    snapshots.reverse()
    if not snapshots:
        return schemas.AnaliseResposta(
            eleicao=eleicao, cargo=cargo, abrangencia=abrangencia,
            blocos=[], eventos=[], resumo=anomalias.resumo([]),
        )

    ids = [s.id for s in snapshots]
    totais: dict[int, object] = {
        linha.snapshot_id: linha
        for linha in session.scalars(
            select(NationalResult).where(NationalResult.snapshot_id.in_(ids))
        )
    }
    totais.update(
        {
            linha.snapshot_id: linha
            for linha in session.scalars(
                select(StateResult).where(StateResult.snapshot_id.in_(ids))
            )
        }
    )

    votos: dict[int, dict[str, int]] = {}
    for cand in session.scalars(
        select(CandidateResult).where(CandidateResult.snapshot_id.in_(ids))
    ):
        votos.setdefault(cand.snapshot_id, {})[cand.numero] = cand.votos

    leituras = [
        blocos_mod.Leitura(
            snapshot_id=s.id,
            totalizado_em=s.totalizado_em,
            secoes_totalizadas=totais[s.id].secoes_totalizadas,
            votos_validos=totais[s.id].votos_validos,
            por_candidato=votos.get(s.id, {}),
        )
        for s in snapshots
        if s.id in totais
    ]

    serie = blocos_mod.montar(leituras)
    eventos = anomalias.analisar(serie)
    numeros = blocos_mod.candidatos_relevantes(serie)

    return schemas.AnaliseResposta(
        eleicao=eleicao,
        cargo=cargo,
        abrangencia=abrangencia,
        blocos=[
            schemas.BlocoAnalise(
                snapshot_id=b.snapshot_id,
                inicio=b.inicio,
                fim=b.fim,
                duracao_s=b.duracao_s,
                secoes=b.secoes,
                votos=b.votos,
                por_candidato=b.por_candidato,
                fracao_por_candidato={n: b.fracao(n) for n in numeros},
                secoes_por_minuto=b.secoes_por_minuto,
                votos_por_secao=b.votos_por_secao,
            )
            for b in serie
        ],
        eventos=[
            schemas.EventoAnalise(
                tipo=e.tipo,
                classe=e.classe.value,
                score=e.score,
                explicacao=e.explicacao,
                snapshot_id=e.snapshot_id,
                instante=e.instante,
                parametros=e.parametros,
                versao=e.versao,
                causas_benignas=list(e.causas_benignas),
            )
            for e in eventos
        ],
        resumo=anomalias.resumo(eventos),
    )


def resumo_paises(
    session: Session, eleicao: int, cargo: int
) -> list[schemas.ResumoPais]:
    """Cidades do exterior, da mais apurada para a menos.

    Ordem por apuração e não alfabética: numa noite de apuração o que se quer
    ver primeiro é onde já há número. Alfabética deixaria Abidjã no topo
    mesmo zerada.
    """
    linhas = session.scalars(
        select(PaisResultado)
        .where(PaisResultado.eleicao == eleicao, PaisResultado.cargo == cargo)
        .order_by(
            PaisResultado.secoes_totalizadas.desc(), PaisResultado.nome
        )
    )
    saida: list[schemas.ResumoPais] = []
    for l in linhas:
        votos = l.por_candidato or {}
        lider = max(votos, key=lambda n: votos[n]) if votos else None
        # Zero voto nao tem lider -- mesma regra do resto do painel.
        if lider is not None and votos.get(lider, 0) <= 0:
            lider = None
        saida.append(
            schemas.ResumoPais(
                codigo=l.codigo,
                nome=l.nome,
                secoes_totais=l.secoes_totais,
                secoes_totalizadas=l.secoes_totalizadas,
                percentual_totalizado=Decimal(l.pct_secoes_totalizadas),
                eleitorado=l.eleitorado,
                comparecimento=l.comparecimento,
                votos_validos=l.votos_validos,
                por_candidato={k: int(v) for k, v in votos.items()},
                lider_numero=lider,
                totalizado_em=l.totalizado_em,
            )
        )
    return saida


#: O que a auditoria sobre agregados nao alcanca. Vai para a tela junto com o
#: resultado, porque um relatorio que so mostra o que passou no teste convida
#: a ler "passou" como "esta provado".
LIMITES_DA_AUDITORIA = (
    "Conta que fecha prova consistencia aritmetica do que foi publicado, nao "
    "que os votos publicados correspondem ao que foi votado.",
    "Esta analise usa totais agregados. Divergencia dentro de uma secao, "
    "entre o boletim de urna e o totalizado, so aparece conferindo BU.",
    "Lote que destoa tem causas comuns e inocentes: capital totalizando de "
    "uma vez, exterior chegando concentrado, secoes de transmissao dificil "
    "no fim da noite.",
    "Deteccao estatistica nao distingue manipulacao de heterogeneidade real "
    "do eleitorado. Ela localiza onde olhar, e nao conclui o que se achou.",
)


def auditoria_do_resultado(
    session: Session,
    eleicao: int,
    cargo: int,
    abrangencia: str = "br",
    eleicao_anterior: int | None = None,
) -> schemas.AuditoriaResposta:
    """Relatorio de auditoria: contas que fecham e peso do que destoa.

    `eleicao_anterior` habilita as contas entre turnos -- fluxo do eleitorado e
    reconciliacao da bolsa. Sem ela o relatorio sai so com a parte que depende
    de um turno so, em vez de inventar um turno anterior que nao existe.
    """
    atual = resultado_abrangencia(session, eleicao, cargo, abrangencia)
    agora = datetime.now(timezone.utc)
    vazio = schemas.AuditoriaResposta(
        eleicao=eleicao, cargo=cargo, abrangencia=abrangencia,
        versao=auditoria_mod.VERSAO, gerado_em=agora,
        limites=list(LIMITES_DA_AUDITORIA),
    )
    if atual is None or not atual.candidatos:
        return vazio

    ordenados = sorted(atual.candidatos, key=lambda c: -c.votos)
    if len(ordenados) < 2 or ordenados[0].votos <= 0:
        return vazio
    lider, segundo = ordenados[0], ordenados[1]
    margem = lider.votos - segundo.votos
    validos = atual.votos.validos

    contas: list[schemas.ContaFechada] = []
    reparticao: dict[str, Decimal] = {}

    if eleicao_anterior is not None:
        antes = resultado_abrangencia(
            session, eleicao_anterior, cargo, abrangencia
        )
        if antes is not None and antes.candidatos:
            a = antes.model_dump()
            b = atual.model_dump()
            fluxo = auditoria_mod.fluxo_do_eleitorado(a, b)
            contas.append(
                schemas.ContaFechada(
                    nome="Origem dos votos válidos novos",
                    descricao=(
                        "Quem deixou de se abster, de votar em branco ou de "
                        "anular tem de reaparecer como voto válido."
                    ),
                    parcelas={
                        "queda da abstenção": fluxo.queda_abstencao,
                        "queda dos brancos": fluxo.queda_brancos,
                        "queda dos nulos": fluxo.queda_nulos,
                    },
                    esperado=fluxo.aumento_validos,
                    obtido=fluxo.soma_das_origens,
                    residuo=fluxo.residuo,
                    fecha=fluxo.fecha,
                )
            )
            rec = auditoria_mod.reconciliacao(a, b)
            contas.append(
                schemas.ContaFechada(
                    nome="Votos em disputa no 2º turno",
                    descricao=(
                        "Os votos dos eliminados mais os válidos novos são "
                        "tudo o que os finalistas tinham a ganhar."
                    ),
                    parcelas={
                        "votos dos eliminados": rec.votos_eliminados,
                        "válidos novos": rec.validos_novos,
                    },
                    esperado=rec.bolsa,
                    obtido=sum(rec.ganhos.values()),
                    residuo=rec.residuo,
                    fecha=rec.fecha,
                )
            )
            reparticao = {
                n: Decimal(str(round(v, 2))) for n, v in rec.reparticao().items()
            }

    padrao = analise_de_padrao(session, eleicao, cargo, abrangencia)
    marcados = {
        e.snapshot_id for e in padrao.eventos if e.classe == "DESVIO_ESTATISTICO"
    }
    serie = [
        blocos_mod.Bloco(
            snapshot_id=b.snapshot_id, inicio=b.inicio, fim=b.fim,
            duracao_s=b.duracao_s, secoes=b.secoes, votos=b.votos,
            por_candidato=b.por_candidato,
        )
        for b in padrao.blocos
    ]
    alav = auditoria_mod.alavancagem(
        serie, marcados,
        margem=margem, validos=validos,
        secoes_totais=atual.secoes.totais,
        finalistas=(lider.numero, segundo.numero),
    )

    anular = alav.cenario_anular(lider.numero, segundo.numero)
    inverter = alav.cenario_inverter(lider.numero, segundo.numero)
    cenarios = [
        schemas.CenarioDeEstresse(
            nome="Descartar todo lote marcado",
            descricao=(
                "Como se cada lote que destoou fosse anulado por inteiro."
            ),
            margem_restante=anular,
            muda_o_vencedor=anular <= 0,
        ),
        schemas.CenarioDeEstresse(
            nome="Dar todo voto marcado ao segundo",
            descricao=(
                "Pior caso imaginável, não um cenário plausível: supõe que "
                "cada voto dentro de um lote que destoou pertencia ao outro."
            ),
            margem_restante=inverter,
            muda_o_vencedor=inverter <= 0,
        ),
    ]

    return schemas.AuditoriaResposta(
        eleicao=eleicao,
        cargo=cargo,
        abrangencia=abrangencia,
        versao=auditoria_mod.VERSAO,
        gerado_em=agora,
        lider_numero=lider.numero,
        lider_nome=lider.nome,
        segundo_numero=segundo.numero,
        segundo_nome=segundo.nome,
        margem_votos=margem,
        margem_pontos=(
            Decimal(str(round(margem * 100 / validos, 2))) if validos else Decimal(0)
        ),
        votos_validos=validos,
        pct_apurado=atual.secoes.percentual,
        contas=contas,
        reparticao=reparticao,
        lotes_marcados=alav.lotes_marcados,
        lotes_totais=alav.lotes_totais,
        secoes_marcadas=alav.secoes_marcadas,
        votos_marcados=alav.votos_marcados,
        pct_votos_marcados=(
            Decimal(str(round(alav.votos_marcados * 100 / validos, 4)))
            if validos else Decimal(0)
        ),
        votos_para_empatar=alav.votos_para_empatar,
        fator_de_alavancagem=Decimal(str(round(alav.fator, 4))),
        achado_material=alav.material,
        cenarios=cenarios,
        eventos_por_classe=dict(padrao.resumo.get("por_classe") or {}),
        limites=list(LIMITES_DA_AUDITORIA),
    )


def _secoes_da_uf(session: Session, eleicao: int, turno: int, cargo: int, uf: str):
    """Carrega as secoes de uma UF como objetos do modulo forense.

    **Uma UF por vez, de proposito.** A maior, Sao Paulo, tem ~90 mil secoes e
    cabe em memoria; as 500 mil do pais, na VM de 1 GB, nao. Rodar por UF
    tambem e metodologicamente melhor para a correlacao comparecimento x voto:
    dentro de um estado a heterogeneidade regional que confunde o teste e bem
    menor do que entre Roraima e Sao Paulo.
    """
    linhas = session.execute(
        select(SecaoResultado).where(
            SecaoResultado.eleicao == eleicao,
            SecaoResultado.turno == turno,
            SecaoResultado.cargo == cargo,
            SecaoResultado.uf == uf,
        )
    ).scalars()
    return [
        forense.Secao(
            uf=l.uf, municipio=l.municipio, zona=l.zona, secao=l.secao,
            aptos=l.aptos, comparecimento=l.comparecimento,
            votos_nominais=l.votos_nominais, brancos=l.brancos, nulos=l.nulos,
            por_candidato={k: int(v) for k, v in (l.por_candidato or {}).items()},
        )
        for l in linhas
    ]


def _urnas_da_uf(session: Session, eleicao: int, turno: int, cargo: int, uf: str):
    """Como `_secoes_da_uf`, mas com o equipamento e os horarios.

    Separada em vez de unificada porque carrega quatorze colunas a mais e a
    bateria forense nao usa nenhuma delas -- pagar essa memoria em toda
    consulta de Klimek seria desperdicio numa VM de 2 GB.
    """
    linhas = session.execute(
        select(SecaoResultado).where(
            SecaoResultado.eleicao == eleicao,
            SecaoResultado.turno == turno,
            SecaoResultado.cargo == cargo,
            SecaoResultado.uf == uf,
        )
    ).scalars()
    return [
        urna_mod.Urna(
            uf=l.uf, municipio=l.municipio, municipio_nome=l.municipio_nome,
            zona=l.zona, secao=l.secao, aptos=l.aptos,
            comparecimento=l.comparecimento, votos_nominais=l.votos_nominais,
            brancos=l.brancos, nulos=l.nulos,
            por_candidato={k: int(v) for k, v in (l.por_candidato or {}).items()},
            local=l.local, tipo_urna=l.tipo_urna,
            biometria_sem_habilitacao=l.biometria_sem_habilitacao,
            abstencoes=l.abstencoes, numero=l.urna, carga=l.carga,
            flashcard=l.flashcard, carga_em=l.carga_em, aberta_em=l.aberta_em,
            encerrada_em=l.encerrada_em, emitido_em=l.emitido_em,
            recebido_em=l.recebido_em, junta=l.junta, turma=l.turma,
            agregadas=l.agregadas,
        )
        for l in linhas
    ]


def forense_do_pleito(
    session: Session, eleicao: int, turno: int, cargo: int, numero: str | None = None
) -> dict:
    """Bateria forense sobre os dados de secao, UF a UF.

    Devolve dicionario cru; a formatacao para a tela fica na camada de API.
    `numero` e o candidato de referencia dos testes que dependem de um; sem
    ele, usa o mais votado no conjunto.
    """
    ufs = [
        u for (u,) in session.execute(
            select(SecaoResultado.uf)
            .where(
                SecaoResultado.eleicao == eleicao,
                SecaoResultado.turno == turno,
                SecaoResultado.cargo == cargo,
            )
            .distinct()
            .order_by(SecaoResultado.uf)
        )
    ]
    if not ufs:
        return {"versao": forense.VERSAO, "secoes": 0, "ufs": [], "testes": []}

    if numero is None:
        total: dict[str, int] = {}
        for uf in ufs:
            for s in _secoes_da_uf(session, eleicao, turno, cargo, uf):
                for n, v in s.por_candidato.items():
                    total[n] = total.get(n, 0) + v
        numero = max(total, key=total.get) if total else "0"

    passos = 20
    grade = [[0] * passos for _ in range(passos)]
    canto = total_secoes = usadas = 0
    impossiveis: list = []
    digitos: list[int] = []
    por_uf: list[dict] = []

    for uf in ufs:
        secoes = _secoes_da_uf(session, eleicao, turno, cargo, uf)
        total_secoes += len(secoes)
        impossiveis.extend(forense.impossibilidades(secoes))
        # Amostra do ultimo digito: a contagem do candidato de referencia em
        # cada secao. Limitada por UF para o vetor nacional nao crescer sem
        # necessidade -- o teste satura muito antes de 500 mil observacoes.
        digitos.extend(
            s.por_candidato.get(numero, 0) for s in secoes if s.votos_nominais > 0
        )
        d = forense.impressao_digital(secoes, numero, passos=passos)
        for i in range(passos):
            for j in range(passos):
                grade[i][j] += d["grade"][i][j]
        canto += d["canto"]
        usadas += d["secoes"]
        c = forense.correlacao_comparecimento(secoes, numero)
        por_uf.append(
            {
                "uf": uf,
                "secoes": len(secoes),
                "correlacao": c.valor,
                "classe": c.classe,
                "pct_canto": d["pct_canto"],
            }
        )

    testes = [
        forense.ultimo_digito(digitos),
        forense.numeros_redondos(digitos),
    ]
    piores = sorted(por_uf, key=lambda x: -abs(x["correlacao"]))[:5]
    return {
        "versao": forense.VERSAO,
        "candidato": numero,
        "secoes": total_secoes,
        "ufs": por_uf,
        "piores_correlacoes": piores,
        "impossibilidades": [
            {
                "uf": i.uf, "municipio": i.municipio, "zona": i.zona,
                "secao": i.secao, "tipo": i.tipo, "detalhe": i.detalhe,
            }
            for i in impossiveis[:50]
        ],
        "impossibilidades_total": len(impossiveis),
        "impressao_digital": {
            "passos": passos, "grade": grade, "secoes": usadas,
            "canto": canto,
            "pct_canto": round(canto * 100 / usadas, 4) if usadas else 0.0,
            "candidato": numero,
        },
        "testes": [
            {
                "nome": t.nome, "valor": t.valor, "esperado": t.esperado,
                "leitura": t.leitura, "classe": t.classe, "detalhes": t.detalhes,
            }
            for t in testes
        ],
    }


def conferir_boletins(
    session: Session, eleicao: int, turno: int, cargo: int
) -> dict:
    """Soma os boletins por secao e confronta com o que a divulgacao publicou.

    **E o teste central desta camada**, e o unico que compara duas origens
    diferentes em vez de verificar uma origem contra ela mesma. A divulgacao
    vem de `resultados.tse.jus.br`, durante a noite; o boletim vem do pacote
    de dados abertos, publicado depois. Sao dois produtos do mesmo tribunal,
    gerados por caminhos distintos.

    Divergencia aqui e achado forte: significa que os dois produtos do TSE nao
    contam a mesma coisa. Convergencia e necessaria, e **nao suficiente** --
    se a adulteracao estivesse antes dos dois, ambos repetiriam o mesmo erro.
    Quem responde isso e o boletim assinado conferido na secao, em papel.
    """
    linha = session.execute(
        select(
            func.count().label("secoes"),
            func.sum(SecaoResultado.aptos).label("aptos"),
            func.sum(SecaoResultado.comparecimento).label("comparecimento"),
            func.sum(SecaoResultado.votos_nominais).label("nominais"),
            func.sum(SecaoResultado.brancos).label("brancos"),
            func.sum(SecaoResultado.nulos).label("nulos"),
        ).where(
            SecaoResultado.eleicao == eleicao,
            SecaoResultado.turno == turno,
            SecaoResultado.cargo == cargo,
        )
    ).first()
    if linha is None or not linha.secoes:
        return {"disponivel": False}

    por_candidato: dict[str, int] = {}
    for (votos,) in session.execute(
        select(SecaoResultado.por_candidato).where(
            SecaoResultado.eleicao == eleicao,
            SecaoResultado.turno == turno,
            SecaoResultado.cargo == cargo,
        )
    ):
        for n, v in (votos or {}).items():
            por_candidato[n] = por_candidato.get(n, 0) + int(v)

    divulgado = resultado_abrangencia(session, eleicao, cargo, "br")
    comparacao: list[dict] = []
    if divulgado is not None:
        oficiais = {c.numero: c.votos for c in divulgado.candidatos}
        pares = [
            ("seções", int(linha.secoes), divulgado.secoes.totalizadas),
            ("aptos", int(linha.aptos or 0), divulgado.eleitorado.aptos),
            ("comparecimento", int(linha.comparecimento or 0),
             divulgado.eleitorado.comparecimento),
            ("votos válidos", int(linha.nominais or 0), divulgado.votos.validos),
            ("brancos", int(linha.brancos or 0), divulgado.votos.brancos),
            ("nulos", int(linha.nulos or 0), divulgado.votos.nulos),
        ]
        for numero, votos in sorted(
            por_candidato.items(), key=lambda kv: -kv[1]
        )[:2]:
            pares.append((f"candidato {numero}", votos, oficiais.get(numero, 0)))
        for nome, boletim, publicado in pares:
            comparacao.append(
                {
                    "campo": nome,
                    "boletim": boletim,
                    "divulgacao": publicado,
                    "diferenca": boletim - publicado,
                    "confere": boletim == publicado,
                }
            )
    return {
        "disponivel": True,
        "secoes": int(linha.secoes),
        "comparacao": comparacao,
        "tudo_confere": bool(comparacao) and all(c["confere"] for c in comparacao),
    }


def resumo_municipios(
    session: Session, eleicao: int, turno: int, cargo: int
) -> list[schemas.ResumoMunicipio]:
    """Uma linha por municipio, enxuta, para pintar a malha.

    Deliberadamente magra: sao ~5.570 linhas num unico retorno, e cada campo a
    mais multiplica por 5.570. Fica so o que a cor e a dica de tela usam --
    quem lidera, por quanto, e quanto foi apurado. Detalhe de municipio, se um
    dia houver, pede rota propria em vez de engordar esta.
    """
    linhas = session.execute(
        select(MunicipioResultado)
        .where(
            MunicipioResultado.eleicao == eleicao,
            MunicipioResultado.turno == turno,
            MunicipioResultado.cargo == cargo,
        )
        .order_by(MunicipioResultado.uf, MunicipioResultado.nome)
    ).scalars()

    saida: list[schemas.ResumoMunicipio] = []
    for l in linhas:
        votos = {k: int(v) for k, v in (l.por_candidato or {}).items()}
        ordenados = sorted(votos.items(), key=lambda kv: -kv[1])
        lider = ordenados[0][0] if ordenados and ordenados[0][1] > 0 else None
        # Margem em pontos sobre os validos: e ela que modula a intensidade da
        # cor. Sem validos nao ha margem, e o municipio fica cinza.
        margem = Decimal(0)
        if lider and l.votos_validos > 0 and len(ordenados) > 1:
            margem = Decimal(
                str(round((ordenados[0][1] - ordenados[1][1]) * 100
                          / l.votos_validos, 2))
            )
        saida.append(
            schemas.ResumoMunicipio(
                uf=l.uf,
                codigo_ibge=l.codigo_ibge,
                nome=l.nome,
                percentual_totalizado=Decimal(l.pct_secoes_totalizadas),
                votos_validos=l.votos_validos,
                lider_numero=lider,
                margem_pontos=margem,
                por_candidato=votos,
            )
        )
    return saida


def _unidades_pareadas(session: Session, cargo: int, a: int, b: int):
    """Municipios presentes nos DOIS pleitos, prontos para o pareado."""
    linhas = session.execute(
        select(MunicipioResultado).where(
            MunicipioResultado.cargo == cargo,
            MunicipioResultado.eleicao.in_([a, b]),
        )
    ).scalars()

    por_chave: dict[tuple[str, str], dict[int, MunicipioResultado]] = {}
    for l in linhas:
        por_chave.setdefault((l.uf, l.codigo), {})[l.eleicao] = l

    # Finalistas: os dois mais votados do pleito recente, no agregado.
    total: dict[str, int] = {}
    for t in por_chave.values():
        atual = t.get(b)
        if atual is None:
            continue
        for n, v in (atual.por_candidato or {}).items():
            total[n] = total.get(n, 0) + int(v)
    finalistas = tuple(
        sorted(total, key=lambda n: -total[n])[:2]
    )
    if len(finalistas) < 2:
        return [], ()

    unidades = []
    for (uf, codigo), t in por_chave.items():
        if a not in t or b not in t:
            continue
        p, q = t[a], t[b]
        unidades.append(
            pareado.Unidade(
                uf=uf, codigo=codigo, nome=q.nome,
                aptos_1=p.eleitorado, aptos_2=q.eleitorado,
                comparecimento_1=p.comparecimento,
                comparecimento_2=q.comparecimento,
                validos_1=p.votos_validos, validos_2=q.votos_validos,
                finalistas_1={
                    n: int((p.por_candidato or {}).get(n, 0)) for n in finalistas
                },
                finalistas_2={
                    n: int((q.por_candidato or {}).get(n, 0)) for n in finalistas
                },
            )
        )
    return unidades, finalistas


def auditoria_pareada(
    session: Session, cargo: int, eleicao: int, eleicao_anterior: int
) -> dict:
    """Bateria pareada entre dois turnos, pronta para a tela.

    Cada municipio comparado consigo mesmo. Ver `painel.analise.pareado` para
    por que isto e mais sensivel que a bateria de um turno so.
    """
    unidades, finalistas = _unidades_pareadas(
        session, cargo, eleicao_anterior, eleicao
    )
    if not unidades:
        return {"disponivel": False, "versao": pareado.VERSAO}

    alvo = finalistas[0]
    uteis = [u for u in unidades if u.utilizavel]
    eleitorado = pareado.divergencia_de_eleitorado(unidades)
    deslocamentos = pareado.deslocamento(unidades, alvo, por_uf=True)
    r, n = pareado.correlacao_pareada(unidades, alvo)
    peso = pareado.peso_dos_achados(uteis, deslocamentos, alvo)

    # Nuvem para o grafico. Uma linha por municipio: variacao de
    # comparecimento, deslocamento do voto e peso -- o raio do ponto sai do
    # peso, para que capital e vilarejo nao pesem igual aos olhos.
    nuvem = [
        {
            "uf": u.uf,
            "nome": u.nome,
            "dc": round(u.delta_comparecimento() * 100, 3),
            "dv": round(u.delta_fatia(alvo) * 100, 3),
            "v": u.validos_2,
        }
        for u in uteis
    ]

    # Histograma do deslocamento, em faixas de meio ponto.
    passo = 0.5
    bins: dict[int, int] = {}
    for u in uteis:
        d = u.delta_fatia(alvo) * 100
        bins[int(math.floor(d / passo))] = bins.get(int(math.floor(d / passo)), 0) + 1
    histograma = [
        {"inicio": round(k * passo, 2), "fim": round((k + 1) * passo, 2), "n": v}
        for k, v in sorted(bins.items())
    ]

    ordenados = sorted([u.delta_fatia(alvo) * 100 for u in uteis])
    def _q(p: float) -> float:
        if not ordenados:
            return 0.0
        i = min(len(ordenados) - 1, max(0, int(p * (len(ordenados) - 1))))
        return round(ordenados[i], 2)

    return {
        "disponivel": True,
        "versao": pareado.VERSAO,
        "alvo": alvo,
        "finalistas": list(finalistas),
        "municipios": len(unidades),
        "utilizaveis": len(uteis),
        "eleitorado_divergente": len(eleitorado),
        "achados_eleitorado": [
            {
                "uf": a.uf, "nome": a.nome, "classe": a.classe,
                "explicacao": a.explicacao,
            }
            for a in sorted(eleitorado, key=lambda x: -x.score)[:20]
        ],
        "correlacao": round(r, 4),
        "correlacao_n": n,
        "deslocamentos": len(deslocamentos),
        "achados": [
            {
                "uf": a.uf, "nome": a.nome, "classe": a.classe,
                "score": round(a.score, 2),
                "delta": a.parametros.get("delta_pontos", 0),
                "validos": a.parametros.get("validos_2", 0),
                "explicacao": a.explicacao,
            }
            for a in sorted(deslocamentos, key=lambda x: -x.score)[:25]
        ],
        "peso": peso,
        "nuvem": nuvem,
        "histograma": histograma,
        "quantis": {
            "p5": _q(0.05), "p25": _q(0.25), "mediana": _q(0.5),
            "p75": _q(0.75), "p95": _q(0.95),
            "min": round(ordenados[0], 2) if ordenados else 0.0,
            "max": round(ordenados[-1], 2) if ordenados else 0.0,
        },
    }


def _urna_censo_vazio() -> dict:
    return {
        "secoes": 0,
        "por_tipo": Counter(),
        "comparecimento_por_tipo": Counter(),
        "com_junta": 0,
        "comparecimento_com_junta": 0,
        "com_agregadas": 0,
        "sem_metadado": 0,
    }


def _na_janela(u, inicio: datetime, fim: datetime) -> bool:
    return u.recebido_em is not None and inicio <= u.recebido_em <= fim


def _achado_cru(a) -> dict:
    return {
        "chave": a.chave, "uf": a.uf, "municipio": a.municipio_nome,
        "zona": a.zona, "secao": a.secao, "tipo": a.tipo,
        "escore": round(a.escore, 2), "classe": a.classe,
        "detalhe": a.detalhe, "comparecimento": a.comparecimento,
    }


def _mais_votado_nas_secoes(
    session: Session, eleicao: int, turno: int, cargo: int, ufs: list[str]
) -> str:
    """Candidato de referencia, quando nao vem pedido: o mais votado."""
    total: dict[str, int] = {}
    for uf in ufs:
        for (pc,) in session.execute(
            select(SecaoResultado.por_candidato).where(
                SecaoResultado.eleicao == eleicao,
                SecaoResultado.turno == turno,
                SecaoResultado.cargo == cargo,
                SecaoResultado.uf == uf,
            )
        ):
            for n, v in (pc or {}).items():
                total[n] = total.get(n, 0) + int(v)
    return max(total, key=total.get) if total else "0"


def urna_do_pleito(
    session: Session,
    eleicao: int,
    turno: int,
    cargo: int,
    numero: str | None = None,
    *,
    janela_inicio: datetime | None = None,
    janela_fim: datetime | None = None,
    limite_achados: int = 50,
) -> dict:
    """Bateria de equipamento, biometria e cronologia, UF a UF.

    Mesmo desenho de `forense_do_pleito`: uma UF por vez na memoria, e o que
    precisa ser nacional acumula em estrutura leve -- `Ponto` para os decis e
    um dicionario de numero de urna para a checagem de repeticao. Sao Paulo
    tem ~90 mil secoes e cabe; as 500 mil do pais, nao.

    A vespera usada no teste de carga tardia nao esta fixa no codigo: sai da
    data mais frequente de encerramento das proprias urnas, que e o dia do
    pleito. Assim a consulta serve aos dois turnos sem parametro de calendario.
    """
    ufs = [
        u for (u,) in session.execute(
            select(SecaoResultado.uf)
            .where(
                SecaoResultado.eleicao == eleicao,
                SecaoResultado.turno == turno,
                SecaoResultado.cargo == cargo,
            )
            .distinct()
            .order_by(SecaoResultado.uf)
        )
    ]
    if not ufs:
        return {"versao": urna_mod.VERSAO, "secoes": 0, "ufs": []}

    if numero is None:
        numero = _mais_votado_nas_secoes(session, eleicao, turno, cargo, ufs)

    amostra: list[urna_mod.Ponto] = []
    total = _urna_censo_vazio()
    onde_esta_a_urna: dict[str, str] = {}
    sem_urna_eletronica = 0
    repetidas: list[dict] = []
    biometria_uf: list[dict] = []
    discrepantes: list = []
    cronologia_uf: list[dict] = []
    tardios: list = []
    lentos_emissao: list = []
    lentos_transmissao: list = []
    carga_tardia: list = []
    carga_na_vespera = 0
    chegada: Counter = Counter()
    lotes: set[str] = set()
    dias: Counter = Counter()
    dentro = {"secoes": 0, "comparecimento": 0, "nominais": 0, "vencedor": 0}
    fora = {"secoes": 0, "comparecimento": 0, "nominais": 0, "vencedor": 0}

    # A vespera precisa ser conhecida antes de rodar o teste de carga, e ela
    # vem dos dados. Uma consulta so de datas resolve sem uma segunda passada
    # sobre as secoes inteiras.
    for (quando,) in session.execute(
        select(SecaoResultado.encerrada_em).where(
            SecaoResultado.eleicao == eleicao,
            SecaoResultado.turno == turno,
            SecaoResultado.cargo == cargo,
            SecaoResultado.encerrada_em.is_not(None),
        )
    ):
        # O fuso vem do proprio dado: a coluna e `timestamptz` e a comparacao
        # contra a vespera precisa dos dois lados no mesmo relogio.
        dias[quando.replace(hour=0, minute=0, second=0, microsecond=0)] += 1
    pleito = max(dias, key=dias.get, default=None)

    for uf in ufs:
        urnas = _urnas_da_uf(session, eleicao, turno, cargo, uf)

        c = urna_mod.censo(urnas)
        total["secoes"] += c.secoes
        total["por_tipo"].update(c.por_tipo)
        total["comparecimento_por_tipo"].update(c.comparecimento_por_tipo)
        total["com_junta"] += c.com_junta
        total["comparecimento_com_junta"] += c.comparecimento_com_junta
        total["com_agregadas"] += c.com_agregadas
        total["sem_metadado"] += c.sem_metadado

        b = urna_mod.biometria(urnas, numero)
        amostra.extend(urna_mod.pontos(urnas, numero))
        biometria_uf.append(
            {
                "uf": uf,
                "secoes": b.secoes_consideradas,
                "taxa": b.taxa_nacional,
                "taxa_mediana": b.taxa_mediana,
                "correlacao": b.correlacao,
                "discrepantes": len(b.discrepantes),
                "impossiveis": len(b.impossiveis),
            }
        )
        discrepantes.extend(b.discrepantes[:limite_achados])

        # Urna repetida e teste NACIONAL: o numero de serie e unico no pais, e
        # a mesma urna em dois estados seria o achado mais forte da bateria.
        #
        # Secao apurada por junta fica fora: ali nao houve urna eletronica e o
        # numero e marcador compartilhado, nao serie. Contadas em separado.
        for u in urnas:
            if u.numero and urna_mod._tem_urna_eletronica(u):
                visto = onde_esta_a_urna.get(u.numero)
                if visto is None:
                    onde_esta_a_urna[u.numero] = u.chave
                else:
                    repetidas.append(
                        {"urna": u.numero, "secoes": [visto, u.chave]}
                    )
            elif u.numero:
                sem_urna_eletronica += 1
            if u.flashcard:
                lotes.add(u.flashcard)

        e = urna_mod.equipamento(urnas, pleito=pleito)
        carga_tardia.extend(e.carga_tardia[:limite_achados])
        carga_na_vespera += e.carga_na_vespera

        cr = urna_mod.cronologia(urnas)
        cronologia_uf.extend(
            {
                "uf": x.uf, "secoes": x.secoes,
                "encerramento_mediano": x.encerramento_mediano,
                "emissao_mediana": x.emissao_mediana,
                "transmissao_mediana": x.transmissao_mediana,
            }
            for x in cr.por_uf
        )
        tardios.extend(cr.encerramento_tardio[:limite_achados])
        lentos_emissao.extend(cr.emissao_lenta[:limite_achados])
        lentos_transmissao.extend(cr.transmissao_lenta[:limite_achados])
        chegada.update(dict(cr.chegada))

        if janela_inicio is not None and janela_fim is not None:
            for u in urnas:
                alvo = dentro if _na_janela(u, janela_inicio, janela_fim) else fora
                if u.recebido_em is None:
                    continue
                alvo["secoes"] += 1
                alvo["comparecimento"] += u.comparecimento
                alvo["nominais"] += u.votos_nominais
                alvo["vencedor"] += u.por_candidato.get(numero, 0)

    for lista in (discrepantes, tardios, lentos_emissao, lentos_transmissao):
        lista.sort(key=lambda a: -a.escore)

    # Sem janela pedida, a propria serie de chegada aponta uma: o maior
    # silencio da transmissao. A janela NAO e o silencio -- dentro dele nao
    # chegou nada, e comparar com o vazio nao mede coisa alguma. E o que
    # chegou LOGO DEPOIS que a transmissao voltou, pelo mesmo tanto de tempo
    # que ela ficou parada. Essa e a pergunta auditavel: o lote que voltou
    # veio diferente do resto?
    pausa = _maior_silencio(sorted(chegada.items()))
    if janela_inicio is None and janela_fim is None and pausa is not None:
        janela_inicio, janela_fim = pausa
        dentro, fora = _janela_em_sql(
            session, eleicao, turno, cargo, numero, janela_inicio, janela_fim
        )

    decis = urna_mod.decis_de(amostra)
    amplitude = (
        decis[-1].fatia_vencedor - decis[0].fatia_vencedor
        if len(decis) > 1 else 0.0
    )
    comp_total = sum(p.comparecimento for p in amostra)

    return {
        "versao": urna_mod.VERSAO,
        "eleicao": eleicao,
        "turno": turno,
        "cargo": cargo,
        "referencia": numero,
        "secoes": total["secoes"],
        "ufs": ufs,
        "pleito": pleito.isoformat() if pleito else None,
        "censo": {
            "secoes": total["secoes"],
            "por_tipo": dict(total["por_tipo"]),
            "comparecimento_por_tipo": dict(total["comparecimento_por_tipo"]),
            "com_junta": total["com_junta"],
            "comparecimento_com_junta": total["comparecimento_com_junta"],
            "com_agregadas": total["com_agregadas"],
            "sem_metadado": total["sem_metadado"],
            "fora_do_ordinario": total["secoes"]
            - total["por_tipo"].get(urna_mod.TIPO_URNA[1], 0),
        },
        "biometria": {
            "secoes": len(amostra),
            "taxa": (
                sum(p.taxa * p.comparecimento for p in amostra) / comp_total
                if comp_total else 0.0
            ),
            "correlacao": urna_mod.correlacao_de(amostra),
            "amplitude_entre_decis": amplitude,
            "decis": [
                {
                    "ordem": d.ordem, "taxa_minima": d.taxa_minima,
                    "taxa_maxima": d.taxa_maxima, "secoes": d.secoes,
                    "comparecimento": d.comparecimento,
                    "fatia_vencedor": d.fatia_vencedor,
                }
                for d in decis
            ],
            "por_uf": biometria_uf,
            "discrepantes": [
                _achado_cru(a) for a in discrepantes[:limite_achados]
            ],
        },
        "equipamento": {
            "urnas_distintas": len(onde_esta_a_urna),
            "repetidas": repetidas[:limite_achados],
            "sem_urna_eletronica": sem_urna_eletronica,
            "carga_na_vespera": carga_na_vespera,
            "lotes_de_flashcard": len(lotes),
            "carga_tardia": [
                _achado_cru(a) for a in carga_tardia[:limite_achados]
            ],
        },
        "cronologia": {
            "por_uf": cronologia_uf,
            "encerramento_tardio": [
                _achado_cru(a) for a in tardios[:limite_achados]
            ],
            "emissao_lenta": [
                _achado_cru(a) for a in lentos_emissao[:limite_achados]
            ],
            "transmissao_lenta": [
                _achado_cru(a) for a in lentos_transmissao[:limite_achados]
            ],
            "chegada": [
                {"instante": q.isoformat(), "secoes": n}
                for q, n in sorted(chegada.items())
            ],
        },
        "janela": (
            None
            if janela_inicio is None or janela_fim is None
            else {
                "inicio": janela_inicio.isoformat(),
                "fim": janela_fim.isoformat(),
                "dentro": dentro,
                "fora": fora,
                "fatia_dentro": (
                    dentro["vencedor"] / dentro["nominais"]
                    if dentro["nominais"] else 0.0
                ),
                "fatia_fora": (
                    fora["vencedor"] / fora["nominais"]
                    if fora["nominais"] else 0.0
                ),
            }
        ),
    }


#: Silencio minimo para a pausa valer como pausa. Abaixo disso e so a
#: granularidade da caixa de dez minutos respirando.
SILENCIO_MINIMO = timedelta(minutes=20)


def _maior_silencio(
    chegada: list[tuple[datetime, int]],
) -> tuple[datetime, datetime] | None:
    """Maior intervalo sem chegada, devolvido como o lote que veio DEPOIS.

    A serie vem em caixas de dez minutos. Dois vizinhos separados por mais de
    dez minutos significam caixas vazias entre eles -- a transmissao parou.
    Devolve o intervalo que comeca quando ela voltou e dura o mesmo tanto que
    ficou parada, que e o lote a comparar com o resto.
    """
    if len(chegada) < 2:
        return None
    maior = timedelta(0)
    volta: datetime | None = None
    for (antes, _), (depois, _) in zip(chegada, chegada[1:]):
        vazio = depois - antes - timedelta(minutes=10)
        if vazio > maior:
            maior, volta = vazio, depois
    if volta is None or maior < SILENCIO_MINIMO:
        return None
    return volta, volta + maior


def _janela_em_sql(
    session: Session,
    eleicao: int,
    turno: int,
    cargo: int,
    numero: str,
    inicio: datetime,
    fim: datetime,
) -> tuple[dict, dict]:
    """Soma dentro e fora da janela no banco, nao em Python.

    A janela e descoberta depois do laco por UF, e repetir a leitura de meio
    milhao de secoes so para somar quatro numeros seria desperdicio. O voto do
    candidato sai do JSONB pelo proprio Postgres.
    """
    do_candidato = func.coalesce(
        func.cast(
            SecaoResultado.por_candidato[numero].astext, sqltypes.BigInteger
        ),
        0,
    )
    dentro_da_janela = SecaoResultado.recebido_em.between(inicio, fim)
    linhas = session.execute(
        select(
            dentro_da_janela.label("dentro"),
            func.count().label("secoes"),
            func.sum(SecaoResultado.comparecimento).label("comparecimento"),
            func.sum(SecaoResultado.votos_nominais).label("nominais"),
            func.sum(do_candidato).label("vencedor"),
        )
        .where(
            SecaoResultado.eleicao == eleicao,
            SecaoResultado.turno == turno,
            SecaoResultado.cargo == cargo,
            SecaoResultado.recebido_em.is_not(None),
        )
        .group_by(dentro_da_janela)
    ).all()

    vazio = {"secoes": 0, "comparecimento": 0, "nominais": 0, "vencedor": 0}
    dentro, fora = dict(vazio), dict(vazio)
    for l in linhas:
        alvo = dentro if l.dentro else fora
        alvo["secoes"] = int(l.secoes or 0)
        alvo["comparecimento"] = int(l.comparecimento or 0)
        alvo["nominais"] = int(l.nominais or 0)
        alvo["vencedor"] = int(l.vencedor or 0)
    return dentro, fora


def _secoes_cruas(
    session: Session, eleicao: int, turno: int, cargo: int, uf: str
) -> dict[tuple[str, int, int], dict]:
    """Secoes de uma UF, so com as colunas que o pareamento usa.

    Nao reaproveita `_urnas_da_uf` de proposito: pareando Sao Paulo seriam
    180 mil objetos de vinte e seis campos vivos ao mesmo tempo, e aqui bastam
    seis colunas por secao.
    """
    linhas = session.execute(
        select(
            SecaoResultado.municipio,
            SecaoResultado.municipio_nome,
            SecaoResultado.zona,
            SecaoResultado.secao,
            SecaoResultado.comparecimento,
            SecaoResultado.biometria_sem_habilitacao,
            SecaoResultado.por_candidato,
        ).where(
            SecaoResultado.eleicao == eleicao,
            SecaoResultado.turno == turno,
            SecaoResultado.cargo == cargo,
            SecaoResultado.uf == uf,
        )
    )
    return {
        (l.municipio, l.zona, l.secao): {
            "nome": l.municipio_nome,
            "comparecimento": l.comparecimento,
            "biometria": l.biometria_sem_habilitacao,
            "votos": {k: int(v) for k, v in (l.por_candidato or {}).items()},
        }
        for l in linhas
    }


def urna_pareada(
    session: Session,
    cargo: int,
    eleicao: int,
    turno: int,
    eleicao_anterior: int,
    turno_anterior: int = 1,
    *,
    limite_achados: int = 50,
) -> dict:
    """Biometria contornada pareada entre dois turnos, secao a secao.

    A fatia de cada candidato e tomada ENTRE OS DOIS FINALISTAS, nunca sobre
    os validos: no 1o turno havia doze candidatos, e dividir pelos validos de
    cada turno compararia uma disputa de doze com uma de dois.

    O pareamento e feito dentro da UF porque a chave da secao e local, e isso
    tambem limita a memoria a duas UFs por vez.
    """
    ufs = [
        u for (u,) in session.execute(
            select(SecaoResultado.uf)
            .where(
                SecaoResultado.eleicao == eleicao,
                SecaoResultado.turno == turno,
                SecaoResultado.cargo == cargo,
            )
            .distinct()
            .order_by(SecaoResultado.uf)
        )
    ]
    if not ufs:
        return {"disponivel": False, "versao": urna_mod.VERSAO, "motivo": "sem secoes"}

    finalistas = _dois_finalistas(session, eleicao, turno, cargo, ufs)
    if len(finalistas) < 2:
        return {
            "disponivel": False,
            "versao": urna_mod.VERSAO,
            "motivo": "menos de dois candidatos",
        }
    alvo = finalistas[0]

    pares: list[urna_mod.ParDeUrna] = []
    sem_par = 0
    sem_biometria = 0
    for uf in ufs:
        antes = _secoes_cruas(session, eleicao_anterior, turno_anterior, cargo, uf)
        depois = _secoes_cruas(session, eleicao, turno, cargo, uf)
        for chave, d2 in depois.items():
            d1 = antes.get(chave)
            if d1 is None:
                sem_par += 1
                continue
            if d1["biometria"] is None or d2["biometria"] is None:
                sem_biometria += 1
                continue
            f1 = _fatia_entre(d1["votos"], finalistas, alvo)
            f2 = _fatia_entre(d2["votos"], finalistas, alvo)
            if f1 is None or f2 is None:
                continue
            municipio, zona, secao = chave
            pares.append(
                urna_mod.ParDeUrna(
                    chave=f"{uf}-{municipio}-{zona}-{secao}",
                    uf=uf,
                    municipio_nome=d2["nome"],
                    zona=zona,
                    secao=secao,
                    taxa_1=(
                        d1["biometria"] / d1["comparecimento"]
                        if d1["comparecimento"] > 0 else 0.0
                    ),
                    taxa_2=(
                        d2["biometria"] / d2["comparecimento"]
                        if d2["comparecimento"] > 0 else 0.0
                    ),
                    fatia_1=f1,
                    fatia_2=f2,
                    comparecimento_1=d1["comparecimento"],
                    comparecimento_2=d2["comparecimento"],
                    votos_finalistas_2=sum(
                        d2["votos"].get(n, 0) for n in finalistas
                    ),
                )
            )

    a = urna_mod.biometria_pareada(pares)
    return {
        "disponivel": a.secoes > 0,
        "versao": a.versao,
        "alvo": alvo,
        "finalistas": finalistas,
        "pares": len(pares),
        "utilizaveis": a.secoes,
        "secoes_sem_par": sem_par,
        "secoes_sem_biometria": sem_biometria,
        "taxa_1": a.taxa_1,
        "taxa_2": a.taxa_2,
        "delta_taxa_mediano": a.delta_taxa_mediano,
        "delta_fatia_mediano": a.delta_fatia_mediano,
        "correlacao": a.correlacao,
        "correlacao_por_uf": a.correlacao_por_uf,
        "amplitude_entre_decis": a.amplitude_entre_decis,
        "leitura": a.leitura,
        "decis": [
            {
                "ordem": d.ordem,
                "delta_taxa_minimo": d.delta_taxa_minimo,
                "delta_taxa_maximo": d.delta_taxa_maximo,
                "secoes": d.secoes,
                "votos": d.votos,
                "delta_fatia": d.delta_fatia,
            }
            for d in a.decis
        ],
        "discrepantes": [_achado_cru(x) for x in a.discrepantes[:limite_achados]],
        "discrepantes_total": len(a.discrepantes),
    }


def _dois_finalistas(
    session: Session, eleicao: int, turno: int, cargo: int, ufs: list[str]
) -> list[str]:
    total: dict[str, int] = {}
    for uf in ufs:
        for (pc,) in session.execute(
            select(SecaoResultado.por_candidato).where(
                SecaoResultado.eleicao == eleicao,
                SecaoResultado.turno == turno,
                SecaoResultado.cargo == cargo,
                SecaoResultado.uf == uf,
            )
        ):
            for n, v in (pc or {}).items():
                total[n] = total.get(n, 0) + int(v)
    return [n for n, _ in sorted(total.items(), key=lambda p: -p[1])[:2]]


def _fatia_entre(
    votos: dict[str, int], finalistas: list[str], alvo: str
) -> float | None:
    soma = sum(votos.get(n, 0) for n in finalistas)
    return votos.get(alvo, 0) / soma if soma > 0 else None


#: Camadas que podem ser gravadas e servidas de `analise_runs`.
CAMADAS = ("urna", "urna_pareada")


def gravar_analise(
    session: Session,
    camada: str,
    eleicao: int,
    turno: int,
    cargo: int,
    resultado: dict,
    *,
    parametros: dict | None = None,
    segundos: float | None = None,
) -> None:
    """Grava a execucao, substituindo a da mesma versao.

    A chave inclui a versao do algoritmo: rodar de novo com versao nova cria
    linha nova e preserva o que foi afirmado com a anterior.
    """
    versao = str(resultado.get("versao") or "sem-versao")
    valores = {
        "camada": camada, "versao": versao, "eleicao": eleicao,
        "turno": turno, "cargo": cargo,
        "parametros": parametros or {},
        "resultado": resultado,
        "segundos": segundos,
    }
    stmt = insert(AnaliseRun).values(**valores)
    session.execute(
        stmt.on_conflict_do_update(
            constraint="uq_analise_run",
            set_={
                "resultado": stmt.excluded.resultado,
                "parametros": stmt.excluded.parametros,
                "segundos": stmt.excluded.segundos,
                "criado_em": func.now(),
            },
        )
    )


def analise_gravada(
    session: Session, camada: str, eleicao: int, turno: int, cargo: int
) -> dict | None:
    """A execucao mais recente desta camada, se existir.

    Ordena por `criado_em` e nao por versao: comparar versao como texto daria
    "urna-1.10.0" antes de "urna-1.9.0", e a mais recente e a que se quer.
    """
    linha = session.execute(
        select(AnaliseRun)
        .where(
            AnaliseRun.camada == camada,
            AnaliseRun.eleicao == eleicao,
            AnaliseRun.turno == turno,
            AnaliseRun.cargo == cargo,
        )
        .order_by(AnaliseRun.criado_em.desc())
        .limit(1)
    ).scalar_one_or_none()
    if linha is None:
        return None
    return {
        **linha.resultado,
        "gravado_em": linha.criado_em.isoformat(),
        "segundos": float(linha.segundos) if linha.segundos is not None else None,
        "ao_vivo": False,
    }


def _chegadas_do_pleito(
    session: Session, eleicao: int, turno: int, cargo: int, alvo: str
) -> list:
    """Fila de chegada do pleito, so com o que o teste de degrau usa."""
    do_alvo = func.coalesce(
        func.cast(SecaoResultado.por_candidato[alvo].astext, sqltypes.BigInteger),
        0,
    )
    linhas = session.execute(
        select(
            SecaoResultado.uf,
            SecaoResultado.municipio,
            SecaoResultado.zona,
            SecaoResultado.secao,
            SecaoResultado.recebido_em,
            SecaoResultado.votos_nominais,
            do_alvo.label("do_alvo"),
        ).where(
            SecaoResultado.eleicao == eleicao,
            SecaoResultado.turno == turno,
            SecaoResultado.cargo == cargo,
            SecaoResultado.recebido_em.is_not(None),
            SecaoResultado.votos_nominais > 0,
        )
    )
    return [
        insercao.Chegada(
            uf=l.uf, municipio=l.municipio, zona=l.zona, secao=l.secao,
            recebido_em=l.recebido_em, votos=l.votos_nominais,
            do_alvo=int(l.do_alvo),
        )
        for l in linhas
    ]


#: Campos de hora cuja textura e medida.
CAMPOS_DE_HORA = ("encerrada_em", "emitido_em", "recebido_em")


def _texturas(session: Session, eleicao: int, turno: int, cargo: int) -> list:
    """Uma passada por campo, carregando so a coluna daquele campo."""
    saida = []
    for nome in CAMPOS_DE_HORA:
        coluna = getattr(SecaoResultado, nome)
        instantes = [
            q for (q,) in session.execute(
                select(coluna).where(
                    SecaoResultado.eleicao == eleicao,
                    SecaoResultado.turno == turno,
                    SecaoResultado.cargo == cargo,
                    coluna.is_not(None),
                )
            )
        ]
        saida.append(insercao.textura(nome, instantes))
    return saida


def _impossibilidades_de_tempo(
    session: Session, eleicao: int, turno: int, cargo: int
) -> list:
    """So as linhas que violam, filtradas no banco.

    A regra fica no modulo de analise, que e onde ela e testada; o banco so
    evita trazer meio milhao de linhas de cinco datas para contar algumas
    centenas de violacoes.
    """
    S = SecaoResultado
    violacao = or_(
        S.recebido_em < S.emitido_em,
        S.emitido_em < S.encerrada_em,
        S.encerrada_em < S.aberta_em,
        S.carga_em > S.aberta_em,
    )
    linhas = session.execute(
        select(
            S.uf, S.votos_nominais, S.aberta_em, S.encerrada_em,
            S.emitido_em, S.recebido_em, S.carga_em,
        ).where(
            S.eleicao == eleicao, S.turno == turno, S.cargo == cargo, violacao
        )
    )
    return insercao.impossibilidades([dict(l._mapping) for l in linhas])


def insercao_do_pleito(
    session: Session,
    eleicao: int,
    turno: int,
    cargo: int,
    alvo: str | None = None,
    *,
    eleicao_controle: int | None = None,
    turno_controle: int = 1,
    limite: int = 30,
) -> dict:
    """Bateria contra dado inserido e carimbado para tras.

    `eleicao_controle` liga a comparacao com o outro turno, que e o que separa
    "esta UF transmite assim" de "esta UF transmitiu assim desta vez".
    """
    ufs = [
        u for (u,) in session.execute(
            select(SecaoResultado.uf)
            .where(
                SecaoResultado.eleicao == eleicao,
                SecaoResultado.turno == turno,
                SecaoResultado.cargo == cargo,
            )
            .distinct()
        )
    ]
    if not ufs:
        return {"disponivel": False, "versao": insercao.VERSAO}

    if alvo is None:
        alvo = _mais_votado_nas_secoes(session, eleicao, turno, cargo, ufs)

    chegadas = _chegadas_do_pleito(session, eleicao, turno, cargo, alvo)
    controle = None
    if eleicao_controle is not None:
        por_uf: dict[str, list] = defaultdict(list)
        for c in _chegadas_do_pleito(
            session, eleicao_controle, turno_controle, cargo, alvo
        ):
            por_uf[c.uf].append(c)
        controle = dict(por_uf)

    r = insercao.analisar(
        chegadas, alvo,
        controle_por_uf=controle,
        texturas=_texturas(session, eleicao, turno, cargo),
        impossiveis=_impossibilidades_de_tempo(session, eleicao, turno, cargo),
    )

    def fatia_crua(f) -> dict:
        return {
            "ordem": f.ordem, "de": f.de.isoformat(), "ate": f.ate.isoformat(),
            "secoes": f.secoes, "votos": f.votos, "fatia_alvo": f.fatia_alvo,
        }

    return {
        "disponivel": True,
        "versao": r.versao,
        "eleicao": eleicao,
        "turno": turno,
        "alvo": alvo,
        "secoes": r.secoes,
        "parametros": r.parametros,
        "leitura": r.leitura,
        "amplitude_nacional": r.amplitude_nacional,
        "maior_degrau_nacional": r.maior_degrau_nacional,
        "curva_nacional": [fatia_crua(f) for f in r.curva_nacional],
        "degraus_nacionais": [
            {
                "entre": d.entre, "salto": d.salto,
                "instante": d.instante.isoformat(),
                "votos_depois": d.votos_depois,
            }
            for d in insercao.degraus("BR", r.curva_nacional)[:10]
        ],
        "por_uf": [
            {
                "uf": c.uf, "secoes": c.secoes, "amplitude": c.amplitude,
                "maior_degrau": c.maior_degrau,
                "degrau_controle": c.degrau_controle,
                "excesso": c.excesso_sobre_o_controle,
                "curva": [f.fatia_alvo for f in c.fatias],
            }
            for c in sorted(
                r.curvas_por_uf, key=lambda x: -x.excesso_sobre_o_controle
            )
        ],
        "degraus_marcados": [
            {
                "uf": d.uf, "entre": d.entre, "salto": d.salto,
                "instante": d.instante.isoformat(),
                "votos_depois": d.votos_depois,
                "escore": round(d.escore, 2), "classe": d.classe_,
            }
            for d in r.degraus_marcados[:limite]
        ],
        "texturas": [
            {
                "campo": t.campo, "amostra": t.amostra,
                "qui_quadrado": round(t.qui_quadrado, 1),
                "maior_desvio": round(t.maior_desvio, 3),
                "segundo_zero": t.segundo_zero,
                "distintos": t.distintos,
                "maior_simultaneidade": t.maior_simultaneidade,
                "leitura": t.leitura,
            }
            for t in r.texturas
        ],
        "impossibilidades": [
            {
                "tipo": i.tipo, "secoes": i.secoes, "votos": i.votos,
                "por_uf": i.por_uf, "pior": i.pior,
                "explicacao": i.explicacao,
            }
            for i in r.impossibilidades
        ],
    }
