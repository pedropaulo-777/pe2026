"use client";

import { useEffect, useMemo, useState } from "react";
import { AMBIENTES, type Ambiente } from "@/lib/api";
import type { Geo } from "@/components/mapa-tipos";
import { dataHora, inteiro, paraNumero, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { useNacional } from "@/hooks/useNacional";
import { Velocidade } from "@/components/noc/Velocidade";
import { MapaNOC } from "@/components/noc/MapaNOC";
import { Moldura } from "@/components/noc/Moldura";
import { MarcaDeHorario } from "@/components/noc/MarcaDeHorario";
import {
  AbaDeLideranca,
  FundoDoLider,
  ladosDoCabo,
  PlacarCentral,
} from "@/components/noc/PlacarCentral";
import { Telemetria } from "@/components/noc/Telemetria";
import { Comunicacoes } from "@/components/noc/Comunicacoes";
import { MovimentoReduzido } from "@/components/noc/MovimentoReduzido";
import { SeletorTema } from "@/components/noc/SeletorTema";
import { Evolucao } from "@/components/noc/Evolucao";

function Esperando({ texto }: { texto: string }) {
  return (
    <div className="flex h-full items-center justify-center">
      <p className="respiro font-mono text-[11px] tracking-widest text-[var(--texto-fraco)]">
        {texto.toUpperCase()}…
      </p>
    </div>
  );
}

export default function Painel() {
  const [ambiente, setAmbiente] = useState<Ambiente>(AMBIENTES[0]);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  // Largura que o mapa ocupa de fato. Enquanto for 0 o painel do mapa divide
  // o espaço como antes; depois da primeira medida ele passa a ter a largura
  // exata da malha, e a sobra lateral vai para a coluna da esquerda.
  const [larguraMapa, setLarguraMapa] = useState(0);

  const { resultado, ufs, status, conectado, semDados, erro } =
    useNacional(ambiente);

  useEffect(() => {
    fetch("/geo/br-uf.json")
      .then((r) => r.json())
      .then(setGeo)
      .catch(() => undefined);
  }, []);

  const alternarUf = (s: string) =>
    setSelecionada((atual) => (atual === s ? null : s));

  const detalhe = selecionada ? ufs.get(selecionada) : null;

  return (
    <main className="grade-noc relative flex h-screen w-screen flex-col gap-2 overflow-hidden p-2">
      <Comunicacoes />
      {/* ── Barra superior ─────────────────────────────────────────── */}
      <header className="moldura flex shrink-0 flex-wrap items-center justify-between gap-x-5 gap-y-1 px-3 py-1.5">
        <div className="flex items-baseline gap-3">
          <h1 className="text-sm font-bold tracking-[0.22em] text-[var(--amarelo)]">
            PAINEL ELEITORAL
          </h1>
          <span className="text-[10px] tracking-[0.14em] text-[var(--texto-fraco)]">
            TRIBUNAL SUPERIOR ELEITORAL · DIVULGAÇÃO OFICIAL
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px]">
          <Indicador
            ok={conectado}
            rotuloOk="TEMPO REAL"
            rotuloFalha="RECONECTANDO"
          />
          <Indicador
            ok={!!status?.ultima_coleta}
            rotuloOk="COLETA ATIVA"
            rotuloFalha="COLETA SEM REGISTRO"
          />
          {/* Horário do registro mais recente que o TSE já publicou em
              QUALQUER abrangência — nacional ou UF. Difere do selo do painel de
              apuração, que mostra o do snapshot nacional em tela: uma UF pode
              ter totalizado depois da última consolidação nacional. */}
          <span
            className="text-[var(--texto-fraco)]"
            title="Horário de totalização do registro mais recente publicado pelo TSE, em qualquer abrangência. Não é o horário da última atualização da tela."
          >
            ÚLTIMO REGISTRO TSE{" "}
            <span className="font-mono text-[var(--texto)]">
              {dataHora(status?.ultimo_dado_oficial)}
            </span>
          </span>
          <span className="text-[var(--texto-fraco)]">
            SNAPSHOTS{" "}
            <span className="font-mono text-[var(--verde-claro)]">
              {inteiro(status?.snapshots_total)}
            </span>
          </span>

          <MovimentoReduzido />

          <SeletorTema />

          <div className="flex overflow-hidden border border-[var(--borda)]">
            {AMBIENTES.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setAmbiente(a)}
                aria-pressed={ambiente.id === a.id}
                className={`px-2 py-0.5 font-mono text-[10px] tracking-wider transition-colors ${
                  ambiente.id === a.id
                    ? a.sintetico
                      ? "bg-[var(--aviso-borda)] text-[var(--aviso-fundo)]"
                      : "bg-[var(--azul)] text-black"
                    : "text-[var(--texto-fraco)] hover:text-[var(--texto)]"
                }`}
              >
                {a.rotulo}
              </button>
            ))}
          </div>
        </div>
      </header>

      {ambiente.sintetico && (
        <div className="shrink-0 border border-[var(--aviso-borda)] bg-[var(--aviso-fundo)] px-3 py-1 text-center text-[10px] font-semibold tracking-[0.2em] text-[var(--aviso-texto)]">
          AMBIENTE SIMULADO — DADO SINTÉTICO DE ENSAIO, NÃO É RESULTADO OFICIAL
        </div>
      )}

      {/* ── Corpo ──────────────────────────────────────────────────── */}
      {/*
        Flex, não grid de 12 colunas.
        O mapa precisa de uma largura em pixels — a da malha projetada — e
        fração de grade não dá isso: sobrava faixa vazia dos dois lados do
        Brasil. Aqui o mapa fica com largura exata, a coluna da direita com
        largura fixa, e a da esquerda absorve toda a sobra, que é o que faz o
        painel de evolução crescer.
      */}
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        {/* Faixa de totalização: percentual no centro, números menores nas
            laterais. Horizontal de propósito — ocupa pouca altura e devolve
            espaço vertical para a evolução, que é onde a leitura precisa. */}
        <Moldura
          titulo="TOTALIZAÇÃO"
          origem="oficial"
          altura={92}
          raios={false}
          acoes={
              resultado ? (
                <MarcaDeHorario
                  totalizadoEm={resultado.totalizado_em}
                  intervaloEsperadoS={status?.intervalo_coleta_s}
                  final={resultado.final}
                />
              ) : undefined
          }
        >
          {resultado ? (
            <FaixaTotalizacao dados={resultado} />
          ) : (
            <Esperando texto="sem dado" />
          )}
        </Moldura>

        {/* Margem extra acima: e nela que a aba de lideranca aparece,
            por fora da barra. O placar devolve a mesma altura, entao o
            conjunto ocupa o mesmo espaco de antes. */}
        <div className="relative shrink-0" style={{ marginTop: 14 }}>
          {/* Aba fora da barra, irma da moldura e nao filha dela.
              Dentro do placar ela se ancorava no corpo, que comeca abaixo do
              cabecalho, e "subir" apenas a levava para cima da corda, ainda
              dentro do painel. Aqui o zero e o topo da secao, e o recorte da
              moldura nao a alcanca. */}
          {resultado && <AbaDeLideranca {...ladosDoCabo(resultado)} />}

          <Moldura
            titulo="APURAÇÃO · PRESIDENTE DA REPÚBLICA"
            origem="oficial"
            altura={192}
            raios={false}
            fundo={resultado ? <FundoDoLider {...ladosDoCabo(resultado)} /> : null}
            /* O horário do registro fica junto do selo de origem, não na barra
               de status: ele qualifica o dado deste painel. Numa tela que se
               atualiza sozinha, "DADO OFICIAL" sem horário deixa implícito que
               é o dado de agora. */
            acoes={
              resultado ? (
                <MarcaDeHorario
                  totalizadoEm={resultado.totalizado_em}
                  intervaloEsperadoS={status?.intervalo_coleta_s}
                  final={resultado.final}
                />
              ) : undefined
            }
          >
            {resultado ? (
              <PlacarCentral dados={resultado} />
            ) : semDados ? (
              <AguardandoPleito ambiente={ambiente} />
            ) : erro ? (
              <Esperando texto={`falha na api: ${erro}`} />
            ) : (
              <Esperando texto="carregando" />
            )}
          </Moldura>
        </div>

        <div className="flex min-h-0 flex-1 gap-2">
        {/* Coluna esquerda — só a evolução, ocupando tudo.
            É o único painel cuja leitura depende de área: duas séries a um
            ponto percentual de distância precisam de altura para se separar e
            de largura para mostrar os degraus de cada bloco. */}
        <div className="flex min-w-0 flex-1 flex-col">
          <Moldura
            titulo="EVOLUÇÃO PERCENTUAL"
            origem="calculo"
            className="min-h-0 flex-1"
          >
            <Evolucao ambiente={ambiente} gatilho={resultado?.snapshot_id ?? null} />
          </Moldura>
        </div>

        {/* Mapa central, sem moldura.
            Solto sobre o fundo: o mapa e a peca que o olho procura primeiro, e
            quadro, titulo e selo em volta dele so competiam com a leitura. Os
            paineis ao lado mantem moldura, e o contraste entre emoldurado e
            solto e o que coloca o mapa em primeiro plano.
            O selo de origem sai daqui, mas nao do painel: totalizacao,
            apuracao e estados continuam marcados, e o ambiente sintetico tem
            faixa propria no topo. Nenhuma projecao e exibida no mapa. */}
        <div
          className={`relative flex min-h-0 ${larguraMapa ? "shrink-0" : "flex-1"}`}
          style={larguraMapa ? { width: larguraMapa } : undefined}
        >
          <div className="relative min-w-0 flex-1">
            {!geo ? (
              <Esperando texto="carregando malha do ibge" />
            ) : (
              <MapaNOC
                geo={geo}
                ufs={ufs}
                selecionada={selecionada}
                onSelecionar={alternarUf}
                onLarguraNatural={setLarguraMapa}
              />
            )}

            {detalhe && (
              <div className="entra absolute bottom-2 left-2 border border-[var(--azul)] bg-[var(--cartao)]/95 px-2 py-1.5 text-[11px]">
                <strong className="font-mono text-[var(--amarelo)]">
                  {detalhe.uf.toUpperCase()}
                </strong>{" "}
                <span className="text-[var(--texto-fraco)]">
                  {percentual(detalhe.percentual_totalizado)} apurado
                </span>
                <p style={{ color: corCandidato(detalhe.lider_numero).forte }}>
                  {nomeExibicao(detalhe.lider_numero ?? "", detalhe.lider_nome ?? "")} ·{" "}
                  {inteiro(detalhe.lider_votos)}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Coluna direita — mesmo `flex-1` da esquerda.
            Com as duas colunas crescendo igual, a sobra se divide em partes
            iguais e o mapa fica no centro da tela, em vez de empurrado para a
            direita por uma coluna esquerda larga. */}
        <div className="flex min-w-0 flex-1 gap-2">
          <Moldura
            titulo="ESTADOS"
            origem="oficial"
            className="min-w-0 flex-1"
            corpoClassName="overflow-y-auto"
          >
            <ListaUfs
              ufs={ufs}
              selecionada={selecionada}
              onSelecionar={alternarUf}
            />
          </Moldura>

          {/* Ao lado dos estados: as duas medem como a coleta está andando, e
              ficam juntas uma sobre a outra. Saíram da coluna da esquerda
              para devolver a área inteira ao gráfico de evolução. */}
          <div className="flex w-[300px] shrink-0 flex-col gap-2">
            <Moldura
              titulo="VELOCIDADE DA APURAÇÃO"
              origem="calculo"
              altura={214}
            >
              {resultado ? (
                <Velocidade dados={resultado} />
              ) : (
                <Esperando texto="sem dado" />
              )}
            </Moldura>

            <Moldura
              titulo="FLUXO DE COLETA"
              origem="oficial"
              className="min-h-0 flex-1"
            >
              <Telemetria
                status={status}
                ufs={ufs}
                snapshotId={resultado?.snapshot_id ?? null}
              />
            </Moldura>
          </div>
        </div>
        </div>
      </div>
    </main>
  );
}

