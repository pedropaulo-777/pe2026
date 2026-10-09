"use client";

import { useEffect, useState } from "react";

/**
 * Avisa quando a tela está com movimento reduzido.
 *
 * Só aparece quando a preferência está ligada, e some o resto do tempo.
 *
 * Existe porque esta diferença entre máquinas é invisível e já custou duas
 * investigações: o painel abre igual, serve o mesmo build, todos os arquivos
 * respondem 200 — e mesmo assim os voos no mapa ficam parados na origem,
 * porque o sistema operacional daquela tela pede menos movimento. Não vai para
 * log, não gera erro, não quebra teste. Só se descobre olhando.
 *
 * Com o aviso na tela, quem opera o painel sabe que aquela estação está com a
 * preferência ligada e pode decidir se desliga nas configurações do sistema —
 * em vez de achar que o painel está quebrado.
 *
 * O que respeita a preferência: o que atravessa a tela. O contador de votos
 * continua subindo, porque muda de valor sem sair do lugar.
 */
export function MovimentoReduzido() {
  const [ativo, setAtivo] = useState(false);

  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const ler = () => setAtivo(mq.matches);
    ler();
    mq.addEventListener?.("change", ler);
    return () => mq.removeEventListener?.("change", ler);
  }, []);

  if (!ativo) return null;

  return (
    <span
      title={
        "Esta tela está com movimento reduzido no sistema operacional. " +
        "Os voos de votos no mapa aparecem parados na origem. " +
        "No Windows: Configurações › Acessibilidade › Efeitos visuais › " +
        "Efeitos de animação."
      }
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-1.5 py-[2px] text-[9px] font-semibold tracking-[0.12em]"
      style={{
        background: "var(--aviso-fundo)",
        borderColor: "var(--aviso-borda)",
        color: "var(--aviso-texto)",
      }}
    >
      MOVIMENTO REDUZIDO
    </span>
  );
}
