import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NumeroQueSobe } from "./NumeroQueSobe";

const num = (t: string) => Number(t.replace(/\./g, ""));

function lido(): number {
  return num(document.body.textContent?.trim() ?? "0");
}

/**
 * Finge a preferência de movimento reduzido, que jsdom não implementa.
 *
 * É o cenário da máquina onde o contador "só atualizava": o sistema pede
 * menos movimento.
 */
function fingirMovimentoReduzido(reduzido: boolean) {
  vi.stubGlobal("matchMedia", (consulta: string) => ({
    matches: reduzido && consulta.includes("prefers-reduced-motion"),
    media: consulta,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
}

describe("NumeroQueSobe", () => {
  beforeEach(() => fingirMovimentoReduzido(false));
  afterEach(() => vi.unstubAllGlobals());

  it("mostra o valor inicial sem animar na montagem", () => {
    render(<NumeroQueSobe valor={53_879_538} />);
    expect(lido()).toBe(53_879_538);
  });

  it("formata em pt-BR", () => {
    render(<NumeroQueSobe valor={1_234_567} />);
    expect(screen.getByText("1.234.567")).toBeTruthy();
  });

  it("passa por valores intermediários até o novo total", async () => {
    const { rerender } = render(<NumeroQueSobe valor={1_000_000} duracao={0.4} />);
    rerender(<NumeroQueSobe valor={2_000_000} duracao={0.4} />);

    await waitFor(
      () => {
        const v = lido();
        expect(v).toBeGreaterThan(1_000_000);
        expect(v).toBeLessThan(2_000_000);
      },
      { timeout: 1000, interval: 10 },
    );
  });

  it("termina exatamente no valor oficial", async () => {
    const { rerender } = render(<NumeroQueSobe valor={1_000_000} duracao={0.2} />);
    rerender(<NumeroQueSobe valor={1_234_567} duracao={0.2} />);
    await waitFor(() => expect(lido()).toBe(1_234_567), { timeout: 2000 });
  });

  it("nunca mostra valor acima do alvo", async () => {
    const vistos: number[] = [];
    const { rerender } = render(<NumeroQueSobe valor={1_000_000} duracao={0.4} />);
    rerender(<NumeroQueSobe valor={1_500_000} duracao={0.4} />);

    const relogio = setInterval(() => vistos.push(lido()), 10);
    await waitFor(() => expect(lido()).toBe(1_500_000), { timeout: 2000 });
    clearInterval(relogio);

    expect(vistos.every((v) => v <= 1_500_000)).toBe(true);
    expect(vistos.every((v) => v >= 1_000_000)).toBe(true);
  });

  it("nunca anda para trás", async () => {
    const vistos: number[] = [];
    const { rerender } = render(<NumeroQueSobe valor={1_000_000} duracao={0.4} />);
    rerender(<NumeroQueSobe valor={1_800_000} duracao={0.4} />);

    const relogio = setInterval(() => vistos.push(lido()), 10);
    await waitFor(() => expect(lido()).toBe(1_800_000), { timeout: 2000 });
    clearInterval(relogio);

    for (let i = 1; i < vistos.length; i++) {
      expect(vistos[i]).toBeGreaterThanOrEqual(vistos[i - 1]);
    }
  });

  it("conta mesmo com movimento reduzido ligado", async () => {
    // Regressao: o contador respeitava `prefers-reduced-motion` e trocava o
    // numero de uma vez. O resultado era o painel "so atualizando" em telas
    // com efeitos de animacao desligados no sistema -- facil de ter sem
    // perceber. Um algarismo que muda no lugar nao desloca nada; a preferencia
    // existe por desconforto com deslocamento, e vale para os voos no mapa,
    // nao para isto.
    fingirMovimentoReduzido(true);

    const { rerender } = render(<NumeroQueSobe valor={1_000_000} duracao={0.4} />);
    rerender(<NumeroQueSobe valor={2_000_000} duracao={0.4} />);

    await waitFor(
      () => {
        const v = lido();
        expect(v).toBeGreaterThan(1_000_000);
        expect(v).toBeLessThan(2_000_000);
      },
      { timeout: 1000, interval: 10 },
    );
  });

  it("aceita valor ausente sem quebrar", () => {
    render(<NumeroQueSobe valor={null} />);
    expect(document.body.textContent).toContain("—");
  });
});
