"use client";

import { motion, type Variants } from "framer-motion";
import { useMemo } from "react";

import type {
  AchadoUrna,
  UrnaPareadaResposta,
  UrnaResposta,
} from "@/lib/api";
import { inteiro } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { useMovimentoReduzido } from "@/hooks/useMovimentoReduzido";

/** Mesma curva e mesmo escalonamento do resto da auditoria. */
const SAIDA: [number, number, number, number] = [0.22, 1, 0.36, 1];

const ENTRADA: Variants = {
  oculto: { opacity: 0, y: 8 },
  visivel: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.06, duration: 0.4, ease: SAIDA },
  }),
};

const pct = (n: number, casas = 2) =>
  `${(n * 100).toLocaleString("pt-BR", {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  })}%`;

const pp = (n: number) =>
  `${n > 0 ? "+" : ""}${(n * 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} pp`;

/** Minuto do dia → hora legível. O relógio é o da própria urna, local. */
const hora = (minutos: number) => {
  const h = Math.floor(minutos / 60);
  const m = Math.round(minutos % 60);
  return `${String(h).padStart(2, "0")}h${String(m).padStart(2, "0")}`;
};

export function Urna({ d }: { d: UrnaResposta }) {
  const { reduzido } = useMovimentoReduzido();

  if (!d.secoes) {
    return (
      <p className="border border-[var(--borda)] p-3 text-[11px] leading-snug text-[var(--texto-fraco)]">
        Exige a carga de seções com os campos de urna. Rode
        <span className="mx-1 font-mono">tools/bu_secoes.py</span>
        para o turno em questão.
      </p>
    );
  }

  const ref = d.referencia ?? "";
  const blocos = [
    <Vereditos key="v" d={d} />,
    <Decis key="d" d={d} ref={ref} />,
    <Chegada key="c" d={d} reduzido={reduzido} />,
    <PorUf key="u" d={d} />,
    <Achados key="a" d={d} />,
  ];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[11px] leading-snug text-[var(--texto-fraco)]">
        {inteiro(d.secoes)} seções em {d.ufs.length} UFs · referência{" "}
        <strong className="text-[var(--texto)]">
          {nomeExibicao(ref, ref)}
        </strong>{" "}
        · {d.versao}
        {/* Procedência: a tela serve a execução gravada, e dizer quando ela
            rodou é parte da rastreabilidade — não enfeite. */}
        {d.gravado_em && (
          <>
            {" "}
            · executada em{" "}
            {new Date(d.gravado_em).toLocaleString("pt-BR")}
            {d.segundos ? ` em ${Math.round(d.segundos)}s` : ""}
          </>
        )}
        {d.ao_vivo && " · calculada agora"}
      </p>
      {blocos.map((b, i) => (
        <motion.div
          key={i}
          custom={i}
          variants={ENTRADA}
          initial={reduzido ? "visivel" : "oculto"}
          animate="visivel"
        >
          {b}
        </motion.div>
      ))}
    </div>
  );
}

/**
 * Os quatro veredictos desta camada.
 *
 * Cada um responde uma pergunta fechada, e três das quatro têm o "bom"
 * esperado em zero. A quarta — a amplitude entre decis — é o teste que decide
 * a hipótese da biometria, e por isso vem com o número e não com um rótulo.
 */
