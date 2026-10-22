"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * Selo de origem do dado.
 *
 * A especificação (§17) exige distinguir visualmente dado oficial, cálculo,
 * análise e projeção.
 *
 * A regra da tela é: **o padrão é o TSE, e todo desvio é marcado.** O
 * cabeçalho declara a fonte uma vez, e os selos de `calculo`, `analise` e
 * `projecao` marcam cada bloco que se afasta dela. O selo `oficial` existe e
 * continua válido, mas não é aplicado em toda moldura — com quase tudo
 * marcado, o selo deixava de ser sinal.
 *
 * O erro que importa evitar é número nosso passar por número do TSE, e esse
 * segue impossível: cálculo, análise e projeção são sempre marcados.
 *
 * ## Ambiente sintético
 *
 * No ensaio **nada é oficial**, então o selo `oficial` muda de palavra e de
 * cor: vira "DADO SINTÉTICO", em âmbar. A faixa no topo da tela já avisa, mas
 * faixa de topo sai do enquadramento quando alguém fotografa um painel — e um
 * gráfico com "DADO OFICIAL" ao lado de número inventado é exatamente a
 * imagem que este projeto não pode produzir.
 *
 * O ambiente vem por contexto, não por prop. Prop se esquece de passar em um
 * lugar, e esse um lugar é o que vaza.
 */

export type TipoOrigem = "oficial" | "calculo" | "analise" | "projecao";

/**
 * O que a tela está mostrando vem de ensaio?
 *
 * Padrão `false`: uma tela que esquecer de prover o contexto mostra os selos
 * normais, e não rotula dado oficial como sintético. O erro na direção
 * contrária — sintético parecendo oficial — é o que se evita provendo o
 * contexto uma vez, no topo de cada página.
 */
export const ContextoSintetico = createContext(false);

export function ProvedorDeAmbiente({
  sintetico,
  children,
}: {
  sintetico: boolean;
  children: ReactNode;
}) {
  return (
    <ContextoSintetico.Provider value={sintetico}>
      {children}
    </ContextoSintetico.Provider>
  );
}

const ESTILOS: Record<TipoOrigem, { rotulo: string; classe: string; ajuda: string }> = {
  oficial: {
    rotulo: "DADO OFICIAL",
    classe: "bg-emerald-950 text-emerald-300 ring-emerald-800",
    ajuda: "Número recebido diretamente do TSE, sem transformação.",
  },
  calculo: {
    rotulo: "CÁLCULO",
    classe: "bg-sky-950 text-sky-300 ring-sky-800",
    ajuda: "Derivado por aritmética a partir dos números oficiais.",
  },
  analise: {
    rotulo: "ANÁLISE ESTATÍSTICA",
    classe: "bg-amber-950 text-amber-300 ring-amber-800",
    ajuda:
      "Interpretação sobre os dados observados, segundo metodologia documentada. Não é resultado oficial.",
  },
  projecao: {
    rotulo: "PROJEÇÃO EXPERIMENTAL",
    classe: "bg-rose-950 text-rose-300 ring-rose-800",
    ajuda:
      "Simulação baseada em modelo estatístico. Não representa resultado oficial nem previsão garantida.",
  },
};

export function Origem({
  tipo,
  rotulo,
  tamanho = "compacto",
}: {
  tipo: TipoOrigem;
  /**
   * `compacto` (10px) é o do painel de parede, onde o selo divide a barra de
   * cabeçalho com o título e o horário e precisa ceder espaço.
   *
   * `normal` (12px) respeita o piso de corpo legível e é o que se usa onde
   * há folga. O padrão continua sendo `compacto` para não alterar o painel
   * que vai ao ar — variante nova não muda tela existente.
   */
  tamanho?: "compacto" | "normal";
  /**
   * Troca a palavra do selo sem trocar a origem.
   *
   * Serve para quando o bloco precisa se identificar — "DIFERENÇA" diz mais
   * que "CÁLCULO" para quem olha um número solto. A cor, o anel e a explicação
   * continuam os do tipo, então a distinção que a especificação exige fica de
   * pé: o selo azul de cálculo não se confunde com o verde de dado oficial,
   * qualquer que seja a palavra dentro dele.
   */
  rotulo?: string;
}) {
  const sintetico = useContext(ContextoSintetico);
  const estilo = ESTILOS[tipo];

  // No ensaio, "dado" não é oficial — é ensaio. As outras origens mantêm a
  // palavra delas: cálculo sobre dado sintético segue sendo cálculo, e a
  // faixa do topo mais este selo âmbar já dizem de onde o número veio.
  const sinteticoAqui = sintetico && tipo === "oficial";
  const palavra = sinteticoAqui ? "DADO SINTÉTICO" : (rotulo ?? estilo.rotulo);
  const classe = sinteticoAqui
    ? "bg-amber-950 text-amber-300 ring-amber-700"
    : estilo.classe;
  const ajuda = sinteticoAqui
    ? "Número gerado pelo servidor de ensaio. Não é resultado oficial e não vem do TSE."
    : estilo.ajuda;

  return (
    <span
      title={ajuda}
      className={`inline-flex items-center rounded ring-1 ${
        tamanho === "normal"
          ? "px-2 py-0.5 text-[12px] font-medium leading-[1.4]"
          : "px-1.5 py-0.5 text-[10px] font-semibold tracking-wider"
      } ${classe}`}
    >
      {palavra}
    </span>
  );
}
