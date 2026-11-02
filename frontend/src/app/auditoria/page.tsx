"use client";

import { useEffect, useState } from "react";

import {
  AMBIENTES,
  criarApi,
  type Ambiente,
  type AuditoriaResposta,
  type BoletinsResposta,
  type ContaFechada,
  type ForenseResposta,
  type PareadoResposta,
  type InsercaoResposta,
  type UrnaPareadaResposta,
  type UrnaResposta,
} from "@/lib/api";
import { inteiro } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { Pareado } from "@/components/auditoria/Pareado";
import { Urna, UrnaPareada } from "@/components/auditoria/Urna";
import { Insercao } from "@/components/auditoria/Insercao";
import {
  Boletins,
  CorrelacoesPorUf,
  Impossibilidades,
  ImpressaoDigital,
  Teste,
} from "@/components/auditoria/Forense";

/**
 * Auditoria do resultado.
 *
 * ## O que esta página responde, e em que ordem
 *
 * Ela sobe em camadas de força probatória, da mais fraca para a mais forte,
 * porque é assim que uma auditoria se lê sem enganar:
 *
 * 1. **Consistência interna** — as identidades contábeis fecham? É o teste
 *    mais fraco: qualquer manipulação competente preserva essas igualdades,
 *    porque quem fabrica um total também ajusta as parcelas. Fechar não prova
 *    nada; **não** fechar seria devastador.
 * 2. **Peso** — o que destoa tem volume para mudar o resultado? Separa achado
 *    material de curiosidade estatística.
 * 3. **Distribuição entre seções** — a bateria forense. Aqui a manipulação
 *    começa a ter dificuldade: é fácil acertar um total, difícil acertar
 *    meio milhão de distribuições simultaneamente.
 * 4. **Duas origens** — boletins contra divulgação. O único teste que não
 *    verifica uma fonte contra ela mesma.
 *
 * ## O limite, dito desde o começo
 *
 * Nenhuma camada alcança manipulação ocorrida **antes** de os dois produtos
 * do TSE serem gerados. Se o número já entrou errado na totalização, os dois
 * repetem o mesmo erro em harmonia perfeita e toda esta página fica verde.
 * Quem responde isso é o boletim assinado conferido fisicamente na seção.
 * Isso não é ressalva de rodapé: está no topo da página.
 */
export default function PaginaAuditoria() {
  const [ambiente, setAmbiente] = useState<Ambiente>(AMBIENTES[0]);
  const [dados, setDados] = useState<AuditoriaResposta | null>(null);
  const [forense, setForense] = useState<ForenseResposta | null>(null);
  const [boletins, setBoletins] = useState<BoletinsResposta | null>(null);
  const [par, setPar] = useState<PareadoResposta | null>(null);
  const [urna, setUrna] = useState<UrnaResposta | null>(null);
  const [urnaPar, setUrnaPar] = useState<UrnaPareadaResposta | null>(null);
  const [ins, setIns] = useState<InsercaoResposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setDados(null);
    setForense(null);
    setBoletins(null);
    setPar(null);
    setUrna(null);
    setUrnaPar(null);
    setIns(null);
    setErro(null);
    const api = criarApi(ambiente);
    const anterior = AMBIENTES.find(
      (a) => !a.sintetico && a.eleicao && a.eleicao !== ambiente.eleicao,
    )?.eleicao;
    api
      .auditoria(ambiente.sintetico ? undefined : anterior)
      .then((d) => vivo && setDados(d))
      .catch((e) => vivo && setErro(String(e)));

    // Os boletins são de outro pacote e de outro relógio: vêm por turno,
    // publicados dias depois. Falham em silêncio enquanto não existem, que é
    // estado legítimo e não erro.
    const ele = ambiente.eleicao;
    if (ele) {
      const turno = ambiente.turno;
      api.forense(ele, turno).then((d) => vivo && setForense(d)).catch(() => undefined);
      api.boletins(ele, turno).then((d) => vivo && setBoletins(d)).catch(() => undefined);
      // Sem janela: o próprio backend acha a maior pausa da transmissão e
      // compara o lote que voltou depois dela com o resto.
      api.urna(ele, turno).then((d) => vivo && setUrna(d)).catch(() => undefined);
      api.insercao(ele, turno).then((d) => vivo && setIns(d)).catch(() => undefined);
      if (anterior) {
        api
          .urnaPareada(ele, turno, anterior)
          .then((d) => vivo && setUrnaPar(d))
          .catch(() => undefined);
      }
      if (anterior) {
        api
          .pareado(ele, anterior)
          .then((d) => vivo && setPar(d))
          .catch(() => undefined);
      }
    }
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
            Consistência, peso, distribuição entre seções e confronto entre
            origens — cálculo nosso, nunca dado oficial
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
            ANÁLISE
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

      <Advertencia />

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
        <Relatorio
            d={dados}
            f={forense}
            b={boletins}
            p={par}
            u={urna}
            up={urnaPar}
            ins={ins}
          />
      )}
    </main>
  );
}

