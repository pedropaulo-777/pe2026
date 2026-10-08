"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import {
  AccumulativeShadows,
  Environment,
  Html,
  OrbitControls,
  RandomizedLight,
} from "@react-three/drei";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import * as THREE from "three";
import * as d3 from "d3";
import type { ResumoUf } from "@/lib/api";
import { inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import type { Geo } from "../mapa-tipos";
import { margemPercentual, MARGEM_MAX } from "../mapa-tipos";

const LARGURA = 10;
const ALTURA_MAPA = 10;
/** Espessura constante das placas. A altura nao codifica dado nenhum. */
const ESPESSURA = 0.26;
/**
 * Intensidade da curvatura.
 *
 * O deslocamento e proporcional ao quadrado da distancia ao centro, entao
 * cresce rapido: num mapa de 10 unidades, 0.055 empurra as bordas quase 2,8
 * unidades e o conjunto vira uma tigela. 0.012 da a leve insinuacao de globo
 * que se quer aqui.
 */
const CURVATURA = 0.012;

/** Posicao de repouso: quase de frente, com inclinacao discreta. */
const CAMERA_REPOUSO = new THREE.Vector3(0, -5.2, 16.2);
const ALVO_REPOUSO = new THREE.Vector3(0, 0, 0);

type Forma = {
  sigla: string;
  nome: string;
  geometria: THREE.ExtrudeGeometry;
  centro: [number, number, number];
};

/**
 * Converte a malha em placas extrudadas e abauladas.
 *
 * O chanfro na extrusao e o que separa um bloco achatado de uma peca com
 * volume: ele cria a aresta que capta a luz e devolve o brilho nas bordas.
 * Sem ele, por melhor que seja a iluminacao, o resultado parece recortado em
 * papel.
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
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.028,
      bevelSegments: 3,
      curveSegments: 6,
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

/**
 * Controles que devolvem a camera ao enquadramento central.
 *
 * O usuario gira e aproxima a vontade; ao soltar, a camera volta suavemente a
 * posicao de repouso. Num painel de monitoramento isso importa: ninguem deve
 * encontrar o mapa numa orientacao arbitraria deixada por quem mexeu antes.
 */
function RetornoAoCentro() {
  const controles = useRef<React.ComponentRef<typeof OrbitControls> | null>(null);
  const arrastando = useRef(false);
  const camera = useThree((e) => e.camera);

  useFrame((_, delta) => {
    const c = controles.current;
    if (!c || arrastando.current) return;
    const k = 1 - Math.pow(0.002, delta);
    camera.position.lerp(CAMERA_REPOUSO, k);
    c.target.lerp(ALVO_REPOUSO, k);
    c.update();
  });

  return (
    <OrbitControls
      ref={controles}
      enablePan={false}
      minDistance={10}
      maxDistance={28}
      minPolarAngle={0.05}
      maxPolarAngle={Math.PI / 2.1}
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

function Estado({
  forma,
  cor,
  ativo,
  onSobre,
  onSair,
  onSelecionar,
}: {
  forma: Forma;
  cor: string;
  ativo: boolean;
  onSobre: () => void;
  onSair: () => void;
  onSelecionar: () => void;
}) {
  const mesh = useRef<THREE.Mesh>(null);

  // Estado sob o cursor sobe um pouco: resposta tatil sem mexer na geometria.
  useFrame((_, delta) => {
    const m = mesh.current;
    if (!m) return;
    const alvo = ativo ? 0.28 : 0;
    m.position.z += (alvo - m.position.z) * Math.min(1, delta * 9);
  });

  return (
    <mesh
      ref={mesh}
      geometry={forma.geometria}
      castShadow
      receiveShadow
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onSobre();
      }}
      onPointerOut={onSair}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onSelecionar();
      }}
    >
      <meshPhysicalMaterial
        color={cor}
        roughness={0.34}
        metalness={0.22}
        clearcoat={0.85}
        clearcoatRoughness={0.25}
        reflectivity={0.6}
        emissive={ativo ? "#ffdf00" : cor}
        emissiveIntensity={ativo ? 0.45 : 0.06}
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
  onSelecionar: (s: string) => void;
}) {
  const [sobre, setSobre] = useState<string | null>(null);
  const destacada = sobre ?? selecionada;
  const resumo = destacada ? ufs.get(destacada) : null;
  const forma = formas.find((f) => f.sigla === destacada);

  return (
    <>
      {/* Iluminacao de estudio: a maior parte da qualidade vem daqui, nao do
          numero de poligonos. */}
      <Environment preset="city" environmentIntensity={0.55} />
      <ambientLight intensity={0.35} />
      <directionalLight
        position={[5, -7, 13]}
        intensity={2.1}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0005}
      />
      <directionalLight position={[-8, 6, 8]} intensity={0.6} color="#6fdcff" />
      <pointLight position={[0, 0, 9]} intensity={28} distance={26} color="#22b8e6" />

      <AccumulativeShadows
        temporal
        frames={48}
        alphaTest={0.82}
        opacity={0.5}
        scale={26}
        position={[0, 0, -1.4]}
        rotation={[0, 0, 0]}
      >
        <RandomizedLight amount={6} radius={7} intensity={1.1} position={[4, -5, 10]} />
      </AccumulativeShadows>

      {formas.map((f) => {
        const u = ufs.get(f.sigla);
        const c = corCandidato(u?.lider_numero);
        const t = Math.min(margemPercentual(u), MARGEM_MAX) / MARGEM_MAX;
        const cor = u?.lider_numero
          ? d3.interpolateRgb(c.fraca, c.forte)(0.35 + t * 0.65)
          : "#0f2630";
        return (
          <Estado
            key={f.sigla}
            forma={f}
            cor={cor}
            ativo={destacada === f.sigla}
            onSobre={() => setSobre(f.sigla)}
            onSair={() => setSobre(null)}
            onSelecionar={() => onSelecionar(f.sigla)}
          />
        );
      })}

      {forma && resumo && (
        <Html position={forma.centro} center distanceFactor={13} zIndexRange={[20, 0]}>
          <div className="pointer-events-none w-[190px] -translate-y-12 rounded-sm border border-[var(--azul)] bg-[var(--cartao)]/96 p-2 text-[10px] shadow-[0_0_22px_rgba(34,184,230,.45)]">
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

      {/* Bloom discreto: realca as bordas iluminadas sem lavar as cores dos
          candidatos, que precisam continuar distinguiveis. */}
      <EffectComposer enableNormalPass={false}>
        <Bloom
          intensity={0.52}
          luminanceThreshold={0.42}
          luminanceSmoothing={0.3}
          mipmapBlur
        />
        <Vignette offset={0.32} darkness={0.62} />
      </EffectComposer>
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

  // O Canvas do R3F nao resolve altura dentro de um container flex sem altura
  // definida: ancorar em `absolute inset-0` garante as dimensoes reais.
  return (
    <div className="absolute inset-0">
      <Canvas
        shadows
        dpr={[1, 2]}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
        camera={{
          position: CAMERA_REPOUSO.toArray(),
          fov: 38,
          up: [0, 0, 1],
          near: 0.1,
          far: 100,
        }}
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
