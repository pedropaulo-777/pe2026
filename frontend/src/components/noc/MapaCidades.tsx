"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { criarApi, type Ambiente, type ResumoMunicipio } from "@/lib/api";
import { inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";

type Feicao = {
  type: "Feature";
  properties: { codarea: string };
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][] | number[][][][];
  };
};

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
    const turno = ambiente.eleicao === 6258 ? 2 : 1;
    criarApi(ambiente)
      .municipios(turno)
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

    const k = Math.min(dim.w / largura, dim.h / altura);
    const dx = (dim.w - largura * k) / 2;
    const dy = (dim.h - altura * k) / 2;

    const projetar = (p: [number, number]): [number, number] | null => {
      const [mx, my] = mercator(p);
      if (!Number.isFinite(mx) || !Number.isFinite(my)) return null;
      // O eixo y do Mercator cresce para o norte e o do canvas para baixo.
      return [dx + (mx - caixa.x0) * k, dy + (caixa.y1 - my) * k];
    };
    return { projetar, features: malha.features };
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
  }, [geometria, porIbge, dim]);

  /** Hit-testing exato: refaz o caminho e pergunta se o ponto caiu dentro. */
  const aoMover = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !geometria) return;
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // De trás para a frente: os últimos desenhados são os que estão por cima.
    for (let i = geometria.features.length - 1; i >= 0; i--) {
      const f = geometria.features[i];
      tracar(ctx, f, geometria.projetar);
      if (ctx.isPointInPath(x, y)) {
        setSob(porIbge.get(f.properties.codarea) ?? null);
        return;
      }
    }
    setSob(null);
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
            onMouseLeave={() => setSob(null)}
            style={{ width: dim.w, height: dim.h }}
            className="cursor-crosshair"
          />
          <p className="absolute left-2 top-1 font-mono text-[10px] text-[var(--texto-fraco)]">
            {inteiro(dados.length)} municípios · cor pela liderança,
            intensidade pela margem
          </p>
          {sob && <Dica m={sob} />}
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
