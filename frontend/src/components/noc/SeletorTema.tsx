"use client";

import { useEffect, useState } from "react";

type Tema = "escuro" | "claro";
const CHAVE = "painel-tema";

/**
 * Alternador de tema.
 *
 * A escolha é do operador e persiste em `localStorage`: um painel de parede não
 * deve trocar de cor sozinho ao anoitecer, então não se usa
 * `prefers-color-scheme` aqui.
 *
 * O tema inicial é lido antes da primeira pintura por um script no `layout`,
 * para não haver piscada de claro para escuro no carregamento.
 */
export function SeletorTema() {
  const [tema, setTema] = useState<Tema>("escuro");

  useEffect(() => {
    const atual = document.documentElement.dataset.tema;
    setTema(atual === "claro" ? "claro" : "escuro");
  }, []);

  const trocar = (novo: Tema) => {
    setTema(novo);
    document.documentElement.dataset.tema = novo;
    try {
      localStorage.setItem(CHAVE, novo);
    } catch {
      // Navegação privativa ou armazenamento bloqueado: o tema vale só para
      // esta sessão, e a tela continua funcionando.
    }
  };

  return (
    <div
      className="flex overflow-hidden border border-[var(--borda)]"
      role="group"
      aria-label="Tema do painel"
    >
      {(
        [
          ["escuro", "ESCURO"],
          ["claro", "CLARO"],
        ] as [Tema, string][]
      ).map(([valor, rotulo]) => (
        <button
          key={valor}
          type="button"
          onClick={() => trocar(valor)}
          aria-pressed={tema === valor}
          className={`px-2 py-0.5 font-mono text-[10px] tracking-wider transition-colors ${
            tema === valor
              ? "bg-[var(--azul)] text-black"
              : "text-[var(--texto-fraco)] hover:text-[var(--texto)]"
          }`}
        >
          {rotulo}
        </button>
      ))}
    </div>
  );
}
