"use client";

import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Text } from "@react-three/drei";
import * as THREE from "three";

import type { BlocoAnalise, EventoAnalise } from "@/lib/api";
import { horario } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";
import { STATUS } from "@/components/noc/FlagsDeAnalise";

/**
 * Relevo dos lotes: três grandezas reais, num espaço de três eixos.
 *
 * ## Por que 3D aqui, e por que isso não é enfeite
 *
 * A regra do projeto é que 3D seja complementar e que sempre haja alternativa
 * 2D — e há: o gráfico de composição ao lado mostra duas das três grandezas.
 * O que o 2D não mostra é a TERCEIRA: o tamanho do lote.
 *
 * E o tamanho muda a leitura inteira. Um lote com composição muito fora da
 * nuvem importa de um jeito se tem mil votos e de outro se tem um milhão; no
 * gráfico de linha os dois são o mesmo pico. Aqui a altura da barra é o
 * tamanho, então um pico estreito e baixo se distingue de um pico largo e
 * alto sem precisar passar o ponteiro em cada um.
 *
 * Os eixos:
 *
 * - **X** — tempo, da esquerda para a direita, como em qualquer série.
 * - **Z** — fatia do candidato que lidera o lote, do fundo para a frente.
 * - **Y** — votos do lote. É a altura, porque altura é a grandeza que o olho
 *   compara melhor numa cena em perspectiva.
 *
 * A cor segue o candidato que levou o lote, e é a MESMA do resto do painel:
 * cor é identidade e não muda de significado entre telas. Lote com achado
 * ganha anel âmbar e barra mais clara — a mesma dupla cor/forma do 2D.
 */
