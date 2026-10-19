"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";

import type { BlocoAnalise, EventoAnalise } from "@/lib/api";
import { horario, inteiro } from "@/lib/format";
import { corCandidato } from "@/lib/tema";
import { STATUS } from "@/components/noc/FlagsDeAnalise";

/**
 * Três gráficos, três perguntas diferentes.
 *
 * A forma segue o trabalho, não o gosto: ritmo ao longo do tempo é série e
 * pede área; distribuição de tamanhos é frequência e pede histograma;
 * relação entre duas medidas é dispersão e pede pontos. Usar a mesma linha
 * para os três economizaria código e responderia mal duas das perguntas.
 */

function useCaixa<T extends HTMLElement>(altura: number) {
  const ref = useRef<T | null>(null);
  const [dim, setDim] = useState({ w: 600, h: altura });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setDim({ w: Math.max(320, e.contentRect.width), h: altura }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, [altura]);
  return { ref, dim };
}

function eixoRecessivo(g: d3.Selection<SVGGElement, unknown, null, undefined>) {
  return g
    .call((s) =>
      s
        .selectAll("text")
        .attr("fill", "#8fb8a0")
        .attr("font-size", 11)
        .attr("font-family", "ui-monospace, monospace"),
    )
    .call((s) => s.selectAll("line,path").attr("stroke", "#16303f"));
}

/**
 * Ritmo de chegada ao longo da noite.
 *
 * Área e não linha: a grandeza é um fluxo acumulável — seções por minuto —, e
 * a área sob a curva é o total, que é uma leitura que a linha não oferece.
 *
 * A mancha diz onde a apuração esteve rápida e onde parou, que é a pergunta
 * operacional da noite: ainda está entrando dado?
 */
export function RitmoDeChegada({ blocos }: { blocos: BlocoAnalise[] }) {
  const { ref, dim } = useCaixa<HTMLDivElement>(200);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [sob, setSob] = useState<BlocoAnalise | null>(null);

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();
    if (blocos.length < 2) return;

    const m = { top: 12, right: 14, bottom: 28, left: 58 };
    const pts = blocos.map((b) => ({ t: new Date(b.fim), b }));
    const x = d3
      .scaleTime()
      .domain(d3.extent(pts, (p) => p.t) as [Date, Date])
      .range([m.left, dim.w - m.right]);
    const y = d3
      .scaleLinear()
      .domain([0, d3.max(blocos, (b) => b.secoes_por_minuto) ?? 1])
      .nice()
      .range([dim.h - m.bottom, m.top]);

    svg
      .append("g")
      .selectAll("line")
      .data(y.ticks(4))
      .join("line")
      .attr("x1", m.left)
      .attr("x2", dim.w - m.right)
      .attr("y1", (d) => y(d))
      .attr("y2", (d) => y(d))
      .attr("stroke", "#12202c");

    const area = d3
      .area<(typeof pts)[number]>()
      .x((p) => x(p.t))
      .y0(y(0))
      .y1((p) => y(p.b.secoes_por_minuto));

    const grad = svg.append("defs").append("linearGradient")
      .attr("id", "g-ritmo").attr("x1", "0").attr("y1", "0")
      .attr("x2", "0").attr("y2", "1");
    grad.append("stop").attr("offset", "0%").attr("stop-color", "#2ee57a").attr("stop-opacity", 0.55);
    grad.append("stop").attr("offset", "100%").attr("stop-color", "#2ee57a").attr("stop-opacity", 0.04);

    svg.append("path").datum(pts).attr("fill", "url(#g-ritmo)").attr("d", area);
    svg
      .append("path")
      .datum(pts)
      .attr("fill", "none")
      .attr("stroke", "#2ee57a")
      .attr("stroke-width", 2)
      .attr(
        "d",
        d3
          .line<(typeof pts)[number]>()
          .x((p) => x(p.t))
          .y((p) => y(p.b.secoes_por_minuto)),
      );

    svg
      .append("g")
      .attr("transform", `translate(0,${dim.h - m.bottom})`)
      .call(d3.axisBottom(x).ticks(Math.max(3, Math.floor(dim.w / 180))).tickFormat((v) => horario(new Date(v as Date).toISOString())) as never)
      .call(eixoRecessivo as never);
    svg
      .append("g")
      .attr("transform", `translate(${m.left},0)`)
      .call(d3.axisLeft(y).ticks(4) as never)
      .call(eixoRecessivo as never);

    svg
      .append("rect")
      .attr("x", m.left)
      .attr("y", m.top)
      .attr("width", Math.max(0, dim.w - m.left - m.right))
      .attr("height", Math.max(0, dim.h - m.top - m.bottom))
      .attr("fill", "transparent")
      .on("mousemove", (ev: MouseEvent) => {
        const [px] = d3.pointer(ev);
        const t = x.invert(px);
        const i = d3.leastIndex(pts, (p) => Math.abs(p.t.getTime() - t.getTime()));
        if (i != null) setSob(pts[i].b);
      })
      .on("mouseleave", () => setSob(null));
  }, [blocos, dim]);

  return (
    <div ref={ref} className="relative w-full" style={{ height: dim.h }}>
      <svg ref={svgRef} width={dim.w} height={dim.h} />
      {sob && (
        <p className="pointer-events-none absolute right-3 top-2 rounded-sm border border-[var(--borda)] bg-[rgba(3,8,12,.95)] px-2 py-1 font-mono text-[11px] text-[var(--texto)]">
          {horario(sob.fim)} · {sob.secoes_por_minuto.toFixed(0)} seções/min
        </p>
      )}
    </div>
  );
}

