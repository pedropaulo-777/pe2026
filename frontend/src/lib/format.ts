/** Formatação pt-BR. Números de voto nunca passam por ponto flutuante. */

const INTEIRO = new Intl.NumberFormat("pt-BR");

export const inteiro = (n: number | null | undefined): string =>
  n === null || n === undefined ? "—" : INTEIRO.format(n);

/**
 * Percentual publicado pelo TSE. Chega como string e é exibido como string:
 * reformatar introduziria arredondamento que o TSE não fez.
 */
export const percentual = (p: string | null | undefined): string =>
  p === null || p === undefined ? "—" : `${p.replace(".", ",")}%`;

/** Só para cálculo gráfico (largura de barra, escala). Nunca para exibir. */
export const paraNumero = (p: string | null | undefined): number =>
  p === null || p === undefined ? 0 : Number(p);

export const horario = (iso: string | null | undefined): string => {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
};

export const dataHora = (iso: string | null | undefined): string => {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
};

/**
 * Cor de um candidato.
 *
 * Determinística pelo número do candidato, em ordem crescente — **nunca pela
 * posição na apuração**. Se a cor seguisse quem está na frente, ela mudaria de
 * lado durante a noite e sugeriria narrativa. Paleta cromaticamente neutra, sem
 * relação com cores partidárias.
 */
const PALETA = ["#4f6d9a", "#9a7b4f", "#5f8a72", "#8a5f7a", "#6c6c7a"];

export function corDoCandidato(
  numero: string,
  todosOsNumeros: string[],
): string {
  const ordem = [...todosOsNumeros].sort((a, b) => Number(a) - Number(b));
  const i = ordem.indexOf(numero);
  return PALETA[i < 0 ? PALETA.length - 1 : i % PALETA.length];
}
