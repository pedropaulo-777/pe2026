# Auditoria do 2º turno de 2026 — relatório

Rodado em 01/11/2026 sobre os boletins de urna dos **dois** turnos, em nível
de seção. Fontes, versões e comandos no fim.

**Nada aqui conclui fraude, e nada aqui a descarta.** Cada teste responde uma
pergunta estreita. O que vale é o conjunto, e o que o conjunto não alcança
está na seção 9 — que não é rodapé.

---

## 1. O que entrou no banco

| | 1º turno | 2º turno |
|---|---|---|
| eleição | 6257 | 6258 |
| carimbo do pacote | `051020261403` | `261020260742` |
| publicado | — | 27/10 às 19:22 |
| seções carregadas | **499.206** | **499.205** |
| UFs | 28 (com ZZ) | 28 (com ZZ) |
| SHA-512 conferido | 28/28 | 28/28 |
| falhas | nenhuma | nenhuma |

Os 28 pacotes de cada turno foram baixados do portal de dados abertos e
conferidos contra o `.sha512` publicado ao lado de cada um, **antes** de
qualquer leitura. Isso prova que o que temos é o que o TSE publicou. **Não**
prova que o conteúdo é verdadeiro — é outra pergunta, e está na seção 9.

Uma observação de catálogo: a entrada de **RR** no portal estava rotulada
"Boletim de Urna" apontando para o `.sha512` em vez do `.zip`. O `.zip` existe
no caminho previsível e foi baixado e conferido normalmente. Erro de cadastro,
não de dado.

O 1º turno foi **recarregado** nesta data, porque a carga anterior guardava só
a contagem e descartava as catorze colunas de equipamento. Sem as duas cargas
completas o teste da seção 3 não existe.

---

## 2. A aritmética fecha com resíduo zero

Esta é a conta que estava em dúvida, e ela fecha.

| | votos |
|---|---|
| 13 no 1º turno | 53.879.538 (45,16%) |
| 22 no 1º turno | **56.104.503 (47,03%)** |
| votos dos eliminados | 9.321.993 |
| | |
| 13 no 2º turno | **64.256.232 (51,79%)** |
| 22 no 2º turno | 59.826.041 (48,21%) |
| margem | 4.430.191 |
| votos que teriam de **trocar de lado** para virar | **2.215.096** |

A margem pede metade dela em troca de lado, não a margem inteira: cada voto
que muda de lado conta duas vezes.

### De onde saíram os votos novos

| | votos |
|---|---|
| menos brancos que no 1º turno | 870.302 |
| menos nulos que no 1º turno | 945.698 |
| mais comparecimento | 2.960.239 |
| **válidos novos** | **4.776.239** |

A soma das três parcelas dá exatamente o aumento de válidos. Não há voto
válido novo sem origem identificada.

### A bolsa em disputa, e como foi repartida

```
votos dos eliminados      9.321.993
válidos novos           + 4.776.239
                        -----------
BOLSA                    14.098.232

ganho de 13             10.376.694   73,60% da bolsa
ganho de 22            + 3.721.538   26,40% da bolsa
                        -----------
                         14.098.232

RESÍDUO                           0
```

**O resíduo é zero, exato.** E o eleitorado apto difere em **30 eleitores**
entre os dois turnos, de 158,7 milhões — variação de 0,00002%.

### Sobre a hipótese de "mais de 100%"

A conta acima responde diretamente: 13 levou **73,6%** da bolsa, não mais de
100%. É uma repartição muito desigual e é o fato central que precisa de
explicação política — mas não é aritmeticamente impossível, e não exige voto
inventado. Não havia onde um excedente se esconder: o resíduo é zero.

---

## 3. Biometria — a pergunta da missão

A coluna `QT_ELEI_BIOM_SEM_HABILITACAO` conta, por seção, os eleitores que
**tinham biometria cadastrada e não foram habilitados por ela**: a conferência
falhou e a liberação veio por outro meio, tipicamente o presidente da mesa.
É a porta pela qual alguém poderia votar sem a identidade conferida pela
digital.

