# Projeto: Painel Eleitoral e Análise Estatística da Apuração

## 1. Visão geral

Projeto de um painel independente para acompanhar a apuração eleitoral brasileira utilizando dados oficiais disponibilizados pelo Tribunal Superior Eleitoral (TSE).

O sistema terá dois objetivos principais:

1. Exibir a apuração de forma visual, clara e atualizada.
2. Armazenar os dados históricos da apuração para permitir análises estatísticas posteriores.

O projeto deve manter uma separação rigorosa entre:

- **resultado oficial observado**;
- **análise estatística**;
- **comparações históricas**;
- **projeções experimentais**.

O painel principal não deve misturar dados observados com previsões ou opiniões.

---

## 2. Princípios de imparcialidade

### 2.1 Resultado oficial

O painel principal deve apresentar exclusivamente dados provenientes das fontes oficiais do TSE.

Não devem ser incorporados ao placar principal:

- pesquisas eleitorais;
- opiniões políticas;
- previsões;
- estimativas de transferência de votos;
- projeções;
- modelos de intenção de voto.

### 2.2 Análise estatística

A análise estatística deve trabalhar sobre os dados efetivamente observados durante a apuração.

O sistema pode identificar:

- mudanças incomuns;
- desvios estatísticos;
- outliers;
- alterações relevantes na distribuição;
- comportamentos que mereçam investigação.

A análise **não deve declarar fraude, manipulação ou irregularidade com base apenas em um indicador estatístico**.

A terminologia preferencial deve ser:

- "comportamento dentro do padrão";
- "atenção estatística";
- "desvio estatístico";
- "comportamento fora do padrão observado";
- "resultado que merece investigação adicional".

Evitar rótulos definitivos como "fraude confirmada" ou "resultado fraudado".

---

## 3. Fonte de dados

A fonte primária do projeto deve ser o ambiente oficial de divulgação de resultados do TSE e os dados oficiais disponibilizados para acompanhamento da totalização.

O sistema deve:

1. consultar os dados oficiais;
2. identificar atualizações;
3. armazenar os dados brutos;
4. processar os dados para exibição;
5. registrar o horário e a versão da informação recebida.

Sempre que possível, preservar o dado bruto original antes de qualquer transformação.

### Importante

Os detalhes exatos dos endpoints, arquivos JSON, nomenclaturas e formatos devem ser confirmados na documentação técnica oficial do TSE vigente para a eleição correspondente antes da implementação.

Não assumir que um formato usado em uma eleição anterior continuará idêntico em outra eleição.

---

## 4. Arquitetura

Arquitetura inicial sugerida:

```text
                 TSE
                  │
                  ▼
        Dados oficiais / JSON
                  │
                  ▼
          ┌───────────────┐
          │    Backend    │
          │ Python / API  │
          └───────┬───────┘
                  │
        ┌─────────┴─────────┐
        ▼                   ▼
 PostgreSQL              Cache
 histórico              resultado atual
        │                   │
        └─────────┬─────────┘
                  ▼
             Frontend
                  │
        ┌─────────┼─────────┐
        ▼         ▼         ▼
      Placar    Mapa     Gráficos
```

### Backend

Python é uma opção preferencial pela facilidade de trabalhar com:

- APIs;
- JSON;
- processamento de dados;
- PostgreSQL;
- estatística;
- bibliotecas de análise.

Node.js também pode ser utilizado caso seja mais conveniente para a camada web.

### Banco de dados

Usar **PostgreSQL** desde o início, pois o projeto pretende preservar o histórico da apuração.

O banco deve permitir armazenar tanto:

- estado atual;
- quanto snapshots sucessivos da apuração.

---

## 5. Atualização dos dados

O sistema deve consultar o TSE de forma controlada.

Não fazer cada navegador consultar diretamente o TSE.

Fluxo recomendado:

```text
TSE
 ↓
Backend
 ↓
Detecta atualização
 ↓
Salva snapshot
 ↓
Atualiza cache
 ↓
Distribui para os clientes
```

O frontend pode utilizar:

- polling do próprio backend;
- WebSocket;
- Server-Sent Events (SSE).

A escolha depende da implementação.

