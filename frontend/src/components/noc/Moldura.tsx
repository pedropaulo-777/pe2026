"use client";

import type { ReactNode } from "react";
import { Origem, type TipoOrigem } from "../Origem";

/**
 * Painel emoldurado do dashboard.
 *
 * O selo de origem continua obrigatório: a especificação (§17) exige distinguir
 * dado oficial, cálculo, análise e projeção, e a mudança de estética não
 * dispensa isso.
 */
export function Moldura({
  titulo,
  origem,
  acoes,
  varredura = false,
  className = "",
  corpoClassName = "",
  altura,
  children,
}: {
  titulo: string;
  origem?: TipoOrigem;
  acoes?: ReactNode;
  varredura?: boolean;
  className?: string;
  corpoClassName?: string;
  /**
   * Altura fixa em pixels, aplicada inline.
   *
   * Inline de propósito: o corpo usa `flex-1`, cuja base zero vence qualquer
   * classe de altura na disputa do eixo principal do flex. A altura precisa
   * estar na própria seção e fora do alcance dessa disputa.
   */
  altura?: number;
  children: ReactNode;
}) {
  return (
    <section
      style={altura ? { height: altura, flex: "0 0 auto" } : undefined}
      className={`moldura flex min-h-0 flex-col overflow-hidden ${
        varredura ? "varredura" : ""
      } ${className}`}
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--borda)] px-3 py-1.5">
        <h2 className="flex items-center gap-2 text-[10px] font-semibold tracking-[0.18em] text-[var(--verde-claro)]">
          <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--amarelo)]" />
          {titulo}
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          {acoes}
          {origem && <Origem tipo={origem} />}
        </div>
      </header>
      <div className={`min-h-0 flex-1 ${corpoClassName}`}>{children}</div>
    </section>
  );
}