Ela existiu, em volume grande: **8.632.488** liberações no 2º turno,
**6,72%** de todos os presentes.

### O teste fraco: todas as seções do país juntas

Seções ordenadas pela taxa, em dez grupos iguais:

| décimo | faixa da taxa | seções | votação de 13 |
|---|---|---|---|
| 1 | 0,0% – 2,9% | 49.858 | 51,56% |
| 2 | 2,9% – 3,8% | 49.859 | 51,04% |
| 5 | 5,3% – 6,1% | 49.858 | 51,07% |
| 8 | 8,0% – 9,4% | 49.859 | 52,07% |
| 9 | 9,4% – 11,8% | 49.858 | 52,88% |
| 10 | 11,8% – 99,1% | 49.859 | **54,91%** |

Há um gradiente: **+3,35 pontos** entre os extremos, correlação +0,068. Lido
sozinho, parece sinal.

**Não é**, e a razão está na própria tabela: o comparecimento por décimo cai
de 13,1 para 11,6 milhões. O décimo 10 é feito de seções menores — interior,
população mais velha, digital mais gasta, cadastro mais antigo. Essas seções
votam diferente por motivo que nada tem a ver com a biometria. O gradiente
mede **onde** ficam as seções de alta falha, não **o que** a falha fez.

### O teste forte: a mesma seção nos dois turnos

Mesma população, mesma digital, mesmo cadastro, quinze dias depois. Pareando,
a variação estrutural cancela.

**493.803 seções pareadas. Nenhuma sem par. Nenhuma sem biometria.**

| | |
|---|---|
| taxa no 1º turno | **6,65%** |
| taxa no 2º turno | **6,72%** |
| variação mediana por seção | +0,04 pp |
| deslocamento mediano de 13 | +2,89 pp |
| **correlação entre as duas variações** | **−0,0108** |
| décimo 10 menos décimo 1 | **−0,11 pp** |

| décimo (variação da taxa) | deslocamento de 13 |
|---|---|
| 1 (−90,8 a −2,5 pp) | +2,81 pp |
| 2 | +2,96 pp |
| 3 | +3,02 pp |
| 4 | +3,07 pp |
| 5 | +3,02 pp |
| 6 | +3,04 pp |
| 7 | +3,02 pp |
| 8 | +2,98 pp |
| 9 | +2,91 pp |
| 10 (+2,6 a +79,8 pp) | **+2,70 pp** |

**Resultado: a porta não moveu voto.** A taxa de biometria contornada foi
praticamente idêntica nos dois turnos (6,65% → 6,72%). As seções onde ela
subiu mais deslocaram **menos** para 13 (+2,70) do que as seções onde ela caiu
mais (+2,81). A correlação é −0,01 — zero, com sinal invertido.

E o deslocamento é **uniforme**: entre +2,70 e +3,07 pontos em todos os dez
décimos. Não há concentração. A virada é uma deriva nacional quase plana, não
um evento localizado.

### Peso das seções extremas

Existem seções com falha biométrica altíssima. As piores, contra a mediana do
próprio município:

| seção | taxa | mediana do município |
|---|---|---|
| SP SÃO PAULO z408 s361 | 97,8% | 5,7% |
| SP SÃO BERNARDO z174 s447 | 94,0% | 5,1% |
| PR CENTENÁRIO DO SUL z159 s9 | 93,8% | 10,4% |
| PR UBIRATÃ z98 s100 | 97,1% | 11,7% |

O padrão é informativo: 82% a 98%, não 50%. Isso é a assinatura de **leitor
biométrico que não funcionou o dia inteiro** — se todos passam pela liberação
manual, é porque o aparelho estava fora, não porque alguém escolheu quem
liberar.

E o peso é desprezível:

```
seções com mais de 50% dos presentes sem habilitação biométrica .......    97
votos válidos nelas ................................................. 22.326
como fração do país ................................................. 0,018%
vantagem de 13 ali ..................................................  5.002
votos necessários para virar ....................................... 2.215.096
razão ............................................................... 0,002x
```

