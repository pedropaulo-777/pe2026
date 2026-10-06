"use client";

import { Evolucao } from "@/components/Evolucao";
import { MapaEleitoral } from "@/components/MapaEleitoral";
import { Placar } from "@/components/Placar";
import { StatusBar } from "@/components/StatusBar";
import { TabelaUfs } from "@/components/TabelaUfs";
import { Totalizacao } from "@/components/Totalizacao";
import { useNacional } from "@/hooks/useNacional";

export default function Painel() {
  const { resultado, status, conectado, erro } = useNacional();

  return (
    <main className="mx-auto max-w-5xl space-y-4 px-4 py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Painel Eleitoral
          </h1>
          <p className="text-xs text-slate-500">
            Dados oficiais do Tribunal Superior Eleitoral
          </p>
        </div>
        {resultado && (
          <p className="text-xs text-slate-500">
            Eleição{" "}
            <span className="font-mono text-slate-400">{resultado.eleicao}</span>{" "}
            · {resultado.turno}º turno · snapshot{" "}
            <span className="font-mono text-slate-400">
              {resultado.snapshot_id}
            </span>
          </p>
        )}
      </header>

      <StatusBar status={status} conectado={conectado} />

      {erro && (
        <div className="rounded border border-rose-900 bg-rose-950/40 p-3 text-sm text-rose-300">
          Falha ao consultar a API: {erro}
        </div>
      )}

      {!resultado ? (
        <p className="py-16 text-center text-sm text-slate-600">
          Carregando dados da apuração…
        </p>
      ) : (
        <>
          <Placar dados={resultado} />
          <Totalizacao dados={resultado} />
          <Evolucao gatilho={resultado.snapshot_id} />
          <MapaEleitoral gatilho={resultado.snapshot_id} />
          <TabelaUfs gatilho={resultado.snapshot_id} />
        </>
      )}

      <footer className="border-t border-slate-800 pt-4 text-[11px] leading-relaxed text-slate-600">
        <p>
          Os números identificados como <strong>dado oficial</strong> são
          recebidos diretamente do TSE e preservados sem transformação. Os
          marcados como <strong>cálculo</strong> são derivados por aritmética a
          partir deles.
        </p>
        <p className="mt-1">
          Este painel não exibe projeções nem estimativas de resultado. Análise
          estatística, quando houver, fica em área separada e não altera o
          resultado oficial.
        </p>
      </footer>
    </main>
  );
}
