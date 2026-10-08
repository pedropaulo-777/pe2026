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
 *
 * A faixa branca arqueia com o meio ABAIXO das pontas, como na bandeira real.
 * A versão anterior tinha a curva invertida e o conjunto parecia de cabeça
 * para baixo.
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
  const intensidade = Math.min(Math.max(margemPontos, 0), 12) / 12;
  const saturacao =
    liderNumero === "22" ? 0.25 + intensidade * 0.75 : 0.25 - intensidade * 0.25;

  const cor = corCandidato(liderNumero);

  // Estrelas em posições fixas dentro do globo, para não dançarem a cada
  // renderização. Representação estilizada, não o mapa celeste real.
  const estrelas: [number, number, number][] = [
    [470, 300, 7], [532, 320, 5], [500, 258, 6], [444, 352, 4.5],
    [562, 288, 5], [512, 396, 4], [578, 358, 4.5], [430, 292, 5.5],
    [492, 338, 4], [548, 414, 4], [466, 400, 3.5], [520, 276, 3.5],
  ];

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-2">
      <motion.svg
        viewBox="0 0 1000 700"
        className="w-full max-w-[230px]"
        animate={{ filter: `saturate(${saturacao})` }}
        transition={{ duration: 1.1, ease: "easeInOut" }}
        role="img"
        aria-label="Bandeira do Brasil com saturação proporcional à liderança"
      >
        <defs>
          <clipPath id="globo">
            <circle cx="500" cy="350" r="154" />
          </clipPath>
        </defs>

        <rect width="1000" height="700" fill="#009739" />
        <path d="M500 70 L930 350 L500 630 L70 350 Z" fill="#ffdf00" />
        <circle cx="500" cy="350" r="154" fill="#002776" />

        <g clipPath="url(#globo)">
          {estrelas.map(([cx, cy, r], i) => (
            <circle key={i} cx={cx} cy={cy} r={r} fill="#ffffff" />
          ))}

          {/* Faixa: arco com o meio mais baixo que as pontas. */}
          <path
            d="M330 318 Q500 452 670 318 L670 290 Q500 424 330 290 Z"
            fill="#ffffff"
          />
        </g>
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