A página deve poder atualizar os números sem exigir F5 manual.

---

## 6. Banco de dados

O banco deve preservar os dados brutos e os dados processados separadamente.

### Estrutura conceitual

#### `raw_results`

Armazena a resposta original recebida do TSE.

Campos conceituais:

- `id`
- `received_at`
- `source`
- `source_version`
- `payload`
- `hash`

#### `national_results`

Resultado nacional por snapshot.

Campos conceituais:

- `id`
- `snapshot_id`
- `timestamp`
- `totalized_percentage`
- `total_votes`
- `valid_votes`
- `blank_votes`
- `null_votes`
- `abstentions`
- resultados por candidato

#### `state_results`

Resultado por UF.

Campos conceituais:

- `id`
- `snapshot_id`
- `uf`
- `timestamp`
- `totalized_percentage`
- votos por candidato
- votos válidos
- brancos
- nulos

#### `municipality_results`

Resultado por município, caso o nível esteja disponível nos dados oficiais.

#### `zone_results`

Resultado por zona eleitoral, caso o nível esteja disponível.

#### `section_results`

Resultado por seção eleitoral, caso o nível esteja disponível.

A disponibilidade e o nível de granularidade devem sempre ser determinados pelos dados oficiais efetivamente publicados pelo TSE.

---

## 7. Preservação do histórico

Cada atualização relevante deve gerar um registro histórico.

Exemplo:

```text
18:05:00 → 5,12% totalizado
18:07:30 → 5,84% totalizado
18:10:00 → 6,51% totalizado
18:12:45 → 7,23% totalizado
```

O objetivo é permitir reconstruir a trajetória completa da apuração.

Isso possibilita posteriormente analisar:

- velocidade de totalização;
- evolução dos candidatos;
- mudança de liderança;
- evolução por UF;
- evolução por município;
- evolução por zona/seção, quando disponível;
- comportamento temporal da distribuição dos votos.

---

# 8. Painel principal

O painel principal deve ser visual e simples.

## 8.1 Placar

Exibir:

- candidato;
- votos;
- percentual;
- posição;
- diferença para o adversário;
- percentual de votos totalizados.

Exemplo conceitual:

```text
┌─────────────────────────────────────┐
│            APURAÇÃO                 │
│                                     │
│  CANDIDATO A       CANDIDATO B      │
│  00.000.000        00.000.000       │
│  00,00%            00,00%           │
│                                     │
│  Totalização: 00,00%                │
└─────────────────────────────────────┘
```

O layout final não deve privilegiar visualmente um candidato por preferência política.

---

## 8.2 Indicador de vitória matemática

Pode existir um indicador calculado exclusivamente a partir dos números oficiais já observados.

Exemplo:

```text
VOTOS NECESSÁRIOS PARA VITÓRIA MATEMÁTICA
00.000.000
```

A regra matemática deve ser documentada e depender dos votos válidos e da regra eleitoral aplicável.

Não utilizar projeções para declarar vitória matemática.

---

## 8.3 Mapa do Brasil

O painel deve possuir um mapa por UF.

Cada estado pode apresentar:

- candidato líder;
- votos;
- percentual;
- diferença;
- percentual totalizado.

As cores devem ser configuráveis e visualmente neutras.

A intensidade pode representar a vantagem percentual ou absoluta, desde que a legenda explique claramente o significado.

O mapa deve atualizar automaticamente conforme novos dados forem recebidos.

---

## 8.4 Gráficos

Possíveis gráficos:

- evolução dos votos por candidato;
- evolução percentual;
- percentual totalizado;
- diferença entre candidatos;
- evolução por UF;
- distribuição de votos;
- velocidade da apuração.

Os gráficos devem deixar claro quando os dados são:

- oficiais;
- históricos;
- derivados por cálculo;
- ou experimentais.

---

# 9. Aba de histórico eleitoral

Criar uma área separada para comparação com eleições anteriores.

Essa área pode apresentar:

- resultados de eleições anteriores;
- percentuais;
- votos;
- diferenças;
- comportamento de participação;
- comparação entre estados.

O histórico é apenas **referência comparativa**.

Não deve ser usado automaticamente para prever o resultado atual.

