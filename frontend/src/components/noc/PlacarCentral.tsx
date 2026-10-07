"use client";

import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import type { Candidato, ResultadoAbrangencia } from "@/lib/api";
import { inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { Origem } from "../Origem";

type Foto = { foto?: string };

/**
 * Placar central: 13 à esquerda, 22 à direita, com peso visual idêntico.
 *
 * A posição é fixada pelo número do candidato, não por quem está à frente. Se
 * os lados trocassem durante a apuração, o painel estaria contando uma
 * história em vez de mostrar um número.
 *
 * O cabo de guerra no centro é CÁLCULO, não dado do TSE: o divisor fica na
 * proporção entre os dois primeiros colocados, ignorando os demais candidatos
 * e os votos brancos e nulos. Os percentuais ao lado dele, esses sim, são os
 * publicados pelo TSE sobre o total de votos válidos. São duas bases
 * diferentes de propósito, e por isso o selo fica sobre a barra.
 */
export function PlacarCentral({ dados }: { dados: ResultadoAbrangencia }) {
  const [fotos, setFotos] = useState<Record<string, Foto>>({});

  useEffect(() => {
    fetch("/fotos/indice.json")
      .then((r) => r.json())
      .then(setFotos)
      .catch(() => undefined);
  }, []);

  const porNumero = new Map(dados.candidatos.map((c) => [c.numero, c]));
  const esquerda = porNumero.get("13") ?? dados.candidatos[1];
  const direita = porNumero.get("22") ?? dados.candidatos[0];

  const vE = esquerda?.votos ?? 0;
  const vD = direita?.votos ?? 0;
  const soma = vE + vD;
  const divisor = soma > 0 ? (vE / soma) * 100 : 50;

  const corE = corCandidato(esquerda?.numero);
  const corD = corCandidato(direita?.numero);

  return (
    <div className="flex h-full items-center gap-3 px-3">
      <Identidade
        candidato={esquerda}
        foto={fotos[esquerda?.numero ?? ""]?.foto}
        lado="esquerda"
      />

      {/* ── Cabo de guerra ──────────────────────────────────────── */}
      <div className="flex w-[46%] shrink-0 items-center gap-3">
        <p
          className="shrink-0 font-mono text-[40px] font-bold leading-none tracking-tight"
          style={{ color: corE.forte, textShadow: `0 0 26px ${corE.fraca}` }}
        >
          {percentual(esquerda?.percentual)}
        </p>

        <div className="min-w-0 flex-1">
          <div className="relative h-[22px] overflow-hidden rounded-sm bg-[#0a0f0c] ring-1 ring-[var(--borda)]">
            <motion.div
              className="absolute inset-y-0 left-0"
              style={{
                backgroundColor: corE.cor,
                boxShadow: `inset -14px 0 22px -10px ${corE.forte}`,
              }}
              animate={{ width: `${divisor}%` }}
              transition={{ type: "spring", stiffness: 60, damping: 18 }}
            />
            <motion.div
              className="absolute inset-y-0 right-0"
              style={{
                backgroundColor: corD.cor,
                boxShadow: `inset 14px 0 22px -10px ${corD.forte}`,
              }}
              animate={{ width: `${100 - divisor}%` }}
              transition={{ type: "spring", stiffness: 60, damping: 18 }}
            />

            {/* Marca do empate. Sem ela não dá para ler quem puxa a corda. */}
            <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[var(--amarelo)] opacity-70" />

            {/* Nó da corda. */}
            <motion.div
              className="absolute top-1/2 h-[26px] w-[3px] -translate-x-1/2 -translate-y-1/2 bg-[var(--amarelo)]"
              style={{ boxShadow: "0 0 10px var(--amarelo)" }}
              animate={{ left: `${divisor}%` }}
              transition={{ type: "spring", stiffness: 60, damping: 18 }}
            />
          </div>

          <div className="mt-1 flex items-center justify-center gap-2">
            <Origem tipo="calculo" />
            <span className="font-mono text-[11px] text-[var(--amarelo)]">
              {inteiro(dados.derivado.diferenca_absoluta)}
            </span>
            <span className="text-[10px] text-[var(--texto-fraco)]">
              {dados.derivado.diferenca_percentual
                ? `${dados.derivado.diferenca_percentual.replace(".", ",")} p.p. de diferença`
                : "diferença indisponível"}
            </span>
          </div>
        </div>

        <p
          className="shrink-0 font-mono text-[40px] font-bold leading-none tracking-tight"
          style={{ color: corD.forte, textShadow: `0 0 26px ${corD.fraca}` }}
        >
          {percentual(direita?.percentual)}
        </p>
      </div>

      <Identidade
        candidato={direita}
        foto={fotos[direita?.numero ?? ""]?.foto}
        lado="direita"
      />
    </div>
  );
}

function Identidade({
  candidato,
  foto,
  lado,
}: {
  candidato: Candidato | undefined;
  foto?: string;
  lado: "esquerda" | "direita";
}) {
  if (!candidato) return <div className="flex-1" />;

  const cor = corCandidato(candidato.numero);
  const aDireita = lado === "direita";
  const nome = nomeExibicao(candidato.numero, candidato.nome);

  return (
    <div
      className={`flex min-w-0 flex-1 items-center gap-3 ${
        aDireita ? "flex-row-reverse text-right" : "text-left"
      }`}
    >
      <div
        className="relative h-[108px] w-[86px] shrink-0 overflow-hidden rounded-sm"
        style={{ border: `2px solid ${cor.cor}`, boxShadow: `0 0 20px ${cor.fraca}` }}
      >
        {foto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={foto} alt={nome} className="h-full w-full object-cover" />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center font-mono text-2xl"
            style={{ background: cor.fraca, color: cor.forte }}
          >
            {candidato.numero}
          </div>
        )}
        <span
          className="absolute bottom-0 left-0 right-0 text-center font-mono text-[11px] font-bold"
          style={{ background: cor.cor, color: "#fff" }}
        >
          {candidato.numero}
        </span>
      </div>

      <div className="min-w-0">
        <h3
          className="truncate text-[26px] font-bold leading-none tracking-tight"
          style={{ color: cor.forte }}
        >
          {nome}
        </h3>
        <p
          className={`mt-1.5 flex items-center gap-1.5 ${aDireita ? "justify-end" : ""}`}
        >
          <span
            className="rounded-sm px-1.5 py-px font-mono text-[11px] font-bold"
            style={{ background: cor.cor, color: "#fff" }}
          >
            {candidato.partido}
          </span>
          <span className="font-mono text-[13px] text-[var(--texto)]">
            {inteiro(candidato.votos)}
          </span>
          <span className="text-[11px] text-[var(--texto-fraco)]">votos</span>
        </p>
        {candidato.situacao && (
          <p className="mt-0.5 truncate text-[10px] text-[var(--texto-fraco)]">
            {candidato.situacao}
          </p>
        )}
      </div>
    </div>
  );
}