function Vereditos({ d }: { d: UrnaResposta }) {
  const b = d.biometria;
  const e = d.equipamento;
  const c = d.censo;
  const amplitude = b?.amplitude_entre_decis ?? 0;

  const itens = [
    {
      p: "Urna repetida em duas seções",
      r: (e?.repetidas.length ?? 0) === 0 ? "NENHUMA" : inteiro(e!.repetidas.length),
      ok: (e?.repetidas.length ?? 0) === 0,
      nota: `${inteiro(e?.urnas_distintas ?? 0)} números distintos; repetir seria impossibilidade física`,
    },
    {
      p: "Seções fora da urna apurada",
      r: (c?.fora_do_ordinario ?? 0) === 0 ? "NENHUMA" : inteiro(c!.fora_do_ordinario),
      ok: (c?.fora_do_ordinario ?? 0) === 0,
      nota: "anulada, não apurada ou não instalada — onde a lei admite mão humana",
    },
    {
      p: "Biometria contornada prediz o voto?",
      r: (b?.correlacao ?? 0).toLocaleString("pt-BR", {
        minimumFractionDigits: 3,
        maximumFractionDigits: 3,
      }),
      ok: Math.abs(b?.correlacao ?? 0) < 0.3,
      nota: "r perto de 0 é o esperado; porta usada para inserir voto daria acima de 0,5",
    },
    {
      p: "Diferença entre os decis extremos",
      r: pp(amplitude),
      ok: Math.abs(amplitude) < 0.03,
      nota: `taxa média de ${pct(b?.taxa ?? 0)} dos presentes não habilitados pela biometria`,
    },
  ];

  return (
    <div className="grid gap-2 md:grid-cols-4">
      {itens.map((i) => (
        <div key={i.p} className="border border-[var(--borda)] p-3">
          <p className="text-[11px] leading-snug text-[var(--texto-fraco)]">
            {i.p}
          </p>
          <p
            className="mt-1.5 font-mono text-[19px] font-bold leading-none"
            style={{ color: i.ok ? "var(--verde-claro)" : "var(--vermelho)" }}
          >
            {i.r}
          </p>
          <p className="mt-1 text-[10px] leading-snug text-[var(--texto-fraco)]">
            {i.nota}
          </p>
        </div>
      ))}
    </div>
  );
}

/**
 * O teste central: votação por décimo de taxa de biometria contornada.
 *
 * ## Por que esta é a figura que decide
 *
 * A hipótese sob exame é que a liberação manual de eleitores com biometria
 * cadastrada teria servido de porta para inserir voto. Se tivesse servido, as
 * seções onde essa liberação foi mais frequente votariam diferente das
 * outras — e as barras subiriam da esquerda para a direita. Barras na mesma
 * altura matam a hipótese sem precisar de argumento nenhum.
 *
 * A linha tracejada é a votação do conjunto. Ela existe para o olho medir o
 * desvio de cada décimo contra o todo, e não contra o vizinho.
 *
 * SVG e não canvas: são dez barras. Canvas aqui seria complexidade sem ganho.
 */
