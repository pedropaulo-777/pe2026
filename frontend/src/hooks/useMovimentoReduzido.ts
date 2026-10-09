"use client";

import { useEffect, useState } from "react";

const CHAVE = "pe2026:movimento";

/**
 * Evento próprio para propagar a escolha dentro da mesma aba.
 *
 * `localStorage` sozinho não serve: o evento `storage` do navegador só dispara
 * em OUTRAS abas, nunca na que escreveu. Sem isto, o botão no topo e o mapa —
 * que são instâncias separadas deste hook — ficavam com estados divergentes: o
 * rótulo mudava para "MOVIMENTO LIBERADO" e os voos continuavam parados até
 * alguém recarregar a página.
 */
const EVENTO = "pe2026:movimento-mudou";

/**
 * A tela deve reduzir movimento?
 *
 * Combina a preferência do sistema com uma decisão do operador, guardada
 * neste navegador.
 *
 * ## Por que existe a sobreposição
 *
 * `prefers-reduced-motion` é do sistema operacional, e numa estação de painel
 * ela costuma estar ligada sem ninguém saber: algumas instalações do Windows
 * e praticamente toda sessão de área de trabalho remota vêm assim. O efeito
 * aqui é os voos de votos pararem na origem — uma visualização de dado some, e
 * quem olha a tela não tem como adivinhar o motivo.
 *
 * A preferência continua valendo como padrão, porque o desconforto que ela
 * protege é real. Mas num painel de parede quem decide é quem opera: o aviso
 * no topo vira botão e libera o movimento só naquela tela, sem mexer no
 * sistema e sem afetar as outras.
 *
 * `localStorage` por tela, e não configuração no servidor, justamente porque a
 * decisão é de cada estação: a mesma apuração pode estar numa TV de parede e
 * na máquina de alguém que prefere menos movimento.
 */
export function useMovimentoReduzido(): {
  reduzido: boolean;
  preferenciaDoSistema: boolean;
  liberado: boolean;
  alternar: () => void;
} {
  const [preferenciaDoSistema, setPreferencia] = useState(false);
  const [liberado, setLiberado] = useState(false);

  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const ler = () => setPreferencia(mq.matches);
    ler();
    mq.addEventListener?.("change", ler);
    return () => mq.removeEventListener?.("change", ler);
  }, []);

  useEffect(() => {
    // Em janela anônima ou com armazenamento bloqueado o acesso lança; o
    // padrão é respeitar o sistema, que é o comportamento seguro.
    const ler = () => {
      try {
        setLiberado(localStorage.getItem(CHAVE) === "livre");
      } catch {
        setLiberado(false);
      }
    };
    ler();
    // Mesma aba: evento próprio. Outras abas da mesma tela: `storage`.
    window.addEventListener(EVENTO, ler);
    window.addEventListener("storage", ler);
    return () => {
      window.removeEventListener(EVENTO, ler);
      window.removeEventListener("storage", ler);
    };
  }, []);

  const alternar = () => {
    const proximo = !liberado;
    try {
      localStorage.setItem(CHAVE, proximo ? "livre" : "reduzido");
    } catch {
      // Sem armazenamento a escolha vale só enquanto a aba estiver aberta.
    }
    setLiberado(proximo);
    window.dispatchEvent(new Event(EVENTO));
  };

  return {
    reduzido: preferenciaDoSistema && !liberado,
    preferenciaDoSistema,
    liberado,
    alternar,
  };
}