export function RelevoDosLotes({
  blocos,
  eventos,
  numeros,
}: {
  blocos: BlocoAnalise[];
  eventos: EventoAnalise[];
  numeros: string[];
}) {
  const [sob, setSob] = useState<number | null>(null);

  const comAchado = useMemo(() => {
    const m = new Map<number, EventoAnalise>();
    for (const e of eventos) {
      if (e.classe === "NORMAL") continue;
      const atual = m.get(e.snapshot_id);
      if (!atual || e.score > atual.score) m.set(e.snapshot_id, e);
    }
    return m;
  }, [eventos]);

  const barras = useMemo(() => {
    if (blocos.length === 0) return [];
    const maxVotos = Math.max(...blocos.map((b) => b.votos), 1);
    const fracoes = blocos.flatMap((b) =>
      numeros.map((n) => b.fracao_por_candidato[n] ?? 0),
    );
    const lo = Math.min(...fracoes, 0.3);
    const hi = Math.max(...fracoes, 0.7);
    const faixa = Math.max(hi - lo, 0.05);

    return blocos.map((b, i) => {
      const lider =
        numeros.reduce(
          (melhor, n) =>
            (b.fracao_por_candidato[n] ?? 0) > (b.fracao_por_candidato[melhor] ?? 0)
              ? n
              : melhor,
          numeros[0] ?? "",
        ) || "";
      const fracao = b.fracao_por_candidato[lider] ?? 0;
      return {
        bloco: b,
        i,
        x: (i / Math.max(blocos.length - 1, 1)) * 36 - 18,
        z: ((fracao - lo) / faixa) * 10 - 5,
        altura: Math.max(0.12, (b.votos / maxVotos) * 7),
        cor: corCandidato(lider).forte,
        lider,
        achado: comAchado.get(b.snapshot_id) ?? null,
      };
    });
  }, [blocos, numeros, comAchado]);

  const atual = sob != null ? barras[sob] : null;

  return (
    <div className="relative h-full w-full">
      <Canvas
        camera={{ position: [0, 14, 26], fov: 42 }}
        dpr={[1, 2]}
        gl={{ antialias: true }}
      >
        <color attach="background" args={["#03080c"]} />
        <ambientLight intensity={0.75} />
        <directionalLight position={[12, 20, 10]} intensity={1.1} />
        <directionalLight position={[-14, 8, -8]} intensity={0.35} color="#58a6ff" />

        <Grade />

        {barras.map((b) => (
          <Barra
            key={b.bloco.snapshot_id}
            x={b.x}
            z={b.z}
            altura={b.altura}
            cor={b.cor}
            achado={!!b.achado}
            destacada={sob === b.i}
            aoEntrar={() => setSob(b.i)}
            aoSair={() => setSob((s) => (s === b.i ? null : s))}
          />
        ))}

        <Rotulo texto="TEMPO →" posicao={[0, -0.6, 6.4]} />
        <Rotulo texto="FATIA DO LÍDER NO LOTE →" posicao={[-20.5, -0.6, 0]} rotacao={Math.PI / 2} />
        <Rotulo texto="↑ VOTOS DO LOTE" posicao={[-19.4, 4, -5.6]} />

        <OrbitControls
          enablePan={false}
          minDistance={14}
          maxDistance={48}
          maxPolarAngle={Math.PI / 2.08}
          autoRotate={sob == null}
          autoRotateSpeed={0.35}
        />
      </Canvas>

      {/* Leitura do bloco sob o ponteiro. Em HTML e não no canvas: texto em
          cena 3D fica ilegível em perspectiva, e esta é a informação. */}
      {atual ? (
        <div
          className="pointer-events-none absolute left-3 top-3 rounded-sm px-3 py-2"
          style={{
            background: "rgba(3,8,12,.95)",
            border: `1px solid ${atual.achado ? STATUS[atual.achado.classe].cor : "var(--borda)"}`,
          }}
        >
          <p className="font-mono text-[11px] text-[var(--texto-fraco)]">
            lote de {horario(atual.bloco.fim)}
          </p>
          <p className="font-mono text-[13px] font-bold text-[var(--texto)]">
            {atual.bloco.votos.toLocaleString("pt-BR")} votos
          </p>
          <p className="font-mono text-[12px]" style={{ color: atual.cor }}>
            {nomeExibicao(atual.lider, atual.lider).split(" ")[0]} levou{" "}
            {((atual.bloco.fracao_por_candidato[atual.lider] ?? 0) * 100)
              .toFixed(2)
              .replace(".", ",")}
            % deste lote
          </p>
          {atual.achado ? (
            <p
              className="mt-1 max-w-[320px] text-[11px] leading-snug"
              style={{ color: STATUS[atual.achado.classe].cor }}
            >
              {atual.achado.classe === "DESVIO_ESTATISTICO" ? "▲" : "◆"}{" "}
              {atual.achado.explicacao}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="pointer-events-none absolute left-3 top-3 text-[11px] text-[var(--texto-fraco)]">
          arraste para girar · role para aproximar · passe o ponteiro num lote
        </p>
      )}
    </div>
  );
}

function Barra({
  x,
  z,
  altura,
  cor,
  achado,
  destacada,
  aoEntrar,
  aoSair,
}: {
  x: number;
  z: number;
  altura: number;
  cor: string;
  achado: boolean;
  destacada: boolean;
  aoEntrar: () => void;
  aoSair: () => void;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const alvo = useRef(0);

  // Cresce ao entrar em cena e ao ser apontada. Interpolado por quadro, e não
  // por transição CSS, porque a geometria vive no canvas.
  useFrame((_, dt) => {
    if (!ref.current) return;
    alvo.current += (1 - alvo.current) * Math.min(1, dt * 3.2);
    const e = destacada ? 1.1 : 1;
    ref.current.scale.set(e, alvo.current * e, e);
    ref.current.position.y = (altura * alvo.current * e) / 2;
  });

  return (
    <group position={[x, 0, z]}>
      <mesh
        ref={ref}
        onPointerOver={(e) => {
          e.stopPropagation();
          aoEntrar();
        }}
        onPointerOut={aoSair}
      >
        <boxGeometry args={[0.34, altura, 0.34]} />
        <meshStandardMaterial
          color={achado ? "#ffd98a" : cor}
          emissive={achado ? STATUS.DESVIO_ESTATISTICO.cor : cor}
          emissiveIntensity={achado ? 0.55 : destacada ? 0.4 : 0.14}
          roughness={0.35}
          metalness={0.1}
        />
      </mesh>
      {/* Anel âmbar no piso: marca o lote com achado mesmo quando a barra
          está atrás de outra. É a mesma dupla cor/forma do gráfico 2D. */}
      {achado && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <ringGeometry args={[0.32, 0.5, 24]} />
          <meshBasicMaterial
            color={STATUS.DESVIO_ESTATISTICO.cor}
            side={THREE.DoubleSide}
            transparent
            opacity={0.9}
          />
        </mesh>
      )}
    </group>
  );
}

/** Piso de referência. Sem ele as barras flutuam e a altura perde escala. */
function Grade() {
  return (
    <>
      <gridHelper args={[40, 20, "#14323f", "#0c1d26"]} position={[0, 0, 0]} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
        <planeGeometry args={[40, 12]} />
        <meshBasicMaterial color="#060f16" />
      </mesh>
    </>
  );
}

function Rotulo({
  texto,
  posicao,
  rotacao = 0,
}: {
  texto: string;
  posicao: [number, number, number];
  rotacao?: number;
}) {
  return (
    <Text
      position={posicao}
      rotation={[0, rotacao, 0]}
      fontSize={0.62}
      color="#8fb8a0"
      anchorX="center"
      anchorY="middle"
    >
      {texto}
    </Text>
  );
}
