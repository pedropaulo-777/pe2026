"use client";

import { animate } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { inteiro } from "@/lib/format";

/**
 * Número inteiro que sobe até o valor novo, em vez de trocar de uma vez.
 *
 * Numa apuração o que interessa não é só quanto o candidato tem, é que está
 * subindo. Trocar o número de um quadro para o outro esconde o movimento; a
 * contagem o mostra.
 *
 * ## O que a animação pode e não pode fazer
 *
 * Durante a contagem a tela exibe números que o TSE não publicou. Isso é
 * tolerável só sob três condições, e todas são garantidas aqui:
 *
 * 1. **Parte do valor oficial anterior e termina no novo.** Todo valor
 *    intermediário fica entre dois números publicados — nunca acima do total
 *    atual, nunca abaixo do anterior. A contagem não inventa um patamar que a
 *    apuração não atingiu.
 * 2. **Termina exatamente no valor oficial**, cravado no fim, sem depender de
 *    arredondamento do interpolador.
 * 3. **Dura pouco** — bem menos que o intervalo entre blocos — de modo que a
 *    tela passa a maior parte do tempo exibindo o número publicado, e não um
 *    intermediário.
 *
 * Se um valor novo chega no meio da contagem, a próxima parte de onde o
 * número está na tela, não do alvo anterior: o contador nunca salta nem anda
 * para trás.
 *
 * ## Por que esta animação ignora `prefers-reduced-motion`
 *
 * Antes ela respeitava a preferência e trocava o número de uma vez. O efeito
 * prático foi o painel "só atualizar o número" em telas onde o sistema está
 * com efeitos de animação desligados — e isso é fácil de ter sem perceber,
 * porque algumas instalações do Windows e sessões de área de trabalho remota
 * vêm assim por padrão.
 *
 * A preferência existe por desconforto vestibular: deslocamento, paralaxe,
 * coisas atravessando a tela. Um algarismo mudando **no lugar** não desloca
 * nada — é mais parecido com um valor que se atualiza do que com animação.
 *
 * A linha fica aqui: o que atravessa a tela respeita a preferência (os voos no
 * mapa continuam parando na origem); o que muda de valor sem sair do lugar,
 * não.
 */
export function NumeroQueSobe({
  valor,
  duracao = 1,
}: {
  valor: number | null | undefined;
  /** Segundos. Tem de caber com folga dentro do intervalo entre blocos. */
  duracao?: number;
}) {
  const alvo = valor ?? 0;
  const mostrado = useRef(alvo);
  const [texto, setTexto] = useState(() => inteiro(valor));

  useEffect(() => {
    if (valor === null || valor === undefined) {
      setTexto(inteiro(valor));
      return;
    }

    const de = mostrado.current;
    if (de === alvo) {
      setTexto(inteiro(alvo));
      return;
    }

    const controle = animate(de, alvo, {
      duration: duracao,
      ease: "easeOut",
      onUpdate: (v) => {
        const n = Math.round(v);
        mostrado.current = n;
        setTexto(inteiro(n));
      },
      onComplete: () => {
        // Crava o oficial: o interpolador pode parar a uma fração de
        // distância, e número de voto na tela tem de ser o publicado.
        mostrado.current = alvo;
        setTexto(inteiro(alvo));
      },
    });

    return () => controle.stop();
  }, [valor, alvo, duracao]);

  return <>{texto}</>;
}
