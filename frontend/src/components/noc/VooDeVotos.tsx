"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ResumoUf } from "@/lib/api";
import { corCandidato } from "@/lib/tema";

/** Um lote de votos saindo de um estado em direção a um candidato. */
export type Voo = {
  id: number;
  numero: string;
  /** Origem, em coordenadas do SVG do mapa. */
  x1: number;
  y1: number;
  /** Destino: a borda do lado do candidato. */
  x2: number;
  y2: number;
  /** Controle da curva. */
  cx: number;
  cy: number;
  votos: number;
  duracao: number;
};

/**
 * Detecta, a cada atualização, quantos votos cada candidato ganhou em cada
 * estado, e devolve os voos correspondentes.
 *
 * Usa `por_candidato` da API, não o líder acumulado da UF. A diferença importa:
 * um estado pode ser liderado por um candidato e, naquele bloco específico,
 * ter entregado mais votos ao outro. Mandar o voo pela liderança acumulada
 * seria afirmar um destino que o dado do bloco não sustenta.
 */
export function useVoosDeVotos(
  ufs: Map<string, ResumoUf>,
  centros: Map<string, [number, number]>,
  largura: number,
  altura: number,
): Voo[] {
  const anterior = useRef<Map<string, Record<string, number>> | null>(null);
  const seq = useRef(0);
  const [voos, setVoos] = useState<Voo[]>([]);

  useEffect(() => {
    const atual = new Map<string, Record<string, number>>();
    for (const [sigla, u] of ufs) atual.set(sigla, u.por_candidato ?? {});

    const antes = anterior.current;
    anterior.current = atual;
    // Primeira leitura não gera voo: o acumulado não é ganho de bloco.
    if (!antes) return;

    const novos: Voo[] = [];

    for (const [sigla, porCand] of atual) {
      const antesUf = antes.get(sigla);
      if (!antesUf) continue;
      const centro = centros.get(sigla);
      if (!centro) continue;

      for (const [numero, votos] of Object.entries(porCand)) {
        const delta = votos - (antesUf[numero] ?? votos);
        if (delta <= 0) continue;
        // Só os dois do 2º turno têm lado definido na tela.
        if (numero !== "13" && numero !== "22") continue;

        const paraEsquerda = numero === "13";
        const x2 = paraEsquerda ? -40 : largura + 40;
        const y2 = -60;

        // Curva com desvio vertical, para os voos não se sobreporem.
        const mx = (centro[0] + x2) / 2;
        const my = (centro[1] + y2) / 2;

        novos.push({
          id: ++seq.current,
          numero,
          x1: centro[0],
          y1: centro[1],
          x2,
          y2,
          cx: mx + (paraEsquerda ? -60 : 60),
          cy: my - 70,
          votos: delta,
          duracao: 1.5 + Math.random() * 0.9,
        });
      }
    }

    if (novos.length === 0) return;
    setVoos((v) => [...v, ...novos].slice(-90));

    const t = setTimeout(
      () => setVoos((v) => v.filter((x) => !novos.some((n) => n.id === x.id))),
      2800,
    );
    return () => clearTimeout(t);
  }, [ufs, centros, largura, altura]);

  return voos;
}

/**
 * Camada dos voos sobre o mapa.
 *
 * Leitura: cada risco é um lote de votos saindo do estado onde foi apurado em
 * direção ao candidato que o recebeu, na cor dele. A espessura acompanha o
 * tamanho do lote, de modo que São Paulo entregando 100 mil votos se distingue
 * de Roraima entregando 500.
 *
 * É representação de dado — delta entre snapshots, portanto CÁLCULO —, não
 * decoração. Por isso fica dentro do painel do mapa, que já carrega o selo, e
 * não na camada ambiental de fundo.
 */
export function CamadaDeVoos({ voos }: { voos: Voo[] }) {
  const porVoo = useMemo(
    () =>
      voos.map((v) => {
        const c = corCandidato(v.numero);
        // Lote de 1 a 120 mil votos mapeado em espessura de 1 a 4.
        const esp = 1 + Math.min(v.votos, 120_000) / 120_000 * 3;
        return { ...v, cor: c.forte, esp };
      }),
    [voos],
  );

  return (
    <g aria-hidden>
      {porVoo.map((v) => {
        const d = `M${v.x1},${v.y1} Q${v.cx},${v.cy} ${v.x2},${v.y2}`;
        return (
          <g key={v.id}>
            {/* Rastro que surge e desaparece. */}
            <path
              d={d}
              fill="none"
              stroke={v.cor}
              strokeWidth={v.esp * 0.5}
              strokeLinecap="round"
              opacity={0}
              filter="url(#brilho)"
            >
              <animate
                attributeName="opacity"
                values="0;0.5;0"
                dur={`${v.duracao}s`}
                fill="freeze"
              />
            </path>

            {/* Pacote em transito. */}
            <circle r={v.esp} fill={v.cor} filter="url(#brilho)">
              <animateMotion dur={`${v.duracao}s`} path={d} fill="freeze" />
              <animate
                attributeName="opacity"
                values="1;1;0"
                keyTimes="0;0.75;1"
                dur={`${v.duracao}s`}
                fill="freeze"
              />
            </circle>

            {/* Clarao na saida, no estado de origem. */}
            <circle
              cx={v.x1}
              cy={v.y1}
              fill="none"
              stroke={v.cor}
              strokeWidth={1.4}
              opacity={0.9}
            >
              <animate attributeName="r" values="1;16" dur="0.9s" fill="freeze" />
              <animate
                attributeName="opacity"
                values="0.9;0"
                dur="0.9s"
                fill="freeze"
              />
            </circle>
          </g>
        );
      })}
    </g>
  );
}
