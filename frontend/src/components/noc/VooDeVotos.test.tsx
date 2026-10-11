import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ResumoUf } from "@/lib/api";

import { useVoosDeVotos } from "./VooDeVotos";

/** UF mínima: o hook só lê `por_candidato`, o resto é preenchimento. */
function resumo(uf: string, porCandidato: Record<string, number>): ResumoUf {
  return {
    uf,
    final: false,
    totalizado_em: "2026-10-25T23:30:05Z",
    percentual_totalizado: "50.00",
    votos_validos: Object.values(porCandidato).reduce((a, b) => a + b, 0),
    lider_numero: null,
    lider_nome: null,
    lider_partido: null,
    lider_votos: null,
    lider_percentual: null,
    diferenca_para_segundo: null,
    por_candidato: porCandidato,
    percentual_por_candidato: {},
  };
}

function leitura(
  porUf: Record<string, Record<string, number>>,
): Map<string, ResumoUf> {
  return new Map(
    Object.entries(porUf).map(([uf, cand]) => [uf, resumo(uf, cand)]),
  );
}

const CENTROS = new Map<string, [number, number]>([
  ["SP", [300, 420]],
  ["RJ", [360, 440]],
  ["AM", [140, 180]],
]);

/** Monta o hook e devolve um `avancar` que entrega o bloco seguinte. */
function montar(inicial: Map<string, ResumoUf>) {
  const { result, rerender } = renderHook(
    ({ ufs }: { ufs: Map<string, ResumoUf> }) =>
      useVoosDeVotos(ufs, CENTROS, 900, 600),
    { initialProps: { ufs: inicial } },
  );
  return {
    result,
    avancar: (porUf: Record<string, Record<string, number>>) =>
      rerender({ ufs: leitura(porUf) }),
  };
}

beforeEach(() => {
  // O hook agenda a expiração dos voos. Sem relógio controlado esse timer
  // sobreviveria ao caso e vazaria para o seguinte.
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useVoosDeVotos", () => {
  it("não gera voo na primeira leitura", () => {
    // O acumulado que chega na primeira leitura não é ganho de bloco: tratá-lo
    // como tal faria o mapa despejar a apuração inteira de uma vez na abertura
    // da tela, como se tudo tivesse acabado de ser totalizado.
    const { result } = montar(leitura({ SP: { "13": 1_000_000, "22": 900_000 } }));

    expect(result.current).toEqual([]);
  });

  it("gera um único voo por estado, na direção de quem mais recebeu no bloco", () => {
    const { result, avancar } = montar(
      leitura({ SP: { "13": 1000, "22": 400 } }),
    );

    // Os dois candidatos crescem no mesmo bloco: 13 ganha 300, 22 ganha 700.
    avancar({ SP: { "13": 1300, "22": 1100 } });

    expect(result.current).toHaveLength(1);
    const voo = result.current[0];
    expect(voo.numero).toBe("22");
    expect(voo.votos).toBe(700);
    // Não é a soma do lote: dizer que 22 recebeu 1000 votos deste estado neste
    // bloco seria inflar o que de fato foi para ele.
    expect(voo.votos).not.toBe(1000);
  });

  it("segue o ganho do bloco, não a liderança acumulada da UF", () => {
    // SP é liderado por 13 no acumulado e continua sendo depois do bloco — mas
    // neste bloco quem recebeu mais foi 22. O voo vai para 22.
    const { result, avancar } = montar(
      leitura({ SP: { "13": 5_000_000, "22": 1_000_000 } }),
    );

    avancar({ SP: { "13": 5_010_000, "22": 1_090_000 } });

    expect(result.current).toHaveLength(1);
    expect(result.current[0].numero).toBe("22");
    expect(result.current[0].votos).toBe(90_000);
  });

  it("aponta para 13 quando 13 recebeu mais no bloco", () => {
    const { result, avancar } = montar(leitura({ SP: { "13": 10, "22": 10 } }));

    avancar({ SP: { "13": 810, "22": 110 } });

    expect(result.current).toHaveLength(1);
    expect(result.current[0].numero).toBe("13");
    expect(result.current[0].votos).toBe(800);
  });

  it("gera um voo por estado que avançou, e nenhum pelos parados", () => {
    const { result, avancar } = montar(
      leitura({
        SP: { "13": 1000, "22": 1000 },
        RJ: { "13": 500, "22": 500 },
        AM: { "13": 100, "22": 100 },
      }),
    );

    // SP e AM entregam bloco; RJ fica parado.
    avancar({
      SP: { "13": 1400, "22": 1100 },
      RJ: { "13": 500, "22": 500 },
      AM: { "13": 100, "22": 350 },
    });

    expect(result.current).toHaveLength(2);
    const porEstado = new Map(
      result.current.map((v) => [v.caminho.split(" ")[1], v]),
    );
    // Um voo saindo de SP (x=300) e um de AM (x=140); nenhum do RJ (x=360).
    expect([...porEstado.keys()].sort()).toEqual(["140.0", "300.0"]);
    expect(porEstado.get("300.0")?.numero).toBe("13");
    expect(porEstado.get("300.0")?.votos).toBe(400);
    expect(porEstado.get("140.0")?.numero).toBe("22");
    expect(porEstado.get("140.0")?.votos).toBe(250);
  });

  it("não gera voo quando o estado não avançou", () => {
    const { result, avancar } = montar(leitura({ SP: { "13": 1000, "22": 400 } }));

    avancar({ SP: { "13": 1000, "22": 400 } });

    expect(result.current).toEqual([]);
  });

  it("não gera voo para estado sem centro conhecido no mapa", () => {
    // Sem coordenada não há de onde partir. Inventar uma origem seria desenhar
    // voto saindo de um lugar onde ele não foi apurado.
    const { result, avancar } = montar(leitura({ TO: { "13": 10, "22": 10 } }));

    avancar({ TO: { "13": 900, "22": 10 } });

    expect(result.current).toEqual([]);
  });

  it("não gera voo para estado que aparece só na leitura nova", () => {
    // Sem leitura anterior daquela UF não há ganho de bloco a medir — é o mesmo
    // caso da primeira leitura, restrito a um estado.
    const { result, avancar } = montar(leitura({ SP: { "13": 1000, "22": 400 } }));

    avancar({ SP: { "13": 1000, "22": 400 }, RJ: { "13": 7000, "22": 200 } });

    expect(result.current).toEqual([]);
  });

  it("acumula voos de blocos sucessivos, um por estado em cada bloco", () => {
    const { result, avancar } = montar(leitura({ SP: { "13": 100, "22": 100 } }));

    avancar({ SP: { "13": 400, "22": 100 } });
    expect(result.current).toHaveLength(1);

    avancar({ SP: { "13": 400, "22": 900 } });
    expect(result.current).toHaveLength(2);
    expect(result.current.map((v) => v.numero)).toEqual(["13", "22"]);
    expect(result.current.map((v) => v.votos)).toEqual([300, 800]);
  });
});
