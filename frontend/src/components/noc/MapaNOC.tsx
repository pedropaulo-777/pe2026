"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import type { ResumoUf } from "@/lib/api";
import { inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import type { Geo } from "../mapa-tipos";
import { margemPercentual, MARGEM_MAX } from "../mapa-tipos";
import { CamadaDeVoos, useVoosDeVotos } from "./VooDeVotos";

type Pulso = { id: number; x: number; y: number; cor: string };

/**
 * Razão largura/altura que a malha ocupa de fato quando desenhada.
 *
 * O Brasil é um pouco mais alto que largo em Mercator, então um painel largo
 * sobra nas laterais: `fitSize` centraliza a projeção e deixa faixas vazias
 * dos dois lados. Com esta razão a moldura pode ser estreitada até o tamanho
 * do mapa, sem mexer na altura.
 *
 * Medido projetando a malha numa caixa quadrada e lendo o retângulo que ela
 * realmente preencheu — não dá para deduzir isso dos limites em graus, porque
 * Mercator distorce a latitude.
 */
export function aspectoDaMalha(geo: Geo): number {
  const projecao = d3.geoMercator().fitExtent(
    [
      [0, 0],
      [1000, 1000],
    ],
    geo as never,
  );
  const [[x0, y0], [x1, y1]] = d3.geoPath(projecao).bounds(geo as never);
  const altura = y1 - y0;
  return altura > 0 ? (x1 - x0) / altura : 1;
}

/**
 * Mapa de monitoramento.
 *
 * Passar o mouse sobre um estado mostra o resumo imediatamente, sem clique.
 * Quando chega lote novo de votos, o estado afetado emite um pulso — a leitura
 * é a mesma de um mapa de tráfego: o movimento indica onde o dado está
 * entrando, e some sozinho.
 *
 * A geometria é projetada uma vez por tamanho de container e nunca é
 * reconstruída quando chega dado novo, conforme o CLAUDE.md exige.
 */
export function MapaNOC({
  geo,
  ufs,
  selecionada,
  onSelecionar,
  onLarguraNatural,
}: {
  geo: Geo;
  ufs: Map<string, ResumoUf>;
  selecionada: string | null;
  onSelecionar: (sigla: string) => void;
  /**
   * Informa a largura que o mapa ocupa na altura disponível.
   *
   * Derivada SÓ da altura, de propósito: se dependesse da largura observada,
   * o pai ajustaria a largura, o observador reagiria e a medida oscilaria sem
   * convergir.
   */
  onLarguraNatural?: (largura: number) => void;
}) {
  const caixaRef = useRef<HTMLDivElement | null>(null);
  const [dim, setDim] = useState({ w: 640, h: 440 });
  const [sobre, setSobre] = useState<string | null>(null);
  const [cursor, setCursor] = useState({ x: 0, y: 0 });
  const [pulsos, setPulsos] = useState<Pulso[]>([]);
  const anterior = useRef<Map<string, number>>(new Map());
  const seq = useRef(0);

  useEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) =>
      setDim({
        w: Math.max(320, e.contentRect.width),
        h: Math.max(260, e.contentRect.height),
      }),
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const aspecto = useMemo(() => aspectoDaMalha(geo), [geo]);

  useEffect(() => {
    onLarguraNatural?.(Math.round(dim.h * aspecto));
  }, [dim.h, aspecto, onLarguraNatural]);

  const caminhos = useMemo(() => {
    const projecao = d3.geoMercator().fitSize([dim.w, dim.h], geo as never);
    const gerador = d3.geoPath(projecao);
    return geo.features.map((f) => ({
      sigla: f.properties.sigla,
      nome: f.properties.nome,
      d: gerador(f.geometry) ?? "",
      centro: gerador.centroid(f.geometry) as [number, number],
    }));
  }, [geo, dim]);

  const centros = useMemo(
    () => new Map(caminhos.map((c) => [c.sigla, c.centro])),
    [caminhos],
  );

  // Emite pulso onde os votos aumentaram desde a leitura anterior.
  useEffect(() => {
    const novos: Pulso[] = [];
    for (const [sigla, u] of ufs) {
      const antes = anterior.current.get(sigla);
      if (antes !== undefined && u.votos_validos > antes) {
        const centro = centros.get(sigla);
        if (centro) {
          novos.push({
            id: ++seq.current,
            x: centro[0],
            y: centro[1],
            cor: corCandidato(u.lider_numero).forte,
          });
        }
      }
      anterior.current.set(sigla, u.votos_validos);
    }
    if (novos.length === 0) return;
    setPulsos((p) => [...p, ...novos].slice(-60));
    const t = setTimeout(
      () => setPulsos((p) => p.filter((x) => !novos.some((n) => n.id === x.id))),
      2200,
    );
    return () => clearTimeout(t);
  }, [ufs, centros]);

  // Votos de cada bloco voando do estado para o candidato que os recebeu.
  const voos = useVoosDeVotos(ufs, centros, dim.w, dim.h);

  const destacada = sobre ?? selecionada;
  const resumo = destacada ? ufs.get(destacada) : null;

  const cor = (sigla: string) => {
    const u = ufs.get(sigla);
    // Sem lider conhecido o estado fica CINZA, nao verde-escuro.
    //
    // Cinza porque, no painel, cor identifica quem recebeu voto. Enquanto o
    // TSE nao publica, ou enquanto a UF esta em 0%, nao ha voto a atribuir --
    // e o verde anterior se confundia com os indicadores de saude e com a
    // barra de totalizacao, que sao verdes de proposito.
    // Cinza enquanto nao ha voto apurado na UF.
    //
    // Dupla guarda, de proposito: a API ja devolve lider nulo com zero voto,
    // mas o mapa e a peca mais visivel do painel e pintar um estado da cor de
    // um candidato antes de existir voto afirma lideranca inexistente. Se a
    // regra do servidor regredir, o mapa continua honesto.
    if (!u?.lider_numero || u.votos_validos <= 0) {
      return { fill: "#23282e", stroke: "#3a424c" };
    }
    const c = corCandidato(u.lider_numero);
    const t = Math.min(margemPercentual(u), MARGEM_MAX) / MARGEM_MAX;
    return {
      fill: d3.interpolateRgb(c.fraca, c.forte)(0.3 + t * 0.7),
      stroke: c.forte,
    };
  };

  return (
    <div
      ref={caixaRef}
      className="relative h-full w-full"
      onMouseMove={(e) => {
        const r = caixaRef.current?.getBoundingClientRect();
        if (r) setCursor({ x: e.clientX - r.left, y: e.clientY - r.top });
      }}
      onMouseLeave={() => setSobre(null)}
    >
      <svg
        viewBox={`0 0 ${dim.w} ${dim.h}`}
        className="h-full w-full"
        role="img"
        aria-label="Mapa de monitoramento da apuração por estado"
      >
        <defs>
          <filter id="brilho">
            <feGaussianBlur stdDeviation="2.4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {caminhos.map((c) => {
          const { fill, stroke } = cor(c.sigla);
          const ativo = destacada === c.sigla;
          return (
            <path
              key={c.sigla}
              d={c.d}
              fill={fill}
              stroke={ativo ? "#ffdf00" : stroke}
              strokeWidth={ativo ? 1.8 : 0.5}
              strokeOpacity={ativo ? 1 : 0.55}
              className="cursor-pointer transition-[fill] duration-500"
              onMouseEnter={() => setSobre(c.sigla)}
              onClick={() => onSelecionar(c.sigla)}
            />
          );
        })}

        {pulsos.map((p) => (
          <circle
            key={p.id}
            cx={p.x}
            cy={p.y}
            fill="none"
            stroke={p.cor}
            className="pulso"
            filter="url(#brilho)"
          />
        ))}

        {caminhos.map((c) => (
          <text
            key={`t-${c.sigla}`}
            x={c.centro[0]}
            y={c.centro[1]}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={dim.w > 700 ? 11 : 9.5}
            fontFamily="ui-monospace, monospace"
            fill={destacada === c.sigla ? "#ffdf00" : "#cfe9d8"}
            opacity={destacada === c.sigla ? 1 : 0.75}
            pointerEvents="none"
          >
            {c.sigla}
          </text>
        ))}
      </svg>

      <CamadaDeVoos voos={voos} largura={dim.w} altura={dim.h} />

      {resumo && (
        <div
          className="entra pointer-events-none absolute z-10 w-[210px] border border-[var(--azul)] bg-[var(--cartao)]/96 p-2 text-[11px] shadow-[0_0_18px_rgba(34,184,230,.35)]"
          style={{
            left: Math.min(cursor.x + 14, dim.w - 220),
            top: Math.min(cursor.y + 14, dim.h - 120),
          }}
        >
          <div className="flex items-baseline justify-between">
            <strong className="font-mono text-sm text-[var(--amarelo)]">
              {resumo.uf.toUpperCase()}
            </strong>
            <span className="text-[10px] text-[var(--texto-fraco)]">
              {percentual(resumo.percentual_totalizado)} apurado
            </span>
          </div>
          <p
            className="mt-1 truncate font-semibold"
            style={{ color: corCandidato(resumo.lider_numero).forte }}
          >
            {nomeExibicao(resumo.lider_numero ?? "", resumo.lider_nome ?? "")}
          </p>
          <p className="font-mono text-[var(--texto)]">
            {inteiro(resumo.lider_votos)} · {percentual(resumo.lider_percentual)}
          </p>
          <p className="mt-1 border-t border-[var(--borda)] pt-1 font-mono text-[10px] text-[var(--texto-fraco)]">
            +{inteiro(resumo.diferenca_para_segundo)} sobre o 2º
          </p>
        </div>
      )}
    </div>
  );
}
