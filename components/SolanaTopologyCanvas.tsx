"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Html, OrbitControls, PerspectiveCamera } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { ScoredSolanaPool } from "@/lib/coingecko/schema";
import {
  computeBoundingCameraPose,
  computePoolTopologyLayout,
  RISK_BAND_COLORS,
  type PoolTopologyNode,
} from "@/lib/coingecko/topology";
import {
  DEX_SECTORS,
  formatDexName,
  LOOKDEV_CONFIG,
} from "@/lib/scene/lookdevConfig";

export type CameraPreset = "orbit" | "core" | "top";

const MAX_POOLS = 50;

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  orbit: { pos: [15.5, 11.2, 15.5], target: [-1.4, 1.4, 0] },
  core: { pos: [8.4, 5.4, 8.4], target: [-0.8, 1.8, 0] },
  top: { pos: [0.01, 27.0, 0.01], target: [0, 0, 0] },
};

// 1. Radar & Bathymetric Floor Shader (PlaneGeometry 60x60, 1 draw call)
const FLOOR_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FLOOR_FRAGMENT = /* glsl */ `
  uniform vec3 uSelectedPos;
  uniform float uHasSelected;
  varying vec3 vWorldPos;

  void main() {
    vec2 xz = vWorldPos.xz;
    float radial = length(xz);

    vec3 voidCol = vec3(0.020, 0.027, 0.035); // #050709
    vec3 gridCol = vec3(0.114, 0.165, 0.231); // #1d2a3b
    vec3 isoCol  = vec3(0.161, 0.235, 0.325); // #293c53

    // 2-unit architectural grid via fwidth
    vec2 coord = xz * 0.5;
    vec2 gridAA = abs(fract(coord - 0.5) - 0.5) / max(fwidth(coord), vec2(0.0001));
    float gridLine = 1.0 - min(min(gridAA.x, gridAA.y), 1.0);
    vec3 col = mix(voidCol, gridCol, gridLine * 0.45);

    // Concentric iso-contour rings (every 2u + 3 risk rings at 3.8, 7.8, 11.8)
    float ringFreq = radial * 0.5;
    float ringAA = abs(fract(ringFreq - 0.5) - 0.5) / max(fwidth(ringFreq), 0.0001);
    float ringLine = 1.0 - smoothstep(0.0, 1.35, ringAA);
    col = mix(col, isoCol, ringLine * 0.35);

    float riskDist = min(abs(radial - 3.8), min(abs(radial - 7.8), abs(radial - 11.8)));
    float riskAA = fwidth(radial);
    float riskMask = 1.0 - smoothstep(0.02, 0.02 + riskAA * 1.6, riskDist);
    col = mix(col, isoCol * 1.25, riskMask * 0.72);

    // 4 DEX sector divider hairlines (angles 0, PI/2, PI, 3PI/2)
    float axisDist = min(abs(xz.x), abs(xz.y));
    float axisAA = min(fwidth(xz.x), fwidth(xz.y));
    float axisMask = (1.0 - smoothstep(0.015, 0.015 + axisAA * 1.5, axisDist)) * step(1.6, radial);
    col = mix(col, isoCol, axisMask * 0.45);

    // Dynamic focal spotlight under selected monolith
    if (uHasSelected > 0.5) {
      float dSel = length(xz - uSelectedPos.xz);
      float spot = exp(-dSel * dSel * 0.38);
      col += vec3(0.06, 0.14, 0.13) * spot;
    }

    // Smooth radial distance fade into #050709
    float fade = smoothstep(14.5, 27.5, radial);
    col = mix(col, voidCol, fade);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// 2. Monolith Chassis Instanced GLSL Shader
const MONOLITH_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute vec4 aMeta; // x=healthNorm, y=velocityPulse, z=orderFlowSign, w=anomalyType
  varying vec3 vColor;
  varying vec4 vMeta;
  varying float vLocalY;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    vColor = aColor;
    vMeta = aMeta;
    vLocalY = position.y + 0.5; // 0 at base, 1 at top

    vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vec4 mvPos = viewMatrix * worldPos;
    vViewDir = normalize(-mvPos.xyz);

    mat3 normalMat = mat3(viewMatrix * modelMatrix * instanceMatrix);
    vViewNormal = normalize(normalMat * normal);

    gl_Position = projectionMatrix * mvPos;
  }
`;

const MONOLITH_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uSpotlightMix;
  varying vec3 vColor;
  varying vec4 vMeta;
  varying float vLocalY;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 obsLow  = vec3(0.027, 0.043, 0.067); // #070b11
    vec3 obsHigh = vec3(0.075, 0.110, 0.161); // #131c29

    // Ground AO darkening near bottom 15%
    float ao = smoothstep(0.0, 0.16, vLocalY);
    vec3 base = mix(obsLow, obsHigh, vLocalY) * mix(0.45, 1.0, ao);

    // Elevation micro-ticks
    float tick = step(0.92, fract(vLocalY * 12.0));
    base += vec3(0.04, 0.06, 0.08) * tick * ao;

    // Directional order-flow scanlines (up = net buy, down = net sell)
    float flowWave = sin((vLocalY * 18.0 - uTime * 2.8 * vMeta.z) * 3.14159);
    float scan = smoothstep(0.6, 1.0, flowWave) * 0.14 * ao;
    base += vColor * scan;

    // Top 18% luminous regime collar
    float collar = smoothstep(0.80, 0.84, vLocalY);
    vec3 col = mix(base, vColor * 0.92, collar * 0.85);

    // View-space Fresnel rim glow
    float fresnel = pow(1.0 - max(dot(normalize(vViewNormal), normalize(vViewDir)), 0.0), 2.6);
    col += vColor * fresnel * 0.55;

    // Stealth Spotlight dimming for non-trap pools (anomalyType != 1.0)
    float isTrap = step(0.5, vMeta.w) * (1.0 - step(1.5, vMeta.w));
    float dimFactor = mix(1.0, mix(0.18, 1.15, isTrap), uSpotlightMix);
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 desaturated = mix(vec3(luma), col, mix(1.0, mix(0.2, 1.0, isTrap), uSpotlightMix));

    gl_FragColor = vec4(desaturated * dimFactor, 1.0);
  }
