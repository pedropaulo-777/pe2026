# Frontend — Painel Eleitoral

Painel de parede em Next.js. Lê a API de leitura, nunca o TSE direto.

## Rodar

```bash
npm install
npm run dev          # desenvolvimento, porta 3000
npm run build        # produção
npm start            # serve o build
npx tsc --noEmit     # checagem de tipos
```

As chamadas vão sempre para `/api/...` (oficial) ou `/api-sim/...` (ensaio).
Em produção o Nginx resolve `/api/`; sem ele, os rewrites de `next.config.ts`
fazem o repasse. `API_OFICIAL` e `API_SIMULADO` apontam os destinos — ver
`.env.example`.

Para desenvolver contra a VM sem expor porta de API, abra um túnel:

```bash
ssh -N -L 8000:127.0.0.1:8000 -L 8001:127.0.0.1:8001 pp@<ip-da-vm>
```

## Testes

Vitest com jsdom e Testing Library.

```bash
npm test          # execução única
npm run test:watch
```

Os testes rodam com o fuso fixado em `America/Sao_Paulo` (`vitest.config.mts`).
Parte do código compara datas pelo relógio local — `MarcaDeHorario` decide se o
registro é de outro dia com `toDateString()` —, então deixar o fuso por conta da
máquina faria o mesmo teste passar na estação de trabalho e falhar na CI.

Cobertura atual: `src/lib/format.ts`, `MarcaDeHorario` (horário e idade do
registro do TSE) e `useVoosDeVotos` (um voo por estado por bloco).

## Publicar na VM

O `next start` monta o mapa de assets no boot. Um build feito com o serviço
rodando grava chunks com hash novo, a HTML servida já os referencia e o
processo devolve 404 ou 500 — a página abre sem CSS. **Todo deploy termina em
restart**, senão o painel fica no ar e quebrado, que é pior que fora do ar.
Ver `docs/RUNBOOK.md` §6.5.

## Regras que o código respeita

**Origem sempre visível.** Todo painel carrega selo: `DADO OFICIAL` para
número do TSE, `CÁLCULO` para conta nossa. O mapa é a exceção deliberada — foi
deixado sem moldura a pedido, e a origem aparece nos painéis vizinhos e na
faixa de ambiente simulado.

**Percentual do TSE é string.** Chega como string e é exibido como string.
Reformatar introduziria arredondamento que a origem não fez. Só vira número
onde há cálculo gráfico.

**Cor identifica candidato, não posição.** 13 vermelho, 22 azul, fixos. Se a
cor seguisse quem está à frente, mudaria de lado durante a noite e sugeriria
narrativa. Verde é sinal da interface (liderança, totalização), nunca cor de
candidato.

**Lado fixo.** Lula à esquerda, Flávio à direita, sempre, independentemente de
quem lidera.

**Voto não retrocede.** O contador anima até o valor novo partindo do oficial
anterior; todo intermediário fica entre dois números publicados e o pouso é
exato. Ver `components/noc/NumeroQueSobe.tsx`.

**Eixo recortado se declara.** O gráfico de evolução corta o eixo vertical na
faixa dos dados — sem isso duas séries a um ponto percentual de distância
viram uma linha só —, com janela mínima de 6 p.p. e aviso dentro do próprio
gráfico.

**`prefers-reduced-motion` reduz movimento, não informação.** Os voos de votos
no mapa carregam dado: qual candidato recebeu os votos de qual estado. Com
movimento reduzido eles aparecem parados na origem, em vez de sumirem. Já o
contador de votos troca direto, porque ali o dado é o número.

## Dados estáticos

- `public/geo/br-uf.json` — malha do IBGE, gerada por `scripts/gerar_malha_uf.js`.
  Atenção ao sentido dos anéis: o d3-geo espera exterior **horário**, o oposto
  do RFC 7946. Com a orientação do RFC o mapa desenha o complemento do polígono.
- `public/fotos/` — fotos dos candidatos, baixadas por `scripts/baixar_fotos.js`.

## Pendente

Sem cobertura: mapa, placar e telemetria. A camada de análise estatística
ainda não existe.
