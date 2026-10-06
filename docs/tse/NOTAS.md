# Contrato de dados — Divulgação de Resultados TSE 2026

> Confirmado em **06/10/2026** a partir da documentação oficial e de requisições reais
> ao ambiente oficial. **Nada aqui foi inventado ou inferido de eleições anteriores.**
>
> Fonte: https://www.tse.jus.br/eleicoes/informacoes-tecnicas-sobre-a-divulgacao-de-resultados
> Base legal: Resolução TSE nº 23.751/2026, arts. 264–269.

## 1. Ambientes

| Perfil | Base URL | `ambiente` | Situação em 06/10/2026 |
|---|---|---|---|
| Oficial | `https://resultados.tse.jus.br` | `oficial` | **No ar.** 1º turno com totalização final |
| Simulado | `https://resultados-sim.tse.jus.br/simulado` | `simulado2026` | **DNS não resolve.** Janelas 15–17, 22–24, 28–29/09/2026 encerradas |

Flag de ambiente dentro do payload: campo `f` (`"o"` = oficial). Serve como asserção
de integridade — o collector recusa payload cujo `f` não corresponda ao perfil.

## 2. Códigos (extraídos de `ele-c.json`, não hardcoded na origem)

Pleito **3220**, ciclo **`ele2026`**, data 04/10/2026:

| Eleição | Nome | Turno | `cdt2` (2º turno) | Cargos (abrangência `br`) |
|---|---|---|---|---|
| **6257** | Eleição Ordinária Federal | 1 | **6258** | `1` = Presidente |
| **6259** | Eleição Ordinária Estadual | 1 | **6260** | `3` Governador, `5` Senador, `6` Dep. Federal, `7` Dep. Estadual, `8` Dep. Distrital |
| 6261 | Eleição Ordinária Municipal | 1 | *(vazio)* | `25` Conselheiro Distrital |

**O código do 2º turno presidencial é 6258** e já está publicado na config, mas os
arquivos de dados ainda **não existem** (ver §5).

## 3. Templates de diretório (campo `arq[]` do `ele-c.json`)

| `tp` | Spec | Diretório |
|---|---|---|
| `u` | EA20 resultado unificado | `<base>/<ambiente>/<ciclo>/<cd_eleicao>/dados/<uf>` |
| `ab` | EA14/EA15 acompanhamento | `<base>/<ambiente>/<ciclo>/<cd_eleicao>/dados/<uf>` |
| `cm` | EA12 config municípios | `<base>/<ambiente>/<ciclo>/<cd_eleicao>/config` |
| `e` | EA10 eleitos | `<base>/<ambiente>/<ciclo>/<cd_eleicao>/dados/<uf>` |
| `cs` | EA16 config seções | `<base>/<ambiente>/<ciclo>/arquivo-urna/<cd_pleito>/config/<uf>` |
| `aux` | EA18 auxiliar de seção | `<base>/<ambiente>/<ciclo>/arquivo-urna/<cd_pleito>/dados/<uf>/<municipio>/<zona>/<secao>` |
| `ft` | fotos | `<base>/<ambiente>/<ciclo>/<cd_eleicao>/fotos/<uf>` |

Config de eleições (raiz de descoberta): `<base>/<ambiente>/comum/config/ele-c.json`

## 4. Nomes de arquivo

Eleição com 6 dígitos (zero à esquerda), cargo com 4, município com **5**.

| Alvo | Padrão | Exemplo verificado (HTTP 200) |
|---|---|---|
| Unificado BR/UF | `{uf}-c{cargo:04}-e{eleicao:06}-u.json` | `br-c0001-e006257-u.json` |
| Unificado município | `{uf}{mun:05}-c{cargo:04}-e{eleicao:06}-u.json` | `ac01120-c0005-e021272-u.json` |
| Acompanhamento | `{uf}-e{eleicao:06}-ab.json` | `br-e006257-ab.json` |
| Config municípios | `mun-e{eleicao:06}-cm.json` | — |
| Eleitos | `{uf}-e{eleicao:06}-e.json` | — |

## 5. Restrições operacionais — LEIA ANTES DE POLAR