function Indicador({
  ok,
  rotuloOk,
  rotuloFalha,
}: {
  ok: boolean;
  rotuloOk: string;
  rotuloFalha: string;
}) {
  return (
    <span className="flex items-center gap-1.5 text-[var(--texto-fraco)]">
      <span
        className={`inline-block h-1.5 w-1.5 rounded-full ${ok ? "respiro" : ""}`}
        style={{ background: ok ? "var(--verde-claro)" : "#8a6d00" }}
      />
      {ok ? rotuloOk : rotuloFalha}
    </span>
  );
}

function AguardandoPleito({ ambiente }: { ambiente: Ambiente }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1">
      <p className="respiro font-mono text-sm tracking-[0.2em] text-[var(--amarelo)]">
        AGUARDANDO DIVULGAÇÃO
      </p>
      <p className="text-[11px] text-[var(--texto-fraco)]">
        {ambiente.nota ?? "sem dado para este pleito"}
      </p>
      <p className="text-[10px] text-[var(--texto-fraco)]">
        O coletor consulta em intervalo crescente enquanto os arquivos não
        existem, para não ser bloqueado pelo TSE.
      </p>
    </div>
  );
}

/**
 * Totalização como faixa horizontal no topo.
 *
 * O percentual de seções fica no centro e os números que o acompanham se
 * espalham pelas laterais: votos à esquerda, eleitorado à direita. A separação
 * não é estética — são duas bases diferentes, e empilhá-las numa lista só
 * convida a somar o que não se soma.
 *
 * Horizontal de propósito: ocupa pouca altura e devolve espaço vertical para a
 * evolução, que é onde a leitura depende de espaço.
 *
 * Tudo aqui é número do TSE. A barra é a única coisa desenhada por nós, e é
 * leitura direta do percentual publicado, sem arredondamento nosso.
 */
