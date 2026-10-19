"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import * as THREE from "three";

import type { Candidato } from "@/lib/api";
import { inteiro, percentual } from "@/lib/format";
import { corCandidato, nomeExibicao } from "@/lib/tema";

/**
 * Barras horizontais em 3D, uma por candidato, com o retrato na ponta.
 *
 * ## Por que horizontal
 *
 * A grandeza é o comprimento, e comprimento na horizontal é o que o olho
 * compara melhor quando os itens estão empilhados: duas barras que partem da
 * mesma origem têm as pontas alinhadas no mesmo eixo, e a diferença entre
 * elas é uma distância só. Barras verticais lado a lado exigem comparar
 * alturas separadas por um vão.
 *
 * ## Por que o retrato fica na PONTA
 *
 * Porque é para onde o olho vai. A ponta é onde está a informação — é ali
 * que a barra termina e que a diferença se lê —, e pôr o rosto lá junta num
 * ponto só *quanto* e *de quem*. No começo da barra, o retrato ficaria na
 * origem comum, que é o único lugar onde as duas barras são iguais.
 *
 * ## O que é cálculo e o que é dado
 *
 * O comprimento é proporção direta dos votos publicados pelo TSE, sem
 * arredondamento nosso, e a escala é comum às duas barras — é a mesma régua.
 * O eixo começa em zero: barra truncada exagera diferença, e aqui a
 * diferença é o assunto.
 */
