# CLAUDE.md

## Projeto: Painel Eleitoral

A especificação principal do projeto está em `projeto_painel_eleitoral.md`. Consulte-a antes de implementar mudanças relevantes.

## Objetivo

Construir um painel eleitoral independente, moderno e tecnicamente robusto, utilizando dados oficiais do TSE.

O sistema deve:
- Exibir a apuração oficial em tempo real.
- Armazenar snapshots históricos.
- Permitir análise da evolução dos resultados.
- Exibir resultados nacionais e por estado.
- Permitir análises estatísticas durante e após a apuração.
- Separar claramente resultado oficial, análise estatística e projeções.
- Permitir o recurso Replay da Apuração.

## Regra fundamental

Nunca misturar:
1. Dados oficiais do TSE;
2. Análises estatísticas;
3. Projeções/modelos.

Projeções nunca devem ser apresentadas como resultado oficial.

Análises estatísticas podem apontar anomalias ou desvios, mas não devem afirmar fraude apenas com base em estatística.

## Arquitetura

Fluxo preferencial:

TSE → Collector → Validação/Hash/Raw → PostgreSQL → FastAPI → SSE/WebSocket → Next.js → Nginx → Usuário

### Backend
- Python
- FastAPI
- Pydantic
- httpx
- Uvicorn/Gunicorn

### Banco
- PostgreSQL
- Redis opcional para cache/pubsub

### Frontend
- Next.js
- React
- TypeScript
- D3.js
- Three.js
- React Three Fiber
- Drei
- Framer Motion

### Infraestrutura
- Ubuntu Server LTS
- Nginx
- systemd
- UFW

## Fonte dos dados

A fonte oficial deve ser o TSE.

Antes de implementar o collector, verificar os endpoints e formatos atuais disponibilizados pelo TSE. Não inventar endpoints nem assumir que URLs antigas continuam válidas.

O collector deve ser modular para permitir troca da fonte sem reescrever o restante do sistema.

## Banco de dados

Preservar os dados brutos recebidos antes de qualquer transformação.

Registrar:
- timestamp da coleta;
- fonte;
- hash do payload;
- payload bruto;
- status de processamento;
- versão do algoritmo de processamento.

Entidades previstas:
- `raw_results`
- `snapshots`
- `national_results`
- `state_results`
- `municipality_results`
- `zone_results`
- `section_results`
- `integrity_events`
- `projection_runs`

Não apagar snapshots históricos.

## Replay da Apuração

Permitir selecionar um momento histórico e reconstruir o estado da apuração naquele instante usando os snapshots armazenados, e não os dados atuais.

## Dashboard

Criar interface moderna, responsiva e profissional com:
- placar nacional;
- votos e percentuais;
- diferença entre candidatos;
- percentual de apuração;
- votos válidos, brancos e nulos;
- mapa do Brasil;
- resultados por estado;
- gráficos de evolução;
- velocidade da apuração;
- timeline;
- Replay;
- indicadores estatísticos.

A visualização 3D é complementar. Sempre oferecer alternativa 2D, tabela ou KPI.

## Mapa 3D

Usar Three.js, React Three Fiber, Drei e GeoJSON/TopoJSON.

Permitir:
- rotação;
- zoom;
- seleção de estados;
- tooltip;
- cores conforme liderança;
- intensidade conforme diferença;
- drill-down quando aplicável.

Não reconstruir a geometria a cada atualização. Atualizar somente os dados necessários.

## Análise estatística

Criar camada independente para:
- velocidade de entrada dos votos;
- distribuição temporal;
- variação percentual;
- diferença entre blocos;
- comportamento por estado;
- mudanças abruptas;
- outliers;
- comparação histórica;
- consistência interna;
- padrões regionais;
- autocorrelação quando aplicável;
- mudanças de regime.

Cada evento deve registrar:
- tipo;
- severidade;
- score;
- explicação;
- parâmetros;
- versão do algoritmo;
- snapshot analisado.

Classificações sugeridas:
- `NORMAL`
- `ATENÇÃO`
- `DESVIO ESTATÍSTICO`

## Projeções

Manter projeções em módulo separado, preferencialmente `projection_runs`.

Registrar modelo, parâmetros, timestamp, dados utilizados, versão e resultado.

Nunca misturar projeção com resultado oficial.

## Código

Prioridades:
1. Clareza
2. Segurança
3. Testabilidade
4. Manutenibilidade
5. Performance
6. Simplicidade

Preferir funções pequenas, componentes reutilizáveis e tipagem.

Não colocar segredos no código. Usar variáveis de ambiente.

## Segurança

Aplicar:
- UFW;
- Nginx como reverse proxy;
- HTTPS quando publicado;
- PostgreSQL sem exposição pública;
- Redis sem exposição pública;
- secrets em `.env`;
- `.env` no `.gitignore`;
- validação de entrada;
- logs;
- tratamento de erros;
- rate limiting quando necessário.

Nunca commitar senhas, tokens, chaves ou credenciais.

## Testes

Criar testes para:
- collector;
- parser;
- validação dos dados;
- cálculos;
- endpoints;
- consultas do banco;
- algoritmos estatísticos;
- componentes críticos do frontend.

Ao implementar funcionalidade relevante, atualizar os testes correspondentes.

## Git

Fazer commits pequenos e claros.

Exemplos:
- `feat: cria collector inicial do TSE`
- `feat: adiciona snapshots nacionais`
- `feat: cria endpoint de resultados estaduais`
- `feat: adiciona mapa eleitoral`
- `test: adiciona testes do parser`
- `fix: corrige cálculo de percentual`

Evitar commits gigantes e alterações sem relação.

## Fluxo de desenvolvimento

Antes de uma implementação grande:
1. Ler `projeto_painel_eleitoral.md`.
2. Verificar a arquitetura existente.
3. Identificar dependências.
4. Explicar brevemente o plano.
5. Implementar em etapas.
6. Executar testes.
7. Verificar logs e erros.
8. Atualizar documentação quando necessário.

Não reescrever partes grandes sem necessidade.

Não substituir tecnologias definidas sem explicar o motivo.

## Primeira execução

Se o projeto estiver vazio, começar por:
1. Estrutura de diretórios;
2. Git;
3. Backend FastAPI mínimo;
4. Frontend Next.js mínimo;
5. PostgreSQL;
6. Configuração por ambiente;
7. Health checks;
8. Collector separado;
9. Modelo inicial de snapshot;
10. API de leitura;
11. Dashboard inicial;
12. Visualizações avançadas e análise estatística.

## Comportamento esperado

Trabalhar de forma incremental.

Antes de mudanças destrutivas, pedir confirmação.

Se houver ambiguidade arquitetural, explicar as opções e preferir a alternativa mais simples e segura quando não houver preferência definida.

Não inventar informações sobre o TSE. Quando algo depender de documentação atual, verificar a fonte antes de implementar.

Manter separação clara entre:
- dado;
- processamento;
- análise;
- apresentação.

## Regra de ouro

**Primeiro preservar o dado. Depois processar. Depois analisar. Por último apresentar.**

A interface é importante, mas a rastreabilidade dos dados é mais importante.
