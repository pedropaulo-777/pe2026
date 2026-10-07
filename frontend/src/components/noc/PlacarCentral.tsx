"use client";

import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import type { Candidato, ResultadoAbrangencia } from "@/lib/api";
import { inteiro, paraNumero, percentual } from "@/lib/format";
import { corCandidato } from "@/lib/tema";
import { Origem } from "../Origem";

type Foto = { foto?: string };

/**
 * Placar central: 13 à esquerda, 22 à direita, com peso visual idêntico.
 *
 * A posição é fixada pelo número do candidato, não por quem está à frente. Se
 * os lados trocassem durante a apuração, o painel estaria contando uma
 * história em vez de mostrar um número.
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

  const lider =
    (esquerda?.votos ?? 0) >= (direita?.votos ?? 0) ? esquerda : direita;

  return (
    <div className="relative flex h-full items-stretch">
      <Lado
        candidato={esquerda}
        foto={fotos[esquerda?.numero ?? ""]?.foto}
        alinhamento="esquerda"
        lider={lider?.numero === esquerda?.numero}
      />

      <div className="flex w-px shrink-0 flex-col items-center justify-center">
        <div className="h-full w-px bg-gradient-to-b from-transparent via-[var(--verde)] to-transparent" />
      </div>

      <div className="flex w-[108px] shrink-0 flex-col items-center justify-center gap-1 px-1">
        <p className="text-[9px] tracking-[0.18em] text-[var(--texto-fraco)]">
          DIFERENÇA
        </p>
        <Origem tipo="calculo" />
        <p className="text-center font-mono text-lg font-bold leading-none text-[var(--amarelo)]">
          {inteiro(dados.derivado.diferenca_absoluta)}
        </p>
        <p className="font-mono text-[11px] text-[var(--texto-fraco)]">
          {dados.derivado.diferenca_percentual
            ? `${dados.derivado.diferenca_percentual.replace(".", ",")} p.p.`
            : "—"}
        </p>
      </div>

      <div className="flex w-px shrink-0 flex-col items-center justify-center">
        <div className="h-full w-px bg-gradient-to-b from-transparent via-[var(--verde)] to-transparent" />
      </div>

      <Lado
        candidato={direita}
        foto={fotos[direita?.numero ?? ""]?.foto}
        alinhamento="direita"
        lider={lider?.numero === direita?.numero}
      />
    </div>
  );
}

function Lado({
  candidato,
  foto,
  alinhamento,
  lider,
}: {
  candidato: Candidato | undefined;
  foto?: string;
  alinhamento: "esquerda" | "direita";
  lider: boolean;
}) {
  if (!candidato) return <div className="flex-1" />;

  const cor = corCandidato(candidato.numero);
  const aDireita = alinhamento === "direita";
  const pct = paraNumero(candidato.percentual);

  return (
    <div
      className={`flex min-w-0 flex-1 items-center gap-3 px-3 ${
        aDireita ? "flex-row-reverse text-right" : "text-left"
      }`}
    >
      <div
        className="relative h-[82px] w-[66px] shrink-0 overflow-hidden rounded-sm"
        style={{ border: `1px solid ${cor.cor}`, boxShadow: `0 0 14px ${cor.fraca}` }}
      >
        {foto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={foto}
            alt={candidato.nome}
            className="h-full w-full object-cover"
            style={{ filter: lider ? "none" : "grayscale(0.35) brightness(0.86)" }}
          />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center font-mono text-xl"
            style={{ background: cor.fraca, color: cor.forte }}
          >
            {candidato.numero}
          </div>
        )}
        <span
          className="absolute bottom-0 left-0 right-0 text-center font-mono text-[10px] font-bold"
          style={{ background: cor.cor, color: "#fff" }}
        >
          {candidato.numero}
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <div
          className={`flex items-center gap-1.5 ${aDireita ? "justify-end" : ""}`}
        >
          <span
            className="truncate text-[11px] font-semibold tracking-wide"
            style={{ color: cor.forte }}
          >
            {candidato.nome}
          </span>
          <span
            className="shrink-0 rounded-sm px-1 py-px font-mono text-[9px] font-bold"
            style={{ background: cor.cor, color: "#fff" }}
          >
            {candidato.partido}
          </span>
        </div>

        <p
          className="font-mono text-[42px] font-bold leading-none tracking-tight"
          style={{ color: cor.forte, textShadow: `0 0 24px ${cor.fraca}` }}
        >
          {percentual(candidato.percentual)}
        </p>

        <p className="font-mono text-xs text-[var(--texto-fraco)]">
          {inteiro(candidato.votos)} votos
        </p>

        <div
          className={`mt-1.5 h-[6px] overflow-hidden rounded-sm bg-[#0c140f] ${
            aDireita ? "flex justify-end" : ""
          }`}
        >
          <motion.div
            className="h-full"
            style={{ backgroundColor: cor.cor, boxShadow: `0 0 10px ${cor.cor}` }}
            initial={{ width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.7, ease: "easeOut" }}
          />
        </div>
      </div>
    </div>
  );
}
