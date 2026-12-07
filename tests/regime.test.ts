import { describe, expect, it } from "vitest";
import { SOLANA_POOLS_FIXTURE } from "@/lib/coingecko/fixtures";
import { computeMarketRegime } from "@/lib/coingecko/regime";
import { transformPoolRecords } from "@/lib/coingecko/schema";

describe("computeMarketRegime", () => {
  it("computes cross-pool regime metrics, stealth trap count, and headline", () => {
    const pools = transformPoolRecords(
      SOLANA_POOLS_FIXTURE,
      Date.parse("2026-12-07T06:48:00Z")
    );
    const regime = computeMarketRegime(pools);

    expect(regime.poolCount).toBe(pools.length);
    expect(regime.stealthTrapCount).toBe(1);
    expect(regime.greenPct).toBe(67);
    expect(regime.dominantDexSharePct).toBeGreaterThan(0);
    expect(regime.headline).toContain("stealth trap");
  });

  it("handles empty arrays cleanly", () => {
    const empty = computeMarketRegime([]);
    expect(empty.poolCount).toBe(0);
    expect(empty.stealthTrapCount).toBe(0);
  });
});
