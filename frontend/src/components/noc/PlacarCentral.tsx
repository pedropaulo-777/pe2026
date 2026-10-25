"use client";

import { motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import type { Candidato, ResultadoAbrangencia } from "@/lib/api";
import { inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { NumeroQueSobe } from "./NumeroQueSobe";
import { Origem } from "../Origem";
import { useMovimentoReduzido } from "@/hooks/useMovimentoReduzido";

type Foto = { foto?: string };

/** Quem ganhou mais votos no último bloco, e quanto. */
type Bloco = {
  id: number;
  numero: string;
  lado: "esquerda" | "direita";
  delta: number;
};

/**
 * Os dois lados da corda, e onde ela se divide.
 *
 * Exportado porque a aba de liderança é desenhada fora do placar — por cima
 * da barra — e precisa da mesma leitura. Um único lugar calcula a divisão,
 * senão as duas peças poderiam discordar sobre quem está à frente.
 *
 * A posição é fixada pelo número do candidato, não por quem está na frente.
 * A divisão ignora os demais candidatos, brancos e nulos: é proporção entre os
 * dois primeiros, cálculo nosso, e não o percentual do TSE sobre votos
 * válidos.
 */
export function ladosDoCabo(dados: ResultadoAbrangencia) {
  const porNumero = new Map(dados.candidatos.map((c) => [c.numero, c]));
  const esquerda = porNumero.get("13") ?? dados.candidatos[1];
  const direita = porNumero.get("22") ?? dados.candidatos[0];
  const vE = esquerda?.votos ?? 0;
  const vD = direita?.votos ?? 0;
  const soma = vE + vD;

  // Eleito: lido AQUI porque a aba, o fundo e o placar precisam da mesma
  // leitura, e todos recebem este objeto. Em tres lugares separados, eles
  // poderiam discordar sobre um ponto em que discordar e inaceitavel.
  //
  // Sem trava por numero de candidatos. Havia uma, exigindo exatamente dois
  // nomes, e ela existia para compensar uma regra errada no backend: a conta
  // de la respondia "quem esta na frente e inalcancavel", que garante o
  // PRIMEIRO LUGAR e nao o cargo. O atalho escondia o erro em vez de
  // corrigi-lo -- e so escondia na tela, enquanto a API seguia afirmando.
  //
  // Hoje o backend responde a pergunta certa: maioria absoluta dos votos
  // validos ja garantida. Isso vale nos dois turnos, e a apresentacao nao
  // precisa saber de regra eleitoral nenhuma.
  const eleito = soma > 0 ? dados.derivado.vencedor_definido : null;

  return {
    esquerda,
    direita,
    vE,
    vD,
    divisor: soma > 0 ? (vE / soma) * 100 : 50,
    eleito,
  };
}

/**
 * Placar central: o painel inteiro é o cabo de guerra.
 *
 * O fundo do banner é dividido na proporção entre os dois primeiros colocados,
 * e os candidatos ficam nas pontas da corda, sobrepostos ao próprio território
 * que conquistaram. A divisão move-se a cada bloco.
 *
 * A posição é fixada pelo número do candidato, não por quem está à frente. Se
 * os lados trocassem durante a apuração, o painel estaria contando uma
 * história em vez de mostrar um número.
 *
 * O cabo é CÁLCULO, não dado do TSE: a divisão fica na proporção entre os dois
 * primeiros, ignorando demais candidatos, brancos e nulos. Os percentuais nos
 * cards, esses sim, são os publicados pelo TSE sobre o total de votos válidos.
 * Bases diferentes de propósito.
 */
export function PlacarCentral({
  dados,
  aguardando = false,
}: {
  dados: ResultadoAbrangencia;
  /**
   * O TSE ainda nao publicou este pleito.
   *
   * Monta a mesma estrutura em tons de cinza, com tudo em zero e um aviso
   * sobre a corda. Ver `lib/emEspera.ts` para o molde e para o porque.
   */
  aguardando?: boolean;
}) {
  const [fotos, setFotos] = useState<Record<string, Foto>>({});

  useEffect(() => {
    fetch("/fotos/indice.json")
      .then((r) => r.json())
      .then(setFotos)
      .catch(() => undefined);
  }, []);

  const { esquerda, direita, vE, vD, divisor, eleito: eleitoBruto } =
    ladosDoCabo(dados);

  const corE = corCandidato(esquerda?.numero);
  const corD = corCandidato(direita?.numero);

  // `aguardando` exclui o pleito não publicado, onde tudo está em zero; o
  // resto da regra vive em `ladosDoCabo`, para a aba, o fundo e o selo nunca
  // discordarem.
  const eleito = aguardando ? null : eleitoBruto;

  // ── Bloco: quem recebeu mais votos desde a leitura anterior ──────────
  //
  // É delta entre snapshots, não número do TSE. E é o resultado de UM bloco:
  // alternar a cada atualização é o comportamento normal de uma apuração, não
  // tendência. Nada aqui afirma crescimento sustentado.
  const anterior = useRef<Map<string, number> | null>(null);
  const seq = useRef(0);
  const [bloco, setBloco] = useState<Bloco | null>(null);

  useEffect(() => {
    const atual = new Map<string, number>();
    if (esquerda) atual.set(esquerda.numero, esquerda.votos);
    if (direita) atual.set(direita.numero, direita.votos);

    const antes = anterior.current;
    anterior.current = atual;
    if (!antes) return;

    const dE = esquerda ? esquerda.votos - (antes.get(esquerda.numero) ?? esquerda.votos) : 0;
    const dD = direita ? direita.votos - (antes.get(direita.numero) ?? direita.votos) : 0;
    if (dE <= 0 && dD <= 0) return;

    const ganhouEsquerda = dE > dD;
    const vencedor = ganhouEsquerda ? esquerda : direita;
    if (!vencedor) return;

    setBloco({
      id: ++seq.current,
      numero: vencedor.numero,
      lado: ganhouEsquerda ? "esquerda" : "direita",
      delta: Math.max(dE, dD),
    });
  }, [dados.snapshot_id, esquerda, direita]);

  const corBloco = corCandidato(bloco?.numero);

  // Mesma leitura da aba: quem tem mais votos entre os dois da corda.
  const empate = vE === vD;
  const lideraEsquerda = vE > vD;

  return (
    <div className="relative h-full overflow-hidden">
      {/* ── Cabo de guerra: fundo do banner inteiro ──────────────── */}
      {/* Tons escuros nas pontas e vivos junto à divisão: a corda fica
          legível e o texto sobreposto continua lendo nas extremidades. */}
      <motion.div
        className="absolute inset-y-0 left-0"
        style={{
          background: aguardando
            ? `linear-gradient(90deg, ${ESPERA.corda} 0%, ${ESPERA.cordaViva} 100%)`
            : `linear-gradient(90deg, ${corE.fraca} 0%, ${corE.cor} 88%, ${corE.forte} 100%)`,
        }}
        animate={{ width: `${divisor}%` }}
        transition={{ type: "spring", stiffness: 55, damping: 18 }}
      />
      <motion.div
        className="absolute inset-y-0 right-0"
        style={{
          background: aguardando
            ? `linear-gradient(270deg, ${ESPERA.corda} 0%, ${ESPERA.cordaViva} 100%)`
            : `linear-gradient(270deg, ${corD.fraca} 0%, ${corD.cor} 88%, ${corD.forte} 100%)`,
        }}
        animate={{ width: `${100 - divisor}%` }}
        transition={{ type: "spring", stiffness: 55, damping: 18 }}
      />

      {/* Véu escuro: garante contraste do texto sobre as duas cores. */}
      <div className="absolute inset-0 bg-black/45" />


      {/* Única marca fixa: o centro, em preto. A divisão móvel não recebe
          marcador — a mudança de cor já a indica. */}
      <div className="absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-black" />

      {/* Estouro de luz na chegada de bloco, no ponto da divisão. */}
      {bloco && (
        <motion.div
          key={`fulgor-${bloco.id}`}
          className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            left: `${divisor}%`,
            background: `radial-gradient(circle, ${corBloco.forte} 0%, transparent 68%)`,
          }}
          initial={{ width: 16, height: 16, opacity: 0.95 }}
          animate={{ width: 300, height: 220, opacity: 0 }}
          transition={{ duration: 1.3, ease: "easeOut" }}
        />
      )}

      {/* ── Conteúdo sobreposto ──────────────────────────────────── */}
      <div className="relative flex h-full items-center gap-3 px-4">
        <Identidade
          candidato={esquerda}
          foto={fotos[esquerda?.numero ?? ""]?.foto}
          lado="esquerda"
          cinza={aguardando}
          eleito={eleito === esquerda?.numero}
        />

        <div className="flex shrink-0 items-center gap-3">
          <CardPercentual
            candidato={esquerda}
            cor={corE}
            lado="esquerda"
            lider={!aguardando && !empate && lideraEsquerda}
            cinza={aguardando}
          />

          <div className="w-[150px] shrink-0 text-center">
            {/* Sem pleito publicado, a diferença dá lugar ao aviso.
                Aqui e não sobreposto ao placar: por cima, a mensagem cobria os
                dois cards de percentual e nenhum dos dois se lia. Esta coluna
                já é o meio do cabo de guerra, que é onde ela foi pedida. */}
            {aguardando ? (
              <p
                title={
                  "Os arquivos deste pleito ainda não foram publicados pelo " +
                  "TSE. O coletor consulta em intervalo crescente enquanto " +
                  "eles não existem, para não ser bloqueado."
                }
                className="respiro font-mono text-[13px] font-bold leading-[1.35] tracking-[0.12em]"
                style={{
                  color: "var(--aviso-texto)",
                  textShadow: "0 2px 8px rgba(0,0,0,.95)",
                }}
              >
                AGUARDANDO
                <br />
                DADOS DO
                <br />
                T.S.E.
              </p>
            ) : (
              <>
            {/* "DIFERENÇA" em vez de "CÁLCULO": num número solto no meio da
                corda, dizer o que ele é vale mais que dizer de onde veio. A
                cor e a explicação continuam as do selo de cálculo, então a
                distinção entre oficial e derivado não se perde. */}
            <Origem tipo="calculo" rotulo="DIFERENÇA" />
            <p className="mt-1 font-mono text-[17px] font-bold leading-none text-[var(--amarelo)]">
              {inteiro(dados.derivado.diferenca_absoluta)}
            </p>
            <p className="mt-0.5 text-[10px] text-white/70">
              {dados.derivado.diferenca_percentual
                ? `${dados.derivado.diferenca_percentual.replace(".", ",")} p.p.`
                : "—"}
            </p>

            {bloco && (
              <motion.p
                key={`rot-${bloco.id}`}
                className="mt-1 flex items-center justify-center gap-1 font-mono text-[11px] font-bold"
                style={{ color: corBloco.forte }}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: [0, 1, 1, 0], y: 0 }}
                transition={{ duration: 3.2, times: [0, 0.12, 0.75, 1] }}
              >
                <span>{bloco.lado === "esquerda" ? "◀" : "▶"}</span>
                {bloco.numero} +{inteiro(bloco.delta)}
              </motion.p>
            )}
              </>
            )}
          </div>

          <CardPercentual
            candidato={direita}
            cor={corD}
            lado="direita"
            lider={!aguardando && !empate && !lideraEsquerda}
            cinza={aguardando}
          />
        </div>

        <Identidade
          candidato={direita}
          foto={fotos[direita?.numero ?? ""]?.foto}
          lado="direita"
          cinza={aguardando}
          eleito={eleito === direita?.numero}
        />
      </div>

      {/* Depois do conteúdo, de propósito: a régua tem de ficar por cima dos
          cards, senão a marca do centro desaparece justamente no empate, que é
          quando ela importa. */}
      {/* A regua mede uma divisao que ainda nao existe. */}
      {!aguardando && <ReguaDaDivisao divisor={divisor} />}
    </div>
  );
}

