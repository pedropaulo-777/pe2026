import { describe, expect, it } from "vitest";

import { NOME_UF, nomeDaUf } from "./ufs";

describe("nomeDaUf", () => {
  it("cobre as 27 unidades da federação", () => {
    // 26 estados mais o Distrito Federal. Faltar uma só apareceria na tela,
    // no meio da apuração, como uma sigla crua ao lado de nomes por extenso.
    expect(Object.keys(NOME_UF)).toHaveLength(27);
  });

  it("aceita a sigla em minúscula, que é como a API devolve", () => {
    expect(nomeDaUf("rs")).toBe("Rio Grande do Sul");
    expect(nomeDaUf("RS")).toBe("Rio Grande do Sul");
  });

  it("devolve a própria sigla quando não conhece", () => {
    // Preferível a texto vazio: o título continua dizendo qual UF é.
    expect(nomeDaUf("ZZ")).toBe("ZZ");
  });

  it("não confunde as siglas que se parecem", () => {
    expect(nomeDaUf("RO")).toBe("Rondônia");
    expect(nomeDaUf("RR")).toBe("Roraima");
    expect(nomeDaUf("MA")).toBe("Maranhão");
    expect(nomeDaUf("MT")).toBe("Mato Grosso");
    expect(nomeDaUf("MS")).toBe("Mato Grosso do Sul");
  });
});
