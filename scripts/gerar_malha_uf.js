/**
 * Gera a malha das UFs usada pelo mapa, a partir das APIs oficiais do IBGE.
 *
 * Duas coisas importam aqui:
 *
 * 1. O codigo IBGE de cada feature e trocado pela sigla da UF, consultando a
 *    API de localidades. Sem isso nao da para casar geometria com resultado.
 *
 * 2. Os aneis sao reorientados para a convencao do d3-geo: anel externo
 *    HORARIO, buracos anti-horarios. Atencao: isso e o oposto do RFC 7946,
 *    que o IBGE segue. O d3-geo recorta na esfera e, com a orientacao do
 *    RFC, desenha o COMPLEMENTO do poligono -- o mapa inteiro vira um
 *    retangulo preenchido. Foi exatamente o que aconteceu aqui.
 *
 * Uso: node scripts/gerar_malha_uf.js <malha.json> <estados.json> <saida.json>
 */
const fs = require("fs");

/** Area com sinal pela formula do shoelace. Positiva = anti-horario. */
function areaComSinal(anel) {
  let soma = 0;
  for (let i = 0, n = anel.length; i < n; i++) {
    const [x1, y1] = anel[i];
    const [x2, y2] = anel[(i + 1) % n];
    soma += x1 * y2 - x2 * y1;
  }
  return soma / 2;
}

function orientar(anel, queroAntiHorario) {
  const antiHorario = areaComSinal(anel) > 0;
  return antiHorario === queroAntiHorario ? anel : [...anel].reverse();
}

/** Primeiro anel e o externo; os demais sao buracos. */
function corrigirPoligono(poligono) {
  // d3-geo: externo horario (false), buracos anti-horarios (true).
  return poligono.map((anel, i) => orientar(anel, i !== 0));
}

function corrigirGeometria(g) {
  if (g.type === "Polygon") return { ...g, coordinates: corrigirPoligono(g.coordinates) };
  if (g.type === "MultiPolygon")
    return { ...g, coordinates: g.coordinates.map(corrigirPoligono) };
  return g;
}

const [malhaPath, estadosPath, saidaPath] = process.argv.slice(2);
const malha = JSON.parse(fs.readFileSync(malhaPath, "utf8"));
const estados = JSON.parse(fs.readFileSync(estadosPath, "utf8"));
const porCodigo = new Map(estados.map((e) => [String(e.id), e]));

let invertidos = 0;
const features = malha.features.map((f) => {
  const codigo = String(f.properties.codarea);
  const uf = porCodigo.get(codigo);
  if (!uf) throw new Error(`codigo IBGE sem sigla: ${codigo}`);

  const antes = JSON.stringify(f.geometry.coordinates);
  const geometry = corrigirGeometria(f.geometry);
  if (JSON.stringify(geometry.coordinates) !== antes) invertidos++;

  return {
    type: "Feature",
    properties: {
      codigo_ibge: codigo,
      sigla: uf.sigla,
      nome: uf.nome,
      regiao: uf.regiao.sigla,
    },
    geometry,
  };
});

fs.writeFileSync(saidaPath, JSON.stringify({ type: "FeatureCollection", features }));
console.log(`  features      : ${features.length}`);
console.log(`  reorientadas  : ${invertidos}`);
console.log(`  tamanho       : ${Math.round(fs.statSync(saidaPath).size / 1024)} KB`);
