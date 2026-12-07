import type { RiskBand, ScoredSolanaPool } from "./schema";

export type AgeFilter = "all" | "24h" | "7d" | "mature";
export type MinLiquidityFilter = 0 | 10_000 | 50_000 | 250_000;

export interface PoolFilterState {
  riskBand: "all" | RiskBand;
  stealthTrapsOnly: boolean;
  age: AgeFilter;
  minLiquidity: MinLiquidityFilter;
  dex: string;
}

export const DEFAULT_POOL_FILTERS: PoolFilterState = {
  riskBand: "all",
  stealthTrapsOnly: false,
  age: "all",
  minLiquidity: 0,
  dex: "all",
};

export function filterSolanaPools(
  pools: ScoredSolanaPool[],
  filters: PoolFilterState
): ScoredSolanaPool[] {
  return pools.filter((pool) => {
    if (filters.stealthTrapsOnly && pool.divergenceSignal !== "STEALTH_DISTRIBUTION") {
      return false;
    }
    if (filters.riskBand !== "all" && pool.riskBand !== filters.riskBand) {
      return false;
    }
    if (pool.liquidityUsd < filters.minLiquidity) {
      return false;
    }
    if (filters.dex !== "all" && pool.dex !== filters.dex) {
      return false;
    }
    if (filters.age !== "all") {
      if (pool.ageHours === null) return false;
      if (filters.age === "24h" && pool.ageHours > 24) return false;
      if (filters.age === "7d" && pool.ageHours > 168) return false;
      if (filters.age === "mature" && pool.ageHours < 168) return false;
    }
    return true;
  });
}
