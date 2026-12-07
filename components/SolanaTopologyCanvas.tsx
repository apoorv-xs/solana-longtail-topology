"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Html, OrbitControls, PerspectiveCamera } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { ScoredSolanaPool } from "@/lib/coingecko/schema";
import {
  computePoolTopologyLayout,
  RISK_BAND_COLORS,
  type PoolTopologyNode,
} from "@/lib/coingecko/topology";

export type CameraPreset = "orbit" | "core" | "top";

const MAX_POOLS = 50;

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  orbit: { pos: [14.5, 10.5, 15.5], target: [0, 2.0, 0] },
  core: { pos: [7.5, 5.2, 8.5], target: [0, 2.8, 0] },
  top: { pos: [0.01, 24.0, 0.01], target: [0, 0, 0] },
};

const BATHYMETRY_VERTEX = /* glsl */ `
  uniform vec4 uPools[50];
  uniform int uPoolCount;
  varying vec3 vWorldPos;
  varying float vElevation;

  void main() {
    vec3 pos = position;
    float well = 0.0;
    for (int i = 0; i < 50; i++) {
      if (i >= uPoolCount) break;
      vec2 p = uPools[i].xy;
      float strength = uPools[i].z;
      float d2 = dot(pos.xz - p, pos.xz - p);
      well -= exp(-d2 / 3.8) * (0.35 + strength * 0.65);
    }
    float radial = length(pos.xz);
    float shelf = -exp(-(radial * radial) / 110.0) * 0.25;
    pos.y += well + shelf;
    vElevation = pos.y;
    vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const BATHYMETRY_FRAGMENT = /* glsl */ `
  uniform vec3 uSelectedPos;
  uniform float uHasSelected;
  varying vec3 vWorldPos;
  varying float vElevation;

  void main() {
    float radial = length(vWorldPos.xz);
    vec3 baseCarbon = vec3(0.024, 0.027, 0.035);
    vec3 deepSlate = vec3(0.047, 0.063, 0.086);
    float depthMix = clamp(-vElevation * 0.9, 0.0, 1.0);
    vec3 color = mix(baseCarbon, deepSlate, depthMix);

    // Anti-aliased bathymetric iso-contours
    float contourFreq = 6.5;
    float c = abs(fract(vElevation * contourFreq - 0.5) - 0.5) / max(fwidth(vElevation * contourFreq), 0.0001);
    float contourLine = 1.0 - smoothstep(0.0, 1.4, c);
    color = mix(color, vec3(0.11, 0.14, 0.19), contourLine * 0.55);

    // Polar sonar distance ticks at r = 4.5, 9.0, 13.5
    float rDist = min(abs(radial - 4.5), min(abs(radial - 9.0), abs(radial - 13.5)));
    float ringAA = fwidth(radial);
    float ringMask = 1.0 - smoothstep(0.015, 0.015 + ringAA * 1.5, rDist);
    float angle = atan(vWorldPos.z, vWorldPos.x);
    float tickDash = step(0.15, fract(angle * 24.0 / 6.2831853));
    color = mix(color, vec3(0.18, 0.23, 0.30), ringMask * tickDash * 0.65);

    // Subtle targeting glow around selected pylon
    if (uHasSelected > 0.5) {
      float selDist = length(vWorldPos.xz - uSelectedPos.xz);
      float selGlow = exp(-selDist * selDist * 0.65);
      color += vec3(0.05, 0.14, 0.12) * selGlow;
    }

    // Horizon vignette fade into matte carbon #060709
    float horizonFade = smoothstep(14.0, 23.8, radial);
    color = mix(color, baseCarbon, horizonFade);

    gl_FragColor = vec4(color, 1.0);
  }
