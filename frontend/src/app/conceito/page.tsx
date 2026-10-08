"use client";

import { useEffect, useMemo, useState } from "react";
import { AMBIENTES, type Ambiente, type ResumoUf } from "@/lib/api";
import { dataHora, inteiro, paraNumero, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { useNacional } from "@/hooks/useNacional";

/**
 * Estudo de interface seguindo as Human Interface Guidelines da Apple.
 *
 * Página paralela, para comparação: consome exatamente os mesmos dados ao vivo
 * do painel principal, então a diferença é só de linguagem visual.
 *
 * Os três princípios da HIG, aplicados:
 *
 * - Clareza: tipografia grande com tracking fechado, hierarquia por tamanho e
 *   peso, e espaço em branco generoso. Nada compete pela atenção.
 * - Deferência: o cromo recua. Sem molduras, sem grades, sem animação
 *   ambiental — a cor existe apenas onde carrega dado.
 * - Profundidade: camadas separadas por sombra suave e raio generoso, não por
 *   borda.
 *
 * Nenhuma marca, ícone ou fonte proprietária da Apple é usada. A pilha de
 * fontes do sistema entrega SF Pro em aparelhos Apple e recua para a fonte
 * nativa nos demais, que é o caminho recomendado pela própria HIG.
 *
 * A regra do projeto continua valendo mesmo num estudo visual: dado oficial e
 * cálculo nosso aparecem distinguidos (§17 da especificação).
 */

const FONTE_SISTEMA =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif';

export default function Conceito() {
  const [ambiente, setAmbiente] = useState<Ambiente>(AMBIENTES[0]);
  const { resultado, ufs, status, semDados } = useNacional(ambiente);

  const porNumero = new Map((resultado?.candidatos ?? []).map((c) => [c.numero, c]));
  const esquerda = porNumero.get("13");
  const direita = porNumero.get("22");

  const lista = useMemo(
    () => [...ufs.values()].sort((a, b) => b.votos_validos - a.votos_validos),
    [ufs],
  );

  // Este estudo é sempre claro, independente do tema escolhido no painel.
  useEffect(() => {
    const raiz = document.documentElement;
    raiz.style.setProperty("color-scheme", "light");
    return () => {
      raiz.style.removeProperty("color-scheme");
    };
  }, []);

  return (
    <main
      className="min-h-screen bg-[#f5f5f7] px-6 py-10 text-[#1d1d1f]"
      style={{ fontFamily: FONTE_SISTEMA }}
    >
      <div className="mx-auto max-w-[1100px]">
        {/* ── Cabeçalho ──────────────────────────────────────────── */}
        <header className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[44px] font-semibold leading-none tracking-[-0.022em]">
              Apuração
            </h1>
            <p className="mt-2 text-[17px] leading-snug text-[#6e6e73]">
              Presidente da República · dados oficiais do TSE
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-full bg-white p-1 shadow-[0_1px_3px_rgba(0,0,0,.08)]">
            {AMBIENTES.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setAmbiente(a)}
                aria-pressed={ambiente.id === a.id}
                className={`rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors ${
                  ambiente.id === a.id
                    ? "bg-[#1d1d1f] text-white"
                    : "text-[#6e6e73] hover:text-[#1d1d1f]"
                }`}
              >
                {a.rotulo}
              </button>
            ))}
          </div>
        </header>

        {ambiente.sintetico && (
          <div className="mb-6 rounded-2xl bg-[#fff8e1] px-5 py-3 text-[14px] text-[#8a6d00]">
            Ambiente simulado — dado sintético de ensaio. Não é resultado
            oficial.
          </div>
        )}

        {semDados ? (
          <Cartao>
            <div className="py-20 text-center">
              <p className="text-[28px] font-semibold tracking-[-0.02em]">
                Aguardando divulgação
              </p>
              <p className="mt-2 text-[17px] text-[#6e6e73]">
                {ambiente.nota ?? "Sem dados para este pleito."}
              </p>
            </div>
          </Cartao>
        ) : !resultado ? (
          <Cartao>
            <p className="py-20 text-center text-[17px] text-[#6e6e73]">
              Carregando…
            </p>
          </Cartao>
        ) : (
          <>
            {/* ── Candidatos ───────────────────────────────────── */}
            <section className="mb-6 grid gap-6 md:grid-cols-2">
              {[esquerda, direita].map((c) =>
                c ? <CartaoCandidato key={c.numero} candidato={c} /> : null,
              )}
            </section>

            {/* ── Diferença ────────────────────────────────────── */}
            <Cartao className="mb-6">
              <div className="flex flex-wrap items-baseline justify-between gap-4">
                <div>
                  <p className="text-[13px] uppercase tracking-[0.06em] text-[#6e6e73]">
                    Diferença
                  </p>
                  <p className="mt-1 text-[40px] font-semibold leading-none tracking-[-0.022em]">
                    {inteiro(resultado.derivado.diferenca_absoluta)}
                  </p>
                  <p className="mt-1 text-[15px] text-[#6e6e73]">
                    {resultado.derivado.diferenca_percentual
                      ? `${resultado.derivado.diferenca_percentual.replace(".", ",")} pontos percentuais`
                      : "indisponível"}
                  </p>
                </div>
                <Etiqueta tom="calculo">Cálculo</Etiqueta>
              </div>

              <div className="mt-6 flex h-3 overflow-hidden rounded-full bg-[#e8e8ed]">
                {[esquerda, direita].map((c, i) => {
                  if (!c) return null;
                  const total = (esquerda?.votos ?? 0) + (direita?.votos ?? 0);
                  const fatia = total > 0 ? (c.votos / total) * 100 : 50;
                  return (
                    <div
                      key={c.numero}
                      className="h-full transition-[width] duration-700"
                      style={{
                        width: `${fatia}%`,
                        background: corCandidato(c.numero).cor,
                        marginLeft: i === 1 ? "2px" : 0,
                      }}
                    />
                  );
                })}
              </div>
            </Cartao>

            {/* ── Totalização ──────────────────────────────────── */}
            <Cartao className="mb-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-[13px] uppercase tracking-[0.06em] text-[#6e6e73]">
                    Seções totalizadas
                  </p>
                  <p className="mt-1 text-[56px] font-semibold leading-none tracking-[-0.025em]">
                    {percentual(resultado.secoes.percentual)}
                  </p>
                  <p className="mt-2 text-[15px] text-[#6e6e73]">
                    {inteiro(resultado.secoes.totalizadas)} de{" "}
                    {inteiro(resultado.secoes.totais)}
                  </p>
                </div>
                <Etiqueta tom="oficial">Dado oficial</Etiqueta>
              </div>

              <div className="mt-6 h-3 overflow-hidden rounded-full bg-[#e8e8ed]">
                <div
                  className="h-full rounded-full bg-[#1d1d1f] transition-[width] duration-700"
                  style={{ width: `${paraNumero(resultado.secoes.percentual)}%` }}
                />
              </div>

              <dl className="mt-8 grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-4">
                {(
                  [
                    ["Válidos", resultado.votos.validos],
                    ["Brancos", resultado.votos.brancos],
                    ["Nulos", resultado.votos.nulos],
                    ["Abstenção", resultado.eleitorado.abstencao],
                  ] as const
                ).map(([rotulo, valor]) => (
                  <div key={rotulo}>
                    <dt className="text-[13px] text-[#6e6e73]">{rotulo}</dt>
                    <dd className="mt-1 text-[22px] font-semibold tracking-[-0.015em]">
                      {inteiro(valor)}
                    </dd>
                  </div>
                ))}
              </dl>
            </Cartao>

            {/* ── Estados ──────────────────────────────────────── */}
            {lista.length > 0 && (
              <Cartao>
                <div className="mb-6 flex items-center justify-between">
                  <h2 className="text-[24px] font-semibold tracking-[-0.018em]">
                    Por estado
                  </h2>
                  <Etiqueta tom="oficial">Dado oficial</Etiqueta>
                </div>
                <ul>
                  {lista.map((u, i) => (
                    <LinhaUf key={u.uf} uf={u} primeira={i === 0} />
                  ))}
                </ul>
              </Cartao>
            )}
          </>
        )}

        <footer className="mt-10 text-[13px] leading-relaxed text-[#86868b]">
          <p>
            Estudo de interface seguindo as Human Interface Guidelines. Página
            paralela ao painel de monitoramento, com os mesmos dados.
          </p>
          <p className="mt-1">
            Última coleta registrada: {dataHora(status?.ultima_coleta)}.
          </p>
        </footer>
      </div>
    </main>
  );
}

