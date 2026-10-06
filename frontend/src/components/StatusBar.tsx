"use client";

import { useEffect, useState } from "react";
import type { StatusColeta } from "@/lib/api";
import { dataHora, inteiro } from "@/lib/format";

/**
 * Barra de saúde da coleta.
 *
 * Existe para que a tela nunca deixe o leitor confundir "o TSE não publicou
 * nada novo" com "a coleta parou". Sem isso, uma queda nossa pareceria
 * interrupção da apuração — e, num painel sobre integridade eleitoral, essa
 * ambiguidade é a pior falha possível.
 */
export function StatusBar({
  status,
  conectado,
}: {
  status: StatusColeta | null;
  conectado: boolean;
}) {
  // O relogio so comeca no cliente. Ler Date.now() durante a renderizacao
  // congelaria o valor no prerender, e o Next 16 rejeita isso explicitamente.
  const [agora, setAgora] = useState<number | null>(null);

  useEffect(() => {
    setAgora(Date.now());
    const timer = setInterval(() => setAgora(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  const ultima = status?.ultima_coleta ? new Date(status.ultima_coleta).getTime() : 0;
  const atrasoS = agora && ultima ? Math.round((agora - ultima) / 1000) : null;

  // O limiar vem do intervalo configurado no coletor, não de um número fixo.
  // Com intervalo ocioso de 300s, um limiar de 120s acusaria falha o tempo
  // todo durante operação perfeitamente normal.
  const limiteS = (status?.intervalo_coleta_s ?? 30) * 2.5;
  const coletaSaudavel = atrasoS !== null && atrasoS < limiteS;

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-slate-800 bg-slate-900/60 px-4 py-2 text-xs">
      <span className="flex items-center gap-1.5">
        <span
          className={`inline-block h-2 w-2 rounded-full ${
            coletaSaudavel ? "bg-emerald-500" : "bg-amber-500"
          }`}
          aria-hidden
        />
        <span className="text-slate-400">
          Coleta{" "}
          {coletaSaudavel
            ? "ativa"
            : atrasoS === null
              ? "sem registro"
              : `sem registro há ${atrasoS}s`}
        </span>
      </span>

      <span className="flex items-center gap-1.5">
        <span
          className={`inline-block h-2 w-2 rounded-full ${
            conectado ? "bg-emerald-500" : "bg-slate-600"
          }`}
          aria-hidden
        />
        <span className="text-slate-400">
          Tempo real {conectado ? "conectado" : "reconectando"}
        </span>
      </span>

      <span className="text-slate-500">
        Último dado do TSE:{" "}
        <span className="font-mono tabular-nums text-slate-400">
          {dataHora(status?.ultimo_dado_oficial)}
        </span>
      </span>

      <span className="text-slate-500">
        Snapshots:{" "}
        <span className="font-mono tabular-nums text-slate-400">
          {inteiro(status?.snapshots_total)}
        </span>
      </span>

      {status && Object.keys(status.desfechos_ultima_hora).length > 0 && (
        <span className="text-slate-500">
          Última hora:{" "}
          {Object.entries(status.desfechos_ultima_hora)
            .map(([k, v]) => `${k} ${inteiro(v)}`)
            .join(" · ")}
        </span>
      )}
    </div>
  );
}
