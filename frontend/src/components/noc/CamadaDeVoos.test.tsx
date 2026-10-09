import { render, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CamadaDeVoos, type Voo } from "./VooDeVotos";

/**
 * Regressão de capacidade do navegador.
 *
 * O pacote já foi movido por `offset-path` + `offset-distance` animados por
 * CSS. Funcionava na máquina de desenvolvimento e **não funcionava em outras
 * da mesma rede**: `offset-path: path()` só existe no Safari a partir da 16 e
 * no Firefox a partir da 72. Onde falta suporte, a declaração é ignorada em
 * silêncio — o rastro aparecia (SVG puro) e a bolinha não saía do lugar.
 *
 * Falha por capacidade não aparece em log nem em erro: só olhando outra tela.
 * Por isso o que se fixa aqui não é a estética do voo, é a dependência:
 *
 * 1. a posição sai de `getPointAtLength`, da API de geometria do SVG 1.1, que
 *    existe em qualquer navegador capaz de desenhar o mapa;
 * 2. nada no componente depende de `offset-path`.
 */

/**
 * jsdom não implementa geometria de SVG — e nem sempre expõe
 * `SVGPathElement`, daí o recuo para `SVGElement`. O stub é o próprio ponto
 * do teste: se o componente deixar de chamar estes métodos, ele voltou a
 * depender de outra coisa para posicionar o pacote.
 */
function instalarGeometriaSvg(comprimento = 1000) {
  const proto = (globalThis.SVGPathElement?.prototype ??
    globalThis.SVGElement?.prototype) as unknown as {
    getTotalLength?: () => number;
    getPointAtLength?: (d: number) => DOMPoint;
  };
  if (!proto) throw new Error("ambiente de teste sem SVGElement");

  proto.getTotalLength = function () {
    return comprimento;
  };
  // Caminho de referência: reta de (0,0) a (100,100) ao longo do comprimento.
  proto.getPointAtLength = function (d: number) {
    const u = Math.min(1, Math.max(0, d / comprimento));
    return { x: u * 100, y: u * 100 } as DOMPoint;
  };
}

function voo(extra: Partial<Voo> = {}): Voo {
  return {
    id: 1,
    numero: "22",
    caminho: "M 0 0 Q 50 20 100 100",
    x1: 0,
    y1: 0,
    cor: "#1f6feb",
    espessura: 12,
    duracao: 2,
    atraso: 0,
    votos: 5000,
    ...extra,
  };
}

function bolinha(container: HTMLElement): SVGCircleElement {
  const svg = container.querySelector("svg");
  const c = svg?.querySelector("circle");
  if (!c) throw new Error("nenhum círculo de pacote renderizado");
  return c as SVGCircleElement;
}

/**
 * Quadros dirigidos a mão, sem timers falsos.
 *
 * Implementar `requestAnimationFrame` sobre `setTimeout` faz o vitest recusar
 * o `cancelAnimationFrame` da limpeza do efeito — ele rastreia qual API criou
 * o timer. Aqui o laço é uma fila própria e o relógio é explícito, que é o que
 * permite medir a posição do pacote em instantes escolhidos.
 */
let relogio = 0;
let proximoId = 1;
const pendentes = new Map<number, FrameRequestCallback>();

function instalarQuadros() {
  relogio = 0;
  proximoId = 1;
  pendentes.clear();
  vi.stubGlobal("performance", { now: () => relogio });
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = proximoId++;
    pendentes.set(id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    pendentes.delete(id);
  });
}

/** Avança `ms` em `quadros` passos, rodando o laço de animação em cada um. */
async function avancar(ms: number, quadros = 1) {
  const passo = ms / quadros;
  for (let i = 0; i < quadros; i++) {
    relogio += passo;
    const fila = [...pendentes.values()];
    pendentes.clear();
    await act(async () => {
      for (const cb of fila) cb(relogio);
    });
  }
}

describe("CamadaDeVoos", () => {
  beforeEach(() => {
    instalarGeometriaSvg();
    instalarQuadros();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("não depende de offset-path para mover o pacote", () => {
    const { container } = render(
      <CamadaDeVoos voos={[voo()]} largura={600} altura={500} />,
    );
    expect(container.querySelectorAll(".pacote-voo")).toHaveLength(0);
    expect(container.innerHTML).not.toContain("offset-path");
    expect(container.innerHTML).not.toContain("offsetPath");
  });

  it("desenha o pacote como círculo dentro do mesmo SVG do rastro", () => {
    const { container } = render(
      <CamadaDeVoos voos={[voo()]} largura={600} altura={500} />,
    );
    const svg = container.querySelector("svg");
    expect(svg?.querySelector("path.rastro-voo")).toBeTruthy();
    expect(svg?.querySelector("circle")).toBeTruthy();
  });

  it("move o pacote ao longo do voo, pela geometria do caminho", async () => {
    const { container } = render(
      <CamadaDeVoos voos={[voo({ duracao: 2, atraso: 0 })]} largura={600} altura={500} />,
    );

    await avancar(600, 6);
    const c = bolinha(container);
    const meio = [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))];

    await avancar(800, 8);
    const depois = [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))];

    expect(depois[0]).toBeGreaterThan(meio[0]);
    expect(meio[0]).toBeGreaterThan(0);
  });

  it("mantém o pacote invisível durante o atraso", async () => {
    const { container } = render(
      <CamadaDeVoos voos={[voo({ atraso: 3, duracao: 2 })]} largura={600} altura={500} />,
    );
    await avancar(900, 9);
    expect(Number(bolinha(container).getAttribute("opacity"))).toBe(0);
  });

  it("apaga o pacote depois que o voo termina", async () => {
    const { container } = render(
      <CamadaDeVoos voos={[voo({ atraso: 0, duracao: 1 })]} largura={600} altura={500} />,
    );
    await avancar(2000, 20);
    expect(Number(bolinha(container).getAttribute("opacity"))).toBe(0);
  });

  it("desenha um rastro e um pacote por voo", () => {
    const voos = [voo({ id: 1 }), voo({ id: 2 }), voo({ id: 3 })];
    const { container } = render(
      <CamadaDeVoos voos={voos} largura={600} altura={500} />,
    );
    expect(container.querySelectorAll("path.rastro-voo")).toHaveLength(3);
    expect(container.querySelectorAll("svg circle")).toHaveLength(3);
  });

  it("pinta o pacote na cor do candidato que recebeu os votos", () => {
    const { container } = render(
      <CamadaDeVoos voos={[voo({ cor: "#e02424" })]} largura={600} altura={500} />,
    );
    expect(bolinha(container).getAttribute("fill")).toBe("#e02424");
  });
});
