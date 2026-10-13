import type { ResultadoAbrangencia } from "@/lib/api";
import { NOME_CURTO, PARTIDO_POR_NUMERO } from "@/lib/tema";

/**
 * Placar zerado para quando o TSE ainda não publicou o pleito.
 *
 * **Não vem da API e não representa resultado.** É um molde vazio, para que a
 * tela da apuração exista antes da apuração: os dois nomes, as fotos e a
 * estrutura do cabo de guerra no lugar, com tudo em zero e um aviso
 * declarando que nada foi publicado.
 *
 * ## Por que zerar em vez de esconder
 *
 * O 2º turno responde 404 até o TSE gerar os arquivos. Antes, a aba mostrava
 * um parágrafo de texto no lugar do placar, e quem olhava não tinha como
 * conferir se o painel estava pronto — só descobriria no dia. Com o molde
 * montado, dá para validar enquadramento, fotos e layout na véspera.
 *
 * ## O que impede isto de parecer resultado
 *
 * Zero não é um número do TSE, e três coisas garantem que não se leia como
 * tal: o aviso em amarelo sobre o cabo de guerra, tudo em tons de cinza — sem
 * as cores dos candidatos, que no painel significam quem recebeu voto — e a
 * ausência do selo de horário, que só existe quando há registro de verdade.
 *
 * Os nomes e as siglas vêm de `tema.ts`, que já os fixa para exibição. Nenhum
 * valor é inventado: tudo que é número está em zero.
 */
export function resultadoEmEspera(eleicao: number): ResultadoAbrangencia {
  const candidato = (numero: string) => ({
    numero,
    nome: NOME_CURTO[numero] ?? numero,
    sq_candidato: null,
    partido: PARTIDO_POR_NUMERO[numero] ?? null,
    votos: 0,
    percentual: "0.00",
    situacao: null,
    eleito: false,
  });

  return {
    origem: "oficial",
    snapshot_id: 0,
    eleicao,
    turno: 2,
    cargo: 1,
    abrangencia: "br",
    tipo_abrangencia: "pais",
    final: false,
    totalizado_em: null,
    coletado_em: "",
    secoes: { totais: 0, totalizadas: 0, nao_totalizadas: 0, percentual: "0.00" },
    eleitorado: { aptos: 0, comparecimento: 0, abstencao: 0 },
    votos: { total: 0, validos: 0, brancos: 0, nulos: 0 },
    candidatos: [candidato("13"), candidato("22")],
    derivado: {
      diferenca_absoluta: 0,
      diferenca_percentual: "0.00",
      votos_restantes_estimados: null,
      lider_numero: null,
      // Pleito não publicado: não há aritmética a fechar.
      vencedor_definido: null,
    },
    inconsistencias: null,
  };
}
