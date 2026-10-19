"use client";

import { useEffect, useState } from "react";

import { criarApi, type Ambiente, type AnaliseResposta } from "@/lib/api";

/**
 * Cores e formas dos achados.
 *
 * ## Por que um matiz só, em dois degraus
 *
 * As séries do gráfico já usam vermelho e azul, que são identidade de
 * candidato e não podem ser reaproveitadas. Sobrava escolher um quarto matiz
 * para o nível mais grave — e não existe: sob deuteranopia, que é o
 * daltonismo mais comum, as cores colapsam num eixo azul-amarelo, e qualquer
 * roxo ou laranja que eu testasse ficava a menos de 1 de distância do azul
 * das séries (medido com o validador da skill de visualização: ΔE 0,3 a 0,9).
 *
 * A saída é a que a prática manda para cor de status: **um matiz, e a
 * distinção pelo resto.** Âmbar em dois degraus monotônicos, mais forma
 * diferente, mais rótulo escrito. Quem não distingue os dois âmbares lê o
 * losango contra o triângulo, e lê a palavra.
 */
export const STATUS = {
  ATENCAO: { cor: "#ffd98a", rotulo: "ATENÇÃO" },
  DESVIO_ESTATISTICO: { cor: "#ffb224", rotulo: "DESVIO ESTATÍSTICO" },
  NORMAL: { cor: "#8fb8a0", rotulo: "NORMAL" },
} as const;

export function useAnalise(ambiente: Ambiente, gatilho: number | null) {
  const [dados, setDados] = useState<AnaliseResposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    criarApi(ambiente)
      .analise()
      .then((d) => vivo && (setDados(d), setErro(null)))
      .catch((e) => vivo && setErro(String(e)));
    return () => {
      vivo = false;
    };
    // `gatilho` e o id do snapshot mais recente: refaz a analise quando chega
    // dado novo, e nao em intervalo fixo. Analisar sem dado novo e gastar
    // consulta para obter a mesma resposta.
  }, [ambiente, gatilho]);

  return { dados, erro };
}

/**
 * Marca de um achado sobre o eixo do tempo do gráfico.
 *
 * Desenhada em SVG, dentro do mesmo sistema de coordenadas da série, para
 * que a marca caia exatamente sobre o instante do lote — e não "por perto".
 *
 * Forma por classe, não só cor: losango para atenção, triângulo para desvio.
 */
export function MarcaDeAchado({
  x,
  altura,
  classe,
  aoEntrar,
  aoSair,
}: {
  x: number;
  altura: number;
  classe: keyof typeof STATUS;
  aoEntrar: () => void;
  aoSair: () => void;
}) {
  const { cor } = STATUS[classe];
  const grave = classe === "DESVIO_ESTATISTICO";
  const y = 10;
  const r = grave ? 7 : 6;

  return (
    <g
      transform={`translate(${x},0)`}
      onMouseEnter={aoEntrar}
      onMouseLeave={aoSair}
      style={{ cursor: "pointer" }}
    >
      {/* Haste até a base: liga a marca ao instante no eixo. Sem ela, um
          símbolo solto no topo não diz a que momento se refere. */}
      <line
        x1={0}
        y1={y + r}
        x2={0}
        y2={altura}
        stroke={cor}
        strokeWidth={1}
        strokeDasharray="3 4"
        opacity={0.45}
      />
      {/* Alvo de clique maior que a marca, como manda a prática de hover. */}
      <rect x={-10} y={0} width={20} height={altura} fill="transparent" />
      {grave ? (
        <polygon
          points={`0,${y - r} ${r},${y + r * 0.7} ${-r},${y + r * 0.7}`}
          fill={cor}
          stroke="#03080c"
          strokeWidth={2}
        />
      ) : (
        <rect
          x={-r * 0.72}
          y={y - r * 0.72}
          width={r * 1.44}
          height={r * 1.44}
          transform={`rotate(45 0 ${y})`}
          fill={cor}
          stroke="#03080c"
          strokeWidth={2}
        />
      )}
    </g>
  );
}
