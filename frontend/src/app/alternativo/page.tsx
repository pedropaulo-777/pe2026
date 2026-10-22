"use client";

import Painel from "../page";

/**
 * Painel alternativo: o MESMO painel, outra pele.
 *
 * ## Por que reaproveitar em vez de reescrever
 *
 * A primeira tentativa desta rota reescreveu o layout — menos blocos, outra
 * ordem, outra anatomia — e errou o pedido: o que se queria avaliar era o
 * painel atual vestido com outra linguagem visual, não um painel diferente.
 *
 * Aqui a árvore de componentes é literalmente a mesma. Mesma corda, mesmo
 * mapa no centro, mesmos voos de votos, mesma coluna da direita, mesmo
 * comportamento ao vivo. O que muda está inteiramente no CSS, sob o escopo
 * `.ch` em `globals.css`.
 *
 * Isso tem três consequências que importam:
 *
 * 1. **Comparação honesta.** Qualquer diferença que você enxergar entre as
 *    duas telas é de design, e não de conteúdo ou de dado.
 * 2. **Risco zero para o dia 25.** O painel de produção não é tocado por
 *    nenhuma linha daqui; a pele existe só dentro de `.ch`.
 * 3. **Adoção barata.** Se a proposta for aprovada, aplicar é acrescentar a
 *    classe no `main` do painel — não é portar tela nenhuma.
 */
export default function PainelAlternativo() {
  return (
    <div className="ch">
      <Painel />
    </div>
  );
}