/**
 * Verde da aba de liderança.
 *
 * Deliberadamente fora da paleta dos candidatos (13 vermelho, 22 azul): a aba
 * é sinal da interface, não cor de quem recebeu voto. Vestida com a cor do
 * líder, ela seria mais uma superfície colorida sobre a corda já colorida, e
 * justamente no empate — quando as duas metades quase se igualam — é quando
 * ela precisa saltar.
 *
 * Valor fixo, não token de tema, pela mesma razão das cores dos candidatos:
 * fica sobre a corda com véu escuro nos dois temas, e preto sobre verde vivo
 * se lê em ambos. `--verde-claro` escurece no tema claro e o texto preto
 * perderia contraste.
 */
/**
 * Tons do modo de espera.
 *
 * Cinza de proposito: no painel, cor de candidato significa quem recebeu
 * voto. Sem pleito publicado nao ha voto, entao nao pode haver cor.
 */
const ESPERA = {
  corda: "#1b1f24",
  cordaViva: "#2d343c",
  borda: "#3a424c",
  texto: "#8b96a3",
} as const;

const VERDE_ABA = "#2ee57a";
const VERDE_ABA_BORDA = "#009739";

/**
 * Ouro: o estado terminal.
 *
 * Verde e o sinal corrente da interface -- liderança, saúde, coleta em dia --,
 * e lideranca e uma leitura que muda a noite toda. Quando a aritmetica fecha,
 * a leitura deixa de ser provisoria, e a cor muda junto para marcar que aquilo
 * nao volta atras. Ouro tambem nao e a cor de nenhum dos dois candidatos, o
 * que impede o desfecho de parecer mais um elemento do lado de alguem.
 */
