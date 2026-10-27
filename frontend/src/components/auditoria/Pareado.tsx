"use client";

import { motion, type Variants } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";

import type { PareadoResposta, PontoNuvem } from "@/lib/api";
import { inteiro } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { useMovimentoReduzido } from "@/hooks/useMovimentoReduzido";

/**
 * Entrada escalonada dos blocos.
 *
 * Escalonar não é enfeite aqui: a seção tem quatro veredictos, dois gráficos e
 * uma tabela, e tudo aparecendo junto não dá ao olho ordem de leitura nenhuma.
 * Com 60ms entre um e outro, a tela se monta na ordem em que o argumento é
 * construído — teste, evidência, peso.
 */
/** Saída suave e sem recuo: desacelera até parar e não ultrapassa o destino.
 *  Tupla, e não array solto, porque o framer-motion tipa a curva de Bézier
 *  pelos quatro pontos e um `number[]` não satisfaz esse contrato. */
const SAIDA: [number, number, number, number] = [0.22, 1, 0.36, 1];

const ENTRADA: Variants = {
  oculto: { opacity: 0, y: 8 },
  visivel: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.06, duration: 0.4, ease: SAIDA },
  }),
};

/** Neutro do meio da escala divergente. Cinza, nunca uma terceira cor. */
const NEUTRO = "#6b7a8f";

export function Pareado({ d }: { d: PareadoResposta }) {
  const { reduzido } = useMovimentoReduzido();
  if (!d.disponivel) {
    return (
      <p className="border border-[var(--borda)] p-3 text-[11px] leading-snug text-[var(--texto-fraco)]">
        Exige a coleta municipal dos dois turnos. Rode
        <span className="mx-1 font-mono">tools/coletor_municipios.py</span>
        para o pleito que faltar.
      </p>
    );
  }

  const alvo = d.alvo ?? "";
  const outro = (d.finalistas ?? []).find((n) => n !== alvo) ?? "";
  const q = d.quantis;

  const blocos = [
    <Vereditos key="v" d={d} />,
    <Dispersao key="s" d={d} alvo={alvo} outro={outro} reduzido={reduzido} />,
    <Histograma key="h" d={d} alvo={alvo} outro={outro} reduzido={reduzido} />,
    <Achados key="a" d={d} alvo={alvo} outro={outro} />,
  ];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[11px] leading-snug text-[var(--texto-fraco)]">
        {inteiro(d.municipios ?? 0)} municípios presentes nos dois turnos ·{" "}
        {inteiro(d.utilizaveis ?? 0)} com votação suficiente para medir ·{" "}
        {d.versao}
        {q && (
          <>
            {" "}
            · deslocamento mediano{" "}
            <strong className="text-[var(--texto)]">
              {q.mediana > 0 ? "+" : ""}
              {q.mediana.toLocaleString("pt-BR", {
                minimumFractionDigits: 2,
              })}{" "}
              pp
            </strong>
          </>
        )}
      </p>
      {blocos.map((b, i) => (
        <motion.div
          key={i}
          custom={i}
          variants={ENTRADA}
          initial={reduzido ? "visivel" : "oculto"}
          animate="visivel"
        >
          {b}
        </motion.div>
      ))}
    </div>
  );
}

function Vereditos({ d }: { d: PareadoResposta }) {
  const peso = d.peso;
  const itens = [
    {
      p: "Eleitorado mudou entre turnos?",
      r: d.eleitorado_divergente === 0 ? "NENHUM" : inteiro(d.eleitorado_divergente ?? 0),
      ok: d.eleitorado_divergente === 0,
      nota: "o mesmo corpo vota nos dois; salto é dado inserido ou erro",
    },
    {
      p: "Municípios com deslocamento fora da curva",
      r: `${d.deslocamentos ?? 0} / ${inteiro(d.utilizaveis ?? 0)}`,
      ok: (d.deslocamentos ?? 0) === 0,
      neutro: true,
      nota: "comparados dentro da própria UF",
    },
    {
      p: "Comparecimento prediz o deslocamento?",
      r: (d.correlacao ?? 0).toLocaleString("pt-BR", {
        minimumFractionDigits: 3,
        maximumFractionDigits: 3,
      }),
      ok: Math.abs(d.correlacao ?? 0) < 0.3,
      nota: "r perto de 0 é o esperado; enchimento de urna dá acima de 0,5",
    },
    {
      p: "Peso dos marcados nos votos",
      r: peso
        ? `${peso.pct_votos.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}%`
        : "—",
      ok: !peso || peso.pct_votos < 1,
      nota: peso
        ? `${inteiro(peso.votos_marcados)} votos · excedente ${inteiro(peso.excedente_do_candidato)}`
        : "",
    },
  ];
  return (
    <div className="grid gap-2 md:grid-cols-4">
      {itens.map((i) => (
        <div key={i.p} className="border border-[var(--borda)] p-3">
          <p className="text-[11px] leading-snug text-[var(--texto-fraco)]">
            {i.p}
          </p>
          <p
            className="mt-1.5 font-mono text-[19px] font-bold leading-none"
            style={{
              color: i.neutro
                ? "var(--texto)"
                : i.ok
                  ? "var(--verde-claro)"
                  : "var(--vermelho)",
            }}
          >
            {i.r}
          </p>
          <p className="mt-1 text-[10px] leading-snug text-[var(--texto-fraco)]">
            {i.nota}
          </p>
        </div>
      ))}
    </div>
  );
}