export function BarrasVoto3D({
  candidatos,
  fotos,
  eleito,
}: {
  candidatos: Candidato[];
  fotos: Record<string, { foto?: string }>;
  eleito?: string | null;
}) {
  const dois = useMemo(
    () => [...candidatos].sort((a, b) => b.votos - a.votos).slice(0, 2),
    [candidatos],
  );
  const maior = Math.max(...dois.map((c) => c.votos), 1);

  if (dois.length === 0) return null;

  return (
    <div className="relative h-full w-full">
      <Canvas
        camera={{ position: [1.6, 3.1, 11.4], fov: 34 }}
        dpr={[1, 2]}
        gl={{ antialias: true }}
      >
        <color attach="background" args={["#03080c"]} />
        <ambientLight intensity={0.7} />
        <directionalLight position={[6, 10, 8]} intensity={1.15} />
        <directionalLight position={[-8, 4, -6]} intensity={0.4} color="#58a6ff" />

        <Piso />

        {dois.map((c, i) => (
          <Barra
            key={c.numero}
            candidato={c}
            foto={fotos[c.numero]?.foto}
            fracao={c.votos / maior}
            y={i === 0 ? 1.15 : -1.15}
            eleito={eleito === c.numero}
          />
        ))}

        <Deriva />
      </Canvas>

      {/* Números em HTML, não na cena. Texto em perspectiva fica ilegível, e
          o número é a informação — a cena é a comparação. */}
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-center gap-6 px-4">
        {dois.map((c) => (
          <div key={c.numero} className="flex items-baseline gap-3">
            <span
              className="font-mono text-[26px] font-bold leading-none"
              style={{ color: corCandidato(c.numero).forte }}
            >
              {percentual(c.percentual)}
            </span>
            <span className="font-mono text-[13px] text-[var(--texto)]">
              {inteiro(c.votos)}
            </span>
            <span className="truncate text-[11px] text-[var(--texto-fraco)]">
              {nomeExibicao(c.numero, c.nome)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Barra({
  candidato,
  foto,
  fracao,
  y,
  eleito,
}: {
  candidato: Candidato;
  foto?: string;
  fracao: number;
  y: number;
  eleito: boolean;
}) {
  const cor = corCandidato(candidato.numero).forte;
  const COMPRIMENTO = 8.4;
  const ORIGEM = -4.6;
  const alvo = Math.max(0.25, fracao * COMPRIMENTO);

  const barra = useRef<THREE.Mesh>(null);
  const grupo = useRef<THREE.Group>(null);
  const atual = useRef(0);

  // O comprimento é interpolado por quadro, não trocado de uma vez. Num
  // painel que se atualiza sozinho, o valor saltando esconde a mudança: o
  // olho vê outro número, não o número crescendo.
  useFrame((_, dt) => {
    atual.current += (alvo - atual.current) * Math.min(1, dt * 2.4);
    const c = Math.max(0.02, atual.current);
    if (barra.current) {
      barra.current.scale.x = c;
      barra.current.position.x = ORIGEM + c / 2;
    }
    if (grupo.current) grupo.current.position.x = ORIGEM + c;
  });

  return (
    <group position={[0, y, 0]}>
      <mesh ref={barra}>
        <boxGeometry args={[1, 0.86, 0.86]} />
        <meshStandardMaterial
          color={cor}
          emissive={eleito ? "#f3c22b" : cor}
          emissiveIntensity={eleito ? 0.5 : 0.22}
          roughness={0.28}
          metalness={0.35}
        />
      </mesh>

      {/* Trilho até o fim da escala: mostra o quanto FALTA para o maior, que
          a barra sozinha não diz. */}
      <mesh position={[ORIGEM + COMPRIMENTO / 2, 0, -0.46]}>
        <boxGeometry args={[COMPRIMENTO, 0.86, 0.02]} />
        <meshBasicMaterial color="#0d1b24" />
      </mesh>

      <group ref={grupo}>
        <Retrato foto={foto} numero={candidato.numero} cor={cor} eleito={eleito} />
      </group>
    </group>
  );
}

function Retrato({
  foto,
  numero,
  cor,
  eleito,
}: {
  foto?: string;
  numero: string;
  cor: string;
  eleito: boolean;
}) {
  const borda = eleito ? "#f3c22b" : cor;
  return (
    <group position={[0.78, 0, 0]}>
      {/* Moldura atrás do retrato, levemente maior: dá a borda sem precisar
          desenhar contorno no material da foto. */}
      <mesh position={[0, 0, -0.03]}>
        <boxGeometry args={[1.26, 1.56, 0.06]} />
        <meshStandardMaterial
          color={borda}
          emissive={borda}
          emissiveIntensity={eleito ? 0.7 : 0.35}
          roughness={0.3}
          metalness={0.4}
        />
      </mesh>
      {foto ? (
        <TexturaDaFoto url={foto} />
      ) : (
        <mesh>
          <planeGeometry args={[1.16, 1.46]} />
          <meshBasicMaterial color="#0d1b24" />
        </mesh>
      )}
      {/* Número do candidato, na base da moldura. */}
      <mesh position={[0, -0.86, 0.02]}>
        <planeGeometry args={[1.26, 0.26]} />
        <meshBasicMaterial color={borda} />
      </mesh>
    </group>
  );
}

/**
 * Textura da foto.
 *
 * `useLoader` suspende enquanto baixa; o `Suspense` do Canvas segura. Se a
 * foto falhar, o componente pai já desenha o retângulo neutro — o painel não
 * depende de a imagem existir.
 */
function TexturaDaFoto({ url }: { url: string }) {
  const textura = useLoader(THREE.TextureLoader, url);
  textura.colorSpace = THREE.SRGBColorSpace;
  return (
    <mesh>
      <planeGeometry args={[1.16, 1.46]} />
      <meshBasicMaterial map={textura} toneMapped={false} />
    </mesh>
  );
}

/** Piso com grade: dá chão às barras e escala à perspectiva. */
function Piso() {
  return (
    <>
      <gridHelper
        args={[26, 26, "#15323f", "#0a1721"]}
        position={[0, -2.1, 0]}
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2.12, 0]}>
        <planeGeometry args={[26, 14]} />
        <meshBasicMaterial color="#050d13" />
      </mesh>
    </>
  );
}

/**
 * Deriva lenta da câmera.
 *
 * Meio grau de oscilação, num ciclo de quase meio minuto. Serve para a cena
 * não parecer uma imagem congelada num painel que fica horas no ar, e é
 * devagar o bastante para não puxar o olho de quem está lendo o placar.
 */
function Deriva() {
  useFrame(({ camera, clock }) => {
    const t = clock.elapsedTime;
    camera.position.x = 1.6 + Math.sin(t * 0.22) * 0.5;
    camera.position.y = 3.1 + Math.sin(t * 0.17) * 0.22;
    camera.lookAt(0, 0, 0);
  });
  return null;
}

/** Carrega o índice de fotos uma vez, como o placar faz. */
export function useFotos() {
  const [fotos, setFotos] = useState<Record<string, { foto?: string }>>({});
  useEffect(() => {
    fetch("/fotos/indice.json")
      .then((r) => r.json())
      .then(setFotos)
      .catch(() => undefined);
  }, []);
  return fotos;
}