const OURO_ABA = "#eecb62";
const OURO_ABA_BORDA = "#c9941f";
const OURO_TEXTO = "#231803";

/**
 * Fundo verde do painel de apuração, do lado de quem está à frente.
 *
 * Vai no painel inteiro, cabeçalho incluído: é por isso que mora aqui e não
 * dentro do placar — o corpo do painel começa abaixo do cabeçalho, e a faixa
 * onde ficam o título e o selo de origem ficaria de fora.
 *
 * Na prática aparece na faixa do cabeçalho, porque no corpo a corda é opaca e
 * cobre tudo que estiver atrás. É esse o efeito pedido: o verde contorna o
 * banner sem invadir o cabo de guerra.
 *
 * Mesmo verde da aba e do card, pela mesma razão: sinal da interface, não cor
 * de candidato. Empate não recebe fundo — não há lado a marcar.
 */
export function FundoDoLider({
  divisor,
  vE,
  vD,
  eleito,
}: ReturnType<typeof ladosDoCabo>) {
  if (vE === vD) return null;
  const lideraEsquerda = vE > vD;
  const tom = eleito ? OURO_ABA : VERDE_ABA;

  return (
    <motion.div
      className="absolute inset-y-0"
      style={{
        [lideraEsquerda ? "left" : "right"]: 0,
        background: `linear-gradient(${lideraEsquerda ? 90 : 270}deg, ${tom}3d 0%, ${tom}17 50%, transparent 92%)`,
      }}
      animate={{ width: `${lideraEsquerda ? divisor : 100 - divisor}%` }}
      transition={{ type: "spring", stiffness: 55, damping: 18 }}
    />
  );
}

