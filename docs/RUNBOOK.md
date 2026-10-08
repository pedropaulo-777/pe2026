# Runbook — Apuração do 2º turno, 25/10/2026

Documento operacional. Feito para ser seguido sob pressão, não para ser lido
pela primeira vez no domingo.

Ambiente: VM `pe2026`, Ubuntu 24.04.5. Serviço `painel-collector`.

---

## Regras invioláveis

1. **Nenhum deploy durante a apuração.** O que estiver rodando quando as urnas
   fecharem é o que roda até o fim. Bug encontrado no meio vira anotação, não
   correção ao vivo.
2. **Nunca apagar snapshot, bruto ou linha de `poll_log`.** Nem para "limpar
   teste". O dado da noite não se repete.
3. **Diante de bloqueio de IP, não reiniciar o serviço.** Ver §6.1 — a ação
   instintiva é a errada.
4. **Não apontar o collector para o 2º turno com dias de antecedência.** Os
   arquivos respondem 404 até existirem e 404 repetido bloqueia o IP.

---

## 1. Até D-7 (até 18/10)

- [ ] **IP fixo da VM** — ver §1.1. Postergado por decisão do responsável; o
      procedimento roda quando ele pedir com a frase **"fixar ip"**.
- [ ] **Espaço em disco.** Hoje: 12 GB livres de 19 GB. A estimativa para a
      noite é abaixo de 1 GB de bruto, mas o LVM tem espaço não alocado:
      `sudo lvextend -l +100%FREE /dev/ubuntu-vg/ubuntu-lv && sudo resize2fs /dev/ubuntu-vg/ubuntu-lv`
- [ ] **Backup fora da VM.** Dump periódico do PostgreSQL e cópia de
      `~/pe2026/var/raw` para outra máquina. A VM é ponto único de falha.
- [ ] **Pré-registro da metodologia estatística** commitado e datado, se a
      análise for exibida. Parâmetro ajustado depois da apuração não tem
      credibilidade nenhuma.

### 1.1 IP fixo da VM — procedimento

**Estado atual:** a VM usa o `Default Switch` do Hyper-V, que e NAT com DHCP.
O endereco muda a cada reboot do host Windows. Ja trocou de `172.25.97.56`
para `172.24.159.195`.

**Por que importa:** perder o endereco no meio da apuracao de 25/10 custa dado
que nao se recupera. Precisa estar resolvido antes de D-1.

**Quando executar:** quando o responsavel pedir — a frase combinada e
**"fixar ip"**. Ate entao, basta reconectar no endereco novo e seguir.

Descobrir o endereco atual, no host:

```powershell
Get-VM -Name "PE2026" | Select-Object -ExpandProperty NetworkAdapters | Select-Object IPAddresses
```

#### Opcao A — switch externo na LAN (recomendada)

Da a VM um IP da sua rede, acessivel de outros aparelhos. Requer PowerShell
**elevado** no host, e derruba a rede do host por alguns segundos ao criar o
switch.

```powershell
New-VMSwitch -Name "PE2026-Ext" -NetAdapterName "Wi-Fi" -AllowManagementOS $true; Connect-VMNetworkAdapter -VMName "PE2026" -SwitchName "PE2026-Ext"
```

Depois, reservar o IP no DHCP do roteador pelo MAC da VM, ou fixar via netplan
dentro do Ubuntu.

#### Opcao B — IP fixo no Ubuntu, mantendo o Default Switch

Menos mexida no host, mas o painel continua acessivel somente da propria
maquina. A faixa do Default Switch muda quando o Windows o recria, entao esta
opcao reduz o problema sem elimina-lo.

Dentro da VM, descobrir a faixa e o gateway vigentes:

```bash
ip -4 addr show scope global && ip route | grep default
```

Depois escrever o netplan com um endereco dentro dessa faixa e aplicar com
`sudo netplan apply`. **Confirmar o acesso por SSH antes de encerrar a
sessao**: netplan errado deixa a VM alcancavel somente pelo console do Hyper-V.


## 2. Ensaio geral — até D-3 (até 22/10)

Roda o pipeline inteiro contra progressão sintética, em velocidade acelerada,
por horas. É o único jeito de achar vazamento de memória, conexão de banco que
apodrece ou travamento antes que custe caro.

O dado do ensaio é sintético e **nunca se confunde com o oficial**: sai com
`f="e"`, grava no schema `ensaio` e em `var/ensaio`. O serviço oficial do
systemd continua rodando em paralelo, intocado.

### 2.1 Preparar schema isolado

```bash
cd ~/pe2026/backend
URL="$(sed -n 's/^DATABASE_URL=//p' .env)"
psql "${URL/postgresql+psycopg:\/\//postgresql://}" -q -c "DROP SCHEMA IF EXISTS ensaio CASCADE; CREATE SCHEMA ensaio;"
ALEMBIC_URL="${URL}?options=-csearch_path%3Densaio" ./.venv/bin/alembic upgrade head
rm -rf ~/pe2026/var/ensaio
```

