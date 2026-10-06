"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import * as d3 from "d3";
import type { ResumoUf } from "@/lib/api";
import { corDoCandidato, inteiro, percentual } from "@/lib/format";
import { margemPercentual, MARGEM_MAX, type Geo } from "./mapa-tipos";

type Forma = {
  sigla: string;
  nome: string;
  geometria: THREE.ExtrudeGeometry;
  centro: [number, number];
};

/** Extensão do mapa no espaço 3D. A projeção é ajustada a esta caixa. */
const LARGURA = 10;
const ALTURA_MAPA = 10;
/** Altura máxima de um estado, em unidades de cena, na margem máxima. */
const ALTURA_MAX = 2.2;

/**
 * Converte a malha em geometrias extrudadas.
 *
 * Roda **uma vez por malha** e nunca em resposta a dado novo: o CLAUDE.md pede
 * explicitamente que a geometria não seja reconstruída a cada atualização. A
 * extrusão sai com profundidade 1, e a altura real de cada estado vem de
 * `scale.y` no mesh — escala é transformação, não geometria nova.
 */
function construirFormas(geo: Geo): Forma[] {
  const projecao = d3
    .geoMercator()
    .fitSize([LARGURA, ALTURA_MAPA], geo as never);

  const formas: Forma[] = [];

  for (const feature of geo.features) {
    const g = feature.geometry as { type: string; coordinates: number[][][] | number[][][][] };
    const poligonos: number[][][][] =
      g.type === "Polygon"
        ? [g.coordinates as number[][][]]
        : (g.coordinates as number[][][][]);

    const shapes: THREE.Shape[] = [];

    for (const poligono of poligonos) {
      poligono.forEach((anel, indice) => {
        const pontos = anel
          .map(([lon, lat]) => projecao([lon, lat]))
          .filter((p): p is [number, number] => p !== null)
          // Centraliza na origem e inverte Y: a projeção cresce para baixo.
          .map(([x, y]) => new THREE.Vector2(x - LARGURA / 2, -(y - ALTURA_MAPA / 2)));

        if (pontos.length < 3) return;

        if (indice === 0) {
          shapes.push(new THREE.Shape(pontos));
        } else if (shapes.length > 0) {
          // Anéis seguintes do mesmo polígono são buracos (ex.: enclaves).
          shapes[shapes.length - 1].holes.push(new THREE.Path(pontos));
        }
      });
    }

    if (shapes.length === 0) continue;

    const geometria = new THREE.ExtrudeGeometry(shapes, {
      depth: 1,
      bevelEnabled: false,
    });
    geometria.computeVertexNormals();

    geometria.computeBoundingBox();
    const caixa = geometria.boundingBox!;

    formas.push({
      sigla: feature.properties.sigla,
      nome: feature.properties.nome,
      geometria,
      centro: [(caixa.min.x + caixa.max.x) / 2, (caixa.min.y + caixa.max.y) / 2],
    });
  }

  return formas;
}

function Estado({
  forma,
  cor,
  altura,
  selecionado,
  onSelecionar,
  onSobre,
}: {
  forma: Forma;
  cor: string;
  altura: number;
  selecionado: boolean;
  onSelecionar: (sigla: string) => void;
  onSobre: (sigla: string | null) => void;
}) {
  const mesh = useRef<THREE.Mesh>(null);
  const alvo = useRef(altura);
  alvo.current = altura;

  // A altura cresce suavemente quando chega dado novo. Só a escala muda;
  // a geometria permanece a mesma instância.
  useFrame((_, delta) => {
    const m = mesh.current;
    if (!m) return;
    m.scale.z += (alvo.current - m.scale.z) * Math.min(1, delta * 6);
  });

  return (
    <mesh
      ref={mesh}
      geometry={forma.geometria}
      scale={[1, 1, altura]}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onSobre(forma.sigla);
      }}
      onPointerOut={() => onSobre(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onSelecionar(forma.sigla);
      }}
    >
      <meshStandardMaterial
        color={cor}
        emissive={selecionado ? "#e2e8f0" : "#000000"}
        emissiveIntensity={selecionado ? 0.22 : 0}
        roughness={0.72}
        metalness={0.05}
      />
    </mesh>
  );
}

