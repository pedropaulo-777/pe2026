"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import type { ResumoUf } from "@/lib/api";
import { corDoCandidato } from "@/lib/format";
import type { Geo } from "./mapa-tipos";
import { margemPercentual, MARGEM_MAX } from "./mapa-tipos";

const ALTURA = 440;

/**
 * Mapa eleitoral em 2D. É a alternativa obrigatória ao 3D: o CLAUDE.md trata a
 * visualização tridimensional como complementar e exige que sempre exista um
 * caminho 2D para o mesmo dado.
 *
 * A projeção e a conversão em path dependem apenas da malha e da largura do
 * container, nunca dos resultados — a geometria não é reconstruída quando
 * chega snapshot novo, só o preenchimento muda.
 */
export function MapaBrasil2D({
  geo,
  ufs,
  selecionada,
  onSelecionar,
  onSobre,
  realcada,
}: {
  geo: Geo;
  ufs: Map<string, ResumoUf>;
  selecionada: string | null;
  onSelecionar: (sigla: string) => void;
  onSobre: (sigla: string | null) => void;
  realcada: string | null;
}) {
  const caixaRef = useRef<HTMLDivElement | null>(null);
  const [largura, setLargura] = useState(640);

  useEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) =>
      setLargura(Math.max(300, e.contentRect.width)),
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const caminhos = useMemo(() => {
    const projecao = d3.geoMercator().fitSize([largura, ALTURA], geo as never);
    const gerador = d3.geoPath(projecao);
    return geo.features.map((f) => ({
      sigla: f.properties.sigla,
      nome: f.properties.nome,
      d: gerador(f.geometry) ?? "",
      centro: gerador.centroid(f.geometry),
    }));
  }, [geo, largura]);

  const numeros = useMemo(
    () =>
      [...new Set([...ufs.values()].map((u) => u.lider_numero).filter(Boolean))] as string[],
    [ufs],
  );

  const preenchimento = (sigla: string) => {
    const u = ufs.get(sigla);
    return u?.lider_numero ? corDoCandidato(u.lider_numero, numeros) : "#1e293b";
  };

  const opacidade = (sigla: string) => {
    const u = ufs.get(sigla);
    if (!u?.lider_numero) return 0.25;
    return 0.35 + (Math.min(margemPercentual(u), MARGEM_MAX) / MARGEM_MAX) * 0.65;
  };

  return (
    <div ref={caixaRef}>
      <svg
        viewBox={`0 0 ${largura} ${ALTURA}`}
        className="w-full"
        style={{ height: ALTURA }}
        role="img"
        aria-label="Mapa do Brasil com o candidato à frente em cada estado"
      >
        {caminhos.map((c) => (
          <path
            key={c.sigla}
            d={c.d}
            fill={preenchimento(c.sigla)}
            fillOpacity={opacidade(c.sigla)}
            stroke={realcada === c.sigla ? "#e2e8f0" : "#0f172a"}
            strokeWidth={realcada === c.sigla ? 1.6 : 0.6}
            className="cursor-pointer"
            onMouseEnter={() => onSobre(c.sigla)}
            onMouseLeave={() => onSobre(null)}
            onClick={() => onSelecionar(c.sigla)}
          >
            <title>{c.nome}</title>
          </path>
        ))}
        {caminhos.map((c) => (
          <text
            key={`r-${c.sigla}`}
            x={c.centro[0]}
            y={c.centro[1]}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={9}
            fill="#e2e8f0"
            pointerEvents="none"
            style={{ textShadow: "0 1px 2px rgba(0,0,0,.8)" }}
          >
            {c.sigla}
          </text>
        ))}
      </svg>
      <p className="sr-only">
        Versão equivalente em tabela disponível na seção seguinte.
      </p>
      <span className="hidden">{selecionada}</span>
    </div>
  );
}
