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

## Deploy — publicar uma mudança na VM

**A VM não é um clone do GitHub.** `/home/pp/pe2026` não tem `.git`: o código
chega por um repositório *bare* em `/home/pp/git/pe2026.git`, e a árvore de
trabalho é atualizada por `checkout` explícito. `git pull` lá não funciona.

Remotes, no Windows:

| remote   | para quê                                      |
|----------|-----------------------------------------------|
| `origin` | `github.com/pedropaulo-777/pe2026` (privado)  |
| `vm`     | `pe2026-vm:git/pe2026.git` — o bare da VM     |

`pe2026-vm` é apelido no `~/.ssh/config` do Windows, com `IdentityFile
~/.ssh/pe2026`. **Quando o IP da VM mudar, trocar só o `HostName` ali** — o
remote do git aponta para o apelido, não para o endereço.

### Passo 1 — no Windows

```bash
git push origin master && git push vm master
```

### Passo 2 — na VM, como `pp` (não como root)

```bash
export GIT_DIR=/home/pp/git/pe2026.git GIT_WORK_TREE=/home/pp/pe2026
export PATH=$HOME/.local/node/bin:$PATH
git checkout -f master && git log --oneline -1
cd /home/pp/pe2026/frontend && npm run build
sudo systemctl restart painel-frontend
```

Para o backend, o `checkout` acima já basta:

```bash
sudo systemctl restart painel-api
```

### Armadilhas, todas já encontradas

- **`~` depende de quem está logado.** Como root ele é `/root`, o `cd` falha e
  o `&&` aborta a linha inteira — a mudança parece não ter sido feita. Usar
  caminho absoluto.
- **Não construir como root.** Deixa arquivos em `.next` que o serviço, que
  roda como `pp`, depois não consegue reescrever.
- **`npm` não existe em sessão SSH não-interativa.** O PATH do node vem do
  `.bashrc`, que não é lido; exportar o PATH como acima.
- **`git status` no bare mostra tudo como apagado.** O índice dele é separado
  e nasce vazio; os arquivos estão no disco. `checkout -f` popula o índice.
  Isso **não** é sinal de que a árvore foi perdida.
- **O restart no fim não é opcional.** Ver §6.5.

### `npm run build` derruba o painel enquanto roda

O `next build` **apaga o `.next` antes de terminar**. Se o build falhar, não
existe build nenhum e o painel sai do ar — foi o que aconteceu em 11/10, com
`next build` type-checando `vitest.config.mts` sem as dependências de teste
instaladas na VM.

**Durante a apuração, não construir o frontend.** Se for inevitável, construir
antes em outra máquina com o mesmo commit e confirmar que passa.

## 1. Até D-7 (até 18/10)

- [x] **IP fixo da VM** — `192.168.15.110`, confirmado apos reboot em
      13/10/2026. Falta reservar o endereco no roteador (ver §1.1).
- [x] **Espaço em disco** — LVM estendido. 37 GB no total, 24 GB livres em
      13/10. A estimativa para a noite é abaixo de 1 GB de bruto.
- [ ] **Limpar `var/ensaio`**, que ocupa 1,8 GB em 13/10. São dados
      sintéticos do ensaio; não têm valor depois dele e não devem conviver
      com o bruto oficial no mesmo disco na noite da apuração.
- [ ] **Backup fora da VM.** Dump periódico do PostgreSQL e cópia de
      `/home/pp/pe2026/var/raw` para outra máquina. A VM é ponto único de falha.
- [ ] **Pré-registro da metodologia estatística** commitado e datado, se a
      análise for exibida. Parâmetro ajustado depois da apuração não tem
      credibilidade nenhuma.

### 1.1 IP fixo da VM — feito em 08/10/2026

**Estado atual:** `192.168.15.110/24`, gateway `192.168.15.1`, DNS
`192.168.15.1`, interface `eth0`, MAC `00:15:5d:58:04:02`, renderer
`systemd-networkd`. A VM esta em **switch externo na LAN**, acessivel de
outros aparelhos.