`;

// 3. Base Telemetry Ring Instanced GLSL Shader (partial atan arc)
const TELEMETRY_RING_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute vec4 aMeta;
  varying vec3 vColor;
  varying vec4 vMeta;
  varying vec2 vUv;

  void main() {
    vColor = aColor;
    vMeta = aMeta;
    vUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const TELEMETRY_RING_FRAGMENT = /* glsl */ `
  uniform float uSpotlightMix;
  varying vec3 vColor;
  varying vec4 vMeta;
  varying vec2 vUv;

  void main() {
    float r = length(vUv);
    float ringMask = smoothstep(0.72, 0.76, r) * (1.0 - smoothstep(0.86, 0.90, r));
    if (ringMask < 0.02) discard;

    float ang = (atan(vUv.y, vUv.x) + 3.14159265) / 6.2831853;
    float arcFill = step(ang, clamp(vMeta.y, 0.12, 1.0));
    float alpha = ringMask * mix(0.16, 0.85, arcFill);

    float isTrap = step(0.5, vMeta.w) * (1.0 - step(1.5, vMeta.w));
    alpha *= mix(1.0, mix(0.14, 1.0, isTrap), uSpotlightMix);

    gl_FragColor = vec4(vColor, alpha);
  }
`;

// 4. Anomaly Shell Instanced GLSL Shader (Stealth hatch / Bot 4Hz bands)
const ANOMALY_SHELL_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute vec4 aMeta;
  varying vec3 vColor;
  varying vec4 vMeta;
  varying vec2 vUv;

  void main() {
    vColor = aColor;
    vMeta = aMeta;
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const ANOMALY_SHELL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec3 vColor;
  varying vec4 vMeta;
  varying vec2 vUv;

  void main() {
    if (vMeta.w < 0.5) discard;

    float alpha = 0.0;
    vec3 col = vColor;

    if (vMeta.w < 1.5) {
      // Stealth Distribution: downward-draining crimson diagonal hatch cage
      float diag = fract((vUv.x * 8.0 + vUv.y * 6.0) + uTime * 1.4);
      float hatch = smoothstep(0.72, 0.86, diag);
      col = vec3(1.0, 0.231, 0.361); // #FF3B5C
      alpha = hatch * 0.52 * (1.0 - vUv.y * 0.35);
    } else {
      // Bot-Inflated: quantized 4Hz synthetic interference bands
      float qTime = floor(uTime * 4.0) * 0.25;
      float band = step(0.76, fract(vUv.y * 9.0 + qTime * 1.7));
      col = vec3(1.0, 0.624, 0.110); // #FF9F1C
      alpha = band * 0.32;
    }

    if (alpha < 0.02) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// 5. Selection Ground Bracket & Height-Capped Vertical Beam Shaders
const RETICLE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  }
`;

const RETICLE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    float r = length(vUv);
    float ring = smoothstep(0.76, 0.80, r) * (1.0 - smoothstep(0.88, 0.92, r));
    // 4 quadrant brackets
    float qx = abs(vUv.x);
    float qy = abs(vUv.y);
    float bracketMask = step(0.28, min(qx, qy));
    float alpha = ring * bracketMask * 0.9;
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

const BEAM_VERTEX = /* glsl */ `
  varying float vLocalY;
  void main() {
    vLocalY = position.y + 0.5;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  }
`;

const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uBeamHeight;
  varying float vLocalY;

  void main() {
    // Fade alpha smoothly to 0 over the top 0.55u so beam never pierces top HUD
    float fadeZone = min(0.55 / max(uBeamHeight, 0.6), 0.45);
    float alpha = (1.0 - smoothstep(1.0 - fadeZone, 1.0, vLocalY)) * 0.55;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

function StudioEnvironmentIBL() {
  const gl = useThree((s) => s.gl);
  const envTarget = useMemo(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const target = pmrem.fromScene(room, 0.04);
    room.dispose();
    pmrem.dispose();
    return target;
  }, [gl]);

  useEffect(() => {
    return () => {
      envTarget.dispose();
    };
  }, [envTarget]);

  return <primitive object={envTarget.texture} attach="environment" />;
}

function PerformanceTelemetry() {
  const { gl } = useThree();
  const frameCount = useRef(0);
  const lastCheck = useRef(0);

  useFrame((state) => {
    frameCount.current += 1;
    const elapsed = state.clock.elapsedTime;
    if (lastCheck.current === 0) lastCheck.current = elapsed;
    const dt = elapsed - lastCheck.current;
    if (dt >= 0.5) {
      const fps = Math.round(frameCount.current / dt);
      frameCount.current = 0;
      lastCheck.current = elapsed;
      if (typeof window !== "undefined") {
        (window as unknown as { __TOPOLOGY_METRICS__?: { drawCalls: number; fps: number } }).__TOPOLOGY_METRICS__ = {
          drawCalls: gl.info.render.calls,
          fps,
        };
      }
    }
  });

  return null;
}

// Module-level scratch objects (zero per-frame allocations in useFrame)
const _camOffset = new THREE.Vector3();
const _startTarget = new THREE.Vector3();
const _goalTarget = new THREE.Vector3();
const _curTarget = new THREE.Vector3();
const _startSph = new THREE.Spherical();
const _goalSph = new THREE.Spherical();
const _curSph = new THREE.Spherical();

