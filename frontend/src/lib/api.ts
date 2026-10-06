/**
 * Cliente da API de leitura.
 *
 * Os tipos espelham `painel.api.schemas`. A separação entre dado oficial e
 * cálculo derivado é estrutural também aqui: `derivado` é um objeto à parte,
 * nunca um campo solto no meio dos números do TSE.
 *
 * Percentuais chegam como string, com a precisão publicada pelo TSE. Só são
 * convertidos para número onde há necessidade de cálculo gráfico; para exibir,
 * usa-se a string original.
 */

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export type Candidato = {
  numero: string;
  nome: string;
  partido: string | null;
  votos: number;
  percentual: string;
  situacao: string | null;
  eleito: boolean;
};

export type Secoes = {
  totais: number;
  totalizadas: number;
  nao_totalizadas: number;
  percentual: string;
};

export type Eleitorado = {
  aptos: number;
  comparecimento: number;
  abstencao: number;
};

export type Votos = {
  total: number;
  validos: number;
  brancos: number;
  nulos: number;
};

/** Calculado por nós. Nunca é número do TSE. */
export type Derivado = {
  diferenca_absoluta: number | null;
  diferenca_percentual: string | null;
  votos_restantes_estimados: number | null;
  lider_numero: string | null;
};

export type ResultadoAbrangencia = {
  origem: "oficial";
  snapshot_id: number;
  eleicao: number;
  turno: number;
  cargo: number;
  abrangencia: string;
  tipo_abrangencia: string;
  final: boolean;
  totalizado_em: string | null;
  coletado_em: string;
  secoes: Secoes;
  eleitorado: Eleitorado;
  votos: Votos;
  candidatos: Candidato[];
  derivado: Derivado;
  inconsistencias: string[] | null;
};

export type PontoTimeline = {
  snapshot_id: number;
  totalizado_em: string | null;
  percentual_totalizado: string;
  votos_validos: number;
  por_candidato: Record<string, number>;
};

export type ResumoUf = {
  uf: string;
  final: boolean;
  totalizado_em: string | null;
  percentual_totalizado: string;
  votos_validos: number;
  lider_numero: string | null;
  lider_nome: string | null;
  lider_partido: string | null;
  lider_votos: number | null;
  lider_percentual: string | null;
  diferenca_para_segundo: number | null;
};

export type StatusColeta = {
  ultima_coleta: string | null;
  ultimo_dado_oficial: string | null;
  coletas_ultima_hora: number;
  desfechos_ultima_hora: Record<string, number>;
  snapshots_total: number;
  intervalo_coleta_s: number;
};

async function buscar<T>(caminho: string): Promise<T> {
  const resposta = await fetch(`${API_URL}${caminho}`, { cache: "no-store" });
  if (!resposta.ok) {
    throw new Error(`${resposta.status} em ${caminho}`);
  }
  return resposta.json() as Promise<T>;
}

export const api = {
  nacional: () => buscar<ResultadoAbrangencia>("/oficial/nacional"),
  ufs: () => buscar<ResumoUf[]>("/oficial/ufs"),
  uf: (uf: string) => buscar<ResultadoAbrangencia>(`/oficial/uf/${uf}`),
  timeline: (limite = 500) =>
    buscar<PontoTimeline[]>(`/oficial/timeline?limite=${limite}`),
  status: () => buscar<StatusColeta>("/oficial/status"),
};