/**
 * Distribuição do tamanho dos lotes.
 *
 * Histograma porque a pergunta é de frequência: qual o tamanho típico, e
 * quão longa é a cauda. Numa série temporal, um lote gigante é um pico que
 * se confunde com ruído; aqui ele é uma barra isolada no fim do eixo, que é
 * o que ele de fato é — um caso raro.
 *
 * Importa para ler os achados: lote minúsculo tem composição instável por
 * construção, e isso explica boa parte dos desvios.
 */
export function TamanhoDosLotes({ blocos }: { blocos: BlocoAnalise[] }) {
  const { ref, dim } = useCaixa<HTMLDivElement>(200);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [sob, setSob] = useState<{ de: number; ate: number; n: number } | null>(null);

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();
    if (blocos.length < 4) return;

    const m = { top: 12, right: 14, bottom: 30, left: 44 };
    const votos = blocos.map((b) => b.votos);
    const x = d3
      .scaleLinear()
      .domain([0, (d3.max(votos) ?? 1) * 1.02])
      .range([m.left, dim.w - m.right]);
    const caixas = d3.bin<number, number>().domain(x.domain() as [number, number]).thresholds(24)(votos);
    const y = d3
      .scaleLinear()
      .domain([0, d3.max(caixas, (c) => c.length) ?? 1])
      .nice()
      .range([dim.h - m.bottom, m.top]);

    svg
      .append("g")
      .selectAll("rect")
      .data(caixas)
      .join("rect")
      // 2px de folga entre barras: o vão é o que separa uma da outra sem
      // precisar de contorno.
      .attr("x", (c) => x(c.x0 ?? 0) + 1)
      .attr("width", (c) => Math.max(1, x(c.x1 ?? 0) - x(c.x0 ?? 0) - 2))
      .attr("y", (c) => y(c.length))
      .attr("height", (c) => y(0) - y(c.length))
      .attr("rx", 2)
      .attr("fill", "#58a6ff")
      .attr("opacity", 0.78)
      .style("cursor", "pointer")
      .on("mouseenter", (_, c) =>
        setSob({ de: c.x0 ?? 0, ate: c.x1 ?? 0, n: c.length }),
      )
      .on("mouseleave", () => setSob(null));

    svg
      .append("g")
      .attr("transform", `translate(0,${dim.h - m.bottom})`)
      .call(d3.axisBottom(x).ticks(5).tickFormat((v) => inteiro(Number(v))) as never)
      .call(eixoRecessivo as never);
    svg
      .append("g")
      .attr("transform", `translate(${m.left},0)`)
      .call(d3.axisLeft(y).ticks(4) as never)
      .call(eixoRecessivo as never);
  }, [blocos, dim]);

  return (
    <div ref={ref} className="relative w-full" style={{ height: dim.h }}>
      <svg ref={svgRef} width={dim.w} height={dim.h} />
      {sob && (
        <p className="pointer-events-none absolute right-3 top-2 rounded-sm border border-[var(--borda)] bg-[rgba(3,8,12,.95)] px-2 py-1 font-mono text-[11px] text-[var(--texto)]">
          {sob.n} lote(s) entre {inteiro(sob.de)} e {inteiro(sob.ate)} votos
        </p>
      )}
    </div>
  );
}

