"use client";

import { motion } from "framer-motion";
import type { ResultadoAbrangencia } from "@/lib/api";
import { corDoCandidato, inteiro, percentual, paraNumero } from "@/lib/format";
import { Origem } from "./Origem";

/**
 * Placar principal.
 *
 * O layout dá exatamente o mesmo peso visual a cada candidato: mesma largura,
 * mesma tipografia, mesma ordem de leitura. A única diferença é a barra
 * proporcional ao percentual, que é o próprio dado.
 */
export function Placar({ dados }: { dados: ResultadoAbrangencia }) {
  const numeros = dados.candidatos.map((c) => c.numero);
  const principais = dados.candidatos.slice(0, 2);
  const demais = dados.candidatos.slice(2);

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-5">
      <header className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold tracking-wide text-slate-300">
          APURAÇÃO — PRESIDENTE
        </h2>
        <Origem tipo="oficial" />
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        {principais.map((c) => {
          const cor = corDoCandidato(c.numero, numeros);
          return (
            <article key={c.numero} className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span
                  className="inline-block h-3 w-3 shrink-0 rounded-sm"
                  style={{ backgroundColor: cor }}
                  aria-hidden
                />
                <h3 className="truncate text-sm font-medium text-slate-200">
                  {c.nome}
                </h3>
                <span className="shrink-0 text-xs text-slate-500">
                  {c.partido} · {c.numero}
                </span>
              </div>

              <p className="mt-1 font-mono text-4xl font-semibold tabular-nums text-slate-50">
                {percentual(c.percentual)}
              </p>
              <p className="font-mono text-sm tabular-nums text-slate-400">
                {inteiro(c.votos)} votos
              </p>

              <div className="mt-2 h-2 overflow-hidden rounded bg-slate-800">
                <motion.div
                  className="h-full"
                  style={{ backgroundColor: cor }}
                  initial={{ width: 0 }}
                  animate={{ width: `${paraNumero(c.percentual)}%` }}
                  transition={{ duration: 0.6, ease: "easeOut" }}
                />
              </div>
            </article>
          );
        })}
      </div>

      {dados.derivado.diferenca_absoluta !== null && (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-800 pt-3">
          <Origem tipo="calculo" />
          <span className="text-sm text-slate-400">
            Diferença:{" "}
            <strong className="font-mono tabular-nums text-slate-200">
              {inteiro(dados.derivado.diferenca_absoluta)}
            </strong>{" "}
            votos
            {dados.derivado.diferenca_percentual && (
              <>
                {" "}
                ({percentual(dados.derivado.diferenca_percentual)} p.p.)
              </>
            )}
          </span>
        </div>
      )}

      {demais.length > 0 && (
        <details className="mt-4 border-t border-slate-800 pt-3">
          <summary className="cursor-pointer text-xs text-slate-500 hover:text-slate-300">
            Demais candidatos ({demais.length})
          </summary>
          <ul className="mt-2 space-y-1">
            {demais.map((c) => (
              <li
                key={c.numero}
                className="flex items-baseline justify-between gap-3 text-sm"
              >
                <span className="truncate text-slate-400">
                  {c.nome}{" "}
                  <span className="text-slate-600">
                    {c.partido} · {c.numero}
                  </span>
                </span>
                <span className="shrink-0 font-mono tabular-nums text-slate-400">
                  {percentual(c.percentual)} · {inteiro(c.votos)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
