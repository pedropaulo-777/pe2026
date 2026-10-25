"use client";

import { useMemo } from "react";

import type { ResumoUf } from "@/lib/api";
import { inteiro } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";

/**
 * Regiões do IBGE. A ordem é a do norte para o sul, que é como o mapa ao lado
 * está desenhado — alfabética obrigaria a reencontrar cada região na lista.
 */
const REGIOES: { nome: string; ufs: string[] }[] = [
  { nome: "NORTE", ufs: ["AC", "AP", "AM", "PA", "RO", "RR", "TO"] },
  {
    nome: "NORDESTE",
    ufs: ["AL", "BA", "CE", "MA", "PB", "PE", "PI", "RN", "SE"],
  },
  { nome: "CENTRO-OESTE", ufs: ["DF", "GO", "MT", "MS"] },
  { nome: "SUDESTE", ufs: ["ES", "MG", "RJ", "SP"] },
  { nome: "SUL", ufs: ["PR", "RS", "SC"] },
];

type Linha = {
  nome: string;
  validos: number;
  encerrados: number;
  estados: number;
  porCandidato: Record<string, number>;
};

/**
 * Resultado agregado por região.
 *
 * ## Isto é cálculo nosso, não número do TSE
 *
 * O TSE publica por UF; região não é abrangência dele. O que está aqui é a
 * soma dos votos das UFs de cada região dividida pela soma dos válidos das
 * mesmas UFs. Por isso a moldura é marcada como cálculo: o percentual não
 * veio da origem, foi derivado aqui.
 *
 * ## Por que não há "% apurado" por região
 *
 * Seria o número mais natural de mostrar, e é justamente o que não dá para
 * calcular com honestidade a partir do que temos: o resumo por UF traz o
 * percentual apurado de cada estado, mas não a contagem de seções, e média de
 * percentuais entre estados de tamanhos diferentes não é o percentual da
 * região. Em vez de um número quase certo, a coluna mostra quantos estados da
 * região já encerraram — que é verificável.
 *
 * ## Por que o exterior não aparece
 *
 * A abrangência `zz` não pertence a região nenhuma. Somá-la a qualquer uma
 * inventaria geografia; ela tem aba própria.
 */
export function Regioes({ ufs }: { ufs: Map<string, ResumoUf> }) {
  const { linhas, principais } = useMemo(() => {
    // Rechaveado em maiúsculas: a API entrega a sigla minúscula e a tabela de
    // regiões é escrita como se lê. Confiar na grafia de um dos dois lados
    // deixaria regiões vazias sem erro nenhum aparecer.
    const porUf = new Map(
      [...ufs.values()].map((u) => [u.uf.toUpperCase(), u]),
    );

    const totalNacional = new Map<string, number>();
    for (const u of ufs.values()) {
      for (const [n, v] of Object.entries(u.por_candidato)) {
        totalNacional.set(n, (totalNacional.get(n) ?? 0) + v);
      }
    }
    const principais = [...totalNacional.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([n]) => n);

    const linhas: Linha[] = REGIOES.map((r) => {
      const presentes = r.ufs
        .map((s) => porUf.get(s))
        .filter((u): u is ResumoUf => Boolean(u));
      const porCandidato: Record<string, number> = {};
      let validos = 0;
      let encerrados = 0;
      for (const u of presentes) {
        validos += u.votos_validos;
        if (u.final) encerrados += 1;
        for (const [n, v] of Object.entries(u.por_candidato)) {
          porCandidato[n] = (porCandidato[n] ?? 0) + v;
        }
      }
      return {
        nome: r.nome,
        validos,
        encerrados,
        estados: r.ufs.length,
        porCandidato,
      };
    });

    return { linhas, principais };
  }, [ufs]);

  if (principais.length === 0) {
    return (
      <p className="flex h-full items-center justify-center text-[11px] text-[var(--texto-fraco)]">
        sem dado por estado ainda
      </p>
    );
  }

  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto px-4 py-2">
      {linhas.map((l) => (
        <div key={l.nome} className="border-b border-[var(--borda)] pb-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[12px] font-bold tracking-[0.1em] text-[var(--texto)]">
              {l.nome}
            </span>
            <span className="font-mono text-[10px] text-[var(--texto-fraco)]">
              {inteiro(l.validos)} válidos · {l.encerrados}/{l.estados} UF
              {l.encerrados === l.estados && l.estados > 0 ? " ✓" : ""}
            </span>
          </div>

          {/* Barra única, dividida entre os dois: numa disputa de dois a
              leitura que interessa é onde fica a linha entre eles, e duas
              barras separadas obrigam a comparar comprimentos de longe.
              Grossa porque é o elemento que se lê de longe: a 12px a divisa
              entre as duas cores quase sumia contra o fundo escuro. */}
          <div className="mt-1.5 flex h-6 w-full overflow-hidden rounded-full bg-[var(--trilho)]">
            {principais.map((n) => {
              const fatia = l.validos > 0 ? (l.porCandidato[n] ?? 0) / l.validos : 0;
              return (
                <div
                  key={n}
                  className="h-full transition-[width] duration-700"
                  style={{
                    width: `${fatia * 100}%`,
                    background: corCandidato(n).forte,
                  }}
                />
              );
            })}
          </div>

          <div className="mt-1 flex justify-between gap-2">
            {principais.map((n) => {
              const cor = corCandidato(n);
              const pct =
                l.validos > 0 ? ((l.porCandidato[n] ?? 0) / l.validos) * 100 : 0;
              return (
                <span key={n} className="flex items-baseline gap-1.5">
                  <span
                    className="text-[11px] font-bold"
                    style={{ color: cor.forte }}
                  >
                    {nomeExibicao(n, n)}
                  </span>
                  <span
                    className="font-mono text-[15px] font-bold leading-none"
                    style={{ color: cor.forte }}
                  >
                    {pct.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                    %
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      ))}

      <p className="text-[10px] leading-snug text-[var(--texto-fraco)]">
        Soma dos votos das UFs de cada região sobre os válidos das mesmas UFs —
        cálculo nosso, não abrangência do TSE. O exterior tem aba própria e não
        entra em região nenhuma.
      </p>
    </div>
  );
}