/**
 * Dispersão pareada: variação de comparecimento × deslocamento do voto.
 *
 * ## Por que esta é a figura central
 *
 * É o teste de enchimento de urna em forma visual. Somar votos a um candidato
 * sobe as DUAS grandezas na mesma unidade, então a fraude aparece como uma
 * nuvem inclinada subindo para a direita. Eleição limpa dá uma bola sem
 * direção.
 *
 * ## Escolhas que o método impõe
 *
 * A cor codifica **polaridade** — para quem o município andou —, então é par
 * divergente com cinza no meio, nunca arco-íris. Os dois polos são as cores
 * dos próprios candidatos, que é o que o leitor já aprendeu no resto do
 * painel.
 *
 * O raio sai do número de votos: sem isso, uma vila de 300 eleitores ocupa o
 * mesmo espaço visual que São Paulo, e a nuvem passa a descrever o Brasil dos
 * municípios em vez do Brasil dos votos.
 *
 * Canvas, e não SVG: são milhares de pontos, e cada um viraria um nó do DOM.
 */
function Dispersao({
  d,
  alvo,
  outro,
  reduzido,
}: {
  d: PareadoResposta;
  alvo: string;
  outro: string;
  reduzido: boolean;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const caixa = useRef<HTMLDivElement | null>(null);
  const [dim, setDim] = useState({ w: 0, h: 320 });
  const [sob, setSob] = useState<PontoNuvem | null>(null);
  const [pronto, setPronto] = useState(reduzido);

  const nuvem = useMemo(() => d.nuvem ?? [], [d.nuvem]);

  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const medir = () => {
      const r = el.getBoundingClientRect();
      setDim({ w: Math.floor(r.width), h: 320 });
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Entrada: os pontos sobem da linha do zero até a posição. Dura 700ms e
  // termina — não é animação contínua, que num painel de parede cansa.
  useEffect(() => {
    if (reduzido) return setPronto(true);
    const t = setTimeout(() => setPronto(true), 40);
    return () => clearTimeout(t);
  }, [reduzido]);

  const escalas = useMemo(() => {
    if (nuvem.length === 0 || dim.w <= 0) return null;
    const m = { top: 14, right: 14, bottom: 30, left: 46 };
    const xs = nuvem.map((p) => p.dc);
    const ys = nuvem.map((p) => p.dv);
    // Faixa simétrica em torno de zero: o zero precisa cair no centro para
    // que "andou para um lado" seja lido pela posição, e não pela cor só.
    const ax = Math.max(4, Math.ceil(Math.max(...xs.map(Math.abs))));
    const ay = Math.max(4, Math.ceil(Math.max(...ys.map(Math.abs))));
    const larg = dim.w - m.left - m.right;
    const alt = dim.h - m.top - m.bottom;
    return {
      m,
      larg,
      alt,
      ax,
      ay,
      px: (v: number) => m.left + ((v + ax) / (2 * ax)) * larg,
      py: (v: number) => m.top + alt - ((v + ay) / (2 * ay)) * alt,
    };
  }, [nuvem, dim]);

  useEffect(() => {
    const c = ref.current;
    if (!c || !escalas || dim.w <= 0) return;
    const esc = window.devicePixelRatio || 1;
    c.width = dim.w * esc;
    c.height = dim.h * esc;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(esc, 0, 0, esc, 0, 0);
    ctx.clearRect(0, 0, dim.w, dim.h);

    const maxV = Math.max(...nuvem.map((p) => p.v), 1);
    for (const p of nuvem) {
      const x = escalas.px(p.dc);
      const y = escalas.py(pronto ? p.dv : 0);
      // Raio pela raiz do volume: área proporcional ao voto, que é a leitura
      // correta — raio proporcional exageraria a capital em quadrado.
      const r = 1 + Math.sqrt(p.v / maxV) * 7;
      // Divergente: cor do candidato nos polos, cinza no meio. A saturação
      // cresce com o módulo do deslocamento, então município que quase não
      // se moveu fica cinza mesmo tendo um sinal.
      const t = Math.min(1, Math.abs(p.dv) / 5);
      const cor = p.dv >= 0 ? corCandidato(alvo).forte : corCandidato(outro).forte;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.globalAlpha = 0.14 + t * 0.4;
      ctx.fillStyle = t < 0.08 ? NEUTRO : cor;
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Eixos recessivos, desenhados por cima para não sumirem sob a nuvem.
    ctx.strokeStyle = "#2a3542";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(escalas.px(0), escalas.m.top);
    ctx.lineTo(escalas.px(0), escalas.m.top + escalas.alt);
    ctx.moveTo(escalas.m.left, escalas.py(0));
    ctx.lineTo(escalas.m.left + escalas.larg, escalas.py(0));
    ctx.stroke();
  }, [nuvem, escalas, dim, pronto, alvo, outro]);

  const aoMover = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!escalas) return;
    const r = (e.target as HTMLCanvasElement).getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    let melhor: PontoNuvem | null = null;
    let dist = 12;
    for (const p of nuvem) {
      const d2 = Math.hypot(escalas.px(p.dc) - x, escalas.py(p.dv) - y);
      if (d2 < dist) {
        dist = d2;
        melhor = p;
      }
    }
    setSob(melhor);
  };

  return (
    <div className="border border-[var(--borda)] p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[12px] font-bold">
          Dispersão pareada — comparecimento × deslocamento
        </p>
        <Legenda alvo={alvo} outro={outro} />
      </div>
      <p className="mb-2 max-w-[90ch] text-[11px] leading-snug text-[var(--texto-fraco)]">
        Cada bolha é um município; a área é o voto dele. Somar votos a um
        candidato sobe as duas grandezas na mesma unidade, então enchimento de
        urna aparece como nuvem inclinada subindo para a direita. Nuvem sem
        direção é o que se espera de uma eleição sem isso.
      </p>
      <div ref={caixa} className="relative w-full">
        <canvas
          ref={ref}
          onMouseMove={aoMover}
          onMouseLeave={() => setSob(null)}
          style={{ width: dim.w, height: dim.h }}
        />
        {escalas && (
          <>
            <span className="absolute left-0 top-2 font-mono text-[9px] text-[var(--texto-fraco)]">
              +{escalas.ay} pp
            </span>
            <span className="absolute bottom-8 left-0 font-mono text-[9px] text-[var(--texto-fraco)]">
              −{escalas.ay} pp
            </span>
            <span className="absolute bottom-1 right-3 font-mono text-[9px] text-[var(--texto-fraco)]">
              comparecimento +{escalas.ax} pp →
            </span>
            <span className="absolute bottom-1 left-12 font-mono text-[9px] text-[var(--texto-fraco)]">
              ← −{escalas.ax} pp
            </span>
          </>
        )}
        {sob && escalas && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="pointer-events-none absolute border border-[var(--borda)] bg-[var(--cartao)] px-2 py-1"
            style={{
              left: Math.min(dim.w - 170, escalas.px(sob.dc) + 10),
              top: Math.max(0, escalas.py(sob.dv) - 44),
            }}
          >
            <p className="text-[11px] font-bold text-[var(--texto)]">
              {sob.nome}
              <span className="ml-1 text-[9px] text-[var(--texto-fraco)]">
                {sob.uf}
              </span>
            </p>
            <p className="font-mono text-[10px] text-[var(--texto-fraco)]">
              voto {sob.dv > 0 ? "+" : ""}
              {sob.dv.toFixed(2)} pp · compar. {sob.dc > 0 ? "+" : ""}
              {sob.dc.toFixed(2)} pp
            </p>
            <p className="font-mono text-[10px] text-[var(--texto-fraco)]">
              {inteiro(sob.v)} votos
            </p>
          </motion.div>
        )}
      </div>
    </div>
  );
}