**Em 11/10 a VM saiu da rede de casa** e o `01-painel.yaml` foi trocado para
DHCP para funcionar na rede 2.x; ao voltar, em 13/10, ela subiu em
`192.168.15.8` por DHCP ate o arquivo estatico ser reescrito. O bloqueio do
cloud-init sobreviveu a excursao inteira — so o netplan precisou voltar.

O endereco vinha do DHCP e trocou quatro vezes: `172.25.97.56` →
`172.24.159.195` → `192.168.15.10` → `192.168.15.9`.

**A causa nao era o Default Switch.** A rede estava sob o `cloud-init`
(`/etc/netplan/50-cloud-init.yaml`), que **reescreve o netplan a cada boot**.
Config estatica sem desligar isso parece funcionar e volta ao DHCP no reboot
seguinte. Os dois arquivos que sustentam a correcao:

| Arquivo | Papel |
| --- | --- |
| `/etc/netplan/01-painel.yaml` | config estatica (0600, so root) |
| `/etc/cloud/cloud.cfg.d/99-disable-network-config.cfg` | impede o cloud-init de mexer em rede |
| `/root/painel-rede-anterior/` | netplan original, para reverter |

Se o endereco voltar a mudar, **suspeitar desses dois primeiros arquivos antes
de qualquer outra coisa.**

Confirmar que esta de pe:

```bash
ip -4 -br addr show eth0 && ip -4 route show default && ls /etc/netplan/
```

A rota precisa dizer `proto static`. Se disser `proto dhcp`, o cloud-init
voltou a mandar na rede.

**Reversao automatica.** O script de aplicacao armou um temporizador que, 180s
depois, verificou o endereco e o gateway e manteria ou desfaria sozinho — para
nao haver risco de ficar dependente do console do Hyper-V. Ele ja rodou
(`journalctl -t painel-ip` → "estatico 192.168.15.110 ok, mantido") e o timer
foi consumido. `/root/painel-ip-verificar.sh` fica no disco, inerte.

#### Pendencias

- [x] **Sobrevive ao reboot** — confirmado em 13/10/2026: a VM reiniciou as
      17:56 e `ip -4 route show default` continua dizendo `proto static`. E o
      teste que prova o bloqueio do cloud-init.
- [ ] **Reservar `.110` no roteador**, por MAC, ou tirar o endereco do pool de
      DHCP. Se `.110` estiver dentro do pool, um dia o roteador arrenda esse
      endereco para outro aparelho e da conflito de IP — justamente na noite
      em que ninguem vai ter tempo de diagnosticar isso.
- [ ] **`~/.ssh/config` do Windows** tem `Host kali` em `192.168.15.9`,
      endereco que a VM do painel ocupou por um tempo e que disparou aviso de
      host key trocada. Conferir se o `kali` ainda e esse.

O mesmo arquivo tem `Host pe2026-vm`, que e por onde o deploy empurra o
codigo. **Quando o endereco da VM mudar, e so ali que se mexe** — ver a secao
de deploy no topo.


## 2. Ensaio geral — até D-3 (até 22/10)

Roda o pipeline inteiro contra progressão sintética, em velocidade acelerada,
por horas. É o único jeito de achar vazamento de memória, conexão de banco que
apodrece ou travamento antes que custe caro.

O dado do ensaio é sintético e **nunca se confunde com o oficial**: sai com
`f="e"`, grava no schema `ensaio` e em `var/ensaio`. O serviço oficial do
systemd continua rodando em paralelo, intocado.

### 2.1 Preparar schema isolado

```bash
cd /home/pp/pe2026/backend
URL="$(sed -n 's/^DATABASE_URL=//p' .env)"
psql "${URL/postgresql+psycopg:\/\//postgresql://}" -q -c "DROP SCHEMA IF EXISTS ensaio CASCADE; CREATE SCHEMA ensaio;"
ALEMBIC_URL="${URL}?options=-csearch_path%3Densaio" ./.venv/bin/alembic upgrade head
rm -rf /home/pp/pe2026/var/ensaio
```

### 2.2 Subir o servidor sintético

