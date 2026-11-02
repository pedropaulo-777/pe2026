"use client";

import { motion, type Variants } from "framer-motion";
import { useMemo } from "react";

import type { InsercaoResposta } from "@/lib/api";
import { inteiro } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { useMovimentoReduzido } from "@/hooks/useMovimentoReduzido";

const SAIDA: [number, number, number, number] = [0.22, 1, 0.36, 1];

const ENTRADA: Variants = {
  oculto: { opacity: 0, y: 8 },
  visivel: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.06, duration: 0.4, ease: SAIDA },
  }),
};

const pct = (n: number, casas = 2) =>
  `${(n * 100).toLocaleString("pt-BR", {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  })}%`;

const pp = (n: number) =>
  `${n > 0 ? "+" : ""}${(n * 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} pp`;

const hora = (iso: string) => iso.slice(11, 19);

export function Insercao({ d }: { d: InsercaoResposta }) {
  const { reduzido } = useMovimentoReduzido();

  if (!d.disponivel) {
    return (
      <p className="border border-[var(--borda)] p-3 text-[11px] leading-snug text-[var(--texto-fraco)]">
        Exige as seções com os horários de urna. Rode
        <span className="mx-1 font-mono">tools/bu_secoes.py</span>e
        <span className="mx-1 font-mono">tools/auditoria_insercao.py</span>.
      </p>
    );
  }

  const alvo = d.alvo ?? "";
  const blocos = [
    <Vereditos key="v" d={d} />,
    <Curva key="c" d={d} alvo={alvo} reduzido={reduzido} />,
    <PorUf key="u" d={d} />,
    <Carimbos key="t" d={d} />,
  ];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[11px] leading-snug text-[var(--texto-fraco)]">
        {inteiro(d.secoes ?? 0)} seções na fila de chegada · alvo{" "}
        <strong className="text-[var(--texto)]">
          {nomeExibicao(alvo, alvo)}
        </strong>{" "}
        · {d.versao}
        {d.gravado_em && (
          <> · executada em {new Date(d.gravado_em).toLocaleString("pt-BR")}</>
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

function Vereditos({ d }: { d: InsercaoResposta }) {
  const marcadas = d.degraus_marcados?.length ?? 0;
  const imp = d.impossibilidades ?? [];
  const impSecoes = imp.reduce((s, x) => s + x.secoes, 0);
  const pior = (d.texturas ?? []).reduce(
    (m, t) => Math.max(m, t.maior_desvio),
    0,
  );

  const itens = [
    {
      p: "Degrau na fila de chegada",
      r: pp(d.maior_degrau_nacional ?? 0),
      ok: Math.abs(d.maior_degrau_nacional ?? 0) < 0.03,
      nota: `maior salto entre fatias vizinhas · amplitude total ${pp(d.amplitude_nacional ?? 0)}`,
    },
    {
      p: "UFs com degrau fora da curva",
      r: marcadas === 0 ? "NENHUMA" : inteiro(marcadas),
      ok: marcadas === 0,
      nota: "comparadas entre si e contra o próprio 1º turno",
    },
    {
      p: "Carimbos com textura de hora inventada",
      r: `${pior.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} pp`,
      ok: pior < 0.5,
      nota: "maior desvio de um dígito dos segundos sobre os 10% esperados",
    },
    {
      p: "Impossibilidades de ordem no tempo",
      r: impSecoes === 0 ? "NENHUMA" : inteiro(impSecoes),
      ok: impSecoes === 0,
      nota:
        imp.length > 0
          ? `concentração: ${imp[0].pior}`
          : "chegou antes de emitir, emitiu antes de encerrar",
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
            className="mt-1.5 font-mono text-[18px] font-bold leading-none"
            style={{ color: i.ok ? "var(--verde-claro)" : "var(--vermelho)" }}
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
 * A curva da fila de chegada — a figura que testa a hipótese da inserção.
 *
 * ## O que ela mostra, e por que a forma importa mais que o nível
 *
 * No eixo horizontal não está o tempo, está a POSIÇÃO na fila: cada ponto é
 * 5% das seções, na ordem em que os boletins chegaram à totalização. No
 * vertical, quanto o alvo fez naquele pedaço da fila.
 *
 * Variação ao longo da fila é normal e esperada — quem transmite às 19h e
 * quem transmite às 21h são regiões diferentes do país, e a diferença entre
 * elas é geográfica. Isso produz **rampa**.
 *
 * Um lote inserido ocupa uma faixa contígua da fila e carrega uma votação
 * que não é a daquela posição. Isso produz **degrau** — salto brusco entre
 * dois pontos vizinhos, e volta logo depois. É o degrau que se procura, não
 * a rampa, e por isso o gráfico marca o maior salto em vez do maior valor.
 */
function Curva({
  d,
  alvo,
  reduzido,
}: {
  d: InsercaoResposta;
  alvo: string;
  reduzido: boolean;
}) {
  const curva = d.curva_nacional ?? [];
  const cor = corCandidato(alvo).cor;

  const { pontos, caminho, area, minimo, maximo, pior } = useMemo(() => {
    if (!curva.length) {
      return {
        pontos: [],
        caminho: "",
        area: "",
        minimo: 0,
        maximo: 1,
        pior: null as number | null,
      };
    }
    const v = curva.map((f) => f.fatia_alvo);
    const lo = Math.min(...v);
    const hi = Math.max(...v);
    const folga = Math.max((hi - lo) * 0.18, 0.004);
    const min = lo - folga;
    const max = hi + folga;
    const L = 100;
    const A = 52;
    const px = (i: number) => (i / (curva.length - 1)) * L;
    const py = (x: number) => A - ((x - min) / (max - min)) * A;
    const pts = curva.map((f, i) => ({ x: px(i), y: py(f.fatia_alvo), f }));
    const linha = pts
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
      .join(" ");
    // Maior salto entre vizinhos: é o que o teste procura.
    let idx: number | null = null;
    let maior = 0;
    for (let i = 1; i < v.length; i += 1) {
      if (Math.abs(v[i] - v[i - 1]) > maior) {
        maior = Math.abs(v[i] - v[i - 1]);
        idx = i;
      }
    }
    return {
      pontos: pts,
      caminho: linha,
      area: `${linha} L${L},${A} L0,${A} Z`,
      minimo: min,
      maximo: max,
      pior: idx,
    };
  }, [curva]);

  if (!curva.length) return null;

  return (
    <div className="border border-[var(--borda)] p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--texto)]">
        Votação ao longo da fila de chegada
      </p>
      <p className="mt-0.5 text-[10px] leading-snug text-[var(--texto-fraco)]">
        No eixo horizontal está a posição na fila, não o relógio: cada ponto é
        5% das seções, na ordem em que o boletim chegou à totalização. Rampa é
        geografia — quem transmite às 19h e às 21h são regiões diferentes.
        Degrau é que seria lote inserido.
      </p>

      <svg
        viewBox="0 0 100 52"
        preserveAspectRatio="none"
        className="mt-3 w-full"
        style={{ height: 200 }}
        role="img"
        aria-label="Votação por posição na fila de chegada"
      >
        <path d={area} fill={cor} opacity={0.14} />
        <path
          d={caminho}
          fill="none"
          stroke={cor}
          strokeWidth={0.7}
          vectorEffect="non-scaling-stroke"
          style={
            reduzido
              ? undefined
              : {
                  strokeDasharray: 400,
                  strokeDashoffset: 0,
                  animation: "none",
                }
          }
        />
        {pontos.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={i === pior ? 1.5 : 0.9}
            fill={i === pior ? "var(--amarelo)" : cor}
          >
            <title>
              {`Fatia ${p.f.ordem} · ${hora(p.f.de)} a ${hora(p.f.ate)} · ` +
                `${inteiro(p.f.secoes)} seções · ${inteiro(p.f.votos)} votos · ` +
                `${pct(p.f.fatia_alvo)}`}
            </title>
          </circle>
        ))}
      </svg>

      <div className="flex justify-between font-mono text-[9px] text-[var(--texto-fraco)]">
        <span>
          {hora(curva[0].de)} · {pct(minimo + (maximo - minimo) * 0, 1)} a{" "}
          {pct(maximo, 1)}
        </span>
        <span>{hora(curva[curva.length - 1].ate)}</span>
      </div>

      <div className="mt-2 grid gap-2 border-t border-[var(--borda)] pt-2 md:grid-cols-2">
        <p className="text-[11px] leading-snug text-[var(--texto-fraco)]">
          A curva percorre{" "}
          <strong className="text-[var(--texto)]">
            {pp(d.amplitude_nacional ?? 0)}
          </strong>{" "}
          do início ao fim da fila, em vinte passos. O maior salto entre dois
          passos vizinhos é de{" "}
          <strong className="text-[var(--texto)]">
            {pp(d.maior_degrau_nacional ?? 0)}
          </strong>
          .
        </p>
        <ul className="text-[10px] leading-snug text-[var(--texto-fraco)]">
          {(d.degraus_nacionais ?? []).slice(0, 4).map((s) => (
            <li key={s.entre} className="font-mono">
              fatia {s.entre - 1} → {s.entre}: {pp(s.salto)} às{" "}
              {hora(s.instante)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * O degrau de cada UF contra o degrau que a mesma UF teve no 1º turno.
 *
 * É o gráfico que diz ONDE OLHAR. Degrau alto nos dois turnos é o jeito
 * daquele estado transmitir — calendário de zonas, concentração de capital,
 * tudo isso se repete de uma eleição para a outra. Degrau alto só neste turno
 * é o que a hipótese prevê, e é o que fica em cima na lista.
 *
 * Barras para a direita significam excesso sobre o próprio controle. Nenhuma
 * delas, aqui, cruza o limiar estatístico — mas a ordem é a ordem em que vale
 * a pena investigar, e ela não é arbitrária.
 */
function PorUf({ d }: { d: InsercaoResposta }) {
  const linhas = d.por_uf ?? [];
  const marcadas = new Set((d.degraus_marcados ?? []).map((x) => x.uf));
  const extremo = Math.max(
    ...linhas.map((l) => Math.abs(l.excesso ?? 0)),
    0.005,
  );

  if (!linhas.length) return null;

  return (
    <div className="border border-[var(--borda)] p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--texto)]">
        Onde olhar primeiro · degrau contra o próprio 1º turno
      </p>
      <p className="mt-0.5 text-[10px] leading-snug text-[var(--texto-fraco)]">
        Cada UF comparada consigo mesma. Degrau grande nos dois turnos é o
        calendário de transmissão daquele estado; degrau grande só neste turno
        é o que a hipótese prevê. A ordem é a ordem de prioridade — não é
        acusação, é fila de investigação.
      </p>

      <div className="mt-2 flex flex-col gap-[3px]">
        {linhas.map((l) => {
          const e = l.excesso ?? 0;
          const largura = (Math.abs(e) / extremo) * 50;
          const marcada = marcadas.has(l.uf);
          return (
            <div
              key={l.uf}
              className="flex items-center gap-2 text-[10px]"
              title={
                `${l.uf} · ${inteiro(l.secoes)} seções · amplitude ${pp(l.amplitude)} · ` +
                `degrau ${pp(l.maior_degrau)} · 1º turno ${
                  l.degrau_controle === null || l.degrau_controle === undefined
                    ? "—"
                    : pp(l.degrau_controle)
                }`
              }
            >
              <span className="w-7 shrink-0 font-mono text-[var(--texto)]">
                {l.uf}
              </span>
              <div className="relative h-3 flex-1">
                <div className="absolute inset-y-0 left-1/2 w-px bg-[var(--texto-fraco)]" />
                <div
                  className="absolute inset-y-[2px]"
                  style={{
                    left: e >= 0 ? "50%" : `${50 - largura}%`,
                    width: `${largura}%`,
                    background: marcada
                      ? "var(--vermelho)"
                      : e >= 0
                        ? "var(--amarelo)"
                        : "var(--texto-fraco)",
                    opacity: marcada ? 0.95 : 0.6,
                  }}
                />
              </div>
              <span className="w-16 shrink-0 text-right font-mono text-[var(--texto-fraco)]">
                {pp(e)}
              </span>
              <span className="hidden w-32 shrink-0 text-right font-mono text-[var(--texto-fraco)] sm:inline">
                {pp(l.maior_degrau)} vs {pp(l.degrau_controle ?? 0)}
              </span>
            </div>
          );
        })}
      </div>

      <p className="mt-2 border-t border-[var(--borda)] pt-2 text-[11px] leading-snug text-[var(--texto-fraco)]">
        {d.leitura}
      </p>
    </div>
  );
}

/** A aparência estatística dos carimbos de hora, campo a campo. */
function Carimbos({ d }: { d: InsercaoResposta }) {
  const texturas = d.texturas ?? [];
  const imp = d.impossibilidades ?? [];
  if (!texturas.length) return null;

  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-2 md:grid-cols-3">
        {texturas.map((t) => (
          <div key={t.campo} className="border border-[var(--borda)] p-3">
            <p className="font-mono text-[11px] text-[var(--texto)]">
              {t.campo}
            </p>
            <p
              className="mt-1 font-mono text-[15px] font-bold leading-none"
              style={{
                color:
                  t.maior_desvio < 0.5
                    ? "var(--verde-claro)"
                    : "var(--vermelho)",
              }}
            >
              {t.maior_desvio.toLocaleString("pt-BR", {
                maximumFractionDigits: 2,
              })}{" "}
              pp
            </p>
            <p className="mt-1 text-[10px] leading-snug text-[var(--texto-fraco)]">
              segundo zerado {pct(t.segundo_zero, 2)} · até{" "}
              {inteiro(t.maior_simultaneidade)} seções no mesmo segundo
            </p>
            <p className="mt-1 text-[10px] leading-snug text-[var(--texto-fraco)]">
              {t.leitura}
            </p>
          </div>
        ))}
      </div>

      {imp.length > 0 && (
        <div className="border border-[var(--borda)] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--texto)]">
            Impossibilidades de ordem no tempo
          </p>
          <ul className="mt-1 flex flex-col gap-1">
            {imp.map((i) => (
              <li key={i.tipo} className="text-[11px] leading-snug">
                <span className="font-mono text-[var(--texto)]">
                  {inteiro(i.secoes)} seções
                </span>{" "}
                <span className="text-[var(--texto-fraco)]">
                  ({inteiro(i.votos)} votos) — {i.explicacao}. Concentração:{" "}
                  {i.pior}.
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
