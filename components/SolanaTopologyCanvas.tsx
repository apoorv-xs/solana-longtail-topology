"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls, PerspectiveCamera } from "@react-three/drei";
import type { ScoredSolanaPool } from "@/lib/coingecko/schema";
import { computePoolTopologyLayout, type PoolTopologyNode } from "@/lib/coingecko/topology";

export type CameraPreset = "orbit" | "core" | "top";

interface TopologySceneProps {
  nodes: PoolTopologyNode[];
  selectedPoolId: string | null;
  onSelectPool: (pool: ScoredSolanaPool) => void;
  cameraPreset: CameraPreset;
}

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  orbit: { pos: [14.5, 10.5, 15.5], target: [0, 2.2, 0] },
  core: { pos: [7.5, 5.2, 8.5], target: [0, 3.0, 0] },
  top: { pos: [0.01, 23.0, 0.01], target: [0, 0, 0] },
};

function CameraRig({ preset }: { preset: CameraPreset }) {
  const { camera } = useThree();
  const targetVec = useMemo(() => new THREE.Vector3(), []);
  const posVec = useMemo(() => new THREE.Vector3(), []);
  const transitioning = useRef(false);
  const lastPreset = useRef<CameraPreset>(preset);

  useEffect(() => {
    if (lastPreset.current !== preset) {
      lastPreset.current = preset;
      transitioning.current = true;
    }
  }, [preset]);

  useFrame((_, delta) => {
    if (!transitioning.current) return;
    const cfg = CAMERA_PRESETS[preset];
    posVec.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
    targetVec.set(cfg.target[0], cfg.target[1], cfg.target[2]);
    const alpha = 1 - Math.exp(-delta * 5.5);
    camera.position.lerp(posVec, alpha);
    camera.lookAt(targetVec);
    if (camera.position.distanceTo(posVec) < 0.08) {
      transitioning.current = false;
    }
  });

  return null;
}

function BathymetricTerrain() {
  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(40, 40, 64, 64);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const dist = Math.sqrt(x * x + z * z);
      const wave =
        Math.sin(dist * 0.65) * 0.22 * Math.exp(-dist * 0.06) -
        Math.exp(-(dist * dist) / 28) * 0.45;
      pos.setY(i, wave - 0.12);
    }
    geo.computeVertexNormals();
    return geo;
  }, []);

  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#0b1220",
        roughness: 0.88,
        metalness: 0.14,
      }),
    []
  );

  const wireMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#1a2842",
        wireframe: true,
        transparent: true,
        opacity: 0.24,
      }),
    []
  );

  const ringGeometries = useMemo(
    () => [
      new THREE.RingGeometry(4.4, 4.48, 64),
      new THREE.RingGeometry(8.6, 8.68, 64),
      new THREE.RingGeometry(13.2, 13.28, 64),
    ],
    []
  );

  const ringMaterials = useMemo(
    () => [
      new THREE.MeshBasicMaterial({ color: "#2dd4a8", side: THREE.DoubleSide, transparent: true, opacity: 0.28 }),
      new THREE.MeshBasicMaterial({ color: "#e5a93b", side: THREE.DoubleSide, transparent: true, opacity: 0.22 }),
      new THREE.MeshBasicMaterial({ color: "#d9534f", side: THREE.DoubleSide, transparent: true, opacity: 0.22 }),
    ],
    []
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
      wireMaterial.dispose();
      ringGeometries.forEach((g) => g.dispose());
      ringMaterials.forEach((m) => m.dispose());
    };
  }, [geometry, material, wireMaterial, ringGeometries, ringMaterials]);

  return (
    <group>
      <mesh geometry={geometry} material={material} receiveShadow />
      <mesh geometry={geometry} material={wireMaterial} position={[0, 0.02, 0]} />
      {ringGeometries.map((ringGeo, idx) => (
        <mesh
          key={idx}
          geometry={ringGeo}
          material={ringMaterials[idx]}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.04, 0]}
        />
      ))}
    </group>
  );
}

