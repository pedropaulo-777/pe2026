"use client";

import { useEffect, useState } from "react";

/**
 * Entra e sai de tela cheia.
 *
 * É o controle que falta num painel de parede: a barra de endereço, as abas e
 * a barra de tarefas comem uns 120px de altura, que é justamente onde o mapa e
 * o gráfico de evolução perdem legibilidade a três metros de distância.
 *
 * ## Por que o estado vem do navegador, e não de um `useState` nosso
 *
 * Dá para sair de tela cheia por fora do botão — `Esc`, `F11`, trocar de aba —
 * e nesses casos nenhum clique nosso acontece. Guardar "está em tela cheia"
 * numa variável própria deixaria o ícone mentindo. Por isso o estado é lido de
 * `document.fullscreenElement` e atualizado pelo evento `fullscreenchange`,
 * que é a única fonte que o navegador garante estar correta.
 *
 * ## Sobre a promessa rejeitada
 *
 * `requestFullscreen()` pode ser negado — iframe sem permissão, política do
 * navegador, gesto não reconhecido. A rejeição é engolida de propósito: o
 * painel continua inteiro no modo normal, e um erro no console não ajudaria
 * quem está operando a tela.
 */
export function TelaCheia() {
  const [cheia, setCheia] = useState(false);

  useEffect(() => {
    const sincronizar = () => setCheia(Boolean(document.fullscreenElement));
    sincronizar();
    document.addEventListener("fullscreenchange", sincronizar);
    return () => document.removeEventListener("fullscreenchange", sincronizar);
  }, []);

  const alternar = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      document.documentElement.requestFullscreen().catch(() => undefined);
    }
  };

  const rotulo = cheia ? "Sair da tela cheia" : "Ver em tela cheia";

  return (
    <button
      type="button"
      onClick={alternar}
      title={`${rotulo} (Esc para sair)`}
      aria-label={rotulo}
      aria-pressed={cheia}
      className="flex h-[19px] w-[19px] items-center justify-center border border-[var(--borda)] text-[var(--texto-fraco)] transition-colors hover:bg-[var(--azul)] hover:text-black focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-[var(--azul)]"
    >
      {/* Cantos, não setas: o desenho diz "a moldura cresce até a borda da
          tela", que é o que o botão faz. Traço de 1,6 para o ícone não sumir
          ao lado de texto de 10px. */}
      <svg
        viewBox="0 0 16 16"
        width="11"
        height="11"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="square"
        aria-hidden="true"
      >
        {cheia ? (
          <>
            <path d="M6.5 2v4.5H2" />
            <path d="M9.5 2v4.5H14" />
            <path d="M6.5 14V9.5H2" />
            <path d="M9.5 14V9.5H14" />
          </>
        ) : (
          <>
            <path d="M2 6V2h4" />
            <path d="M14 6V2h-4" />
            <path d="M2 10v4h4" />
            <path d="M14 10v4h-4" />
          </>
        )}
      </svg>
    </button>
  );
}
