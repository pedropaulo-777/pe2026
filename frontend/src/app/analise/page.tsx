"use client";

import { useEffect, useMemo, useState } from "react";

import { AMBIENTES, criarApi, type Ambiente, type AnaliseResposta } from "@/lib/api";
import { horario, inteiro } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { Origem, ProvedorDeAmbiente } from "@/components/Origem";
import { STATUS } from "@/components/noc/FlagsDeAnalise";
import { CompostoDosLotes } from "@/components/analise/CompostoDosLotes";
import { RelevoDosLotes } from "@/components/analise/RelevoDosLotes";
import {
  RitmoDeChegada,
  TamanhoContraComposicao,
  TamanhoDosLotes,
} from "@/components/analise/MaisGraficos";

/**
 * Análise detalhada da apuração.
 *
 * Separada da tela de acompanhamento de propósito. O painel principal
 * responde "como está"; esta página responde "o que mudou e quando", que é
 * uma pergunta de conferência e pede outro tempo de leitura — ninguém audita
 * de relance.
 *
 * **Nada aqui é resultado oficial.** Cada achado diz que um lote destoa dos
 * anteriores, e destoar tem causa comum e inocente, dita junto do achado.
 */
export default function PaginaAnalise() {
  const [ambiente, setAmbiente] = useState<Ambiente>(AMBIENTES[0]);

  // Herda o ambiente de quem trouxe até aqui.
  //
  // Sem isto, o link "ver análise" no painel simulado abria a análise do 1º
  // turno oficial -- que não tem série nenhuma --, e a tela respondia "sem
  // lotes para analisar" como se o problema fosse o dado. Rótulo e ambiente
  // andam juntos; o endereço também.
  //
  // Lido de `window.location` e não de `useSearchParams`, que exige fronteira
  // de Suspense e tiraria esta página da renderização estática por causa de
  // um parâmetro opcional.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("amb");
    const achado = AMBIENTES.find((a) => a.id === id);
    if (achado) setAmbiente(achado);
  }, []);
  const [dados, setDados] = useState<AnaliseResposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    criarApi(ambiente)
      .analise()
      .then((d) => vivo && (setDados(d), setErro(null)))
      .catch((e) => vivo && (setErro(String(e)), setDados(null)))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [ambiente]);

  const numeros = useMemo(() => {
    const b = dados?.blocos ?? [];
    return b.length ? Object.keys(b[b.length - 1].fracao_por_candidato) : [];
  }, [dados]);

  const achados = (dados?.eventos ?? []).filter((e) => e.classe !== "NORMAL");

  return (
    <ProvedorDeAmbiente sintetico={!!ambiente.sintetico}>
    <main className="min-h-screen bg-[var(--fundo)] text-[var(--texto)]">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--borda)] px-5 py-3">
        <a
          href="/"
          className="font-mono text-[11px] text-[var(--texto-fraco)] underline decoration-dotted underline-offset-2 hover:text-[var(--amarelo)]"
        >
          ← painel
        </a>
        <h1 className="text-sm font-bold tracking-[0.2em] text-[var(--amarelo)]">
          ANÁLISE DA APURAÇÃO
        </h1>
        <Origem tipo="analise" />

        <div className="ml-auto flex items-center gap-1">
          {AMBIENTES.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => {
                setAmbiente(a);
                const u = new URL(window.location.href);
                u.searchParams.set("amb", a.id);
                window.history.replaceState(null, "", u);
              }}
              className={`rounded-sm px-2 py-1 font-mono text-[10px] tracking-wider ${
                a.id === ambiente.id
                  ? "bg-[var(--amarelo)] text-black"
                  : "text-[var(--texto-fraco)] hover:text-[var(--texto)]"
              }`}
            >
              {a.rotulo}
            </button>
          ))}
        </div>
      </header>

      {ambiente.sintetico && (
        <p className="bg-[#2a1f00] px-5 py-1.5 text-center font-mono text-[11px] font-bold tracking-wider text-[var(--amarelo)]">
          AMBIENTE SIMULADO — {ambiente.nota?.toUpperCase()}
        </p>
      )}

      <div className="px-5 py-4">
        {/* O que esta tela é e o que ela não é. Fica no topo, e não num
            rodapé: quem chega por um link de "achado" precisa ler isto antes
            de ler o achado. */}
        <p className="mb-4 max-w-[980px] text-[12px] leading-relaxed text-[var(--texto-fraco)]">
          Esta página compara cada <b className="text-[var(--texto)]">lote</b> — o
          que entrou entre duas leituras do TSE — com os lotes anteriores, e
          marca os que destoam. <b className="text-[var(--texto)]">Destoar não é
          irregularidade.</b> Uma capital totalizando de uma vez muda a
          composição do lote legitimamente, porque capital vota diferente do
          interior; o voto do exterior chega concentrado e tem perfil próprio;
          municípios pequenos fecham cedo e grandes fecham tarde. Cada achado
          abaixo traz as causas comuns do seu tipo. O que esta camada entrega é
          um <b className="text-[var(--texto)]">registro com horário e
          parâmetros</b> para a conferência ter onde olhar.
        </p>

        {carregando ? (
          <p className="py-20 text-center font-mono text-[12px] text-[var(--texto-fraco)]">
            analisando…
          </p>
        ) : erro ? (
          <p className="py-20 text-center font-mono text-[12px] text-[#ff4d4d]">
            falha ao consultar a análise: {erro}
          </p>
        ) : !dados || dados.blocos.length === 0 ? (
          <p className="py-20 text-center font-mono text-[12px] text-[var(--texto-fraco)]">
            sem lotes para analisar — é preciso haver leituras sucessivas com
            dado novo
          </p>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap gap-2">
              <Ficha rotulo="LOTES ANALISADOS" valor={inteiro(dados.blocos.length)} />
              <Ficha
                rotulo="ACHADOS"
                valor={inteiro(achados.length)}
                cor={achados.length ? STATUS.DESVIO_ESTATISTICO.cor : undefined}
              />
              <Ficha
                rotulo="DESVIO ESTATÍSTICO"
                valor={inteiro(dados.resumo.por_classe.DESVIO_ESTATISTICO ?? 0)}
                marca="▲"
                cor={STATUS.DESVIO_ESTATISTICO.cor}
              />
              <Ficha
                rotulo="ATENÇÃO"
                valor={inteiro(dados.resumo.por_classe.ATENCAO ?? 0)}
                marca="◆"
                cor={STATUS.ATENCAO.cor}
              />
              <Ficha rotulo="ALGORITMO" valor={dados.resumo.versao} mono />
            </div>

            <Secao
              titulo="COMPOSIÇÃO DE CADA LOTE"
              nota="fatia de cada candidato DENTRO do lote — não é o acumulado, que suaviza por construção"
            >
              <div className="h-[360px]">
                <CompostoDosLotes
                  blocos={dados.blocos}
                  eventos={dados.eventos}
                  numeros={numeros}
                />
              </div>
              <Legenda numeros={numeros} />
            </Secao>

            <div className="mb-5 grid gap-5 lg:grid-cols-2">
              <Secao
                titulo="RITMO DE CHEGADA"
                nota="seções por minuto — onde a apuração correu e onde parou"
              >
                <RitmoDeChegada blocos={dados.blocos} />
              </Secao>

              <Secao
                titulo="TAMANHO DOS LOTES"
                nota="quantos lotes de cada tamanho — lote pequeno tem composição instável por construção, e isso explica boa parte dos desvios"
              >
                <TamanhoDosLotes blocos={dados.blocos} />
              </Secao>
            </div>

            <Secao
              titulo="TAMANHO CONTRA COMPOSIÇÃO"
              nota="cada ponto é um lote; os marcados em âmbar têm achado. Ponto alto e à esquerda é lote pequeno com composição esquisita — o caso mais comum e mais inocente. O que pede conferência é o ponto fora na vertical E longe na horizontal"
            >
              <TamanhoContraComposicao
                blocos={dados.blocos}
                eventos={dados.eventos}
                numeros={numeros}
              />
            </Secao>

            <Secao
              titulo="RELEVO DOS LOTES"
              nota="tempo, fatia do líder e TAMANHO do lote nos três eixos — a terceira grandeza é a que o gráfico de linha não mostra"
            >
              <div className="h-[460px] overflow-hidden rounded-sm border border-[var(--borda)]">
                <RelevoDosLotes
                  blocos={dados.blocos}
                  eventos={dados.eventos}
                  numeros={numeros}
                />
              </div>
            </Secao>

            <Secao
              titulo="ACHADOS"
              nota="a mesma informação dos gráficos, em texto — lida sem depender de cor, de forma ou de ponteiro"
            >
              <TabelaDeAchados achados={achados} />
            </Secao>
          </>
        )}
      </div>
    </main>
    </ProvedorDeAmbiente>
  );
}

