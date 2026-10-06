"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { api, type PontoTimeline } from "@/lib/api";
import { corDoCandidato, horario } from "@/lib/format";
import { Origem } from "./Origem";

type Serie = { numero: string; pontos: { t: Date; pct: number }[] };

/**
 * Evolução percentual por candidato ao longo da apuração.
 *
 * O eixo do tempo usa o horário de totalização informado pelo TSE, nunca o
 * horário em que coletamos: usar o nosso embutiria latência de rede e jitter de
 * polling na curva, e produziria "variações" que são artefato do coletor.
 *
 * O SVG é redesenhado quando os dados mudam, mas a estrutura (eixos, grupos) é
 * criada uma vez; só os dados são atualizados.
 */
export function Evolucao({ gatilho }: { gatilho: number }) {
  const [pontos, setPontos] = useState<PontoTimeline[]>([]);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [largura, setLargura] = useState(640);
  const caixaRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api
      .timeline(2000)
      .then(setPontos)
      .catch(() => undefined);
  }, [gatilho]);

  useEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) =>
      setLargura(Math.max(320, e.contentRect.width)),
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const instantes = useMemo(
    () =>
      new Set(
        pontos.filter((p) => p.totalizado_em).map((p) => p.totalizado_em),
      ).size,
    [pontos],
  );

  const series: Serie[] = useMemo(() => {
    const porNumero = new Map<string, { t: Date; pct: number }[]>();
    for (const p of pontos) {
      if (!p.totalizado_em || p.votos_validos <= 0) continue;
      const t = new Date(p.totalizado_em);
      for (const [numero, votos] of Object.entries(p.por_candidato)) {
        const lista = porNumero.get(numero) ?? [];
        lista.push({ t, pct: (votos / p.votos_validos) * 100 });
        porNumero.set(numero, lista);
      }
    }
    return [...porNumero.entries()]
      .map(([numero, lista]) => ({
        numero,
        pontos: lista.sort((a, b) => a.t.getTime() - b.t.getTime()),
      }))
      .sort((a, b) => Number(a.numero) - Number(b.numero));
  }, [pontos]);

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();
    if (series.length === 0 || instantes < 2) return;

    const altura = 240;
    const margem = { top: 10, right: 44, bottom: 24, left: 36 };
    const todos = series.flatMap((s) => s.pontos);

    const x = d3
      .scaleTime()
      .domain(d3.extent(todos, (p) => p.t) as [Date, Date])
      .range([margem.left, largura - margem.right]);

    const maior = d3.max(todos, (p) => p.pct) ?? 100;
    const y = d3
      .scaleLinear()
      .domain([0, Math.min(100, Math.ceil(maior / 10) * 10 + 5)])
      .range([altura - margem.bottom, margem.top]);

    const g = svg.attr("viewBox", `0 0 ${largura} ${altura}`);

    g.append("g")
      .attr("transform", `translate(0,${altura - margem.bottom})`)
      .call(d3.axisBottom(x).ticks(5).tickSizeOuter(0))
      .call((sel) => sel.selectAll("text").attr("fill", "#64748b"))
      .call((sel) => sel.selectAll("line,path").attr("stroke", "#334155"));

    g.append("g")
      .attr("transform", `translate(${margem.left},0)`)
      .call(d3.axisLeft(y).ticks(5).tickFormat((v) => `${v}%`))
      .call((sel) => sel.selectAll("text").attr("fill", "#64748b"))
      .call((sel) => sel.selectAll("line,path").attr("stroke", "#334155"));

    const numeros = series.map((s) => s.numero);
    const linha = d3
      .line<{ t: Date; pct: number }>()
      .x((p) => x(p.t))
      .y((p) => y(p.pct))
      .curve(d3.curveMonotoneX);

    for (const s of series) {
      g.append("path")
        .datum(s.pontos)
        .attr("fill", "none")
        .attr("stroke", corDoCandidato(s.numero, numeros))
        .attr("stroke-width", 2)
        .attr("d", linha);

      const ultimo = s.pontos.at(-1);
      if (ultimo) {
        g.append("text")
          .attr("x", largura - margem.right + 6)
          .attr("y", y(ultimo.pct) + 4)
          .attr("fill", corDoCandidato(s.numero, numeros))
          .attr("font-size", 11)
          .attr("font-family", "monospace")
          .text(s.numero);
      }
    }
  }, [series, largura, instantes]);

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-300">
          EVOLUÇÃO PERCENTUAL
        </h2>
        <Origem tipo="calculo" />
      </header>

      <div ref={caixaRef}>
        {instantes < 2 ? (
          <div className="py-10 text-center">
            <p className="text-sm text-slate-500">
              Ainda não há série temporal para este pleito.
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-600">
              {instantes === 1
                ? "Todos os snapshots têm o mesmo horário de totalização: a coleta começou depois do encerramento da apuração, então não houve evolução a registrar."
                : "Nenhum snapshot com horário de totalização informado."}
            </p>
          </div>
        ) : (
          <svg ref={svgRef} className="w-full" style={{ height: 240 }} />
        )}
      </div>

      <p className="mt-2 text-[11px] text-slate-500">
        Eixo do tempo usa o horário de totalização do TSE
        {pontos.length > 0 && (
          <>
            {" "}
            ({horario(pontos[0]?.totalizado_em)} →{" "}
            {horario(pontos.at(-1)?.totalizado_em)})
          </>
        )}
        . Percentual recalculado sobre votos válidos de cada instante.
      </p>
    </section>
  );
}
