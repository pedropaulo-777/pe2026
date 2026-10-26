"use client";

import type { BoletinsResposta, ForenseResposta, TesteForense } from "@/lib/api";
import { inteiro } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";

const COR_CLASSE: Record<string, string> = {
  NORMAL: "var(--verde-claro)",
  ATENCAO: "var(--amarelo)",
  DESVIO_ESTATISTICO: "var(--vermelho)",
  NAO_APLICAVEL: "var(--texto-fraco)",
};

/**
 * Reconciliação entre as duas origens do TSE.
 *
 * É o único teste de toda a auditoria que compara **duas origens diferentes**
 * em vez de verificar uma origem contra ela mesma. A divulgação vem de
 * `resultados.tse.jus.br`, durante a noite; o boletim vem do pacote de dados
 * abertos, publicado depois, por outro caminho.
 *
 * Divergência aqui é achado forte. Convergência é necessária e **não
 * suficiente**: se a adulteração estivesse antes dos dois produtos, ambos
 * repetiriam o mesmo erro em perfeita harmonia.
 */
export function Boletins({ d }: { d: BoletinsResposta }) {
  if (!d.disponivel) {
    return (
      <p className="border border-[var(--borda)] p-3 text-[11px] leading-snug text-[var(--texto-fraco)]">
        Boletins ainda não carregados para este turno. O pacote de dados
        abertos do TSE é publicado dias depois do pleito.
      </p>
    );
  }
  return (
    <div className="border border-[var(--borda)]">
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="border-b border-[var(--borda)] text-[var(--texto-fraco)]">
            <th className="p-2 text-left font-normal">campo</th>
            <th className="p-2 text-right font-normal">boletins (seção)</th>
            <th className="p-2 text-right font-normal">divulgação (noite)</th>
            <th className="p-2 text-right font-normal">diferença</th>
          </tr>
        </thead>
        <tbody>
          {(d.comparacao ?? []).map((c) => (
            <tr key={c.campo} className="border-b border-[var(--borda)]">
              <td className="p-2">{c.campo}</td>
              <td className="p-2 text-right font-mono">{inteiro(c.boletim)}</td>
              <td className="p-2 text-right font-mono">
                {inteiro(c.divulgacao)}
              </td>
              <td
                className="p-2 text-right font-mono font-bold"
                style={{
                  color: c.confere ? "var(--verde-claro)" : "var(--vermelho)",
                }}
              >
                {c.diferenca === 0 ? "0" : inteiro(c.diferenca)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Impressão digital de Klimek: comparecimento × votação, por seção.
 *
 * Cada célula conta quantas urnas caem naquele par. Em eleição limpa a nuvem
 * é única e aproximadamente redonda. Dois formatos são sinais:
 *
 * - **Rastro na diagonal** rumo ao canto superior direito — enchimento
 *   incremental de urnas que já existiam: cada voto somado sobe o
 *   comparecimento e a fatia do beneficiário ao mesmo tempo.
 * - **Aglomerado destacado** naquele canto — seções inteiras substituídas,
 *   com comparecimento quase total e votação quase unânime.
 *
 * O canto é marcado na tela para que ele não dependa de alguém saber onde
 * olhar.
 */
export function ImpressaoDigital({ d }: { d: ForenseResposta }) {
  const g = d.impressao_digital;
  if (!g || g.secoes === 0) return null;
  const passos = g.passos;
  const max = Math.max(...g.grade.flat(), 1);
  const lado = 13;
  const cor = corCandidato(g.candidato);

  return (
    <div className="flex flex-wrap items-start gap-5 border border-[var(--borda)] p-3">
      <div>
        <svg
          width={passos * lado + 34}
          height={passos * lado + 30}
          role="img"
          aria-label="Distribuição conjunta de comparecimento e votação por seção"
        >
          {g.grade.map((linha, i) =>
            linha.map((v, j) => (
              <rect
                key={`${i}-${j}`}
                x={30 + j * lado}
                y={(passos - 1 - i) * lado}
                width={lado}
                height={lado}
                // Raiz quarta em vez de linear: a distribuição é muito
                // concentrada, e numa escala linear tudo fora do pico vira
                // preto — inclusive um aglomerado pequeno no canto, que é
                // justamente o que o gráfico existe para mostrar.
                fill={
                  v === 0
                    ? "var(--trilho)"
                    : `color-mix(in srgb, ${cor.forte} ${Math.pow(v / max, 0.25) * 100}%, var(--fundo))`
                }
              />
            )),
          )}
          {/* Canto suspeito: comparecimento e votação ambos acima de 90%. */}
          <rect
            x={30 + passos * 0.9 * lado}
            y={0}
            width={passos * 0.1 * lado}
            height={passos * 0.1 * lado}
            fill="none"
            stroke="var(--amarelo)"
            strokeWidth="1.5"
            strokeDasharray="3 2"
          />
          <text x="0" y="10" fontSize="9" fill="var(--texto-fraco)">
            100%
          </text>
          <text
            x="0"
            y={passos * lado}
            fontSize="9"
            fill="var(--texto-fraco)"
          >
            0%
          </text>
          <text
            x="30"
            y={passos * lado + 14}
            fontSize="9"
            fill="var(--texto-fraco)"
          >
            0%
          </text>
          <text
            x={30 + passos * lado - 24}
            y={passos * lado + 14}
            fontSize="9"
            fill="var(--texto-fraco)"
          >
            100%
          </text>
          <text
            x="30"
            y={passos * lado + 26}
            fontSize="9"
            fill="var(--texto-fraco)"
          >
            comparecimento da seção →
          </text>
        </svg>
      </div>
      <div className="max-w-[46ch] flex-1">
        <p className="text-[11px] leading-snug text-[var(--texto)]">
          Cada célula conta quantas urnas tiveram aquele comparecimento (eixo
          horizontal) e aquela votação em{" "}
          <strong style={{ color: cor.forte }}>
            {nomeExibicao(g.candidato, g.candidato)}
          </strong>{" "}
          (eixo vertical). {inteiro(g.secoes)} seções.
        </p>
        <p className="mt-2 text-[11px] leading-snug text-[var(--texto-fraco)]">
          Nuvem única e arredondada é o esperado. Um rastro esticado rumo ao
          canto tracejado indica enchimento incremental de urnas; um
          aglomerado separado ali indica seções substituídas inteiras.
        </p>
        <p className="mt-2 text-[11px]">
          No canto (acima de 90% nos dois eixos):{" "}
          <strong
            style={{
              color:
                g.pct_canto > 1 ? "var(--vermelho)" : "var(--verde-claro)",
            }}
          >
            {inteiro(g.canto)} seções ({g.pct_canto.toLocaleString("pt-BR", {
              maximumFractionDigits: 3,
            })}
            %)
          </strong>
        </p>
      </div>
    </div>
  );
}

export function Teste({ t }: { t: TesteForense }) {
  return (
    <div
      className="border p-3"
      style={{ borderColor: COR_CLASSE[t.classe] ?? "var(--borda)" }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[12px] font-bold">{t.nome}</p>
        <span
          className="px-1.5 py-px text-[9px] font-bold text-black"
          style={{ background: COR_CLASSE[t.classe] ?? "var(--borda)" }}
        >
          {t.classe.replace("_", " ")}
        </span>
      </div>
      <p className="mt-1.5 font-mono text-[20px] font-bold leading-none">
        {t.valor.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}
      </p>
      <p className="mt-1 text-[10px] text-[var(--texto-fraco)]">
        esperado: {t.esperado}
      </p>
      <p className="mt-1.5 text-[11px] leading-snug text-[var(--texto)]">
        {t.leitura}
      </p>
    </div>
  );
}

/** Correlação comparecimento × voto, por UF. */
export function CorrelacoesPorUf({ d }: { d: ForenseResposta }) {
  const ufs = [...d.ufs].sort((a, b) => b.correlacao - a.correlacao);
  if (ufs.length === 0) return null;
  const extremo = Math.max(0.5, ...ufs.map((u) => Math.abs(u.correlacao)));
  return (
    <div className="border border-[var(--borda)] p-3">
      <p className="mb-2 text-[11px] leading-snug text-[var(--texto-fraco)]">
        Dentro de cada estado, o comparecimento da seção prediz em quem se
        vota? Perto de zero é o esperado. Rodado por UF de propósito: entre
        Roraima e São Paulo há diferença regional genuína que inflaria a
        correlação sem que nada de errado tivesse acontecido.
      </p>
      <div className="flex flex-col gap-0.5">
        {ufs.map((u) => {
          const largura = (Math.abs(u.correlacao) / extremo) * 50;
          const positivo = u.correlacao >= 0;
          return (
            <div key={u.uf} className="flex items-center gap-2">
              <span className="w-7 font-mono text-[10px] text-[var(--texto-fraco)]">
                {u.uf}
              </span>
              <div className="relative h-3 flex-1 bg-[var(--trilho)]">
                <div className="absolute left-1/2 top-0 h-full w-px bg-[var(--borda)]" />
                <div
                  className="absolute top-0 h-full"
                  style={{
                    left: positivo ? "50%" : `${50 - largura}%`,
                    width: `${largura}%`,
                    background: COR_CLASSE[u.classe] ?? "var(--azul)",
                  }}
                />
              </div>
              <span className="w-14 text-right font-mono text-[10px]">
                {u.correlacao.toLocaleString("pt-BR", {
                  minimumFractionDigits: 3,
                  maximumFractionDigits: 3,
                })}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Violações aritméticas: o único achado sem causa benigna possível. */
export function Impossibilidades({ d }: { d: ForenseResposta }) {
  const total = d.impossibilidades_total ?? 0;
  const lista = d.impossibilidades ?? [];
  return (
    <div
      className="border p-3"
      style={{
        borderColor: total > 0 ? "var(--vermelho)" : "var(--verde)",
      }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[12px] font-bold">
          Seções aritmeticamente impossíveis
        </p>
        <span
          className="px-1.5 py-px text-[9px] font-bold text-black"
          style={{
            background: total > 0 ? "var(--vermelho)" : "var(--verde)",
          }}
        >
          {total > 0 ? `${inteiro(total)} ENCONTRADAS` : "NENHUMA"}
        </span>
      </div>
      <p className="mt-1 text-[11px] leading-snug text-[var(--texto-fraco)]">
        Mais gente comparecendo do que eleitor apto na seção, ou mais voto do
        que gente presente. Não é estatística, é aritmética: qualquer
        ocorrência é erro de dado ou adulteração, sem terceira hipótese. É o
        único teste desta página cujo achado não admite causa benigna.
      </p>
      {lista.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1">
          {lista.slice(0, 12).map((i) => (
            <li key={`${i.uf}-${i.municipio}-${i.zona}-${i.secao}-${i.tipo}`}>
              <span className="font-mono text-[11px] text-[var(--vermelho)]">
                {i.uf} · mun {i.municipio} · zona {i.zona} · seção {i.secao}
              </span>
              <span className="ml-2 text-[11px] text-[var(--texto-fraco)]">
                {i.detalhe}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
