import { DEX_SECTORS, LOOKDEV_CONFIG } from "@/lib/scene/lookdevConfig";
import type { RiskBand, ScoredSolanaPool } from "./schema";

export interface PoolTopologyNode {
  pool: ScoredSolanaPool;
  position: [number, number, number];
  radius: number;
  stemHeight: number;
  velocityPulse: number;
  healthNorm: number;
  orderFlowSign: number;
  anomalyType: 0 | 1 | 2; // 0 = none, 1 = stealth_distribution, 2 = bot_inflated
  colorHex: string;
}

export const RISK_BAND_COLORS: Record<RiskBand, string> = {
  healthy: LOOKDEV_CONFIG.riskColors.healthy,
  watch: LOOKDEV_CONFIG.riskColors.watch,
  rug_risk: LOOKDEV_CONFIG.riskColors.rug_risk,
};

function getSectorIndex(dex: string): number {
  const lower = dex.toLowerCase();
  if (lower.includes("pump")) return 0;
  if (lower.includes("orca")) return 1;
  if (lower.includes("raydium")) return 2;
  return 3;
}

/**
 * Deterministic 3D spatial encoding:
 * - Radial distance = inverted Health Score (100 - score): Healthy core -> Rug Risk rim
 * - Angular sector = DEX venue (4 radial wedges)
 * - Height (Y) = log1p(TVL) clamped to [0.55, 4.8]
 * - Radius = log1p(24h Vol) mapped to [0.18, 0.34]
 */
export function computePoolTopologyLayout(pools: ScoredSolanaPool[]): PoolTopologyNode[] {
  if (pools.length === 0) return [];

  const sectorBuckets: number[] = [0, 0, 0, 0];
  const sectorTotals: number[] = [0, 0, 0, 0];
  for (const p of pools) {
    sectorTotals[getSectorIndex(p.dex)] += 1;
  }

  return pools.map((pool) => {
    const sectorIdx = getSectorIndex(pool.dex);
    const slot = sectorBuckets[sectorIdx];
    sectorBuckets[sectorIdx] += 1;
    const totalInSector = Math.max(1, sectorTotals[sectorIdx]);

    const invHealth = Math.min(100, Math.max(0, 100 - pool.survivalScore));
    const radialDist = Number((1.6 + (invHealth / 100) * 10.6).toFixed(3));

    const wedgeSpan = Math.PI * 0.42;
    const sectorBase = DEX_SECTORS[sectorIdx].centerAngle;
    const frac = totalInSector === 1 ? 0 : slot / (totalInSector - 1) - 0.5;
    const angle = sectorBase + frac * wedgeSpan;

    const x = Number((Math.cos(angle) * radialDist).toFixed(3));
    const z = Number((Math.sin(angle) * radialDist).toFixed(3));

    // Height: log1p(TVL) clamped to [0.55, 4.8]
    const tvlLog = Math.log1p(Math.max(0, pool.liquidityUsd));
    const tvlNorm = Math.min(1, Math.max(0, (tvlLog - 7.5) / 9.2));
    const stemHeight = Number((0.55 + tvlNorm * 4.25).toFixed(3));

    // Radius: log1p(24h Vol) mapped to [0.18, 0.34]
    const volLog = Math.log1p(Math.max(0, pool.volume24hUsd));
    const volNorm = Math.min(1, Math.max(0, (volLog - 8.5) / 9.5));
    const radius = Number((0.18 + volNorm * 0.16).toFixed(3));

    const velocityPulse = Number(
      Math.min(1.0, Math.max(0.15, Math.log1p(pool.volumeLiquidityVelocity) / 3.4)).toFixed(3)
    );

    const anomalyType: 0 | 1 | 2 =
      pool.divergenceSignal === "STEALTH_DISTRIBUTION"
        ? 1
        : pool.botWashTag === "BOT_INFLATED"
          ? 2
          : 0;

    return {
      pool,
      position: [x, stemHeight, z],
      radius,
      stemHeight,
      velocityPulse,
      healthNorm: Number((pool.survivalScore / 100).toFixed(3)),
      orderFlowSign: pool.buySellImbalance >= 0 ? 1 : -1,
      anomalyType,
      colorHex: RISK_BAND_COLORS[pool.riskBand],
    };
  });
}

export function computeBoundingCameraPose(
  nodes: PoolTopologyNode[],
  fovDeg: number,
  aspect: number,
  isDesktop: boolean
): { pos: [number, number, number]; target: [number, number, number] } {
  if (nodes.length === 0) {
    return { pos: [15.5, 11.5, 15.5], target: [isDesktop ? -1.4 : 0, 1.5, 0] };
  }

  let maxR = 4.0;
  let maxH = 2.0;
  for (const n of nodes) {
    const r = Math.hypot(n.position[0], n.position[2]);
    if (r > maxR) maxR = r;
    if (n.stemHeight > maxH) maxH = n.stemHeight;
  }

  const boundingRadius = Math.hypot(maxR, maxH * 0.5) * 1.15;
  const halfFovRad = ((fovDeg * Math.PI) / 180) * 0.5;
  const sinHalf = Math.max(0.18, Math.sin(halfFovRad));
  const dist = Math.min(
    LOOKDEV_CONFIG.maxDistance - 2,
    Math.max(LOOKDEV_CONFIG.minDistance + 4, (boundingRadius / sinHalf) / Math.min(1, aspect))
  );

  // Offset target slightly left in world X when looking from +X/+Z so monoliths sit +14% right on desktop
  const targetOffsetX = isDesktop ? -dist * LOOKDEV_CONFIG.desktopTargetOffsetXRatio * 0.5 : 0;
  const elev = dist * 0.52;
  const horiz = dist * 0.62;

  return {
    pos: [Number((horiz + targetOffsetX).toFixed(2)), Number(elev.toFixed(2)), Number(horiz.toFixed(2))],
    target: [Number(targetOffsetX.toFixed(2)), Number((maxH * 0.3).toFixed(2)), 0],
  };
}
