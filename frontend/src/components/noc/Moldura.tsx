"use client";

import type { ReactNode } from "react";
import { Origem, type TipoOrigem } from "../Origem";

/**
 * Painel emoldurado do dashboard.
 *
 * ## Sobre o selo de origem
 *
 * A especificação (§17) exige distinguir dado oficial, cálculo, análise e
 * projeção. A distinção é mantida pelo que se MARCA, não por marcar tudo: o
 * cabeçalho da página declara a fonte uma vez — "Tribunal Superior Eleitoral ·
 * divulgação oficial" — e dali em diante só as SAÍDAS dessa fonte levam selo.
 * Painel sem selo é número do TSE; painel com selo azul é conta nossa.
 *
 * Repetir "DADO OFICIAL" em cada moldura enfraquecia justamente a distinção
 * que o selo existe para fazer: quando quase tudo tem selo, o selo deixa de
 * ser sinal e vira moldura. O erro que importa evitar é cálculo passar por
 * oficial, e esse continua impossível — cálculo é sempre marcado.
 */
export function Moldura({
  titulo,
  origem,
  acoes,
  tituloCentralizado = false,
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
   * Título no centro do cabeçalho, com as ações soltas à direita.
   *
   * Para os painéis largos do topo, onde o título encostado na ponta esquerda
   * de uma faixa de 1600px fica longe de tudo que ele nomeia.
   */
  tituloCentralizado?: boolean;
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

      <header
        className={`relative flex shrink-0 items-center gap-2 border-b border-[var(--borda)] px-3 py-1.5 ${
          tituloCentralizado ? "justify-center" : "justify-between"
        }`}
      >
        <h2 className="flex items-center gap-2 text-[10px] font-semibold tracking-[0.18em] text-[var(--azul-claro)]">
          <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--amarelo)]" />
          {titulo}
        </h2>
        {(acoes || origem) && (
          // Centrado, as acoes saem do fluxo: se continuassem nele, o titulo
          // ficaria no centro do que SOBRA, e nao no centro do painel.
          <div
            className={`flex shrink-0 items-center gap-2 ${
              tituloCentralizado
                ? "absolute right-3 top-1/2 -translate-y-1/2"
                : ""
            }`}
          >
            {acoes}
            {origem && <Origem tipo={origem} />}
          </div>
        )}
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