/**
 * Aba de liderança, no topo do cabo de guerra.
 *
 * Fica sobre a metade de quem tem mais votos, escrito "À FRENTE". Existe
 * porque numa disputa apertada a divisão da corda cai quase sobre a marca do
 * centro, e aí a corda deixa de responder a pergunta mais simples do painel:
 * quem está na frente. A régua mostra o quanto; a aba mostra de quem.
 *
 * Centrada na metade do lado líder, e não junto à divisão, porque colada ao
 * centro ela voltaria a depender de distinguir dois pontos vizinhos — o
 * problema que ela resolve.
 *
 * Empate exato não ganha líder: a aba vira neutra e diz "EMPATE". Apontar um
 * lado com diferença zero seria afirmar o que o dado não diz.
 *
 * A comparação é entre os dois mesmos candidatos que formam a corda, pelos
 * votos publicados pelo TSE. É leitura direta, não projeção.
 */
export function AbaDeLideranca({
  divisor,
  vE,
  vD,
  eleito,
}: ReturnType<typeof ladosDoCabo>) {
  if (vE === 0 && vD === 0) return null;

  const empate = vE === vD;
  const lideraEsquerda = vE > vD;
  // Meio da faixa do líder. No empate, o próprio centro.
  const posicao = empate
    ? 50
    : lideraEsquerda
      ? divisor / 2
      : divisor + (100 - divisor) / 2;

  // A mesma aba muda de palavra e de cor em vez de uma segunda peca aparecer
  // do lado: a pergunta que ela responde continua sendo "de quem e este lado",
  // e a resposta so ficou definitiva.
  const fundo = empate ? "#111" : eleito ? OURO_ABA : VERDE_ABA;
  const borda = empate ? "#555" : eleito ? OURO_ABA_BORDA : VERDE_ABA_BORDA;

  return (
    // Por fora da barra: o corpo da aba fica acima da borda superior e só a
    // ponta entra nela. Pendurada por dentro, como estava, ela competia com a
    // corda em vez de se destacar dela.
    <motion.div
      className="pointer-events-none absolute z-30 -translate-x-1/2"
      style={{ top: -15 }}
      animate={{ left: `${posicao}%` }}
      transition={{ type: "spring", stiffness: 55, damping: 18 }}
      aria-hidden
    >
      <div
        className="flex items-center justify-center rounded-md shadow-[0_3px_14px_rgba(0,0,0,.85)]"
        style={{
          background: fundo,
          border: `1px solid ${borda}`,
          padding: eleito ? "5px 18px" : "3.5px 13px",
          boxShadow: eleito
            ? "0 3px 14px rgba(0,0,0,.85), 0 0 26px -4px rgba(236,196,80,.65)"
            : undefined,
        }}
      >
        {eleito ? (
          // VENCEDOR na aba, ELEITO no selo do card: a aba aponta uma METADE
          // da corda, e "vencedor" e o que se diz de um lado que ganhou. O
          // selo fica junto ao nome e a foto, onde o que se diz e da pessoa.
          <span className="fonte-selo text-[14px] leading-none" style={{ color: OURO_TEXTO }}>
            VENCEDOR
          </span>
        ) : (
          <span
            className="font-mono text-[11px] font-bold leading-none tracking-[0.16em]"
            style={{ color: empate ? "#d8ecf5" : "#04140a" }}
          >
            {empate ? "EMPATE" : "À FRENTE"}
          </span>
        )}
      </div>

      {/* Ponta que encosta na barra: liga a aba ao lado que ela aponta. Sem
          ela a aba ficaria flutuando e não diria a qual metade se refere. */}
      <div
        className="mx-auto h-0 w-0"
        style={{
          borderLeft: "6px solid transparent",
          borderRight: "6px solid transparent",
          borderTop: `6px solid ${fundo}`,
        }}
      />
    </motion.div>
  );
}

