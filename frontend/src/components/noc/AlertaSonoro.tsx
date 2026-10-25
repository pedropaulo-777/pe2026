"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const CHAVE = "painel-alerta-sonoro";

/** Pausa a partir da qual a volta merece aviso. */
const PAUSA_MINIMA_MS = 5 * 60 * 1000;

/** Frequências do par, em Hz. A segunda é mais aguda para o par ser ouvido
 *  como "bi-pe" e não como um som só repetido. */
const TOM = [880, 1174.7];

/** Offsets do par dentro de uma repetição, em segundos. */
const PAR_S = [0, 0.16];

/** Duração de cada bipe, em segundos. */
const BIPE_S = 0.11;

/** Repetições e espaçamento: 5 pares a cada 1,15s dão ~5 segundos de aviso,
 *  que é o tempo de alguém longe da tela voltar o olho para ela. */
const REPETICOES = 5;
const INTERVALO_S = 1.15;

type Ctx = AudioContext & { resume: () => Promise<void> };

/**
 * Aviso sonoro quando a apuração volta depois de uma parada.
 *
 * O caso de uso é o operador longe da tela: numa noite com suspensão da
 * divulgação, a diferença entre "parado" e "voltou" é a única coisa que
 * importa, e não dá para ficar olhando. Cinco minutos é o corte porque o TSE
 * publica em janelas curtas quando está apurando — intervalo maior que isso
 * não é cadência, é parada.
 *
 * ## Por que existe um botão, e não toca sozinho
 *
 * Navegador não deixa página emitir som antes de um gesto do usuário, e uma
 * tentativa silenciosamente bloqueada é pior que não ter recurso: o operador
 * confiaria num aviso que nunca viria. O botão resolve as duas coisas de uma
 * vez — arma o aviso e, no mesmo clique, toca um par de teste, que é a prova
 * de que o som sai naquele navegador, naquele volume.
 *
 * ## Por que a pausa é medida no relógio do TSE
 *
 * O intervalo comparado é entre dois `totalizado_em`, não entre dois instantes
 * nossos. Assim recarregar a página no meio da parada não zera a contagem: ao
 * voltar, o salto no carimbo do TSE continua lá, e o aviso toca do mesmo
 * jeito. Medir pelo nosso relógio perderia exatamente o caso em que alguém
 * abriu o painel durante a suspensão.
 */
