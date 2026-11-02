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

export type Candidato = {
  numero: string;
  nome: string;
  sq_candidato: string | null;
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
  /**
   * Número de quem os votos que faltam já não podem alcançar, ou `null`
   * enquanto podem. Conclusão nossa, nunca proclamação: quem diploma é a
   * Justiça Eleitoral.
   */
  vencedor_definido: string | null;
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
  /**
   * Contagem de seções desta UF.
   *
   * Existe para somar região: percentual de apuração não se soma nem se tira
   * média entre UFs de tamanhos diferentes — SP e AC entrariam com o mesmo
   * peso. Com as contagens, a soma é exata.
   */
  secoes_totais: number;
  secoes_totalizadas: number;
  votos_validos: number;
  lider_numero: string | null;
  lider_nome: string | null;
  lider_partido: string | null;
  lider_votos: number | null;
  lider_percentual: string | null;
  diferenca_para_segundo: number | null;
  /**
   * Votos por número de candidato nesta UF.
   *
   * Permite saber a quem os votos de um bloco foram, e não apenas quem lidera
   * o acumulado — um estado pode ser liderado por um candidato e, naquele
   * bloco, ter entregado mais votos ao outro.
   */
  por_candidato: Record<string, number>;
  /**
   * Percentual oficial de cada candidato nesta UF, como o TSE publicou.
   *
   * Vem da origem em vez de ser calculado na tela: votos/validos daria um
   * numero proximo, mas nosso, e o painel exibe percentual do TSE sem
   * reformatar.
   */
  percentual_por_candidato: Record<string, string>;
};

export type StatusColeta = {
  ultima_coleta: string | null;
  ultimo_dado_oficial: string | null;
  coletas_ultima_hora: number;
  desfechos_ultima_hora: Record<string, number>;
  snapshots_total: number;
  intervalo_coleta_s: number;
};

/**
 * Ambientes que o painel pode observar.
 *
 * O oficial e o simulado são APIs distintas, apontando para schemas distintos
 * do banco. Dado sintético nunca compartilha armazenamento com dado do TSE, e
 * o painel sinaliza na tela quando está mostrando ensaio.
 */
export type Ambiente = {
  id: string;
  rotulo: string;
  base: string;
  eleicao?: number;
  /**
   * Turno do pleito.
   *
   * Declarado aqui em vez de deduzido do número da eleição em cada tela: o
   * código da eleição é descoberto no índice do TSE e não tem relação fixa
   * com o turno, então deduzir `6258 ? 2 : 1` espalharia a mesma suposição
   * frágil por cada componente que precisasse dela.
   */
  turno: number;
  sintetico: boolean;
  nota?: string;
};

/**
 * O PRIMEIRO da lista é o que a tela abre.
 *
 * No dia 25/10 o 2º turno vai à frente: é o pleito em apuração, e abrir no
 * 1º turno mostraria um resultado encerrado como se fosse o do dia.
 *
 * O ambiente SIMULADO saiu da lista para a noite da apuração. Ele serviu ao
 * ensaio e não pode dividir a tela com o resultado de verdade: num painel
 * que será fotografado e compartilhado, uma aba de dado sintético ao lado do
 * oficial é risco sem contrapartida. O servidor de ensaio continua rodando e
 * a API `/api-sim` continua de pé — o que mudou é só não haver botão para
 * ela. Para trazer de volta, basta recolocar a entrada.
 */
export const AMBIENTES: Ambiente[] = [
  {
    id: "t2",
    rotulo: "2º TURNO",
    base: "/api",
    eleicao: 6258,
    turno: 2,
    sintetico: false,
  },
  {
    id: "t1",
    rotulo: "1º TURNO",
    base: "/api",
    eleicao: 6257,
    turno: 1,
    sintetico: false,
  },
];

function montar(amb: Ambiente, caminho: string, extra?: string): string {
  const q = new URLSearchParams();
  if (amb.eleicao) q.set("eleicao", String(amb.eleicao));
  if (extra) for (const [k, v] of new URLSearchParams(extra)) q.set(k, v);
  const qs = q.toString();
  return `${amb.base}${caminho}${qs ? `?${qs}` : ""}`;
}

