"use client";

import { useEffect, useState } from "react";

import {
  AMBIENTES,
  criarApi,
  type Ambiente,
  type AuditoriaResposta,
  type ContaFechada,
} from "@/lib/api";
import { inteiro } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";

/**
 * Auditoria do resultado, em uma tela.
 *
 * ## Por que esta página existe separada da análise
 *
 * `/analise` responde "o que mudou e quando" — mostra cada lote, cada achado,
 * cada gráfico. É a tela de quem vai conferir a noite inteira. Esta responde
 * uma pergunta só, e em resumo: **o resultado publicado se sustenta?**
 *
 * As duas coisas se confundem com facilidade e não deveriam. Uma lista de
 * quinze desvios estatísticos parece grave e pode não ser nada; a pergunta
 * que decide é quanto volume esses desvios carregam, contra quanto volume
 * seria preciso para virar o resultado. É essa razão que esta tela põe em
 * primeiro plano.
 *
 * ## O que ela não faz
 *
 * Não conclui fraude, e também não a descarta. Conta que fecha prova que a
 * aritmética publicada é internamente consistente — não prova que os votos
 * publicados correspondem ao que foi votado, o que nenhuma estatística sobre
 * agregados pode provar. Por isso os limites vêm do backend junto com o
 * resultado e são exibidos na mesma tela, e não escondidos num rodapé: um
 * relatório que só mostra o que passou no teste convida a ler "passou" como
 * "está provado".
 */
export default function PaginaAuditoria() {
  const [ambiente, setAmbiente] = useState<Ambiente>(AMBIENTES[0]);
  const [dados, setDados] = useState<AuditoriaResposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setDados(null);
    setErro(null);
    // O turno anterior é o outro ambiente oficial da lista. Sem ele as contas
    // entre turnos não saem, e é melhor não saírem do que sair comparando com
    // um turno que não é o anterior.
    const anterior = AMBIENTES.find(
      (a) => !a.sintetico && a.eleicao && a.eleicao !== ambiente.eleicao,
    )?.eleicao;
    criarApi(ambiente)
      .auditoria(ambiente.sintetico ? undefined : anterior)
      .then((d) => vivo && setDados(d))
      .catch((e) => vivo && setErro(String(e)));
    return () => {
      vivo = false;
    };
  }, [ambiente]);

  return (
    <main className="min-h-screen bg-[var(--fundo)] px-5 py-4 text-[var(--texto)]">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--borda)] pb-3">
        <div>
          <h1 className="text-[15px] font-bold tracking-[0.16em]">
            AUDITORIA DO RESULTADO
          </h1>
          <p className="mt-0.5 text-[11px] text-[var(--texto-fraco)]">
            Consistência aritmética e peso do que destoa — cálculo nosso, não
            dado do TSE
          </p>
        </div>
        <div className="flex items-center gap-3">
          <a
            href="/"
            className="text-[11px] tracking-wider text-[var(--texto-fraco)] hover:text-[var(--texto)]"
          >
            ← PAINEL
          </a>
          <a
            href="/analise"
            className="text-[11px] tracking-wider text-[var(--texto-fraco)] hover:text-[var(--texto)]"
          >
            ANÁLISE DETALHADA
          </a>
          <div className="flex overflow-hidden border border-[var(--borda)]">
            {AMBIENTES.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setAmbiente(a)}
                aria-pressed={ambiente.id === a.id}
                className={`px-2 py-0.5 font-mono text-[10px] tracking-wider transition-colors ${
                  ambiente.id === a.id
                    ? "bg-[var(--azul)] text-black"
                    : "text-[var(--texto-fraco)] hover:text-[var(--texto)]"
                }`}
              >
                {a.rotulo}
              </button>
            ))}
          </div>
        </div>
      </header>

      {erro ? (
        <p className="py-10 text-center text-[12px] text-[var(--texto-fraco)]">
          falha ao carregar: {erro}
        </p>
      ) : !dados ? (
        <p className="py-10 text-center text-[12px] text-[var(--texto-fraco)]">
          calculando
        </p>
      ) : !dados.lider_numero ? (
        <p className="py-10 text-center text-[12px] text-[var(--texto-fraco)]">
          sem apuração suficiente para auditar
        </p>
      ) : (
        <Relatorio d={dados} />
      )}
    </main>
  );
}

