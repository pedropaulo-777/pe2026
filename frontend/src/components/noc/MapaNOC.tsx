"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { motion } from "framer-motion";
import type { ResumoUf } from "@/lib/api";
import { inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { nomeDaUf } from "@/lib/ufs";
import type { Geo } from "../mapa-tipos";
import { margemPercentual, MARGEM_MAX } from "../mapa-tipos";
import { CamadaDeVoos, useVoosDeVotos } from "./VooDeVotos";
import { useMovimentoReduzido } from "@/hooks/useMovimentoReduzido";

type Pulso = { id: number; x: number; y: number; cor: string };

/**
 * Largura reservada a direita da malha, dentro do proprio campo do mapa.
 *
 * O detalhe do estado clicado mora ali -- nao num card separado nem num popup
 * sobre a malha. Popup cobre justamente a regiao que se acabou de clicar, e
 * card separado tira o detalhe do contexto geografico; a faixa resolve os
 * dois, ao custo de a malha nao ocupar o campo inteiro.
 */
const LARGURA_DETALHE = 212;

/**
 * Razão largura/altura que a malha ocupa de fato quando desenhada.
 *
 * O Brasil é um pouco mais alto que largo em Mercator, então um painel largo
 * sobra nas laterais: `fitSize` centraliza a projeção e deixa faixas vazias
 * dos dois lados. Com esta razão a moldura pode ser estreitada até o tamanho
 * do mapa, sem mexer na altura.
 *
 * Medido projetando a malha numa caixa quadrada e lendo o retângulo que ela
 * realmente preencheu — não dá para deduzir isso dos limites em graus, porque
 * Mercator distorce a latitude.
 */
export function aspectoDaMalha(geo: Geo): number {
  const projecao = d3.geoMercator().fitExtent(
    [
      [0, 0],
      [1000, 1000],
    ],
    geo as never,
  );
  const [[x0, y0], [x1, y1]] = d3.geoPath(projecao).bounds(geo as never);
  const altura = y1 - y0;
  return altura > 0 ? (x1 - x0) / altura : 1;
}

/**
 * Mapa de monitoramento.
 *
 * Passar o mouse sobre um estado mostra o resumo imediatamente, sem clique.
 * Quando chega lote novo de votos, o estado afetado emite um pulso — a leitura
 * é a mesma de um mapa de tráfego: o movimento indica onde o dado está
 * entrando, e some sozinho.
 *
 * A geometria é projetada uma vez por tamanho de container e nunca é
 * reconstruída quando chega dado novo, conforme o CLAUDE.md exige.
 */
export function MapaNOC({
  geo,
  ufs,
  selecionada,
  onSelecionar,
  onLarguraNatural,
}: {
  geo: Geo;
  ufs: Map<string, ResumoUf>;
  selecionada: string | null;
  onSelecionar: (sigla: string) => void;
  /**
   * Informa a largura que o mapa ocupa na altura disponível.
   *
   * Derivada SÓ da altura, de propósito: se dependesse da largura observada,
   * o pai ajustaria a largura, o observador reagiria e a medida oscilaria sem
   * convergir.
   */
  onLarguraNatural?: (largura: number) => void;
}) {
  const caixaRef = useRef<HTMLDivElement | null>(null);
  const [dim, setDim] = useState({ w: 640, h: 440 });
  const [sobre, setSobre] = useState<string | null>(null);
  const [pulsos, setPulsos] = useState<Pulso[]>([]);
  const [fotos, setFotos] = useState<Record<string, { foto?: string }>>({});

  useEffect(() => {
    fetch("/fotos/indice.json")
      .then((r) => r.json())
      .then(setFotos)
      .catch(() => undefined);
  }, []);
  const anterior = useRef<Map<string, number>>(new Map());
  const seq = useRef(0);

  useEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) =>
      setDim({
        w: Math.max(320, e.contentRect.width),
        h: Math.max(260, e.contentRect.height),
      }),
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const aspecto = useMemo(() => aspectoDaMalha(geo), [geo]);

  useEffect(() => {
    onLarguraNatural?.(Math.round(dim.h * aspecto) + LARGURA_DETALHE);
  }, [dim.h, aspecto, onLarguraNatural]);

  //: Area util da malha: o campo menos a faixa do detalhe.
  const larguraMalha = Math.max(240, dim.w - LARGURA_DETALHE);

  const caminhos = useMemo(() => {
    // `fitExtent` ancorado a esquerda, e nao `fitSize`, que centralizaria a
    // malha e espalharia a sobra pelos dois lados. Aqui a sobra tem endereco:
    // fica inteira a direita, que e onde o detalhe aparece.
    const projecao = d3
      .geoMercator()
      .fitExtent(
        [
          [0, 0],
          [larguraMalha, dim.h],
        ],
        geo as never,
      );
    const gerador = d3.geoPath(projecao);
    return geo.features.map((f) => ({
      sigla: f.properties.sigla,
      nome: f.properties.nome,
      d: gerador(f.geometry) ?? "",
      centro: gerador.centroid(f.geometry) as [number, number],
    }));
  }, [geo, dim, larguraMalha]);

  const centros = useMemo(
    () => new Map(caminhos.map((c) => [c.sigla, c.centro])),
    [caminhos],
  );

  // Emite pulso onde os votos aumentaram desde a leitura anterior.
  useEffect(() => {
    const novos: Pulso[] = [];
    for (const [sigla, u] of ufs) {
      const antes = anterior.current.get(sigla);
      if (antes !== undefined && u.votos_validos > antes) {
        const centro = centros.get(sigla);
        if (centro) {
          novos.push({
            id: ++seq.current,
            x: centro[0],
            y: centro[1],
            cor: corCandidato(u.lider_numero).forte,
          });
        }
      }
      anterior.current.set(sigla, u.votos_validos);
    }
    if (novos.length === 0) return;
    setPulsos((p) => [...p, ...novos].slice(-60));
    const t = setTimeout(
      () => setPulsos((p) => p.filter((x) => !novos.some((n) => n.id === x.id))),
      2200,
    );
    return () => clearTimeout(t);
  }, [ufs, centros]);

  // Votos de cada bloco voando do estado para o candidato que os recebeu.
  const voos = useVoosDeVotos(ufs, centros, dim.w, dim.h);

  const destacada = sobre ?? selecionada;
  // O detalhe segue o CLIQUE, nao o ponteiro: passar o mouse sobre a malha
  // trocaria o painel a cada pixel e ele nunca ficaria parado para ser lido.
  const selecionado = selecionada ? ufs.get(selecionada) : null;

  const cor = (sigla: string) => {
    const u = ufs.get(sigla);
    // Sem lider conhecido o estado fica CINZA, nao verde-escuro.
    //
    // Cinza porque, no painel, cor identifica quem recebeu voto. Enquanto o
    // TSE nao publica, ou enquanto a UF esta em 0%, nao ha voto a atribuir --
    // e o verde anterior se confundia com os indicadores de saude e com a
    // barra de totalizacao, que sao verdes de proposito.
    // Cinza enquanto nao ha voto apurado na UF.
    //
    // Dupla guarda, de proposito: a API ja devolve lider nulo com zero voto,
    // mas o mapa e a peca mais visivel do painel e pintar um estado da cor de
    // um candidato antes de existir voto afirma lideranca inexistente. Se a
    // regra do servidor regredir, o mapa continua honesto.
    if (!u?.lider_numero || u.votos_validos <= 0) {
      return { fill: "#23282e", stroke: "#3a424c" };
    }
    const c = corCandidato(u.lider_numero);
    const t = Math.min(margemPercentual(u), MARGEM_MAX) / MARGEM_MAX;
    return {
      fill: d3.interpolateRgb(c.fraca, c.forte)(0.3 + t * 0.7),
      stroke: c.forte,
    };
  };

  return (
    <div
      ref={caixaRef}
      className="relative h-full w-full"
      onMouseLeave={() => setSobre(null)}
    >
      <svg
        viewBox={`0 0 ${dim.w} ${dim.h}`}
        className="h-full w-full"
        role="img"
        aria-label="Mapa de monitoramento da apuração por estado"
      >
        <defs>
          <filter id="brilho">
            <feGaussianBlur stdDeviation="2.4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {caminhos.map((c) => {
          const { fill, stroke } = cor(c.sigla);
          const ativo = destacada === c.sigla;
          return (
            <path
              key={c.sigla}
              d={c.d}
              fill={fill}
              stroke={ativo ? "#ffdf00" : stroke}
              strokeWidth={ativo ? 1.8 : 0.5}
              strokeOpacity={ativo ? 1 : 0.55}
              className="cursor-pointer transition-[fill] duration-500"
              onMouseEnter={() => setSobre(c.sigla)}
              onClick={() => onSelecionar(c.sigla)}
            />
          );
        })}

        {pulsos.map((p) => (
          <circle
            key={p.id}
            cx={p.x}
            cy={p.y}
            fill="none"
            stroke={p.cor}
            className="pulso"
            filter="url(#brilho)"
          />
        ))}

        {caminhos.map((c) => (
          <text
            key={`t-${c.sigla}`}
            x={c.centro[0]}
            y={c.centro[1]}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={dim.w > 700 ? 11 : 9.5}
            fontFamily="ui-monospace, monospace"
            fill={destacada === c.sigla ? "#ffdf00" : "#cfe9d8"}
            opacity={destacada === c.sigla ? 1 : 0.75}
            pointerEvents="none"
          >
            {c.sigla}
          </text>
        ))}
      </svg>

      <CamadaDeVoos voos={voos} largura={dim.w} altura={dim.h} />

      <DetalheDoEstado
        uf={selecionado ?? null}
        centro={selecionado ? centros.get(selecionado.uf.toUpperCase()) : undefined}
        larguraMalha={larguraMalha}
        largura={dim.w}
        altura={dim.h}
        fotos={fotos}
        aoFechar={() => selecionada && onSelecionar(selecionada)}
      />
    </div>
  );
}

