import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { SOLANA_POOLS_FIXTURE } from "@/lib/coingecko/fixtures";
import {
  CoinGeckoOnchainPoolsResponseSchema,
  scoreSolanaPool,
  transformPoolRecords,
} from "@/lib/coingecko/schema";
import { clearPoolsCache, GET } from "@/app/api/solana/pools/route";

describe("CoinGecko Solana onchain schema & scoring", () => {
  afterEach(() => {
    clearPoolsCache();
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_API_TIER;
  });

  it("parses valid CoinGecko Solana fixture payload with Zod", () => {
    const parsed = CoinGeckoOnchainPoolsResponseSchema.safeParse(SOLANA_POOLS_FIXTURE);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.data.length).toBeGreaterThanOrEqual(5);
    }
  });

  it("rejects malformed payloads missing pool data array", () => {
    const parsed = CoinGeckoOnchainPoolsResponseSchema.safeParse({ pools: [] });
    expect(parsed.success).toBe(false);
  });

  it("computes velocity, FDV/liquidity danger flag, and buy/sell imbalance accurately", () => {
    const fixedNow = Date.parse("2026-12-07T04:55:00Z");
    const scored = transformPoolRecords(SOLANA_POOLS_FIXTURE, fixedNow);

    const drift = scored.find((p) => p.name === "DRIFT / USDC");
    expect(drift).toBeDefined();
    expect(drift!.volumeLiquidityVelocity).toBeCloseTo(1640000 / 920000, 2);
    expect(drift!.buySellImbalance).toBeGreaterThan(0);
    expect(drift!.dex).toBe("meteora");

    const rug = scored.find((p) => p.name === "RUGME / SOL");
    expect(rug).toBeDefined();
    expect(rug!.fdvDangerFlag).toBe(true);
    expect(rug!.buySellImbalance).toBeLessThan(-0.4);
    expect(rug!.riskBand).toBe("rug_risk");
    expect(rug!.survivalScore).toBeLessThan(42);
  });

  it("flags healthy pool when liquidity is deep and FDV ratio is reasonable", () => {
    const fixedNow = Date.parse("2026-12-07T04:55:00Z");
    const healthyPool = scoreSolanaPool(
      {
        id: "solana_healthy_test",
        type: "pool",
        attributes: {
          name: "TEST / USDC",
          address: "TestPool111111111111111111111111111111111",
          pool_created_at: "2025-01-01T00:00:00Z",
          base_token_price_usd: "2.50",
          fdv_usd: "12000000",
          reserve_in_usd: "1500000",
          volume_usd: { h24: "2250000" },
          price_change_percentage: { h24: "5.2" },
          transactions: { h24: { buys: 1400, sells: 1100 } },
        },
        relationships: {
          dex: { data: { id: "orca", type: "dex" } },
        },
      },
      fixedNow
    );

    expect(healthyPool.volumeLiquidityVelocity).toBe(1.5);
    expect(healthyPool.fdvLiquidityRatio).toBe(8);
    expect(healthyPool.fdvDangerFlag).toBe(false);
    expect(healthyPool.riskBand).toBe("healthy");
    expect(healthyPool.survivalScore).toBeGreaterThanOrEqual(68);
  });

  it("serves fixture data with 60s cache and CoinGecko attribution when COINGECKO_API_KEY is unset", async () => {
    const req1 = new NextRequest("http://localhost:3000/api/solana/pools?limit=4");
    const res1 = await GET(req1);
    expect(res1.status).toBe(200);
    const json1 = await res1.json();
    expect(json1.source).toBe("fixture");
    expect(json1.pools).toHaveLength(4);
    expect(json1.attribution.text).toBe(
      "Powered by Coingecko API | On-chain data provided by GeckoTerminal"
    );

    const req2 = new NextRequest("http://localhost:3000/api/solana/pools?limit=4");
    const res2 = await GET(req2);
    const json2 = await res2.json();
    expect(json2.source).toBe("cache");
    expect(json2.originSource).toBe("fixture");
    expect(json2.pools).toHaveLength(4);
  });
});