/**
 * Régua do centro da corda.
 *
 * Marca os 50% por fora — acima e abaixo da corda — com seta e traços de
 * escala. Não marca a divisão móvel: essa é o encontro das duas cores, e a
 * distância entre ele e a seta **é** a vantagem, em pontos percentuais
 * diretos, porque a corda mapeia 1 p.p. da disputa em 1% da largura.
 *
 * Existe porque numa disputa apertada a linha preta do centro e o encontro das
 * cores caem a um ponto de distância um do outro: sobrepostos, nenhum dos dois
 * se lê, e o painel perdia exatamente a informação mais disputada da noite.
 *
 * Os traços menores estão a ±2 e ±5 p.p. do centro. É escala, não dado do TSE:
 * a corda é proporção entre os dois primeiros colocados, calculada por nós.
 */
function ReguaDaDivisao({ divisor }: { divisor: number }) {
  const escala = [-5, -2, 2, 5];
  // Halo claro: a seta é preta e passa por cima de vermelho, azul e, no tema
  // claro, de fundo claro. Sem o contorno ela desaparece em algum desses.
  const halo = "drop-shadow(0 0 1.5px rgba(255,255,255,.95))";

  return (
    <div className="pointer-events-none absolute inset-0 z-20" aria-hidden>
      {escala.map((m) => (
        <span key={`t${m}`}>
          <span
            className="absolute top-0 w-px"
            style={{
              left: `${50 + m}%`,
              height: Math.abs(m) === 5 ? 9 : 6,
              background: "rgba(255,255,255,.6)",
            }}
          />
          <span
            className="absolute bottom-0 w-px"
            style={{
              left: `${50 + m}%`,
              height: Math.abs(m) === 5 ? 9 : 6,
              background: "rgba(255,255,255,.6)",
            }}
          />
        </span>
      ))}

      {/* Setas do centro, apontando para a corda. */}
      <span
        className="absolute top-0 -translate-x-1/2"
        style={{
          left: "50%",
          width: 0,
          height: 0,
          borderLeft: "6px solid transparent",
          borderRight: "6px solid transparent",
          borderTop: "9px solid #000",
          filter: halo,
        }}
      />
      <span
        className="absolute bottom-0 -translate-x-1/2"
        style={{
          left: "50%",
          width: 0,
          height: 0,
          borderLeft: "6px solid transparent",
          borderRight: "6px solid transparent",
          borderBottom: "9px solid #000",
          filter: halo,
        }}
      />

      {/* Rótulo do centro, no rodapé da corda. */}
      <span
        className="absolute bottom-[11px] -translate-x-1/2 font-mono text-[8px] font-bold tracking-[0.1em] text-white/80"
        style={{ left: "50%", textShadow: "0 1px 3px rgba(0,0,0,.95)" }}
      >
        50%
      </span>

      {/* Ponteiros da divisão móvel, nas bordas, encostados na régua.
          Ficam em branco translúcido para não competir com a cor de nenhum
          candidato: a cor ali já é a resposta, o ponteiro só diz onde olhar. */}
      <span
        className="absolute top-0 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-white/90"
        style={{ left: `${divisor}%`, boxShadow: "0 0 4px rgba(255,255,255,.9)" }}
      />
      <span
        className="absolute bottom-0 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-white/90"
        style={{ left: `${divisor}%`, boxShadow: "0 0 4px rgba(255,255,255,.9)" }}
      />
    </div>
  );
}