Mesmo que **todas as 97 fossem inteiramente fraudadas**, faltariam 440 vezes
esse volume para mudar o resultado.

Impossibilidades aritméticas — mais liberações que presentes — **nenhuma**.

---

## 4. Equipamento

| | |
|---|---|
| seções | 499.205 |
| **todas com tipo de urna "Apurada"** | 499.205 |
| anuladas, não apuradas, não instaladas | **0** |
| números de urna distintos | 499.178 |
| **mesma urna em duas seções** | **0** |
| seções com junta apuradora | 27 (todas no exterior) |
| seções com seção agregada | 16.142 |
| sem metadado de urna | 0 |

Nenhuma seção do país teve o voto contado por fora do caminho de uma urna
apurada. Nenhuma urna apareceu em duas seções.

### O falso positivo que quase entrou no relatório

Na primeira execução apareceram **25 urnas repetidas**. Um mesmo número em
dezoito consulados — Accra, Ancara, Bahrein, Havana, Katmandu, Díli, Lagos,
Mascate —, de 13 a 52 eleitores cada.

Investigado antes de reportar: os boletins são **todos diferentes**, portanto
não é dado duplicado. O que essas seções têm em comum é `junta` preenchida e
os horários de abertura e encerramento **vazios**. São seções apuradas à mão,
sem urna eletrônica, onde o número é marcador compartilhado e não série de
equipamento. Total envolvido: 831 eleitores de consulado.

O teste foi corrigido para separá-las. Sem isso o painel apontaria
"impossibilidade física" em 831 eleitores — e um falso positivo desses custa a
credibilidade de tudo o mais que a auditoria afirma.

### Carga das urnas

Todas as 499.205 seções têm data de carga registrada, de 15/09 a 25/10.

| data | seções |
|---|---|
| 15/09 a 04/10 (preparação em massa) | 496.961 |
| 12/10 a 23/10 | 1.530 |
| 24/10 (véspera) | 709 |
| **25/10 (dia do pleito)** | **5** |

As 5 carregadas no próprio dia somam 1.072 votos válidos, e nelas **22 vai à
frente** (647 contra 425). A onda da véspera é preparação final e
contingência, rotina conhecida.

### Flashcard não identifica peça

`CD_FLASHCARD_URNA_EFETIVADA` parece número de série e não é: 499.205 seções
para **23.170** códigos distintos. É código de lote. Um teste de "flashcard
duplicado" acusaria o país inteiro e não significaria nada — está implementado
como agrupador, nunca como identificador.

---

## 5. Cronologia, e a pausa de duas horas

### Encerramento confirma o horário unificado

Hora mediana de encerramento, por fuso:

| UFs | encerramento mediano |
|---|---|
| AC | 15h01 |
| AM, MS, MT, RO, RR | 16h01–16h02 |
| as outras 22 | 17h01–17h03 |

Isso é exatamente o que o horário unificado de Brasília produz em cada fuso. É
também a razão de o painel **nunca** comparar encerramento com hora fixa: cada
seção é comparada com a distribuição da própria UF. Há teste automatizado para
essa decisão.

Emissão do boletim: **2 minutos** depois do encerramento, mediana em todas as
28 UFs. Transmissão até a totalização: 2,5 a 4,9 h.

### A pausa existe, foi medida, e tem um só lugar

Chegada dos boletins, em caixas de dez minutos:

```
17:00    1.868 seções   <- o exterior, que transmite por outro caminho
         [ 110 MINUTOS SEM NENHUMA CHEGADA ]
19:00    6.220
19:10    4.509
19:20   14.911
19:30   27.910
  ...
20:30   58.273   <- pico
  ...
23:20       fim
```

**Há exatamente uma interrupção na noite: 110 minutos, das 17:00 às 19:00.**
Depois disso a chegada é contínua até 23:20 — nenhum outro vazio além de duas
caixas isoladas no fim, quando já chegavam 2 seções por caixa.