`;

function CameraRig({
  preset,
  flyTarget,
  controlsRef,
  userDraggingRef,
}: {
  preset: CameraPreset;
  flyTarget: [number, number, number] | null;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  userDraggingRef: React.MutableRefObject<boolean>;
}) {
  const { camera } = useThree();
  const targetVec = useMemo(() => new THREE.Vector3(), []);
  const posVec = useMemo(() => new THREE.Vector3(), []);
  const activeGoal = useRef<{
    pos: [number, number, number];
    target: [number, number, number];
  } | null>(null);
  const lastPreset = useRef<CameraPreset>(preset);
  const lastFlyKey = useRef<string>("");

  useEffect(() => {
    if (lastPreset.current !== preset) {
      lastPreset.current = preset;
      activeGoal.current = CAMERA_PRESETS[preset];
    }
  }, [preset]);

  useEffect(() => {
    if (!flyTarget) return;
    const key = flyTarget.join(",");
    if (key !== lastFlyKey.current) {
      lastFlyKey.current = key;
      activeGoal.current = {
        pos: [flyTarget[0] + 6.8, Math.max(4.6, flyTarget[1] + 2.8), flyTarget[2] + 6.8],
        target: [flyTarget[0], Math.max(1.2, flyTarget[1] * 0.55), flyTarget[2]],
      };
    }
  }, [flyTarget]);

  useFrame((_, delta) => {
    if (userDraggingRef.current) {
      activeGoal.current = null;
      return;
    }
    const goal = activeGoal.current;
    const controls = controlsRef.current;
    if (!goal || !controls) return;

    posVec.set(goal.pos[0], goal.pos[1], goal.pos[2]);
    targetVec.set(goal.target[0], goal.target[1], goal.target[2]);

    const alpha = 1 - Math.exp(-delta * 6.0);
    camera.position.lerp(posVec, alpha);
    controls.target.lerp(targetVec, alpha);
    controls.update();

    if (
      camera.position.distanceTo(posVec) < 0.06 &&
      controls.target.distanceTo(targetVec) < 0.06
    ) {
      activeGoal.current = null;
    }
  });

  return null;
}

function BathymetricTerrainShader({
  nodes,
  selectedNode,
}: {
  nodes: PoolTopologyNode[];
  selectedNode: PoolTopologyNode | null;
}) {
  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(48, 48, 128, 128);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  const materialRef = useRef<THREE.ShaderMaterial>(null);

  const uniforms = useMemo(
    () => ({
      uPools: {
        value: Array.from({ length: MAX_POOLS }, () => new THREE.Vector4(0, 0, 0, 0)),
      },
      uPoolCount: { value: 0 },
      uSelectedPos: { value: new THREE.Vector3(0, 0, 0) },
      uHasSelected: { value: 0 },
    }),
    []
  );

  useFrame(() => {
    const mat = materialRef.current;
    if (!mat) return;
    const count = Math.min(nodes.length, MAX_POOLS);
    mat.uniforms.uPoolCount.value = count;
    const arr = mat.uniforms.uPools.value as THREE.Vector4[];
    for (let i = 0; i < count; i++) {
      const n = nodes[i];
      const normLiq = Math.min(1, Math.max(0, (n.stemHeight - 1.2) / 6.6));
      arr[i].set(n.position[0], n.position[2], normLiq, n.velocityPulse);
    }
    if (selectedNode) {
      (mat.uniforms.uSelectedPos.value as THREE.Vector3).set(
        selectedNode.position[0],
        0,
        selectedNode.position[2]
      );
      mat.uniforms.uHasSelected.value = 1;
    } else {
      mat.uniforms.uHasSelected.value = 0;
    }
  });

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  return (
    <mesh geometry={geometry} position={[0, -0.02, 0]}>
      <shaderMaterial
        ref={materialRef}
        vertexShader={BATHYMETRY_VERTEX}
        fragmentShader={BATHYMETRY_FRAGMENT}
        uniforms={uniforms}
      />
    </mesh>
  );
}

function SelectedPylonBeacon({ node }: { node: PoolTopologyNode | null }) {
  const reticleGeo = useMemo(() => new THREE.RingGeometry(0.95, 1.08, 32), []);
  const beaconGeo = useMemo(() => new THREE.CylinderGeometry(0.015, 0.015, 13, 6), []);

  useEffect(() => {
    return () => {
      reticleGeo.dispose();
      beaconGeo.dispose();
    };
  }, [reticleGeo, beaconGeo]);

  if (!node) return null;

  return (
    <group position={[node.position[0], 0, node.position[2]]}>
      <mesh
        geometry={reticleGeo}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.06, 0]}
      >
        <meshBasicMaterial
          color="#ECEFF4"
          side={THREE.DoubleSide}
          transparent
          opacity={0.85}
        />
      </mesh>
      <mesh geometry={beaconGeo} position={[0, 6.5, 0]}>
        <meshBasicMaterial color={node.colorHex} transparent opacity={0.45} />
      </mesh>
    </group>
  );
}

function MonolithicPoolPylons({
  nodes,
  selectedPoolId,
  hoveredIdx,
  onHoverIdx,
  onSelectPool,
}: {
  nodes: PoolTopologyNode[];
  selectedPoolId: string | null;
  hoveredIdx: number | null;
  onHoverIdx: (idx: number | null) => void;
  onSelectPool: (pool: ScoredSolanaPool) => void;
}) {
  const columnRef = useRef<THREE.InstancedMesh>(null);
  const apexRef = useRef<THREE.InstancedMesh>(null);
  const baseRef = useRef<THREE.InstancedMesh>(null);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colorObj = useMemo(() => new THREE.Color(), []);
  const columnColor = useMemo(() => new THREE.Color(), []);

  const columnGeo = useMemo(() => new THREE.CylinderGeometry(0.62, 0.78, 1, 6), []);
  const apexGeo = useMemo(() => new THREE.CylinderGeometry(0.68, 0.62, 0.14, 6), []);
  const baseGeo = useMemo(() => new THREE.CylinderGeometry(1.02, 1.12, 0.06, 6), []);

  const columnMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        roughness: 0.45,
        metalness: 0.55,
      }),
    []
  );

  const apexMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        toneMapped: false,
      }),
    []
  );

  const baseMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#151A22",
        roughness: 0.75,
        metalness: 0.3,
      }),
    []
  );

  useEffect(() => {
    return () => {
      columnGeo.dispose();
      apexGeo.dispose();
      baseGeo.dispose();
      columnMat.dispose();
      apexMat.dispose();
      baseMat.dispose();
    };
  }, [columnGeo, apexGeo, baseGeo, columnMat, apexMat, baseMat]);

  useEffect(() => {
    const colMesh = columnRef.current;
    const apexMesh = apexRef.current;
    const baseMesh = baseRef.current;
    if (!colMesh || !apexMesh || !baseMesh) return;

    const count = Math.min(nodes.length, MAX_POOLS);
    colMesh.count = count;
    apexMesh.count = count;
    baseMesh.count = count;

    for (let i = 0; i < count; i++) {
      const n = nodes[i];
      const isSelected = n.pool.id === selectedPoolId;
      const isDimmed = hoveredIdx !== null && hoveredIdx !== i && !isSelected;

      const widthScale = 0.28 + n.velocityPulse * 0.34;
      const height = n.stemHeight;

      dummy.position.set(n.position[0], height * 0.5, n.position[2]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(widthScale, height, widthScale);
      dummy.updateMatrix();
      colMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(n.position[0], height + 0.07, n.position[2]);
      dummy.scale.set(widthScale, 1, widthScale);
      dummy.updateMatrix();
      apexMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(n.position[0], 0.03, n.position[2]);
      dummy.scale.set(widthScale, 1, widthScale);
      dummy.updateMatrix();
      baseMesh.setMatrixAt(i, dummy.matrix);

      colorObj.set(n.colorHex);
      if (isDimmed) {
        colorObj.multiplyScalar(0.38);
      } else if (isSelected || hoveredIdx === i) {
        colorObj.offsetHSL(0, 0, 0.08);
      }
      apexMesh.setColorAt(i, colorObj);

      columnColor.set("#161B24").lerp(colorObj, isSelected ? 0.45 : 0.22);
      if (isDimmed) columnColor.multiplyScalar(0.45);
      colMesh.setColorAt(i, columnColor);
    }

    colMesh.instanceMatrix.needsUpdate = true;
    apexMesh.instanceMatrix.needsUpdate = true;
    baseMesh.instanceMatrix.needsUpdate = true;
    if (colMesh.instanceColor) colMesh.instanceColor.needsUpdate = true;
    if (apexMesh.instanceColor) apexMesh.instanceColor.needsUpdate = true;
  }, [nodes, selectedPoolId, hoveredIdx, dummy, colorObj, columnColor]);

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (typeof e.instanceId === "number" && nodes[e.instanceId]) {
      onSelectPool(nodes[e.instanceId].pool);
    }
  };

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (typeof e.instanceId === "number" && nodes[e.instanceId]) {
      document.body.style.cursor = "pointer";
      onHoverIdx(e.instanceId);
    }
  };

  const handlePointerOut = () => {
    document.body.style.cursor = "auto";
    onHoverIdx(null);
  };

  const hoveredNode = hoveredIdx !== null ? nodes[hoveredIdx] ?? null : null;

  return (
    <group>
      <instancedMesh
        ref={columnRef}
        args={[columnGeo, columnMat, MAX_POOLS]}
        frustumCulled={false}
        onClick={handleClick}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
      />
      <instancedMesh
        ref={apexRef}
        args={[apexGeo, apexMat, MAX_POOLS]}
        frustumCulled={false}
        onClick={handleClick}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
      />
      <instancedMesh
        ref={baseRef}
        args={[baseGeo, baseMat, MAX_POOLS]}
        frustumCulled={false}
      />

      {hoveredNode && (
        <Html
          position={[
            hoveredNode.position[0],
            hoveredNode.stemHeight + 0.65,
            hoveredNode.position[2],
          ]}
          center
          style={{ pointerEvents: "none" }}
        >
          <div className="whitespace-nowrap rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/95 px-2.5 py-1.5 font-mono text-[11px] text-[#ECEFF4] shadow-xl tabular-nums">
            <div className="flex items-center gap-2">
              <span className="font-semibold">{hoveredNode.pool.name}</span>
              <span
                className="rounded-[2px] px-1 py-0.5 text-[10px] font-semibold uppercase"
                style={{
                  backgroundColor: `${RISK_BAND_COLORS[hoveredNode.pool.riskBand]}22`,
                  color: RISK_BAND_COLORS[hoveredNode.pool.riskBand],
                }}
              >
                {hoveredNode.pool.survivalScore}
              </span>
            </div>
            <div className="mt-0.5 text-[10px] text-[#8A94A6]">
              TVL ${Math.round(hoveredNode.pool.liquidityUsd).toLocaleString("en-US")} ·{" "}
              {hoveredNode.pool.botWashTag}
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}

class CanvasErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

function WebGLFallbackTable({
  pools,
  onSelectPool,
}: {
  pools: ScoredSolanaPool[];
  onSelectPool: (pool: ScoredSolanaPool) => void;
}) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#060709] p-6 pt-36 pb-24">
      <div className="max-h-full w-full max-w-4xl overflow-auto rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]">
        <div className="border-b border-[#1C2127] px-4 py-2 font-mono text-xs text-[#8A94A6] uppercase">
          2D Terminal Fallback (WebGL Context Unavailable)
        </div>
        <table className="w-full text-left font-mono text-xs tabular-nums">
          <thead className="border-b border-[#1C2127] text-[11px] text-[#8A94A6] uppercase">
            <tr>
              <th className="px-4 py-2">Pool</th>
              <th className="px-4 py-2">DEX</th>
              <th className="px-4 py-2">Liquidity</th>
              <th className="px-4 py-2">24h Vol</th>
              <th className="px-4 py-2">Flow</th>
              <th className="px-4 py-2">Score</th>
            </tr>
          </thead>
          <tbody>
            {pools.map((p) => (
              <tr
                key={p.id}
                onClick={() => onSelectPool(p)}
                className="cursor-pointer border-b border-[#1C2127]/60 hover:bg-[#11151B]"
              >
                <td className="px-4 py-2 font-semibold text-[#ECEFF4]">{p.name}</td>
                <td className="px-4 py-2 text-[#8A94A6] uppercase">{p.dex}</td>
                <td className="px-4 py-2">${Math.round(p.liquidityUsd).toLocaleString("en-US")}</td>
                <td className="px-4 py-2">${Math.round(p.volume24hUsd).toLocaleString("en-US")}</td>
                <td className="px-4 py-2 text-[#8A94A6]">{p.botWashTag}</td>
                <td
                  className="px-4 py-2 font-semibold"
                  style={{ color: RISK_BAND_COLORS[p.riskBand] }}
                >
                  {p.survivalScore}/100
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SolanaTopologyCanvas({
  pools,
  selectedPoolId,
  onSelectPool,
  cameraPreset,
  flyTarget,
}: {
  pools: ScoredSolanaPool[];
  selectedPoolId: string | null;
  onSelectPool: (pool: ScoredSolanaPool) => void;
  cameraPreset: CameraPreset;
  flyTarget: [number, number, number] | null;
}) {
  const nodes = useMemo(() => computePoolTopologyLayout(pools), [pools]);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const userDraggingRef = useRef(false);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.pool.id === selectedPoolId) ?? null,
    [nodes, selectedPoolId]
  );

  useEffect(() => {
    const updateSize = () => setIsMobile(window.innerWidth < 640);
    updateSize();
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  if (contextLost) {
    return <WebGLFallbackTable pools={pools} onSelectPool={onSelectPool} />;
  }

  return (
    <CanvasErrorBoundary
      fallback={<WebGLFallbackTable pools={pools} onSelectPool={onSelectPool} />}
    >
      <Canvas
        dpr={[1, 2]}
        gl={{
          antialias: true,
          powerPreference: "high-performance",
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
        }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            setContextLost(true);
          });
        }}
        className="h-full w-full"
      >
        <PerspectiveCamera
          makeDefault
          position={CAMERA_PRESETS.orbit.pos}
          fov={isMobile ? 58 : 45}
          near={0.1}
          far={120}
        />
        <color attach="background" args={["#060709"]} />
        <fogExp2 attach="fog" args={["#060709", 0.022]} />
        <ambientLight intensity={0.55} />
        <directionalLight position={[12, 20, 10]} intensity={1.3} color="#ECEFF4" />
        <directionalLight position={[-12, 8, -10]} intensity={0.45} color="#38E8B0" />

        <BathymetricTerrainShader nodes={nodes} selectedNode={selectedNode} />
        <SelectedPylonBeacon node={selectedNode} />
        <MonolithicPoolPylons
          nodes={nodes}
          selectedPoolId={selectedPoolId}
          hoveredIdx={hoveredIdx}
          onHoverIdx={setHoveredIdx}
          onSelectPool={onSelectPool}
        />

        <CameraRig
          preset={cameraPreset}
          flyTarget={flyTarget}
          controlsRef={controlsRef}
          userDraggingRef={userDraggingRef}
        />
        <OrbitControls
          ref={controlsRef}
          enableDamping
          dampingFactor={0.07}
          minDistance={5.5}
          maxDistance={32}
          maxPolarAngle={Math.PI * 0.46}
          onStart={() => {
            userDraggingRef.current = true;
          }}
          onEnd={() => {
            userDraggingRef.current = false;
          }}
        />
      </Canvas>
    </CanvasErrorBoundary>
  );
}
