"use client";

import { useEffect, useRef, useState } from "react";
import type { ResumoUf } from "@/lib/api";
import { corCandidato } from "@/lib/tema";

/** Um lote de votos saindo de um estado em direção a um candidato. */
export type Voo = {
  id: number;
  numero: string;
  /** Caminho em coordenadas do mapa, em px (o viewBox do SVG é 1:1 com o CSS). */
  caminho: string;
  x1: number;
  y1: number;
  cor: string;
  espessura: number;
  duracao: number;
  /** Atraso antes de partir, em segundos. */
  atraso: number;
  votos: number;
};

/**
 * Detecta, a cada atualização, quantos votos cada candidato ganhou em cada
 * estado, e devolve os voos correspondentes.
 *
 * Usa `por_candidato` da API, não o líder acumulado da UF. A diferença importa:
 * um estado pode ser liderado por um candidato e, naquele bloco específico,
 * ter entregado mais votos ao outro. Mandar o voo pela liderança acumulada
 * seria afirmar um destino que o dado do bloco não sustenta.
 */
export function useVoosDeVotos(
  ufs: Map<string, ResumoUf>,
  centros: Map<string, [number, number]>,
  largura: number,
  altura: number,
): Voo[] {
  const anterior = useRef<Map<string, Record<string, number>> | null>(null);
  const instanteAnterior = useRef<number | null>(null);
  const seq = useRef(0);
  const [voos, setVoos] = useState<Voo[]>([]);

  useEffect(() => {
    const atual = new Map<string, Record<string, number>>();
    for (const [sigla, u] of ufs) atual.set(sigla, u.por_candidato ?? {});

    const antes = anterior.current;
    anterior.current = atual;
    // Primeira leitura não gera voo: o acumulado não é ganho de bloco.
    if (!antes) return;

    // Janela de escalonamento, medida do intervalo real entre blocos.
    //
    // Sem escalonamento todos os pacotes partem no mesmo quadro e o efeito
    // parece fogo de artifício, não apuração. A janela vem do intervalo
    // observado, não de um valor cravado, para que os voos caibam no bloco
    // qualquer que seja a cadência do TSE — que varia ao longo da noite.
    const agora = performance.now();
    const intervalo = instanteAnterior.current ? agora - instanteAnterior.current : 6000;
    instanteAnterior.current = agora;
    const janela = Math.min(Math.max(intervalo * 0.58, 900), 5200) / 1000;
    // Duracao tambem derivada do intervalo: `janela + duracao` precisa caber
    // dentro de um bloco, senao as geracoes se sobrepoem e o mapa passa a
    // exibir dois blocos ao mesmo tempo -- o que faz o numero de pacotes
    // dobrar e desfaz a leitura de "um voo por estado por bloco".
    const duracaoBase = Math.min(Math.max((intervalo / 1000) * 0.34, 1.1), 3.2);

    // Primeira passagem: descobre os lotes do bloco.
    //
    // Um voo por estado, por bloco.
    //
    // A direção é dada por quem recebeu MAIS votos naquele estado naquele
    // bloco — não pela liderança acumulada da UF. O lote é o ganho desse
    // candidato, não o total do estado: dizer "X recebeu N votos deste estado
    // neste bloco" é verdadeiro; usar o total inflaria o que foi para ele.
    //
    // O custo da regra é que um bloco quase empatado dentro do estado aparece
    // como um voo só. O detalhe por candidato continua no hover do estado e na
    // tabela lateral.
    const lotes: { centro: [number, number]; numero: string; delta: number }[] = [];

    for (const [sigla, porCand] of atual) {
      const antesUf = antes.get(sigla);
      if (!antesUf) continue;
      const centro = centros.get(sigla);
      if (!centro) continue;

      const d13 = (porCand["13"] ?? 0) - (antesUf["13"] ?? porCand["13"] ?? 0);
      const d22 = (porCand["22"] ?? 0) - (antesUf["22"] ?? porCand["22"] ?? 0);
      if (d13 <= 0 && d22 <= 0) continue;

      const numero = d13 >= d22 ? "13" : "22";
      const delta = Math.max(d13, d22);
      if (delta <= 0) continue;

      lotes.push({ centro, numero, delta });
    }

    // Escala relativa ao maior lote DO BLOCO, não a um número de votos fixo.
    //
    // A escala antiga ia de 1 a 120 mil votos. Com blocos de poucos segundos o
    // ganho por estado fica na casa dos milhares — 3% da escala — e 25 dos 27
    // pacotes encostavam no piso de 6 px, indistinguíveis entre si: a
    // espessura não dizia nada. Pior, a calibragem dependia da cadência da
    // coleta, que muda ao longo da noite.
    //
    // Relativo ao bloco, o maior lote é sempre o pacote mais grosso, e a
    // comparação que a espessura sustenta — "este estado entregou mais que
    // aquele neste bloco" — é justamente a que o dado permite. O que ela
    // deixa de sustentar é comparação entre blocos diferentes; para isso há os
    // números no placar e na tabela.
    const maiorLote = Math.max(...lotes.map((l) => l.delta), 1);
    const peso = (delta: number) => Math.sqrt(delta / maiorLote);

    const novos: Voo[] = [];

    for (const { centro, numero, delta } of lotes) {
      const paraEsquerda = numero === "13";
      // Destino: canto superior do lado do candidato, onde fica a foto dele.
      const x2 = paraEsquerda ? -30 : largura + 30;
      const y2 = -50;

      const mx = (centro[0] + x2) / 2;
      const my = (centro[1] + y2) / 2;
      const cx = mx + (paraEsquerda ? -70 : 70);
      const cy = my - 80;

      novos.push({
        id: ++seq.current,
        numero,
        caminho: `M ${centro[0].toFixed(1)} ${centro[1].toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`,
        x1: centro[0],
        y1: centro[1],
        cor: corCandidato(numero).forte,
        // 8 a 20 px. Generoso de proposito: num painel de parede visto de
        // longe, pacote pequeno demais simplesmente nao e percebido -- e o
        // mapa encolheu de 761 para 678 px quando a moldura passou a abracar a
        // malha, o que deixou tudo ali 11% menor.
        espessura: 8 + peso(delta) * 12,
        // Lento o bastante para a trajetoria ser lida, nao apenas notada.
        duracao: duracaoBase * (0.85 + Math.random() * 0.3),
        // Partida espalhada na janela do bloco. Lotes grandes saem antes:
        // numa apuracao real, os municipios maiores totalizam em lotes que
        // chegam primeiro, e o escalonamento acompanha isso em vez de ser
        // puramente aleatorio.
        atraso:
          Math.random() * janela * 0.72 + (1 - peso(delta)) * janela * 0.28,
        votos: delta,
      });
    }

    if (novos.length === 0) return;
    setVoos((v) => [...v, ...novos].slice(-60));

    // Vida util cobre o maior atraso somado a maior duracao, com folga curta.
    const vida = (janela + duracaoBase * 1.15 + 0.25) * 1000;
    const t = setTimeout(
      () => setVoos((v) => v.filter((x) => !novos.some((n) => n.id === x.id))),
      vida,
    );
    return () => clearTimeout(t);
  }, [ufs, centros, largura, altura]);

  return voos;
}

