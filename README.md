# Painel Eleitoral — PE2026

Painel independente de acompanhamento da apuração do TSE: coleta os arquivos
oficiais de divulgação, preserva o bruto, materializa snapshots históricos e
exibe o resultado em tela de parede.

**Regra de ouro:** primeiro preservar o dado, depois processar, depois
analisar, por último apresentar. A interface importa; a rastreabilidade do
dado importa mais.

**Nunca misturar** dado oficial do TSE, cálculo derivado e projeção. Cada
painel na tela carrega selo de origem (`DADO OFICIAL`, `CÁLCULO`), e dado
sintético de ensaio nunca divide armazenamento com dado do TSE.

## Como o dado anda

```
TSE → collector → bruto em disco + hash → PostgreSQL → FastAPI → SSE → Next.js → Nginx
```

Cada etapa é separável. O collector é modular para permitir trocar a fonte sem
reescrever o resto.

## Onde está o quê

| Caminho | O que é |
| --- | --- |
| `backend/src/painel/collector/` | busca no TSE, rate limit, backoff de 404, preservação do bruto |
| `backend/src/painel/processing/` | parsers EA11/EA20 e materialização de snapshots |
| `backend/src/painel/api/` | API de leitura (FastAPI) e SSE |
| `backend/src/painel/ensaio/` | cenário sintético do ensaio — **nunca** dado oficial |
| `backend/tools/` | servidor de ensaio e utilitários de inspeção |
| `frontend/src/` | painel Next.js |
| `infra/` | units do systemd e configuração do Nginx |
| `docs/tse/NOTAS.md` | **contrato de dados do TSE**, confirmado na fonte |
| `docs/RUNBOOK.md` | operação do dia da apuração e incidentes |
| `projeto_painel_eleitoral.md` | especificação do projeto |
| `CLAUDE.md` | convenções para quem (ou o que) escreve código aqui |

## Leia antes de tocar no collector

`docs/tse/NOTAS.md`, seção 5. Em resumo, o que custa caro:

- **Múltiplos HTTP 404 bloqueiam o IP**, e nova tentativa durante o bloqueio
  reinicia o contador de 10 minutos. Arquivo de pleito que ainda não começou
  responde 404 de verdade, não 200 vazio.
- **Limite de 100 requisições por IP por segundo**, e respostas 304 contam.
- **Não existem arquivos de índice.** O conjunto de alvos é enumerado à mão.
- **Não existe instantâneo atômico do país.** Cada arquivo evolui sozinho;
  `idg` é por arquivo gerado, não por carga.

Nunca adivinhe URL do TSE. Os formatos confirmados estão nas notas.

## Subir localmente

Backend e banco: ver [`backend/README.md`](backend/README.md).
Frontend: ver [`frontend/README.md`](frontend/README.md).

Em produção o Nginx resolve `/api/`; sem ele, o próprio Next faz o repasse
pelos rewrites de `next.config.ts`. O mesmo build serve as duas topologias, o
navegador nunca fala com outra origem — o que elimina CORS — e nenhuma porta
de API precisa ser aberta na UFW.

## Ambientes na tela

| Aba | Fonte | Observação |
| --- | --- | --- |
| 1º TURNO | TSE, eleição 6257 | apuração encerrada |
| 2º TURNO | TSE, eleição 6258 | o collector vira sozinho na hora marcada |
| SIMULADO | servidor local de ensaio | **sintético**, schema `ensaio` separado |

O simulado **não** é o ambiente simulado do TSE — aquele tem DNS que não
resolve e janelas encerradas. É um servidor nosso que reproduz a progressão a
partir dos payloads finais reais do 1º turno. Todo payload sai com `f="e"` e o
collector recusa payload cujo flag não corresponda ao perfil, então um ensaio
não consegue contaminar a coleta oficial por engano.

## O dia 25/10

A virada para o 2º turno é **automática** e já está agendada. Não há nada a
fazer às 17h. Procedimento, verificação e incidentes em
[`docs/RUNBOOK.md`](docs/RUNBOOK.md).

## Estado

Pronto: collector, preservação do bruto, snapshots, API de leitura, SSE,
painel, mapa, evolução, telemetria, ensaio sintético, virada automática de
turno.

Não implementado: camada de análise estatística (`/analise/*` está reservado e
vazio), Replay da Apuração, verificação da assinatura JWS dos payloads.

## Testes

```bash
cd backend && ./.venv/bin/python -m pytest
```

A suíte roda offline, sobre payloads reais preservados em
`backend/tests/fixtures/tse/`. Nenhum teste faz requisição à CDN do TSE.
