# Backend — Painel Eleitoral

## Instalacao

```bash
python3 -m venv .venv
./.venv/bin/pip install -e ".[dev]"
cp .env.example .env    # e preencher DATABASE_URL
```

## Banco

O schema e criado e evoluido **somente** pelo Alembic. Nao use `create_all`:
um banco criado por fora fica sem `alembic_version` e quebra a proxima
migracao.

```bash
./.venv/bin/alembic upgrade head     # cria ou atualiza o schema
./.venv/bin/alembic current          # revisao aplicada
./.venv/bin/alembic check            # acusa divergencia entre modelos e banco
```

Depois de alterar `db/models.py`:

```bash
./.venv/bin/alembic revision --autogenerate -m "descricao curta"
```

Revise o arquivo gerado antes de aplicar. O autogenerate nao detecta tudo,
em especial renomeacoes de coluna, que ele representa como drop mais add e
perderiam dados.

## Collector

```bash
./.venv/bin/python -m painel.collector.runner               # continuo
./.venv/bin/python -m painel.collector.runner --ciclos 1    # um ciclo
./.venv/bin/python -m painel.collector.runner --sem-ufs     # so nacional
```

O codigo da eleicao e descoberto no `ele-c.json` do TSE a partir de
`TSE_CICLO`, `TSE_CARGO` e `TSE_TURNO`.

**A virada para o 2o turno e automatica.** `TSE_TURNO2_A_PARTIR_DE` marca a
hora; o collector verifica a cada ciclo, e nao so no arranque, porque fica
dias no ar antes da apuracao. Na hora, descobre o codigo novo, remonta os
alvos e passa a `TSE_POLL_INTERVAL_APURACAO_S`. Se a descoberta falhar, segue
no turno atual e tenta no ciclo seguinte: parar seria pior que insistir.

**Antes de apontar para um pleito que ainda nao comecou:** os arquivos
respondem HTTP 404 ate serem gerados, e multiplos 404 bloqueiam o IP por
10 minutos no TSE. O fetcher aplica backoff exponencial por URL, mas esse
estado vive na memoria do processo: um ciclo de crash e reinicio refaz os
404. O unit do systemd precisa de `RestartSec` generoso.

## Testes

```bash
./.venv/bin/python -m pytest
```

Toda a suite roda offline, sobre payloads reais preservados em
`tests/fixtures/tse/`. Nenhum teste faz requisicao a CDN do TSE.