/**
 * Tamanho do lote contra a fatia do líder nele.
 *
 * Dispersão porque a pergunta é de relação entre duas medidas, e é aqui que
 * os achados ganham contexto: um ponto muito fora na vertical, colado na
 * esquerda, é um lote pequeno com composição esquisita — o caso mais comum e
 * mais inocente. O que merece atenção é o ponto fora na vertical e longe na
 * horizontal: muitos votos, composição destoante.
 *
 * O eixo do tamanho é logarítmico porque os lotes variam por ordens de
 * grandeza; linear amontoaria tudo à esquerda.
 */
export function TamanhoContraComposicao({
  blocos,
  eventos,
  numeros,
}: {
  blocos: BlocoAnalise[];
  eventos: EventoAnalise[];
  numeros: string[];
}) {
  const { ref, dim } = useCaixa<HTMLDivElement>(260);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [sob, setSob] = useState<BlocoAnalise | null>(null);

  const marcados = useMemo(
    () => new Set(eventos.filter((e) => e.classe !== "NORMAL").map((e) => e.snapshot_id)),
    [eventos],
  );
  const lider = numeros[0] ?? "";

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();
    if (blocos.length < 4 || !lider) return;

    const m = { top: 14, right: 16, bottom: 32, left: 58 };
    const positivos = blocos.filter((b) => b.votos > 0);
    const x = d3
      .scaleLog()
      .domain([
        Math.max(1, d3.min(positivos, (b) => b.votos) ?? 1),
        d3.max(positivos, (b) => b.votos) ?? 10,
      ])
      .range([m.left, dim.w - m.right]);
    const y = d3
      .scaleLinear()
      .domain(d3.extent(positivos, (b) => b.fracao_por_candidato[lider] ?? 0) as [number, number])
      .nice()
      .range([dim.h - m.bottom, m.top]);

    svg
      .append("g")
      .selectAll("line")
      .data(y.ticks(4))
      .join("line")
      .attr("x1", m.left)
      .attr("x2", dim.w - m.right)
      .attr("y1", (d) => y(d))
      .attr("y2", (d) => y(d))
      .attr("stroke", "#12202c");

    svg
      .append("g")
      .selectAll("circle")
      .data(positivos)
      .join("circle")
      .attr("cx", (b) => x(b.votos))
      .attr("cy", (b) => y(b.fracao_por_candidato[lider] ?? 0))
      .attr("r", (b) => (marcados.has(b.snapshot_id) ? 6 : 4))
      .attr("fill", (b) =>
        marcados.has(b.snapshot_id)
          ? STATUS.DESVIO_ESTATISTICO.cor
          : corCandidato(lider).forte,
      )
      .attr("opacity", (b) => (marcados.has(b.snapshot_id) ? 1 : 0.5))
      // Anel da cor da superfície nos pontos que se sobrepõem: separa um do
      // outro sem mudar a cor de nenhum.
      .attr("stroke", "#03080c")
      .attr("stroke-width", 1.5)
      .style("cursor", "pointer")
      .on("mouseenter", (_, b) => setSob(b))
      .on("mouseleave", () => setSob(null));

    svg
      .append("g")
      .attr("transform", `translate(0,${dim.h - m.bottom})`)
      .call(d3.axisBottom(x).ticks(5, "~s") as never)
      .call(eixoRecessivo as never);
    svg
      .append("g")
      .attr("transform", `translate(${m.left},0)`)
      .call(
        d3
          .axisLeft(y)
          .ticks(4)
          .tickFormat((v) => `${(Number(v) * 100).toFixed(0)}%`) as never,
      )
      .call(eixoRecessivo as never);
  }, [blocos, dim, lider, marcados]);

  return (
    <div ref={ref} className="relative w-full" style={{ height: dim.h }}>
      <svg ref={svgRef} width={dim.w} height={dim.h} />
      {sob && (
        <div className="pointer-events-none absolute right-3 top-2 rounded-sm border border-[var(--borda)] bg-[rgba(3,8,12,.95)] px-2 py-1">
          <p className="font-mono text-[11px] text-[var(--texto-fraco)]">
            {horario(sob.fim)}
          </p>
          <p className="font-mono text-[11px] text-[var(--texto)]">
            {inteiro(sob.votos)} votos ·{" "}
            {((sob.fracao_por_candidato[lider] ?? 0) * 100).toFixed(2).replace(".", ",")}%
          </p>
        </div>
      )}
    </div>
  );
}