function FaixaTotalizacao({
  dados,
}: {
  dados: NonNullable<ReturnType<typeof useNacional>["resultado"]>;
}) {
  const pct = paraNumero(dados.secoes.percentual);

  return (
    <div className="flex h-full items-center gap-3 px-4">
      <dl className="flex min-w-0 flex-1 justify-start gap-7">
        <Kpi rotulo="VOTOS VÁLIDOS" valor={dados.votos.validos} destaque />
        <Kpi rotulo="BRANCOS" valor={dados.votos.brancos} />
        <Kpi rotulo="NULOS" valor={dados.votos.nulos} />
      </dl>

      {/* Grupo central deitado, não empilhado.
          Empilhado, percentual + barra + contagem somavam ~54px num corpo de
          59px e a borda do cabeçalho raspava no número. Lado a lado a mesma
          informação ocupa a altura de uma linha só. */}
      <div className="flex shrink-0 items-center gap-3">
        <span className="font-mono text-[32px] font-bold leading-none text-[var(--verde-claro)]">
          {percentual(dados.secoes.percentual)}
        </span>
        {dados.final && (
          <span className="self-start bg-[var(--verde)] px-1 py-px text-[9px] font-bold text-black">
            FINAL
          </span>
        )}
        <div className="w-[170px]">
          <p className="text-[9px] tracking-[0.12em] text-[var(--texto-fraco)]">
            SEÇÕES TOTALIZADAS
          </p>
          {/* O trilho e a parte que falta apurar, e precisa ser visivel:
              sem contraste a barra nao diz quanto resta, so quanto foi. */}
          <div
            className="mt-1 h-2 w-full overflow-hidden rounded-full"
            style={{
              background: "var(--trilho)",
              boxShadow: "inset 0 0 0 1px var(--trilho-borda)",
            }}
          >
            <div
              className="h-full rounded-full bg-[var(--verde-claro)] transition-[width] duration-700"
              style={{ width: `${pct}%`, boxShadow: "0 0 10px var(--verde-claro)" }}
            />
          </div>
          <p className="mt-1 font-mono text-[9px] leading-none text-[var(--texto-fraco)]">
            {inteiro(dados.secoes.totalizadas)} / {inteiro(dados.secoes.totais)}
          </p>
        </div>
      </div>

      <dl className="flex min-w-0 flex-1 justify-end gap-7">
        <Kpi rotulo="APTOS" valor={dados.eleitorado.aptos} />
        <Kpi rotulo="COMPARECIMENTO" valor={dados.eleitorado.comparecimento} />
        <Kpi rotulo="ABSTENÇÃO" valor={dados.eleitorado.abstencao} />
      </dl>
    </div>
  );
}

