import type { RiskBand, ScoredSolanaPool } from "./schema";

export interface PoolTopologyNode {
  pool: ScoredSolanaPool;
  position: [number, number, number];
  radius: number;
  stemHeight: number;
  velocityPulse: number;
  colorHex: string;
}

export const RISK_BAND_COLORS: Record<RiskBand, string> = {
  healthy: "#2dd4a8",
  watch: "#e5a93b",
  rug_risk: "#d9534f",
};

/**
 * Maps scored Solana pools into a deterministic 3D radial topology:
 * - Radius: survivalScore (healthy inner core -> rug_risk outer frontier)
 * - Elevation (Y): log-scaled liquidity depth
 * - Velocity pulse: 24h volume-to-liquidity turnover
 */
export function computePoolTopologyLayout(pools: ScoredSolanaPool[]): PoolTopologyNode[] {
  if (pools.length === 0) return [];

  const sorted = [...pools].sort((a, b) => b.survivalScore - a.survivalScore);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  return sorted.map((pool, index) => {
    const scoreNorm = Math.min(1, Math.max(0, pool.survivalScore / 100));
    const baseRadius = 2.6 + (1 - scoreNorm) * 10.5;
    const jitter = (index % 3) * 0.45;
    const radialDist = baseRadius + jitter;
    const angle = index * goldenAngle;

    const x = Number((Math.cos(angle) * radialDist).toFixed(3));
    const z = Number((Math.sin(angle) * radialDist).toFixed(3));

    const liqClamped = Math.max(pool.liquidityUsd, 1_000);
    const liqLog = Math.log10(liqClamped);
    // Map $1k (3) .. $20M (7.3) -> height 1.2 .. 7.8
    const y = Number(Math.min(8.2, Math.max(1.2, 1.2 + ((liqLog - 3) / 4.3) * 6.6)).toFixed(3));

    const radius = Number(
      Math.min(0.68, Math.max(0.28, 0.28 + ((liqLog - 3) / 4.3) * 0.4)).toFixed(3)
    );

    const velocityPulse = Number(
      Math.min(1.0, Math.max(0.2, Math.log1p(pool.volumeLiquidityVelocity) / 3.2)).toFixed(3)
    );

    return {
      pool,
      position: [x, y, z],
      radius,
      stemHeight: y,
      velocityPulse,
      colorHex: RISK_BAND_COLORS[pool.riskBand],
    };
  });
}
