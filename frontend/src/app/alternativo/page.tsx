"use client";

import { useEffect, useState } from "react";

import {
  AMBIENTES,
  type Ambiente,
  type Candidato,
  type ResultadoAbrangencia,
  type ResumoUf,
} from "@/lib/api";
import type { Geo } from "@/components/mapa-tipos";
import { useNacional } from "@/hooks/useNacional";
import { dataHora, inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { MapaCalmo } from "@/components/alternativo/MapaCalmo";
import { ProvedorDeAmbiente, Origem } from "@/components/Origem";

/**
 * Painel alternativo — **Pattern 4, Dashboard / Overview**.
 *
 * Mesma apuração, mesmo dado ao vivo, mesma separação entre dado oficial e
 * cálculo. O que muda é o tratamento, e cada mudança responde a uma regra,
 * não a gosto:
 *
 * ## 1. Cinco métricas, não doze
 *
 * Dashboard é relance, e o catálogo do padrão limita a cinco. O painel atual
 * mostra seis números só na totalização, mais três em velocidade, mais a
 * lista de estados e o fluxo — e quando tudo tem o mesmo peso, nada tem peso.
 * Aqui as cinco são as que respondem à pergunta da noite: quanto já foi
 * apurado, quem lidera, por quanto, quantos votos e quantos faltam.
 *
 * O resto não some: desce para a lista de apoio, que é onde o padrão manda
 * pôr o que se consulta e não o que se vigia.
 *
 * ## 2. Nada abaixo de 12px, nenhum peso acima de 600
 *
 * O painel atual usa 8, 9, 10 e 11px para conteúdo primário e negrito 700 em
 * quase tudo. Numa tela de parede isso é o contrário do necessário: a
 * distância de leitura pede corpo maior, e hierarquia se faz por TAMANHO e
 * espaço, não por peso. Três pesos no total, e o maior é 600.
 *
 * ## 3. Borda antes de brilho
 *
 * Sem halo externo, sem filtro de brilho, sem fundo animado. No escuro, a
 * separação vem de um degrau de superfície mais uma borda de 1px e um
 * realce interno no topo. Brilho externo em tudo faz o olho perder a
 * referência de o que é sinal — e aqui há um sinal que precisa ser
 * inconfundível, que é o desfecho.
 *
 * ## 4. Cor de candidato é identidade, não preenchimento
 *
 * No painel atual a cor dos dois ocupa metade da tela como fundo. Aqui ela
 * vive nas barras e nas marcas, que é o lugar onde ela significa "de quem é
 * este número". O fundo fica neutro, e sobra contraste para o que importa.
 */
export default function PainelAlternativo() {
  const [ambiente, setAmbiente] = useState<Ambiente>(AMBIENTES[0]);
  const [geo, setGeo] = useState<Geo | null>(null);
  const { resultado, ufs, status, semDados } = useNacional(ambiente);

  useEffect(() => {
    fetch("/geo/br-uf.json")
      .then((r) => r.json())
      .then(setGeo)
      .catch(() => undefined);
  }, []);

  const dois = [...(resultado?.candidatos ?? [])]
    .sort((a, b) => b.votos - a.votos)
    .slice(0, 2);

  return (
    <ProvedorDeAmbiente sintetico={!!ambiente.sintetico}>
      <main className="alt min-h-screen px-8 py-6">
        <Cabecalho
          ambiente={ambiente}
          aoTrocar={setAmbiente}
          resultado={resultado}
        />

        {ambiente.sintetico && (
          <p className="mb-6 rounded border border-[var(--alt-aviso-borda)] bg-[var(--alt-aviso-fundo)] px-4 py-2 text-[14px] leading-[1.5] text-[var(--alt-aviso-texto)]">
            Ambiente de ensaio. Os números abaixo são sintéticos e não vêm do
            TSE.
          </p>
        )}

        {!resultado && !semDados ? (
          <Esqueleto />
        ) : (
          <>
            <TirasDeMetrica resultado={resultado} dois={dois} />

            <div className="mb-8 grid gap-8 lg:grid-cols-[1.1fr_1fr]">
              <Secao
                titulo="Resultado"
                nota="Votos apurados por candidato, sobre o total de votos válidos."
                origem="oficial"
              >
                <Resultado dois={dois} resultado={resultado} />
              </Secao>

              <Secao
                titulo="Por unidade da federação"
                nota="Cor indica quem lidera; a intensidade, o tamanho da vantagem."
                origem="oficial"
              >
                <div className="h-[380px]">
                  {geo ? (
                    <MapaCalmo geo={geo} ufs={ufs} />
                  ) : (
                    <Esqueleto alto />
                  )}
                </div>
              </Secao>
            </div>

            <Secao
              titulo="Leituras recentes"
              nota="Últimos registros recebidos do TSE, do mais novo para o mais antigo."
              origem="oficial"
            >
              <Leituras ufs={ufs} />
            </Secao>

            <Rodape status={status} resultado={resultado} />
          </>
        )}
      </main>
    </ProvedorDeAmbiente>
  );
}

function Cabecalho({
  ambiente,
  aoTrocar,
  resultado,
}: {
  ambiente: Ambiente;
  aoTrocar: (a: Ambiente) => void;
  resultado: ResultadoAbrangencia | null;
}) {
  const encerrada = !!resultado?.final;
  return (
    <header className="mb-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-[var(--alt-texto)]">
            Apuração · Presidente da República
          </h1>
          {/* Uma frase, como o padrão pede: diz o que a tela é e de onde vem
              o número, sem o usuário precisar deduzir. */}
          <p className="mt-1.5 text-[16px] leading-[1.55] text-[var(--alt-texto-fraco)]">
            {ambiente.sintetico
              ? "Ensaio com dado sintético — não é resultado oficial."
              : encerrada
                ? "Resultado encerrado. Números recebidos da divulgação oficial do TSE."
                : "Acompanhamento em curso, com números da divulgação oficial do TSE."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {AMBIENTES.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => aoTrocar(a)}
              aria-pressed={ambiente.id === a.id}
              className={`rounded px-3 py-1.5 text-[14px] font-medium leading-[1.5] transition-colors ${
                ambiente.id === a.id
                  ? "bg-[var(--alt-acento)] text-[#06121c]"
                  : "border border-[var(--alt-borda)] text-[var(--alt-texto-fraco)] hover:text-[var(--alt-texto)]"
              }`}
            >
              {a.rotulo}
            </button>
          ))}
          <a
            href="/analise"
            className="rounded border border-[var(--alt-borda)] px-3 py-1.5 text-[14px] font-medium leading-[1.5] text-[var(--alt-texto-fraco)] transition-colors hover:text-[var(--alt-texto)]"
          >
            Ver análise
          </a>
        </div>
      </div>
    </header>
  );
}

