/**
 * Baixa as fotos oficiais dos candidatos do TSE para servir localmente.
 *
 * A especificacao (secao 5) proibe que cada navegador consulte o TSE
 * diretamente. As fotos sao baixadas uma vez e servidas pelo nosso proprio
 * servidor, como todo o resto do dado.
 *
 * Padrao confirmado em 06/10/2026:
 *   <base>/<ambiente>/<ciclo>/<cd_eleicao>/fotos/<uf>/<sqcand>.jpeg
 *
 * Uso: node scripts/baixar_fotos.js <eleicao> [destino]
 *   node scripts/baixar_fotos.js 6257 frontend/public/fotos
 */
const fs = require("fs");
const path = require("path");

const BASE = "https://resultados.tse.jus.br/oficial/ele2026";
const API = process.env.PAINEL_API ?? "http://127.0.0.1:3100/api";

async function main() {
  const eleicao = process.argv[2] ?? "6257";
  const destino = process.argv[3] ?? "frontend/public/fotos";

  fs.mkdirSync(destino, { recursive: true });

  const resposta = await fetch(`${API}/oficial/nacional?eleicao=${eleicao}`);
  if (!resposta.ok) {
    console.error(`API respondeu ${resposta.status} para a eleicao ${eleicao}`);
    process.exit(1);
  }
  const dados = await resposta.json();

  const indice = {};
  let baixadas = 0;
  let reaproveitadas = 0;

  for (const cand of dados.candidatos) {
    const sq = cand.sq_candidato;
    if (!sq) continue;

    const arquivo = path.join(destino, `${sq}.jpeg`);
    indice[cand.numero] = {
      sq_candidato: sq,
      nome: cand.nome,
      partido: cand.partido,
      foto: `/fotos/${sq}.jpeg`,
    };

    if (fs.existsSync(arquivo)) {
      reaproveitadas++;
      continue;
    }

    const url = `${BASE}/${eleicao}/fotos/br/${sq}.jpeg`;
    const r = await fetch(url);
    if (!r.ok) {
      console.warn(`  ${cand.numero} ${cand.nome}: HTTP ${r.status}`);
      delete indice[cand.numero].foto;
      continue;
    }
    fs.writeFileSync(arquivo, Buffer.from(await r.arrayBuffer()));
    baixadas++;
    console.log(`  ${cand.numero} ${cand.nome} -> ${sq}.jpeg`);

    // O TSE permite 100 req/s por IP; aqui sao poucas e espacadas de proposito.
    await new Promise((r) => setTimeout(r, 120));
  }

  const indicePath = path.join(destino, "indice.json");
  fs.writeFileSync(indicePath, JSON.stringify(indice, null, 2));

  console.log(`\n  baixadas      : ${baixadas}`);
  console.log(`  ja existentes : ${reaproveitadas}`);
  console.log(`  indice        : ${indicePath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
