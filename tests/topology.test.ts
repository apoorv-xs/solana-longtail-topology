import { describe, expect, it } from "vitest";
import { SOLANA_POOLS_FIXTURE } from "@/lib/coingecko/fixtures";
import { transformPoolRecords } from "@/lib/coingecko/schema";
import { computePoolTopologyLayout, RISK_BAND_COLORS } from "@/lib/coingecko/topology";

describe("computePoolTopologyLayout", () => {
  it("maps healthy pools closer to core and elevates deeper liquidity pools", () => {
    const pools = transformPoolRecords(
      SOLANA_POOLS_FIXTURE,
      Date.parse("2026-12-07T05:00:00Z")
    );
    const nodes = computePoolTopologyLayout(pools);

    expect(nodes).toHaveLength(pools.length);

    const solNode = nodes.find((n) => n.pool.name === "SOL / USDC");
    const rugNode = nodes.find((n) => n.pool.name === "RUGME / SOL");
    expect(solNode).toBeDefined();
    expect(rugNode).toBeDefined();

    // Deeper liquidity sits higher on Y
    expect(solNode!.position[1]).toBeGreaterThan(rugNode!.position[1]);

    // Healthy pool sits closer to origin than rug_risk pool
    const solDist = Math.hypot(solNode!.position[0], solNode!.position[2]);
    const rugDist = Math.hypot(rugNode!.position[0], rugNode!.position[2]);
    expect(solDist).toBeLessThan(rugDist);

    expect(solNode!.colorHex).toBe(RISK_BAND_COLORS[solNode!.pool.riskBand]);
    expect(rugNode!.colorHex).toBe(RISK_BAND_COLORS.rug_risk);
  });

  it("handles empty pool arrays gracefully", () => {
    expect(computePoolTopologyLayout([])).toEqual([]);
  });
});