/**
 * Cinco métricas. O limite é do padrão, e a escolha é editorial: são as
 * cinco que respondem à pergunta da noite.
 */
function TirasDeMetrica({
  resultado,
  dois,
}: {
  resultado: ResultadoAbrangencia | null;
  dois: Candidato[];
}) {
  const lider = dois[0];
  const segundo = dois[1];
  const faltam = resultado
    ? resultado.secoes.totais - resultado.secoes.totalizadas
    : 0;

  return (
    <dl className="mb-8 grid gap-px overflow-hidden rounded border border-[var(--alt-borda)] bg-[var(--alt-borda)] sm:grid-cols-2 lg:grid-cols-5">
      <Metrica rotulo="Apurado" valor={percentual(resultado?.secoes.percentual)} />
      <Metrica
        rotulo="Lidera"
        valor={lider ? percentual(lider.percentual) : "—"}
        cor={lider ? corCandidato(lider.numero).forte : undefined}
        apoio={lider ? nomeExibicao(lider.numero, lider.nome) : undefined}
      />
      <Metrica
        rotulo="Diferença"
        valor={inteiro(resultado?.derivado.diferenca_absoluta)}
        apoio={
          resultado?.derivado.diferenca_percentual
            ? `${resultado.derivado.diferenca_percentual.replace(".", ",")} p.p.`
            : undefined
        }
        calculo
      />
      <Metrica rotulo="Votos válidos" valor={inteiro(resultado?.votos.validos)} />
      <Metrica
        rotulo="Seções restantes"
        valor={inteiro(faltam)}
        apoio={segundo ? `de ${inteiro(resultado?.secoes.totais)}` : undefined}
      />
    </dl>
  );
}