/** O limite do método, antes de qualquer resultado. */
function Advertencia() {
  return (
    <div className="mb-4 border border-[var(--aviso-borda)] bg-[var(--aviso-fundo)] p-3">
      <p className="text-[12px] font-bold text-[var(--amarelo)]">
        LEIA ANTES DOS NÚMEROS
      </p>
      <p className="mt-1 max-w-[100ch] text-[11px] leading-relaxed text-[var(--texto)]">
        Esta página <strong>não prova</strong> que a eleição foi limpa, e
        também não prova o contrário. Todos os testes aqui rodam sobre dados
        publicados pelo próprio TSE. Se um número já tiver entrado errado na
        totalização, os produtos do tribunal repetem o mesmo erro em harmonia
        e toda esta tela fica verde. O que a página faz é delimitar{" "}
        <strong>onde a manipulação não está</strong> — e cada teste que passa
        estreita o espaço onde ela ainda poderia estar. O único teste que
        escapa dessa circularidade é conferir o boletim de urna assinado, em
        papel, na seção.
      </p>
    </div>
  );
}

function Relatorio({
  d,
  f,
  b,
  p,
  u,
  up,
  ins,
}: {
  d: AuditoriaResposta;
  f: ForenseResposta | null;
  b: BoletinsResposta | null;
  p: PareadoResposta | null;
  u: UrnaResposta | null;
  up: UrnaPareadaResposta | null;
  ins: InsercaoResposta | null;
}) {
  const contasFecham = d.contas.length > 0 && d.contas.every((c) => c.fecha);
  const viraria = d.cenarios.some((c) => c.muda_o_vencedor);

  return (
    <div className="flex flex-col gap-5">
      <Vereditos
        contasFecham={contasFecham}
        temContas={d.contas.length > 0}
        material={d.achado_material}
        viraria={viraria}
        f={f}
        b={b}
      />

      <Placar d={d} />

      <Secao
        n="1"
        forca="força probatória: BAIXA"
        titulo="CONSISTÊNCIA INTERNA"
        sub="As identidades contábeis fecham? Qualquer manipulação competente preserva estas igualdades — quem fabrica um total ajusta as parcelas. Fechar não prova nada; não fechar seria devastador."
      >
        {d.contas.length === 0 ? (
          <Nota>
            As contas entre turnos precisam do turno anterior, indisponível
            neste ambiente.
          </Nota>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {d.contas.map((c) => (
              <Conta key={c.nome} c={c} />
            ))}
          </div>
        )}
      </Secao>

      {Object.keys(d.reparticao).length > 0 && (
        <Secao
          n="2"
          forca="contexto"
          titulo="PARA ONDE FOI O QUE ESTAVA EM DISPUTA"
          sub="A bolsa do 2º turno é tudo o que os finalistas tinham a ganhar: votos dos eliminados mais válidos novos. Repartição desigual é o normal de um 2º turno — quem foi eliminado não divide os seus votos meio a meio, e quem não votou no 1º turno não é amostra aleatória."
        >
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
          </div>
        </Secao>
      )}

      <Secao
        n="3"
        forca="força probatória: MÉDIA"
        titulo="PESO DO QUE DESTOA"
        sub="Um lote pode destoar muito e não mudar nada, se for pequeno. É o tamanho, não a estranheza, que define consequência — e é esta razão que separa achado material de curiosidade."
      >
        <Peso d={d} />
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {d.cenarios.map((c) => (
            <div
              key={c.nome}
              className="border p-3"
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
      </Secao>

      <Secao
        n="4"
        forca="força probatória: ALTA"
        titulo="DISTRIBUIÇÃO ENTRE AS SEÇÕES"
        sub="Aqui a manipulação começa a ter dificuldade. Acertar um total nacional é fácil; acertar meio milhão de distribuições de seção ao mesmo tempo, sem deformar nenhuma, é outra coisa. Métodos consagrados em election forensics — Klimek, Myagkov–Ordeshook–Shaikin, Beber–Scacco."
      >
        {!f || f.secoes === 0 ? (
          <p className="border border-[var(--borda)] p-3 text-[11px] leading-snug text-[var(--texto-fraco)]">
            Dados de seção ainda não carregados para este turno. Vêm do pacote
            de boletins dos dados abertos do TSE, publicado dias depois do
            pleito — não existem na noite da apuração.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-[11px] text-[var(--texto-fraco)]">
              {inteiro(f.secoes)} seções analisadas · {f.versao}
            </p>
            <Impossibilidades d={f} />
            <ImpressaoDigital d={f} />
            <CorrelacoesPorUf d={f} />
            <div className="grid gap-3 md:grid-cols-2">
              {f.testes.map((t) => (
                <Teste key={t.nome} t={t} />
              ))}
            </div>
            <Nota>
              Com centenas de milhares de seções qualquer teste encontra
              desvio significativo, porque poder estatístico cresce com a
              amostra. O que importa não é se o desvio é significativo, e sim
              se é grande e se tem volume — que é o que a seção 3 mede.
            </Nota>
          </div>
        )}
      </Secao>

      <Secao
        n="5"
        forca="força probatória: ALTA — e a mais sensível que temos"
        titulo="CADA MUNICÍPIO CONTRA ELE MESMO"
        sub="O teste pareado entre turnos. Rodando sobre um turno só, a bateria da seção 4 deixou passar troca de votos e injeção difusa em todos os cenários que ensaiamos: o ruído entre municípios é maior que o sinal, porque interior e capital votam diferente por razões que nada têm a ver com fraude. Pareando, essa variância some — o lugar é o mesmo nos dois turnos, e a diferença cancela a estrutura regional inteira."
      >
        {p ? (
          <Pareado d={p} />
        ) : (
          <Nota>carregando a comparação entre turnos</Nota>
        )}
      </Secao>

      <Secao
        n="6"
        forca="força probatória: ALTA para o que afirma; NEGATIVA para o que descarta"
        titulo="O CAMINHO DO DADO"
        sub="As seções anteriores perguntam se o número fecha. Esta pergunta se o dado chegou pelo caminho normal. O boletim traz, junto da contagem, a urna que a produziu, a carga dela, os horários de abertura, encerramento, emissão e recebimento, o tipo de urna, a junta apuradora — e quantos eleitores com biometria cadastrada não foram habilitados por ela. Urna repetida em duas seções é impossibilidade física. Biometria contornada não é: tem causa benigna abundante, e o que se testa é se as seções onde ela mais ocorreu votaram diferente das outras."
      >
        {u ? <Urna d={u} /> : <Nota>carregando a auditoria de urna</Nota>}
        <div className="mt-3">
          {up ? (
            <UrnaPareada d={up} />
          ) : (
            <Nota>carregando a biometria pareada entre turnos</Nota>
          )}
        </div>
      </Secao>

      <Secao
        n="7"
        forca="força probatória: ALTA contra inserção apressada; CEGA para inserção difusa"
        titulo="DADO INSERIDO E CARIMBADO PARA TRÁS"
        sub="Hipótese adversarial explícita: alguém fabricou boletins durante a pausa de transmissão e os injetou com hora anterior. Quem faz isso precisa inventar hora — e hora inventada tem outra textura; precisa que a aritmética do tempo feche; e precisa enfiar o lote em algum ponto da fila de chegada. É o terceiro que decide: um lote inserido ocupa faixa contígua e produz degrau, não rampa."
      >
        {ins ? (
          <Insercao d={ins} />
        ) : (
          <Nota>carregando a busca por inserção</Nota>
        )}
      </Secao>

      <Secao
        n="8"
        forca="força probatória: A MAIOR DISPONÍVEL AQUI"
        titulo="DUAS ORIGENS INDEPENDENTES"
        sub="O único teste que não verifica uma fonte contra ela mesma. A divulgação sai de resultados.tse.jus.br durante a noite; os boletins saem do portal de dados abertos, depois, por outro caminho. Divergência é achado forte. Convergência é necessária e não suficiente."
      >
        {b ? <Boletins d={b} /> : <Nota>carregando</Nota>}
      </Secao>

      <Secao
        n="9"
        forca=""
        titulo="O QUE ESTA AUDITORIA NÃO RESPONDE"
        sub="Está aqui por desenho. Relatório que só mostra o que passou no teste convida a ler “passou” como “está provado”."
      >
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
          <li className="flex gap-2 text-[11px] leading-snug text-[var(--texto)]">
            <span className="text-[var(--amarelo)]">▸</span>
            <span>
              Manipulação ocorrida antes de a urna assinar o boletim não
              aparece em teste nenhum desta página. Só auditoria física da
              urna e votação paralela alcançam isso.
            </span>
          </li>
        </ul>
      </Secao>

      <p className="pb-8 text-[10px] leading-relaxed text-[var(--texto-fraco)]">
        {d.versao}
        {f ? ` · ${f.versao}` : ""} · eleição {d.eleicao} · abrangência{" "}
        {d.abrangencia} ·{" "}
        {Number(d.pct_apurado).toLocaleString("pt-BR", {
          minimumFractionDigits: 2,
        })}
        % apurado. Todo número desta página é cálculo nosso sobre dado oficial
        do TSE, e nunca é apresentado como resultado oficial.
      </p>
    </div>
  );
}

function Vereditos({
  contasFecham,
  temContas,
  material,
  viraria,
  f,
  b,
}: {
  contasFecham: boolean;
  temContas: boolean;
  material: boolean;
  viraria: boolean;
  f: ForenseResposta | null;
  b: BoletinsResposta | null;
}) {
  const impossiveis = f?.impossibilidades_total;
  const itens = [
    {
      p: "A aritmética publicada fecha?",
      r: !temContas ? "NÃO VERIFICADO" : contasFecham ? "SIM" : "NÃO",
      ok: temContas && contasFecham,
      neutro: !temContas,
    },
    {
      p: "O que destoa pesa o bastante para virar?",
      r: material ? "SIM" : "NÃO",
      ok: !material,
      neutro: false,
    },
    {
      p: "Há seção aritmeticamente impossível?",
      r:
        impossiveis === undefined
          ? "SEM DADO"
          : impossiveis > 0
            ? inteiro(impossiveis)
            : "NENHUMA",
      ok: impossiveis === 0,
      neutro: impossiveis === undefined,
    },
    {
      p: "Boletins e divulgação dizem o mesmo?",
      r: !b?.disponivel ? "SEM DADO" : b.tudo_confere ? "SIM" : "NÃO",
      ok: Boolean(b?.disponivel && b.tudo_confere),
      neutro: !b?.disponivel,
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
            className="mt-1.5 text-[19px] font-bold leading-none"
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

function Secao({
  n,
  forca,
  titulo,
  sub,
  children,
}: {
  n: string;
  forca: string;
  titulo: string;
  sub: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-2">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className="text-[12px] font-bold tracking-[0.14em] text-[var(--azul-claro)]">
            {n} · {titulo}
          </h2>
          {forca && (
            <span className="font-mono text-[9px] tracking-wider text-[var(--texto-fraco)]">
              {forca}
            </span>
          )}
        </div>
        <p className="mt-0.5 max-w-[100ch] text-[11px] leading-snug text-[var(--texto-fraco)]">
          {sub}
        </p>
      </div>
      {children}
    </section>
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
  const largura = Math.max(0.3, Math.min(100, fator * 100));
  return (
    <div className="border border-[var(--borda)] p-3">
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <p className="text-[11px] tracking-[0.1em] text-[var(--texto-fraco)]">
            VOTOS QUE PRECISARIAM TROCAR DE LADO PARA EMPATAR
          </p>
          <p className="mt-1 font-mono text-[26px] font-bold leading-none">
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
              color: d.achado_material
                ? "var(--vermelho)"
                : "var(--verde-claro)",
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
      <p className="mt-1.5 text-[11px] leading-snug">
        Os lotes marcados carregam{" "}
        <strong
          style={{
            color: d.achado_material
              ? "var(--vermelho)"
              : "var(--verde-claro)",
          }}
        >
          {fator.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}×
        </strong>{" "}
        do volume necessário para empatar.{" "}
        {d.achado_material
          ? "Acima de 1: há volume suficiente para o achado importar, e ele precisa ser investigado na origem."
          : "Abaixo de 1: mesmo que cada voto marcado fosse fraudulento e estivesse no lado errado, não daria para mudar o resultado."}
      </p>
    </div>
  );
}

function Conta({ c }: { c: ContaFechada }) {
  return (
    <div
      className="border p-3"
      style={{ borderColor: c.fecha ? "var(--verde)" : "var(--vermelho)" }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[12px] font-bold">{c.nome}</p>
        <span
          className="px-1.5 py-px text-[10px] font-bold text-black"
          style={{ background: c.fecha ? "var(--verde)" : "var(--vermelho)" }}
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
            <dd className="font-mono text-[12px]">{inteiro(v)}</dd>
          </div>
        ))}
        <div className="mt-1 flex justify-between gap-3 border-t border-[var(--borda)] pt-1">
          <dt className="text-[11px] font-bold">soma</dt>
          <dd className="font-mono text-[13px] font-bold">{inteiro(c.obtido)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-[11px] text-[var(--texto-fraco)]">tinha de dar</dt>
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

function Nota({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] leading-snug text-[var(--texto-fraco)]">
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