/**
 * Camada dos voos, em HTML sobre o mapa.
 *
 * Deliberadamente NÃO usa SMIL (`animateMotion`). Animação SMIL com `begin`
 * implícito não dispara em elemento inserido no DOM depois do carregamento: a
 * linha de tempo do documento já passou do instante de início, o navegador
 * considera a animação encerrada e aplica direto o estado final. Era esse o
 * motivo de os voos não aparecerem, enquanto o pulso do estado — que é
 * animação CSS — funcionava.
 *
 * `offset-path` com animação CSS não tem esse problema: começa quando o
 * elemento entra na árvore.
 *
 * As coordenadas são as mesmas do SVG do mapa, porque o `viewBox` tem a
 * dimensão exata do container em px — a razão é 1:1.
 *
 * Leitura: cada pacote é um lote de votos saindo do estado onde foi apurado em
 * direção ao candidato que o recebeu, na cor dele, com tamanho proporcional ao
 * lote. É representação de dado, não decoração.
 */
export function CamadaDeVoos({
  voos,
  largura,
  altura,
}: {
  voos: Voo[];
  largura: number;
  altura: number;
}) {
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-visible"
      aria-hidden
    >
      {/* Rastro da trajetória, em SVG com traço animado por CSS. */}
      <svg
        className="absolute inset-0 overflow-visible"
        width={largura}
        height={altura}
        viewBox={`0 0 ${largura} ${altura}`}
      >
        {voos.map((v) => (
          <path
            key={`r-${v.id}`}
            d={v.caminho}
            fill="none"
            stroke={v.cor}
            strokeWidth={v.espessura * 0.42}
            strokeLinecap="round"
            className="rastro-voo"
            style={{
              animationDuration: `${v.duracao}s`,
              animationDelay: `${v.atraso}s`,
            }}
          />
        ))}
      </svg>

      {/* Pacotes em trânsito. */}
      {voos.map((v) => (
        <span
          key={v.id}
          className="pacote-voo"
          style={{
            offsetPath: `path("${v.caminho}")`,
            width: v.espessura,
            height: v.espessura,
            background: v.cor,
            boxShadow: `0 0 ${v.espessura * 2.4}px ${v.espessura * 0.7}px ${v.cor}`,
            animationDuration: `${v.duracao}s`,
            animationDelay: `${v.atraso}s`,
          }}
        />
      ))}

      {/* Clarão na saída, no estado de origem. */}
      {voos.map((v) => (
        <span
          key={`s-${v.id}`}
          className="saida-voo"
          style={{
            left: v.x1,
            top: v.y1,
            borderColor: v.cor,
            animationDelay: `${v.atraso}s`,
          }}
        />
      ))}
    </div>
  );
}