function cubicOut(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function shortestAngleDelta(fromRad: number, toRad: number): number {
  const diff = toRad - fromRad;
  return Math.atan2(Math.sin(diff), Math.cos(diff));
}

function CameraRig({
  preset,
  flyTarget,
  spotlightActive,
  tourActive,
  tourStep,
  hoveredIdx,
  nodes,
  isDesktop,
  controlsRef,
  userDraggingRef,
  lastInteractionRef,
  pointerNormRef,
}: {
  preset: CameraPreset;
  flyTarget: [number, number, number] | null;
  spotlightActive: boolean;
  tourActive: boolean;
  tourStep: number;
  hoveredIdx: number | null;
  nodes: PoolTopologyNode[];
  isDesktop: boolean;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  userDraggingRef: React.MutableRefObject<boolean>;
  lastInteractionRef: React.MutableRefObject<number>;
  pointerNormRef: React.MutableRefObject<{ x: number; y: number }>;
}) {
  const { camera, size } = useThree();
  const animRef = useRef<{
    active: boolean;
    elapsed: number;
    duration: number;
    liftRad: number;
    startRadius: number;
    startPhi: number;
    startTheta: number;
    goalRadius: number;
    goalPhi: number;
    goalTheta: number;
    startTarget: [number, number, number];
    goalTarget: [number, number, number];
  }>({
    active: false,
    elapsed: 0,
    duration: 0.75,
    liftRad: -0.08,
    startRadius: 18,
    startPhi: 1.0,
    startTheta: 0.78,
    goalRadius: 18,
    goalPhi: 1.0,
    goalTheta: 0.78,
    startTarget: [0, 1.4, 0],
    goalTarget: [0, 1.4, 0],
  });

  const lastPreset = useRef<CameraPreset>(preset);
  const lastFlyKey = useRef<string>("");
  const lastSpotlight = useRef<boolean>(spotlightActive);
  const initialized = useRef(false);
  const currentFovRef = useRef<number>(
    isDesktop ? LOOKDEV_CONFIG.desktopFovDeg : LOOKDEV_CONFIG.mobileFovDeg
  );

  const startSphericalTransition = useMemo(
    () =>
      (
        nextPos: [number, number, number],
        nextTarget: [number, number, number],
        duration: number,
        liftRad = -0.08
      ) => {
        const curTgt = controlsRef.current
          ? controlsRef.current.target
          : _curTarget.set(0, 1.4, 0);
        _camOffset.copy(camera.position).sub(curTgt);
        _startSph.setFromVector3(_camOffset);

        _goalTarget.set(nextTarget[0], nextTarget[1], nextTarget[2]);
        _camOffset.set(nextPos[0], nextPos[1], nextPos[2]).sub(_goalTarget);
        _goalSph.setFromVector3(_camOffset);

        animRef.current = {
          active: true,
          elapsed: 0,
          duration,
          liftRad,
          startRadius: Math.max(2, _startSph.radius),
          startPhi: _startSph.phi,
          startTheta: _startSph.theta,
          goalRadius: Math.max(2, _goalSph.radius),
          goalPhi: _goalSph.phi,
          goalTheta: _goalSph.theta,
          startTarget: [curTgt.x, curTgt.y, curTgt.z],
          goalTarget: nextTarget,
        };
      },
    [camera, controlsRef]
  );

  // 1.4s Opening Arrival Sweep on initial mount (1·ORBIT)
  useEffect(() => {
    if (initialized.current || nodes.length === 0) return;
    initialized.current = true;
    const baseFov = isDesktop
      ? LOOKDEV_CONFIG.desktopFovDeg
      : LOOKDEV_CONFIG.mobileFovDeg;
    currentFovRef.current = baseFov;

    const aspect = size.width / Math.max(1, size.height);
    const pose = computeBoundingCameraPose(nodes, baseFov, aspect, isDesktop);
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion) {
      camera.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
      if (controlsRef.current) {
        controlsRef.current.target.set(pose.target[0], pose.target[1], pose.target[2]);
        controlsRef.current.update();
      }
      return;
    }

    _goalTarget.set(pose.target[0], pose.target[1], pose.target[2]);
    _camOffset.set(pose.pos[0], pose.pos[1], pose.pos[2]).sub(_goalTarget);
    _goalSph.setFromVector3(_camOffset);

    const sweepRadius = _goalSph.radius * 1.35;
    const sweepTheta = _goalSph.theta + (18 * Math.PI) / 180;
    const sweepPhi = Math.max(0.25, _goalSph.phi - 0.08);
    _curSph.set(sweepRadius, sweepPhi, sweepTheta);
    _camOffset.setFromSpherical(_curSph).add(_goalTarget);
    camera.position.copy(_camOffset);
    if (controlsRef.current) {
      controlsRef.current.target.copy(_goalTarget);
      controlsRef.current.update();
    }

    animRef.current = {
      active: true,
      elapsed: 0,
      duration: 1.4,
      liftRad: -0.04,
      startRadius: sweepRadius,
      startPhi: sweepPhi,
      startTheta: sweepTheta,
      goalRadius: _goalSph.radius,
      goalPhi: _goalSph.phi,
      goalTheta: _goalSph.theta,
      startTarget: pose.target,
      goalTarget: pose.target,
    };
  }, [nodes, isDesktop, size.width, size.height, camera, controlsRef]);

  // Tour Step 1: instant t=0.0s +40 deg orbital sweep across 1·ORBIT over 4.8s
  const lastTourStep1 = useRef<boolean>(false);
  useEffect(() => {
    const isStep1 = tourActive && tourStep === 0;
    if (isStep1 && !lastTourStep1.current) {
      const baseFov = isDesktop
        ? LOOKDEV_CONFIG.desktopFovDeg
        : LOOKDEV_CONFIG.mobileFovDeg;
      const aspect = size.width / Math.max(1, size.height);
      const pose = computeBoundingCameraPose(nodes, baseFov, aspect, isDesktop);
      _goalTarget.set(pose.target[0], pose.target[1], pose.target[2]);
      _camOffset.set(pose.pos[0], pose.pos[1], pose.pos[2]).sub(_goalTarget);
      _goalSph.setFromVector3(_camOffset);

      const curTgt = controlsRef.current ? controlsRef.current.target : _goalTarget;
      _camOffset.copy(camera.position).sub(curTgt);
      _startSph.setFromVector3(_camOffset);

      animRef.current = {
        active: true,
        elapsed: 0,
        duration: 4.8,
        liftRad: -0.04,
        startRadius: Math.max(2, _startSph.radius),
        startPhi: _startSph.phi,
        startTheta: _startSph.theta,
        goalRadius: Math.max(2, _goalSph.radius),
        goalPhi: _goalSph.phi,
        goalTheta: _goalSph.theta + (40 * Math.PI) / 180,
        startTarget: [curTgt.x, curTgt.y, curTgt.z],
        goalTarget: pose.target,
      };
    }
    lastTourStep1.current = isStep1;
  }, [tourActive, tourStep, nodes, isDesktop, size.width, size.height, camera, controlsRef]);

  // Preset transitions (~750ms spherical arc)
  useEffect(() => {
    if (lastPreset.current !== preset) {
      lastPreset.current = preset;
      const cfg = CAMERA_PRESETS[preset];
      startSphericalTransition(cfg.pos, cfg.target, 0.75, preset === "top" ? -0.03 : -0.09);
    }
  }, [preset, startSphericalTransition]);

  // Spotlight Mode hero swoop (three-quarter low angle + +14% desktop right offset)
  useEffect(() => {
    if (lastSpotlight.current === spotlightActive) return;
    lastSpotlight.current = spotlightActive;
    if (spotlightActive) {
      const traps = nodes.filter((n) => n.anomalyType === 1);
      if (traps.length > 0) {
        let cx = 0;
        let cz = 0;
        let cy = 0;
        for (const t of traps) {
          cx += t.position[0];
          cz += t.position[2];
          cy += t.stemHeight;
        }
        cx /= traps.length;
        cz /= traps.length;
        cy = Math.max(0.9, (cy / traps.length) * 0.45);
        const offsetX = isDesktop ? -1.4 : 0;
        startSphericalTransition(
          [cx + 8.6 + offsetX, Math.max(4.5, cy + 3.2), cz + 8.6],
          [cx + offsetX, cy, cz],
          0.75,
          -0.08
        );
      }
    } else {
      const cfg = CAMERA_PRESETS.orbit;
      startSphericalTransition(cfg.pos, cfg.target, 0.75, -0.08);
    }
  }, [spotlightActive, nodes, isDesktop, startSphericalTransition]);

  // J/K / click pool jump (~600ms spherical arc)
  useEffect(() => {
    if (!flyTarget) return;
    const key = flyTarget.join(",");
    if (key !== lastFlyKey.current) {
      lastFlyKey.current = key;
      const offsetX = isDesktop ? -1.4 : 0;
      startSphericalTransition(
        [
          flyTarget[0] + 7.2 + offsetX,
          Math.max(4.2, flyTarget[1] + 2.3),
          flyTarget[2] + 7.2,
        ],
        [flyTarget[0] + offsetX, Math.max(0.8, flyTarget[1] * 0.52), flyTarget[2]],
        0.6,
        -0.07
      );
    }
  }, [flyTarget, isDesktop, startSphericalTransition]);

    useFrame((state, delta) => {
    const cam = state.camera;
    const controls = controlsRef.current;
    if (!controls) return;

    // Smoothly interpolate FOV (36->32 desktop / 44->40 mobile in Spotlight)
    const baseFov = isDesktop
      ? LOOKDEV_CONFIG.desktopFovDeg
      : LOOKDEV_CONFIG.mobileFovDeg;
    const targetFov = spotlightActive ? baseFov - 4 : baseFov;
    if (
      cam instanceof THREE.PerspectiveCamera &&
      Math.abs(currentFovRef.current - targetFov) > 0.01
    ) {
      currentFovRef.current +=
        (targetFov - currentFovRef.current) * Math.min(1, delta * 6.5);
      if (Math.abs(currentFovRef.current - targetFov) <= 0.01) {
        currentFovRef.current = targetFov;
      }
      cam.fov = currentFovRef.current;
      cam.updateProjectionMatrix();
    }

    if (userDraggingRef.current) {
      animRef.current.active = false;
      return;
    }

    const anim = animRef.current;
    if (anim.active) {
      anim.elapsed += delta;
      const t = Math.min(1, anim.elapsed / anim.duration);
      const eased = cubicOut(t);

      const radius = anim.startRadius + (anim.goalRadius - anim.startRadius) * eased;
      const phi =
        anim.startPhi +
        (anim.goalPhi - anim.startPhi) * eased +
        Math.sin(t * Math.PI) * anim.liftRad;
      const theta =
        anim.startTheta + shortestAngleDelta(anim.startTheta, anim.goalTheta) * eased;

      _startTarget.set(anim.startTarget[0], anim.startTarget[1], anim.startTarget[2]);
      _goalTarget.set(anim.goalTarget[0], anim.goalTarget[1], anim.goalTarget[2]);
      _curTarget.lerpVectors(_startTarget, _goalTarget, eased);

      _curSph.set(radius, Math.max(0.15, Math.min(Math.PI * 0.44, phi)), theta);
      _camOffset.setFromSpherical(_curSph);

      cam.position.copy(_curTarget).add(_camOffset);
      controls.target.copy(_curTarget);
      controls.update();

      if (t >= 1) {
        anim.active = false;
      }
      return;
    }

    // Ultra-slow idle drift + subtle pointer micro-parallax after 3.0s idle in 1·ORBIT
    const nowMs = typeof performance !== "undefined" ? performance.now() : 0;
    const idleMs = nowMs - lastInteractionRef.current;
    if (
      preset === "orbit" &&
      !tourActive &&
      hoveredIdx === null &&
      idleMs > 3000
    ) {
      _camOffset.copy(cam.position).sub(controls.target);
      _curSph.setFromVector3(_camOffset);
      _curSph.theta += delta * 0.035;
      if (isDesktop) {
        const px = pointerNormRef.current.x * 0.2;
        const py = pointerNormRef.current.y * 0.14;
        _curSph.theta += px * delta * 0.35;
        _curSph.phi = Math.max(
          0.22,
          Math.min(LOOKDEV_CONFIG.maxPolarAngle, _curSph.phi + py * delta * 0.25)
        );
      }
      _camOffset.setFromSpherical(_curSph);
      cam.position.copy(controls.target).add(_camOffset);
      controls.update();
    }
  });

  return null;
}