/**
 * Percentual e total de votos do candidato, em card próprio sobre a corda.
 *
 * Alinhamento espelhado: o card da esquerda encosta no início, o da direita no
 * final. Os dois números ficam flagrados contra a borda externa do próprio
 * card, de costas um para o outro, o que mantém a leitura de lados fixos que o
 * placar usa em todo o resto.
 *
 * Percentual e votos são ambos do TSE. O percentual é a string publicada, sem
 * reformatação, sobre o total de votos válidos — base diferente da corda ao
 * fundo, que é proporção entre os dois primeiros e cálculo nosso.
 */
function CardPercentual({
  candidato,
  cor,
  lado,
  lider = false,
  cinza = false,
}: {
  candidato: Candidato | undefined;
  cor: ReturnType<typeof corCandidato>;
  lado: "esquerda" | "direita";
  /** Tem mais votos que o outro. Pinta o fundo do card de verde. */
  lider?: boolean;
  /** Pleito nao publicado: sem cor de candidato. */
  cinza?: boolean;
}) {
  const aDireita = lado === "direita";
  const tom = cinza ? ESPERA.texto : cor.forte;

  // Fundo verde do card de quem está à frente, em degradê até transparente.
  //
  // Em camadas sobre a base escura, não no lugar dela: o percentual é o maior
  // número do painel e perderia contraste se o fundo ficasse translúcido na
  // ponta onde o degradê se apaga.
  //
  // O verde parte da borda externa — o lado do próprio candidato — e se
  // apaga em direção ao centro, de modo que a marca cresce do lado de quem
  // lidera para dentro.
  //
  // Verde pela mesma razão da aba: é sinal da interface, não cor de
  // candidato. A borda e o percentual continuam na cor do candidato, que é
  // identidade e não muda com a disputa.
  const fundo = lider
    ? `linear-gradient(${aDireita ? 270 : 90}deg, ${VERDE_ABA}59 0%, ${VERDE_ABA}24 46%, transparent 86%), rgba(0,0,0,.72)`
    : "rgba(0,0,0,.62)";

  return (
    <div
      className={`shrink-0 rounded-sm px-3 py-2 backdrop-blur-sm ${
        aDireita ? "text-right" : "text-left"
      }`}
      style={{
        background: fundo,
        // Borda e brilho seguem o candidato mesmo no card do líder: são
        // identidade, e trocá-las por verde apagaria de qual candidato é o
        // card justamente onde o olho para primeiro.
        border: `1px solid ${cinza ? ESPERA.borda : cor.forte}`,
        boxShadow: cinza ? "none" : `0 0 24px -8px ${cor.forte}`,
      }}
    >
      <p
        className="font-mono text-[46px] font-bold leading-none tracking-tight"
        style={{ color: tom }}
      >
        {percentual(candidato?.percentual)}
      </p>

      <p
        className="mt-1.5 border-t pt-1.5 font-mono text-[25px] font-bold leading-none text-white"
        style={{ borderColor: cinza ? ESPERA.borda : `${cor.forte}55` }}
      >
        <NumeroQueSobe valor={candidato?.votos} />
      </p>
      <p className="mt-0.5 text-[9px] tracking-[0.14em] text-white/60">VOTOS</p>
    </div>
  );
}

