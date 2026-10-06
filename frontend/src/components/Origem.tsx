/**
 * Selo de origem do dado.
 *
 * A especificação (§17) exige distinguir visualmente dado oficial, cálculo,
 * análise e projeção. Isso é um componente obrigatório e não disciplina
 * individual de quem escreve a tela: qualquer bloco que mostre número carrega
 * um destes selos.
 */

export type TipoOrigem = "oficial" | "calculo" | "analise" | "projecao";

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

export function Origem({ tipo }: { tipo: TipoOrigem }) {
  const { rotulo, classe, ajuda } = ESTILOS[tipo];
  return (
    <span
      title={ajuda}
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wider ring-1 ${classe}`}
    >
      {rotulo}
    </span>
  );
}