async function buscar<T>(endereco: string): Promise<T> {
  const resposta = await fetch(endereco, { cache: "no-store" });
  if (!resposta.ok) throw new Error(String(resposta.status));
  return resposta.json() as Promise<T>;
}

/** Um lote da apuração: o que entrou entre duas leituras. Cálculo nosso. */
export type BlocoAnalise = {
  snapshot_id: number;
  inicio: string;
  fim: string;
  duracao_s: number;
  secoes: number;
  votos: number;
  por_candidato: Record<string, number>;
  fracao_por_candidato: Record<string, number>;
  secoes_por_minuto: number;
  votos_por_secao: number;
};

/**
 * Um achado da detecção de padrão.
 *
 * `causas_benignas` viaja junto do achado de propósito: quem lê "desvio
 * estatístico" precisa ler, no mesmo olhar, que desvio tem causa comum e
 * inocente. Nenhuma tela deve exibir o achado sem elas por perto.
 */
export type EventoAnalise = {
  tipo: string;
  classe: "NORMAL" | "ATENCAO" | "DESVIO_ESTATISTICO";
  score: number;
  explicacao: string;
  snapshot_id: number;
  instante: string;
  parametros: Record<string, unknown>;
  versao: string;
  causas_benignas: string[];
};

export type AnaliseResposta = {
  origem: "analise";
  eleicao: number;
  cargo: number;
  abrangencia: string;
  blocos: BlocoAnalise[];
  eventos: EventoAnalise[];
  resumo: {
    total: number;
    por_classe: Record<string, number>;
    por_tipo: Record<string, number>;
    versao: string;
  };
};

/** Uma cidade do exterior. Recorte da abrangência `zz` do TSE. */
export type ResumoPais = {
  codigo: string;
  nome: string;
  secoes_totais: number;
  secoes_totalizadas: number;
  percentual_totalizado: string;
  eleitorado: number;
  comparecimento: number;
  votos_validos: number;
  por_candidato: Record<string, number>;
  lider_numero: string | null;
  totalizado_em: string | null;
};

