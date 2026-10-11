/**
 * Nome por extenso de cada unidade da federação.
 *
 * A sigla serve ao mapa, onde o espaço é de duas letras e a posição já diz
 * qual estado é. Fora do mapa ela obriga a traduzir — "RO" e "RR", "MA" e
 * "MT", "PA" e "PB" se confundem à distância, que é como um painel de parede
 * é lido. No título do detalhe vai o nome.
 *
 * Inclui o Distrito Federal, que não é estado; o rótulo genérico do painel é
 * "unidade da federação" justamente por isso.
 */
export const NOME_UF: Record<string, string> = {
  AC: "Acre",
  AL: "Alagoas",
  AP: "Amapá",
  AM: "Amazonas",
  BA: "Bahia",
  CE: "Ceará",
  DF: "Distrito Federal",
  ES: "Espírito Santo",
  GO: "Goiás",
  MA: "Maranhão",
  MT: "Mato Grosso",
  MS: "Mato Grosso do Sul",
  MG: "Minas Gerais",
  PA: "Pará",
  PB: "Paraíba",
  PR: "Paraná",
  PE: "Pernambuco",
  PI: "Piauí",
  RJ: "Rio de Janeiro",
  RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul",
  RO: "Rondônia",
  RR: "Roraima",
  SC: "Santa Catarina",
  SP: "São Paulo",
  SE: "Sergipe",
  TO: "Tocantins",
};

/** Nome por extenso; devolve a própria sigla se ela for desconhecida. */
export function nomeDaUf(sigla: string): string {
  const s = sigla.toUpperCase();
  return NOME_UF[s] ?? s;
}