```bash
cd /home/pp/pe2026/backend
nohup ./.venv/bin/python tools/ensaio_server.py \
  --payloads "$(ls -d /home/pp/pe2026/var/raw/oficial/6257/*/ | head -1)" \
  --config tests/fixtures/tse/ele-c.json \
  --duracao 1800 --porta 8099 > /tmp/ensaio_server.log 2>&1 &
echo $! > /tmp/ensaio_server.pid
```

#### Escolher o resultado final

Sem `--resultado`, o ensaio repete o 1º turno real, com todos os candidatos.
Com ele, o cenário vira um **2º turno sintético** terminando no percentual
pedido:

```bash
  --resultado 22=63 ```

O adversário não se escolhe: é o segundo colocado nacional, deduzido dos
próprios payloads. Cada UF entra com a preferência que já demonstrou entre os
dois no 1º turno e recebe um deslocamento único, igual para o país inteiro,
calibrado para o nacional cair no número pedido. A ordem entre as UFs é
preservada — o cenário escolhe o placar, não o mapa.

O servidor imprime no arranque o que aplicou, incluindo quantas UFs trocam de
lado. **Confira essa linha antes de dar o ensaio por bom**: ela é a única
prova de que o cenário no ar é o que se pediu.

Isto é dado sintético e só existe sob o perfil de ensaio. Não é projeção, não
tem modelo por trás e nunca deve ser apresentado como apuração.

#### Na VM, onde o ensaio roda por systemd

A unidade `painel-ensaio-server` lê a variável `ENSAIO_RESULTADO`, então o
cenário se troca num arquivo de *drop-in*, sem editar a unidade. Como root:

```bash
mkdir -p /etc/systemd/system/painel-ensaio-server.service.d
printf '[Service]
Environment=ENSAIO_RESULTADO=22=63.27
' > /etc/systemd/system/painel-ensaio-server.service.d/resultado.conf
systemctl daemon-reload && systemctl restart painel-ensaio-server
```

Para **voltar ao 1º turno real**, apagar o arquivo e recarregar:

```bash
rm -f /etc/systemd/system/painel-ensaio-server.service.d/resultado.conf
systemctl daemon-reload && systemctl restart painel-ensaio-server
```

Conferir o que ficou valendo, sem depender de memória:

```bash
tr ' ' '
' < /proc/$(pgrep -f tools/ensaio_serve[r])/environ | grep ENSAIO
curl -s http://127.0.0.1:8001/oficial/nacional | head -c 400
```

**Trocar de cenário pede limpar o schema** (§2.1) antes de subir de novo.
Sem isso o gráfico de evolução emenda um cenário no outro e mostra um degrau
que não aconteceu.

#### Consequência para o selo de ELEITO

O selo e a aba `VENCEDOR` só aparecem quando há **exatamente dois
candidatos** — sendo dois, quem é inalcançável termina com mais da metade dos
válidos. O ensaio do 1º turno real tem doze, então **o selo não aparece nele**.
Para exercitar o desfecho antes do dia 25, é preciso rodar com
`ENSAIO_RESULTADO`, que reduz o cenário a dois nomes.

### 2.3 Subir o collector do ensaio