function RadarFloor({
  selectedNode,
  spotlightActive,
  isMobile,
}: {
  selectedNode: PoolTopologyNode | null;
  spotlightActive: boolean;
  isMobile: boolean;
}) {
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(60, 60, 1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      uSelectedPos: { value: new THREE.Vector3(0, 0, 0) },
      uHasSelected: { value: 0 },
    }),
    []
  );

  useFrame(() => {
    const m = matRef.current;
    if (!m) return;
    if (selectedNode) {
      (m.uniforms.uSelectedPos.value as THREE.Vector3).set(
        selectedNode.position[0],
        0,
        selectedNode.position[2]
      );
      m.uniforms.uHasSelected.value = 1;
    } else {
      m.uniforms.uHasSelected.value = 0;
    }
  });

  useEffect(() => () => geo.dispose(), [geo]);

  const labelOpacity = spotlightActive ? 0.16 : isMobile ? 0.22 : 0.45;

  return (
    <group>
      <mesh geometry={geo} position={[0, 0, 0]}>
        <shaderMaterial
          ref={matRef}
          vertexShader={FLOOR_VERTEX}
          fragmentShader={FLOOR_FRAGMENT}
          uniforms={uniforms}
        />
      </mesh>
      {/* Subtle sector labels pulled to r = 8.5 so all 4 sit inside 1280x800 orbit frustum */}
      {DEX_SECTORS.map((s) => (
        <Html
          key={s.id}
          position={[Math.cos(s.centerAngle) * 8.5, 0.05, Math.sin(s.centerAngle) * 8.5]}
          center
          style={{ pointerEvents: "none" }}
        >
          <span
            style={{ opacity: labelOpacity }}
            className="whitespace-nowrap font-mono text-[9px] tracking-widest text-[#8A94A6] uppercase transition-opacity duration-200"
          >
            {s.label}
          </span>
        </Html>
      ))}
    </group>
  );
}

