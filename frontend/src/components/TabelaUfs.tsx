"use client";

import { useEffect, useState } from "react";
import { api, type ResumoUf } from "@/lib/api";
import { inteiro, paraNumero, percentual } from "@/lib/format";
import { Origem } from "./Origem";

/**
 * Resultado por unidade da federação.
 *
 * É a alternativa 2D/tabela exigida pelo CLAUDE.md para o mapa: a visualização
 * geográfica é complementar, nunca o único caminho para o dado.
 */
export function TabelaUfs({ gatilho }: { gatilho: number }) {
  const [ufs, setUfs] = useState<ResumoUf[]>([]);

  useEffect(() => {
    api
      .ufs()
      .then(setUfs)
      .catch(() => undefined);
  }, [gatilho]);

  if (ufs.length === 0) {
    return null;
  }

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-300">
          POR UNIDADE DA FEDERAÇÃO{" "}
          <span className="font-normal text-slate-500">({ufs.length})</span>
        </h2>
        <Origem tipo="oficial" />
      </header>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-800 text-left text-[11px] uppercase tracking-wider text-slate-500">
              <th className="py-2 pr-3 font-medium">UF</th>
              <th className="py-2 pr-3 font-medium">Totalizado</th>
              <th className="py-2 pr-3 font-medium">Líder</th>
              <th className="py-2 pr-3 text-right font-medium">Votos</th>
              <th className="py-2 pr-3 text-right font-medium">%</th>
              <th className="py-2 text-right font-medium">
                Diferença <span className="normal-case text-slate-600">(cálculo)</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {ufs.map((u) => (
              <tr
                key={u.uf}
                className="border-b border-slate-900 last:border-0 hover:bg-slate-800/40"
              >
                <td className="py-1.5 pr-3 font-mono font-medium uppercase text-slate-200">
                  {u.uf}
                </td>
                <td className="py-1.5 pr-3">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-14 overflow-hidden rounded bg-slate-800">
                      <div
                        className="h-full bg-slate-500"
                        style={{
                          width: `${paraNumero(u.percentual_totalizado)}%`,
                        }}
                      />
                    </div>
                    <span className="font-mono text-xs tabular-nums text-slate-400">
                      {percentual(u.percentual_totalizado)}
                    </span>
                  </div>
                </td>
                <td className="py-1.5 pr-3 text-slate-300">
                  <span className="truncate">{u.lider_nome ?? "—"}</span>{" "}
                  <span className="text-xs text-slate-600">{u.lider_partido}</span>
                </td>
                <td className="py-1.5 pr-3 text-right font-mono tabular-nums text-slate-400">
                  {inteiro(u.lider_votos)}
                </td>
                <td className="py-1.5 pr-3 text-right font-mono tabular-nums text-slate-400">
                  {percentual(u.lider_percentual)}
                </td>
                <td className="py-1.5 text-right font-mono tabular-nums text-slate-500">
                  {inteiro(u.diferenca_para_segundo)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
