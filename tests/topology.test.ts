import { describe, expect, it } from "vitest";
import { SOLANA_POOLS_FIXTURE } from "@/lib/coingecko/fixtures";
import { transformPoolRecords } from "@/lib/coingecko/schema";
import {
  computeBoundingCameraPose,
  computePoolTopologyLayout,
  RISK_BAND_COLORS,
} from "@/lib/coingecko/topology";

describe("computePoolTopologyLayout", () => {
  it("maps healthy pools closer to core, stealth traps to outer rim, and clamps heights [0.55, 4.8]", () => {
    const pools = transformPoolRecords(
      SOLANA_POOLS_FIXTURE,
      Date.parse("2026-12-07T10:40:00Z")
    );
    const nodes = computePoolTopologyLayout(pools);

    expect(nodes).toHaveLength(pools.length);

    for (const n of nodes) {
      expect(n.stemHeight).toBeGreaterThanOrEqual(0.55);
      expect(n.stemHeight).toBeLessThanOrEqual(4.8);
      expect(n.radius).toBeGreaterThanOrEqual(0.18);
      expect(n.radius).toBeLessThanOrEqual(0.34);
    }

    const solNode = nodes.find((n) => n.pool.name === "SOL / USDC");
    const qiNode = nodes.find((n) => n.pool.name === "QI / SOL");
    expect(solNode).toBeDefined();
    expect(qiNode).toBeDefined();

    // Deeper liquidity sits taller
    expect(solNode!.stemHeight).toBeGreaterThan(qiNode!.stemHeight);

    // Healthier pool sits closer to core than Stealth Trap
    const solDist = Math.hypot(solNode!.position[0], solNode!.position[2]);
    const qiDist = Math.hypot(qiNode!.position[0], qiNode!.position[2]);
    expect(solDist).toBeLessThan(qiDist);

    expect(qiNode!.anomalyType).toBe(1);
    expect(qiNode!.colorHex).toBe(RISK_BAND_COLORS.rug_risk);
  });

  it("computes bounding camera pose with +14% desktop offset", () => {
    const pools = transformPoolRecords(
      SOLANA_POOLS_FIXTURE,
      Date.parse("2026-12-07T10:40:00Z")
    );
    const nodes = computePoolTopologyLayout(pools);
    const desktopPose = computeBoundingCameraPose(nodes, 36, 1280 / 800, true);
    const mobilePose = computeBoundingCameraPose(nodes, 44, 390 / 844, false);

    expect(desktopPose.target[0]).toBeLessThan(0);
    expect(mobilePose.target[0]).toBe(0);
    expect(computePoolTopologyLayout([])).toEqual([]);
  });
});
