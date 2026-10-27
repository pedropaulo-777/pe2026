"use client";

import { motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";

import { criarApi, type Ambiente, type ResumoMunicipio } from "@/lib/api";
import { inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { useFotos } from "@/components/noc/BarrasVoto3D";
import { useMovimentoReduzido } from "@/hooks/useMovimentoReduzido";

type Feicao = {
  type: "Feature";
  properties: { codarea: string };
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][] | number[][][][];
  };
};

/** Faixa do detalhe, à direita. Mesma medida do mapa por estado. */
const LARGURA_DETALHE = 212;

const BRANCO_LIGACAO = "#ffffff";

/** Mercator esférico, em radianos. Mesma fórmula do `d3.geoMercator`. */
function mercator([lon, lat]: [number, number]): [number, number] {
  const f = (lat * Math.PI) / 180;
  return [(lon * Math.PI) / 180, Math.log(Math.tan(Math.PI / 4 + f / 2))];
}

/** Retângulo envolvente da malha, já em Mercator. Caro, e feito uma vez só. */
function envolvente(features: Feicao[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const varrer = (c: unknown): void => {
    const a = c as number[];
    if (typeof a[0] === "number") {
      const [x, y] = mercator([a[0], a[1]]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      return;
    }
    for (const sub of c as unknown[]) varrer(sub);
  };
  for (const f of features) varrer(f.geometry.coordinates);
  return { x0, y0, x1, y1 };
}

/** Zoom e deslocamento. `k` multiplica, `x`/`y` deslocam, em pixels de CSS. */
type Vista = { k: number; x: number; y: number };

const VISTA_INICIAL: Vista = { k: 1, x: 0, y: 0 };

/** Limites do zoom. Abaixo de 1 o mapa encolheria dentro da própria moldura;
 *  acima de 60 um município de São Paulo já ocupa a tela inteira. */
const ZOOM_MIN = 1;
const ZOOM_MAX = 60;

/**
 * Aplica, na ordem, a densidade do monitor e depois a vista.
 *
 * Fica numa função só porque o desenho e a detecção do mouse PRECISAM usar a
 * mesma matriz. Se divergissem, o clique acertaria um município e a cor
 * mostraria outro — e o erro seria invisível até alguém conferir à mão.
 */
function aplicar(
  ctx: CanvasRenderingContext2D,
  escala: number,
  v: Vista,
): void {
  ctx.setTransform(escala * v.k, 0, 0, escala * v.k, escala * v.x, escala * v.y);
}

/**
 * Traça a feição no contexto, deixando o caminho pronto para `fill` ou
 * `isPointInPath`.
 *
 * Usada pelos dois — desenho e detecção do mouse — de propósito: se o traçado
 * do teste de acerto divergisse do traçado pintado, a dica apontaria um
 * município e a cor mostraria outro, e o erro seria invisível até alguém
 * conferir à mão.
 *
 * `Polygon` e `MultiPolygon` diferem só em um nível de aninhamento. O primeiro
 * anel de cada polígono é o contorno; os seguintes são buracos, e a regra
 * `nonzero` do canvas já os vaza sozinha desde que cada anel seja fechado.
 */
function tracar(
  ctx: CanvasRenderingContext2D,
  f: Feicao,
  projetar: (p: [number, number]) => [number, number] | null,
): void {
  const poligonos =
    f.geometry.type === "Polygon"
      ? [f.geometry.coordinates as number[][][]]
      : (f.geometry.coordinates as number[][][][]);

  ctx.beginPath();
  for (const poligono of poligonos) {
    for (const anel of poligono) {
      let iniciado = false;
      for (const ponto of anel) {
        const p = projetar(ponto as [number, number]);
        // Ponto fora do domínio da projeção volta nulo. Pular em vez de
        // interromper: um vértice perdido deforma o contorno de um município,
        // e abortar o anel apagaria o município inteiro.
        if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
        if (iniciado) ctx.lineTo(p[0], p[1]);
        else {
          ctx.moveTo(p[0], p[1]);
          iniciado = true;
        }
      }
      if (iniciado) ctx.closePath();
    }
  }
}

type Malha = {
  type: "FeatureCollection";
  features: Feicao[];
};

/**
 * Mapa municipal: 5.570 polígonos, um por cidade.
 *
 * ## Por que canvas, e não SVG como o mapa das UFs
 *
 * O mapa de estados desenha 27 caminhos e pode ser SVG, que dá eventos de
 * mouse de graça. Aqui são 5.570 — duas ordens de grandeza a mais. Em SVG
 * isso significa 5.570 nós no DOM, cada um com seus ouvintes; a primeira
 * pintura demora e qualquer atualização obriga o navegador a reconciliar a
 * árvore inteira. Em canvas é uma passada de desenho, e o custo não depende
 * de quantos polígonos existem.
 *
 * O preço é perder o *hit-testing* gratuito do DOM. Ele é recuperado com
 * `isPointInPath` sobre os mesmos caminhos já construídos — resposta exata,
 * não aproximação por proximidade de centroide.
 *
 * ## Por que a geometria não é redesenhada a cada atualização
 *
 * A projeção e os caminhos são calculados uma vez e guardados. Quando o dado
 * muda, só a cor de preenchimento muda. É a mesma regra do mapa 3D, e pela
 * mesma razão: reprojetar 5.570 polígonos a cada leitura gastaria quadro
 * inteiro para redesenhar algo que não se moveu.
 *
 * ## A cor
 *
 * Matiz pela liderança, opacidade pela margem. Município decidido por meio
 * ponto não pode ter a mesma força visual de um decidido por quarenta — num
 * mapa de 5.570 peças, cor chapada transforma disputa em goleada.
 */
export function MapaCidades({
  ambiente,
  gatilho,
}: {
  ambiente: Ambiente;
  gatilho: number | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [malha, setMalha] = useState<Malha | null>(null);
  const [dados, setDados] = useState<ResumoMunicipio[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [dim, setDim] = useState({ w: 0, h: 0 });
  const [sob, setSob] = useState<ResumoMunicipio | null>(null);
  // O detalhe segue o CLIQUE, e a dica segue o PONTEIRO. Mesma divisão do
  // mapa por estado, e pela mesma razão: um painel que troca a cada pixel do
  // mouse nunca fica parado para ser lido.
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista>(VISTA_INICIAL);
  // Arrasto vive em ref, não em estado: ele muda a cada `mousemove` e um
  // `setState` por quadro só para guardar a posição anterior forçaria uma
  // renderização de React a 60 Hz sem nada novo para pintar.
  const arrasto = useRef<{ x: number; y: number; moveu: boolean } | null>(null);
  const fotos = useFotos();
  const caixaRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let vivo = true;
    fetch("/geo/br-mun.json")
      .then((r) => r.json())
      .then((m) => vivo && setMalha(m))
      .catch(() => vivo && setErro("malha municipal indisponível"));
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    let vivo = true;
    criarApi(ambiente)
      .municipios(ambiente.turno)
      .then((d) => vivo && setDados(d))
      .catch(() => vivo && setDados([]));
    return () => {
      vivo = false;
    };
  }, [ambiente, gatilho]);

  // Mede o contêiner em vez de assumir tamanho: o mapa divide a coluna com
  // as abas e a altura disponível muda com a janela.
  //
  // A medida direta na montagem não é redundante com o `ResizeObserver` — é o
  // caminho principal. O RO foi observado não disparar a primeira notificação
  // quando o painel está numa aba de fundo, e o componente monta exatamente
  // aí, ao trocar de aba. Sem esta linha o canvas nascia 0×0 e nada aparecia.
  useEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    const medir = () => {
      const r = el.getBoundingClientRect();
      setDim({ w: Math.floor(r.width), h: Math.floor(r.height) });
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    window.addEventListener("resize", medir);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", medir);
    };
  }, []);

  const porIbge = useMemo(
    () => new Map(dados.map((d) => [d.codigo_ibge, d])),
    [dados],
  );

  /**
   * Retângulo envolvente da malha, em Mercator. Só depende da malha.
   *
   * Separado do ajuste ao tamanho de propósito: varrer as coordenadas dos
   * 5.570 municípios custa alguns milhões de pontos, e isso não pode repetir
   * a cada vez que a janela muda de largura.
   */
  const caixa = useMemo(
    () => (malha ? envolvente(malha.features) : null),
    [malha],
  );

  /**
   * Projeção ajustada ao tamanho atual.
   *
   * ## Por que a projeção é própria, e não `d3.geoMercator().fitSize()`
   *
   * Duas falhas medidas no navegador, e a mesma raiz. Primeiro, `d3.geoPath`
   * escrevendo no contexto do canvas pintava todos os 5.570 polígonos como um
   * retângulo chapado. Depois, trocado o traçado por `moveTo`/`lineTo`, o
   * `fitSize` passou a desenhar o Brasil em 32×34 pixels dentro de um canvas
   * de 384×311 — escala do **mundo inteiro**, não do objeto: 2π de largura em
   * Mercator contra 0,726 do Brasil, e 384/2π dá exatamente esses 32 px.
   *
   * Os dois sintomas são o mesmo defeito: neste bundle o `geoPath` não
   * percorre estas feições, então não desenha nada de útil e o `bounds()` que
   * o `fitSize` usa cai no recorte do mundo.
   *
   * A fórmula do Mercator tem quatro linhas e o ajuste outras quatro. Foram
   * verificadas no navegador contra a malha real antes de entrar aqui, e
   * tiram do caminho uma dependência que já falhou duas vezes no mesmo lugar.
   */
  const geometria = useMemo(() => {
    if (!malha || !caixa || dim.w <= 0 || dim.h <= 0) return null;
    const largura = caixa.x1 - caixa.x0;
    const altura = caixa.y1 - caixa.y0;
    if (!(largura > 0) || !(altura > 0)) return null;

    // A malha ocupa só o que sobra da faixa do detalhe, como no mapa por
    // estado: o cartão mora num espaço reservado, e não por cima do desenho.
    const larguraMalha = Math.max(240, dim.w - LARGURA_DETALHE);
    const k = Math.min(larguraMalha / largura, dim.h / altura);
    const dx = (larguraMalha - largura * k) / 2;
    const dy = (dim.h - altura * k) / 2;

    const projetar = (p: [number, number]): [number, number] | null => {
      const [mx, my] = mercator(p);
      if (!Number.isFinite(mx) || !Number.isFinite(my)) return null;
      // O eixo y do Mercator cresce para o norte e o do canvas para baixo.
      return [dx + (mx - caixa.x0) * k, dy + (caixa.y1 - my) * k];
    };
    return {
      projetar,
      features: malha.features,
      larguraMalha: Math.max(240, dim.w - LARGURA_DETALHE),
    };
  }, [malha, caixa, dim.w, dim.h]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !geometria || dim.w <= 0) return;
    const escala = window.devicePixelRatio || 1;
    canvas.width = dim.w * escala;
    canvas.height = dim.h * escala;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(escala, 0, 0, escala, 0, 0);
    ctx.clearRect(0, 0, dim.w, dim.h);

    // Recorte na área do mapa: com zoom e deslocamento a malha passa a
    // exceder a moldura, e sem isto ela invadiria a faixa do detalhe e o
    // cartão ficaria sobre um fundo pintado.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, geometria.larguraMalha, dim.h);
    ctx.clip();

    aplicar(ctx, escala, vista);

    for (const f of geometria.features) {
      const d = porIbge.get(f.properties.codarea);
      tracar(ctx, f, geometria.projetar);
      if (!d?.lider_numero) {
        // Literal, e não `var(--trilho)`: canvas não resolve custom property
        // de CSS, e um valor inválido é descartado em silêncio — o polígono
        // sairia com a cor do anterior, que é pior que cinza.
        ctx.fillStyle = "#16202b";
      } else {
        const cor = corCandidato(d.lider_numero);
        // Margem de 0 a 30 pontos mapeada em opacidade de 0,25 a 1. O piso
        // existe para que município apertado ainda apareça; o teto em 30
        // porque acima disso a diferença visual já não informa.
        const m = Math.min(30, Number(d.margem_pontos) || 0);
        ctx.globalAlpha = 0.25 + (m / 30) * 0.75;
        ctx.fillStyle = cor.forte;
      }
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Contorno do selecionado por último, para não ficar sob o vizinho.
    // Dois traços: o escuro afasta o amarelo das cores vizinhas, que num
    // município de poucos pixels encostam no contorno por todos os lados.
    if (selecionada) {
      const f = geometria.features.find(
        (x) => x.properties.codarea === selecionada,
      );
      if (f) {
        tracar(ctx, f, geometria.projetar);
        ctx.lineJoin = "round";
        ctx.strokeStyle = "#000";
        // Espessura dividida pelo zoom: o traço está em coordenadas já
        // ampliadas, e sem a divisão um contorno de 1,6px vira 16px em zoom
        // 10 e engole o município que deveria destacar.
        ctx.lineWidth = 3.5 / vista.k;
        ctx.stroke();
        ctx.strokeStyle = "#ffdf00";
        ctx.lineWidth = 1.6 / vista.k;
        ctx.stroke();
      }
    }
    ctx.restore();
  }, [geometria, porIbge, dim, selecionada, vista]);

  /** Qual município está sob o ponto, ou `null`. */
  const acharSob = (e: React.MouseEvent<HTMLCanvasElement>): Feicao | null => {
    const canvas = canvasRef.current;
    if (!canvas || !geometria) return null;
    const r = canvas.getBoundingClientRect();
    const escala = window.devicePixelRatio || 1;
    // `isPointInPath` recebe coordenada de DISPOSITIVO, sem a transformação
    // corrente — daí a multiplicação pela escala do monitor. Com a tela em
    // 100% isso é a identidade, e por isso o erro passava despercebido; em
    // tela de alta densidade o alvo ficava deslocado.
    const x = (e.clientX - r.left) * escala;
    const y = (e.clientY - r.top) * escala;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.save();
    aplicar(ctx, escala, vista);
    // De trás para a frente: os últimos desenhados são os que estão por cima.
    for (let i = geometria.features.length - 1; i >= 0; i--) {
      const f = geometria.features[i];
      tracar(ctx, f, geometria.projetar);
      if (ctx.isPointInPath(x, y)) {
        ctx.restore();
        return f;
      }
    }
    ctx.restore();
    return null;
  };

  /** Roda do mouse: amplia mantendo fixo o ponto sob o cursor. */
  const aoRodar = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const r = canvas.getBoundingClientRect();
    const cx = e.clientX - r.left;
    const cy = e.clientY - r.top;
    setVista((v) => {
      const fator = Math.exp(-e.deltaY * 0.0015);
      const k = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.k * fator));
      // Ponto do mapa sob o cursor, antes e depois: igualar os dois é o que
      // faz a ampliação acontecer "no cursor" em vez de no canto da tela.
      const px = (cx - v.x) / v.k;
      const py = (cy - v.y) / v.k;
      return { k, x: cx - k * px, y: cy - k * py };
    });
  };

  const aoPressionar = (e: React.MouseEvent<HTMLCanvasElement>) => {
    arrasto.current = { x: e.clientX, y: e.clientY, moveu: false };
  };

  const aoSoltar = () => {
    arrasto.current = null;
  };

  const aoMover = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const a = arrasto.current;
    if (a) {
      const dx = e.clientX - a.x;
      const dy = e.clientY - a.y;
      // Três pixels de tolerância: sem eles, o tremor natural da mão entre
      // apertar e soltar contaria como arrasto e o clique nunca selecionaria.
      if (!a.moveu && Math.hypot(dx, dy) > 3) a.moveu = true;
      if (a.moveu) {
        a.x = e.clientX;
        a.y = e.clientY;
        setVista((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
        setSob(null);
      }
      return;
    }
    const f = acharSob(e);
    setSob(f ? (porIbge.get(f.properties.codarea) ?? null) : null);
  };

  /**
   * Centro do município selecionado, em pixels do canvas.
   *
   * Centro do retângulo envolvente, e não centroide de área. Para a ponta de
   * uma linha de ligação a diferença é invisível, e o centroide verdadeiro
   * exigiria somar áreas de anéis com buracos — conta que não paga o que
   * entrega aqui.
   */
  const centro = useMemo((): [number, number] | null => {
    if (!geometria || !selecionada) return null;
    const f = geometria.features.find(
      (x) => x.properties.codarea === selecionada,
    );
    if (!f) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const varrer = (c: unknown): void => {
      const a = c as number[];
      if (typeof a[0] === "number") {
        const p = geometria.projetar([a[0], a[1]]);
        if (!p) return;
        if (p[0] < x0) x0 = p[0];
        if (p[0] > x1) x1 = p[0];
        if (p[1] < y0) y0 = p[1];
        if (p[1] > y1) y1 = p[1];
        return;
      }
      for (const sub of c as unknown[]) varrer(sub);
    };
    varrer(f.geometry.coordinates);
    if (!Number.isFinite(x0)) return null;
    // A vista entra aqui também: o centro sai em coordenadas projetadas, e a
    // linha de ligação é desenhada em SVG, que não passa pela matriz do
    // canvas. Sem isto a ponta ficaria onde o município estava antes do zoom.
    const px = (x0 + x1) / 2;
    const py = (y0 + y1) / 2;
    return [vista.k * px + vista.x, vista.k * py + vista.y];
  }, [geometria, selecionada, vista]);

  const aoClicar = (e: React.MouseEvent<HTMLCanvasElement>) => {
    // Arrastar o mapa não é escolher um município.
    if (arrasto.current?.moveu) return;
    const f = acharSob(e);
    // Clicar no mesmo município fecha, como o × do cartão. Clicar no vazio
    // também fecha — é o gesto que todo mapa com detalhe lateral aceita.
    const codigo = f?.properties.codarea ?? null;
    setSelecionada((atual) => (codigo && codigo !== atual ? codigo : null));
  };

  if (erro) {
    return (
      <p className="flex h-full items-center justify-center text-[11px] text-[var(--texto-fraco)]">
        {erro}
      </p>
    );
  }

  return (
    <div ref={caixaRef} className="relative h-full w-full">
      {!malha || dados.length === 0 ? (
        <p className="flex h-full items-center justify-center px-6 text-center text-[11px] leading-snug text-[var(--texto-fraco)]">
          {!malha
            ? "carregando malha municipal do IBGE"
            : "coleta municipal ainda não executada para este turno"}
        </p>
      ) : (
        <>
          <canvas
            ref={canvasRef}
            onMouseMove={aoMover}
            onMouseLeave={() => {
              setSob(null);
              aoSoltar();
            }}
            onMouseDown={aoPressionar}
            onMouseUp={aoSoltar}
            onClick={aoClicar}
            onWheel={aoRodar}
            onDoubleClick={() => setVista(VISTA_INICIAL)}
            style={{ width: dim.w, height: dim.h }}
            className={vista.k > 1 ? "cursor-grab" : "cursor-crosshair"}
          />
          <DetalheDaCidade
            m={selecionada ? (porIbge.get(selecionada) ?? null) : null}
            centro={centro}
            larguraMalha={geometria?.larguraMalha ?? dim.w}
            largura={dim.w}
            altura={dim.h}
            fotos={fotos}
            aoFechar={() => setSelecionada(null)}
          />
          <p className="absolute left-2 top-1 font-mono text-[10px] text-[var(--texto-fraco)]">
            {inteiro(dados.length)} municípios · cor pela liderança,
            intensidade pela margem
          </p>
          <p className="absolute left-2 top-5 font-mono text-[10px] text-[var(--texto-fraco)]">
            roda amplia · arraste desloca · duplo clique reenquadra
          </p>
          {vista.k > 1 && (
            <button
              type="button"
              onClick={() => setVista(VISTA_INICIAL)}
              className="absolute right-2 top-1 border border-[var(--borda)] bg-[var(--cartao)] px-2 py-0.5 font-mono text-[10px] text-[var(--texto-fraco)] transition-colors hover:text-[var(--amarelo)]"
              style={{ right: LARGURA_DETALHE + 8 }}
            >
              {vista.k.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}×
              · REENQUADRAR
            </button>
          )}
          {sob && !selecionada && <Dica m={sob} />}
        </>
      )}
    </div>
  );
}

