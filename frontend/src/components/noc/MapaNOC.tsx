"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { motion } from "framer-motion";
import type { ResumoUf } from "@/lib/api";
import { inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import type { Geo } from "../mapa-tipos";
import { margemPercentual, MARGEM_MAX } from "../mapa-tipos";
import { CamadaDeVoos, useVoosDeVotos } from "./VooDeVotos";

type Pulso = { id: number; x: number; y: number; cor: string };

/**
 * Largura reservada a direita da malha, dentro do proprio campo do mapa.
 *
 * O detalhe do estado clicado mora ali -- nao num card separado nem num popup
 * sobre a malha. Popup cobre justamente a regiao que se acabou de clicar, e
 * card separado tira o detalhe do contexto geografico; a faixa resolve os
 * dois, ao custo de a malha nao ocupar o campo inteiro.
 */
const LARGURA_DETALHE = 212;

/**
 * Razão largura/altura que a malha ocupa de fato quando desenhada.
 *
 * O Brasil é um pouco mais alto que largo em Mercator, então um painel largo
 * sobra nas laterais: `fitSize` centraliza a projeção e deixa faixas vazias
 * dos dois lados. Com esta razão a moldura pode ser estreitada até o tamanho
 * do mapa, sem mexer na altura.
 *
 * Medido projetando a malha numa caixa quadrada e lendo o retângulo que ela
 * realmente preencheu — não dá para deduzir isso dos limites em graus, porque
 * Mercator distorce a latitude.
 */
export function aspectoDaMalha(geo: Geo): number {
  const projecao = d3.geoMercator().fitExtent(
    [
      [0, 0],
      [1000, 1000],
    ],
    geo as never,
  );
  const [[x0, y0], [x1, y1]] = d3.geoPath(projecao).bounds(geo as never);
  const altura = y1 - y0;
  return altura > 0 ? (x1 - x0) / altura : 1;
}

/**
 * Mapa de monitoramento.
 *
 * Passar o mouse sobre um estado mostra o resumo imediatamente, sem clique.
 * Quando chega lote novo de votos, o estado afetado emite um pulso — a leitura
 * é a mesma de um mapa de tráfego: o movimento indica onde o dado está
 * entrando, e some sozinho.
 *
 * A geometria é projetada uma vez por tamanho de container e nunca é
 * reconstruída quando chega dado novo, conforme o CLAUDE.md exige.
 */
export function MapaNOC({
  geo,
  ufs,
  selecionada,
  onSelecionar,
  onLarguraNatural,
}: {
  geo: Geo;
  ufs: Map<string, ResumoUf>;
  selecionada: string | null;
  onSelecionar: (sigla: string) => void;
  /**
   * Informa a largura que o mapa ocupa na altura disponível.
   *
   * Derivada SÓ da altura, de propósito: se dependesse da largura observada,
   * o pai ajustaria a largura, o observador reagiria e a medida oscilaria sem
   * convergir.
   */
  onLarguraNatural?: (largura: number) => void;
}) {
  const caixaRef = useRef<HTMLDivElement | null>(null);
  const [dim, setDim] = useState({ w: 640, h: 440 });
  const [sobre, setSobre] = useState<string | null>(null);
  const [pulsos, setPulsos] = useState<Pulso[]>([]);
  const [fotos, setFotos] = useState<Record<string, { foto?: string }>>({});

  useEffect(() => {
    fetch("/fotos/indice.json")
      .then((r) => r.json())
      .then(setFotos)
      .catch(() => undefined);
  }, []);
  const anterior = useRef<Map<string, number>>(new Map());
  const seq = useRef(0);

  useEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) =>
      setDim({
        w: Math.max(320, e.contentRect.width),
        h: Math.max(260, e.contentRect.height),
      }),
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const aspecto = useMemo(() => aspectoDaMalha(geo), [geo]);

  useEffect(() => {
    onLarguraNatural?.(Math.round(dim.h * aspecto) + LARGURA_DETALHE);
  }, [dim.h, aspecto, onLarguraNatural]);

  //: Area util da malha: o campo menos a faixa do detalhe.
  const larguraMalha = Math.max(240, dim.w - LARGURA_DETALHE);

  const caminhos = useMemo(() => {
    // `fitExtent` ancorado a esquerda, e nao `fitSize`, que centralizaria a
    // malha e espalharia a sobra pelos dois lados. Aqui a sobra tem endereco:
    // fica inteira a direita, que e onde o detalhe aparece.
    const projecao = d3
      .geoMercator()
      .fitExtent(
        [
          [0, 0],
          [larguraMalha, dim.h],
        ],
        geo as never,
      );
    const gerador = d3.geoPath(projecao);
    return geo.features.map((f) => ({
      sigla: f.properties.sigla,
      nome: f.properties.nome,
      d: gerador(f.geometry) ?? "",
      centro: gerador.centroid(f.geometry) as [number, number],
    }));
  }, [geo, dim, larguraMalha]);

  const centros = useMemo(
    () => new Map(caminhos.map((c) => [c.sigla, c.centro])),
    [caminhos],
  );

  // Emite pulso onde os votos aumentaram desde a leitura anterior.
  useEffect(() => {
    const novos: Pulso[] = [];
    for (const [sigla, u] of ufs) {
      const antes = anterior.current.get(sigla);
      if (antes !== undefined && u.votos_validos > antes) {
        const centro = centros.get(sigla);
        if (centro) {
          novos.push({
            id: ++seq.current,
            x: centro[0],
            y: centro[1],
            cor: corCandidato(u.lider_numero).forte,
          });
        }
      }
      anterior.current.set(sigla, u.votos_validos);
    }
    if (novos.length === 0) return;
    setPulsos((p) => [...p, ...novos].slice(-60));
    const t = setTimeout(
      () => setPulsos((p) => p.filter((x) => !novos.some((n) => n.id === x.id))),
      2200,
    );
    return () => clearTimeout(t);
  }, [ufs, centros]);

  // Votos de cada bloco voando do estado para o candidato que os recebeu.
  const voos = useVoosDeVotos(ufs, centros, dim.w, dim.h);

  const destacada = sobre ?? selecionada;
  // O detalhe segue o CLIQUE, nao o ponteiro: passar o mouse sobre a malha
  // trocaria o painel a cada pixel e ele nunca ficaria parado para ser lido.
  const selecionado = selecionada ? ufs.get(selecionada) : null;

  const cor = (sigla: string) => {
    const u = ufs.get(sigla);
    // Sem lider conhecido o estado fica CINZA, nao verde-escuro.
    //
    // Cinza porque, no painel, cor identifica quem recebeu voto. Enquanto o
    // TSE nao publica, ou enquanto a UF esta em 0%, nao ha voto a atribuir --
    // e o verde anterior se confundia com os indicadores de saude e com a
    // barra de totalizacao, que sao verdes de proposito.
    // Cinza enquanto nao ha voto apurado na UF.
    //
    // Dupla guarda, de proposito: a API ja devolve lider nulo com zero voto,
    // mas o mapa e a peca mais visivel do painel e pintar um estado da cor de
    // um candidato antes de existir voto afirma lideranca inexistente. Se a
    // regra do servidor regredir, o mapa continua honesto.
    if (!u?.lider_numero || u.votos_validos <= 0) {
      return { fill: "#23282e", stroke: "#3a424c" };
    }
    const c = corCandidato(u.lider_numero);
    const t = Math.min(margemPercentual(u), MARGEM_MAX) / MARGEM_MAX;
    return {
      fill: d3.interpolateRgb(c.fraca, c.forte)(0.3 + t * 0.7),
      stroke: c.forte,
    };
  };

  return (
    <div
      ref={caixaRef}
      className="relative h-full w-full"
      onMouseLeave={() => setSobre(null)}
    >
      <svg
        viewBox={`0 0 ${dim.w} ${dim.h}`}
        className="h-full w-full"
        role="img"
        aria-label="Mapa de monitoramento da apuração por estado"
      >
        <defs>
          <filter id="brilho">
            <feGaussianBlur stdDeviation="2.4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {caminhos.map((c) => {
          const { fill, stroke } = cor(c.sigla);
          const ativo = destacada === c.sigla;
          return (
            <path
              key={c.sigla}
              d={c.d}
              fill={fill}
              stroke={ativo ? "#ffdf00" : stroke}
              strokeWidth={ativo ? 1.8 : 0.5}
              strokeOpacity={ativo ? 1 : 0.55}
              className="cursor-pointer transition-[fill] duration-500"
              onMouseEnter={() => setSobre(c.sigla)}
              onClick={() => onSelecionar(c.sigla)}
            />
          );
        })}

        {pulsos.map((p) => (
          <circle
            key={p.id}
            cx={p.x}
            cy={p.y}
            fill="none"
            stroke={p.cor}
            className="pulso"
            filter="url(#brilho)"
          />
        ))}

        {caminhos.map((c) => (
          <text
            key={`t-${c.sigla}`}
            x={c.centro[0]}
            y={c.centro[1]}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={dim.w > 700 ? 11 : 9.5}
            fontFamily="ui-monospace, monospace"
            fill={destacada === c.sigla ? "#ffdf00" : "#cfe9d8"}
            opacity={destacada === c.sigla ? 1 : 0.75}
            pointerEvents="none"
          >
            {c.sigla}
          </text>
        ))}
      </svg>

      <CamadaDeVoos voos={voos} largura={dim.w} altura={dim.h} />

      {/* Os lugares ficam na tela mesmo sem estado escolhido: o layout nao
          pode saltar quando o primeiro clique acontecer. */}
      <DetalheDoEstado
        uf={selecionado ?? null}
        centro={selecionado ? centros.get(selecionado.uf.toUpperCase()) : undefined}
        larguraMalha={larguraMalha}
        largura={dim.w}
        altura={dim.h}
        fotos={fotos}
      />
    </div>
  );
}

