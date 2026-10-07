"use client";

import { motion } from "framer-motion";
import { corCandidato } from "@/lib/tema";

/**
 * Bandeira do Brasil com saturação governada pela liderança.
 *
 * ATENÇÃO — escolha editorial deliberada, pedida pelo responsável do projeto.
 *
 * Esta peça associa o estado visual do país ao candidato que lidera: colorida
 * quando o 22 está à frente, dessaturada quando o 13 está. Isso é interpretação,
 * não dado, e vai contra o §20 da especificação, que proíbe favorecer
 * visualmente um candidato. Fica isolada aqui, fora do placar e do mapa, e
 * rotulada como `analise` em vez de `oficial`, para que nenhum número do TSE
 * apareça contaminado por ela.
 *
 * Para torná-la neutra sem perder o efeito, basta trocar `liderNumero` por
 * `percentualTotalizado` na chamada: a bandeira ganharia cor conforme a
 * apuração avança, o que é factual.
 */
export function BandeiraBrasil({
  liderNumero,
  margemPontos,
}: {
  /** Número do candidato à frente no agregado nacional. */
  liderNumero: string | null;
  /** Margem do líder, em pontos percentuais, usada como intensidade. */
  margemPontos: number;
}) {
  // 22 à frente -> satura; 13 à frente -> dessatura. Empate -> meio-termo.
  const intensidade = Math.min(Math.max(margemPontos, 0), 12) / 12;
  const saturacao =
    liderNumero === "22" ? 0.25 + intensidade * 0.75 : 0.25 - intensidade * 0.25;

  const cor = corCandidato(liderNumero);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-2">
      <motion.svg
        viewBox="0 0 1000 700"
        className="w-full max-w-[220px]"
        animate={{ filter: `saturate(${saturacao})` }}
        transition={{ duration: 1.1, ease: "easeInOut" }}
        role="img"
        aria-label="Bandeira do Brasil com saturação proporcional à liderança"
      >
        <rect width="1000" height="700" fill="#009739" />
        <path d="M500 70 L930 350 L500 630 L70 350 Z" fill="#ffdf00" />
        <circle cx="500" cy="350" r="154" fill="#002776" />
        <path
          d="M346 350a154 154 0 0 1 308 0"
          fill="none"
          stroke="#ffffff"
          strokeWidth="0"
        />
        <path
          d="M360 404 a 320 320 0 0 1 300 -38 l0 26 a 300 300 0 0 0 -292 36 z"
          fill="#ffffff"
        />
        {/* Estrelas: representação simplificada, posição ilustrativa. */}
        {[
          [470, 300], [530, 318], [500, 262], [445, 348], [560, 286],
          [512, 392], [575, 356], [432, 290], [490, 340], [548, 410],
        ].map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r={i % 3 === 0 ? 7 : 4.5} fill="#ffffff" />
        ))}
      </motion.svg>

      <div className="w-full text-center">
        <p className="text-[9px] tracking-[0.16em] text-[var(--texto-fraco)]">
          ÍNDICE VISUAL DE LIDERANÇA
        </p>
        <p
          className="mt-0.5 font-mono text-sm font-semibold"
          style={{ color: cor.forte }}
        >
          {liderNumero ?? "—"}
          <span className="ml-1 text-[11px] text-[var(--texto-fraco)]">
            {margemPontos > 0 ? `+${margemPontos.toFixed(2)} p.p.` : "—"}
          </span>
        </p>
        <p className="mt-1 text-[9px] leading-tight text-[var(--texto-fraco)]">
          Representação interpretativa. Não é resultado oficial.
        </p>
      </div>
    </div>
  );
}