- **Rate limit: 100 requisições por IP por segundo.** Exceder → bloqueio de 10 min.
  **Nova tentativa durante o bloqueio reinicia o contador.**
- **Múltiplos HTTP 404 provocam bloqueio temporário de IP.** Confirmado: o 2º turno
  (`br-c0001-e006258-u.json`) retorna **404, não um 200 vazio**. Polar o 2º turno antes
  de 25/10 com intervalo curto é o caminho mais rápido para perder o IP exatamente
  quando os dados começarem a sair. Backoff exponencial obrigatório.
- **ETag e Last-Modified são suportados** pela CDN → GET condicional retorna 304.
  **Mas requisições 304 também contam para o rate limit.**
- **Não existem arquivos de índice.** Não há como descobrir o que mudou; o conjunto
  de arquivos a polar precisa ser enumerado explicitamente.
- `idg` é único **por arquivo gerado**, não por carga. Arquivos distintos da mesma
  carga têm `idg` distintos → **não serve para agrupar um "snapshot global"**.
  Consequência: não existe instantâneo atômico do país; cada arquivo evolui sozinho.
- EA10 (eleitos) só é gerado após a primeira totalização final de UF; antes disso
  retorna 404. **Não há EA10 para Presidente** — usar EA20 de abrangência `br`.
- Município no nome do arquivo deve ter 5 dígitos com zeros à esquerda.
- Portal `www.tse.jus.br` tem WAF e bloqueia curl/httpx (403). A CDN
  `resultados.tse.jus.br` **não** — é feita para consumo programático.

## 6. Esquema EA20 (verificado contra `br-c0001-e006257-u.json`)

Todos os valores são **strings**. Percentuais usam **vírgula decimal** (`"95,23"`),
inclusive as variantes de alta precisão (`"95,230487189"`). Contagens são strings de
inteiro. Converter com `Decimal`, nunca `float`.

| Campo | Significado |
|---|---|
| `ele`, `t`, `f` | eleição, turno, flag de ambiente |
| `tpabr`, `cdabr` | tipo e código da abrangência (`br`, `uf`, `mu`) |
| `dg` + `hg` | data/hora de **geração do arquivo** |
| `dt` + `ht` | data/hora da **totalização** ← **timestamp autoritativo para análise temporal** |
| `idg` | id da geração do arquivo |
| `and` | `"f"` quando totalização final na abrangência |
| `tf` | totalização final |
| `s.*` | seções: `ts` total, `st` totalizadas, `pst` %, `snt` não totalizadas, `si`/`sni` instaladas/não instaladas |
| `e.*` | eleitorado: `te` total, `c` comparecimento, `pc` %, `a` abstenção, `pa` % |
| `v.*` | votos: `tv` total, `vvc` válidos, `vb` brancos, `tvn` nulos, `vn` nulos, `vnt` nulos técnicos, `van` anulados |
| `carg[]` | cargos → `agr[]` (agremiações) → `par[]` (partidos) → `cand[]` |
| `cand[]` | `n` número, `nm` nome, `sqcand`, `vap` votos, `pvap` %, `st` situação, `e` eleito (`s`/`n`) |

**Hierarquia dos candidatos: `carg[] → agr[] → par[] → cand[]`** (quatro níveis).

O TSE já fornece os percentuais. Exibir `pvap` como **dado oficial**; qualquer
percentual recalculado por nós é **cálculo derivado** (§17 da especificação).

### Conferência de integridade (1º turno, Presidente, BR)

```
v.vvc (votos válidos)      119.300.788
soma de vap dos candidatos 119.300.788
diferença                            0
s.pst                           100,00
and                                  f
```

## 7. Assinatura digital

O TSE publica "Manual de verificação dos arquivos jws" — os arquivos têm assinatura
JWS verificável. Isso permite provar criptograficamente que o payload preservado é o
original do TSE, o que é mais forte que o hash próprio exigido pelo CLAUDE.md.
**Pendente de implementação** (ver `docs/adr/`).

## 8. Aspecto legal

FAQ oficial: **não é necessário cadastro, autorização ou convênio** para divulgar
resultados. Os dados são públicos. Não é obrigatório divulgar todas as UFs e cargos.
Observar a Resolução nº 23.751/2026, arts. 264–269.