/**
 * Detalhe do estado, em lugares FIXOS na faixa à direita do mapa.
 *
 * Três lugares, sempre nos mesmos pontos: o estado em cima, e abaixo os dois
 * candidatos com o percentual ao lado. O mais votado naquele estado fica
 * primeiro.
 *
 * ## Por que fixo, e não seguindo o estado
 *
 * Antes o cartão se posicionava na altura do estado clicado — e andava a cada
 * clique. Num painel de parede isso obriga a procurar a informação de novo a
 * cada estado, que é exatamente o trabalho que o painel devia poupar. Com os
 * lugares fixos, o olho aprende onde olhar uma vez: o percentual do primeiro
 * colocado está sempre no mesmo ponto da tela, e comparar dois estados vira
 * clicar duas vezes e ler o mesmo lugar.
 *
 * Só o conteúdo muda, com um fade curto. Troca brusca num painel que também
 * se atualiza sozinho faz o olho confundir "cliquei" com "chegou dado novo";
 * o fade marca que a mudança foi pedida.
 *
 * ## A linha é em cotovelo
 *
 * Ela liga o estado clicado ao bloco de cima e é a única parte que se move.
 * Reta, cruzaria a malha em diagonal passando por cima de outros estados e
 * sugeriria relação com eles. O cotovelo sai na horizontal, muda de altura num
 * degrau e entra na horizontal — fica visivelmente artificial, que é o ponto.
 */