function SelectionReticle({ node }: { node: PoolTopologyNode | null }) {
  const bracketGeo = useMemo(() => {
    const g = new THREE.PlaneGeometry(2.3, 2.3, 1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const beamGeo = useMemo(() => new THREE.CylinderGeometry(0.018, 0.018, 1, 8), []);
  const bracketRef = useRef<THREE.Mesh>(null);
  const bracketMatRef = useRef<THREE.ShaderMaterial>(null);
  const beamMatRef = useRef<THREE.ShaderMaterial>(null);

  const bracketUniforms = useMemo(
    () => ({ uColor: { value: new THREE.Color("#38E8B0") } }),
    []
  );
  const beamUniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color("#38E8B0") },
      uBeamHeight: { value: 3.0 },
    }),
    []
  );

  const beamHeight = node ? Math.min(node.stemHeight + 0.9, 5.8) : 1;

  useFrame((_, delta) => {
    if (bracketRef.current) {
      bracketRef.current.rotation.y += delta * 0.45;
    }
    if (node) {
      if (bracketMatRef.current) {
        (bracketMatRef.current.uniforms.uColor.value as THREE.Color).set(node.colorHex);
      }
      if (beamMatRef.current) {
        (beamMatRef.current.uniforms.uColor.value as THREE.Color).set(node.colorHex);
        beamMatRef.current.uniforms.uBeamHeight.value = beamHeight;
      }
    }
  });

  useEffect(() => {
    return () => {
      bracketGeo.dispose();
      beamGeo.dispose();
    };
  }, [bracketGeo, beamGeo]);

  if (!node) return null;

  return (
    <group position={[node.position[0], 0, node.position[2]]}>
      <mesh ref={bracketRef} geometry={bracketGeo} position={[0, 0.025, 0]}>
        <shaderMaterial
          ref={bracketMatRef}
          vertexShader={RETICLE_VERTEX}
          fragmentShader={RETICLE_FRAGMENT}
          uniforms={bracketUniforms}
          transparent
          depthWrite={false}
        />
      </mesh>
      <mesh
        geometry={beamGeo}
        position={[0, beamHeight * 0.5, 0]}
        scale={[1, beamHeight, 1]}
      >
        <shaderMaterial
          ref={beamMatRef}
          vertexShader={BEAM_VERTEX}
          fragmentShader={BEAM_FRAGMENT}
          uniforms={beamUniforms}
          transparent
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

function MonolithSwarm({
  nodes,
  selectedPoolId,
  spotlightActive,
  hoveredIdx,
  onHoverIdx,
  onSelectPool,
}: {
  nodes: PoolTopologyNode[];
  selectedPoolId: string | null;
  spotlightActive: boolean;
  hoveredIdx: number | null;
  onHoverIdx: (idx: number | null) => void;
  onSelectPool: (pool: ScoredSolanaPool) => void;
}) {
  const chassisRef = useRef<THREE.InstancedMesh>(null);
  const apexRef = useRef<THREE.InstancedMesh>(null);
  const ringRef = useRef<THREE.InstancedMesh>(null);
  const anomalyRef = useRef<THREE.InstancedMesh>(null);

  const chassisMatRef = useRef<THREE.ShaderMaterial>(null);
  const ringMatRef = useRef<THREE.ShaderMaterial>(null);
  const anomalyMatRef = useRef<THREE.ShaderMaterial>(null);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colorObj = useMemo(() => new THREE.Color(), []);
  const spotlightMixRef = useRef(0);

  // Geometries with baked per-instance attributes
  const chassisGeo = useMemo(() => {
    const g = new THREE.CylinderGeometry(0.86, 1.0, 1.0, 24);
    g.setAttribute("aColor", new THREE.InstancedBufferAttribute(new Float32Array(MAX_POOLS * 3), 3));
    g.setAttribute("aMeta", new THREE.InstancedBufferAttribute(new Float32Array(MAX_POOLS * 4), 4));
    return g;
  }, []);

  const apexGeo = useMemo(() => new THREE.CylinderGeometry(0.92, 0.86, 0.09, 24), []);

  const ringGeo = useMemo(() => {
    const g = new THREE.PlaneGeometry(3.2, 3.2, 1, 1);
    g.rotateX(-Math.PI / 2);
    g.setAttribute("aColor", new THREE.InstancedBufferAttribute(new Float32Array(MAX_POOLS * 3), 3));
    g.setAttribute("aMeta", new THREE.InstancedBufferAttribute(new Float32Array(MAX_POOLS * 4), 4));
    return g;
  }, []);

  const anomalyGeo = useMemo(() => {
    const g = new THREE.CylinderGeometry(1.22, 1.28, 1.0, 24, 1, true);
    g.setAttribute("aColor", new THREE.InstancedBufferAttribute(new Float32Array(MAX_POOLS * 3), 3));
    g.setAttribute("aMeta", new THREE.InstancedBufferAttribute(new Float32Array(MAX_POOLS * 4), 4));
    return g;
  }, []);

  const apexMat = useMemo(
    () => new THREE.MeshBasicMaterial({ toneMapped: false }),
    []
  );

  const chassisUniforms = useMemo(
    () => ({ uTime: { value: 0 }, uSpotlightMix: { value: 0 } }),
    []
  );
  const ringUniforms = useMemo(
    () => ({ uSpotlightMix: { value: 0 } }),
    []
  );
  const anomalyUniforms = useMemo(
    () => ({ uTime: { value: 0 } }),
    []
  );

  useEffect(() => {
    return () => {
      chassisGeo.dispose();
      apexGeo.dispose();
      ringGeo.dispose();
      anomalyGeo.dispose();
      apexMat.dispose();
    };
  }, [chassisGeo, apexGeo, ringGeo, anomalyGeo, apexMat]);

  useFrame((state, delta) => {
    const targetMix = spotlightActive ? 1 : 0;
    spotlightMixRef.current += (targetMix - spotlightMixRef.current) * Math.min(1, delta * 8.0);
    const t = state.clock.elapsedTime;

    if (chassisMatRef.current) {
      chassisMatRef.current.uniforms.uTime.value = t;
      chassisMatRef.current.uniforms.uSpotlightMix.value = spotlightMixRef.current;
    }
    if (ringMatRef.current) {
      ringMatRef.current.uniforms.uSpotlightMix.value = spotlightMixRef.current;
    }
    if (anomalyMatRef.current) {
      anomalyMatRef.current.uniforms.uTime.value = t;
    }
  });

  useEffect(() => {
    const chMesh = chassisRef.current;
    const apMesh = apexRef.current;
    const rgMesh = ringRef.current;
    const anMesh = anomalyRef.current;
    if (!chMesh || !apMesh || !rgMesh || !anMesh) return;

    const count = Math.min(nodes.length, MAX_POOLS);
    chMesh.count = count;
    apMesh.count = count;
    rgMesh.count = count;
    anMesh.count = count;

    const chColorAttr = chassisGeo.getAttribute("aColor") as THREE.InstancedBufferAttribute;
    const chMetaAttr = chassisGeo.getAttribute("aMeta") as THREE.InstancedBufferAttribute;
    const rgColorAttr = ringGeo.getAttribute("aColor") as THREE.InstancedBufferAttribute;
    const rgMetaAttr = ringGeo.getAttribute("aMeta") as THREE.InstancedBufferAttribute;
    const anColorAttr = anomalyGeo.getAttribute("aColor") as THREE.InstancedBufferAttribute;
    const anMetaAttr = anomalyGeo.getAttribute("aMeta") as THREE.InstancedBufferAttribute;

    for (let i = 0; i < count; i++) {
      const n = nodes[i];
      const isSelected = n.pool.id === selectedPoolId;
      const isTrap = n.anomalyType === 1;
      const scaleYFactor = spotlightActive && !isTrap ? 0.65 : 1.0;
      const h = n.stemHeight * scaleYFactor;

      dummy.position.set(n.position[0], h * 0.5, n.position[2]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(n.radius, h, n.radius);
      dummy.updateMatrix();
      chMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(n.position[0], h + 0.06, n.position[2]);
      dummy.scale.set(n.radius, 1, n.radius);
      dummy.updateMatrix();
      apMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(n.position[0], 0.015, n.position[2]);
      dummy.scale.set(n.radius, 1, n.radius);
      dummy.updateMatrix();
      rgMesh.setMatrixAt(i, dummy.matrix);

      if (n.anomalyType > 0 && (!spotlightActive || isTrap)) {
        dummy.position.set(n.position[0], h * 0.5, n.position[2]);
        dummy.scale.set(n.radius, h, n.radius);
      } else {
        dummy.position.set(n.position[0], -10, n.position[2]);
        dummy.scale.set(0, 0, 0);
      }
      dummy.updateMatrix();
      anMesh.setMatrixAt(i, dummy.matrix);

      colorObj.set(n.colorHex);
      chColorAttr.setXYZ(i, colorObj.r, colorObj.g, colorObj.b);
      rgColorAttr.setXYZ(i, colorObj.r, colorObj.g, colorObj.b);
      anColorAttr.setXYZ(i, colorObj.r, colorObj.g, colorObj.b);

      chMetaAttr.setXYZW(i, n.healthNorm, n.velocityPulse, n.orderFlowSign, n.anomalyType);
      rgMetaAttr.setXYZW(i, n.healthNorm, n.velocityPulse, n.orderFlowSign, n.anomalyType);
      anMetaAttr.setXYZW(i, n.healthNorm, n.velocityPulse, n.orderFlowSign, n.anomalyType);

      if (spotlightActive && !isTrap) {
        colorObj.multiplyScalar(0.22);
      } else if (isSelected || hoveredIdx === i) {
        colorObj.offsetHSL(0, 0, 0.08);
      }
      apMesh.setColorAt(i, colorObj);
    }

    chMesh.instanceMatrix.needsUpdate = true;
    apMesh.instanceMatrix.needsUpdate = true;
    rgMesh.instanceMatrix.needsUpdate = true;
    anMesh.instanceMatrix.needsUpdate = true;
    if (apMesh.instanceColor) apMesh.instanceColor.needsUpdate = true;
    chColorAttr.needsUpdate = true;
    chMetaAttr.needsUpdate = true;
    rgColorAttr.needsUpdate = true;
    rgMetaAttr.needsUpdate = true;
    anColorAttr.needsUpdate = true;
    anMetaAttr.needsUpdate = true;
  }, [
    nodes,
    selectedPoolId,
    spotlightActive,
    hoveredIdx,
    dummy,
    colorObj,
    chassisGeo,
    ringGeo,
    anomalyGeo,
  ]);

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

  const hoveredNode =
    hoveredIdx !== null &&
    nodes[hoveredIdx] &&
    nodes[hoveredIdx].pool.id !== selectedPoolId
      ? nodes[hoveredIdx]
      : null;

  return (
    <group>
      {/* 1. Monolith Chassis */}
      <instancedMesh
        ref={chassisRef}
        args={[chassisGeo, undefined, MAX_POOLS]}
        frustumCulled={false}
        onClick={handleClick}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
      >
        <shaderMaterial
          ref={chassisMatRef}
          vertexShader={MONOLITH_VERTEX}
          fragmentShader={MONOLITH_FRAGMENT}
          uniforms={chassisUniforms}
        />
      </instancedMesh>

      {/* 2. Apex Collar */}
      <instancedMesh
        ref={apexRef}
        args={[apexGeo, apexMat, MAX_POOLS]}
        frustumCulled={false}
        onClick={handleClick}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
      />

      {/* 3. Base Telemetry Ring */}
      <instancedMesh
        ref={ringRef}
        args={[ringGeo, undefined, MAX_POOLS]}
        frustumCulled={false}
      >
        <shaderMaterial
          ref={ringMatRef}
          vertexShader={TELEMETRY_RING_VERTEX}
          fragmentShader={TELEMETRY_RING_FRAGMENT}
          uniforms={ringUniforms}
          transparent
          depthWrite={false}
        />
      </instancedMesh>

      {/* 4. Anomaly Shell */}
      <instancedMesh
        ref={anomalyRef}
        args={[anomalyGeo, undefined, MAX_POOLS]}
        frustumCulled={false}
      >
        <shaderMaterial
          ref={anomalyMatRef}
          vertexShader={ANOMALY_SHELL_VERTEX}
          fragmentShader={ANOMALY_SHELL_FRAGMENT}
          uniforms={anomalyUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </instancedMesh>

      {/* Hover Crosshair Tooltip (unselected monoliths only) */}
      {hoveredNode && (
        <Html
          position={[
            hoveredNode.position[0],
            hoveredNode.stemHeight + 0.55,
            hoveredNode.position[2],
          ]}
          center
          style={{ pointerEvents: "none" }}
        >
          <div className="whitespace-nowrap rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/95 px-2.5 py-1.5 font-mono text-[10px] text-[#ECEFF4] shadow-xl tabular-nums">
            <div className="flex items-center gap-2">
              <span className="font-semibold">{hoveredNode.pool.name}</span>
              <span className="text-[#8A94A6]">
                {formatDexName(hoveredNode.pool.dex)}
              </span>
              <span
                className="rounded-[2px] px-1 py-0.5 font-semibold"
                style={{
                  backgroundColor: `${RISK_BAND_COLORS[hoveredNode.pool.riskBand]}22`,
                  color: RISK_BAND_COLORS[hoveredNode.pool.riskBand],
                }}
              >
                {hoveredNode.pool.survivalScore}
              </span>
            </div>
            <div className="mt-0.5 text-[#8A94A6]">
              TVL ${Math.round(hoveredNode.pool.liquidityUsd).toLocaleString("en-US")} · Clip $
              {hoveredNode.pool.avgClipUsd.toFixed(2)}
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}

/**
 * Projects capped smart 3D callout pins strictly from monolith world transform after
 * controls.update() & stageGroup.updateWorldMatrix(true, false), writing directly to
 * sibling DOM refs (no <Html fullscreen> offset bugs, default R3F render priority 0).
 */
function CalloutProjector({
  priorityNodes,
  selectedPoolId,
  spotlightActive,
  isDesktop,
  stageGroupRef,
  controlsRef,
  onPinUpdate,
}: {
  priorityNodes: PoolTopologyNode[];
  selectedPoolId: string | null;
  spotlightActive: boolean;
  isDesktop: boolean;
  stageGroupRef: React.RefObject<THREE.Group | null>;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  onPinUpdate: (
    id: string,
    opacity: string,
    transform?: string,
    showStem?: boolean
  ) => void;
}) {
  const { camera, gl } = useThree();
  const projVec = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    if (controlsRef.current) {
      controlsRef.current.update();
    }
    if (stageGroupRef.current) {
      stageGroupRef.current.updateWorldMatrix(true, false);
    }
    camera.updateMatrixWorld();

    const rect = gl.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const padX = isDesktop ? 16 : 12;
    const minY = isDesktop ? 64 : 96;
    const maxY = isDesktop ? rect.height - 56 : rect.height - 156;

    let cardRect: DOMRect | null = null;
    if (isDesktop && typeof document !== "undefined") {
      const drawerEl = document.querySelector('aside[aria-label="Pool Insight Drawer"]');
      if (drawerEl) {
        cardRect = drawerEl.getBoundingClientRect();
      }
    }

    const boxes: Array<{ x: number; y: number; w: number; h: number }> = [];

    for (let i = 0; i < priorityNodes.length; i++) {
      const n = priorityNodes[i];
      const isSel = n.pool.id === selectedPoolId;
      const isTrap = n.anomalyType === 1;
      const h = spotlightActive && !isTrap ? n.stemHeight * 0.65 : n.stemHeight;
      const worldY = isSel ? Math.min(h + 0.9, 5.8) + 0.12 : h + 0.35;

      projVec.set(n.position[0], worldY, n.position[2]);
      if (stageGroupRef.current) {
        projVec.applyMatrix4(stageGroupRef.current.matrixWorld);
      }
      projVec.project(camera);

      if (projVec.z > 1) {
        onPinUpdate(n.pool.id, "0");
        continue;
      }

      const rawX = (projVec.x * 0.5 + 0.5) * rect.width;
      const rawY = (-projVec.y * 0.5 + 0.5) * rect.height;

      const elW = 124;
      const elH = 26;
      const halfW = elW * 0.5;

      const clampedX = Math.min(rect.width - padX - halfW, Math.max(padX + halfW, rawX));
      let clampedY = Math.min(maxY, Math.max(minY + elH, rawY));
      const showStem = !isSel && Math.abs(clampedX - rawX) <= 16;

      if (!isSel && cardRect) {
        const halo = 14;
        const left = clampedX - halfW;
        const right = clampedX + halfW;
        const top = clampedY - elH;
        const bottom = clampedY;
        const overlapsCard =
          right > cardRect.left - halo &&
          left < cardRect.right + halo &&
          bottom > cardRect.top - halo &&
          top < cardRect.bottom + halo;

        if (overlapsCard) {
          const nudgeTargetY = cardRect.top - halo;
          if (clampedY - nudgeTargetY <= 28 && nudgeTargetY >= minY + elH) {
            clampedY = nudgeTargetY;
          } else {
            onPinUpdate(n.pool.id, "0");
            continue;
          }
        }
      }

      const candidate = { x: clampedX - halfW, y: clampedY - elH, w: elW, h: elH };
      const collides =
        !isSel &&
        boxes.some(
          (b) =>
            candidate.x < b.x + b.w + 6 &&
            candidate.x + candidate.w + 6 > b.x &&
            candidate.y < b.y + b.h + 4 &&
            candidate.y + candidate.h + 4 > b.y
        );

      if (collides) {
        onPinUpdate(n.pool.id, "0");
        continue;
      }

      boxes.push(candidate);
      onPinUpdate(
        n.pool.id,
        "1",
        `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0) translate(-50%, -100%)`,
        showStem
      );
    }
  });

  return null;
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
    <div className="flex h-full w-full items-center justify-center bg-[#050709] p-6 pt-32 pb-24">
      <div className="max-h-full w-full max-w-4xl overflow-auto rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]">
        <div className="border-b border-[#1C2127] px-4 py-2 font-mono text-xs text-[#8A94A6] uppercase">
          2D Terminal Fallback (WebGL Context Unavailable)
        </div>
        <table className="w-full text-left font-mono text-xs tabular-nums">
          <thead className="border-b border-[#1C2127] text-[11px] text-[#8A94A6] uppercase">
            <tr>
              <th className="px-4 py-2">Pool</th>
              <th className="px-4 py-2">DEX</th>
              <th className="px-4 py-2">TVL</th>
              <th className="px-4 py-2">Avg Clip</th>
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
                <td className="px-4 py-2 text-[#8A94A6]">{formatDexName(p.dex)}</td>
                <td className="px-4 py-2">${Math.round(p.liquidityUsd).toLocaleString("en-US")}</td>
                <td className="px-4 py-2">${p.avgClipUsd.toFixed(2)}</td>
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
  spotlightActive = false,
  tourActive = false,
  tourStep = -1,
  onUserInterrupt,
  onSelectPool,
  cameraPreset,
  flyTarget,
}: {
  pools: ScoredSolanaPool[];
  selectedPoolId: string | null;
  spotlightActive?: boolean;
  tourActive?: boolean;
  tourStep?: number;
  onUserInterrupt?: () => void;
  onSelectPool: (pool: ScoredSolanaPool) => void;
  cameraPreset: CameraPreset;
  flyTarget: [number, number, number] | null;
}) {
  const nodes = useMemo(() => computePoolTopologyLayout(pools), [pools]);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [isDesktop, setIsDesktop] = useState(true);
  const [contextLost, setContextLost] = useState(false);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const stageGroupRef = useRef<THREE.Group | null>(null);
  const userDraggingRef = useRef(false);
  const lastInteractionRef = useRef<number>(0);
  const pointerNormRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pinRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const stemRefs = useRef<Record<string, HTMLSpanElement | null>>({});

  const maxPins = isDesktop ? 5 : 3;
  const priorityNodes = useMemo(() => {
    const picked: PoolTopologyNode[] = [];
    const seen = new Set<string>();
    const selected = nodes.find((n) => n.pool.id === selectedPoolId);
    if (selected) {
      picked.push(selected);
      seen.add(selected.pool.id);
    }
    const traps = nodes.filter(
      (n) => !seen.has(n.pool.id) && n.pool.divergenceSignal === "STEALTH_DISTRIBUTION"
    );
    for (const t of traps) {
      if (picked.length >= maxPins) break;
      picked.push(t);
      seen.add(t.pool.id);
    }
    const remaining = [...nodes]
      .filter((n) => !seen.has(n.pool.id))
      .sort((a, b) => b.pool.liquidityUsd - a.pool.liquidityUsd);
    for (const r of remaining) {
      if (picked.length >= maxPins) break;
      picked.push(r);
      seen.add(r.pool.id);
    }
    return picked;
  }, [nodes, selectedPoolId, maxPins]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.pool.id === selectedPoolId) ?? null,
    [nodes, selectedPoolId]
  );

  const handlePinUpdate = useMemo(
    () => (id: string, opacity: string, transform?: string, showStem?: boolean) => {
      const el = pinRefs.current[id];
      if (!el) return;
      el.style.opacity = opacity;
      if (transform) el.style.transform = transform;
      const stemEl = stemRefs.current[id];
      if (stemEl && showStem !== undefined) {
        stemEl.style.display = showStem ? "block" : "none";
      }
    },
    []
  );

  useEffect(() => {
    lastInteractionRef.current = performance.now();
    const updateSize = () => setIsDesktop(window.innerWidth >= 1024);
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
      <div
        className="relative h-full w-full"
        onPointerMove={(e) => {
          lastInteractionRef.current = performance.now();
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            pointerNormRef.current.x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
            pointerNormRef.current.y = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
          }
        }}
        onWheel={() => {
          lastInteractionRef.current = performance.now();
          onUserInterrupt?.();
        }}
      >
        <Canvas
          dpr={[1, 2]}
          gl={{
            antialias: true,
            powerPreference: "high-performance",
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: LOOKDEV_CONFIG.toneMappingExposure,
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
            fov={isDesktop ? LOOKDEV_CONFIG.desktopFovDeg : LOOKDEV_CONFIG.mobileFovDeg}
            near={0.1}
            far={120}
          />
          <color attach="background" args={[LOOKDEV_CONFIG.voidHex]} />
          <fogExp2 attach="fog" args={[LOOKDEV_CONFIG.voidHex, 0.022]} />
          <StudioEnvironmentIBL />
          <PerformanceTelemetry />

          <group ref={stageGroupRef}>
            <RadarFloor
              selectedNode={selectedNode}
              spotlightActive={spotlightActive}
              isMobile={!isDesktop}
            />
            <SelectionReticle node={selectedNode} />
            <MonolithSwarm
              nodes={nodes}
              selectedPoolId={selectedPoolId}
              spotlightActive={spotlightActive}
              hoveredIdx={hoveredIdx}
              onHoverIdx={setHoveredIdx}
              onSelectPool={onSelectPool}
            />
          </group>
          <CameraRig
            preset={cameraPreset}
            flyTarget={flyTarget}
            spotlightActive={spotlightActive}
            tourActive={tourActive}
            tourStep={tourStep}
            hoveredIdx={hoveredIdx}
            nodes={nodes}
            isDesktop={isDesktop}
            controlsRef={controlsRef}
            userDraggingRef={userDraggingRef}
            lastInteractionRef={lastInteractionRef}
            pointerNormRef={pointerNormRef}
          />
          <CalloutProjector
            priorityNodes={priorityNodes}
            selectedPoolId={selectedPoolId}
            spotlightActive={spotlightActive}
            isDesktop={isDesktop}
            stageGroupRef={stageGroupRef}
            controlsRef={controlsRef}
            onPinUpdate={handlePinUpdate}
          />
          <OrbitControls
            ref={controlsRef}
            enableDamping
            dampingFactor={0.07}
            minDistance={LOOKDEV_CONFIG.minDistance}
            maxDistance={LOOKDEV_CONFIG.maxDistance}
            maxPolarAngle={LOOKDEV_CONFIG.maxPolarAngle}
            onStart={() => {
              userDraggingRef.current = true;
              lastInteractionRef.current = performance.now();
              onUserInterrupt?.();
            }}
            onEnd={() => {
              userDraggingRef.current = false;
              lastInteractionRef.current = performance.now();
            }}
          />
        </Canvas>

        {/* Sibling DOM Pin Overlay (exact CSS pixel coordinates) */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {priorityNodes.map((n) => {
            const isSel = n.pool.id === selectedPoolId;
            const color = RISK_BAND_COLORS[n.pool.riskBand];
            return (
              <button
                key={n.pool.id}
                ref={(el) => {
                  pinRefs.current[n.pool.id] = el;
                }}
                type="button"
                onClick={() => onSelectPool(n.pool)}
                style={{ opacity: 0 }}
                className="pointer-events-auto absolute top-0 left-0 flex flex-col items-center transition-opacity duration-150"
              >
                <span
                  style={{ borderColor: isSel ? color : "#1C2127" }}
                  className="flex items-center gap-1.5 whitespace-nowrap rounded-[2px] border bg-[#0A0C0E]/94 px-1.5 py-0.5 font-mono text-[10px] text-[#ECEFF4] shadow-lg tabular-nums"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-[1px]"
                    style={{ backgroundColor: color }}
                  />
                  <span className="font-semibold">{n.pool.name}</span>
                  <span style={{ color }}>{n.pool.survivalScore}</span>
                </span>
                <span
                  ref={(el) => {
                    stemRefs.current[n.pool.id] = el;
                  }}
                  className="h-2.5 w-px"
                  style={{
                    display: isSel ? "none" : "block",
                    backgroundColor: isSel ? color : "#293c53",
                  }}
                />
              </button>
            );
          })}
        </div>
      </div>
    </CanvasErrorBoundary>
  );
}