---

# 10. Aba de análise de integridade estatística

Criar uma aba independente chamada, por exemplo:

**"Análise Estatística da Apuração"**

Objetivo:

Identificar trechos ou padrões estatisticamente incomuns nos dados observados.

A análise deve funcionar sobre os snapshots armazenados.

### Exemplo de timeline

```text
18:00 ─── 18:10 ─── 18:20 ─── 18:30 ─── 18:40

 🟢         🟢         🟡         🔴         🟢
 normal    normal    atenção    desvio     normal
```

### Classificações

#### 🟢 Dentro do padrão

Nenhum desvio relevante identificado pelo método utilizado.

#### 🟡 Atenção estatística

O comportamento apresentou alguma característica incomum e merece observação.

#### 🔴 Desvio estatístico

O comportamento se afastou significativamente do padrão definido pelo modelo.

**Essa classificação não significa fraude.**

Significa apenas que o trecho apresenta uma característica estatística que merece investigação.

---

# 11. Metodologia estatística

Toda análise deve registrar:

1. hipótese;
2. dados utilizados;
3. período analisado;
4. unidade de análise;
5. método estatístico;
6. parâmetros;
7. resultado;
8. limitações;
9. interpretação.

Não utilizar uma "caixa-preta" que apenas retorna "suspeito".

O usuário deve conseguir entender por que determinado trecho foi sinalizado.

---

# 12. Análise temporal

Para cada bloco de apuração, pode-se calcular:

- votos recebidos;
- variação percentual;
- variação absoluta;
- velocidade de crescimento;
- distribuição entre candidatos;
- mudança em relação ao bloco anterior;
- desvio em relação ao comportamento histórico ou modelo utilizado.

Exemplo:

```text
Bloco 127

Totalização anterior: 31,20%
Totalização atual:    32,05%

Variação: +0,85 ponto percentual

Resultado:
🟢 Dentro do padrão
```

Outro exemplo:

```text
Bloco 128

Totalização anterior: 32,05%
Totalização atual:    33,40%

Variação: +1,35 ponto percentual

Resultado:
🟡 Atenção estatística

Motivo:
Variação acima do intervalo esperado pelo modelo.
```

---

# 13. Análise por região

Quando os dados oficiais permitirem, analisar:

- UF;
- município;
- zona eleitoral;
- seção eleitoral.

Possíveis análises:

- distribuição dos votos;
- concentração;
- dispersão;
- correlação espacial;
- diferenças entre regiões;
- padrões temporais;
- outliers.

Sempre registrar a granularidade efetivamente disponível.

---

# 14. Dados brutos x dados derivados

Manter uma separação clara.

### Dados brutos

Informação recebida diretamente do TSE.

### Dados derivados

Informações calculadas pelo sistema, como:

- diferenças;
- percentuais;
- médias;
- desvios;
- classificações estatísticas;
- indicadores.

Isso permite reproduzir qualquer cálculo posteriormente.

---

# 15. Auditoria e reprodutibilidade

Cada processamento deve, quando possível, registrar:

- timestamp;
- fonte;
- versão dos dados;
- hash do conteúdo bruto;
- algoritmo utilizado;
- versão do algoritmo;
- parâmetros utilizados.

O objetivo é permitir reproduzir uma análise posteriormente.

---

# 16. Projeções experimentais

Projeções não fazem parte do painel principal.

Se forem implementadas, devem existir em uma área separada:

**"Projeção Experimental"**

Essa área deve conter aviso claro:

> Esta é uma simulação baseada em um modelo estatístico. Não representa resultado oficial, previsão garantida ou posição do sistema sobre o resultado eleitoral.

Nenhuma projeção deve alterar:

- placar oficial;
- mapa oficial;
- percentual oficial;
- status de vitória matemática;
- dados históricos.

---

# 17. Separação entre fato e interpretação

O sistema deve distinguir visualmente:

### Dado oficial

Informação recebida do TSE.

### Cálculo

Informação matemática derivada dos dados oficiais.

### Análise

Interpretação estatística baseada em metodologia definida.

### Projeção

Simulação experimental.

Essa separação deve aparecer também na documentação do projeto.