### 2.2 Subir o servidor sintético

```bash
cd ~/pe2026/backend
nohup ./.venv/bin/python tools/ensaio_server.py \
  --payloads "$(ls -d ~/pe2026/var/raw/oficial/6257/*/ | head -1)" \
  --config tests/fixtures/tse/ele-c.json \
  --duracao 1800 --porta 8099 > /tmp/ensaio_server.log 2>&1 &
echo $! > /tmp/ensaio_server.pid
```

### 2.3 Subir o collector do ensaio

```bash
cd ~/pe2026/backend
URL="$(sed -n 's/^DATABASE_URL=//p' .env)"
nohup env TSE_PROFILE=ensaio TSE_BASE_URL=http://127.0.0.1:8099 \
  TSE_POLL_INTERVAL_S=5 TSE_MAX_RPS=50 RAW_DIR=/home/pp/pe2026/var/ensaio \
  DATABASE_URL="${URL}?options=-csearch_path%3Densaio" \
  ./.venv/bin/python -m painel.collector.runner > /tmp/ensaio_collector.log 2>&1 &
echo $! > /tmp/ensaio_collector.pid
```

### 2.4 Acompanhar

```bash
curl -s http://127.0.0.1:8099/estado
ps -o rss=,etimes= -p "$(cat /tmp/ensaio_collector.pid)"
grep -a -icE "traceback|integrityerror|duplicate key" /tmp/ensaio_collector.log
```

### 2.5 Encerrar

```bash
kill "$(cat /tmp/ensaio_collector.pid)" "$(cat /tmp/ensaio_server.pid)"
```

> **Nunca use `pkill -f` nem `pgrep -f` com um padrão que apareça na própria
> linha de comando que você está digitando.** O padrão casa com o shell que o
> executa e mata a própria sessão — e, pior, pode deixar processos vivos que
> você acha que matou, rodando dois collectors contra o mesmo schema. Mate por
> PID explícito, ou quebre o padrão com classe de caractere
> (`painel.collector.runn[e]r`).

### 2.6 Referência de estado saudável

| Medida | Valor observado |
|---|---|
| Memória do collector em repouso | ~58 MB (serviço oficial) |
| Memória do collector no arranque | ~27 MB |
| Ciclo de 30 alvos contra o TSE | ~7 s |
| Ciclo de 30 alvos contra o servidor local | ~0,3 s |
| Divergências esperadas | **0** |
| Erros de integridade esperados | **0** |

## 3. Véspera — 24/10

- [ ] `cd ~/pe2026/backend && ./.venv/bin/alembic current` → deve ser `head`
- [ ] `./.venv/bin/alembic check` → `No new upgrade operations detected`
- [ ] `./.venv/bin/python -m pytest` → tudo verde
- [ ] `systemctl is-enabled painel-collector` → `enabled`
- [ ] **Reiniciar a VM** e confirmar que o serviço sobe sozinho. Se o IP ainda
      for dinâmico, anotar o novo.
- [ ] `sudo ufw status` → ativo, 22 e 80 liberadas
- [ ] Confirmar no site do TSE o horário de início da divulgação e se há 2º
      turno de governador nas UFs de interesse. **Não assumir.**
- [ ] **Congelar o código.** Último commit a partir daqui.

## 4. Dia 25 — a virada

Fazer **perto do horário de fechamento das urnas**, não antes.

### 4.1 Trocar turno e intervalo

```bash
sed -i 's/^TSE_TURNO=.*/TSE_TURNO=2/' ~/pe2026/backend/.env
sed -i 's/^TSE_POLL_INTERVAL_S=.*/TSE_POLL_INTERVAL_S=30/' ~/pe2026/backend/.env
grep -E '^TSE_(TURNO|POLL)' ~/pe2026/backend/.env
```

### 4.2 Reiniciar e acompanhar

```bash
sudo systemctl restart painel-collector && journalctl -u painel-collector -f
```

### 4.3 O que tem de aparecer

```
eleicao descoberta: 6258 (ciclo=ele2026 cargo=1 turno=2)
collector iniciado: perfil=oficial eleicao=6258 cargo=1 alvos=30 intervalo=30s
```

**Se aparecer um código diferente de 6258**, o TSE mudou a configuração. Parar,
conferir `ele-c.json`, não forçar nada.

Enquanto os arquivos não existirem: `ciclo concluido: {'not_yet': 30}`, depois
`{'skipped': 30}`. **Isso é o esperado, não é falha.**

Quando a divulgação começar: `{'changed': N}` e `snapshot NN criado`.

---

## 5. Durante a apuração

A cada 15–20 minutos:

```bash
journalctl -u painel-collector --since "20 min ago" -o cat | grep -v "^20" | tail -5
systemctl show painel-collector -p MemoryCurrent -p NRestarts
```

