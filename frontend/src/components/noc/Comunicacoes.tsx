"use client";

import { useEffect, useMemo, useState } from "react";

type Rota = {
  id: number;
  d: string;
  dur: number;
  atraso: number;
  cor: string;
  largura: number;
};

const CORES = ["#009739", "#2ee57a", "#ffdf00"];

/**
 * Camada ambiental de comunicações.
 *
 * Arcos atravessando a tela com pacotes em trânsito, atrás de todos os painéis.
 * É decoração: não representa dado nenhum e não deve ser lida como tal — por
 * isso fica em opacidade baixa, sem rótulo e sem relação com a apuração.
 *
 * `aria-hidden` e `pointer-events-none` garantem que não interfira em leitura
 * de tela nem em cliques. Respeita `prefers-reduced-motion` pelo CSS global.
 */
export function Comunicacoes({ quantidade = 14 }: { quantidade?: number }) {
  const [geracao, setGeracao] = useState(0);
  const [dim, setDim] = useState({ w: 1920, h: 1080 });

  useEffect(() => {
    const medir = () =>
      setDim({ w: window.innerWidth, h: window.innerHeight });
    medir();
    window.addEventListener("resize", medir);
    // Renova os traçados periodicamente para o fundo não ficar repetitivo.
    const t = setInterval(() => setGeracao((g) => g + 1), 11_000);
    return () => {
      window.removeEventListener("resize", medir);
      clearInterval(t);
    };
  }, []);

  const rotas: Rota[] = useMemo(() => {
    const { w, h } = dim;
    return Array.from({ length: quantidade }, (_, i) => {
      const x1 = Math.random() * w;
      const y1 = Math.random() * h;
      const x2 = Math.random() * w;
      const y2 = Math.random() * h;
      // Curvatura perpendicular ao segmento, para o arco não ser reto.
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const comp = Math.hypot(dx, dy) || 1;
      const desvio = (Math.random() - 0.5) * comp * 0.35;
      const cx = mx + (-dy / comp) * desvio;
      const cy = my + (dx / comp) * desvio;

      return {
        id: geracao * 1000 + i,
        d: `M${x1.toFixed(0)},${y1.toFixed(0)} Q${cx.toFixed(0)},${cy.toFixed(0)} ${x2.toFixed(0)},${y2.toFixed(0)}`,
        dur: 3.5 + Math.random() * 5,
        atraso: Math.random() * 6,
        cor: CORES[i % CORES.length],
        largura: Math.random() < 0.25 ? 2.4 : 1.5,
      };
    });
  }, [dim, geracao, quantidade]);

  return (
    <svg
      className="pointer-events-none fixed inset-0 -z-10 h-full w-full"
      aria-hidden
    >
      <defs>
        <filter id="com-brilho">
          <feGaussianBlur stdDeviation="2" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {rotas.map((r) => (
        <g key={r.id}>
          <path
            d={r.d}
            fill="none"
            stroke={r.cor}
            strokeWidth={0.6}
            opacity={0.1}
            strokeDasharray="2 9"
            className="fluxo"
          />
          <circle r={r.largura} fill={r.cor} opacity={0.75} filter="url(#com-brilho)">
            <animateMotion
              dur={`${r.dur}s`}
              begin={`${r.atraso}s`}
              repeatCount="indefinite"
              path={r.d}
              rotate="auto"
            />
            <animate
              attributeName="opacity"
              values="0;0.8;0.8;0"
              dur={`${r.dur}s`}
              begin={`${r.atraso}s`}
              repeatCount="indefinite"
            />
          </circle>
        </g>
      ))}
    </svg>
  );
}