function AmbientParticles() {
  const pointsRef = useRef<THREE.Points>(null);

  const geometry = useMemo(() => {
    const count = 220;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const angle = i * 2.39996;
      const radius = 2 + ((i * 17) % 16);
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = 0.6 + ((i * 29) % 100) * 0.09;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return geo;
  }, []);

  const material = useMemo(
    () =>
      new THREE.PointsMaterial({
        color: "#6b87a8",
        size: 0.06,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
      }),
    []
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((state) => {
    if (pointsRef.current) {
      pointsRef.current.rotation.y = state.clock.elapsedTime * 0.015;
    }
  });

  return <points ref={pointsRef} geometry={geometry} material={material} />;
}

function InstancedPoolSwarm({
  nodes,
  selectedPoolId,
  onSelectPool,
}: {
  nodes: PoolTopologyNode[];
  selectedPoolId: string | null;
  onSelectPool: (pool: ScoredSolanaPool) => void;
}) {
  const nodeMeshRef = useRef<THREE.InstancedMesh>(null);
  const stemMeshRef = useRef<THREE.InstancedMesh>(null);
  const haloMeshRef = useRef<THREE.InstancedMesh>(null);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colorObj = useMemo(() => new THREE.Color(), []);

  const nodeGeometry = useMemo(() => new THREE.IcosahedronGeometry(1, 2), []);
  const stemGeometry = useMemo(() => new THREE.CylinderGeometry(0.035, 0.09, 1, 10), []);
  const haloGeometry = useMemo(() => new THREE.TorusGeometry(1.45, 0.04, 8, 28), []);

  const nodeMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        roughness: 0.28,
        metalness: 0.42,
      }),
    []
  );

  const stemMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.42,
      }),
    []
  );

  const haloMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.58,
      }),
    []
  );

  useEffect(() => {
    return () => {
      nodeGeometry.dispose();
      stemGeometry.dispose();
      haloGeometry.dispose();
      nodeMaterial.dispose();
      stemMaterial.dispose();
      haloMaterial.dispose();
    };
  }, [nodeGeometry, stemGeometry, haloGeometry, nodeMaterial, stemMaterial, haloMaterial]);

  useEffect(() => {
    const nodeMesh = nodeMeshRef.current;
    const stemMesh = stemMeshRef.current;
    const haloMesh = haloMeshRef.current;
    if (!nodeMesh || !stemMesh || !haloMesh) return;

    nodes.forEach((n, idx) => {
      colorObj.set(n.colorHex);
      if (n.pool.id === selectedPoolId) {
        colorObj.offsetHSL(0, 0, 0.14);
      }
      nodeMesh.setColorAt(idx, colorObj);
      stemMesh.setColorAt(idx, colorObj);
      haloMesh.setColorAt(idx, colorObj);
    });

    if (nodeMesh.instanceColor) nodeMesh.instanceColor.needsUpdate = true;
    if (stemMesh.instanceColor) stemMesh.instanceColor.needsUpdate = true;
    if (haloMesh.instanceColor) haloMesh.instanceColor.needsUpdate = true;
  }, [nodes, selectedPoolId, colorObj]);

  useFrame((state) => {
    const nodeMesh = nodeMeshRef.current;
    const stemMesh = stemMeshRef.current;
    const haloMesh = haloMeshRef.current;
    if (!nodeMesh || !stemMesh || !haloMesh || nodes.length === 0) return;

    const t = state.clock.elapsedTime;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const isSelected = n.pool.id === selectedPoolId;
      const bob = Math.sin(t * (1.2 + n.velocityPulse * 2.2) + i) * 0.12;
      const y = n.position[1] + bob;
      const pulseScale = n.radius * (isSelected ? 1.32 : 1 + Math.sin(t * (2 + n.velocityPulse * 3) + i) * 0.05);

      dummy.position.set(n.position[0], y, n.position[2]);
      dummy.rotation.set(0, t * (0.25 + n.velocityPulse * 0.6), 0);
      dummy.scale.setScalar(pulseScale);
      dummy.updateMatrix();
      nodeMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(n.position[0], y * 0.5, n.position[2]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, y, 1);
      dummy.updateMatrix();
      stemMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(n.position[0], y, n.position[2]);
      dummy.rotation.set(Math.PI / 2.3, t * (0.4 + n.velocityPulse), i * 0.4);
      dummy.scale.setScalar(pulseScale);
      dummy.updateMatrix();
      haloMesh.setMatrixAt(i, dummy.matrix);
    }

    nodeMesh.instanceMatrix.needsUpdate = true;
    stemMesh.instanceMatrix.needsUpdate = true;
    haloMesh.instanceMatrix.needsUpdate = true;
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (typeof e.instanceId === "number" && nodes[e.instanceId]) {
      onSelectPool(nodes[e.instanceId].pool);
    }
  };

  if (nodes.length === 0) return null;

  return (
    <group>
      <instancedMesh
        ref={nodeMeshRef}
        args={[nodeGeometry, nodeMaterial, nodes.length]}
        onClick={handleClick}
        onPointerOver={() => {
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          document.body.style.cursor = "auto";
        }}
      />
      <instancedMesh ref={stemMeshRef} args={[stemGeometry, stemMaterial, nodes.length]} />
      <instancedMesh ref={haloMeshRef} args={[haloGeometry, haloMaterial, nodes.length]} />
    </group>
  );
}

function TopologyScene({
  nodes,
  selectedPoolId,
  onSelectPool,
  cameraPreset,
}: TopologySceneProps) {
  return (
    <>
      <color attach="background" args={["#070b12"]} />
      <fogExp2 attach="fog" args={["#070b12", 0.022]} />
      <ambientLight intensity={0.48} />
      <directionalLight position={[12, 18, 10]} intensity={1.35} color="#dbeafe" />
      <directionalLight position={[-12, 8, -10]} intensity={0.55} color="#2dd4a8" />

      <BathymetricTerrain />
      <AmbientParticles />
      <InstancedPoolSwarm
        nodes={nodes}
        selectedPoolId={selectedPoolId}
        onSelectPool={onSelectPool}
      />
      <CameraRig preset={cameraPreset} />
      <OrbitControls
        enableDamping
        dampingFactor={0.07}
        minDistance={6}
        maxDistance={32}
        maxPolarAngle={Math.PI * 0.46}
      />
    </>
  );
}

export function SolanaTopologyCanvas({
  pools,
  selectedPoolId,
  onSelectPool,
  cameraPreset,
}: {
  pools: ScoredSolanaPool[];
  selectedPoolId: string | null;
  onSelectPool: (pool: ScoredSolanaPool) => void;
  cameraPreset: CameraPreset;
}) {
  const nodes = useMemo(() => computePoolTopologyLayout(pools), [pools]);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const updateSize = () => setIsMobile(window.innerWidth < 640);
    updateSize();
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  return (
    <Canvas
      dpr={[1, 2]}
      gl={{
        antialias: true,
        powerPreference: "high-performance",
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.05,
      }}
      className="h-full w-full"
    >
      <PerspectiveCamera
        makeDefault
        position={CAMERA_PRESETS.orbit.pos}
        fov={isMobile ? 58 : 46}
        near={0.1}
        far={120}
      />
      <TopologyScene
        nodes={nodes}
        selectedPoolId={selectedPoolId}
        onSelectPool={onSelectPool}
        cameraPreset={cameraPreset}
      />
    </Canvas>
  );
}
