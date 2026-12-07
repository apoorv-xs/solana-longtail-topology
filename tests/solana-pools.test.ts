import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { SOLANA_POOLS_FIXTURE } from "@/lib/coingecko/fixtures";
import {
  CoinGeckoOnchainPoolsResponseSchema,
  scoreSolanaPool,
  transformPoolRecords,
} from "@/lib/coingecko/schema";
import { clearPoolsCache, GET } from "@/app/api/solana/pools/route";

describe("CoinGecko Solana onchain schema & quant scoring", () => {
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

  it("triggers STEALTH_DISTRIBUTION hard-cap (<= 35) and BOT_INFLATED on QI / SOL crash", () => {
    const fixedNow = Date.parse("2026-12-07T06:48:00Z");
    const scored = transformPoolRecords(SOLANA_POOLS_FIXTURE, fixedNow);

    const qi = scored.find((p) => p.name === "QI / SOL");
    expect(qi).toBeDefined();
    expect(qi!.divergenceSignal).toBe("STEALTH_DISTRIBUTION");
    expect(qi!.botWashTag).toBe("BOT_INFLATED");
    expect(qi!.avgClipUsd).toBeLessThan(15);
    expect(qi!.buysPerWallet).toBeGreaterThan(12);
    expect(qi!.momentumDecayTag).toBe("EXHAUSTED");
    expect(qi!.decayRatio).toBeLessThan(0.35);
    expect(qi!.survivalScore).toBeLessThanOrEqual(35);
    expect(qi!.riskBand).toBe("rug_risk");
    expect(qi!.thesis).toContain("Stealth distribution:");
  });

  it("classifies organic deep pool with accelerating 1h momentum accurately", () => {
    const fixedNow = Date.parse("2026-12-07T06:48:00Z");
    const organic = scoreSolanaPool(
      {
        id: "solana_organic_test",
        type: "pool",
        attributes: {
          name: "TEST / USDC",
          address: "TestPool111111111111111111111111111111111",
          pool_created_at: "2025-01-01T00:00:00Z",
          base_token_price_usd: "2.50",
          fdv_usd: "12000000",
          reserve_in_usd: "1500000",
          volume_usd: { h24: "2250000", h6: "700000", h1: "180000" },
          price_change_percentage: { h24: "8.4" },
          transactions: { h24: { buys: 1400, sells: 1100, buyers: 950, sellers: 800 } },
        },
        relationships: {
          dex: { data: { id: "orca", type: "dex" } },
        },
      },
      fixedNow
    );

    expect(organic.botWashTag).toBe("ORGANIC");
    expect(organic.avgClipUsd).toBeGreaterThan(75);
    expect(organic.momentumDecayTag).toBe("ACCELERATING");
    expect(organic.decayRatio).toBeGreaterThan(1.5);
    expect(organic.riskBand).toBe("healthy");
    expect(organic.survivalScore).toBeGreaterThanOrEqual(68);
  });

  it("serves fixture with no-store & X-Data-Source: fixture when API key is unset", async () => {
    const req1 = new NextRequest("http://localhost:3000/api/solana/pools?limit=4");
    const res1 = await GET(req1);
    expect(res1.status).toBe(200);
    expect(res1.headers.get("X-Data-Source")).toBe("fixture");
    expect(res1.headers.get("Cache-Control")).toBe("no-store");

    const json1 = await res1.json();
    expect(json1.source).toBe("fixture");
    expect(json1.pools).toHaveLength(4);
    expect(json1.regime).toBeDefined();
    expect(json1.regime.stealthTrapCount).toBeGreaterThanOrEqual(1);
  });
});