function Ficha({
  rotulo,
  valor,
  cor,
  marca,
  mono = false,
}: {
  rotulo: string;
  valor: string;
  cor?: string;
  marca?: string;
  mono?: boolean;
}) {
  return (
    <div className="rounded-sm border border-[var(--borda)] bg-[var(--cartao)] px-3 py-2">
      <p className="text-[10px] font-bold tracking-[0.1em] text-[var(--texto-fraco)]">
        {marca ? <span style={{ color: cor }}>{marca} </span> : null}
        {rotulo}
      </p>
      <p
        className={`mt-1 font-bold leading-none ${mono ? "font-mono text-[13px]" : "font-mono text-[22px]"}`}
        style={{ color: cor ?? "var(--texto)" }}
      >
        {valor}
      </p>
    </div>
  );
}

function Secao({
  titulo,
  nota,
  children,
}: {
  titulo: string;
  nota: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-5">
      <h2 className="text-[12px] font-bold tracking-[0.14em] text-[var(--azul-claro)]">
        {titulo}
      </h2>
      <p className="mb-2 text-[11px] text-[var(--texto-fraco)]">{nota}</p>
      {children}
    </section>
  );
}

function Legenda({ numeros }: { numeros: string[] }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px]">
      {numeros.map((n) => (
        <span key={n} className="flex items-center gap-1.5">
          <span
            className="inline-block h-[3px] w-5 rounded-full"
            style={{ background: corCandidato(n).forte }}
          />
          <span className="text-[var(--texto)]">{nomeExibicao(n, n)}</span>
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <span style={{ color: STATUS.ATENCAO.cor }}>◆</span>
        <span className="text-[var(--texto-fraco)]">atenção</span>
      </span>
      <span className="flex items-center gap-1.5">
        <span style={{ color: STATUS.DESVIO_ESTATISTICO.cor }}>▲</span>
        <span className="text-[var(--texto-fraco)]">desvio estatístico</span>
      </span>
    </div>
  );
}

function TabelaDeAchados({
  achados,
}: {
  achados: AnaliseResposta["eventos"];
}) {
  if (achados.length === 0) {
    return (
      <p className="rounded-sm border border-[var(--borda)] bg-[var(--cartao)] px-3 py-6 text-center font-mono text-[12px] text-[var(--texto-fraco)]">
        nenhum lote destoou dos anteriores até aqui
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-sm border border-[var(--borda)]">
      <table className="w-full border-collapse text-[12px]">
        <thead>
          <tr className="bg-[var(--cartao)] text-left text-[10px] tracking-[0.1em] text-[var(--texto-fraco)]">
            <th className="px-3 py-2 font-bold">HORÁRIO</th>
            <th className="px-3 py-2 font-bold">CLASSE</th>
            <th className="px-3 py-2 font-bold">TIPO</th>
            <th className="px-3 py-2 font-bold">ESCORE</th>
            <th className="px-3 py-2 font-bold">O QUE FOI OBSERVADO</th>
          </tr>
        </thead>
        <tbody>
          {achados.map((e, i) => (
            <tr
              key={`${e.snapshot_id}-${e.tipo}-${i}`}
              className="border-t border-[var(--borda)] align-top"
            >
              <td className="whitespace-nowrap px-3 py-2 font-mono text-[var(--texto-fraco)]">
                {horario(e.instante)}
              </td>
              <td className="whitespace-nowrap px-3 py-2 font-bold">
                <span style={{ color: STATUS[e.classe].cor }}>
                  {e.classe === "DESVIO_ESTATISTICO" ? "▲" : "◆"}{" "}
                  {STATUS[e.classe].rotulo}
                </span>
              </td>
              <td className="whitespace-nowrap px-3 py-2 font-mono text-[var(--texto-fraco)]">
                {e.tipo.replace(/_/g, " ")}
              </td>
              <td className="px-3 py-2 font-mono text-[var(--texto)]">
                {e.score.toFixed(1).replace(".", ",")}
              </td>
              <td className="px-3 py-2">
                <p className="text-[var(--texto)]">{e.explicacao}</p>
                <p className="mt-1 text-[11px] leading-snug text-[var(--texto-fraco)]">
                  causas comuns e inocentes: {e.causas_benignas.join("; ")}.
                </p>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