function Metrica({
  rotulo,
  valor,
  apoio,
  cor,
  calculo = false,
}: {
  rotulo: string;
  valor: string;
  apoio?: string;
  cor?: string;
  calculo?: boolean;
}) {
  return (
    <div className="bg-[var(--alt-superficie)] px-5 py-4">
      <dt className="flex items-center gap-2 text-[14px] leading-[1.5] text-[var(--alt-texto-fraco)]">
        {rotulo}
        {calculo && (
          <span className="text-[12px] leading-[1.4] text-[var(--alt-texto-fraco)]">
            cálculo
          </span>
        )}
      </dt>
      <dd
        className="mt-1 text-[32px] font-semibold leading-[1.15] tracking-[-0.01em]"
        style={{ color: cor ?? "var(--alt-texto)" }}
      >
        {valor}
      </dd>
      {apoio && (
        <p className="mt-0.5 truncate text-[14px] leading-[1.5] text-[var(--alt-texto-fraco)]">
          {apoio}
        </p>
      )}
    </div>
  );
}

/**
 * O resultado como duas barras horizontais sobre a mesma régua.
 *
 * Barra e não corda: a corda do painel atual é bonita e lê a proporção entre
 * os dois, mas pinta metade da tela com a cor de cada um. Aqui a mesma
 * proporção aparece no comprimento, e a cor fica contida na barra — onde
 * ela diz de quem é o número, sem virar plano de fundo.
 */
function Resultado({
  dois,
  resultado,
}: {
  dois: Candidato[];
  resultado: ResultadoAbrangencia | null;
}) {
  const eleito = resultado?.derivado.vencedor_definido ?? null;

  return (
    <div className="flex h-[380px] flex-col justify-center gap-7">
      {dois.map((c) => {
        const cor = corCandidato(c.numero).forte;
        const venceu = eleito === c.numero;
        return (
          <div key={c.numero}>
            <div className="mb-2 flex items-baseline justify-between gap-4">
              <p className="flex items-center gap-2.5 text-[18px] font-medium leading-[1.3] text-[var(--alt-texto)]">
                <span
                  className="inline-block h-3 w-3 shrink-0 rounded-sm"
                  style={{ background: cor }}
                  aria-hidden
                />
                {nomeExibicao(c.numero, c.nome)}
                {venceu && (
                  // Marca do desfecho. Uma só, em texto, sem brilho: numa
                  // tela calma o contraste de um elemento diferente já é o
                  // sinal — não é preciso iluminá-lo.
                  <span className="rounded-sm border border-[var(--alt-ouro)] px-2 py-0.5 text-[13px] font-medium leading-[1.4] text-[var(--alt-ouro)]">
                    Eleito · cálculo
                  </span>
                )}
              </p>
              <p className="shrink-0 text-[34px] font-semibold leading-[1.1] tracking-[-0.01em]" style={{ color: cor }}>
                {percentual(c.percentual)}
              </p>
            </div>

            {/* O comprimento é o PERCENTUAL SOBRE OS VÁLIDOS, o mesmo
                número impresso ao lado — então a barra e o número dizem a
                mesma coisa. A primeira versão escalava pelo líder, e a barra
                dele ficava sempre cheia: sugeria "quase tudo" onde o número
                dizia 47%. O trilho até 100% é o que falta para a maioria
                absoluta, que é o limiar que decide a eleição. */}
            <div className="h-3 w-full overflow-hidden rounded-sm bg-[var(--alt-trilho)]">
              <div
                className="h-full rounded-sm transition-[width] duration-700"
                style={{
                  width: `${Math.min(100, Number(c.percentual) || 0)}%`,
                  background: cor,
                }}
              />
            </div>

            <p className="mt-2 text-[14px] leading-[1.5] text-[var(--alt-texto-fraco)]">
              {inteiro(c.votos)} votos
            </p>
          </div>
        );
      })}
    </div>
  );
}

