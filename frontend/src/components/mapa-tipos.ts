import type * as d3 from "d3";
import type { ResumoUf } from "@/lib/api";

export type Geo = {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    properties: { sigla: string; nome: string; codigo_ibge: string; regiao: string };
    geometry: d3.GeoGeometryObjects;
  }[];
};

/** Margem, em pontos percentuais, que corresponde à intensidade máxima. */
export const MARGEM_MAX = 40;

/**
 * Margem do líder sobre o segundo, em pontos percentuais dos votos válidos.
 *
 * É cálculo nosso, não número do TSE — por isso aparece sempre rotulado como
 * tal nas telas que a exibem.
 */
export function margemPercentual(u: ResumoUf | undefined): number {
  if (!u?.diferenca_para_segundo || u.votos_validos <= 0) return 0;
  return (u.diferenca_para_segundo / u.votos_validos) * 100;
}
