import { describe, expect, it } from "vitest";
import { SOLANA_POOLS_FIXTURE } from "@/lib/coingecko/fixtures";
import { DEFAULT_POOL_FILTERS, filterSolanaPools } from "@/lib/coingecko/filters";
import { transformPoolRecords } from "@/lib/coingecko/schema";

describe("filterSolanaPools", () => {
  const fixedNow = Date.parse("2026-12-07T05:00:00Z");
  const pools = transformPoolRecords(SOLANA_POOLS_FIXTURE, fixedNow);

  it("returns all pools with default filters", () => {
    expect(filterSolanaPools(pools, DEFAULT_POOL_FILTERS)).toHaveLength(pools.length);
  });

  it("filters by riskBand and minLiquidity", () => {
    const rugOnly = filterSolanaPools(pools, {
      ...DEFAULT_POOL_FILTERS,
      riskBand: "rug_risk",
    });
    expect(rugOnly.every((p) => p.riskBand === "rug_risk")).toBe(true);
    expect(rugOnly.length).toBeGreaterThanOrEqual(1);

    const deepOnly = filterSolanaPools(pools, {
      ...DEFAULT_POOL_FILTERS,
      minLiquidity: 250_000,
    });
    expect(deepOnly.every((p) => p.liquidityUsd >= 250_000)).toBe(true);
  });

  it("filters by pool age (< 24h vs mature 7d+)", () => {
    const fresh = filterSolanaPools(pools, {
      ...DEFAULT_POOL_FILTERS,
      age: "24h",
    });
    expect(fresh.every((p) => (p.ageHours ?? Infinity) <= 24)).toBe(true);

    const mature = filterSolanaPools(pools, {
      ...DEFAULT_POOL_FILTERS,
      age: "mature",
    });
    expect(mature.every((p) => (p.ageHours ?? 0) >= 168)).toBe(true);
  });
});
