"use client";

import { useEffect, useRef, useState } from "react";
import type { ResultadoAbrangencia } from "@/lib/api";
import { inteiro } from "@/lib/format";

type Amostra = { t: number; secoes: number; votos: number };

/**
 * Velocidade da apuração.
 *
 * A especificação pede isso explicitamente (§12: velocidade de crescimento,
 * variação absoluta por bloco). Substitui a bandeira, que era peça
 * interpretativa; aqui tudo é aritmética sobre números oficiais.
 *
 * A medida vem do horário de totalização do TSE, não do nosso relógio: usar o
 * nosso embutiria latência de rede e jitter de polling na taxa, e a velocidade
 * mediria o coletor em vez da apuração.
 *
 * A janela é curta de propósito — últimas amostras, não a média desde o início.
 * Média acumulada esconde justamente a variação que interessa observar.
 */
export function Velocidade({ dados }: { dados: ResultadoAbrangencia }) {
  const amostras = useRef<Amostra[]>([]);
  const [taxa, setTaxa] = useState<{ secoes: number; votos: number } | null>(null);

  useEffect(() => {
    const t = dados.totalizado_em
      ? new Date(dados.totalizado_em).getTime()
      : null;
    if (t === null) return;

    const lista = amostras.current;
    const ultima = lista.at(-1);
    // Mesmo instante de totalização: o TSE não publicou nada novo.
    if (ultima && ultima.t === t) return;

    lista.push({
      t,
      secoes: dados.secoes.totalizadas,
      votos: dados.votos.validos,
    });
    // Janela de 12 amostras.
    if (lista.length > 12) lista.shift();

    const primeira = lista[0];
    const atual = lista.at(-1)!;
    const minutos = (atual.t - primeira.t) / 60000;
    if (minutos <= 0) return;

    setTaxa({
      secoes: (atual.secoes - primeira.secoes) / minutos,
      votos: (atual.votos - primeira.votos) / minutos,
    });
  }, [dados.snapshot_id, dados.totalizado_em, dados.secoes.totalizadas, dados.votos.validos]);

  const restantes = dados.secoes.nao_totalizadas;

  return (
    // Horizontal, nao empilhado: as tres medidas ocupam a largura e o painel
    // cabe em metade da altura que usava. Numa coluna estreita o empilhamento
    // fazia sentido; com o card encostado a direita e mais baixo, lado a lado
    // e o que cabe.
    <div className="flex h-full flex-col justify-center gap-1.5 px-3 py-2">
      <div className="flex items-start gap-3">
        <Medida
          rotulo="SEÇÕES/MIN"
          valor={taxa ? inteiro(Math.round(taxa.secoes)) : "—"}
          detalhe={
            taxa === null ? "aguardando" : `${inteiro(restantes)} restantes`
          }
          destaque
        />
        <Medida
          rotulo="VOTOS/MIN"
          valor={taxa ? inteiro(Math.round(taxa.votos)) : "—"}
          detalhe="últimas leituras"
        />
        <Medida
          rotulo="VOTOS RESTANTES"
          valor={
            dados.derivado.votos_restantes_estimados !== null
              ? inteiro(dados.derivado.votos_restantes_estimados)
              : "—"
          }
          detalhe="média por seção"
        />
      </div>

      <p className="text-[8px] leading-tight text-[var(--texto-fraco)]">
        Medido pelo horário de totalização do TSE, em janela curta. Não é
        projeção nem estimativa de encerramento.
      </p>
    </div>
  );
}

function Medida({
  rotulo,
  valor,
  detalhe,
  destaque = false,
}: {
  rotulo: string;
  valor: string;
  detalhe: string;
  destaque?: boolean;
}) {
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate text-[8px] tracking-[0.12em] text-[var(--texto-fraco)]">
        {rotulo}
      </p>
      <p
        className={`truncate font-mono font-bold leading-none ${
          destaque
            ? "text-[21px] text-[var(--verde-claro)]"
            : "text-[17px] text-[var(--texto)]"
        }`}
      >
        {valor}
      </p>
      <p className="mt-0.5 truncate text-[8px] text-[var(--texto-fraco)]">
        {detalhe}
      </p>
    </div>
  );
}