function Kpi({
  rotulo,
  valor,
  destaque = false,
}: {
  rotulo: string;
  valor: number | null;
  destaque?: boolean;
}) {
  return (
    <div className="shrink-0">
      <dt className="text-[9px] tracking-[0.12em] text-[var(--texto-fraco)]">
        {rotulo}
      </dt>
      <dd
        className={`mt-1 font-mono font-bold leading-none text-[var(--texto)] ${
          destaque ? "text-[19px]" : "text-[15px]"
        }`}
      >
        {inteiro(valor)}
      </dd>
    </div>
  );
}

function ListaUfs({
  ufs,
  selecionada,
  onSelecionar,
}: {
  ufs: Map<string, import("@/lib/api").ResumoUf>;
  selecionada: string | null;
  onSelecionar: (s: string) => void;
}) {
  const lista = [...ufs.values()].sort((a, b) => b.votos_validos - a.votos_validos);

  if (lista.length === 0) {
    return <Esperando texto="sem estados" />;
  }

  return (
    <ul className="divide-y divide-[#0c1a12] text-[10px]">
      {lista.map((u) => {
        const c = corCandidato(u.lider_numero);
        const ativo = selecionada === u.uf.toUpperCase();
        return (
          <li key={u.uf}>
            <button
              type="button"
              onClick={() => onSelecionar(u.uf.toUpperCase())}
              className={`flex w-full items-center gap-1.5 px-2 py-1 text-left transition-colors hover:bg-[#0b1710] ${
                ativo ? "bg-[#10281a]" : ""
              }`}
            >
              <span className="w-5 shrink-0 font-mono font-bold text-[var(--texto)]">
                {u.uf.toUpperCase()}
              </span>
              <span
                className="h-2.5 w-2.5 shrink-0"
                style={{ background: c.cor, boxShadow: `0 0 6px ${c.cor}` }}
              />
              <span className="min-w-0 flex-1 truncate font-mono text-[var(--texto-fraco)]">
                {percentual(u.lider_percentual)}
              </span>
              <span className="shrink-0 font-mono text-[9px] text-[var(--texto-fraco)]">
                {percentual(u.percentual_totalizado)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