function Decis({ d, ref: numero }: { d: UrnaResposta; ref: string }) {
  const decis = d.biometria?.decis ?? [];
  const cor = corCandidato(numero).cor;

  const { minimo, maximo, media } = useMemo(() => {
    if (!decis.length) return { minimo: 0, maximo: 1, media: 0 };
    const v = decis.map((x) => x.fatia_vencedor);
    const votos = decis.reduce((s, x) => s + x.comparecimento, 0);
    const m =
      decis.reduce((s, x) => s + x.fatia_vencedor * x.comparecimento, 0) /
      (votos || 1);
    // Escala apertada em volta dos dados, não de 0 a 100%: a diferença que
    // interessa é de pontos percentuais, e uma escala cheia a esconderia.
    const lo = Math.min(...v);
    const hi = Math.max(...v);
    const folga = Math.max((hi - lo) * 0.35, 0.01);
    return { minimo: lo - folga, maximo: hi + folga, media: m };
  }, [decis]);

  if (!decis.length) {
    return (
      <p className="border border-[var(--borda)] p-3 text-[11px] text-[var(--texto-fraco)]">
        Seções insuficientes para dividir em décimos.
      </p>
    );
  }

  const altura = 196;
  const faixa = maximo - minimo || 1;
  const y = (v: number) => altura - ((v - minimo) / faixa) * altura;

  return (
    <div className="border border-[var(--borda)] p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--texto)]">
        Votação por décimo de biometria contornada
      </p>
      <p className="mt-0.5 text-[10px] leading-snug text-[var(--texto-fraco)]">
        Seções ordenadas pela fração de presentes que tinham biometria
        cadastrada e não foram habilitados por ela. Décimo 1 é onde a
        conferência menos falhou; décimo 10, onde mais falhou.
      </p>

      <div className="mt-3 flex items-end gap-1" style={{ height: altura }}>
        {decis.map((x) => {
          const topo = y(x.fatia_vencedor);
          return (
            <div
              key={x.ordem}
              className="group relative flex-1"
              style={{ height: altura }}
              title={
                `Décimo ${x.ordem} · taxa de ${pct(x.taxa_minima, 1)} a ` +
                `${pct(x.taxa_maxima, 1)} · ${inteiro(x.secoes)} seções · ` +
                `${pct(x.fatia_vencedor)} para ${nomeExibicao(numero, numero)}`
              }
            >
              <div
                className="absolute inset-x-0 bottom-0 transition-[height] duration-500"
                style={{
                  height: altura - topo,
                  background: cor,
                  opacity: 0.85,
                }}
              />
              <span className="absolute inset-x-0 text-center font-mono text-[9px] text-[var(--texto-fraco)]"
                    style={{ bottom: altura - topo + 3 }}>
                {pct(x.fatia_vencedor, 1)}
              </span>
            </div>
          );
        })}
      </div>

      {/* Linha do conjunto, desenhada por cima da faixa das barras. */}
      <div className="relative" style={{ height: 0 }}>
        <div
          className="absolute inset-x-0 border-t border-dashed border-[var(--texto-fraco)]"
          style={{ bottom: altura - y(media) }}
        />
      </div>

      <div className="mt-1 flex gap-1 text-center font-mono text-[9px] text-[var(--texto-fraco)]">
        {decis.map((x) => (
          <span key={x.ordem} className="flex-1">
            {x.ordem}
          </span>
        ))}
      </div>
      <p className="mt-2 text-[11px] leading-snug text-[var(--texto-fraco)]">
        Conjunto em {pct(media)} (tracejado). Diferença entre o décimo 10 e o
        décimo 1:{" "}
        <strong className="text-[var(--texto)]">
          {pp(d.biometria?.amplitude_entre_decis ?? 0)}
        </strong>
        .
      </p>
    </div>
  );
}

/**
 * Chegada dos boletins à totalização, em caixas de dez minutos.
 *
 * É o gráfico que transforma "houve uma pausa" em medida: se a transmissão
 * parou, a série cai a zero e volta, e a hora aparece no eixo. O bloco da
 * janela, logo abaixo, compara o voto do que chegou naquele intervalo com o
 * de todo o resto.
 */