```bash
cd /home/pp/pe2026/backend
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

### 2.6 O ensaio e ciclico

O servidor de ensaio **nao para em 100%**: ao fechar um ciclo (`--duracao`,
padrao 3600s) recomeca de 0. Antes ele saturava e o painel ficava exibindo
100% congelado para sempre, inutil tanto para demonstrar a tela quanto para
exercitar o pipeline.

A fase vem do relogio de parede, nao de quando o processo subiu, entao
reiniciar o servico nao repete ciclo. Conferir:

```bash
curl -s http://127.0.0.1:8099/estado | python3 -m json.tool
```

`fracao` tem de estar entre 0 e 1 e andando; `ciclo` cresce de hora em hora.

**Cada ciclo recebe um dia simulado proprio**, para que o horario de
totalizacao sempre cresca — dois ciclos no mesmo intervalo de horarios
embaralhariam as series no banco. A consequencia e que a **data simulada
avanca um dia por hora real**: depois de 24h de ensaio continuo ela ja esta
mais de um mes a frente de 25/10. Nao afeta a apuracao nem a integridade, mas
a data na tela do simulado nao e a do pleito.

Alternativa, se incomodar: apagar o schema `ensaio` no inicio de cada ciclo e
manter a data fixa em 25/10. E operacao destrutiva, ainda que sobre dado
sintetico, e nao esta implementada.

### 2.7 Referência de estado saudável

| Medida | Valor observado |
|---|---|
| Memória do collector em repouso | ~58 MB (serviço oficial) |
| Memória do collector no arranque | ~27 MB |
| Ciclo de 30 alvos contra o TSE | ~7 s |
| Ciclo de 30 alvos contra o servidor local | ~0,3 s |
| Divergências esperadas | **0** |
| Erros de integridade esperados | **0** |

## 3. Véspera — 24/10

- [ ] `cd /home/pp/pe2026/backend && ./.venv/bin/alembic current` → deve ser `head`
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

### 4.1 A virada e automatica

**Nao ha nada a fazer as 17h.** O collector verifica a cada ciclo se chegou a
hora marcada em `TSE_TURNO2_A_PARTIR_DE` e, quando chega, descobre o codigo do
2o turno pelo `ele-c.json`, remonta a lista de alvos e passa a usar
`TSE_POLL_INTERVAL_APURACAO_S`. Sem editar `.env`, sem reiniciar servico.

Configurado na VM:

```
TSE_TURNO2_A_PARTIR_DE=2026-10-25T17:00:00
TSE_POLL_INTERVAL_APURACAO_S=25
```

Sem fuso declarado, entende-se horario de Brasilia.

Confirmar que a virada aconteceu:

```bash
journalctl -u painel-collector | grep "virada de turno"
```

Se a descoberta do codigo falhar, o collector **segue no 1o turno** e tenta de
novo no ciclo seguinte, registrando a excecao. Nao para: o turno anterior
continua valido e parar seria pior que insistir.

**Por que a hora e 17h e nao antes.** O 2o turno devolve 404 ate o TSE gerar os
arquivos, e 404 repetido bloqueia o IP (§6.1). Entre a virada e a primeira
publicacao o fetcher faz backoff por URL de 30s, 60s, 120s e 300s, travando
em 300s -- com 30 alvos, 0,1 requisicao por segundo. Antecipar a virada em
dias multiplicaria esse 404 por milhares de ciclos.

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

## Conferir os números (camada de análise)

Comando de leitura; não escreve nada e pode rodar durante a apuração.

```bash
cd /home/pp/pe2026/backend
./.venv/bin/python tools/analisar.py --payloads /home/pp/pe2026/var/raw/oficial/6257 --so-problemas
```

Troque `6257` pelo código do 2º turno quando ele existir. Sem
`--so-problemas` ele lista também o que conferiu, o que é útil para ver o
conjunto completo de verificações uma vez.

| opção | para quê |
| --- | --- |
| `--so-problemas` | omite o que passou |
| `--uf sp` | restringe a uma abrangência (`br` para o nacional) |
| `--benford` | inclui a análise de dígitos |

Sai com código **1** quando há conferência `GRAVE`, então encadeia:

```bash
./.venv/bin/python tools/analisar.py --payloads ... --so-problemas || echo "CONFERIR"
```

### O que cada severidade significa

- **GRAVE** — identidade aritmética quebrada. Não há causa benigna conhecida:
  ou a origem publicou número inconsistente, ou o nosso parser errou. Conferir
  o payload bruto antes de qualquer outra coisa.
- **ATENÇÃO** — divergência dentro do que a origem produz legitimamente:
  arredondamento publicado, ou abrangências geradas em instantes diferentes.
- **OK** — conferido e fechado.

**A soma das UFs contra o nacional diverge o tempo todo durante a apuração, e
isso é normal.** O TSE não publica instantâneo atômico do país: cada arquivo
de abrangência é gerado no seu próprio momento. Só vira `GRAVE` quando a
diferença passa de 2%, ou em `secoes_totais`, que não muda durante a noite.

### Benford

`--benford` roda o teste de primeiro e segundo dígito. **Leia a ressalva antes
de usar o resultado para qualquer coisa:** em contagem de votos o teste acusa
desvio em eleição limpa. Rodando contra o 1º turno real de 2026 — resultado
oficial, sem nada de errado — ele devolve `ATENÇÃO` no primeiro dígito e
`DESVIO_ESTATÍSTICO` no segundo.

O módulo se recusa a classificar quando o conjunto não satisfaz as premissas
(mínimo de 300 observações, ao menos 3 ordens de grandeza com peso), e devolve
`NÃO_APLICÁVEL`. Com as 27 UFs, é o que acontece.

**Nunca apresentar saída de Benford como indício de irregularidade.**

## Dados de urna (boletins) dos dados abertos

Outro conjunto, outro relógio. `DT_BU_RECEBIDO` é quando o boletim **chegou**
à totalização; `totalizado_em`, da divulgação, é quando o resultado foi
totalizado e publicado. Vai para `bu_minutos` e **nunca** para `snapshots`.

Fonte: `dadosabertos.tse.jus.br`, dataset `resultados-2026-boletim-de-urna`.
Cada zip tem um `.sha512` publicado ao lado, conferido no download.

```bash
cd /home/pp/pe2026/backend
./.venv/bin/python tools/bu_abertos.py --ufs RR,AC      # algumas
./.venv/bin/python tools/bu_abertos.py --todas          # as 28, ~6 GB
```

O CSV é lido **em fluxo** de dentro do zip. SP sozinho tem 1,33 GB comprimido
e os CSVs somam dezenas de GB descompactados — extrair não cabe no disco. Sem
`--manter`, cada zip é apagado depois de processado.

Comparativo com o que a coleta registrou:

```bash
./.venv/bin/python tools/comparar_bu.py --detectores
```

### O que isso resolveu

A coleta do 1º turno começou em **06/10**, dois dias depois do pleito
(**04/10**), e a divulgação do TSE não arquiva histórico — cada arquivo é
sobrescrito. O banco tem **um** snapshot nacional, de 05/10 às 12:51, e
nenhuma curva. Os boletins devolvem a curva da noite.

Isso dá aos detectores de anomalia uma noite de eleição real para rodar. Até
aqui eles só tinham visto série sintética, que serve para não disparar com
ruído e não serve para saber como se comportam diante da textura verdadeira.

## Seções e auditoria de urna

Dois carregadores, dois propósitos. `bu_abertos.py` agrega **por minuto** e
reconstrói a curva de chegada da noite. `bu_secoes.py` guarda **a seção**, que
é onde o voto é contado e o boletim é assinado — e, desde novembro de 2026,
guarda também a identidade e a história do equipamento.

```bash
cd /home/pp/pe2026/backend
./.venv/bin/python tools/bu_secoes.py --todas --eleicao 6257 --turno 1 \
    --carimbo 051020261403