```bash
psql "$(sed -n 's/^DATABASE_URL=//p' ~/pe2026/backend/.env | sed 's|postgresql+psycopg://|postgresql://|')" -c "
 select max(totalizado_em) as ultimo_dado,
        count(*) as snapshots,
        count(*) filter (where inconsistencias is not null) as com_divergencia
 from snapshots where eleicao = 6258;"
```

Sinais de alerta:

| Sintoma | Significado |
|---|---|
| `ultimo_dado` parado há mais de 15 min | TSE parou de publicar, **ou** o collector travou. Conferir o journal antes de concluir qualquer coisa |
| `NRestarts` subindo | o processo está morrendo; ver o erro no journal |
| `MemoryCurrent` crescendo sem estabilizar | vazamento; anotar, não mexer |
| `com_divergencia` > 0 | ver §6.4 |
| `{'blocked': N}` no log | ver §6.1 |

---

## 6. Incidentes

### 6.1 IP bloqueado pelo TSE

Sintoma: `ciclo concluido: {'blocked': N}`.

**Não reiniciar o serviço. Não mexer em nada.**

O TSE bloqueia por 10 minutos e **nova tentativa durante o bloqueio reinicia a
contagem**. O fetcher já detectou e está esperando 11 minutos sem emitir
requisição alguma. Reiniciar o processo apagaria essa espera da memória e
provocaria exatamente a tentativa que estende o bloqueio.

Ação: esperar. O serviço volta sozinho.

### 6.2 Collector parado e não reinicia

```bash
systemctl status painel-collector --no-pager
journalctl -u painel-collector -n 50 --no-pager
```

Se for erro de banco, ver §6.3. Se for outra coisa, e o serviço estiver
parado de fato:

```bash
sudo systemctl start painel-collector
```

Lembrar: cada reinício refaz as requisições que estavam em backoff.

### 6.3 PostgreSQL fora

```bash
systemctl status postgresql --no-pager
sudo systemctl restart postgresql
```

O collector continua tentando e volta sozinho quando o banco voltar. Os
payloads brutos **continuam sendo gravados em disco** mesmo com o banco fora —
`~/pe2026/var/raw` — então nada se perde; só a materialização atrasa.

### 6.4 Snapshot com divergência

Olhar o que foi registrado:

```bash
psql "$URL" -c "select id, codigo_abrangencia, totalizado_em, inconsistencias
                from snapshots where inconsistencias is not null order by id desc limit 10;"
```

Divergência **não** é irregularidade. Retrocesso de totalização é legítimo:
retificação, recontagem, urna com defeito. O sistema registra o fato; a
interpretação é da camada de análise, e não ao vivo.

**Não publicar nada a respeito durante a apuração.**

### 6.5 Painel sem estilo, com 404 em `/_next/static/chunks/*`

Sintoma: a pagina abre como HTML cru, sem CSS, e o console mostra
`ChunkLoadError` com 404 em chunks que **existem no disco**.

Causa: `next start` monta o mapa de assets estaticos no boot. Um `npm run build`
feito com o servico rodando grava chunks com hash novo; a HTML servida ja
referencia esses hashes, mas o processo so conhece os do boot e devolve 404.
Nao e cache do navegador e nao se resolve com reload.

Diagnostico — build mais novo que o processo:

```bash
stat -c '%y' ~/pe2026/frontend/.next/BUILD_ID
systemctl show painel-frontend -p ExecMainStartTimestamp --value
```

Correcao:

```bash
sudo systemctl restart painel-frontend
```

**Regra: todo deploy do frontend termina em restart do servico.** Build sem
restart deixa o painel no ar e quebrado, que e pior que fora do ar — a tela
continua respondendo e nao ha alarme.

---

### 6.6 Disco cheio

```bash
df -h / && du -sh ~/pe2026/var/raw
```

Nunca apagar bruto. Se faltar espaço, estender o LVM (§1) ou mover a pasta para
outro volume com link simbólico — **depois** de copiar, nunca movendo às cegas.

---

## 7. Depois da apuração

- **Não desligar o collector cedo.** A totalização final e eventuais
  retificações levam tempo; `and=f` por abrangência é o sinal de fechamento.
- Backup completo: dump do banco e cópia de `var/raw` para fora da VM.
- Conferência de integridade:

```sql
select (select sum(votos_validos) from state_results sr
          join snapshots s on s.id = sr.snapshot_id where s.eleicao = 6258)
     - (select votos_validos from national_results nr
          join snapshots s on s.id = nr.snapshot_id where s.eleicao = 6258
          order by s.totalizado_em desc limit 1) as ufs_menos_nacional;
```

- Só então: análise estatística, replay, mapa, projeções.

---

## Contatos e referências

- Contrato de dados: `docs/tse/NOTAS.md`
- Operação do backend: `backend/README.md`
- Suporte técnico do TSE: formulário em https://30308800.tse.jus.br/
  (assunto "Resultados - Divulgação")
- Informações técnicas:
  https://www.tse.jus.br/eleicoes/informacoes-tecnicas-sobre-a-divulgacao-de-resultados