function Dica({ m }: { m: ResumoMunicipio }) {
  const pares = Object.entries(m.por_candidato).sort((a, b) => b[1] - a[1]);
  return (
    <div className="pointer-events-none absolute bottom-2 left-2 border border-[var(--borda)] bg-[var(--cartao)] px-3 py-2">
      <p className="text-[12px] font-bold text-[var(--texto)]">
        {m.nome}
        <span className="ml-1.5 text-[10px] text-[var(--texto-fraco)]">
          {m.uf}
        </span>
      </p>
      <p className="font-mono text-[10px] text-[var(--texto-fraco)]">
        {percentual(m.percentual_totalizado)} apurado ·{" "}
        {inteiro(m.votos_validos)} válidos
      </p>
      <div className="mt-1 flex flex-col gap-0.5">
        {pares.slice(0, 2).map(([n, v]) => {
          const cor = corCandidato(n);
          const pct = m.votos_validos > 0 ? (v / m.votos_validos) * 100 : 0;
          return (
            <div key={n} className="flex items-baseline gap-2">
              <span
                className="w-[118px] truncate text-[11px] font-bold"
                style={{ color: cor.forte }}
              >
                {nomeExibicao(n, n)}
              </span>
              <span
                className="font-mono text-[12px] font-bold"
                style={{ color: cor.forte }}
              >
                {pct.toLocaleString("pt-BR", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
                %
              </span>
              <span className="font-mono text-[10px] text-[var(--texto-fraco)]">
                {inteiro(v)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Cartão do município selecionado, irmão do `DetalheDoEstado`.
 *
 * Mesma anatomia e mesma estética de propósito: faixa reservada à direita,
 * ligação com joelho saindo do município, nome em amarelo, retrato e
 * percentual grande de cada um dos dois. Trocar de nível de recorte não
 * deveria obrigar a reaprender a tela.
 *
 * O que muda é só o que o nível exige. Município tem nome bem mais longo que
 * UF, então o corpo da letra cede mais, e a sigla do estado aparece junto do
 * percentual apurado — existem dezenas de municípios homônimos em estados
 * diferentes, e sem a sigla o cartão seria ambíguo.
 */
function DetalheDaCidade({
  m,
  centro,
  larguraMalha,
  largura,
  altura,
  fotos,
  aoFechar,
}: {
  m: ResumoMunicipio | null;
  centro: [number, number] | null;
  larguraMalha: number;
  largura: number;
  altura: number;
  fotos: Record<string, { foto?: string }>;
  aoFechar: () => void;
}) {
  // Antes de qualquer `return`: hook não pode ficar atrás de condição.
  // Desestruturado — ver a mesma nota no detalhe do estado.
  const { reduzido: semMovimento } = useMovimentoReduzido();

  const margem = 10;
  const faixaX = larguraMalha + margem;
  const faixaLargura = largura - faixaX - margem;
  if (faixaLargura < 140 || !m) return null;

  const topoY = margem;
  const entradaY = topoY + 26;

  const ordenados = Object.entries(m.por_candidato)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2);

  let caminho: string | null = null;
  let comprimento = 0;
  if (centro) {
    const [cx, cy] = centro;
    const subida = cy - entradaY;
    const espaco = Math.max(18, faixaX - 6 - cx);
    const horizontalMin = 38;
    const avanco = Math.max(
      12,
      Math.min(Math.abs(subida), espaco - horizontalMin),
    );
    const joelhoX = cx + avanco;
    const fimX = faixaX - 6;
    caminho = `M ${cx} ${cy} L ${joelhoX} ${entradaY} H ${fimX}`;
    comprimento =
      Math.hypot(joelhoX - cx, entradaY - cy) + Math.max(0, fimX - joelhoX);
  }

  const nome = m.nome;
  const camadas = [
    { w: 7, o: 0.07 },
    { w: 3.4, o: 0.14 },
    { w: 1.1, o: 0.85 },
  ];

  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {caminho && centro && (
        // `key` na SVG inteira e prefixada: ver a nota no detalhe do estado
        // sobre irmãos com a mesma chave acumulando linhas na tela.
        <svg
          key={`ligacao-${m.codigo_ibge}`}
          className="absolute inset-0 h-full w-full overflow-visible"
          viewBox={`0 0 ${largura} ${altura}`}
          shapeRendering="geometricPrecision"
        >
          {camadas.map((camada) => (
            <motion.path
              key={`base-${camada.w}`}
              d={caminho}
              fill="none"
              stroke={BRANCO_LIGACAO}
              strokeWidth={camada.w}
              strokeLinecap="round"
              opacity={camada.o}
              initial={{ pathLength: semMovimento ? 1 : 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: semMovimento ? 0 : 0.4, ease: "easeOut" }}
            />
          ))}

          {!semMovimento &&
            camadas.map((camada) => (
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
        key={`bloco-${m.codigo_ibge}`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{
          duration: 0.45,
          ease: "easeOut",
          delay: semMovimento ? 0 : 0.42,
        }}
        className="absolute"
        style={{ left: faixaX, top: topoY, width: faixaLargura }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {/* Corpo conforme o nome, como no estado — só que a escala desce
                mais: nome de município vai de três letras a mais de vinte na
                mesma faixa de 212px. */}
            <p
              className="font-bold uppercase leading-[1.08] text-[var(--amarelo)]"
              style={{
                fontSize:
                  nome.length <= 9
                    ? 21
                    : nome.length <= 14
                      ? 17
                      : nome.length <= 20
                        ? 14
                        : 12,
                letterSpacing: "0.015em",
              }}
            >
              {nome}
            </p>
            <p className="mt-1 font-mono text-[9px] text-[var(--texto-fraco)]">
              {m.uf} · {percentual(m.percentual_totalizado)} apurado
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
            // Percentual calculado aqui, e não vindo do TSE como no estado:
            // do município guardamos os votos, não o `pvap` publicado. A
            // divisão por válidos dá o mesmo número, com o arredondamento
            // feito na tela — e por isso o rodapé do painel marca o mapa de
            // cidades como cálculo, e não como dado reproduzido.
            const pct =
              m.votos_validos > 0 ? (votos / m.votos_validos) * 100 : 0;
            return (
              <div key={numero} className="flex items-center gap-2">
                <RetratoCidade numero={numero} foto={fotos[numero]?.foto} />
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
                    {pct.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                    %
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

function RetratoCidade({ numero, foto }: { numero: string; foto?: string }) {
  const c = corCandidato(numero);
  if (!foto) {
    return (
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center border font-mono text-[13px] font-bold"
        style={{ borderColor: c.forte, color: c.forte }}
      >
        {numero}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={foto}
      alt=""
      className="h-10 w-10 shrink-0 border object-cover"
      style={{ borderColor: c.forte }}
    />
  );
}
