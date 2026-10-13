import { describe, expect, it } from "vitest";

import type { Candidato, ResultadoAbrangencia } from "@/lib/api";

import { ladosDoCabo } from "./PlacarCentral";

/**
 * `ladosDoCabo` virou a fonte única do "eleito": a aba, o fundo do banner e o
 * selo leem daqui. É a afirmação mais consequente da tela, e três peças
 * discordando sobre ela seria pior do que nenhuma afirmar.
 */
function candidato(numero: string, votos: number): Candidato {
  return {
    numero,
    nome: numero,
    partido: "XX",
    votos,
    percentual: "0.00",
    situacao: null,
  } as Candidato;
}

function resultado({
  candidatos,
  vencedor_definido,
}: {
  candidatos: Candidato[];
  vencedor_definido: string | null;
}): ResultadoAbrangencia {
  return {
    origem: "oficial",
    snapshot_id: 1,
    eleicao: 6258,
    turno: 2,
    cargo: 1,
    abrangencia: "br",
    tipo_abrangencia: "u",
    final: false,
    totalizado_em: null,
    coletado_em: "",
    secoes: { totais: 100, totalizadas: 90, nao_totalizadas: 10, percentual: "90.00" },
    eleitorado: { aptos: 0, comparecimento: 0, abstencao: 0 },
    votos: { total: 0, validos: 0, brancos: 0, nulos: 0 },
    candidatos,
    derivado: {
      diferenca_absoluta: 0,
      diferenca_percentual: "0.00",
      votos_restantes_estimados: null,
      lider_numero: candidatos[0]?.numero ?? null,
      vencedor_definido,
    },
    inconsistencias: null,
  } as ResultadoAbrangencia;
}

describe("ladosDoCabo · eleito", () => {
  it("repassa o vencedor quando há dois candidatos", () => {
    const r = ladosDoCabo(
      resultado({
        candidatos: [candidato("22", 600), candidato("13", 400)],
        vencedor_definido: "22",
      }),
    );
    expect(r.eleito).toBe("22");
  });

  it("não conclui enquanto o backend não concluiu", () => {
    const r = ladosDoCabo(
      resultado({
        candidatos: [candidato("22", 510), candidato("13", 490)],
        vencedor_definido: null,
      }),
    );
    expect(r.eleito).toBeNull();
  });

  it("não conclui com três candidatos, mesmo com vencedor definido", () => {
    // Liderança inalcançável no 1º turno garante o primeiro lugar, não a
    // eleição: primeiro lugar pode ir para segundo turno.
    const r = ladosDoCabo(
      resultado({
        candidatos: [candidato("22", 450), candidato("13", 300), candidato("70", 250)],
        vencedor_definido: "22",
      }),
    );
    expect(r.eleito).toBeNull();
  });

  it("não conclui no minuto zero", () => {
    // Sem voto não há disputa decidida, por mais que a lista tenha uma ordem.
    const r = ladosDoCabo(
      resultado({
        candidatos: [candidato("22", 0), candidato("13", 0)],
        vencedor_definido: "22",
      }),
    );
    expect(r.eleito).toBeNull();
  });

  it("não inventa lado: a divisão continua fixada pelo número", () => {
    // Regressão: o cálculo do eleito não pode mexer em quem fica em cada
    // ponta, que é fixo por candidato para a corda não trocar de lado.
    const r = ladosDoCabo(
      resultado({
        candidatos: [candidato("22", 600), candidato("13", 400)],
        vencedor_definido: "22",
      }),
    );
    expect(r.esquerda?.numero).toBe("13");
    expect(r.direita?.numero).toBe("22");
    expect(r.divisor).toBeCloseTo(40);
  });
});