/**
 * Selo de eleito.
 *
 * Ouro porque precisa ser inconfundível de longe e não pode ser a cor de
 * nenhum dos dois candidatos -- um selo azul ou vermelho leria como mais um
 * elemento do lado de alguém, e este é o único momento da noite em que o
 * painel afirma um desfecho.
 *
 * ## Por que diz CÁLCULO
 *
 * Porque é cálculo nosso, e a regra da casa é que cálculo nunca se vista de
 * dado oficial. O painel conclui que a aritmética fechou: a diferença já
 * supera, com folga, todos os votos que ainda podem entrar. Quem proclama e
 * diploma é a Justiça Eleitoral, e recurso, recontagem ou seção anulada são
 * competência dela -- por isso o selo não escreve "eleito pelo TSE".
 *
 * Aparece uma vez e fica. A entrada é curta e sem repetição: num painel que
 * se atualiza sozinho, algo pulsando o tempo todo vira ruído e deixa de
 * marcar o instante em que a informação chegou.
 */
function SeloEleito({ aDireita }: { aDireita: boolean }) {
  const { reduzido } = useMovimentoReduzido();
  return (
    <motion.div
      initial={reduzido ? false : { opacity: 0, scale: 0.9, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.45, ease: "easeOut" }}
      className={`mt-2 flex ${aDireita ? "justify-end" : "justify-start"}`}
    >
      <div
        title="Cálculo do painel: a diferença já supera todos os votos que ainda podem entrar. Não é proclamação — quem diploma é a Justiça Eleitoral."
        className="flex items-center gap-2.5 rounded-[3px] px-3.5 py-1.5"
        style={{
          // Ouro mais claro e menos contrastado de ponta a ponta do que o
          // primeiro desenho: com o gradiente indo até um tom escuro, a
          // palavra perdia contraste na metade final e era isso que a deixava
          // sem nitidez. Aqui o fundo varia pouco, e a letra se sustenta
          // inteira.
          background:
            "linear-gradient(135deg, #f8e3a0 0%, #eecb62 50%, #ddb04a 100%)",
          border: "1px solid #fff4cd",
          boxShadow: "0 0 22px -3px rgba(236,196,80,.5)",
        }}
      >
        <span className="fonte-selo text-[19px] leading-none text-[#231803]">
          ELEITO
        </span>
        <span className="font-mono text-[9px] font-bold leading-none text-[#231803]/60">
          CÁLCULO
        </span>
      </div>
    </motion.div>
  );
}

