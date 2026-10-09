"use client";

import { useMovimentoReduzido } from "@/hooks/useMovimentoReduzido";

/**
 * Aviso e interruptor do movimento reduzido.
 *
 * Só aparece quando o sistema daquela tela pede menos movimento — some no
 * resto do tempo.
 *
 * Existe porque esta diferença entre máquinas é invisível e já custou três
 * investigações: o painel abre igual, serve o mesmo build, todos os arquivos
 * respondem 200, e mesmo assim os voos de votos ficam parados na origem
 * naquela tela. Não vai para log, não gera erro, não quebra teste.
 *
 * E é botão, não só aviso: num painel de parede quem decide é quem opera.
 * Clicar libera o movimento apenas naquela tela, sem mexer na configuração do
 * sistema e sem afetar as outras estações.
 */
export function MovimentoReduzido() {
  const { preferenciaDoSistema, liberado, alternar } = useMovimentoReduzido();

  if (!preferenciaDoSistema) return null;

  const cores = liberado
    ? {
        background: "var(--cartao-interno)",
        borderColor: "var(--borda)",
        color: "var(--azul-claro)",
      }
    : {
        background: "var(--aviso-fundo)",
        borderColor: "var(--aviso-borda)",
        color: "var(--aviso-texto)",
      };

  return (
    <button
      type="button"
      onClick={alternar}
      title={
        liberado
          ? "Esta tela está com movimento reduzido no sistema, mas o painel foi liberado aqui. Clique para voltar a respeitar a preferência."
          : "Esta tela está com movimento reduzido no sistema operacional: os voos de votos ficam parados na origem. Clique para liberar o movimento só nesta tela."
      }
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-1.5 py-[2px] text-[9px] font-semibold tracking-[0.12em] transition-colors"
      style={cores}
    >
      {liberado ? "MOVIMENTO LIBERADO" : "MOVIMENTO REDUZIDO"}
    </button>
  );
}