Os boletins **existiam** nesse intervalo: encerramento 17h01, emissão 17h03.
Ficaram retidos cerca de duas horas antes de transmitir. Isso corresponde ao
prazo legal — a votação havia sido prorrogada para 19:00, e nenhum resultado
pode ser publicado antes de a última urna fechar.

### O que veio quando a transmissão voltou

Votação de 13, por hora de chegada do boletim:

| hora | seções | 13 | 22 |
|---|---|---|---|
| 17:00 | 1.868 | 55,53% | 44,47% |
| **19:00** | **110.033** | **49,43%** | **50,57%** |
| 20:00 | 330.528 | 52,20% | 47,80% |
| 21:00 | 56.659 | 53,75% | 46,25% |
| 22:00 | 115 | 67,33% | 32,67% |
| 23:00 | 2 | 85,68% | 14,32% |

**O primeiro lote depois da pausa é o único em que 22 está à frente.** Se
duas horas de retenção tivessem servido para preparar e injetar um lote
favorável ao vencedor, esse lote seria o das 19:00 — e é justamente o lote que
vai contra ele.

A subida de 13 ao longo da noite (49,4% → 53,8%) é o padrão ordinário de quem
transmite mais tarde: zonas urbanas densas e regiões de acesso difícil chegam
depois e votam diferente.

### O limite desta medida

Ela mede **o conteúdo do que chegou**, não o que aconteceu dentro da urna
antes de o boletim ser assinado. Se um número já foi gerado errado na origem,
a hora de chegada não revela nada. Ver seção 9.

---

## 6. Boletim contra divulgação — duas origens independentes

É o único teste que não verifica uma fonte contra ela mesma. A divulgação sai
de `resultados.tse.jus.br` durante a noite; os boletins saem do portal de
dados abertos, depois, por outro caminho.

| campo | boletins | divulgação | diferença |
|---|---|---|---|
| comparecimento | 128.236.074 | 128.236.074 | **0** |
| votos válidos | 124.082.273 | 124.082.273 | **0** |
| brancos | 1.430.496 | 1.430.496 | **0** |
| nulos | 2.723.305 | 2.723.305 | **0** |
| candidato 13 | 64.256.232 | 64.256.232 | **0** |
| candidato 22 | 59.826.041 | 59.826.041 | **0** |
| seções | 499.205 | 499.248 | −43 |
| aptos | 158.744.977 | 158.745.502 | −525 |

**Todos os seis totais de voto coincidem à unidade.** As únicas diferenças são
43 seções que a divulgação conta e que não têm boletim — 525 eleitores aptos,
cerca de 12 por seção, o perfil de seção não instalada.

Convergência é necessária e não suficiente: se o erro entrou antes de os dois
produtos serem gerados, os dois o repetem em harmonia.

---

## 7. Forense clássica sobre as seções

| teste | 2º turno | 1º turno | leitura |
|---|---|---|---|
| impossibilidades aritméticas | **0** | **0** | nenhuma seção com mais voto que eleitor |
| último dígito (Beber–Scacco) | 4,98 | 9,78 | compatível com uniforme |
| números redondos | 20,015% | 20,087% | contra 20,0% esperados |

As piores correlações comparecimento × voto, por UF:

| UF | r | classe |
|---|---|---|
| RS | **−0,471** | ATENÇÃO |
| AL | −0,361 | ATENÇÃO |
| AM | −0,354 | ATENÇÃO |
| PE | −0,326 | ATENÇÃO |
| PB | −0,304 | ATENÇÃO |

Estes desvios são reais e estão marcados. Mas **o sinal está invertido para a
hipótese de enchimento de urna**: encher urnas em favor de alguém produz
correlação **positiva** — mais comparecimento, mais voto para ele. Aqui, nos
cinco estados mais destoantes, quanto maior o comparecimento **menor** a
votação de 13. Isso é heterogeneidade regional, não enchimento em favor do
vencedor.

---

## 8. Cada município contra ele mesmo