export function criarApi(amb: Ambiente) {
  return {
    ambiente: amb,
    streamUrl: () => montar(amb, "/oficial/stream"),
    nacional: () => buscar<ResultadoAbrangencia>(montar(amb, "/oficial/nacional")),
    ufs: () => buscar<ResumoUf[]>(montar(amb, "/oficial/ufs")),
    exterior: () =>
      buscar<ResumoPais[]>(montar(amb, "/oficial/exterior")),
    abrangencia: (uf: string) =>
      buscar<ResultadoAbrangencia>(montar(amb, `/oficial/uf/${uf.toLowerCase()}`)),
    timeline: (limite = 2000) =>
      buscar<PontoTimeline[]>(montar(amb, "/oficial/timeline", `limite=${limite}`)),
    status: () => buscar<StatusColeta>(montar(amb, "/oficial/status")),
    analise: (limite = 2000) =>
      buscar<AnaliseResposta>(montar(amb, "/analise/padrao", `limite=${limite}`)),
    /**
     * Auditoria do resultado.
     *
     * `anterior` é a eleição do turno passado e habilita as contas entre
     * turnos. Omitida, o relatório sai só com a parte de um turno só — em vez
     * de comparar com um turno que não existe.
     */
    auditoria: (anterior?: number) =>
      buscar<AuditoriaResposta>(
        montar(
          amb,
          "/analise/auditoria",
          anterior ? `eleicao_anterior=${anterior}` : undefined,
        ),
      ),
    /**
     * Resultado por município, para a aba CIDADES do mapa.
     *
     * `turno` é explícito porque a coleta municipal é uma passada única,
     * rodada depois do fim da apuração — não acompanha o collector da noite,
     * que para em UF.
     */
    municipios: (turno: number) =>
      buscar<ResumoMunicipio[]>(
        montar(amb, "/oficial/municipios", `turno=${turno}`),
      ),
    /**
     * Bateria pareada entre dois turnos, município a município.
     *
     * `anterior` é obrigatório: o pareamento não existe sem os dois lados, e
     * um padrão aqui esconderia a ausência em vez de dizê-la.
     */
    pareado: (eleicao: number, anterior: number) =>
      buscar<PareadoResposta>(
        `${amb.base}/analise/pareado?eleicao=${eleicao}&eleicao_anterior=${anterior}`,
      ),
    /**
     * Bateria forense sobre dados de seção.
     *
     * `turno` é explícito porque os boletins vêm do pacote de dados abertos,
     * que é publicado por turno e dias depois do pleito — não acompanha o
     * ambiente selecionado na tela.
     */
    forense: (eleicao: number, turno: number) =>
      buscar<ForenseResposta>(
        `${amb.base}/analise/forense?eleicao=${eleicao}&turno=${turno}`,
      ),
    boletins: (eleicao: number, turno: number) =>
      buscar<BoletinsResposta>(
        `${amb.base}/analise/boletins?eleicao=${eleicao}&turno=${turno}`,
      ),
    /**
     * Equipamento, biometria e cronologia de cada seção.
     *
     * `janela` é opcional e, quando vem, compara a votação do que chegou à
     * totalização dentro do intervalo com a de todo o resto. É assim que a
     * suspeita sobre a pausa na divulgação vira medida em vez de hipótese.
     */
    /**
     * Biometria contornada pareada entre dois turnos, seção a seção.
     *
     * `anterior` é obrigatório: o pareamento não existe sem os dois lados, e
     * um padrão aqui esconderia a ausência em vez de dizê-la.
     */
    urnaPareada: (eleicao: number, turno: number, anterior: number) =>
      buscar<UrnaPareadaResposta>(
        `${amb.base}/analise/urna-pareada?eleicao=${eleicao}&turno=${turno}` +
          `&eleicao_anterior=${anterior}`,
      ),
    /**
     * Bateria contra dado inserido e carimbado para trás.
     *
     * O `controle` é o outro turno: sem ele, o degrau de cada UF fica sem a
     * referência que separa "esta UF transmite assim" de "esta UF transmitiu
     * assim desta vez".
     */
    insercao: (eleicao: number, turno: number, controle?: number) =>
      buscar<InsercaoResposta>(
        `${amb.base}/analise/insercao?eleicao=${eleicao}&turno=${turno}` +
          (controle ? `&eleicao_controle=${controle}` : ""),
      ),
    urna: (
      eleicao: number,
      turno: number,
      janela?: { inicio: string; fim: string },
    ) =>
      buscar<UrnaResposta>(
        `${amb.base}/analise/urna?eleicao=${eleicao}&turno=${turno}` +
          (janela
            ? `&janela_inicio=${encodeURIComponent(janela.inicio)}` +
              `&janela_fim=${encodeURIComponent(janela.fim)}`
            : ""),
      ),
  };
}

export type UrnaPareadaResposta = {
  disponivel: boolean;
  versao: string;
  gravado_em?: string | null;
  segundos?: number | null;
  ao_vivo?: boolean;
  motivo?: string;
  alvo?: string;
  finalistas?: string[];
  pares?: number;
  utilizaveis?: number;
  secoes_sem_par?: number;
  secoes_sem_biometria?: number;
  taxa_1?: number;
  taxa_2?: number;
  delta_taxa_mediano?: number;
  delta_fatia_mediano?: number;
  correlacao?: number;
  correlacao_por_uf?: Record<string, number>;
  amplitude_entre_decis?: number;
  leitura?: string;
  decis?: {
    ordem: number;
    delta_taxa_minimo: number;
    delta_taxa_maximo: number;
    secoes: number;
    votos: number;
    delta_fatia: number;
  }[];
  discrepantes?: AchadoUrna[];
  discrepantes_total?: number;
};

