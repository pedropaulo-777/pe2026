"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { criarApi, type Ambiente, type EventoAnalise, type PontoTimeline } from "@/lib/api";
import { STATUS, useAnalise } from "./FlagsDeAnalise";
import { horario } from "@/lib/format";
import { corCandidato } from "@/lib/tema";

type Serie = { numero: string; pontos: { t: Date; pct: number }[] };

/** Candidatos exibidos na evolucao. */
const PRINCIPAIS = new Set(["13", "22"]);

/**
 * Evolução percentual ao longo da apuração.
 *
 * O eixo do tempo usa o horário de totalização informado pelo TSE, nunca o
 * horário em que coletamos: usar o nosso embutiria latência de rede e jitter de
 * polling na curva, produzindo "variações" que são artefato do coletor.
 *
 * Quando todos os snapshots compartilham o mesmo instante não há série a
 * desenhar, e a tela diz isso em vez de exibir eixos vazios.
 */
export function Evolucao({
  ambiente,
  gatilho,
}: {
  ambiente: Ambiente;
  gatilho: number | null;
}) {
  const [pontos, setPontos] = useState<PontoTimeline[]>([]);
  const { dados: analise } = useAnalise(ambiente, gatilho);
  const [achado, setAchado] = useState<EventoAnalise | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const caixaRef = useRef<HTMLDivElement | null>(null);
  const [dim, setDim] = useState({ w: 640, h: 150 });

  useEffect(() => {
    criarApi(ambiente)
      .timeline(2000)
      .then(setPontos)
      .catch(() => setPontos([]));
  }, [ambiente, gatilho]);

  useEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) =>
      setDim({
        w: Math.max(260, e.contentRect.width),
        h: Math.max(90, e.contentRect.height),
      }),
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  /**
   * Apenas a apuração em curso.
   *
   * Uma apuração não retrocede: o percentual totalizado só cresce. Se ele cai
   * entre dois pontos, o que vem depois é outra apuração — no ambiente de
   * ensaio, que é cíclico, o começo de um ciclo novo. Sem este corte as duas
   * séries entrariam no mesmo gráfico e a curva viraria dente de serra.
   *
   * Vale também para o dado oficial, onde a condição nunca deve ocorrer: se
   * ocorrer, é sinal de retificação na origem e desenhar as duas metades juntas
   * seria pior do que mostrar só a mais recente.
   */
  const emCurso = useMemo(() => {
    let inicio = 0;
    for (let i = 1; i < pontos.length; i++) {
      if (Number(pontos[i].percentual_totalizado) < Number(pontos[i - 1].percentual_totalizado)) {
        inicio = i;
      }
    }
    return inicio === 0 ? pontos : pontos.slice(inicio);
  }, [pontos]);

  const instantes = useMemo(
    () =>
      new Set(emCurso.filter((p) => p.totalizado_em).map((p) => p.totalizado_em))
        .size,
    [emCurso],
  );

  const series: Serie[] = useMemo(() => {
    const porNumero = new Map<string, { t: Date; pct: number }[]>();
    for (const p of emCurso) {
      if (!p.totalizado_em || p.votos_validos <= 0) continue;
      const t = new Date(p.totalizado_em);
      for (const [numero, votos] of Object.entries(p.por_candidato)) {
        // Apenas os dois que disputam o 2o turno. Os demais achatam a escala
        // e poluem a leitura sem acrescentar informacao ao painel principal.
        if (!PRINCIPAIS.has(numero)) continue;
        const l = porNumero.get(numero) ?? [];
        l.push({ t, pct: (votos / p.votos_validos) * 100 });
        porNumero.set(numero, l);
      }
    }
    return [...porNumero.entries()]
      .map(([numero, l]) => ({
        numero,
        pontos: l.sort((a, b) => a.t.getTime() - b.t.getTime()),
      }))
      .sort((a, b) => Number(a.numero) - Number(b.numero));
  }, [emCurso]);

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();
    if (instantes < 2 || series.length === 0) return;

    // Margens dimensionadas para o corpo dos rotulos: 12px de altura de
    // letra nao cabe em 22px de base, e "100,00%" a 12px nao cabe em 46 de
    // esquerda. Apertar a margem e o jeito de os rotulos saírem cortados.
    const m = { top: 20, right: 44, bottom: 30, left: 62 };
    const todos = series.flatMap((s) => s.pontos);

    const x = d3
      .scaleTime()
      .domain(d3.extent(todos, (p) => p.t) as [Date, Date])
      .range([m.left, dim.w - m.right]);

    // Eixo recortado na faixa dos dados, nao ancorado em zero.
    //
    // Com dominio de 0 a 100 os dois candidatos, que vivem entre 40 e 55%,
    // viram duas linhas retas coladas no topo e o painel nao mostra nada --
    // justamente a separacao entre eles, que e o que se quer observar.
    //
    // Recortar eixo amplia diferenca, e isso exige cuidado num painel
    // eleitoral: por isso a janela tem minimo de 6 p.p. (dois candidatos
    // empatados nao sao ampliados ao ponto de ruido de arredondamento parecer
    // tendencia) e o grafico diz explicitamente que o eixo nao comeca em zero.
    const menor = d3.min(todos, (p) => p.pct) ?? 0;
    const maior = d3.max(todos, (p) => p.pct) ?? 100;
    const centro = (menor + maior) / 2;
    const faixa = Math.max(maior - menor, 6);
    const folga = faixa * 0.3;
    const y = d3
      .scaleLinear()
      .domain([
        Math.max(0, centro - faixa / 2 - folga),
        Math.min(100, centro + faixa / 2 + folga),
      ])
      .range([dim.h - m.bottom, m.top]);

    svg.attr("viewBox", `0 0 ${dim.w} ${dim.h}`);

    // Grade horizontal: com o eixo recortado, a distancia entre as duas
    // series e pequena, e sem referencia visual nao da para estimar quanto
    // vale a separacao olhando.
    const marcasY = y.ticks(dim.h > 300 ? 8 : 4);
    svg
      .append("g")
      .selectAll("line")
      .data(marcasY)
      .join("line")
      .attr("x1", m.left)
      .attr("x2", dim.w - m.right)
      .attr("y1", (v) => y(v))
      .attr("y2", (v) => y(v))
      .attr("stroke", "#13311f")
      .attr("stroke-width", 0.6)
      .attr("stroke-dasharray", "2 4");

    svg
      .append("g")
      .attr("transform", `translate(0,${dim.h - m.bottom})`)
      .call(
        d3
          .axisBottom(x)
          // Mais espaco por marca, porque o rotulo cresceu: a 130px eles
          // encostavam um no outro e viravam borrao.
          .ticks(Math.max(3, Math.min(8, Math.floor(dim.w / 180))))
          .tickFormat((v) => horario(new Date(v as Date).toISOString()))
          .tickSizeOuter(0),
      )
      .call((s) =>
        s
          .selectAll("text")
          .attr("fill", "#8fb8a0")
          .attr("font-size", 12)
          .attr("font-family", "ui-monospace, monospace"),
      )
      .call((s) => s.selectAll("line,path").attr("stroke", "#13311f"));

    svg
      .append("g")
      .attr("transform", `translate(${m.left},0)`)
      .call(
        d3
          .axisLeft(y)
          .tickValues(marcasY)
          .tickFormat((v) => `${Number(v).toFixed(2).replace(".", ",")}%`),
      )
      .call((s) =>
        s
          .selectAll("text")
          .attr("fill", "#8fb8a0")
          .attr("font-size", 12)
          .attr("font-family", "ui-monospace, monospace"),
      )
      .call((s) => s.selectAll("line,path").attr("stroke", "#13311f"));

    // Aviso de eixo recortado. Fica no grafico, nao na legenda do painel:
    // quem le a inclinacao das linhas tem de ver isso no mesmo olhar.
    svg
      .append("text")
      .attr("x", m.left)
      .attr("y", m.top + 2)
      .attr("fill", "#8fb8a0")
      .attr("font-size", 11)
      .attr("font-family", "ui-monospace, monospace")
      .text("eixo recortado — não começa em zero");

    // ── Achados da analise, sobre o eixo do tempo ────────────────────
    //
    // Desenhados aqui dentro, no mesmo sistema de coordenadas da serie: a
    // marca cai sobre o instante do lote, e nao "por perto". Em camada
    // separada por cima, para a haste nao sumir sob a area das linhas.
    const camadaAchados = svg.append("g").attr("class", "achados");

    // Linear, nao `curveMonotoneX`.
    //
    // A curva monotona suaviza: entre duas medicoes ela desenha um caminho
    // que o dado nao sustenta, arredondando os degraus de cada bloco
    // justamente onde esta a informacao -- um lote grande entrando aparece
    // como degrau, e a suavizacao o transformava em rampa. Linear liga os
    // pontos medidos e nada mais.
    const linha = d3
      .line<{ t: Date; pct: number }>()
      .x((p) => x(p.t))
      .y((p) => y(p.pct))
      .curve(d3.curveLinear);

    for (const s of series) {
      const c = corCandidato(s.numero);
      svg
        .append("path")
        .datum(s.pontos)
        .attr("fill", "none")
        .attr("stroke", c.cor)
        .attr("stroke-width", 1.8)
        .attr("d", linha);

      // Marca cada medicao, quando ha espaco para elas nao virarem borrao.
      // E o que separa "a linha passou por aqui" de "houve leitura aqui".
      const espacamento = (dim.w - m.left - m.right) / Math.max(s.pontos.length, 1);
      if (espacamento >= 6) {
        svg
          .append("g")
          .selectAll("circle")
          .data(s.pontos)
          .join("circle")
          .attr("cx", (d) => x(d.t))
          .attr("cy", (d) => y(d.pct))
          .attr("r", espacamento >= 14 ? 2 : 1.4)
          .attr("fill", c.forte)
          .attr("opacity", 0.85);
      }

      const ultimo = s.pontos.at(-1);
      if (ultimo) {
        svg
          .append("circle")
          .attr("cx", x(ultimo.t))
          .attr("cy", y(ultimo.pct))
          .attr("r", 2.6)
          .attr("fill", c.forte);
        svg
          .append("circle")
          .attr("cx", x(ultimo.t))
          .attr("cy", y(ultimo.pct))
          .attr("r", 5)
          .attr("fill", "none")
          .attr("stroke", c.forte)
          .attr("stroke-width", 1)
          .attr("opacity", 0.5);
        svg
          .append("text")
          .attr("x", dim.w - m.right + 5)
          .attr("y", y(ultimo.pct) + 4)
          .attr("fill", c.forte)
          .attr("font-size", 13)
          .attr("font-weight", "bold")
          .attr("font-family", "ui-monospace, monospace")
          .text(s.numero);
      }
    }

    for (const ev of analise?.eventos ?? []) {
      if (ev.classe === "NORMAL") continue;
      const quando = new Date(ev.instante);
      const px = x(quando);
      if (!Number.isFinite(px) || px < m.left || px > dim.w - m.right) continue;

      const grave = ev.classe === "DESVIO_ESTATISTICO";
      const cor = STATUS[ev.classe].cor;
      const g = camadaAchados
        .append("g")
        .attr("transform", `translate(${px},0)`)
        .style("cursor", "pointer")
        .on("mouseenter", () => setAchado(ev))
        .on("mouseleave", () => setAchado(null));

      g.append("line")
        .attr("y1", 18)
        .attr("y2", dim.h - m.bottom)
        .attr("stroke", cor)
        .attr("stroke-width", 1)
        .attr("stroke-dasharray", "3 4")
        .attr("opacity", 0.45);

      // Alvo de ponteiro maior que a marca.
      g.append("rect")
        .attr("x", -10)
        .attr("y", 0)
        .attr("width", 20)
        .attr("height", dim.h - m.bottom)
        .attr("fill", "transparent");

      // Forma por classe, e nao so cor: triangulo para desvio, losango para
      // atencao. Sobrevive a daltonismo e a captura em preto e branco.
      if (grave) {
        g.append("polygon")
          .attr("points", "0,4 7,18 -7,18")
          .attr("fill", cor)
          .attr("stroke", "#03080c")
          .attr("stroke-width", 2);
      } else {
        g.append("rect")
          .attr("x", -4.5)
          .attr("y", 6.5)
          .attr("width", 9)
          .attr("height", 9)
          .attr("transform", "rotate(45 0 11)")
          .attr("fill", cor)
          .attr("stroke", "#03080c")
          .attr("stroke-width", 2);
      }
    }
  }, [series, dim, instantes, analise]);

  return (
    <div ref={caixaRef} className="relative h-full w-full px-1">
      {instantes < 2 ? (
        <div className="flex h-full flex-col items-center justify-center gap-0.5 px-3 text-center">
          <p className="font-mono text-[13px] font-bold tracking-wider text-[var(--texto-fraco)]">
            SEM SÉRIE TEMPORAL
          </p>
          {/* Diz POR QUE não há série, e não só que não há.
              Um gráfico vazio num painel eleitoral levanta a suspeita errada:
              parece coleta falhando. Quando todos os snapshots compartilham o
              mesmo instante, a causa quase sempre é esta — a coleta começou
              depois de a apuração fechar, e a divulgação do TSE não arquiva
              histórico: cada arquivo é sobrescrito com o estado atual, sem
              índice e sem série. Os estados intermediários existiram só
              enquanto a apuração corria. */}
          <p className="max-w-[400px] text-[11px] leading-snug text-[var(--texto-fraco)]">
            {instantes === 1
              ? "todos os snapshots têm o mesmo horário de totalização — a coleta começou depois do fim desta apuração, e o TSE não publica histórico: cada arquivo é sobrescrito com o estado atual"
              : "nenhum snapshot com horário de totalização informado"}
          </p>
        </div>
      ) : (
        <>
          <svg ref={svgRef} className="h-[calc(100%-16px)] w-full" />

          {/* Explicação do achado sob o ponteiro.
              Ancorada no rodapé e não flutuando junto ao cursor: num painel
              de parede o ponteiro costuma estar parado, e o texto precisa de
              um lugar fixo para ser lido sem perseguir o mouse. */}
          {achado ? (
            <div
              className="pointer-events-none absolute inset-x-2 bottom-1 rounded-sm px-2 py-1.5"
              style={{
                background: "rgba(3,8,12,.94)",
                border: `1px solid ${STATUS[achado.classe].cor}`,
              }}
            >
              <p className="flex items-center gap-2 text-[11px] font-bold">
                <span style={{ color: STATUS[achado.classe].cor }}>
                  {achado.classe === "DESVIO_ESTATISTICO" ? "▲" : "◆"}{" "}
                  {STATUS[achado.classe].rotulo}
                </span>
                <span className="text-[var(--texto-fraco)]">
                  {horario(achado.instante)} · {achado.tipo.replace(/_/g, " ")}
                </span>
              </p>
              <p className="mt-1 text-[11px] leading-snug text-[var(--texto)]">
                {achado.explicacao}
              </p>
              {/* A causa benigna sai junto do achado, sempre. */}
              <p className="mt-1 text-[10px] leading-snug text-[var(--texto-fraco)]">
                causa comum e inocente: {achado.causas_benignas[0]}
              </p>
            </div>
          ) : (
            <p className="text-center text-[11px] text-[var(--texto-fraco)]">
              eixo: horário de totalização do TSE ({horario(pontos[0]?.totalizado_em)} →{" "}
              {horario(pontos.at(-1)?.totalizado_em)})
              {(analise?.resumo.total ?? 0) > 0 ? (
                <>
                  {" · "}
                  <a
                    href="/analise"
                    className="underline decoration-dotted underline-offset-2 hover:text-[var(--amarelo)]"
                    style={{ color: STATUS.DESVIO_ESTATISTICO.cor }}
                  >
                    {analise?.resumo.total} achado(s) — ver análise
                  </a>
                </>
              ) : null}
            </p>
          )}
        </>
      )}
    </div>
  );
}