function Chegada({ d, reduzido }: { d: UrnaResposta; reduzido: boolean }) {
  const serie = d.cronologia?.chegada ?? [];
  const j = d.janela;

  const { pico, vazios } = useMemo(() => {
    const p = serie.reduce((m, x) => Math.max(m, x.secoes), 0);
    // Caixas de dez minutos ausentes entre a primeira e a última: é onde a
    // transmissão esteve parada.
    let faltando = 0;
    for (let i = 1; i < serie.length; i += 1) {
      const dt =
        (new Date(serie[i].instante).getTime() -
          new Date(serie[i - 1].instante).getTime()) /
        60000;
      if (dt > 10) faltando += Math.round(dt / 10) - 1;
    }
    return { pico: p, vazios: faltando };
  }, [serie]);

  if (!serie.length) return null;

  const altura = 120;
  const primeiro = new Date(serie[0].instante);
  const ultimo = new Date(serie[serie.length - 1].instante);

  return (
    <div className="border border-[var(--borda)] p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--texto)]">
        Chegada dos boletins à totalização
      </p>
      <p className="mt-0.5 text-[10px] leading-snug text-[var(--texto-fraco)]">
        Caixas de dez minutos, do horário de recebimento de cada boletim. Pico
        de {inteiro(pico)} seções numa caixa
        {vazios > 0 && ` · ${inteiro(vazios)} caixas sem nenhuma chegada`}.
      </p>

      <svg
        viewBox={`0 0 ${serie.length} ${altura}`}
        preserveAspectRatio="none"
        className="mt-2 w-full"
        style={{ height: altura }}
        role="img"
        aria-label="Histograma de chegada dos boletins"
      >
        {serie.map((x, i) => {
          const h = (x.secoes / (pico || 1)) * altura;
          const dentro =
            j &&
            x.instante >= j.inicio &&
            x.instante <= j.fim;
          return (
            <rect
              key={x.instante}
              x={i}
              y={altura - h}
              width={1}
              height={h}
              fill={dentro ? "var(--amarelo)" : "var(--azul)"}
              opacity={dentro ? 0.95 : 0.6}
              style={
                reduzido
                  ? undefined
                  : { transition: "height 400ms", transformOrigin: "bottom" }
              }
            />
          );
        })}
      </svg>
      <div className="flex justify-between font-mono text-[9px] text-[var(--texto-fraco)]">
        <span>{primeiro.toLocaleString("pt-BR")}</span>
        <span>{ultimo.toLocaleString("pt-BR")}</span>
      </div>

      {j && (
        <div className="mt-2 border-t border-[var(--borda)] pt-2 text-[11px] leading-snug text-[var(--texto-fraco)]">
          Na janela destacada chegaram{" "}
          <strong className="text-[var(--texto)]">
            {inteiro(j.dentro.secoes)}
          </strong>{" "}
          seções ({pct(j.dentro.secoes / (j.dentro.secoes + j.fora.secoes), 2)}{" "}
          do total), com{" "}
          <strong className="text-[var(--texto)]">
            {pct(j.fatia_dentro)}
          </strong>{" "}
          para a referência, contra {pct(j.fatia_fora)} fora dela —{" "}
          <strong className="text-[var(--texto)]">
            {pp(j.fatia_dentro - j.fatia_fora)}
          </strong>
          .
        </div>
      )}
    </div>
  );
}

