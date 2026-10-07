"use client";

import { useEffect, useRef, useState } from "react";
import type { ResumoUf, StatusColeta } from "@/lib/api";
import { horario, inteiro } from "@/lib/format";
import { corCandidato } from "@/lib/tema";

type Evento = {
  id: number;
  hora: string;
  uf: string | null;
  texto: string;
  cor: string;
};

/**
 * Fluxo de eventos da coleta.
 *
 * Só registra fato observado: snapshot gravado, UF com voto novo, desfecho da
 * última janela de coleta. Nada aqui interpreta ou classifica comportamento —
 * isso é da camada de análise, que ainda não existe.
 */
export function Telemetria({
  status,
  ufs,
  snapshotId,
}: {
  status: StatusColeta | null;
  ufs: Map<string, ResumoUf>;
  snapshotId: number | null;
}) {
  const [eventos, setEventos] = useState<Evento[]>([]);
  const anterior = useRef<Map<string, number>>(new Map());
  const ultimoSnapshot = useRef<number | null>(null);
  const seq = useRef(0);
  const fim = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const novos: Evento[] = [];
    const agora = new Date().toISOString();

    if (snapshotId !== null && snapshotId !== ultimoSnapshot.current) {
      ultimoSnapshot.current = snapshotId;
      novos.push({
        id: ++seq.current,
        hora: horario(agora),
        uf: null,
        texto: `snapshot ${snapshotId} gravado`,
        cor: "var(--amarelo)",
      });
    }

    for (const [sigla, u] of ufs) {
      const antes = anterior.current.get(sigla);
      if (antes !== undefined && u.votos_validos > antes) {
        novos.push({
          id: ++seq.current,
          hora: horario(u.totalizado_em ?? agora),
          uf: sigla,
          texto: `+${inteiro(u.votos_validos - antes)} votos válidos`,
          cor: corCandidato(u.lider_numero).forte,
        });
      }
      anterior.current.set(sigla, u.votos_validos);
    }

    if (novos.length) setEventos((e) => [...e, ...novos].slice(-120));
  }, [ufs, snapshotId]);

  useEffect(() => {
    fim.current?.scrollIntoView({ block: "end" });
  }, [eventos]);

  const desfechos = status?.desfechos_ultima_hora ?? {};

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap gap-x-3 gap-y-1 border-b border-[var(--borda)] px-2 py-1 text-[10px]">
        {Object.entries(desfechos).map(([k, v]) => (
          <span key={k} className="text-[var(--texto-fraco)]">
            {k}{" "}
            <span className="font-mono text-[var(--verde-claro)]">{inteiro(v)}</span>
          </span>
        ))}
        {Object.keys(desfechos).length === 0 && (
          <span className="text-[var(--texto-fraco)]">sem coleta na última hora</span>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1 font-mono text-[10px] leading-relaxed">
        {eventos.length === 0 ? (
          <p className="py-4 text-center text-[var(--texto-fraco)]">
            aguardando movimento na apuração…
          </p>
        ) : (
          eventos.map((e) => (
            <div key={e.id} className="entra flex gap-2">
              <span className="shrink-0 text-[var(--texto-fraco)]">{e.hora}</span>
              {e.uf && (
                <span
                  className="w-5 shrink-0 font-bold"
                  style={{ color: e.cor }}
                >
                  {e.uf}
                </span>
              )}
              <span className="truncate text-[var(--texto)]">{e.texto}</span>
            </div>
          ))
        )}
        <div ref={fim} />
      </div>
    </div>
  );
}
