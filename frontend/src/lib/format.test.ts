import { describe, expect, it } from "vitest";

import { dataHora, horario, inteiro, percentual } from "./format";

/**
 * Executa `f` como se a máquina estivesse em `tz`.
 *
 * É o que dá sentido aos testes de `horario`/`dataHora`: com o fuso do teste
 * já fixado em São Paulo, uma implementação que esquecesse `timeZone` passaria
 * igual. Rodando sob UTC e Tóquio, só passa quem realmente fixa o fuso.
 */
function comFuso<T>(tz: string, f: () => T): T {
  const antes = process.env.TZ;
  process.env.TZ = tz;
  try {
    return f();
  } finally {
    process.env.TZ = antes;
  }
}

describe("inteiro", () => {
  it("agrupa milhares no padrão pt-BR", () => {
    expect(inteiro(1_234_567)).toBe("1.234.567");
    expect(inteiro(1000)).toBe("1.000");
    expect(inteiro(999)).toBe("999");
    expect(inteiro(0)).toBe("0");
  });

  it("mostra travessão para ausência de dado, não zero", () => {
    // Zero voto e voto não informado são estados diferentes: imprimir "0" para
    // um dado que não chegou afirmaria apuração onde não houve.
    expect(inteiro(null)).toBe("—");
    expect(inteiro(undefined)).toBe("—");
    expect(inteiro(0)).not.toBe("—");
  });
});

describe("percentual", () => {
  it("troca o ponto decimal pela vírgula e acrescenta o símbolo", () => {
    expect(percentual("12.34")).toBe("12,34%");
    expect(percentual("0.00")).toBe("0,00%");
    expect(percentual("100.00")).toBe("100,00%");
  });

  it("não rearredonda o número publicado pelo TSE", () => {
    // O valor é repassado dígito a dígito. Reformatar como número aplicaria um
    // arredondamento que a origem não fez, e o painel passaria a publicar um
    // percentual que o TSE não publicou.
    expect(percentual("33.333333")).toBe("33,333333%");
    expect(percentual("49.999")).toBe("49,999%");
    expect(percentual("7")).toBe("7%");
    // Zeros à direita são informação sobre a precisão da origem: ficam.
    expect(percentual("50.10")).toBe("50,10%");
  });

  it("mostra travessão quando não há percentual", () => {
    expect(percentual(null)).toBe("—");
    expect(percentual(undefined)).toBe("—");
  });
});

describe("horario", () => {
  // 25/10/2026 23:30:05 UTC é 20:30:05 em São Paulo (UTC-3).
  const iso = "2026-10-25T23:30:05Z";

  it("usa America/Sao_Paulo, qualquer que seja o fuso da máquina", () => {
    expect(comFuso("UTC", () => horario(iso))).toBe("20:30:05");
    expect(comFuso("Asia/Tokyo", () => horario(iso))).toBe("20:30:05");
    expect(comFuso("America/Sao_Paulo", () => horario(iso))).toBe("20:30:05");
  });

  it("aceita o formato que a API publica, com deslocamento -03:00", () => {
    // Formato real do wire, conferido na API: o backend atribui
    // America/Sao_Paulo ao horário de Brasília que o TSE manda em dt/ht e
    // serializa com o deslocamento explícito.
    const daApi = "2026-10-05T12:51:05-03:00";
    expect(comFuso("UTC", () => horario(daApi))).toBe("12:51:05");
    expect(comFuso("Asia/Tokyo", () => horario(daApi))).toBe("12:51:05");
  });

  it("mostra travessão quando não há horário", () => {
    expect(horario(null)).toBe("—");
    expect(horario(undefined)).toBe("—");
    expect(horario("")).toBe("—");
  });
});

describe("dataHora", () => {
  const iso = "2026-10-25T23:30:05Z";

  it("usa America/Sao_Paulo inclusive para a data", () => {
    // Sob Tóquio o instante já é dia 26; o selo tem de continuar dizendo 25.
    expect(comFuso("UTC", () => dataHora(iso))).toBe("25/10, 20:30:05");
    expect(comFuso("Asia/Tokyo", () => dataHora(iso))).toBe("25/10, 20:30:05");
    expect(comFuso("America/Sao_Paulo", () => dataHora(iso))).toBe(
      "25/10, 20:30:05",
    );
  });

  it("aceita o formato que a API publica, com deslocamento -03:00", () => {
    const daApi = "2026-10-05T12:51:05-03:00";
    expect(comFuso("UTC", () => dataHora(daApi))).toBe("05/10, 12:51:05");
    expect(comFuso("Asia/Tokyo", () => dataHora(daApi))).toBe("05/10, 12:51:05");
  });

  it("mostra travessão quando não há horário", () => {
    expect(dataHora(null)).toBe("—");
    expect(dataHora(undefined)).toBe("—");
  });
});