/** Lista de apoio do padrão: o que se consulta, não o que se vigia. */
function Leituras({ ufs }: { ufs: Map<string, ResumoUf> }) {
  const linhas = [...ufs.values()]
    .filter((u) => u.totalizado_em)
    .sort((a, b) => (a.totalizado_em! < b.totalizado_em! ? 1 : -1))
    .slice(0, 8);

  if (linhas.length === 0) {
    return (
      <p className="px-5 py-8 text-center text-[14px] leading-[1.5] text-[var(--alt-texto-fraco)]">
        Nenhuma leitura com horário de totalização ainda.
      </p>
    );
  }

  return (
    <table className="w-full border-collapse text-[14px] leading-[1.5]">
      <thead>
        <tr className="text-left text-[var(--alt-texto-fraco)]">
          <th className="px-5 py-2.5 font-medium">Unidade</th>
          <th className="px-5 py-2.5 font-medium">Apurado</th>
          <th className="px-5 py-2.5 font-medium">Lidera</th>
          <th className="px-5 py-2.5 font-medium">Registro do TSE</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((u) => (
          <tr
            key={u.uf}
            className="border-t border-[var(--alt-borda)] text-[var(--alt-texto)]"
          >
            <td className="px-5 py-2.5 font-medium">{u.uf.toUpperCase()}</td>
            <td className="px-5 py-2.5">
              {percentual(u.percentual_totalizado)}
            </td>
            <td className="px-5 py-2.5">
              {u.lider_numero ? (
                <span className="flex items-center gap-2">
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
                    style={{ background: corCandidato(u.lider_numero).forte }}
                    aria-hidden
                  />
                  {u.lider_nome ?? u.lider_numero}
                </span>
              ) : (
                <span className="text-[var(--alt-texto-fraco)]">sem voto</span>
              )}
            </td>
            <td className="px-5 py-2.5 text-[var(--alt-texto-fraco)]">
              {dataHora(u.totalizado_em)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Secao({
  titulo,
  nota,
  origem,
  children,
}: {
  titulo: string;
  nota: string;
  origem?: "oficial" | "calculo";
  children: React.ReactNode;
}) {
  return (
    <section className="mb-8 overflow-hidden rounded border border-[var(--alt-borda)] bg-[var(--alt-superficie)]">
      <div className="flex items-start justify-between gap-4 border-b border-[var(--alt-borda)] px-5 py-3.5">
        <div>
          <h2 className="text-[18px] font-semibold leading-[1.25] text-[var(--alt-texto)]">
            {titulo}
          </h2>
          <p className="mt-0.5 text-[14px] leading-[1.5] text-[var(--alt-texto-fraco)]">
            {nota}
          </p>
        </div>
        {origem && <Origem tipo={origem} tamanho="normal" />}
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

function Rodape({
  status,
  resultado,
}: {
  status: { ultimo_dado_oficial?: string | null; snapshots_total?: number } | null;
  resultado: ResultadoAbrangencia | null;
}) {
  return (
    <p className="text-[14px] leading-[1.5] text-[var(--alt-texto-fraco)]">
      Registro mais recente do TSE: {dataHora(resultado?.totalizado_em)}
      {status?.snapshots_total
        ? ` · ${inteiro(status.snapshots_total)} leituras armazenadas`
        : ""}
      . O horário é o da totalização informada pelo TSE, não o da última
      atualização desta tela.
    </p>
  );
}

/** Esqueleto, porque a espera passa de um segundo. */
function Esqueleto({ alto = false }: { alto?: boolean }) {
  return (
    <div
      className={`w-full animate-pulse rounded bg-[var(--alt-trilho)] ${
        alto ? "h-full" : "h-40"
      }`}
      aria-hidden
    />
  );
}
