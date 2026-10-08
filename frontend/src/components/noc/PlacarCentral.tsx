"use client";

import { motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import type { Candidato, ResultadoAbrangencia } from "@/lib/api";
import { inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { Origem } from "../Origem";

type Foto = { foto?: string };

/** Quem ganhou mais votos no último bloco, e quanto. */
type Bloco = {
  id: number;
  numero: string;
  lado: "esquerda" | "direita";
  delta: number;
};

/**
 * Placar central: 13 à esquerda, 22 à direita, com peso visual idêntico.
 *
 * A posição é fixada pelo número do candidato, não por quem está à frente. Se
 * os lados trocassem durante a apuração, o painel estaria contando uma
 * história em vez de mostrar um número.
 *
 * O cabo de guerra é CÁLCULO, não dado do TSE: o divisor fica na proporção
 * entre os dois primeiros colocados, ignorando demais candidatos, brancos e
 * nulos. Os percentuais nos cards ao lado, esses sim, são os publicados pelo
 * TSE sobre o total de votos válidos. Bases diferentes de propósito.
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

  // ── Bloco: quem recebeu mais votos desde a leitura anterior ──────────
  //
  // É delta entre snapshots, não número do TSE. E é o resultado de UM bloco:
  // alternar a cada atualização é o comportamento normal de uma apuração, não
  // tendência. Nada aqui afirma crescimento sustentado.
  const anterior = useRef<Map<string, number> | null>(null);
  const seq = useRef(0);
  const [bloco, setBloco] = useState<Bloco | null>(null);

  useEffect(() => {
    const atual = new Map<string, number>();
    if (esquerda) atual.set(esquerda.numero, esquerda.votos);
    if (direita) atual.set(direita.numero, direita.votos);

    const antes = anterior.current;
    anterior.current = atual;
    // Na primeira leitura não existe bloco: o total acumulado não é ganho.
    if (!antes) return;

    const dE = esquerda ? esquerda.votos - (antes.get(esquerda.numero) ?? esquerda.votos) : 0;
    const dD = direita ? direita.votos - (antes.get(direita.numero) ?? direita.votos) : 0;
    if (dE <= 0 && dD <= 0) return;

    const ganhouEsquerda = dE > dD;
    const vencedor = ganhouEsquerda ? esquerda : direita;
    if (!vencedor) return;

    setBloco({
      id: ++seq.current,
      numero: vencedor.numero,
      lado: ganhouEsquerda ? "esquerda" : "direita",
      delta: Math.max(dE, dD),
    });
  }, [dados.snapshot_id, esquerda, direita]);

  const corBloco = corCandidato(bloco?.numero);

  return (
    <div className="flex h-full items-center gap-3 px-3">
      <Identidade
        candidato={esquerda}
        foto={fotos[esquerda?.numero ?? ""]?.foto}
        lado="esquerda"
      />

      {/* ── Cabo de guerra ──────────────────────────────────────── */}
      <div className="flex w-[45%] shrink-0 items-center gap-3">
        <CardPercentual candidato={esquerda} cor={corE} />

        <div className="min-w-0 flex-1">
          <div className="relative h-[34px] overflow-hidden rounded-sm bg-[#05090d] ring-1 ring-[var(--borda)]">
            <motion.div
              className="absolute inset-y-0 left-0"
              style={{
                backgroundColor: corE.cor,
                boxShadow: `inset -16px 0 26px -12px ${corE.forte}`,
              }}
              animate={{ width: `${divisor}%` }}
              transition={{ type: "spring", stiffness: 60, damping: 18 }}
            />
            <motion.div
              className="absolute inset-y-0 right-0"
              style={{
                backgroundColor: corD.cor,
                boxShadow: `inset 16px 0 26px -12px ${corD.forte}`,
              }}
              animate={{ width: `${100 - divisor}%` }}
              transition={{ type: "spring", stiffness: 60, damping: 18 }}
            />

            {/* Totais absolutos dentro da barra, nas extremidades. */}
            <span className="pointer-events-none absolute inset-y-0 left-2 flex items-center font-mono text-[14px] font-bold text-white/95 drop-shadow-[0_1px_3px_rgba(0,0,0,.9)]">
              {inteiro(vE)}
            </span>
            <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center font-mono text-[14px] font-bold text-white/95 drop-shadow-[0_1px_3px_rgba(0,0,0,.9)]">
              {inteiro(vD)}
            </span>

            {/* Marca do empate. */}
            <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[var(--amarelo)] opacity-50" />

            {/* Halo permanente na divisão: deixa o ponto de corte legível
                mesmo entre atualizações. */}
            <motion.div
              className="pointer-events-none absolute top-1/2 h-full w-[26px] -translate-x-1/2 -translate-y-1/2"
              style={{
                background:
                  "radial-gradient(ellipse at center, rgba(255,255,255,.55), transparent 70%)",
              }}
              animate={{ left: `${divisor}%` }}
              transition={{ type: "spring", stiffness: 60, damping: 18 }}
            />

            {/* Nó da corda. */}
            <motion.div
              className="absolute top-1/2 h-[38px] w-[3px] -translate-x-1/2 -translate-y-1/2 bg-[var(--amarelo)]"
              style={{ boxShadow: "0 0 12px var(--amarelo)" }}
              animate={{ left: `${divisor}%` }}
              transition={{ type: "spring", stiffness: 60, damping: 18 }}
            />

            {/* Fulgor do bloco: estouro de luz na divisão, na cor de quem
                puxou. É o sinal mais visível da chegada de votos. */}
            {bloco && (
              <motion.div
                key={`fulgor-${bloco.id}`}
                className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{
                  left: `${divisor}%`,
                  background: `radial-gradient(circle, ${corBloco.forte} 0%, transparent 68%)`,
                }}
                initial={{ width: 10, height: 10, opacity: 1 }}
                animate={{ width: 150, height: 90, opacity: 0 }}
                transition={{ duration: 1.1, ease: "easeOut" }}
              />
            )}
            {bloco && (
              <motion.div
                key={`traco-${bloco.id}`}
                className="pointer-events-none absolute top-1/2 h-[42px] w-[6px] -translate-x-1/2 -translate-y-1/2"
                style={{
                  left: `${divisor}%`,
                  background: "#ffffff",
                  boxShadow: `0 0 26px 8px ${corBloco.forte}`,
                }}
                initial={{ opacity: 1, scaleY: 1.3 }}
                animate={{ opacity: 0, scaleY: 1 }}
                transition={{ duration: 0.85, ease: "easeOut" }}
              />
            )}
          </div>

          <div className="mt-1.5 flex items-center justify-center gap-2">
            <Origem tipo="calculo" />
            <span className="font-mono text-[11px] text-[var(--amarelo)]">
              {inteiro(dados.derivado.diferenca_absoluta)}
            </span>
            <span className="text-[10px] text-[var(--texto-fraco)]">
              {dados.derivado.diferenca_percentual
                ? `${dados.derivado.diferenca_percentual.replace(".", ",")} p.p. de diferença`
                : "diferença indisponível"}
            </span>

            {bloco && (
              <motion.span
                key={`rot-${bloco.id}`}
                className="flex shrink-0 items-center gap-1 font-mono text-[11px] font-bold"
                style={{ color: corBloco.forte }}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: [0, 1, 1, 0], y: 0 }}
                transition={{ duration: 3.2, times: [0, 0.12, 0.75, 1] }}
              >
                <span>{bloco.lado === "esquerda" ? "◀" : "▶"}</span>
                {bloco.numero} +{inteiro(bloco.delta)}
                <span className="font-normal text-[var(--texto-fraco)]">
                  no bloco
                </span>
              </motion.span>
            )}
          </div>
        </div>

        <CardPercentual candidato={direita} cor={corD} />
      </div>

      <Identidade
        candidato={direita}
        foto={fotos[direita?.numero ?? ""]?.foto}
        lado="direita"
      />
    </div>
  );
}