export type InsercaoResposta = {
  disponivel: boolean;
  versao: string;
  gravado_em?: string | null;
  ao_vivo?: boolean;
  eleicao?: number;
  turno?: number;
  alvo?: string;
  secoes?: number;
  leitura?: string;
  amplitude_nacional?: number;
  maior_degrau_nacional?: number;
  curva_nacional?: {
    ordem: number;
    de: string;
    ate: string;
    secoes: number;
    votos: number;
    fatia_alvo: number;
  }[];
  degraus_nacionais?: {
    entre: number;
    salto: number;
    instante: string;
    votos_depois: number;
  }[];
  por_uf?: {
    uf: string;
    secoes: number;
    amplitude: number;
    maior_degrau: number;
    degrau_controle: number | null;
    excesso: number;
    curva: number[];
  }[];
  degraus_marcados?: {
    uf: string;
    entre: number;
    salto: number;
    instante: string;
    votos_depois: number;
    escore: number;
    classe: string;
  }[];
  texturas?: {
    campo: string;
    amostra: number;
    qui_quadrado: number;
    maior_desvio: number;
    segundo_zero: number;
    distintos: number;
    maior_simultaneidade: number;
    leitura: string;
  }[];
  impossibilidades?: {
    tipo: string;
    secoes: number;
    votos: number;
    por_uf: Record<string, number>;
    pior: string;
    explicacao: string;
  }[];
};

/** Uma seção sinalizada por algum teste de urna. */
export type AchadoUrna = {
  chave: string;
  uf: string;
  municipio: string;
  zona: number;
  secao: number;
  tipo: string;
  escore: number;
  classe: string;
  detalhe: string;
  comparecimento: number;
};

export type UrnaResposta = {
  versao: string;
  /** Quando a bateria foi executada e gravada em `analise_runs`. */
  gravado_em?: string | null;
  /** Quanto a execução levou, em segundos. */
  segundos?: number | null;
  /** false quando vem do registro gravado, true quando foi recalculada. */
  ao_vivo?: boolean;
  eleicao?: number;
  turno?: number;
  referencia?: string;
  secoes: number;
  ufs: string[];
  pleito?: string | null;
  censo?: {
    secoes: number;
    por_tipo: Record<string, number>;
    comparecimento_por_tipo: Record<string, number>;
    com_junta: number;
    comparecimento_com_junta: number;
    com_agregadas: number;
    sem_metadado: number;
    fora_do_ordinario: number;
  };
  biometria?: {
    secoes: number;
    taxa: number;
    correlacao: number;
    amplitude_entre_decis: number;
    decis: {
      ordem: number;
      taxa_minima: number;
      taxa_maxima: number;
      secoes: number;
      comparecimento: number;
      fatia_vencedor: number;
    }[];
    por_uf: {
      uf: string;
      secoes: number;
      taxa: number;
      taxa_mediana: number;
      correlacao: number;
      discrepantes: number;
      impossiveis: number;
    }[];
    discrepantes: AchadoUrna[];
  };
  equipamento?: {
    urnas_distintas: number;
    repetidas: { urna: string; secoes: string[] }[];
    /** Seções contadas por junta, sem urna eletrônica: fora do teste. */
    sem_urna_eletronica: number;
    /** Carga na véspera é a onda de preparação final: conta, não acusa. */
    carga_na_vespera: number;
    lotes_de_flashcard: number;
    carga_tardia: AchadoUrna[];
  };
  cronologia?: {
    por_uf: {
      uf: string;
      secoes: number;
      encerramento_mediano: number;
      emissao_mediana: number;
      transmissao_mediana: number;
    }[];
    encerramento_tardio: AchadoUrna[];
    emissao_lenta: AchadoUrna[];
    transmissao_lenta: AchadoUrna[];
    chegada: { instante: string; secoes: number }[];
  };
  janela?: {
    inicio: string;
    fim: string;
    dentro: { secoes: number; comparecimento: number; nominais: number; vencedor: number };
    fora: { secoes: number; comparecimento: number; nominais: number; vencedor: number };
    fatia_dentro: number;
    fatia_fora: number;
  } | null;
};

/** Um município, no mínimo que a malha precisa para ser pintada. */
export type ResumoMunicipio = {
  uf: string;
  /** Chave de junção com a malha, que usa o código do IBGE e não o do TSE. */
  codigo_ibge: string;
  nome: string;
  percentual_totalizado: string;
  votos_validos: number;
  lider_numero: string | null;
  /** Margem do líder sobre o segundo, em pontos. Modula a intensidade da cor. */
  margem_pontos: string;
  por_candidato: Record<string, number>;
};

