"use client";

import { useEffect, useState } from "react";

import {
  criarApi,
  type Ambiente,
  type ResultadoAbrangencia,
  type ResumoPais,
} from "@/lib/api";
import { dataHora, inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";

/**
 * Apuração do exterior.
 *
 * O TSE publica o voto de fora do país na abrangência `zz`, que já é coletada
 * junto com as 27 UFs — não é dado novo, é dado que não tinha onde aparecer.
 * O mapa mostra a malha do IBGE, e o exterior não tem geometria nela; ficava
 * só na soma nacional, invisível.
 *
 * ## O que esta aba mostra, e o que ela NÃO mostra
 *
 * `zz` é o **agregado de todos os países**. O TSE modela cada país como um
 * "município" dentro dessa abrangência, então existe recorte por país — mas
 * ele exige coletar o nível municipal, que são centenas de arquivos a mais
 * por ciclo. Hoje não coletamos esse nível, e o título diz isso em vez de
 * deixar o número parecer mais detalhado do que é.
 *
 * ## Por que o eleitorado do exterior fecha diferente
 *
 * Comparecimento e abstenção aqui somam o eleitorado das seções
 * **instaladas**, não o total: quem está numa seção que não chegou a ser
 * instalada não comparece nem se abstém. No 1º turno de 2026 eram 423
 * eleitores. É a mesma regra do resto do painel, e no exterior ela aparece
 * com mais frequência.
 */
export function Exterior({
  ambiente,
  gatilho,
}: {
  ambiente: Ambiente;
  gatilho: number | null;
}) {
  const [dados, setDados] = useState<ResultadoAbrangencia | null>(null);
  const [paises, setPaises] = useState<ResumoPais[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    const api = criarApi(ambiente);
    api
      .abrangencia("zz")
      .then((d) => vivo && (setDados(d), setErro(null)))
      .catch((e) => vivo && setErro(String(e)));
    // O recorte por cidade vem de outro processo de coleta e pode estar
    // vazio: é estado legítimo, não erro, e por isso falha em silêncio.
    api
      .exterior()
      .then((l) => vivo && setPaises(l))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [ambiente, gatilho]);

  if (erro) {
    return (
      <p className="flex h-full items-center justify-center px-6 text-center text-[11px] text-[var(--texto-fraco)]">
        o TSE ainda não publicou o exterior nesta eleição
      </p>
    );
  }

  if (!dados) {
    return (
      <p className="flex h-full items-center justify-center text-[11px] text-[var(--texto-fraco)]">
        carregando
      </p>
    );
  }

  const candidatos = [...dados.candidatos]
    .sort((a, b) => b.votos - a.votos)
    .slice(0, 2);
  const pct = Number(dados.secoes.percentual) || 0;

  return (
    <div className="flex h-full flex-col gap-4 px-6 py-4">
      <div>
        <p className="text-[11px] tracking-[0.12em] text-[var(--texto-fraco)]">
          SEÇÕES NO EXTERIOR
        </p>
        <div className="mt-1 flex items-baseline gap-3">
          <span className="font-mono text-[30px] font-bold leading-none text-[var(--verde-claro)]">
            {percentual(dados.secoes.percentual)}
          </span>
          <span className="font-mono text-[13px] text-[var(--texto)]">
            {inteiro(dados.secoes.totalizadas)}
            <span className="text-[var(--texto-fraco)]">
              {" "}
              / {inteiro(dados.secoes.totais)}
            </span>
          </span>
          {dados.final && (
            <span className="bg-[var(--verde)] px-1.5 py-px text-[10px] font-bold text-black">
              FINAL
            </span>
          )}
        </div>
        <div
          className="mt-2 h-2 w-full overflow-hidden rounded-full"
          style={{
            background: "var(--trilho)",
            boxShadow: "inset 0 0 0 1px var(--trilho-borda)",
          }}
        >
          <div
            className="h-full rounded-full bg-[var(--verde-claro)] transition-[width] duration-700"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {candidatos.map((c) => {
          const cor = corCandidato(c.numero);
          const largura = Math.min(100, Number(c.percentual) || 0);
          return (
            <div key={c.numero}>
              <div className="flex items-baseline justify-between gap-3">
                <span
                  className="truncate text-[12px] font-bold"
                  style={{ color: cor.forte }}
                >
                  {nomeExibicao(c.numero, c.nome)}
                </span>
                <span
                  className="shrink-0 font-mono text-[20px] font-bold leading-none"
                  style={{ color: cor.forte }}
                >
                  {percentual(c.percentual)}
                </span>
              </div>
              <div
                className="mt-1 h-2 w-full overflow-hidden rounded-full"
                style={{ background: "var(--trilho)" }}
              >
                <div
                  className="h-full rounded-full transition-[width] duration-700"
                  style={{ width: `${largura}%`, background: cor.forte }}
                />
              </div>
              <p className="mt-1 font-mono text-[11px] text-[var(--texto-fraco)]">
                {inteiro(c.votos)} votos
              </p>
            </div>
          );
        })}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
        <Par rotulo="APTOS" valor={inteiro(dados.eleitorado.aptos)} />
        <Par
          rotulo="COMPARECIMENTO"
          valor={inteiro(dados.eleitorado.comparecimento)}
        />
        <Par rotulo="VÁLIDOS" valor={inteiro(dados.votos.validos)} />
        <Par rotulo="BRANCOS E NULOS" valor={inteiro(dados.votos.brancos + dados.votos.nulos)} />
      </dl>

      {/* Recorte por cidade. Ordenado por apuração, não alfabético: o que
          se quer ver primeiro é onde já há número. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="mb-1 text-[11px] tracking-[0.12em] text-[var(--texto-fraco)]">
          POR CIDADE {paises.length > 0 && `· ${paises.length}`}
        </p>
        {paises.length === 0 ? (
          <p className="py-4 text-[11px] leading-snug text-[var(--texto-fraco)]">
            sem recorte por cidade ainda — o coletor do exterior ainda não fez
            a primeira leitura, ou o TSE ainda não gerou os arquivos
          </p>
        ) : (
          <table className="w-full border-collapse text-[11px]">
            <tbody>
              {paises.map((p) => {
                const cor = p.lider_numero
                  ? corCandidato(p.lider_numero).forte
                  : "var(--texto-fraco)";
                return (
                  <tr key={p.codigo} className="border-b border-[var(--borda)]">
                    <td className="truncate py-1 pr-2 text-[var(--texto)]">
                      {p.nome}
                    </td>
                    <td className="w-16 py-1 text-right font-mono text-[var(--texto-fraco)]">
                      {percentual(p.percentual_totalizado)}
                    </td>
                    <td className="w-24 truncate py-1 pl-2" style={{ color: cor }}>
                      {p.lider_numero
                        ? nomeExibicao(p.lider_numero, p.lider_numero)
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <p className="text-[11px] leading-snug text-[var(--texto-fraco)]">
        Abrangência <span className="font-mono">zz</span> do TSE, já somada ao
        resultado nacional. Registro: {dataHora(dados.totalizado_em)}.
      </p>
    </div>
  );
}

function Par({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div>
      <dt className="text-[11px] tracking-[0.1em] text-[var(--texto-fraco)]">
        {rotulo}
      </dt>
      <dd className="font-mono text-[14px] font-bold leading-none text-[var(--texto)]">
        {valor}
      </dd>
    </div>
  );
}
