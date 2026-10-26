"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AMBIENTES, type Ambiente } from "@/lib/api";
import type { Geo } from "@/components/mapa-tipos";
import { inteiro, paraNumero, percentual } from "@/lib/format";
import { corCandidato } from "@/lib/tema";
import { resultadoEmEspera } from "@/lib/emEspera";
import { useNacional } from "@/hooks/useNacional";
import { Velocidade } from "@/components/noc/Velocidade";
import { MapaNOC } from "@/components/noc/MapaNOC";
import { Moldura } from "@/components/noc/Moldura";
import { ProvedorDeAmbiente } from "@/components/Origem";
import { useFotos } from "@/components/noc/BarrasVoto3D";
import { Exterior } from "@/components/noc/Exterior";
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
import { AlertaSonoro } from "@/components/noc/AlertaSonoro";
import { MapaCidades } from "@/components/noc/MapaCidades";
import { Regioes } from "@/components/noc/Regioes";
import { Relogio } from "@/components/noc/Relogio";
import { SeletorTema } from "@/components/noc/SeletorTema";
import { TelaCheia } from "@/components/noc/TelaCheia";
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
  const fotos = useFotos();
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [vistaDoMapa, setVistaDoMapa] = useState<
    "brasil" | "cidades" | "regioes" | "exterior"
  >("brasil");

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

  return (
    <ProvedorDeAmbiente sintetico={!!ambiente.sintetico}>
    <main className="grade-noc relative flex h-screen w-screen flex-col gap-2 overflow-hidden p-2">
      <Comunicacoes />
      {/* ── Barra superior ─────────────────────────────────────────── */}
      <header className="moldura flex shrink-0 flex-wrap items-center justify-between gap-x-5 gap-y-1 px-3 py-1.5">
        <div className="flex items-baseline gap-3">
          <h1 className="text-sm font-bold tracking-[0.22em] text-[var(--amarelo)]">
            PAINEL ELEITORAL
          </h1>
          {/* A procedência no cabeçalho segue o ambiente. Dizer
              "divulgação oficial" com dado de ensaio na tela é a contradição
              mais cara que este painel pode exibir — e a faixa de aviso logo
              abaixo não cobre isso, porque uma foto da tela pode pegar o
              cabeçalho e cortar a faixa. */}
          <span
            className="text-[10px] tracking-[0.14em]"
            style={{
              color: ambiente.sintetico
                ? "var(--aviso-borda)"
                : "var(--texto-fraco)",
            }}
          >
            {ambiente.sintetico
              ? "AMBIENTE DE ENSAIO · DADO SINTÉTICO, NÃO OFICIAL"
              : "TRIBUNAL SUPERIOR ELEITORAL · DIVULGAÇÃO OFICIAL"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px]">
          {/* Apuração encerrada não é "tempo real".
              Com 100% totalizado e o TSE marcando `final`, o resultado não
              muda mais; o que segue ativo é o nosso coletor. Dizer "tempo
              real" ali faz uma tela histórica parecer uma apuração em curso,
              que foi exatamente a leitura que a crítica externa fez do 1º
              turno — e ela estava certa. */}
          {/* Os dois indicadores dizem o que está acontecendo DE FATO, e
              isso depende do ambiente e do estado da apuração.

              No ensaio não há tempo real nem coleta do TSE: há um servidor
              sintético gerando lotes e um coletor lendo esse servidor. Dizer
              "tempo real" ali é verdadeiro sobre o transporte e falso sobre o
              que importa — a origem do número. */}
          {resultado?.final ? (
            <span className="flex items-center gap-1.5 text-[var(--texto-fraco)]">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--azul-claro)]" />
              RESULTADO ENCERRADO
            </span>
          ) : (
            <Indicador
              ok={conectado}
              rotuloOk={ambiente.sintetico ? "SIMULAÇÃO EM EXECUÇÃO" : "TEMPO REAL"}
              rotuloFalha="RECONECTANDO"
            />
          )}
          <Indicador
            ok={!!status?.ultima_coleta}
            rotuloOk={
              ambiente.sintetico
                ? "GERAÇÃO DE DADOS ATIVA"
                : resultado?.final
                  ? "COLETOR ATIVO"
                  : "COLETA ATIVA"
            }
            rotuloFalha="COLETA SEM REGISTRO"
          />
          <span className="text-[var(--texto-fraco)]">
            SNAPSHOTS{" "}
            <span className="font-mono text-[var(--verde-claro)]">
              {inteiro(status?.snapshots_total)}
            </span>
          </span>

          <MovimentoReduzido />

          <SeletorTema />

          <AlertaSonoro totalizadoEm={resultado?.totalizado_em ?? null} />

          <TelaCheia />

          {/* As duas telas de conferência eram alcançáveis só digitando o
              endereço. Separadas porque respondem perguntas diferentes:
              ANÁLISE mostra lote a lote o que mudou e quando; AUDITORIA
              resume se o resultado publicado se sustenta. */}
          <a
            href="/analise"
            className="font-mono text-[10px] tracking-wider text-[var(--texto-fraco)] hover:text-[var(--texto)]"
          >
            ANÁLISE
          </a>
          <a
            href="/auditoria"
            className="font-mono text-[10px] tracking-wider text-[var(--texto-fraco)] hover:text-[var(--texto)]"
          >
            AUDITORIA
          </a>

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
          tituloCentralizado
          altura={126}
          raios={false}
        >
          {resultado ? (
            <FaixaTotalizacao
              dados={resultado}
              marca={
                <MarcaDeHorario
                  totalizadoEm={resultado.totalizado_em}
                  intervaloEsperadoS={status?.intervalo_coleta_s}
                  final={resultado.final}
                />
              }
            />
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

          {/* O horário do registro vive num lugar só, no painel de
              totalização. Ele é o mesmo instante para a tela inteira — o
              `totalizado_em` do snapshot nacional —, e repeti-lo em cada
              moldura sugeria que cada painel tivesse o seu. */}
          <Moldura
            titulo="APURAÇÃO · PRESIDENTE DA REPÚBLICA"
            tituloCentralizado
            altura={192}
            raios={false}
            fundo={resultado ? <FundoDoLider {...ladosDoCabo(resultado)} /> : null}
          >
            {resultado ? (
              <PlacarCentral dados={resultado} />
            ) : semDados ? (
              /* Pleito ainda nao publicado: a mesma estrutura, em cinza e
                 zerada, com o aviso sobre a corda. Monta a tela antes da
                 apuracao, o que permite conferir enquadramento e fotos na
                 vespera em vez de descobrir problema no dia. */
              <PlacarCentral
                dados={resultadoEmEspera(ambiente.eleicao ?? 0)}
                aguardando
              />
            ) : erro ? (
              <Esperando texto={`falha na api: ${erro}`} />
            ) : (
              <Esperando texto="carregando" />
            )}
          </Moldura>
        </div>

        <div className="flex min-h-0 flex-1 gap-2">
        {/* Evolucao a esquerda, dividindo a sobra com a coluna da direita.
            E o unico painel cuja leitura depende de area: duas series a um
            ponto percentual de distancia precisam de altura para se separar e
            de largura para mostrar os degraus de cada bloco. */}
        {/* A evolução ocupa a coluna inteira.
            Ela dividia o espaço com um gráfico 3D de votos por candidato, que
            repetia o que a corda logo acima já diz — e repetir custava
            justamente a área que esta série precisa: duas linhas a um ponto
            percentual de distância só se separam com altura. */}
        <div className="flex min-w-0 flex-1 flex-col">
          <Moldura
            titulo="EVOLUÇÃO PERCENTUAL"
            origem="calculo"
            className="min-h-0 flex-1"
          >
            <Evolucao ambiente={ambiente} gatilho={resultado?.snapshot_id ?? null} />
          </Moldura>
        </div>

        {/* Mapa ao CENTRO, sem moldura.
            Centro nao e so estetica: os voos de votos saem de cada estado em
            direcao ao candidato que os recebeu, e os destinos sao os cantos
            superiores do proprio mapa. Com o mapa na lateral, o voo que vai
            para a direita apontava para o meio da tela, e nao para a foto do
            candidato -- a leitura do gesto se perdia.
            Solto sobre o fundo: quadro, titulo e selo em volta dele so
            competiam com a leitura, e o contraste entre emoldurado e solto e
            o que o poe em primeiro plano.
            O selo de origem sai do mapa, mas nao do painel: totalizacao,
            apuracao e estados seguem marcados, e o ambiente sintetico tem
            faixa propria no topo. Nenhuma projecao e exibida no mapa. */}
        <div className="relative flex min-h-0 flex-[1.25] flex-col">
          {/* Abas sobre a área do mapa.
              O exterior é coletado junto com as 27 UFs, na abrangência `zz`
              do TSE, mas não tem geometria na malha do IBGE — ficava só
              somado ao nacional, invisível. A aba dá um lugar a ele sem
              inventar desenho de país no mapa do Brasil. */}
          <div className="flex shrink-0 justify-center gap-1 pb-1">
            {(["brasil", "cidades", "regioes", "exterior"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setVistaDoMapa(v)}
                aria-pressed={vistaDoMapa === v}
                className={`px-3 py-0.5 font-mono text-[10px] tracking-[0.14em] transition-colors ${
                  vistaDoMapa === v
                    ? "text-[var(--amarelo)]"
                    : "text-[var(--texto-fraco)] hover:text-[var(--texto)]"
                }`}
              >
                {v === "brasil"
                  ? "ESTADOS"
                  : v === "cidades"
                    ? "CIDADES"
                    : v === "regioes"
                      ? "REGIÕES"
                      : "EXTERIOR"}
                {vistaDoMapa === v && (
                  <span className="mt-0.5 block h-px w-full bg-[var(--amarelo)]" />
                )}
              </button>
            ))}
          </div>

          <div className="relative min-w-0 flex-1">
            {vistaDoMapa === "exterior" ? (
              <Exterior
                ambiente={ambiente}
                gatilho={resultado?.snapshot_id ?? null}
              />
            ) : vistaDoMapa === "cidades" ? (
              <MapaCidades
                ambiente={ambiente}
                gatilho={resultado?.snapshot_id ?? null}
              />
            ) : vistaDoMapa === "regioes" ? (
              <Regioes ufs={ufs} />
            ) : !geo ? (
              <Esperando texto="carregando malha do ibge" />
            ) : (
              <MapaNOC
                geo={geo}
                ufs={ufs}
                selecionada={selecionada}
                onSelecionar={alternarUf}
              />
            )}
          </div>
        </div>

        {/* Coluna da direita: as tres pecas de acompanhamento, empilhadas.
            Velocidade e fluxo medem como a coleta esta andando; a lista de
            estados fica entre as duas.
            Largura fixa e estreita, encostada na borda direita. A sobra
            vai para a area do mapa, onde fica o detalhe do estado clicado --
            por isso essa area nasce com espaco vazio de proposito. */}
        <div className="flex w-[300px] shrink-0 flex-col gap-2">
          <Moldura titulo="VELOCIDADE DA APURAÇÃO" origem="calculo" altura={112}>
            {resultado ? (
              <Velocidade dados={resultado} />
            ) : (
              <Esperando texto="sem dado" />
            )}
          </Moldura>

          <Moldura
            titulo="ESTADOS"
            className="min-h-0 flex-1"
            corpoClassName="overflow-y-auto"
          >
            <ListaUfs
              ufs={ufs}
              selecionada={selecionada}
              onSelecionar={alternarUf}
            />
          </Moldura>

          <Moldura titulo="FLUXO DE COLETA" altura={196}>
            <Telemetria
              status={status}
              ufs={ufs}
              snapshotId={resultado?.snapshot_id ?? null}
            />
          </Moldura>
        </div>
        </div>
      </div>
    </main>
    </ProvedorDeAmbiente>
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
  marca,
}: {
  dados: NonNullable<ReturnType<typeof useNacional>["resultado"]>;
  /** Horário do registro do TSE, acima do percentual. */
  marca?: ReactNode;
}) {
  const pct = paraNumero(dados.secoes.percentual);

  return (
    // `justify-evenly` nos dois lados em vez de encostar nas pontas: numa
    // faixa desta largura, agrupar tudo nas bordas deixava um vazio no meio e
    // obrigava o olho a ir de uma ponta à outra para ler seis números.
    //
    // `pt-3` maior que `pb-2`: o cabeçalho da moldura tem borda, e texto
    // encostado nela parece apertado mesmo com o bloco centrado.
    <div className="flex h-full items-center gap-2 px-2 pb-2 pt-3">
      <dl className="flex min-w-0 flex-1 justify-evenly gap-3">
        <Kpi rotulo="VOTOS VÁLIDOS" valor={dados.votos.validos} destaque />
        <Kpi rotulo="BRANCOS" valor={dados.votos.brancos} />
        <Kpi rotulo="NULOS" valor={dados.votos.nulos} />
      </dl>

      {/* Grupo central: o horário por cima, e abaixo o percentual deitado ao
          lado da barra. Deitado porque empilhar percentual, barra e contagem
          somava mais altura do que o corpo tem. */}
      <div className="flex shrink-0 flex-col items-center gap-1.5">
        {marca}
        <div className="flex items-center gap-3">
        <span className="font-mono text-[35px] font-bold leading-none text-[var(--verde-claro)]">
          {percentual(dados.secoes.percentual)}
        </span>
        {dados.final && (
          <span className="self-start bg-[var(--verde)] px-1 py-px text-[9px] font-bold text-black">
            FINAL
          </span>
        )}
        {/* Maior que os KPIs das laterais: a contagem de seções é o
            denominador de tudo o que a tela mostra. Saber que 47% vence só
            quer dizer alguma coisa junto com o quanto já foi apurado. */}
        <div className="w-[232px]">
          <p className="text-[13px] font-bold tracking-[0.1em] text-[var(--azul-claro)]">
            SEÇÕES TOTALIZADAS
          </p>
          {/* O trilho e a parte que falta apurar, e precisa ser visivel:
              sem contraste a barra nao diz quanto resta, so quanto foi. */}
          <div
            className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full"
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
          <p className="mt-1.5 font-mono text-[14px] font-bold leading-none text-[var(--texto)]">
            {inteiro(dados.secoes.totalizadas)}{" "}
            <span className="font-normal text-[var(--texto-fraco)]">
              / {inteiro(dados.secoes.totais)}
            </span>
          </p>
        </div>

        {/* O relógio vem depois da barra, e não antes: a ordem de leitura do
            bloco central é percentual → quanto falta → que horas são. Fica
            encostado no registro do TSE de propósito, porque a conta que se
            faz olhando para cá é a distância entre os dois. */}
        <Relogio />
        </div>
      </div>

      <dl className="flex min-w-0 flex-1 justify-evenly gap-3">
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
      {/* Branco e negrito, como SEÇÕES TOTALIZADAS: são os seis rótulos do
          mesmo card e devem ter o mesmo peso. O azul fica reservado para a
          totalização, que é a leitura principal da faixa. */}
      <dt className="text-[11px] font-bold tracking-[0.1em] text-[var(--texto)]">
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
        // Sem voto apurado, a marca da UF fica neutra: cor ali significa
        // quem lidera, e no inicio da apuracao ninguem lidera.
        const c = corCandidato(u.votos_validos > 0 ? u.lider_numero : null);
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
