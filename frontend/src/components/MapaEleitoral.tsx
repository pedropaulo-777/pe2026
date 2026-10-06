"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { api, type ResumoUf } from "@/lib/api";
import { corDoCandidato, inteiro, percentual } from "@/lib/format";
import { MapaBrasil2D } from "./MapaBrasil2D";
import type { Geo } from "./mapa-tipos";
import { Origem } from "./Origem";

// Three.js não renderiza no servidor; o 3D entra só no cliente.
const MapaBrasil3D = dynamic(
  () => import("./MapaBrasil3D").then((m) => m.MapaBrasil3D),
  {
    ssr: false,
    loading: () => (
      <p className="py-32 text-center text-sm text-slate-600">
        Preparando visualização 3D…
      </p>
    ),
  },
);

type Modo = "2d" | "3d";

/**
 * Mapa eleitoral com as duas visualizações.
 *
 * O 2D é o padrão. O CLAUDE.md trata a visualização tridimensional como
 * complementar e exige alternativa 2D, tabela ou KPI — aqui existem as três: o
 * mapa plano, a tabela logo abaixo na página, e os KPIs no bloco de
 * totalização.
 *
 * Busca de dados, legenda e painel de detalhe são compartilhados: trocar de
 * visualização não refaz requisição nem muda o significado das cores.
 */
export function MapaEleitoral({ gatilho }: { gatilho: number }) {
  const [modo, setModo] = useState<Modo>("2d");
  const [geo, setGeo] = useState<Geo | null>(null);
  const [ufs, setUfs] = useState<ResumoUf[]>([]);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);

  useEffect(() => {
    fetch("/geo/br-uf.json")
      .then((r) => r.json())
      .then(setGeo)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    api
      .ufs()
      .then(setUfs)
      .catch(() => undefined);
  }, [gatilho]);

  const porUf = useMemo(
    () => new Map(ufs.map((u) => [u.uf.toUpperCase(), u])),
    [ufs],
  );

  const numeros = useMemo(
    () => [...new Set(ufs.map((u) => u.lider_numero).filter(Boolean))] as string[],
    [ufs],
  );

  const alternar = (sigla: string) =>
    setSelecionada((atual) => (atual === sigla ? null : sigla));

  const realcada = sobre ?? selecionada;
  const detalhe = selecionada ? porUf.get(selecionada) : null;

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-300">
          MAPA POR UNIDADE DA FEDERAÇÃO
        </h2>
        <div className="flex items-center gap-2">
          <div
            className="flex overflow-hidden rounded border border-slate-700 text-[11px]"
            role="group"
            aria-label="Modo de visualização do mapa"
          >
            {(["2d", "3d"] as Modo[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModo(m)}
                aria-pressed={modo === m}
                className={`px-2.5 py-1 font-semibold tracking-wider transition-colors ${
                  modo === m
                    ? "bg-slate-700 text-slate-100"
                    : "bg-transparent text-slate-500 hover:text-slate-300"
                }`}
              >
                {m.toUpperCase()}
              </button>
            ))}
          </div>
          <Origem tipo="oficial" />
        </div>
      </header>

      {!geo ? (
        <p className="py-32 text-center text-sm text-slate-600">
          Carregando malha territorial…
        </p>
      ) : modo === "2d" ? (
        <MapaBrasil2D
          geo={geo}
          ufs={porUf}
          selecionada={selecionada}
          realcada={realcada}
          onSelecionar={alternar}
          onSobre={setSobre}
        />
      ) : (
        <MapaBrasil3D
          geo={geo}
          ufs={porUf}
          selecionada={selecionada}
          onSelecionar={alternar}
        />
      )}

      {/* Legenda. Intensidade sem legenda é gráfico que mente. */}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-800 pt-3 text-xs">
        <span className="text-slate-500">Cor: candidato à frente</span>
        {numeros.map((n) => {
          const exemplo = ufs.find((u) => u.lider_numero === n);
          return (
            <span key={n} className="flex items-center gap-1.5 text-slate-400">
              <span
                className="inline-block h-3 w-3 rounded-sm"
                style={{ backgroundColor: corDoCandidato(n, numeros) }}
              />
              {exemplo?.lider_nome?.split(" ").slice(0, 2).join(" ")} ({n})
            </span>
          );
        })}
        <span className="flex items-center gap-1.5 text-slate-500">
          {modo === "2d" ? "Intensidade" : "Altura"}: margem para o 2º
          {modo === "2d" ? (
            <span className="inline-flex h-3 w-16 overflow-hidden rounded-sm">
              {[0.35, 0.5, 0.67, 0.84, 1].map((o) => (
                <span
                  key={o}
                  className="h-full flex-1 bg-slate-400"
                  style={{ opacity: o }}
                />
              ))}
            </span>
          ) : (
            <span className="inline-flex h-4 w-16 items-end gap-px">
              {[0.2, 0.4, 0.6, 0.8, 1].map((h) => (
                <span
                  key={h}
                  className="flex-1 bg-slate-400"
                  style={{ height: `${h * 100}%` }}
                />
              ))}
            </span>
          )}
          <span className="text-slate-600">0 → 40 p.p.</span>
        </span>
      </div>

      {detalhe && (
        <div className="mt-3 rounded border border-slate-800 bg-slate-950/60 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-mono text-sm font-semibold text-slate-200">
              {detalhe.uf.toUpperCase()}
            </h3>
            <span className="text-xs text-slate-500">
              {percentual(detalhe.percentual_totalizado)} totalizado
              {detalhe.final && " · final"}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-300">
            {detalhe.lider_nome}{" "}
            <span className="text-slate-500">{detalhe.lider_partido}</span> ·{" "}
            <span className="font-mono tabular-nums">
              {inteiro(detalhe.lider_votos)}
            </span>{" "}
            <span className="font-mono tabular-nums text-slate-400">
              ({percentual(detalhe.lider_percentual)})
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Diferença para o segundo:{" "}
            <span className="font-mono tabular-nums">
              {inteiro(detalhe.diferenca_para_segundo)}
            </span>{" "}
            votos — <span className="text-slate-600">cálculo nosso</span>
          </p>
        </div>
      )}

      <p className="mt-3 text-[11px] text-slate-600">
        Malha territorial: IBGE. Clique num estado para fixar o detalhe
        {modo === "3d" && "; arraste para girar e use a roda para aproximar"}. A
        tabela abaixo traz os mesmos números sem depender do mapa.
      </p>
    </section>
  );
}