export type PontoNuvem = {
  uf: string;
  nome: string;
  /** Variação do comparecimento entre turnos, em pontos. */
  dc: number;
  /** Deslocamento do voto entre os dois finalistas, em pontos. */
  dv: number;
  /** Votos válidos no turno recente. Define a área da bolha. */
  v: number;
};

export type PareadoResposta = {
  disponivel: boolean;
  versao: string;
  alvo?: string;
  finalistas?: string[];
  municipios?: number;
  utilizaveis?: number;
  eleitorado_divergente?: number;
  achados_eleitorado?: {
    uf: string;
    nome: string;
    classe: string;
    explicacao: string;
  }[];
  correlacao?: number;
  correlacao_n?: number;
  deslocamentos?: number;
  achados?: {
    uf: string;
    nome: string;
    classe: string;
    score: number;
    delta: number;
    validos: number;
    explicacao: string;
  }[];
  peso?: {
    municipios_marcados: number;
    municipios_totais: number;
    votos_marcados: number;
    votos_totais: number;
    pct_votos: number;
    excedente_do_candidato: number;
  };
  nuvem?: PontoNuvem[];
  histograma?: { inicio: number; fim: number; n: number }[];
  quantis?: {
    p5: number;
    p25: number;
    mediana: number;
    p75: number;
    p95: number;
    min: number;
    max: number;
  };
};

export type TesteForense = {
  nome: string;
  valor: number;
  esperado: string;
  leitura: string;
  classe: "NORMAL" | "ATENCAO" | "DESVIO_ESTATISTICO" | "NAO_APLICAVEL";
  detalhes: Record<string, unknown>;
};

export type ForenseResposta = {
  versao: string;
  candidato?: string;
  secoes: number;
  ufs: {
    uf: string;
    secoes: number;
    correlacao: number;
    classe: string;
    pct_canto: number;
  }[];
  piores_correlacoes?: {
    uf: string;
    secoes: number;
    correlacao: number;
    classe: string;
    pct_canto: number;
  }[];
  impossibilidades?: {
    uf: string;
    municipio: string;
    zona: number;
    secao: number;
    tipo: string;
    detalhe: string;
  }[];
  impossibilidades_total?: number;
  impressao_digital?: {
    passos: number;
    grade: number[][];
    secoes: number;
    canto: number;
    pct_canto: number;
    candidato: string;
  };
  testes: TesteForense[];
};

export type BoletinsResposta = {
  disponivel: boolean;
  secoes?: number;
  tudo_confere?: boolean;
  comparacao?: {
    campo: string;
    boletim: number;
    divulgacao: number;
    diferenca: number;
    confere: boolean;
  }[];
};

/** Uma identidade contábil e o seu resíduo. */
export type ContaFechada = {
  nome: string;
  descricao: string;
  parcelas: Record<string, number>;
  esperado: number;
  obtido: number;
  residuo: number;
  fecha: boolean;
};

/** Um "e se" aplicado ao resultado, com a margem que sobraria. */
export type CenarioDeEstresse = {
  nome: string;
  descricao: string;
  margem_restante: number;
  muda_o_vencedor: boolean;
};

export type AuditoriaResposta = {
  origem: "analise";
  eleicao: number;
  cargo: number;
  abrangencia: string;
  versao: string;
  gerado_em: string;
  lider_numero: string | null;
  lider_nome: string | null;
  segundo_numero: string | null;
  segundo_nome: string | null;
  margem_votos: number;
  margem_pontos: string;
  votos_validos: number;
  pct_apurado: string;
  contas: ContaFechada[];
  reparticao: Record<string, string>;
  lotes_marcados: number;
  lotes_totais: number;
  secoes_marcadas: number;
  votos_marcados: number;
  pct_votos_marcados: string;
  votos_para_empatar: number;
  fator_de_alavancagem: string;
  achado_material: boolean;
  cenarios: CenarioDeEstresse[];
  eventos_por_classe: Record<string, number>;
  limites: string[];
};

export type ApiCliente = ReturnType<typeof criarApi>;
