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
import { PlacarCentral } from "@/components/noc/PlacarCentral";
import { Telemetria } from "@/components/noc/Telemetria";
import { Comunicacoes } from "@/components/noc/Comunicacoes";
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
        <div className="shrink-0">
          <Moldura
            titulo="APURAÇÃO · PRESIDENTE DA REPÚBLICA"
            origem="oficial"
            altura={224}
            raios={false}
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
        {/* Coluna esquerda — cresce com a sobra lateral do mapa */}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Moldura
            titulo="TOTALIZAÇÃO"
            origem="oficial"
            className="shrink-0"
            corpoClassName="p-2"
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
              <Totalizador dados={resultado} />
            ) : (
              <Esperando texto="sem dado" />
            )}
          </Moldura>

          {/* Absorve a altura livre da coluna: é o painel onde a leitura
              depende de espaço, porque duas séries quase coladas num gráfico
              baixo viram uma linha só. */}
          <Moldura
            titulo="EVOLUÇÃO PERCENTUAL"
            origem="calculo"
            className="min-h-[280px] flex-1"
          >
            <Evolucao ambiente={ambiente} gatilho={resultado?.snapshot_id ?? null} />
          </Moldura>

          <Moldura
            titulo="FLUXO DE COLETA"
            origem="oficial"
            altura={172}
          >
            <Telemetria
              status={status}
              ufs={ufs}
              snapshotId={resultado?.snapshot_id ?? null}
            />
          </Moldura>
        </div>

        {/* Mapa central */}
        {/* `flex` na célula faz a moldura esticar até a altura da linha. Sem
            isso a seção fica com altura automática, o corpo `flex-1` colapsa
            para zero e o canvas do 3D cai no tamanho padrão de 300x150 — o 2D
            disfarçava o problema porque seu SVG tem altura intrínseca. */}
        <div
          className={`flex min-h-0 ${larguraMapa ? "shrink-0" : "flex-1"}`}
          style={larguraMapa ? { width: larguraMapa } : undefined}
        >
          <Moldura
            titulo="MONITORAMENTO POR UNIDADE DA FEDERAÇÃO"
            origem="oficial"
            className="min-w-0 flex-1"
            corpoClassName="relative"
          >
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
          </Moldura>
        </div>

        {/* Coluna direita — largura fixa: é lista e KPI, não ganha nada com
            espaço extra, e deixar a sobra aqui tiraria do mapa e da evolução. */}
        <div className="flex w-[300px] shrink-0 flex-col gap-2">
          <Moldura
            titulo="VELOCIDADE DA APURAÇÃO"
            origem="calculo"
            altura={252}
          >
            {resultado ? (
              <Velocidade dados={resultado} />
            ) : (
              <Esperando texto="sem dado" />
            )}
          </Moldura>

          <Moldura
            titulo="ESTADOS"
            origem="oficial"
            className="min-h-0 flex-1"
            corpoClassName="overflow-y-auto"
          >
            <ListaUfs
              ufs={ufs}
              selecionada={selecionada}
              onSelecionar={alternarUf}
            />
          </Moldura>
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

function Totalizador({
  dados,
}: {
  dados: NonNullable<ReturnType<typeof useNacional>["resultado"]>;
}) {
  const pct = paraNumero(dados.secoes.percentual);
  const kpis = [
    ["VÁLIDOS", dados.votos.validos],
    ["BRANCOS", dados.votos.brancos],
    ["NULOS", dados.votos.nulos],
    ["ABSTENÇÃO", dados.eleitorado.abstencao],
  ] as const;

  return (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-3xl font-bold text-[var(--verde-claro)]">
            {percentual(dados.secoes.percentual)}
          </span>
          {dados.final && (
            <span className="bg-[var(--verde)] px-1 py-px text-[9px] font-bold text-black">
              FINAL
            </span>
          )}
        </div>
        <p className="font-mono text-[10px] text-[var(--texto-fraco)]">
          {inteiro(dados.secoes.totalizadas)} / {inteiro(dados.secoes.totais)} seções
        </p>
        <div className="mt-1.5 h-1.5 overflow-hidden bg-[#0c140f]">
          <div
            className="h-full bg-[var(--verde-claro)] transition-[width] duration-700"
            style={{ width: `${pct}%`, boxShadow: "0 0 10px var(--verde-claro)" }}
          />
        </div>
      </div>

      <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1.5">
        {kpis.map(([rotulo, valor]) => (
          <div key={rotulo}>
            <dt className="text-[9px] tracking-wider text-[var(--texto-fraco)]">
              {rotulo}
            </dt>
            <dd className="font-mono text-[13px] text-[var(--texto)]">
              {inteiro(valor)}
            </dd>
          </div>
        ))}
      </dl>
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
