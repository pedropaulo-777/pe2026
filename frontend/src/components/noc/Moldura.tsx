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
  raios = true,
  className = "",
  corpoClassName = "",
  altura,
  fundo,
  children,
}: {
  titulo: string;
  origem?: TipoOrigem;
  acoes?: ReactNode;
  /**
   * Camada de fundo do painel inteiro, cabeçalho incluído.
   *
   * Entra antes de tudo e sem eventos de ponteiro, de modo que o selo de
   * origem e o título continuam por cima. Serve para marcar o painel como um
   * todo — o que `corpoClassName` não alcança, porque o corpo começa abaixo
   * do cabeçalho.
   */
  fundo?: ReactNode;
  varredura?: boolean;
  /** Pulsos de dados percorrendo a borda. Decorativos. */
  raios?: boolean;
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
      {fundo && (
        <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
          {fundo}
        </div>
      )}

      {raios && <RaiosDeBorda semente={titulo} />}

      <header className="relative flex shrink-0 items-center justify-between gap-2 border-b border-[var(--borda)] px-3 py-1.5">
        <h2 className="flex items-center gap-2 text-[10px] font-semibold tracking-[0.18em] text-[var(--azul-claro)]">
          <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--amarelo)]" />
          {titulo}
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          {acoes}
          {origem && <Origem tipo={origem} />}
        </div>
      </header>

      <div className={`relative min-h-0 flex-1 ${corpoClassName}`}>{children}</div>
    </section>
  );
}

/**
 * Pulso de dados correndo pela borda do painel.
 *
 * Um único traço, em azul, discreto. A versão anterior tinha um segundo traço
 * amarelo em sentido contrário e os dois juntos competiam com o conteúdo.
 *
 * Dois painéis vizinhos recebem atrasos distintos — derivados do título, para
 * serem estáveis entre renderizações — de modo que não pulsem em uníssono.
 *
 * É decoração: não representa dado nenhum, fica sob `aria-hidden` e não recebe
 * eventos de ponteiro.
 */
function RaiosDeBorda({ semente }: { semente: string }) {
  let h = 0;
  for (let i = 0; i < semente.length; i++) h = (h * 31 + semente.charCodeAt(i)) % 600;
  const atraso = -(h / 100);

  return (
    <svg
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
      aria-hidden
      preserveAspectRatio="none"
    >
      <rect
        x="0.5"
        y="0.5"
        width="calc(100% - 1px)"
        height="calc(100% - 1px)"
        fill="none"
        stroke="var(--azul)"
        strokeWidth="1.2"
        className="raio-borda"
        style={{ animationDelay: `${atraso}s`, opacity: 0.38 }}
      />
    </svg>
  );
}
