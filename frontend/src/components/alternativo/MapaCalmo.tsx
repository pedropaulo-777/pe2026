"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";

import type { ResumoUf } from "@/lib/api";
import type { Geo } from "@/components/mapa-tipos";
import { margemPercentual, MARGEM_MAX } from "@/components/mapa-tipos";
import { corCandidato } from "@/lib/tema";

/**
 * Mapa sem brilho.
 *
 * Mesmo dado e mesma leitura do mapa do painel atual — cor de quem lidera,
 * intensidade pela margem —, com três diferenças de tratamento:
 *
 * 1. **Sem filtro de brilho e sem pulso.** A separação entre os estados vem
 *    do traço de 1px, que é o que a disciplina de superfície pede no escuro:
 *    borda antes de sombra, e nunca halo externo.
 * 2. **Rótulo só onde cabe.** A sigla aparece nos estados grandes o
 *    suficiente para ela não encostar na fronteira. Nos pequenos, o nome vem
 *    do ponteiro — texto apertado contra a borda é ruído, não informação.
 * 3. **Sem estado selecionado abrindo ficha.** Nesta alternativa o mapa é
 *    leitura, não navegação: Dashboard é relance, e drill é a página de
 *    análise.
 */
export function MapaCalmo({
  geo,
  ufs,
}: {
  geo: Geo;
  ufs: Map<string, ResumoUf>;
}) {
  const caixa = useRef<HTMLDivElement | null>(null);
  const [dim, setDim] = useState({ w: 520, h: 420 });
  const [sob, setSob] = useState<string | null>(null);

  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const r = e.contentRect;
      setDim({ w: Math.max(260, r.width), h: Math.max(220, r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const caminhos = useMemo(() => {
    const projecao = d3
      .geoMercator()
      .fitSize([dim.w, dim.h], geo as d3.GeoPermissibleObjects);
    const gerar = d3.geoPath(projecao);
    return geo.features.map((f) => ({
      sigla: String(f.properties?.sigla ?? "").toUpperCase(),
      d: gerar(f as d3.GeoPermissibleObjects) ?? "",
      centro: gerar.centroid(f as d3.GeoPermissibleObjects),
      area: gerar.area(f as d3.GeoPermissibleObjects),
    }));
  }, [geo, dim]);

  const cor = (sigla: string) => {
    const u = ufs.get(sigla);
    // Sem voto não há líder. Cinza, nunca a cor de alguém.
    if (!u?.lider_numero || u.votos_validos <= 0) {
      return { fill: "#161b21", stroke: "#2a323b" };
    }
    const c = corCandidato(u.lider_numero);
    const t = Math.min(margemPercentual(u), MARGEM_MAX) / MARGEM_MAX;
    return {
      fill: d3.interpolateRgb(c.fraca, c.forte)(0.25 + t * 0.6),
      stroke: "#0d1319",
    };
  };

  const atual = sob ? ufs.get(sob) : null;

  return (
    <div ref={caixa} className="relative h-full w-full">
      <svg
        viewBox={`0 0 ${dim.w} ${dim.h}`}
        className="h-full w-full"
        role="img"
        aria-label="Mapa da apuração por unidade da federação"
        onMouseLeave={() => setSob(null)}
      >
        {caminhos.map((c) => {
          const { fill, stroke } = cor(c.sigla);
          const ativo = sob === c.sigla;
          return (
            <path
              key={c.sigla}
              d={c.d}
              fill={fill}
              stroke={ativo ? "#e8eef5" : stroke}
              strokeWidth={ativo ? 1.6 : 1}
              className="transition-[fill] duration-500"
              onMouseEnter={() => setSob(c.sigla)}
            />
          );
        })}

        {/* Sigla só onde há área para ela respirar. */}
        {caminhos
          .filter((c) => c.area > 900)
          .map((c) => (
            <text
              key={`t-${c.sigla}`}
              x={c.centro[0]}
              y={c.centro[1]}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={12}
              fontWeight={500}
              fill="#e8eef5"
              opacity={sob === c.sigla ? 1 : 0.72}
              pointerEvents="none"
            >
              {c.sigla}
            </text>
          ))}
      </svg>

      {/* Leitura do estado sob o ponteiro, em lugar fixo. */}
      <div className="absolute inset-x-0 bottom-0 flex h-[52px] items-center">
        {atual ? (
          <p className="text-[14px] leading-[1.5] text-[var(--alt-texto)]">
            <span className="font-medium">{sob}</span>
            <span className="text-[var(--alt-texto-fraco)]">
              {" · "}
              {atual.percentual_totalizado.replace(".", ",")}% apurado
              {atual.lider_numero ? (
                <>
                  {" · lidera "}
                  <span style={{ color: corCandidato(atual.lider_numero).forte }}>
                    {atual.lider_nome ?? atual.lider_numero}
                  </span>
                </>
              ) : null}
            </span>
          </p>
        ) : (
          <p className="text-[14px] leading-[1.5] text-[var(--alt-texto-fraco)]">
            Passe o ponteiro sobre um estado para ver a apuração dele.
          </p>
        )}
      </div>
    </div>
  );
}