function Relatorio({ d }: { d: AuditoriaResposta }) {
  const contasFecham = d.contas.length > 0 && d.contas.every((c) => c.fecha);
  const viraria = d.cenarios.some((c) => c.muda_o_vencedor);

  return (
    <div className="flex flex-col gap-4">
      <Vereditos
        contasFecham={contasFecham}
        temContas={d.contas.length > 0}
        material={d.achado_material}
        viraria={viraria}
      />

      <Placar d={d} />

      <section>
        <Titulo
          texto="1 · AS CONTAS FECHAM?"
          sub="Identidades que têm de valer se os números publicados forem coerentes entre si. O resíduo é a prova: zero, ou não fecha."
        />
        {d.contas.length === 0 ? (
          <Nota>
            As contas entre turnos precisam do turno anterior, que não está
            disponível neste ambiente.
          </Nota>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {d.contas.map((c) => (
              <Conta key={c.nome} c={c} />
            ))}
          </div>
        )}
      </section>

      {Object.keys(d.reparticao).length > 0 && (
        <section>
          <Titulo
            texto="2 · PARA ONDE FOI O QUE ESTAVA EM DISPUTA"
            sub="A bolsa do 2º turno é tudo o que os finalistas tinham a ganhar: os votos dos eliminados mais os válidos novos. Aqui é como ela se repartiu."
          />
          <div className="flex flex-col gap-2 border border-[var(--borda)] p-3">
            {Object.entries(d.reparticao).map(([n, pct]) => {
              const cor = corCandidato(n);
              const v = Number(pct) || 0;
              return (
                <div key={n}>
                  <div className="flex items-baseline justify-between">
                    <span
                      className="text-[12px] font-bold"
                      style={{ color: cor.forte }}
                    >
                      {nomeExibicao(n, n)}
                    </span>
                    <span
                      className="font-mono text-[18px] font-bold leading-none"
                      style={{ color: cor.forte }}
                    >
                      {v.toLocaleString("pt-BR", {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      })}
                      %
                    </span>
                  </div>
                  <div className="mt-1 h-3 w-full overflow-hidden rounded-full bg-[var(--trilho)]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${v}%`, background: cor.forte }}
                    />
                  </div>
                </div>
              );
            })}
            <Nota>
              Repartição desigual da bolsa é o comportamento normal de um 2º
              turno, não um sinal: quem foi eliminado não distribui os seus
              votos meio a meio, e quem não votou no 1º turno não é uma amostra
              aleatória do eleitorado.
            </Nota>
          </div>
        </section>
      )}

      <section>
        <Titulo
          texto="3 · O QUE DESTOA TEM PESO PARA MUDAR O RESULTADO?"
          sub="A pergunta que decide. Um lote pode destoar muito e não mudar nada, se for pequeno — e é o tamanho, não a estranheza, que define consequência."
        />
        <Peso d={d} />
      </section>

      <section>
        <Titulo
          texto="4 · CENÁRIOS DE ESTRESSE"
          sub="O resultado é submetido ao pior caso imaginável para ver se sobrevive. Nenhum destes é uma acusação; são limites superiores de estrago."
        />
        <div className="grid gap-3 md:grid-cols-2">
          {d.cenarios.map((c) => (
            <div
              key={c.nome}
              className="border border-[var(--borda)] p-3"
              style={{
                borderColor: c.muda_o_vencedor
                  ? "var(--vermelho)"
                  : "var(--borda)",
              }}
            >
              <p className="text-[12px] font-bold">{c.nome}</p>
              <p className="mt-1 text-[11px] leading-snug text-[var(--texto-fraco)]">
                {c.descricao}
              </p>
              <p
                className="mt-2 font-mono text-[22px] font-bold leading-none"
                style={{
                  color: c.muda_o_vencedor
                    ? "var(--vermelho)"
                    : "var(--verde-claro)",
                }}
              >
                {c.muda_o_vencedor ? "VIRA" : inteiro(c.margem_restante)}
              </p>
              <p className="mt-1 text-[10px] text-[var(--texto-fraco)]">
                {c.muda_o_vencedor
                  ? "o resultado mudaria neste cenário"
                  : "votos de margem sobrariam — o vencedor não muda"}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <Titulo
          texto="5 · O QUE ESTA AUDITORIA NÃO RESPONDE"
          sub="Está aqui por desenho. Relatório que só mostra o que passou no teste convida a ler “passou” como “está provado”."
        />
        <ul className="flex flex-col gap-1.5 border border-[var(--aviso-borda)] bg-[var(--aviso-fundo)] p-3">
          {d.limites.map((l) => (
            <li
              key={l}
              className="flex gap-2 text-[11px] leading-snug text-[var(--texto)]"
            >
              <span className="text-[var(--amarelo)]">▸</span>
              <span>{l}</span>
            </li>
          ))}
        </ul>
      </section>

      <p className="pb-6 text-[10px] text-[var(--texto-fraco)]">
        {d.versao} · eleição {d.eleicao} · abrangência {d.abrangencia} ·{" "}
        {Number(d.pct_apurado).toLocaleString("pt-BR", {
          minimumFractionDigits: 2,
        })}
        % apurado · cálculo nosso sobre dado oficial do TSE, nunca apresentado
        como resultado oficial
      </p>
    </div>
  );
}

/** As três respostas de uma linha, antes de qualquer número. */
function Vereditos({
  contasFecham,
  temContas,
  material,
  viraria,
}: {
  contasFecham: boolean;
  temContas: boolean;
  material: boolean;
  viraria: boolean;
}) {
  const itens = [
    {
      p: "A aritmética publicada fecha?",
      r: !temContas ? "NÃO VERIFICADO" : contasFecham ? "SIM" : "NÃO",
      ok: temContas && contasFecham,
      neutro: !temContas,
    },
    {
      p: "O que destoa tem peso para mudar o resultado?",
      r: material ? "SIM" : "NÃO",
      ok: !material,
      neutro: false,
    },
    {
      p: "Algum cenário de estresse vira o vencedor?",
      r: viraria ? "SIM" : "NÃO",
      ok: !viraria,
      neutro: false,
    },
  ];
  return (
    <div className="grid gap-2 md:grid-cols-3">
      {itens.map((i) => (
        <div key={i.p} className="border border-[var(--borda)] p-3">
          <p className="text-[11px] leading-snug text-[var(--texto-fraco)]">
            {i.p}
          </p>
          <p
            className="mt-1.5 text-[20px] font-bold leading-none"
            style={{
              color: i.neutro
                ? "var(--texto-fraco)"
                : i.ok
                  ? "var(--verde-claro)"
                  : "var(--vermelho)",
            }}
          >
            {i.r}
          </p>
        </div>
      ))}
    </div>
  );
}

function Placar({ d }: { d: AuditoriaResposta }) {
  const cl = corCandidato(d.lider_numero ?? "");
  const cs = corCandidato(d.segundo_numero ?? "");
  return (
    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 border border-[var(--borda)] p-3">
      <span className="text-[13px] font-bold" style={{ color: cl.forte }}>
        {nomeExibicao(d.lider_numero ?? "", d.lider_nome ?? "")}
      </span>
      <span className="text-[13px] font-bold" style={{ color: cs.forte }}>
        {nomeExibicao(d.segundo_numero ?? "", d.segundo_nome ?? "")}
      </span>
      <Dado rotulo="MARGEM" valor={inteiro(d.margem_votos)} sufixo="votos" />
      <Dado
        rotulo="MARGEM"
        valor={Number(d.margem_pontos).toLocaleString("pt-BR", {
          minimumFractionDigits: 2,
        })}
        sufixo="pontos"
      />
      <Dado rotulo="VOTOS VÁLIDOS" valor={inteiro(d.votos_validos)} />
    </div>
  );
}

function Peso({ d }: { d: AuditoriaResposta }) {
  const fator = Number(d.fator_de_alavancagem) || 0;
  const pct = Number(d.pct_votos_marcados) || 0;
  // Escala logarítmica seria mais justa, mas ilegível aqui: o que a barra
  // precisa mostrar é que uma das duas quantidades some ao lado da outra.
  const largura = Math.max(0.3, Math.min(100, fator * 100));
  return (
    <div className="border border-[var(--borda)] p-3">
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <p className="text-[11px] tracking-[0.1em] text-[var(--texto-fraco)]">
            VOTOS QUE PRECISARIAM TROCAR DE LADO PARA EMPATAR
          </p>
          <p className="mt-1 font-mono text-[26px] font-bold leading-none text-[var(--texto)]">
            {inteiro(d.votos_para_empatar)}
          </p>
          <p className="mt-1 text-[10px] leading-snug text-[var(--texto-fraco)]">
            Metade da margem, não a margem: cada voto que muda de lado conta
            duas vezes — tira de um e põe no outro.
          </p>
        </div>
        <div>
          <p className="text-[11px] tracking-[0.1em] text-[var(--texto-fraco)]">
            VOTOS DENTRO DOS LOTES MARCADOS COMO DESVIO
          </p>
          <p
            className="mt-1 font-mono text-[26px] font-bold leading-none"
            style={{
              color: d.achado_material ? "var(--vermelho)" : "var(--verde-claro)",
            }}
          >
            {inteiro(d.votos_marcados)}
          </p>
          <p className="mt-1 text-[10px] leading-snug text-[var(--texto-fraco)]">
            {d.lotes_marcados} de {d.lotes_totais} lotes ·{" "}
            {inteiro(d.secoes_marcadas)} seções ·{" "}
            {pct.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}% dos
            válidos
          </p>
        </div>
      </div>

      <div className="mt-3 h-4 w-full overflow-hidden rounded-full bg-[var(--trilho)]">
        <div
          className="h-full rounded-full"
          style={{
            width: `${largura}%`,
            background: d.achado_material
              ? "var(--vermelho)"
              : "var(--verde-claro)",
          }}
        />
      </div>
      <p className="mt-1.5 text-[11px] leading-snug text-[var(--texto)]">
        Os lotes marcados carregam{" "}
        <strong
          style={{
            color: d.achado_material ? "var(--vermelho)" : "var(--verde-claro)",
          }}
        >
          {fator.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}×
        </strong>{" "}
        do volume necessário para empatar.{" "}
        {d.achado_material
          ? "Acima de 1: há volume suficiente para que o achado importe, e ele precisa ser investigado na origem."
          : "Abaixo de 1: mesmo que cada voto marcado fosse fraudulento e estivesse no lado errado, não daria para mudar o resultado."}
      </p>
    </div>
  );
}

function Conta({ c }: { c: ContaFechada }) {
  return (
    <div
      className="border p-3"
      style={{
        borderColor: c.fecha ? "var(--verde)" : "var(--vermelho)",
      }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[12px] font-bold">{c.nome}</p>
        <span
          className="px-1.5 py-px text-[10px] font-bold text-black"
          style={{
            background: c.fecha ? "var(--verde)" : "var(--vermelho)",
          }}
        >
          {c.fecha ? "FECHA" : "NÃO FECHA"}
        </span>
      </div>
      <p className="mt-1 text-[11px] leading-snug text-[var(--texto-fraco)]">
        {c.descricao}
      </p>
      <dl className="mt-2 flex flex-col gap-0.5">
        {Object.entries(c.parcelas).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-[11px] text-[var(--texto-fraco)]">{k}</dt>
            <dd className="font-mono text-[12px] text-[var(--texto)]">
              {inteiro(v)}
            </dd>
          </div>
        ))}
        <div className="mt-1 flex justify-between gap-3 border-t border-[var(--borda)] pt-1">
          <dt className="text-[11px] font-bold">soma</dt>
          <dd className="font-mono text-[13px] font-bold">{inteiro(c.obtido)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-[11px] text-[var(--texto-fraco)]">
            tinha de dar
          </dt>
          <dd className="font-mono text-[12px]">{inteiro(c.esperado)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-[11px] font-bold">resíduo</dt>
          <dd
            className="font-mono text-[15px] font-bold"
            style={{
              color: c.fecha ? "var(--verde-claro)" : "var(--vermelho)",
            }}
          >
            {inteiro(c.residuo)}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function Titulo({ texto, sub }: { texto: string; sub: string }) {
  return (
    <div className="mb-2">
      <h2 className="text-[12px] font-bold tracking-[0.14em] text-[var(--azul-claro)]">
        {texto}
      </h2>
      <p className="mt-0.5 max-w-[80ch] text-[11px] leading-snug text-[var(--texto-fraco)]">
        {sub}
      </p>
    </div>
  );
}

function Nota({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-1 text-[10px] leading-snug text-[var(--texto-fraco)]">
      {children}
    </p>
  );
}

function Dado({
  rotulo,
  valor,
  sufixo,
}: {
  rotulo: string;
  valor: string;
  sufixo?: string;
}) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className="text-[10px] tracking-[0.1em] text-[var(--texto-fraco)]">
        {rotulo}
      </span>
      <span className="font-mono text-[16px] font-bold">{valor}</span>
      {sufixo && (
        <span className="text-[10px] text-[var(--texto-fraco)]">{sufixo}</span>
      )}
    </span>
  );
}