O teste pareado municipal, agora sobre os **5.571** municípios dos dois
turnos:

| | |
|---|---|
| municípios nos dois turnos | 5.571 |
| **divergência de eleitorado** | **0** |
| correlação comparecimento × deslocamento | +0,0975 |
| municípios fora da curva | 25 |
| peso deles nos votos | **0,133%** |
| excedente do candidato neles | **2.869 votos** |
| deslocamento mediano | +2,37 pp |
| faixa (p5 – p95) | +0,28 a +4,29 pp |

Os 25 marcados são de **mão dupla**, e os maiores desvios são **contra** 13:
Belo Monte/AL (−8,8 pp), Santo Antônio de Lisboa/PI (−7,6 pp), Caldeirão
Grande/BA (−4,1 pp). Fraude direcionada não produz outliers na direção
contrária ao beneficiário.

O excedente nos municípios marcados é de **2.869 votos**, contra 2.215.096
necessários para virar: **0,0013×**.

---

## 9. O que esta auditoria não responde

Está aqui por desenho. Relatório que só mostra o que passou no teste convida a
ler "passou" como "está provado".

1. **Manipulação anterior à geração dos dois produtos do TSE.** Se o número já
   entrou errado na totalização, a divulgação e o boletim repetem o mesmo erro
   em harmonia perfeita, e as seções 6 e 7 ficam verdes. Quem responde isso é
   o boletim **impresso e assinado**, conferido fisicamente na seção contra o
   que o portal publica. Não temos nenhum.

2. **A assinatura digital dos boletins.** Não foi verificada. Conferimos o
   SHA-512 do pacote contra o que o TSE publicou — o que prova integridade do
   download, não autenticidade do conteúdo. A verificação da assinatura JWS de
   cada BU continua pendente.

3. **O conteúdo da pausa de duas horas.** Medimos o que chegou depois dela. O
   que aconteceu com os arquivos durante ela, não.

4. **Os logs de urna.** Contêm o registro evento a evento de cada máquina,
   incluindo cada habilitação de eleitor. São um conjunto separado e muito
   maior, e não foram baixados. É o único lugar onde a liberação biométrica
   individual aparece, em vez da contagem agregada por seção.

5. **As 16.142 seções com seção agregada.** Contadas, não testadas. Urna que
   atende mais de uma seção merece um teste próprio que ainda não existe.

6. **Causalidade.** Nenhuma correlação aqui estabelece causa, em nenhuma das
   duas direções.

---

## 10. Como refazer

```bash
cd /home/pp/pe2026/backend

# carga das seções, os dois turnos
./.venv/bin/python tools/bu_secoes.py --todas --eleicao 6257 --turno 1 \
    --carimbo 051020261403
./.venv/bin/python tools/bu_secoes.py --todas --eleicao 6258 --turno 2 \
    --carimbo 261020260742

# a bateria deste relatório
./.venv/bin/python tools/auditoria_urna.py --eleicao 6258 --turno 2 \
    --anterior 6257 --json /home/pp/pe2026/var/log/urna_2t.json
```

Na tela, seção 6 de `/auditoria`, servida por `/analise/urna` e
`/analise/urna-pareada`.

### Versões dos algoritmos

| camada | versão |
|---|---|
| urna (equipamento, biometria, cronologia) | `urna-1.0.0` |
| forense (Klimek, último dígito, redondos) | `forense-1.0.0` |
| pareado municipal | `pareado-1.0.0` |

### Em uma linha

Dos nove testes rodados, **nenhum** encontrou achado com volume para alterar o
resultado, e o teste mais sensível — a mesma seção nos dois turnos — mostra a
virada como uma deriva de **+2,9 pontos quase uniforme** em todo o país, sem
concentração em lugar, equipamento, horário de chegada ou falha biométrica.

Isso **não** é prova de que não houve manipulação. É a constatação de que, se
houve, ela não deixou rastro em nenhuma das grandezas que os dados publicados
permitem medir — e de que os quatro caminhos listados na seção 9 continuam
abertos.
