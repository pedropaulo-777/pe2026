"use client";

import { useEffect, useState } from "react";
import { dataHora, horario } from "@/lib/format";

/**
 * Horário do último registro recebido do TSE.
 *
 * Mostra `totalizado_em`: o instante que o TSE atribuiu ao dado. Não é o
 * horário em que a tela atualizou, nem o em que nós coletamos — são três
 * coisas distintas, guardadas separadamente desde o início justamente para
 * não se confundirem:
 *
 * - `totalizado_em` — o TSE diz quando totalizou. É o único horário válido
 *   para ler a apuração e para qualquer análise temporal.
 * - `coletado_em`   — quando nós buscamos. Embute latência de rede e jitter
 *   de polling.
 * - relógio do navegador — quando a tela pintou. Não diz nada sobre o dado.
 *
 * A idade do registro aparece ao lado porque num painel de parede saber que o
 * dado tem quarenta minutos é tão importante quanto saber de que horário ele
 * é — uma tela que atualiza sozinha dá a impressão de dado fresco mesmo com a
 * fonte parada. A idade também é contada a partir do horário do TSE, não da
 * última renderização.
 */
export function MarcaDeHorario({
  totalizadoEm,
  intervaloEsperadoS,
  final = false,
}: {
  totalizadoEm: string | null;
  /** Cadência esperada da coleta, usada para julgar se o dado está velho. */
  intervaloEsperadoS?: number;
  /**
   * Apuração encerrada (`and=f` na origem).
   *
   * Suprime o alerta de dado velho. Numa apuração fechada o último registro é
   * legitimamente antigo — e fica mais antigo a cada dia. Pintar isso de
   * amarelo transformaria o estado normal de um pleito concluído em alarme
   * permanente, que é o jeito mais rápido de ensinar quem olha o painel a
   * ignorar a cor.
   */
  final?: boolean;
}) {
  // Só após a montagem: comparar com `Date.now()` na renderização do servidor
  // produziria marcação diferente da do cliente.
  const [agora, setAgora] = useState<number | null>(null);

  useEffect(() => {
    setAgora(Date.now());
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const t = totalizadoEm ? new Date(totalizadoEm).getTime() : null;
  const bruta = t !== null && agora !== null ? Math.round((agora - t) / 1000) : null;

  // Idade negativa significa que o registro é datado no futuro: é o caso do
  // ambiente de ensaio, cujos horários são os da noite de apuração simulada e
  // não têm relação com o relógio de agora. Nesse caso a idade simplesmente
  // não existe, e não pode ser aparada para zero — "0s" afirmaria dado fresco
  // num ensaio que pode estar parado há horas. Melhor omitir a medida do que
  // publicar uma que não foi medida.
  const idadeS = bruta !== null && bruta >= 0 ? bruta : null;

  // Limiar derivado da cadência configurada, não cravado: a frequência de
  // publicação do TSE varia ao longo da noite.
  const velho =
    !final && idadeS !== null && idadeS > (intervaloEsperadoS ?? 30) * 3;

  // Registro de outro dia mostra a data junto da hora.
  //
  // Só a hora seria ambígua: `12:51:05` num painel que repinta sozinho se lê
  // como "hoje às 12:51", e o 1º turno foi totalizado três dias antes. Na
  // noite da apuração tudo é do mesmo dia e o selo fica curto.
  const outroDia =
    t !== null &&
    agora !== null &&
    new Date(t).toDateString() !== new Date(agora).toDateString();

  return (
    <span
      title={
        "Horário que o TSE atribuiu ao último registro recebido " +
        "(totalização na origem). Não é o horário em que a tela atualizou."
      }
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-1.5 py-[2px] text-[9px] font-semibold tracking-[0.12em]"
      style={
        velho
          ? {
              background: "var(--aviso-fundo)",
              borderColor: "var(--aviso-borda)",
              color: "var(--aviso-texto)",
            }
          : {
              background: "var(--cartao-interno)",
              borderColor: "var(--borda)",
              color: "var(--azul-claro)",
            }
      }
    >
      <span style={{ color: "var(--texto-fraco)" }}>REGISTRO TSE</span>
      <span className="font-mono text-[11px] tracking-normal">
        {outroDia ? dataHora(totalizadoEm) : horario(totalizadoEm)}
      </span>
      {idadeS !== null && (
        <span
          className="font-mono text-[9px] font-normal tracking-normal"
          style={{ color: velho ? "var(--aviso-texto)" : "var(--texto-fraco)" }}
        >
          {velho ? "há " : ""}
          {idadeS < 60
            ? `${idadeS}s`
            : idadeS < 3600
              ? `${Math.floor(idadeS / 60)}min`
              : `${Math.floor(idadeS / 3600)}h${String(
                  Math.floor((idadeS % 3600) / 60),
                ).padStart(2, "0")}`}
        </span>
      )}
    </span>
  );
}