/** Percentual oficial do TSE, em card próprio. */
function CardPercentual({
  candidato,
  cor,
}: {
  candidato: Candidato | undefined;
  cor: ReturnType<typeof corCandidato>;
}) {
  return (
    <div
      className="shrink-0 rounded-sm px-3 py-2 text-center"
      style={{
        background: "var(--cartao-interno)",
        border: `1px solid ${cor.cor}`,
        boxShadow: `0 0 20px -6px ${cor.cor}, inset 0 0 22px -14px ${cor.forte}`,
      }}
    >
      <p
        className="font-mono text-[46px] font-bold leading-none tracking-tight"
        style={{ color: cor.forte, textShadow: `0 0 30px ${cor.fraca}` }}
      >
        {percentual(candidato?.percentual)}
      </p>
      <p className="mt-0.5 text-[9px] tracking-[0.14em] text-[var(--texto-fraco)]">
        DOS VOTOS VÁLIDOS
      </p>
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
        className="relative h-[182px] w-[146px] shrink-0 overflow-hidden rounded-sm"
        style={{ border: `2px solid ${cor.cor}`, boxShadow: `0 0 34px ${cor.fraca}` }}
      >
        {foto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={foto} alt={nome} className="h-full w-full object-cover" />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center font-mono text-3xl"
            style={{ background: cor.fraca, color: cor.forte }}
          >
            {candidato.numero}
          </div>
        )}
        <span
          className="absolute bottom-0 left-0 right-0 text-center font-mono text-[15px] font-bold"
          style={{ background: cor.cor, color: "#fff" }}
        >
          {candidato.numero}
        </span>
      </div>

      <div className="min-w-0">
        {/* Sem `truncate`: "FLAVIO BOLSONARO" nao cabia na largura que
            sobrou depois de a foto crescer, e o nome saia cortado. */}
        <h3
          className="text-[27px] font-bold leading-[1.05] tracking-tight"
          style={{ color: cor.forte }}
        >
          {nome}
        </h3>

        <p className={`mt-1.5 flex items-center gap-2 ${aDireita ? "justify-end" : ""}`}>
          <span
            className="rounded-sm px-1.5 py-0.5 font-mono text-[12px] font-bold"
            style={{ background: cor.cor, color: "#fff" }}
          >
            {candidato.partido}
          </span>
          {candidato.situacao && (
            <span className="truncate text-[11px] text-[var(--texto-fraco)]">
              {candidato.situacao}
            </span>
          )}
        </p>

        <p
          className={`mt-2 flex items-baseline gap-1.5 ${aDireita ? "justify-end" : ""}`}
        >
          <span className="font-mono text-[30px] font-bold leading-none text-[var(--texto)]">
            {inteiro(candidato.votos)}
          </span>
          <span className="text-[11px] tracking-wider text-[var(--texto-fraco)]">
            VOTOS
          </span>
        </p>
      </div>
    </div>
  );
}
