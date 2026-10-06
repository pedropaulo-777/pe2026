"use client";

import { motion } from "framer-motion";
import type { ResultadoAbrangencia } from "@/lib/api";
import { dataHora, inteiro, paraNumero, percentual } from "@/lib/format";
import { Origem } from "./Origem";

function Kpi({
  rotulo,
  valor,
  detalhe,
}: {
  rotulo: string;
  valor: string;
  detalhe?: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-wider text-slate-500">
        {rotulo}
      </dt>
      <dd className="truncate font-mono text-lg tabular-nums text-slate-100">
        {valor}
      </dd>
      {detalhe && <p className="text-xs text-slate-500">{detalhe}</p>}
    </div>
  );
}

export function Totalizacao({ dados }: { dados: ResultadoAbrangencia }) {
  const pct = paraNumero(dados.secoes.percentual);

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-300">
          TOTALIZAÇÃO
        </h2>
        <div className="flex items-center gap-2">
          {dados.final && (
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-slate-300">
              TOTALIZAÇÃO FINAL
            </span>
          )}
          <Origem tipo="oficial" />
        </div>
      </header>

      <div className="flex items-baseline gap-3">
        <span className="font-mono text-3xl font-semibold tabular-nums text-slate-50">
          {percentual(dados.secoes.percentual)}
        </span>
        <span className="text-xs text-slate-500">
          {inteiro(dados.secoes.totalizadas)} de {inteiro(dados.secoes.totais)}{" "}
          seções
        </span>
      </div>

      <div className="mt-2 h-2 overflow-hidden rounded bg-slate-800">
        <motion.div
          className="h-full bg-slate-400"
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.6, ease: "easeOut" }}
        />
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        <Kpi rotulo="Válidos" valor={inteiro(dados.votos.validos)} />
        <Kpi rotulo="Brancos" valor={inteiro(dados.votos.brancos)} />
        <Kpi rotulo="Nulos" valor={inteiro(dados.votos.nulos)} />
        <Kpi
          rotulo="Abstenção"
          valor={inteiro(dados.eleitorado.abstencao)}
          detalhe={`de ${inteiro(dados.eleitorado.aptos)} aptos`}
        />
      </dl>

      <p className="mt-4 border-t border-slate-800 pt-3 text-xs text-slate-500">
        Horário da totalização informado pelo TSE:{" "}
        <span className="font-mono tabular-nums text-slate-400">
          {dataHora(dados.totalizado_em)}
        </span>
        <span className="mx-2 text-slate-700">|</span>
        recebido por nós às{" "}
        <span className="font-mono tabular-nums text-slate-400">
          {dataHora(dados.coletado_em)}
        </span>
      </p>

      {dados.inconsistencias && dados.inconsistencias.length > 0 && (
        <div className="mt-3 rounded border border-amber-900 bg-amber-950/40 p-3">
          <p className="text-xs font-semibold text-amber-300">
            Divergência registrada neste snapshot
          </p>
          <ul className="mt-1 list-disc pl-4 text-xs text-amber-200/80">
            {dados.inconsistencias.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-amber-200/60">
            Registro de fato observado. Não indica irregularidade: retrocesso de
            totalização ocorre por retificação, recontagem ou urna com defeito.
          </p>
        </div>
      )}
    </section>
  );
}