./.venv/bin/python tools/bu_secoes.py --todas --eleicao 6258 --turno 2 \
    --carimbo 261020260742
```

O **carimbo** não é derivável: vem do nome do arquivo no portal de dados
abertos e muda a cada publicação. Para descobrir o do próximo pleito:

```bash
curl -s "https://dadosabertos.tse.jus.br/api/3/action/package_show?id=resultados-2026-boletim-de-urna" \
  | grep -o 'bweb_[0-9]t_[A-Z][A-Z]_[0-9]\{12\}\.zip' | sort -u | head
```

Tamanhos medidos: o 1º turno soma **4,7 GB** comprimidos (SP sozinho, 1,4 GB),
o 2º turno **dez vezes menos** — dois cargos em vez de cinco, mesmo número de
seções, fração das linhas. O CSV é lido em fluxo de dentro do zip e cada zip é
apagado assim que a UF entra no banco, então o pico de disco é o tamanho de um
estado.

### O que o boletim traz além da contagem

Catorze colunas que mudam a classe de pergunta que o banco responde. A
contagem responde "o número fecha?"; estas respondem "o caminho do dado foi o
caminho normal?".

| Coluna | O que é |
|---|---|
| `QT_ELEI_BIOM_SEM_HABILITACAO` | eleitores **com** biometria cadastrada que **não** foram habilitados por ela |
| `CD_TIPO_URNA` | 1 apurada · 2 não apurada · 3 anulada e apurada em separado · 4 anulada · 5 não instalada |
| `NR_URNA_EFETIVADA` | a urna que realmente funcionou, original ou de contingência |
| `CD_CARGA_1/2` + `DT_CARGA_URNA_EFETIVADA` | código e data da carga |
| `CD_FLASHCARD_URNA_EFETIVADA` | **código de lote, não número de série** — ver abaixo |
| `DT_ABERTURA` / `DT_ENCERRAMENTO` | abertura e encerramento da urna |
| `DT_EMISSAO_BU` / `DT_BU_RECEBIDO` | emissão do boletim e chegada à totalização |
| `NR_JUNTA_APURADORA` / `NR_TURMA_APURADORA` | `-1` quando a seção não passou por apuração humana |
| `DS_SECOES_AGREGADAS` | seções agregadas à mesma urna |
| `NR_LOCAL_VOTACAO` | o prédio, que agrupa seções sob a mesma mesa |

**O flashcard não identifica peça.** Medido no 2º turno: 499.205 seções para
cerca de 10 mil códigos distintos, o mais comum repetido mais de cem vezes. Um
teste de "flashcard duplicado" acusaria o país inteiro e não significaria
nada. Ele entra como **agrupador de lote**, nunca como identificador.

**O número da urna, sim, é único** — medido: tantas urnas distintas quantas
seções. O teste de urna repetida é válido, e dar zero é resultado.

### Rodar a bateria

```bash
./.venv/bin/python tools/auditoria_urna.py --eleicao 6258 --turno 2 \
    --anterior 6257 --json /home/pp/pe2026/var/log/urna_2t.json
