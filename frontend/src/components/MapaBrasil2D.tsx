"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { api, type ResumoUf } from "@/lib/api";
import { corDoCandidato, inteiro, percentual } from "@/lib/format";
import { Origem } from "./Origem";

type Geo = {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    properties: { codigo_ibge: string; sigla: string; nome: string; regiao: string };
    geometry: d3.GeoGeometryObjects;
  }[];
};

const ALTURA = 440;

/**
 * Mapa eleitoral por unidade da federação.
 *
 * A geometria é projetada e convertida em path **uma única vez** por tamanho de
 * container, e os resultados só alteram o preenchimento — o CLAUDE.md pede
 * explicitamente que a geometria não seja reconstruída a cada atualização.
 *
 * Cor indica o candidato à frente; opacidade indica a margem. A legenda explica
 * as duas coisas, porque intensidade sem legenda é gráfico que mente.
 *
 * Fonte da malha: IBGE, API de malhas territoriais.
 */
export function MapaBrasil2D({ gatilho }: { gatilho: number }) {
  const [geo, setGeo] = useState<Geo | null>(null);
  const [ufs, setUfs] = useState<ResumoUf[]>([]);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const caixaRef = useRef<HTMLDivElement | null>(null);
  const [largura, setLargura] = useState(640);

  useEffect(() => {
    fetch("/geo/br-uf.json")
      .then((r) => r.json())
      .then(setGeo)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    api
      .ufs()
      .then(setUfs)
      .catch(() => undefined);
  }, [gatilho]);

  useEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) => setLargura(Math.max(300, e.contentRect.width)));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Geometria: só depende da malha e do tamanho, nunca dos resultados.
  const caminhos = useMemo(() => {
    if (!geo) return [];
    const projecao = d3.geoMercator().fitSize([largura, ALTURA], geo as never);
    const gerador = d3.geoPath(projecao);
    return geo.features.map((f) => ({
      sigla: f.properties.sigla,
      nome: f.properties.nome,
      d: gerador(f.geometry) ?? "",
      centro: gerador.centroid(f.geometry),
    }));
  }, [geo, largura]);

  const porUf = useMemo(
    () => new Map(ufs.map((u) => [u.uf.toUpperCase(), u])),
    [ufs],
  );
  const numeros = useMemo(
    () => [...new Set(ufs.map((u) => u.lider_numero).filter(Boolean))] as string[],
    [ufs],
  );

  /** Margem do líder sobre o segundo, em pontos percentuais dos votos válidos. */
  const margem = (u: ResumoUf): number => {
    if (!u.diferenca_para_segundo || u.votos_validos <= 0) return 0;
    return (u.diferenca_para_segundo / u.votos_validos) * 100;
  };

  const preenchimento = (sigla: string): string => {
    const u = porUf.get(sigla);
    if (!u || !u.lider_numero) return "#1e293b";
    return corDoCandidato(u.lider_numero, numeros);
  };

  const opacidade = (sigla: string): number => {
    const u = porUf.get(sigla);
    if (!u || !u.lider_numero) return 0.25;
    // Margem de 0 a 40 p.p. mapeada em opacidade de 0,35 a 1.
    return 0.35 + Math.min(margem(u), 40) / 40 * 0.65;
  };

  const detalhe = selecionada ? porUf.get(selecionada) : null;
  const realcada = sobre ?? selecionada;

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-300">
          MAPA POR UNIDADE DA FEDERAÇÃO
        </h2>
        <Origem tipo="oficial" />
      </header>

      <div ref={caixaRef} className="relative">
        {!geo ? (
          <p className="py-20 text-center text-sm text-slate-600">
            Carregando malha territorial…
          </p>
        ) : (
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
                className="cursor-pointer transition-[stroke-width] duration-150"
                onMouseEnter={() => setSobre(c.sigla)}
                onMouseLeave={() => setSobre(null)}
                onClick={() =>
                  setSelecionada((atual) => (atual === c.sigla ? null : c.sigla))
                }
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
        )}
      </div>

      {/* Legenda. Intensidade sem legenda é gráfico que mente. */}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-800 pt-3 text-xs">
        <span className="text-slate-500">Cor: candidato à frente</span>
        {numeros.map((n) => {
          const exemplo = ufs.find((u) => u.lider_numero === n);
          return (
            <span key={n} className="flex items-center gap-1.5 text-slate-400">
              <span
                className="inline-block h-3 w-3 rounded-sm"
                style={{ backgroundColor: corDoCandidato(n, numeros) }}
              />
              {exemplo?.lider_nome?.split(" ").slice(0, 2).join(" ")} ({n})
            </span>
          );
        })}
        <span className="flex items-center gap-1.5 text-slate-500">
          Intensidade: margem para o 2º
          <span className="inline-flex h-3 w-16 overflow-hidden rounded-sm">
            {[0.35, 0.5, 0.67, 0.84, 1].map((o) => (
              <span
                key={o}
                className="h-full flex-1 bg-slate-400"
                style={{ opacity: o }}
              />
            ))}
          </span>
          <span className="text-slate-600">0 → 40 p.p.</span>
        </span>
      </div>

      {detalhe && (
        <div className="mt-3 rounded border border-slate-800 bg-slate-950/60 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-mono text-sm font-semibold text-slate-200">
              {detalhe.uf.toUpperCase()}
            </h3>
            <span className="text-xs text-slate-500">
              {percentual(detalhe.percentual_totalizado)} totalizado
              {detalhe.final && " · final"}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-300">
            {detalhe.lider_nome}{" "}
            <span className="text-slate-500">{detalhe.lider_partido}</span> ·{" "}
            <span className="font-mono tabular-nums">
              {inteiro(detalhe.lider_votos)}
            </span>{" "}
            <span className="font-mono tabular-nums text-slate-400">
              ({percentual(detalhe.lider_percentual)})
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Diferença para o segundo:{" "}
            <span className="font-mono tabular-nums">
              {inteiro(detalhe.diferenca_para_segundo)}
            </span>{" "}
            votos — <span className="text-slate-600">cálculo nosso</span>
          </p>
        </div>
      )}

      <p className="mt-3 text-[11px] text-slate-600">
        Malha territorial: IBGE. Clique num estado para fixar o detalhe. A tabela
        abaixo traz os mesmos números sem depender do mapa.
      </p>
    </section>
  );
}