function DetalheDoEstado({
  uf,
  centro,
  larguraMalha,
  largura,
  altura,
  fotos,
}: {
  uf: ResumoUf | null;
  centro: [number, number] | undefined;
  larguraMalha: number;
  largura: number;
  altura: number;
  fotos: Record<string, { foto?: string }>;
}) {
  const margem = 10;
  const faixaX = larguraMalha + margem;
  const faixaLargura = largura - faixaX - margem;
  if (faixaLargura < 140) return null;

  // Altura dos tres lugares, fixa. A linha mira o centro do primeiro.
  const alturaTopo = 64;
  const topoY = margem;
  const entradaY = topoY + alturaTopo / 2;

  const ordenados = uf
    ? Object.entries(uf.por_candidato)
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
    : [];

  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {uf && centro && (
        <svg
          className="absolute inset-0 h-full w-full"
          viewBox={`0 0 ${largura} ${altura}`}
        >
          <path
            d={`M ${centro[0]} ${centro[1]} H ${
              centro[0] + (faixaX - centro[0]) * 0.45
            } V ${entradaY} H ${faixaX - 4}`}
            fill="none"
            stroke="var(--amarelo)"
            strokeWidth="1.2"
            strokeDasharray="4 3"
            opacity="0.8"
          />
          <circle cx={centro[0]} cy={centro[1]} r="3.5" fill="var(--amarelo)" />
        </svg>
      )}

      <div
        className="absolute flex flex-col justify-between"
        style={{
          left: faixaX,
          top: topoY,
          width: faixaLargura,
          height: altura - topoY - margem,
        }}
      >
        {/* Lugar 1: o estado. */}
        <Lugar altura={alturaTopo} destaque>
          {uf ? (
            <motion.div
              key={`uf-${uf.uf}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18 }}
              className="flex h-full flex-col justify-center px-3"
            >
              <p className="font-mono text-[26px] font-bold leading-none text-[var(--amarelo)]">
                {uf.uf.toUpperCase()}
              </p>
              <p className="mt-1 font-mono text-[9px] text-[var(--texto-fraco)]">
                {percentual(uf.percentual_totalizado)} apurado
              </p>
            </motion.div>
          ) : (
            <p className="flex h-full items-center justify-center px-3 text-center text-[9px] leading-tight text-[var(--texto-fraco)]">
              clique num estado
            </p>
          )}
        </Lugar>

        {/* Lugares 2 e 3: os candidatos, mais votado primeiro. */}
        {[0, 1].map((posicao) => {
          const par = ordenados[posicao];
          return (
            <Lugar key={posicao} altura={118}>
              {par && uf ? (
                <motion.div
                  key={`${uf.uf}-${par[0]}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.18 }}
                  className="flex h-full items-center gap-2 px-2"
                >
                  <Retrato numero={par[0]} foto={fotos[par[0]]?.foto} />
                  <div className="min-w-0 flex-1">
                    <p
                      className="truncate text-[11px] font-bold leading-tight"
                      style={{ color: corCandidato(par[0]).forte }}
                    >
                      {nomeExibicao(par[0], par[0])}
                    </p>
                    <p className="font-mono text-[9px] leading-tight text-[var(--texto-fraco)]">
                      {inteiro(par[1])} votos
                    </p>
                    <p
                      className="mt-1 font-mono text-[20px] font-bold leading-none"
                      style={{ color: corCandidato(par[0]).forte }}
                    >
                      {/* Encadeamento opcional: campo novo do schema. Sem ele
                          o detalhe mostra "—" em vez de derrubar o painel. */}
                      {percentual(uf.percentual_por_candidato?.[par[0]])}
                    </p>
                  </div>
                </motion.div>
              ) : null}
            </Lugar>
          );
        })}
      </div>
    </div>
  );
}

/** Moldura de um dos lugares fixos. Fica na tela mesmo vazia. */
function Lugar({
  altura,
  destaque = false,
  children,
}: {
  altura: number;
  destaque?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className="w-full overflow-hidden rounded-sm border"
      style={{
        height: altura,
        background: "var(--cartao-interno)",
        borderColor: destaque ? "var(--amarelo)" : "var(--borda)",
      }}
    >
      {children}
    </div>
  );
}

function Retrato({ numero, foto }: { numero: string; foto?: string }) {
  const c = corCandidato(numero);
  return (
    <div
      className="h-[62px] w-[48px] shrink-0 overflow-hidden rounded-[2px]"
      style={{ border: `1px solid ${c.forte}` }}
    >
      {foto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={foto} alt={numero} className="h-full w-full object-cover" />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center font-mono text-[13px]"
          style={{ background: c.fraca, color: c.forte }}
        >
          {numero}
        </div>
      )}
    </div>
  );
}
