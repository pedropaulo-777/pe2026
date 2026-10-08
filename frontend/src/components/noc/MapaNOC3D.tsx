"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import * as d3 from "d3";
import type { ResumoUf } from "@/lib/api";
import { inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import type { Geo } from "../mapa-tipos";
import { margemPercentual, MARGEM_MAX } from "../mapa-tipos";

const LARGURA = 10;
const ALTURA_MAPA = 10;
/** Espessura constante das placas. A altura não codifica dado nenhum. */
const ESPESSURA = 0.22;
/**
 * Intensidade da curvatura.
 *
 * O deslocamento e proporcional ao quadrado da distancia ao centro, entao
 * cresce rapido: num mapa de 10 unidades, 0.055 empurra as bordas quase 2,8
 * unidades e o conjunto vira uma tigela. 0.012 da a leve insinuacao de globo
 * que se quer aqui.
 */
const CURVATURA = 0.012;

type Forma = {
  sigla: string;
  nome: string;
  geometria: THREE.ExtrudeGeometry;
  centro: [number, number, number];
};

/**
 * Converte a malha em placas extrudadas e abauladas.
 *
 * A curvatura é aplicada deslocando os vértices em Z em função da distância ao
 * centro, depois da extrusão. Fica com cara de superfície de globo sem precisar
 * de esfera de verdade, e sem distorcer o contorno dos estados.
 *
 * Roda uma vez por malha. Dado novo altera apenas a cor do material.
 */
function construirFormas(geo: Geo): Forma[] {
  const projecao = d3.geoMercator().fitSize([LARGURA, ALTURA_MAPA], geo as never);
  const formas: Forma[] = [];

  for (const feature of geo.features) {
    const g = feature.geometry as {
      type: string;
      coordinates: number[][][] | number[][][][];
    };
    const poligonos: number[][][][] =
      g.type === "Polygon"
        ? [g.coordinates as number[][][]]
        : (g.coordinates as number[][][][]);

    const shapes: THREE.Shape[] = [];
    for (const poligono of poligonos) {
      poligono.forEach((anel, i) => {
        const pts = anel
          .map(([lon, lat]) => projecao([lon, lat]))
          .filter((p): p is [number, number] => p !== null)
          .map(([x, y]) => new THREE.Vector2(x - LARGURA / 2, -(y - ALTURA_MAPA / 2)));
        if (pts.length < 3) return;
        if (i === 0) shapes.push(new THREE.Shape(pts));
        else if (shapes.length) shapes[shapes.length - 1].holes.push(new THREE.Path(pts));
      });
    }
    if (!shapes.length) continue;

    const geometria = new THREE.ExtrudeGeometry(shapes, {
      depth: ESPESSURA,
      bevelEnabled: false,
    });

    // Abaulamento: afasta o centro do observador menos que as bordas.
    const pos = geometria.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      pos.setZ(i, pos.getZ(i) - (x * x + y * y) * CURVATURA);
    }
    pos.needsUpdate = true;
    geometria.computeVertexNormals();
    geometria.computeBoundingBox();

    const b = geometria.boundingBox!;
    formas.push({
      sigla: feature.properties.sigla,
      nome: feature.properties.nome,
      geometria,
      centro: [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.max.z],
    });
  }
  return formas;
}

/** Posição de repouso da câmera. O mapa sempre volta para cá. */
const CAMERA_REPOUSO = new THREE.Vector3(0, -10.5, 7.2);
const ALVO_REPOUSO = new THREE.Vector3(0, 0, 0);

/**
 * Controles que devolvem a câmera ao enquadramento central.
 *
 * O usuário pode girar e aproximar à vontade; ao soltar, a câmera volta
 * suavemente à posição de repouso. Num painel de monitoramento isso importa:
 * ninguém deve encontrar o mapa numa orientação arbitrária deixada pela última
 * pessoa que mexeu nele.
 */