function Cena({
  formas,
  ufs,
  selecionada,
  onSelecionar,
}: {
  formas: Forma[];
  ufs: Map<string, ResumoUf>;
  selecionada: string | null;
  onSelecionar: (sigla: string) => void;
}) {
  const [sobre, setSobre] = useState<string | null>(null);

  const numeros = useMemo(
    () =>
      [...new Set([...ufs.values()].map((u) => u.lider_numero).filter(Boolean))] as string[],
    [ufs],
  );

  const realcada = sobre ?? selecionada;
  const destacado = realcada ? ufs.get(realcada) : undefined;
  const formaDestacada = formas.find((f) => f.sigla === realcada);

  return (
    <>
      <ambientLight intensity={0.85} />
      <directionalLight position={[6, -8, 12]} intensity={1.5} />
      <directionalLight position={[-8, 6, 6]} intensity={0.5} />

      {/* Sem rotacao: as formas ja estao no plano XY e a extrusao sobe em +Z.
          A camera define a inclinacao, com up em Z. Girar o grupo aqui
          tambem produzia tilt duplo e deitava o mapa. */}
      <group>
        {formas.map((forma) => {
          const u = ufs.get(forma.sigla);
          const cor = u?.lider_numero
            ? corDoCandidato(u.lider_numero, numeros)
            : "#334155";
          const altura =
            0.12 + (Math.min(margemPercentual(u), MARGEM_MAX) / MARGEM_MAX) * ALTURA_MAX;
          return (
            <Estado
              key={forma.sigla}
              forma={forma}
              cor={cor}
              altura={altura}
              selecionado={selecionada === forma.sigla}
              onSelecionar={onSelecionar}
              onSobre={setSobre}
            />
          );
        })}

        {formaDestacada && destacado && (
          <Html
            position={[formaDestacada.centro[0], formaDestacada.centro[1], 3.2]}
            center
            distanceFactor={14}
            zIndexRange={[10, 0]}
          >
            <div className="pointer-events-none whitespace-nowrap rounded border border-slate-700 bg-slate-950/95 px-2 py-1 text-[11px] leading-tight text-slate-200 shadow-lg">
              <strong className="font-mono">{destacado.uf.toUpperCase()}</strong>{" "}
              · {percentual(destacado.percentual_totalizado)} totalizado
              <br />
              <span className="text-slate-400">
                {destacado.lider_nome} ({destacado.lider_partido})
              </span>
              <br />
              <span className="font-mono text-slate-400">
                {inteiro(destacado.lider_votos)} ·{" "}
                {percentual(destacado.lider_percentual)}
              </span>
            </div>
          </Html>
        )}
      </group>

      <OrbitControls
        enablePan={false}
        minDistance={8}
        maxDistance={26}
        minPolarAngle={0.15}
        maxPolarAngle={Math.PI / 2.1}
        enableDamping
        dampingFactor={0.08}
      />
    </>
  );
}

export function MapaBrasil3D({
  geo,
  ufs,
  selecionada,
  onSelecionar,
}: {
  geo: Geo;
  ufs: Map<string, ResumoUf>;
  selecionada: string | null;
  onSelecionar: (sigla: string) => void;
}) {
  // Depende só da malha. Dado novo nunca reconstrói geometria.
  const formas = useMemo(() => construirFormas(geo), [geo]);

  // As geometrias vivem fora do React e não são liberadas sozinhas.
  useEffect(() => () => formas.forEach((f) => f.geometria.dispose()), [formas]);

  if (formas.length === 0) {
    return (
      <p className="py-32 text-center text-sm text-slate-600">
        Malha territorial sem geometria utilizável.
      </p>
    );
  }

  return (
    <div className="h-[440px] w-full overflow-hidden rounded bg-slate-950/60">
      <Canvas
        camera={{ position: [0, -13, 8.5], fov: 40, up: [0, 0, 1] }}
        dpr={[1, 2]}
      >
        <Cena
          formas={formas}
          ufs={ufs}
          selecionada={selecionada}
          onSelecionar={onSelecionar}
        />
      </Canvas>
    </div>
  );
}