function Identidade({
  candidato,
  foto,
  lado,
  cinza = false,
  eleito = false,
}: {
  candidato: Candidato | undefined;
  foto?: string;
  lado: "esquerda" | "direita";
  /** Pleito nao publicado: foto dessaturada e sem cor de candidato. */
  cinza?: boolean;
  /** Os votos que faltam ja nao alcancam este candidato. */
  eleito?: boolean;
}) {
  if (!candidato) return <div className="flex-1" />;

  const bruta = corCandidato(candidato.numero);
  const cor = cinza
    ? { cor: ESPERA.cordaViva, forte: ESPERA.borda, fraca: ESPERA.corda }
    : bruta;
  const aDireita = lado === "direita";
  const nome = nomeExibicao(candidato.numero, candidato.nome);

  return (
    <div
      className={`flex min-w-0 flex-1 items-center gap-3 ${
        aDireita ? "flex-row-reverse text-right" : "text-left"
      }`}
    >
      {/* Envoltorio para o halo: ele precisa transbordar, e a moldura da foto
          tem `overflow-hidden` para recortar o retrato. */}
      <div className="relative shrink-0">
        {eleito && (
          <div
            aria-hidden
            className="halo-eleito pointer-events-none absolute -inset-5 rounded-[14px]"
            style={{
              background:
                "radial-gradient(ellipse at center, rgba(243,194,43,.85) 0%, rgba(243,194,43,.35) 45%, transparent 72%)",
              filter: "blur(10px)",
            }}
          />
        )}
      <div
        className="relative h-[150px] w-[120px] shrink-0 overflow-hidden rounded-sm"
        style={{
          border: `2px solid ${eleito ? "#f3c22b" : cor.forte}`,
          boxShadow: eleito
            ? "0 0 30px -4px rgba(0,0,0,.9), 0 0 24px -2px rgba(243,194,43,.7)"
            : "0 0 30px -4px rgba(0,0,0,.9)",
        }}
      >
        {foto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={foto}
            alt={nome}
            className="h-full w-full object-cover"
            style={cinza ? { filter: "grayscale(1) brightness(0.72)" } : undefined}
          />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center font-mono text-3xl"
            style={{ background: cor.fraca, color: cor.forte }}
          >
            {candidato.numero}
          </div>
        )}
      </div>
      </div>

      <div className="min-w-0">
        <h3
          className="text-[27px] font-bold leading-[1.05] tracking-tight drop-shadow-[0_2px_6px_rgba(0,0,0,.95)]"
          style={{ color: cinza ? ESPERA.texto : "#fff" }}
        >
          {nome}
        </h3>

        {/* O número da urna sai de cima da foto e vem para baixo do nome, no
            mesmo corpo dele.
            Sobre o retrato, a tarja cobria o queixo do candidato e disputava
            com o rosto, que é o que identifica à distância. Aqui ele lê como
            o que é: parte do nome — "Lula, 13" —, e na cor do candidato, que
            já é a identidade dele no resto da tela. */}
        <p
          className="font-mono text-[27px] font-bold leading-[1.05]"
          style={{ color: cor.forte }}
        >
          {candidato.numero}
        </p>

        <p className={`mt-1.5 flex items-center gap-2 ${aDireita ? "justify-end" : ""}`}>
          <span
            className="rounded-sm px-1.5 py-0.5 font-mono text-[12px] font-bold"
            style={{ background: cor.forte, color: "#000" }}
          >
            {candidato.partido}
          </span>
          {candidato.situacao && (
            <span className="truncate text-[11px] text-white/70">
              {candidato.situacao}
            </span>
          )}
        </p>

        {eleito && <SeloEleito aDireita={aDireita} />}
      </div>
    </div>
  );
}
