"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";

import type { BlocoAnalise, EventoAnalise } from "@/lib/api";
import { horario } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { STATUS } from "@/components/noc/FlagsDeAnalise";

/**
 * Composição de cada lote ao longo da noite.
 *
 * ## Por que este gráfico, e não o acumulado
 *
 * O painel principal mostra o percentual acumulado, que é o resultado. Aqui
 * se mostra a fatia de cada candidato DENTRO de cada lote — e são coisas bem
 * diferentes. O acumulado é uma média corrida de tudo que já entrou: no fim
 * da noite, com cem milhões de votos contados, um lote de um milhão com
 * composição radicalmente diferente mal o move. A série por lote mostra esse
 * lote como o que ele é.
 *
 * É a mesma razão pela qual auditoria de processo observa a amostra que
 * acabou de sair da linha, e não a média histórica da fábrica.
 *
 * ## Leitura esperada
 *
 * Esta série é RUIDOSA por construção, e isso é normal: cada lote é uma
 * amostra de municípios diferentes, e municípios votam diferente. O que se
 * procura não é a ausência de variação — é o degrau que fica, ou o ponto
 * muito fora da nuvem.
 */
export function CompostoDosLotes({
  blocos,
  eventos,
  numeros,
}: {
  blocos: BlocoAnalise[];
  eventos: EventoAnalise[];
  numeros: string[];
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const caixaRef = useRef<HTMLDivElement | null>(null);
  const [dim, setDim] = useState({ w: 900, h: 340 });
  const [sob, setSob] = useState<{ x: number; bloco: BlocoAnalise } | null>(null);
  const [achado, setAchado] = useState<EventoAnalise | null>(null);

  useEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const r = e.contentRect;
      setDim({ w: Math.max(360, r.width), h: Math.max(240, r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pontos = useMemo(
    () =>
      blocos.map((b) => ({
        t: new Date(b.fim),
        bloco: b,
      })),
    [blocos],
  );

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();
    if (pontos.length < 2 || numeros.length === 0) return;

    const m = { top: 22, right: 54, bottom: 34, left: 66 };
    const x = d3
      .scaleTime()
      .domain(d3.extent(pontos, (p) => p.t) as [Date, Date])
      .range([m.left, dim.w - m.right]);

    const todas = numeros.flatMap((n) =>
      blocos.map((b) => b.fracao_por_candidato[n] ?? 0),
    );
    const [lo, hi] = d3.extent(todas) as [number, number];
    const folga = Math.max(0.02, (hi - lo) * 0.12);
    const y = d3
      .scaleLinear()
      .domain([Math.max(0, lo - folga), Math.min(1, hi + folga)])
      .range([dim.h - m.bottom, m.top]);

    // Grade recessiva: referência, nunca protagonista.
    svg
      .append("g")
      .selectAll("line")
      .data(y.ticks(5))
      .join("line")
      .attr("x1", m.left)
      .attr("x2", dim.w - m.right)
      .attr("y1", (d) => y(d))
      .attr("y2", (d) => y(d))
      .attr("stroke", "#12202c")
      .attr("stroke-width", 1);

    const eixo = (g: d3.Selection<SVGGElement, unknown, null, undefined>) =>
      g
        .call((s) =>
          s
            .selectAll("text")
            .attr("fill", "#8fb8a0")
            .attr("font-size", 12)
            .attr("font-family", "ui-monospace, monospace"),
        )
        .call((s) => s.selectAll("line,path").attr("stroke", "#16303f"));

    svg
      .append("g")
      .attr("transform", `translate(0,${dim.h - m.bottom})`)
      .call(
        d3
          .axisBottom(x)
          .ticks(Math.max(3, Math.floor(dim.w / 190)))
          .tickFormat((v) => horario(new Date(v as Date).toISOString()))
          .tickSizeOuter(0) as never,
      )
      .call(eixo as never);

    svg
      .append("g")
      .attr("transform", `translate(${m.left},0)`)
      .call(
        d3
          .axisLeft(y)
          .ticks(5)
          .tickFormat((v) => `${(Number(v) * 100).toFixed(1).replace(".", ",")}%`) as never,
      )
      .call(eixo as never);

    for (const numero of numeros) {
      const c = corCandidato(numero);
      const linha = d3
        .line<(typeof pontos)[number]>()
        .x((p) => x(p.t))
        .y((p) => y(p.bloco.fracao_por_candidato[numero] ?? 0));

      svg
        .append("path")
        .datum(pontos)
        .attr("fill", "none")
        .attr("stroke", c.forte)
        .attr("stroke-width", 2)
        .attr("stroke-linejoin", "round")
        .attr("opacity", 0.9)
        .attr("d", linha);

      // Rótulo direto na ponta: identidade sem depender do olho ir à legenda.
      const ultimo = pontos[pontos.length - 1];
      svg
        .append("text")
        .attr("x", dim.w - m.right + 6)
        .attr("y", y(ultimo.bloco.fracao_por_candidato[numero] ?? 0) + 4)
        .attr("fill", c.forte)
        .attr("font-size", 13)
        .attr("font-weight", "bold")
        .attr("font-family", "ui-monospace, monospace")
        .text(nomeExibicao(numero, numero).split(" ")[0]);
    }

    // Achados por cima das linhas.
    for (const ev of eventos) {
      if (ev.classe === "NORMAL") continue;
      const px = x(new Date(ev.instante));
      if (!Number.isFinite(px) || px < m.left || px > dim.w - m.right) continue;
      const cor = STATUS[ev.classe].cor;
      const grave = ev.classe === "DESVIO_ESTATISTICO";
      const g = svg
        .append("g")
        .attr("transform", `translate(${px},0)`)
        .style("cursor", "pointer")
        .on("mouseenter", () => setAchado(ev))
        .on("mouseleave", () => setAchado(null));
      g.append("line")
        .attr("y1", 20)
        .attr("y2", dim.h - m.bottom)
        .attr("stroke", cor)
        .attr("stroke-width", 1)
        .attr("stroke-dasharray", "3 4")
        .attr("opacity", 0.5);
      g.append("rect")
        .attr("x", -11)
        .attr("y", 0)
        .attr("width", 22)
        .attr("height", dim.h - m.bottom)
        .attr("fill", "transparent");
      if (grave) {
        g.append("polygon")
          .attr("points", "0,5 8,21 -8,21")
          .attr("fill", cor)
          .attr("stroke", "#03080c")
          .attr("stroke-width", 2);
      } else {
        g.append("rect")
          .attr("x", -5)
          .attr("y", 8)
          .attr("width", 10)
          .attr("height", 10)
          .attr("transform", "rotate(45 0 13)")
          .attr("fill", cor)
          .attr("stroke", "#03080c")
          .attr("stroke-width", 2);
      }
    }

    // Camada de ponteiro: cruz e leitura do lote sob o cursor.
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
        const i = d3.leastIndex(pontos, (p) =>
          Math.abs(p.t.getTime() - t.getTime()),
        );
        if (i == null) return;
        setSob({ x: x(pontos[i].t), bloco: pontos[i].bloco });
      })
      .on("mouseleave", () => setSob(null));

    if (sob) {
      svg
        .append("line")
        .attr("x1", sob.x)
        .attr("x2", sob.x)
        .attr("y1", m.top)
        .attr("y2", dim.h - m.bottom)
        .attr("stroke", "#8fb8a0")
        .attr("stroke-width", 1)
        .attr("opacity", 0.45)
        .attr("pointer-events", "none");
      for (const numero of numeros) {
        svg
          .append("circle")
          .attr("cx", sob.x)
          .attr("cy", y(sob.bloco.fracao_por_candidato[numero] ?? 0))
          .attr("r", 5)
          .attr("fill", corCandidato(numero).forte)
          .attr("stroke", "#03080c")
          .attr("stroke-width", 2)
          .attr("pointer-events", "none");
      }
    }
  }, [pontos, dim, numeros, eventos, sob, blocos]);

  return (
    <div ref={caixaRef} className="relative h-full w-full">
      <svg ref={svgRef} width={dim.w} height={dim.h} className="h-full w-full" />

      {achado ? (
        <div
          className="pointer-events-none absolute inset-x-3 bottom-2 rounded-sm px-3 py-2"
          style={{
            background: "rgba(3,8,12,.95)",
            border: `1px solid ${STATUS[achado.classe].cor}`,
          }}
        >
          <p className="flex flex-wrap items-center gap-2 text-[12px] font-bold">
            <span style={{ color: STATUS[achado.classe].cor }}>
              {achado.classe === "DESVIO_ESTATISTICO" ? "▲" : "◆"}{" "}
              {STATUS[achado.classe].rotulo}
            </span>
            <span className="text-[var(--texto-fraco)]">
              {horario(achado.instante)} · {achado.tipo.replace(/_/g, " ")}
            </span>
          </p>
          <p className="mt-1 text-[12px] leading-snug text-[var(--texto)]">
            {achado.explicacao}
          </p>
          <p className="mt-1 text-[11px] leading-snug text-[var(--texto-fraco)]">
            causa comum e inocente: {achado.causas_benignas[0]}
          </p>
        </div>
      ) : sob ? (
        <div className="pointer-events-none absolute right-3 top-2 rounded-sm border border-[var(--borda)] bg-[rgba(3,8,12,.95)] px-3 py-2">
          <p className="font-mono text-[11px] text-[var(--texto-fraco)]">
            lote de {horario(sob.bloco.fim)}
          </p>
          <p className="font-mono text-[12px] text-[var(--texto)]">
            {sob.bloco.votos.toLocaleString("pt-BR")} votos ·{" "}
            {sob.bloco.secoes.toLocaleString("pt-BR")} seções
          </p>
          {numeros.map((n) => (
            <p key={n} className="font-mono text-[12px]" style={{ color: corCandidato(n).forte }}>
              {nomeExibicao(n, n).split(" ")[0]}{" "}
              {((sob.bloco.fracao_por_candidato[n] ?? 0) * 100)
                .toFixed(2)
                .replace(".", ",")}
              %
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