/**
 * Detalhe do estado, num bloco único na faixa à direita do mapa.
 *
 * Lugar fixo: o bloco nasce sempre no mesmo ponto e só o conteúdo muda, com um
 * fade. O cartão que acompanhava a altura do estado obrigava a procurar a
 * informação de novo a cada clique — com o lugar fixo, o olho aprende onde
 * olhar uma vez e comparar dois estados vira clicar duas vezes e ler o mesmo
 * ponto da tela.
 *
 * Sem contorno e sem dividir em cartões: a moldura em volta de cada pedaço
 * fazia três objetos onde há um só assunto — o estado e como ele votou.
 *
 * ## A linha
 *
 * Dois segmentos contínuos: sobe inclinado a partir do estado e dobra numa
 * horizontal até o bloco. Reta direta cruzaria a malha em diagonal longa
 * passando por cima de outros estados e sugeriria relação com eles; o joelho
 * deixa o caminho visivelmente artificial, que é o ponto.
 *
 * A inclinação é de 45° sempre que couber, e fica mais íngreme quando o estado
 * está perto da faixa — por isso cada estado tem seu próprio ângulo, sem que
 * nenhum deles precise ser escolhido à mão.
 *
 * ## O feixe
 *
 * A linha não nasce pronta: ela é desenhada do estado até o bloco, e o bloco
 * só aparece depois que ela chega. Lê como uma consulta sendo feita e
 * respondida, em vez de um cartão que pisca do nada — e é a mesma gramática
 * dos voos de votos, que já percorrem o mapa.
 *
 * Branco porque a ligação não é dado: é o painel apontando. Verde, azul e
 * amarelo já significam coisa nesta tela — saúde, interface, destaque —, e a
 * seta que liga um estado à sua ficha não deve herdar nenhum desses sentidos.
 * Branco é a única cor aqui que não quer dizer nada, que é exatamente o que
 * se quer dela.
 *
 * Um pulso curto percorre a linha depois de pronta, devagar. Com movimento
 * reduzido tudo isso some e a linha simplesmente aparece — ela atravessa a
 * tela, e é esse o tipo de movimento que a preferência pede para evitar.
 */