export function AlertaSonoro({ totalizadoEm }: { totalizadoEm: string | null }) {
  // Ligado por padrão: numa noite de apuração, perder a retomada custa mais
  // do que um bipe indesejado custa a quem não quer som — e esse já tem o
  // botão para desligar. Só um "0" gravado desliga; ausência de preferência
  // significa ligado.
  const [armado, setArmado] = useState(true);
  const ctxRef = useRef<Ctx | null>(null);
  const ultimoRef = useRef<string | null>(null);

  useEffect(() => {
    try {
      if (localStorage.getItem(CHAVE) === "0") setArmado(false);
    } catch {
      // Armazenamento bloqueado: o aviso vale só para esta sessão.
    }
  }, []);

  const contexto = useCallback((): Ctx | null => {
    if (typeof window === "undefined") return null;
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return null;
    ctxRef.current ??= new Audio() as Ctx;
    return ctxRef.current;
  }, []);

  /** Um par de bipes a partir de `quando`, em tempo do contexto. */
  const par = useCallback((ctx: Ctx, quando: number) => {
    PAR_S.forEach((offset, i) => {
      const inicio = quando + offset;
      const osc = ctx.createOscillator();
      const ganho = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = TOM[i];
      // Envelope em rampa: ligar e desligar um oscilador em degrau produz um
      // estalo audível, que num painel que avisa repetidas vezes vira ruído.
      ganho.gain.setValueAtTime(0.0001, inicio);
      ganho.gain.exponentialRampToValueAtTime(0.25, inicio + 0.012);
      ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + BIPE_S);
      osc.connect(ganho).connect(ctx.destination);
      osc.start(inicio);
      osc.stop(inicio + BIPE_S + 0.02);
    });
  }, []);

  const tocar = useCallback(
    (repeticoes: number) => {
      const ctx = contexto();
      if (!ctx) return;
      // Agenda só depois de retomar. O contexto nasce suspenso quando criado
      // fora de um gesto e volta a suspender com a aba oculta; agendar antes
      // marcaria os bipes em instantes de um relógio parado, e eles sairiam
      // todos de uma vez — ou nenhum — quando ele voltasse a andar.
      void ctx
        .resume()
        .then(() => {
          const base = ctx.currentTime + 0.05;
          for (let i = 0; i < repeticoes; i++) par(ctx, base + i * INTERVALO_S);
        })
        .catch(() => undefined);
    },
    [contexto, par],
  );

  // Destrava o áudio no primeiro gesto em qualquer lugar da página.
  //
  // Ligado por padrão só vale alguma coisa se o som realmente sair, e o
  // navegador exige um gesto antes de liberar. Esperar um clique no botão
  // anularia o padrão — quem não clica não ouve. Qualquer interação serve
  // como gesto, então basta ouvir a primeira e retomar o contexto ali;
  // depois disso o aviso toca sozinho, sem ninguém ter tocado em nada.
  useEffect(() => {
    if (!armado) return;
    const destravar = () => {
      void contexto()?.resume().catch(() => undefined);
    };
    const opcoes = { once: true, passive: true } as const;
    window.addEventListener("pointerdown", destravar, opcoes);
    window.addEventListener("keydown", destravar, opcoes);
    return () => {
      window.removeEventListener("pointerdown", destravar);
      window.removeEventListener("keydown", destravar);
    };
  }, [armado, contexto]);

  const alternar = () => {
    const novo = !armado;
    setArmado(novo);
    try {
      localStorage.setItem(CHAVE, novo ? "1" : "0");
    } catch {
      // Ver acima: sem persistência, o aviso continua valendo nesta sessão.
    }
    // Um par só ao armar: prova que o som sai, sem os cinco segundos do
    // aviso de verdade.
    if (novo) tocar(1);
  };

  useEffect(() => {
    const anterior = ultimoRef.current;
    ultimoRef.current = totalizadoEm;
    if (!armado || !totalizadoEm || !anterior || anterior === totalizadoEm) {
      return;
    }
    const salto = new Date(totalizadoEm).getTime() - new Date(anterior).getTime();
    if (salto >= PAUSA_MINIMA_MS) tocar(REPETICOES);
  }, [totalizadoEm, armado, tocar]);

  const rotulo = armado
    ? "Desligar o aviso sonoro de retomada"
    : "Ligar o aviso sonoro de retomada";

  return (
    <button
      type="button"
      onClick={alternar}
      title={`${rotulo} — toca ~5s quando a apuração volta após 5min parada`}
      aria-label={rotulo}
      aria-pressed={armado}
      className={`flex h-[19px] w-[19px] items-center justify-center border border-[var(--borda)] transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-[var(--azul)] ${
        armado
          ? "bg-[var(--azul)] text-black"
          : "text-[var(--texto-fraco)] hover:text-[var(--texto)]"
      }`}
    >
      <svg
        viewBox="0 0 16 16"
        width="11"
        height="11"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {/* Alto-falante. As ondas só aparecem armado: o estado do botão se lê
            pelo desenho, não só pela cor de fundo. */}
        <path d="M4 6H2v4h2l3 2.5v-9L4 6Z" />
        {armado ? (
          <>
            <path d="M9.5 5.5a3.5 3.5 0 0 1 0 5" />
            <path d="M11.5 3.5a6 6 0 0 1 0 9" />
          </>
        ) : (
          <path d="M10 6.5l3 3M13 6.5l-3 3" />
        )}
      </svg>
    </button>
  );
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}
