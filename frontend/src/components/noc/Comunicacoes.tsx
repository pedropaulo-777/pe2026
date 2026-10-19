"use client";

import { useEffect, useMemo, useState } from "react";

type Rota = {
  id: number;
  d: string;
  dur: number;
  atraso: number;
  cor: string;
  raio: number;
  pacotes: number;
};

type Feixe = {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dur: number;
  atraso: number;
  cor: string;
};

/**
 * Paleta ambiental — somente azul.
 *
 * O azul é ciano, não o azul do candidato 22. Usar a cor de um candidato na
 * decoração faria o fundo parecer informação sobre a disputa, que é exatamente
 * o que este projeto não pode fazer.
 */
const CORES = ["#22b8e6", "#6fdcff", "#1b8fb8"];

/**
 * Camada ambiental de comunicações.
 *
 * Arcos com pacotes em trânsito e feixes retos atravessando a tela, atrás de
 * todos os painéis. É decoração: não representa dado nenhum, não tem rótulo e
 * não guarda relação com a apuração.
 *
 * `aria-hidden` e `pointer-events-none` garantem que não interfira em leitura
 * de tela nem em cliques. O CSS global desliga tudo sob `prefers-reduced-motion`.
 */
export function Comunicacoes({
  rotas: qtdRotas = 30,
  feixes: qtdFeixes = 10,
}: {
  rotas?: number;
  feixes?: number;
}) {
  const [geracao, setGeracao] = useState(0);
  const [dim, setDim] = useState({ w: 1920, h: 1080 });
  // Só desenha depois de montar.
  //
  // As rotas são sorteadas com `Math.random()`, então o servidor e o cliente
  // produziam traços diferentes e o React derrubava a árvore inteira com
  // "hydration failed" a cada carregamento -- remontando o painel todo por
  // causa de uma decoração de fundo. Adiar para depois da montagem resolve
  // na origem: o servidor não desenha nada, e não há o que divergir.
  const [montado, setMontado] = useState(false);

  useEffect(() => {
    setMontado(true);
    const medir = () => setDim({ w: window.innerWidth, h: window.innerHeight });
    medir();
    window.addEventListener("resize", medir);
    const t = setInterval(() => setGeracao((g) => g + 1), 9_000);
    return () => {
      window.removeEventListener("resize", medir);
      clearInterval(t);
    };
  }, []);

  const rotas: Rota[] = useMemo(() => {
    const { w, h } = dim;
    return Array.from({ length: qtdRotas }, (_, i) => {
      const x1 = Math.random() * w;
      const y1 = Math.random() * h;
      const x2 = Math.random() * w;
      const y2 = Math.random() * h;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const comp = Math.hypot(dx, dy) || 1;
      const desvio = (Math.random() - 0.5) * comp * 0.4;
      const cx = mx + (-dy / comp) * desvio;
      const cy = my + (dx / comp) * desvio;

      return {
        id: geracao * 1000 + i,
        d: `M${x1.toFixed(0)},${y1.toFixed(0)} Q${cx.toFixed(0)},${cy.toFixed(0)} ${x2.toFixed(0)},${y2.toFixed(0)}`,
        dur: 2.8 + Math.random() * 4.5,
        atraso: Math.random() * 5,
        cor: CORES[i % CORES.length],
        raio: Math.random() < 0.3 ? 2.8 : 1.7,
        pacotes: Math.random() < 0.35 ? 2 : 1,
      };
    });
  }, [dim, geracao, qtdRotas]);

  const feixes: Feixe[] = useMemo(() => {
    const { w, h } = dim;
    return Array.from({ length: qtdFeixes }, (_, i) => {
      const horizontal = i % 2 === 0;
      const pos = Math.random() * (horizontal ? h : w);
      return {
        id: geracao * 2000 + i,
        x1: horizontal ? -220 : pos,
        y1: horizontal ? pos : -220,
        x2: horizontal ? w + 220 : pos,
        y2: horizontal ? pos : h + 220,
        dur: 3 + Math.random() * 4,
        atraso: Math.random() * 7,
        cor: CORES[(i + 1) % CORES.length],
      };
    });
  }, [dim, geracao, qtdFeixes]);

  // Servidor não desenha: é decoração, e não há nada a perder no primeiro
  // quadro. O que se ganha é a árvore não ser remontada a cada carregamento.
  if (!montado) return null;

  return (
    <svg
      className="pointer-events-none fixed inset-0 -z-10 h-full w-full"
      aria-hidden
    >
      <defs>
        <filter id="com-brilho">
          <feGaussianBlur stdDeviation="2.6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Feixes retos varrendo a tela de ponta a ponta. */}
      {feixes.map((f) => (
        <line
          key={f.id}
          x1={f.x1}
          y1={f.y1}
          x2={f.x2}
          y2={f.y2}
          stroke={f.cor}
          strokeWidth={1.1}
          opacity={0.11}
          strokeDasharray="130 1400"
          filter="url(#com-brilho)"
        >
          <animate
            attributeName="stroke-dashoffset"
            from="1530"
            to="0"
            dur={`${f.dur}s`}
            begin={`${f.atraso}s`}
            repeatCount="indefinite"
          />
        </line>
      ))}

      {/* Arcos com pacotes trafegando. */}
      {rotas.map((r) => (
        <g key={r.id}>
          <path
            d={r.d}
            fill="none"
            stroke={r.cor}
            strokeWidth={0.7}
            opacity={0.12}
            strokeDasharray="2 9"
            className="fluxo"
          />
          {Array.from({ length: r.pacotes }, (_, p) => (
            <circle
              key={p}
              r={r.raio}
              fill={r.cor}
              opacity={0}
              filter="url(#com-brilho)"
            >
              <animateMotion
                dur={`${r.dur}s`}
                begin={`${r.atraso + p * (r.dur / 2.4)}s`}
                repeatCount="indefinite"
                path={r.d}
                rotate="auto"
              />
              <animate
                attributeName="opacity"
                values="0;0.7;0.7;0"
                dur={`${r.dur}s`}
                begin={`${r.atraso + p * (r.dur / 2.4)}s`}
                repeatCount="indefinite"
              />
            </circle>
          ))}
        </g>
      ))}
    </svg>
  );
}