function RetornoAoCentro() {
  const controles = useRef<React.ComponentRef<typeof OrbitControls> | null>(null);
  const arrastando = useRef(false);
  const camera = useThree((e) => e.camera);

  useFrame((_, delta) => {
    const c = controles.current;
    if (!c || arrastando.current) return;

    const k = 1 - Math.pow(0.0015, delta);
    camera.position.lerp(CAMERA_REPOUSO, k);
    c.target.lerp(ALVO_REPOUSO, k);
    c.update();
  });

  return (
    <OrbitControls
      ref={controles}
      enablePan={false}
      minDistance={8}
      maxDistance={22}
      minPolarAngle={0.1}
      maxPolarAngle={Math.PI / 2.05}
      enableDamping
      dampingFactor={0.1}
      onStart={() => {
        arrastando.current = true;
      }}
      onEnd={() => {
        arrastando.current = false;
      }}
    />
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
  onSelecionar: (s: string) => void;
}) {
  const [sobre, setSobre] = useState<string | null>(null);
  const destacada = sobre ?? selecionada;
  const resumo = destacada ? ufs.get(destacada) : null;
  const forma = formas.find((f) => f.sigla === destacada);

  return (
    <>
      <ambientLight intensity={1.1} />
      <directionalLight position={[4, -6, 12]} intensity={1.7} />
      <directionalLight position={[-7, 5, 7]} intensity={0.55} color="#6fdcff" />

      {formas.map((f) => {
        const u = ufs.get(f.sigla);
        const c = corCandidato(u?.lider_numero);
        const t = Math.min(margemPercentual(u), MARGEM_MAX) / MARGEM_MAX;
        const cor = u?.lider_numero
          ? d3.interpolateRgb(c.fraca, c.forte)(0.35 + t * 0.65)
          : "#12241a";
        const ativo = destacada === f.sigla;
        return (
          <mesh
            key={f.sigla}
            geometry={f.geometria}
            onPointerOver={(e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              setSobre(f.sigla);
            }}
            onPointerOut={() => setSobre(null)}
            onClick={(e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation();
              onSelecionar(f.sigla);
            }}
          >
            <meshStandardMaterial
              color={cor}
              emissive={ativo ? "#ffdf00" : cor}
              emissiveIntensity={ativo ? 0.5 : 0.12}
              roughness={0.42}
              metalness={0.15}
            />
          </mesh>
        );
      })}

      {forma && resumo && (
        <Html position={forma.centro} center distanceFactor={13} zIndexRange={[20, 0]}>
          <div className="pointer-events-none w-[180px] -translate-y-10 border border-[var(--azul)] bg-black/95 p-1.5 text-[10px] shadow-[0_0_16px_rgba(34,184,230,.4)]">
            <div className="flex items-baseline justify-between">
              <strong className="font-mono text-[var(--amarelo)]">
                {resumo.uf.toUpperCase()}
              </strong>
              <span className="text-[var(--texto-fraco)]">
                {percentual(resumo.percentual_totalizado)}
              </span>
            </div>
            <p
              className="truncate font-semibold"
              style={{ color: corCandidato(resumo.lider_numero).forte }}
            >
              {nomeExibicao(resumo.lider_numero ?? "", resumo.lider_nome ?? "")}
            </p>
            <p className="font-mono text-[var(--texto)]">
              {inteiro(resumo.lider_votos)} · {percentual(resumo.lider_percentual)}
            </p>
          </div>
        </Html>
      )}

      <RetornoAoCentro />
    </>
  );
}

export function MapaNOC3D({
  geo,
  ufs,
  selecionada,
  onSelecionar,
}: {
  geo: Geo;
  ufs: Map<string, ResumoUf>;
  selecionada: string | null;
  onSelecionar: (s: string) => void;
}) {
  const formas = useMemo(() => construirFormas(geo), [geo]);
  useEffect(() => () => formas.forEach((f) => f.geometria.dispose()), [formas]);

  // O Canvas do R3F não resolve altura dentro de um contêiner flex sem altura
  // definida: ele cai para um valor mínimo. Ancorar em `absolute inset-0`
  // dentro do corpo `relative` da moldura garante as dimensões reais.
  return (
    <div className="absolute inset-0">
      <Canvas
        camera={{ position: [0, -10.5, 7.2], fov: 42, up: [0, 0, 1] }}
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