```

Imprime seis blocos: censo por tipo de urna, equipamento, biometria por decil,
cronologia UF a UF, a janela da pausa de transmissão, e a biometria pareada
entre turnos. `--anterior` liga o pareamento; sem ele, só o turno pedido.

Na tela, é a seção 6 de `/auditoria`, servida por `/analise/urna` e
`/analise/urna-pareada`.

### Três decisões de método que valem lembrar

1. **O encerramento nunca é comparado com hora fixa.** O relógio da urna é
   local e o país tem quatro fusos; cada seção é comparada com a distribuição
   da própria UF, o que torna a questão do fuso irrelevante em vez de
   arriscada. Há teste para isso: `test_fuso_nao_gera_falso_positivo`.
2. **A janela da pausa não é o silêncio, é o que veio depois dele.** Dentro do
   silêncio não chegou nada; comparar com o vazio não mede coisa alguma. O
   intervalo começa quando a transmissão volta e dura o mesmo tanto que ficou
   parada.
3. **A biometria contornada é comparada dentro do município** e, no teste
   pareado, dentro da própria seção. Entre municípios a taxa varia por motivo
   legítimo — digital gasta, população idosa, cadastro antigo — e um ranking
   nacional acusaria o interior inteiro.

## 5. Durante a apuração

A cada 15–20 minutos:

```bash
journalctl -u painel-collector --since "20 min ago" -o cat | grep -v "^20" | tail -5
systemctl show painel-collector -p MemoryCurrent -p NRestarts
```

```bash
psql "$(sed -n 's/^DATABASE_URL=//p' /home/pp/pe2026/backend/.env | sed 's|postgresql+psycopg://|postgresql://|')" -c "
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
`/home/pp/pe2026/var/raw` — então nada se perde; só a materialização atrasa.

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
stat -c '%y' /home/pp/pe2026/frontend/.next/BUILD_ID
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
df -h / && du -sh /home/pp/pe2026/var/raw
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
