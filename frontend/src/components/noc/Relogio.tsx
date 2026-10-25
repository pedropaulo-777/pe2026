"use client";

import { useEffect, useState } from "react";

/** Fuso do painel. Ver o cabeçalho sobre por que não é o fuso de quem olha. */
const FUSO = "America/Sao_Paulo";

const FORMATO = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function agora(): { hm: string; s: string } {
  const partes = FORMATO.formatToParts(new Date());
  const pegar = (t: string) => partes.find((p) => p.type === t)?.value ?? "00";
  return { hm: `${pegar("hour")}:${pegar("minute")}`, s: pegar("second") };
}

/**
 * Relógio de parede do painel.
 *
 * ## Por que horário de Brasília, e não o do navegador
 *
 * Ele fica encostado no registro do TSE, que é sempre horário de Brasília.
 * Um relógio em fuso local ao lado de um carimbo em Brasília convida à
 * subtração errada — "o último registro foi há quanto tempo?" — e é
 * exatamente essa conta que alguém faz olhando para a tela. Fixar o fuso
 * custa nada e tira a ambiguidade; a etiqueta diz qual é.
 *
 * ## Por que não pinta nada antes de montar
 *
 * O HTML é gerado no servidor, numa hora diferente da do navegador. Pintar um
 * horário no servidor garante divergência na hidratação do React — o mesmo
 * defeito já corrigido em `Comunicacoes`. Então o primeiro quadro é um espaço
 * reservado com a mesma largura, e o relógio começa a andar depois de montar.
 *
 * ## Por que o segundo é menor
 *
 * Hora e minuto são o que se lê de longe; o segundo serve para ver que a tela
 * está viva. Em corpo igual ele rouba atenção a cada tique, e num painel que
 * fica horas no ar isso cansa.
 */
export function Relogio() {
  const [hora, setHora] = useState<{ hm: string; s: string } | null>(null);

  useEffect(() => {
    setHora(agora());
    // Alinhado à virada do segundo: um intervalo de 1000ms disparado em
    // qualquer ponto do segundo faz o dígito pular de forma irregular, porque
    // o atraso acumulado desliza. Aqui cada tique é reagendado para a próxima
    // borda, então o relógio não derrapa.
    let id: number;
    const agendar = () => {
      id = window.setTimeout(() => {
        setHora(agora());
        agendar();
      }, 1000 - (Date.now() % 1000));
    };
    agendar();
    return () => window.clearTimeout(id);
  }, []);

  return (
    // O rótulo sai do fluxo de propósito. Empilhado, ele somava a própria
    // altura ao bloco e, como a faixa centra os filhos, empurrava os dígitos
    // 11px abaixo do eixo — alinhados ao miolo da barra de seções, mas não ao
    // percentual, que é o outro número grande da linha. O olho lê o dígito,
    // não a caixa: quem precisa estar no eixo é ele.
    <div className="relative flex shrink-0 items-center">
      <p className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap text-[11px] font-bold tracking-[0.1em] text-[var(--texto-fraco)]">
        BRASÍLIA
      </p>
      <p className="flex items-baseline gap-1 font-mono leading-none">
        <span
          className="text-[40px] font-bold text-[var(--texto)]"
          // `tabular-nums` para o relógio não tremer: sem isso o "1" é mais
          // estreito que os outros dígitos e a largura muda a cada minuto.
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {hora?.hm ?? "--:--"}
        </span>
        <span
          className="text-[18px] font-bold text-[var(--texto-fraco)]"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {hora?.s ?? "--"}
        </span>
      </p>
    </div>
  );
}