/** Uma linha por UF: taxa, correlação e os tempos medianos da própria UF. */
function PorUf({ d }: { d: UrnaResposta }) {
  const bio = d.biometria?.por_uf ?? [];
  const cron = new Map(
    (d.cronologia?.por_uf ?? []).map((x) => [x.uf, x]),
  );

  if (!bio.length) return null;

  const ordenado = [...bio].sort((a, b) => b.taxa - a.taxa);

  return (
    <div className="border border-[var(--borda)] p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--texto)]">
        Por estado
      </p>
      <p className="mt-0.5 text-[10px] leading-snug text-[var(--texto-fraco)]">
        O encerramento é comparado dentro da própria UF, nunca com hora fixa: o
        relógio da urna é local e o país tem quatro fusos.
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-[11px]">
          <thead className="text-left text-[var(--texto-fraco)]">
            <tr>
              <th className="py-1 pr-2 font-normal">UF</th>
              <th className="py-1 pr-2 text-right font-normal">Seções</th>
              <th className="py-1 pr-2 text-right font-normal">Biometria</th>
              <th className="py-1 pr-2 text-right font-normal">r</th>
              <th className="py-1 pr-2 text-right font-normal">Encerra</th>
              <th className="py-1 pr-2 text-right font-normal">Emissão</th>
              <th className="py-1 pr-2 text-right font-normal">Transmissão</th>
              <th className="py-1 text-right font-normal">Fora da curva</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {ordenado.map((x) => {
              const c = cron.get(x.uf);
              return (
                <tr
                  key={x.uf}
                  className="border-t border-[var(--borda)] text-[var(--texto)]"
                >
                  <td className="py-1 pr-2">{x.uf}</td>
                  <td className="py-1 pr-2 text-right">{inteiro(x.secoes)}</td>
                  <td className="py-1 pr-2 text-right">{pct(x.taxa, 1)}</td>
                  <td
                    className="py-1 pr-2 text-right"
                    style={{
                      color:
                        Math.abs(x.correlacao) >= 0.3
                          ? "var(--vermelho)"
                          : undefined,
                    }}
                  >
                    {x.correlacao.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </td>
                  <td className="py-1 pr-2 text-right">
                    {c ? hora(c.encerramento_mediano) : "—"}
                  </td>
                  <td className="py-1 pr-2 text-right">
                    {c ? `${Math.round(c.emissao_mediana)} min` : "—"}
                  </td>
                  <td className="py-1 pr-2 text-right">
                    {c
                      ? `${(c.transmissao_mediana / 60).toLocaleString("pt-BR", {
                          maximumFractionDigits: 1,
                        })} h`
                      : "—"}
                  </td>
                  <td className="py-1 text-right text-[var(--texto-fraco)]">
                    {inteiro(x.discrepantes)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** As seções sinalizadas, agrupadas por teste. Lista, não acusação. */
function Achados({ d }: { d: UrnaResposta }) {
  const grupos: { titulo: string; nota: string; itens: AchadoUrna[] }[] = [
    {
      titulo: "Biometria acima do município",
      nota: "comparada com as demais seções da mesma cidade",
      itens: d.biometria?.discrepantes ?? [],
    },
    {
      titulo: "Encerramento fora da curva da UF",
      nota: "urna encerrada muito depois das vizinhas do mesmo estado",
      itens: d.cronologia?.encerramento_tardio ?? [],
    },
    {
      titulo: "Transmissão lenta",
      nota: "boletim emitido e demorou a chegar à totalização",
      itens: d.cronologia?.transmissao_lenta ?? [],
    },
    {
      titulo: "Carga no dia do pleito",
      nota: `pleito tomado como ${d.pleito?.slice(0, 10) ?? "—"} · ${inteiro(d.equipamento?.carga_na_vespera ?? 0)} na véspera, que é rotina`,
      itens: d.equipamento?.carga_tardia ?? [],
    },
  ].filter((g) => g.itens.length > 0);

  if (!grupos.length) {
    return (
      <p className="border border-[var(--borda)] p-3 text-[11px] leading-snug text-[var(--texto-fraco)]">
        Nenhuma seção sinalizada por estes testes.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {grupos.map((g) => (
        <div key={g.titulo} className="border border-[var(--borda)] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--texto)]">
            {g.titulo} · {inteiro(g.itens.length)}
          </p>
          <p className="mt-0.5 text-[10px] leading-snug text-[var(--texto-fraco)]">
            {g.nota}
          </p>
          <ul className="mt-2 flex flex-col gap-1">
            {g.itens.slice(0, 12).map((a) => (
              <li
                key={`${a.chave}-${a.tipo}`}
                className="flex flex-wrap items-baseline gap-x-2 border-t border-[var(--borda)] pt-1 text-[11px]"
              >
                <span className="font-mono text-[var(--texto)]">
                  {a.uf} · {a.municipio} · z{a.zona} s{a.secao}
                </span>
                <span className="text-[var(--texto-fraco)]">{a.detalhe}</span>
                {a.escore > 0 && (
                  <span className="ml-auto font-mono text-[10px] text-[var(--texto-fraco)]">
                    z {a.escore.toLocaleString("pt-BR", {
                      maximumFractionDigits: 1,
                    })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * Biometria pareada: a mesma seção nos dois turnos.
 *
 * ## Por que este é o teste forte desta seção
 *
 * A taxa de biometria contornada varia muito entre lugares por motivo
 * legítimo — digital gasta de trabalho manual, população idosa, cadastro
 * antigo, lote de equipamento pior. Comparar bairros distantes mistura tudo
 * isso com o que se quer medir, e é por isso que a correlação nacional é um
 * teste fraco por construção.
 *
 * A mesma seção, nos dois turnos, tem a mesma população e a mesma digital,
 * quinze dias depois. Pareando, a variação estrutural cancela.
 *
 * As barras são divergentes em torno do zero porque a grandeza do eixo é um
 * deslocamento com sinal: para cima o candidato ganhou, para baixo perdeu.
 */
export function UrnaPareada({ d }: { d: UrnaPareadaResposta }) {
  const { reduzido } = useMovimentoReduzido();

  if (!d.disponivel) {
    return (
      <p className="border border-[var(--borda)] p-3 text-[11px] leading-snug text-[var(--texto-fraco)]">
        Exige as seções dos dois turnos com os campos de urna
        {d.motivo ? ` — ${d.motivo}` : ""}. Rode
        <span className="mx-1 font-mono">tools/bu_secoes.py</span>
        para o turno que faltar.
      </p>
    );
  }

  const decis = d.decis ?? [];
  const alvo = d.alvo ?? "";
  const cor = corCandidato(alvo).cor;

  /**
   * As barras mostram o desvio de cada décimo em relação à deriva nacional,
   * e não o deslocamento absoluto.
   *
   * Desenhado em absoluto, o gráfico era inútil: os dez décimos valem entre
   * +2,70 e +3,07 pontos, então as dez barras saíam da mesma altura e a
   * figura não dizia nada. O que o teste mede é a DIFERENÇA entre os décimos
   * — se as seções onde a biometria falhou mais andaram diferente das
   * outras. Subtraindo a deriva comum, a linha do zero passa a ser "andou
   * como o país" e qualquer gradiente aparece. O valor absoluto continua no
   * tooltip e na legenda.
   */
  const deriva =
    decis.reduce((s, x) => s + x.delta_fatia * x.votos, 0) /
    (decis.reduce((s, x) => s + x.votos, 0) || 1);
  const desvio = (x: { delta_fatia: number }) => x.delta_fatia - deriva;
  const extremo = Math.max(...decis.map((x) => Math.abs(desvio(x))), 0.0005);
  const altura = 160;
  const meio = altura / 2;

  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-2 md:grid-cols-4">
        <Cartao
          titulo="Seções pareadas"
          valor={inteiro(d.utilizaveis ?? 0)}
          nota={`${inteiro(d.secoes_sem_par ?? 0)} sem par · ${inteiro(d.secoes_sem_biometria ?? 0)} sem biometria`}
          neutro
        />
        <Cartao
          titulo="Taxa de biometria contornada"
          valor={`${pct(d.taxa_1 ?? 0, 2)} → ${pct(d.taxa_2 ?? 0, 2)}`}
          nota={`variação mediana por seção ${pp(d.delta_taxa_mediano ?? 0)}`}
          neutro
        />
        <Cartao
          titulo="Correlação com o deslocamento"
          valor={(d.correlacao ?? 0).toLocaleString("pt-BR", {
            minimumFractionDigits: 3,
            maximumFractionDigits: 3,
          })}
          nota="r perto de 0 significa que a porta não moveu voto"
          ok={Math.abs(d.correlacao ?? 0) < 0.3}
        />
        <Cartao
          titulo="Décimo 10 menos décimo 1"
          valor={pp(d.amplitude_entre_decis ?? 0)}
          nota={`deslocamento mediano geral ${pp(d.delta_fatia_mediano ?? 0)}`}
          ok={Math.abs(d.amplitude_entre_decis ?? 0) < 0.01}
        />
      </div>

      <div className="border border-[var(--borda)] p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--texto)]">
          Deslocamento do voto por décimo de aumento da biometria contornada
        </p>
        <p className="mt-0.5 text-[10px] leading-snug text-[var(--texto-fraco)]">
          Seções ordenadas pelo quanto a conferência de identidade passou a
          falhar mais do 1º para o 2º turno. A linha do zero é a deriva
          nacional de {pp(deriva)} na fatia de {nomeExibicao(alvo, alvo)} entre
          os dois finalistas; as barras são o quanto cada décimo se afastou
          dela. Barras curtas significam que todos os décimos andaram junto.
        </p>

        <div
          className="relative mt-3 flex items-stretch gap-1"
          style={{ height: altura }}
        >
          <div
            className="absolute inset-x-0 border-t border-[var(--texto-fraco)]"
            style={{ top: meio }}
          />
          {decis.map((x) => {
            const v = desvio(x);
            const h = (Math.abs(v) / extremo) * (meio - 10);
            const positivo = v >= 0;
            return (
              <div
                key={x.ordem}
                className="relative flex-1"
                title={
                  `Décimo ${x.ordem} · biometria ${pp(x.delta_taxa_minimo)} a ` +
                  `${pp(x.delta_taxa_maximo)} · ${inteiro(x.secoes)} seções · ` +
                  `${inteiro(x.votos)} votos · voto ${pp(x.delta_fatia)} ` +
                  `(${pp(v)} contra a deriva nacional)`
                }
              >
                <div
                  className="absolute inset-x-0"
                  style={{
                    height: h,
                    top: positivo ? meio - h : meio,
                    background: positivo ? cor : "var(--texto-fraco)",
                    opacity: 0.85,
                    transition: reduzido ? undefined : "height 400ms",
                  }}
                />
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex gap-1 text-center font-mono text-[9px] text-[var(--texto-fraco)]">
          {decis.map((x) => (
            <span key={x.ordem} className="flex-1">
              {x.ordem}
            </span>
          ))}
        </div>

        <p className="mt-2 text-[11px] leading-snug text-[var(--texto-fraco)]">
          {d.leitura}
        </p>
      </div>

      {(d.discrepantes?.length ?? 0) > 0 && (
        <div className="border border-[var(--borda)] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--texto)]">
            Seções com as duas grandezas subindo ·{" "}
            {inteiro(d.discrepantes_total ?? 0)}
          </p>
          <p className="mt-0.5 text-[10px] leading-snug text-[var(--texto-fraco)]">
            Marcadas só quando a biometria contornada sobe fora da curva da UF
            <strong className="text-[var(--texto)]"> e </strong>o voto anda na
            mesma direção. Biometria em alta sem deslocamento é mesa que teve
            mais trabalho, não achado.
          </p>
          <ul className="mt-2 flex flex-col gap-1">
            {(d.discrepantes ?? []).slice(0, 12).map((a) => (
              <li
                key={a.chave}
                className="flex flex-wrap items-baseline gap-x-2 border-t border-[var(--borda)] pt-1 text-[11px]"
              >
                <span className="font-mono text-[var(--texto)]">
                  {a.uf} · {a.municipio} · z{a.zona} s{a.secao}
                </span>
                <span className="text-[var(--texto-fraco)]">{a.detalhe}</span>
                <span className="ml-auto font-mono text-[10px] text-[var(--texto-fraco)]">
                  z{" "}
                  {a.escore.toLocaleString("pt-BR", {
                    maximumFractionDigits: 1,
                  })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Cartão de veredicto, com as três cores do resto da auditoria. */
function Cartao({
  titulo,
  valor,
  nota,
  ok,
  neutro,
}: {
  titulo: string;
  valor: string;
  nota: string;
  ok?: boolean;
  neutro?: boolean;
}) {
  return (
    <div className="border border-[var(--borda)] p-3">
      <p className="text-[11px] leading-snug text-[var(--texto-fraco)]">
        {titulo}
      </p>
      <p
        className="mt-1.5 font-mono text-[17px] font-bold leading-none"
        style={{
          color: neutro
            ? "var(--texto)"
            : ok
              ? "var(--verde-claro)"
              : "var(--vermelho)",
        }}
      >
        {valor}
      </p>
      <p className="mt-1 text-[10px] leading-snug text-[var(--texto-fraco)]">
        {nota}
      </p>
    </div>
  );
}
