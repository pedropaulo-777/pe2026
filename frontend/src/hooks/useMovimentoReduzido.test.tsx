import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useMovimentoReduzido } from "./useMovimentoReduzido";

function fingirPreferencia(reduzido: boolean) {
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

describe("useMovimentoReduzido", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("não reduz quando o sistema não pede", () => {
    fingirPreferencia(false);
    const { result } = renderHook(() => useMovimentoReduzido());
    expect(result.current.reduzido).toBe(false);
    expect(result.current.preferenciaDoSistema).toBe(false);
  });

  it("reduz por padrão quando o sistema pede", () => {
    fingirPreferencia(true);
    const { result } = renderHook(() => useMovimentoReduzido());
    expect(result.current.reduzido).toBe(true);
  });

  it("deixa o operador liberar o movimento naquela tela", () => {
    fingirPreferencia(true);
    const { result } = renderHook(() => useMovimentoReduzido());
    act(() => result.current.alternar());
    expect(result.current.liberado).toBe(true);
    expect(result.current.reduzido).toBe(false);
    // A preferência do sistema continua sendo reportada: o painel não mente
    // sobre o estado da máquina, só decide diferente.
    expect(result.current.preferenciaDoSistema).toBe(true);
  });

  it("guarda a escolha para o próximo carregamento", () => {
    fingirPreferencia(true);
    const primeiro = renderHook(() => useMovimentoReduzido());
    act(() => primeiro.result.current.alternar());
    primeiro.unmount();

    const segundo = renderHook(() => useMovimentoReduzido());
    expect(segundo.result.current.reduzido).toBe(false);
  });

  it("propaga a escolha para as outras instâncias da mesma tela", () => {
    // Regressao: o botao no topo e o mapa sao instancias separadas deste
    // hook. Com a escolha so no `localStorage`, o rotulo mudava para
    // "MOVIMENTO LIBERADO" e os voos continuavam parados ate alguem
    // recarregar a pagina -- o evento `storage` do navegador so dispara em
    // OUTRAS abas, nunca na que escreveu.
    fingirPreferencia(true);
    const botao = renderHook(() => useMovimentoReduzido());
    const mapa = renderHook(() => useMovimentoReduzido());

    expect(mapa.result.current.reduzido).toBe(true);
    act(() => botao.result.current.alternar());
    expect(mapa.result.current.reduzido).toBe(false);
  });

  it("volta a respeitar a preferência ao alternar de novo", () => {
    fingirPreferencia(true);
    const botao = renderHook(() => useMovimentoReduzido());
    const mapa = renderHook(() => useMovimentoReduzido());

    act(() => botao.result.current.alternar());
    act(() => botao.result.current.alternar());
    expect(mapa.result.current.reduzido).toBe(true);
  });

  it("liberar não tem efeito quando o sistema não pede redução", () => {
    fingirPreferencia(false);
    const { result } = renderHook(() => useMovimentoReduzido());
    act(() => result.current.alternar());
    expect(result.current.reduzido).toBe(false);
  });
});
