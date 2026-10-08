/**
 * Tema do painel.
 *
 * Fundo preto, acentos em amarelo e verde da bandeira. As cores dos candidatos
 * ficam fora dessa paleta de propósito: nada da interface compete com elas.
 */

export const TEMA = {
  fundo: "#000000",
  fundoCartao: "#03080c",
  borda: "#0f2b3a",
  bordaViva: "#22b8e6",
  /** Cromacao estrutural. Ciano, nao o azul do candidato 22. */
  azul: "#22b8e6",
  azulClaro: "#6fdcff",
  amarelo: "#ffdf00",
  /** Reservado a indicadores de saude e a barra de totalizacao. */
  verde: "#009739",
  verdeClaro: "#2ee57a",
  texto: "#d8ecf5",
  textoFraco: "#5d7f90",
} as const;

/**
 * Cor de cada candidato, fixada pelo número.
 *
 * Atribuição definida pelo responsável do projeto: 13 em vermelho, 22 em azul —
 * a convenção usual da cobertura eleitoral brasileira. Fica registrado que isso
 * substitui a paleta cromaticamente neutra anterior, que derivava a cor da
 * ordem numérica e não tinha associação partidária.
 *
 * A cor continua presa ao NÚMERO, nunca à posição na apuração: cor que segue
 * quem está na frente mudaria de lado durante a noite e sugeriria narrativa.
 */
const POR_NUMERO: Record<string, { cor: string; forte: string; fraca: string }> = {
  "13": { cor: "#e02424", forte: "#ff4d4d", fraca: "#5c1111" },
  "22": { cor: "#1f6feb", forte: "#58a6ff", fraca: "#0d2b56" },
};

const NEUTRA = { cor: "#6b7a8f", forte: "#9aa7b8", fraca: "#2a323d" };

export function corCandidato(numero: string | null | undefined) {
  if (!numero) return NEUTRA;
  return POR_NUMERO[numero] ?? NEUTRA;
}

/** Sigla do partido de um número, quando conhecida, para rótulos curtos. */
export const PARTIDO_POR_NUMERO: Record<string, string> = {
  "13": "PT",
  "22": "PL",
};

/**
 * Nome de exibição curto, fixado por número.
 *
 * O painel mostra o nome curto; o nome completo registrado pelo TSE continua
 * intacto no banco e na API. Isto é apresentação, não transformação de dado —
 * nenhum valor oficial é alterado para caber na tela.
 */
export const NOME_CURTO: Record<string, string> = {
  "13": "LULA",
  "22": "FLÁVIO BOLSONARO",
};

export function nomeExibicao(numero: string, nomeOficial: string): string {
  return NOME_CURTO[numero] ?? nomeOficial;
}