function Cartao({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-[18px] bg-white p-8 shadow-[0_1px_3px_rgba(0,0,0,.06),0_8px_24px_-12px_rgba(0,0,0,.12)] ${className}`}
    >
      {children}
    </section>
  );
}

/** Etiqueta de origem. Discreta, mas presente: a regra §17 não é estética. */
function Etiqueta({
  tom,
  children,
}: {
  tom: "oficial" | "calculo";
  children: React.ReactNode;
}) {
  const estilo =
    tom === "oficial"
      ? "bg-[#e8f5ec] text-[#0a7d32]"
      : "bg-[#eaf2fd] text-[#0a5fc2]";
  return (
    <span
      className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-medium ${estilo}`}
    >
      {children}
    </span>
  );
}

function CartaoCandidato({
  candidato,
}: {
  candidato: NonNullable<ReturnType<typeof Map.prototype.get>>;
}) {
  const [foto, setFoto] = useState<string | null>(null);
  const cor = corCandidato(candidato.numero);
  const nome = nomeExibicao(candidato.numero, candidato.nome);

  useEffect(() => {
    fetch("/fotos/indice.json")
      .then((r) => r.json())
      .then((i) => setFoto(i?.[candidato.numero]?.foto ?? null))
      .catch(() => undefined);
  }, [candidato.numero]);

  return (
    <Cartao>
      <div className="flex items-center gap-5">
        <div className="h-[92px] w-[92px] shrink-0 overflow-hidden rounded-full bg-[#e8e8ed]">
          {foto ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={foto} alt={nome} className="h-full w-full object-cover" />
          ) : null}
        </div>
        <div className="min-w-0">
          <h2 className="text-[26px] font-semibold leading-tight tracking-[-0.018em]">
            {nome}
          </h2>
          <p className="mt-1 text-[15px] text-[#6e6e73]">
            {candidato.partido} · {candidato.numero}
          </p>
        </div>
      </div>

      <p
        className="mt-7 text-[68px] font-semibold leading-none tracking-[-0.03em]"
        style={{ color: cor.cor }}
      >
        {percentual(candidato.percentual)}
      </p>
      <p className="mt-2 text-[17px] text-[#6e6e73]">
        {inteiro(candidato.votos)} votos
      </p>
    </Cartao>
  );
}

function LinhaUf({ uf, primeira }: { uf: ResumoUf; primeira: boolean }) {
  const cor = corCandidato(uf.lider_numero);
  return (
    <li
      className={`flex items-center gap-4 py-3 ${
        primeira ? "" : "border-t border-[#e8e8ed]"
      }`}
    >
      <span className="w-9 shrink-0 text-[15px] font-semibold">
        {uf.uf.toUpperCase()}
      </span>
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full"
        style={{ background: cor.cor }}
      />
      <span className="min-w-0 flex-1 truncate text-[15px] text-[#6e6e73]">
        {nomeExibicao(uf.lider_numero ?? "", uf.lider_nome ?? "")}
      </span>
      <span className="w-20 shrink-0 text-right text-[15px] font-medium">
        {percentual(uf.lider_percentual)}
      </span>
      <span className="w-20 shrink-0 text-right text-[13px] text-[#86868b]">
        {percentual(uf.percentual_totalizado)}
      </span>
    </li>
  );
}