---

# 18. Segurança e confiabilidade

O backend deve:

- validar respostas recebidas;
- verificar estrutura dos dados;
- registrar erros;
- evitar duplicação de snapshots;
- manter logs;
- controlar frequência de consultas;
- respeitar limites técnicos definidos pelo TSE;
- impedir que uma resposta inválida substitua automaticamente uma resposta válida;
- preservar os dados brutos recebidos.

---

# 19. Interface sugerida

### Página principal

```text
┌──────────────────────────────────────────────┐
│              APURAÇÃO ELEITORAL              │
├──────────────────────────────────────────────┤
│                                              │
│       CANDIDATO A       CANDIDATO B         │
│       00.000.000        00.000.000          │
│       00,00%            00,00%              │
│                                              │
│       Totalização: 00,00%                   │
│                                              │
├──────────────────────────────────────────────┤
│              MAPA DO BRASIL                  │
│                                              │
│                  [ MAPA ]                    │
│                                              │
├──────────────────────────────────────────────┤
│           EVOLUÇÃO DA APURAÇÃO               │
│                  [GRÁFICO]                   │
└──────────────────────────────────────────────┘
```

### Menu

- Apuração
- Mapa
- Histórico
- Análise estatística
- Projeção experimental
- Metodologia
- Sobre o projeto

---

# 20. Requisitos de neutralidade

O sistema não deve:

- favorecer visualmente um candidato;
- utilizar linguagem partidária;
- apresentar opinião como fato;
- misturar previsão com resultado;
- transformar anomalia estatística em acusação;
- esconder metodologia;
- alterar dados oficiais sem registrar a transformação.

O sistema deve:

- apresentar fontes;
- informar horários de atualização;
- mostrar metodologia;
- diferenciar dado observado de cálculo;
- preservar dados brutos;
- permitir auditoria posterior.

---

# 21. Tecnologias sugeridas

## Backend

- Python
- FastAPI
- Pydantic
- httpx ou biblioteca HTTP equivalente

## Banco

- PostgreSQL

## Cache

- Redis, se necessário

## Frontend

Opções:

- React
- Next.js
- Vue

## Visualização

- biblioteca de gráficos compatível com o frontend;
- biblioteca de mapas do Brasil por UF.

A escolha definitiva pode ser feita durante a implementação.

---

# 22. Roadmap

## Fase 1 — Coleta

1. Confirmar documentação oficial do TSE.
2. Identificar arquivos/endpoints disponíveis.
3. Testar download.
4. Validar estrutura dos dados.
5. Criar armazenamento bruto.

## Fase 2 — Banco

1. Criar PostgreSQL.
2. Criar tabelas.
3. Criar snapshots.
4. Criar índices.
5. Implementar controle de duplicidade.

## Fase 3 — Backend

1. Criar serviço de coleta.
2. Criar processamento.
3. Criar API própria.
4. Implementar cache.
5. Implementar atualização em tempo real.

## Fase 4 — Dashboard

1. Placar.
2. Percentuais.
3. Indicadores.
4. Mapa.
5. Gráficos.
6. Histórico.

## Fase 5 — Análise estatística

1. Criar pipeline analítico.
2. Definir modelos.
3. Criar métricas.
4. Criar classificação de alertas.
5. Criar timeline de eventos estatísticos.
6. Documentar metodologia.

## Fase 6 — Projeção experimental

Somente depois de o sistema oficial estar estável.

---

# 23. Regra central do projeto

> **O resultado oficial deve permanecer separado de qualquer interpretação, análise ou projeção.**

O painel deve primeiro responder:

**"O que os dados oficiais mostram?"**

Depois, em áreas separadas:

**"O que a estatística identifica?"**

E, opcionalmente:

**"O que um determinado modelo projetaria?"**

Essas três respostas nunca devem ser misturadas.

---

# 24. Observação final

Este documento é uma especificação inicial e deve ser atualizado conforme a documentação técnica oficial do TSE for validada e conforme os formatos reais dos dados forem conhecidos.

Nenhum endpoint, campo, frequência de atualização ou nível de granularidade deve ser considerado definitivo sem confirmação na documentação oficial vigente.