/**
 * Histograma do deslocamento.
 *
 * Responde a pergunta que a dispersão não responde: o movimento foi de
 * poucos municípios ou de todos? Fraude concentra; consolidação de 2º turno
 * espalha. A forma da distribuição distingue os dois de relance.
 */
function Histograma({
  d,
  alvo,
  outro,
  reduzido,
}: {
  d: PareadoResposta;
  alvo: string;
  outro: string;
  reduzido: boolean;
}) {
  const h = d.histograma ?? [];
  const q = d.quantis;
  if (h.length === 0) return null;
  const max = Math.max(...h.map((b) => b.n), 1);
  const larg = 100 / h.length;

  return (
    <div className="border border-[var(--borda)] p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[12px] font-bold">
          Distribuição do deslocamento, município a município
        </p>
        <Legenda alvo={alvo} outro={outro} />
      </div>
      <p className="mb-3 max-w-[90ch] text-[11px] leading-snug text-[var(--texto-fraco)]">
        Faixas de meio ponto. Manipulação precisa de lugares específicos e
        aparece como calombo separado; consolidação de 2º turno move quase
        todo mundo um pouco, e aparece como um sino único deslocado.
      </p>
      <div className="flex h-[150px] items-end gap-px">
        {h.map((b, i) => {
          const meio = (b.inicio + b.fim) / 2;
          const t = Math.min(1, Math.abs(meio) / 5);
          const cor =
            t < 0.08
              ? NEUTRO
              : meio >= 0
                ? corCandidato(alvo).forte
                : corCandidato(outro).forte;
          return (
            <motion.div
              key={b.inicio}
              className="relative min-w-0 flex-1 rounded-t-[3px]"
              style={{ background: cor, opacity: 0.35 + t * 0.55 }}
              initial={reduzido ? false : { height: 0 }}
              animate={{ height: `${(b.n / max) * 100}%` }}
              transition={{
                delay: reduzido ? 0 : 0.15 + i * 0.006,
                duration: 0.5,
                ease: SAIDA,
              }}
              title={`${b.inicio.toFixed(1)} a ${b.fim.toFixed(1)} pp · ${b.n} municípios`}
            />
          );
        })}
      </div>
      {q && (
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[10px] text-[var(--texto-fraco)]">
          {(
            [
              ["mín", q.min],
              ["p5", q.p5],
              ["p25", q.p25],
              ["mediana", q.mediana],
              ["p75", q.p75],
              ["p95", q.p95],
              ["máx", q.max],
            ] as [string, number][]
          ).map(([r, v]) => (
            <span key={r}>
              {r}{" "}
              <strong
                className={
                  r === "mediana" ? "text-[var(--texto)]" : "text-[var(--texto)]"
                }
              >
                {v > 0 ? "+" : ""}
                {v.toFixed(2)}
              </strong>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Achados({
  d,
  alvo,
  outro,
}: {
  d: PareadoResposta;
  alvo: string;
  outro: string;
}) {
  const a = d.achados ?? [];
  const e = d.achados_eleitorado ?? [];
  if (a.length === 0 && e.length === 0) {
    return (
      <div className="border border-[var(--verde)] p-3">
        <p className="text-[12px] font-bold">
          Nenhum município destoou dos seus pares
        </p>
        <p className="mt-1 text-[11px] leading-snug text-[var(--texto-fraco)]">
          Nem no eleitorado, nem no deslocamento do voto.
        </p>
      </div>
    );
  }
  return (
    <div className="border border-[var(--borda)]">
      <p className="border-b border-[var(--borda)] p-2 text-[12px] font-bold">
        Municípios marcados ({d.deslocamentos ?? 0})
        <span className="ml-2 text-[10px] font-normal text-[var(--texto-fraco)]">
          sinal e cor dizem para QUEM o município andou — manipulação
          direcionada produziria desvios de um lado só
        </span>
      </p>
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="border-b border-[var(--borda)] text-[var(--texto-fraco)]">
            <th className="p-2 text-left font-normal">município</th>
            <th className="p-2 text-right font-normal">deslocamento</th>
            <th className="p-2 text-right font-normal">escore</th>
            <th className="p-2 text-right font-normal">votos</th>
            <th className="p-2 text-left font-normal">para</th>
          </tr>
        </thead>
        <tbody>
          {a.map((x) => {
            const para = x.delta >= 0 ? alvo : outro;
            const c = corCandidato(para);
            return (
              <tr
                key={`${x.uf}-${x.nome}`}
                className="border-b border-[var(--borda)]"
              >
                <td className="p-2">
                  {x.nome}
                  <span className="ml-1.5 text-[9px] text-[var(--texto-fraco)]">
                    {x.uf}
                  </span>
                </td>
                <td
                  className="p-2 text-right font-mono font-bold"
                  style={{ color: c.forte }}
                >
                  {x.delta > 0 ? "+" : ""}
                  {x.delta.toFixed(1)} pp
                </td>
                <td className="p-2 text-right font-mono">
                  {x.score.toFixed(1)}
                </td>
                <td className="p-2 text-right font-mono text-[var(--texto-fraco)]">
                  {inteiro(x.validos)}
                </td>
                <td className="p-2" style={{ color: c.forte }}>
                  {nomeExibicao(para, para)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Identidade nunca por cor sozinha: a legenda acompanha todo gráfico. */
function Legenda({ alvo, outro }: { alvo: string; outro: string }) {
  return (
    <span className="flex items-center gap-3 text-[10px] text-[var(--texto-fraco)]">
      {[outro, alvo].map((n) => (
        <span key={n} className="flex items-center gap-1.5">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ background: corCandidato(n).forte }}
          />
          {nomeExibicao(n, n)}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <span
          className="inline-block h-2 w-2 rounded-full"
          style={{ background: NEUTRO }}
        />
        sem deslocamento
      </span>
    </span>
  );
}