/** Cor da ligação e do pulso. Ver o cabeçalho sobre por que é branco. */
const BRANCO_LIGACAO = "#ffffff";

function DetalheDoEstado({
  uf,
  centro,
  larguraMalha,
  largura,
  altura,
  fotos,
  aoFechar,
}: {
  uf: ResumoUf | null;
  centro: [number, number] | undefined;
  larguraMalha: number;
  largura: number;
  altura: number;
  fotos: Record<string, { foto?: string }>;
  aoFechar: () => void;
}) {
  // Antes de qualquer `return`: hook nao pode ficar atras de condicao.
  //
  // Desestruturado de proposito. `useMovimentoReduzido()` devolve um objeto;
  // atribui-lo inteiro deixa `semMovimento` sempre verdadeiro, e o TypeScript
  // nao reclama porque a variavel so aparece em contexto booleano. O efeito
  // foi a ligacao nascer pronta e sem pulso em TODA tela, inclusive nas que
  // nao pedem movimento reduzido.
  const { reduzido: semMovimento } = useMovimentoReduzido();

  const margem = 10;
  const faixaX = larguraMalha + margem;
  const faixaLargura = largura - faixaX - margem;
  if (faixaLargura < 140 || !uf) return null;

  // O bloco mora no alto da faixa; a linha entra na altura do nome do estado.
  const topoY = margem;
  const entradaY = topoY + 26;

  const nome = nomeDaUf(uf.uf);

  const ordenados = Object.entries(uf.por_candidato)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2);

  // Diagonal a 45° quando cabe; mais ingreme quando o estado esta perto da
  // faixa. O `max` com 18 evita que um estado quase colado vire uma vertical.
  let caminho: string | null = null;
  let comprimento = 0;
  if (centro) {
    const [cx, cy] = centro;
    const subida = cy - entradaY;
    const espaco = Math.max(18, faixaX - 6 - cx);
    // Trecho horizontal garantido antes do bloco.
    //
    // Sem ele, um estado proximo da faixa -- PB, PE, AL -- gastava todo o
    // avanco na diagonal e a horizontal saia com comprimento zero: o joelho
    // sumia e sobrava uma reta unica, que e justamente a forma que esta
    // ligacao evita.
    const horizontalMin = 38;
    const avanco = Math.max(
      12,
      Math.min(Math.abs(subida), espaco - horizontalMin),
    );
    const joelhoX = cx + avanco;
    const fimX = faixaX - 6;
    caminho = `M ${cx} ${cy} L ${joelhoX} ${entradaY} H ${fimX}`;
    // Calculado, nao medido com `getTotalLength`: sao dois segmentos retos, e
    // a conta dispensa esperar o no existir no DOM para animar o traco.
    comprimento =
      Math.hypot(joelhoX - cx, entradaY - cy) + Math.max(0, fimX - joelhoX);
  }

  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {caminho && centro && (
        // `key` na SVG inteira: trocar de estado remonta a subarvore e o
        // desenho recomeca. Sem isso o segundo clique encontrava os nos ja
        // montados, o `initial` nao valia, e a ligacao simplesmente aparecia.
        //
        // O prefixo nao e enfeite: esta SVG e o bloco abaixo sao IRMAOS, e
        // chave igual entre irmaos deixa a reconciliacao indefinida. Com as
        // duas valendo `uf.uf`, o React montava a ligacao nova sem remover a
        // antiga, e as linhas se acumulavam na tela a cada clique.
        <svg
          key={`ligacao-${uf.uf}`}
          className="absolute inset-0 h-full w-full overflow-visible"
          viewBox={`0 0 ${largura} ${altura}`}
          shapeRendering="geometricPrecision"
        >
          {/* Brilho por CAMADAS, sem `feGaussianBlur`.
              O filtro obrigava o navegador a rasterizar a linha antes de
              desenhar, e o resultado aparecia serrilhado -- tanto mais quanto
              mais inclinado o trecho, porque a diagonal e onde a escada de
              pixels se ve. Tres tracos sobrepostos, do largo e translucido ao
              fino e opaco, dao o mesmo halo e continuam vetor ate o fim. */}
          {[
            { w: 7, o: 0.07 },
            { w: 3.4, o: 0.14 },
            { w: 1.4, o: 0.85 },
          ].map((camada) => (
            <motion.path
              key={camada.w}
              d={caminho}
              fill="none"
              stroke={BRANCO_LIGACAO}
              strokeWidth={camada.w}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={camada.o}
              strokeDasharray={comprimento}
              initial={{ strokeDashoffset: semMovimento ? 0 : comprimento }}
              animate={{ strokeDashoffset: 0 }}
              transition={{ duration: semMovimento ? 0 : 0.5, ease: "easeOut" }}
            />
          ))}

          {/* Pulso percorrendo a linha ja pronta. */}
          {!semMovimento &&
            [
              { w: 6, o: 0.16 },
              { w: 2.2, o: 0.9 },
            ].map((camada) => (
              <motion.path
                key={`pulso-${camada.w}`}
                d={caminho}
                fill="none"
                stroke={BRANCO_LIGACAO}
                strokeWidth={camada.w}
                strokeLinecap="round"
                opacity={camada.o}
                strokeDasharray={`16 ${comprimento}`}
                initial={{ strokeDashoffset: comprimento }}
                animate={{ strokeDashoffset: -16 }}
                transition={{
                  duration: 1.9,
                  ease: "linear",
                  repeat: Infinity,
                  repeatDelay: 1.1,
                  delay: 0.5,
                }}
              />
            ))}

          <motion.circle
            cx={centro[0]}
            cy={centro[1]}
            r="3"
            fill={BRANCO_LIGACAO}
            initial={{ opacity: semMovimento ? 0.9 : 0 }}
            animate={{ opacity: 0.9 }}
            transition={{ duration: 0.2 }}
          />
        </svg>
      )}

      <motion.div
        key={`bloco-${uf.uf}`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{
          duration: 0.45,
          ease: "easeOut",
          // Espera o feixe chegar: primeiro a consulta, depois a resposta.
          delay: semMovimento ? 0 : 0.42,
        }}
        className="absolute"
        style={{ left: faixaX, top: topoY, width: faixaLargura }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {/* Caixa alta pelo CSS, e nao por `toUpperCase()`: o dado segue
                com a grafia correta, e so a apresentacao muda. Importa para
                "Espirito Santo" e "Para", cujos acentos a caixa alta
                dispensaria se a troca fosse no texto.

                Corpo conforme o nome: "Acre" e "Rio Grande do Norte" dividem
                a mesma faixa estreita. Tamanho fixo ou truncava o nome longo,
                ou desperdicava a faixa com o curto. Os limites sao menores do
                que pareceria necessario porque maiuscula e cerca de 15% mais
                larga que minuscula no mesmo corpo. */}
            <p
              className="font-bold uppercase leading-[1.08] text-[var(--amarelo)]"
              style={{
                fontSize: nome.length <= 9 ? 21 : nome.length <= 14 ? 17 : 14,
                letterSpacing: "0.015em",
              }}
            >
              {nome}
            </p>
            <p className="mt-1 font-mono text-[9px] text-[var(--texto-fraco)]">
              {uf.uf.toUpperCase()} · {percentual(uf.percentual_totalizado)}{" "}
              apurado
            </p>
          </div>

          <button
            type="button"
            onClick={aoFechar}
            title="fechar"
            className="pointer-events-auto -mt-1 shrink-0 px-1 font-mono text-[15px] leading-none text-[var(--texto-fraco)] transition-colors hover:text-[var(--amarelo)]"
          >
            ×
          </button>
        </div>

        <div className="mt-3 flex flex-col gap-3">
          {ordenados.map(([numero, votos]) => {
            const c = corCandidato(numero);
            return (
              <div key={numero} className="flex items-center gap-2">
                <Retrato numero={numero} foto={fotos[numero]?.foto} />
                <div className="min-w-0 flex-1">
                  <p
                    className="truncate text-[11px] font-bold leading-tight"
                    style={{ color: c.forte }}
                  >
                    {nomeExibicao(numero, numero)}
                  </p>
                  <p className="font-mono text-[9px] leading-tight text-[var(--texto-fraco)]">
                    {inteiro(votos)} votos
                  </p>
                  <p
                    className="mt-0.5 font-mono text-[21px] font-bold leading-none"
                    style={{ color: c.forte }}
                  >
                    {/* Encadeamento opcional: campo novo do schema. Sem ele o
                        detalhe mostra "—" em vez de derrubar o painel. */}
                    {percentual(uf.percentual_por_candidato?.[numero])}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </motion.div>
    </div>
  );
}

function Retrato({ numero, foto }: { numero: string; foto?: string }) {
  const c = corCandidato(numero);
  return (
    <div
      className="h-[58px] w-[46px] shrink-0 overflow-hidden rounded-[2px]"
      style={{ border: `1px solid ${c.forte}` }}
    >
      {foto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={foto} alt={numero} className="h-full w-full object-cover" />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center font-mono text-[13px]"
          style={{ background: c.fraca, color: c.forte }}
        >
          {numero}
        </div>
      )}
    </div>
  );
}
