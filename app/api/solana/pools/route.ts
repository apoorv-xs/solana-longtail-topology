import { NextRequest, NextResponse } from "next/server";
import { SOLANA_POOLS_FIXTURE } from "@/lib/coingecko/fixtures";
import {
  transformPoolRecords,
  type ScoredSolanaPool,
} from "@/lib/coingecko/schema";

const CACHE_TTL_MS = 60_000;

interface CacheEntry {
  pools: ScoredSolanaPool[];
  cachedAt: string;
  expiresAt: number;
  source: "live" | "fixture";
}

const poolCache = new Map<string, CacheEntry>();

const COINGECKO_ATTRIBUTION = {
  text: "Powered by Coingecko API | On-chain data provided by GeckoTerminal",
  url: "https://www.coingecko.com/en/api",
} as const;

export function clearPoolsCache(): void {
  poolCache.clear();
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const mode = request.nextUrl.searchParams.get("mode") === "trending" ? "trending_pools" : "pools";
  const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? "20");
  const limit = Number.isFinite(limitParam) ? Math.min(50, Math.max(1, Math.round(limitParam))) : 20;
  const cacheKey = `${mode}:${limit}`;

  const now = Date.now();
  const cached = poolCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json({
      source: "cache",
      originSource: cached.source,
      cachedAt: cached.cachedAt,
      ttlSeconds: 60,
      attribution: COINGECKO_ATTRIBUTION,
      pools: cached.pools,
    });
  }

  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  const tier = process.env.COINGECKO_API_TIER?.trim() || "analyst";

  if (!apiKey) {
    const pools = transformPoolRecords(SOLANA_POOLS_FIXTURE, now).slice(0, limit);
    const cachedAt = new Date(now).toISOString();
    poolCache.set(cacheKey, {
      pools,
      cachedAt,
      expiresAt: now + CACHE_TTL_MS,
      source: "fixture",
    });
    return NextResponse.json({
      source: "fixture",
      cachedAt,
      ttlSeconds: 60,
      attribution: COINGECKO_ATTRIBUTION,
      pools,
    });
  }

  const isDemo = tier === "demo";
  const baseUrl = isDemo
    ? "https://api.coingecko.com/api/v3"
    : "https://pro-api.coingecko.com/api/v3";
  const headerName = isDemo ? "x-cg-demo-api-key" : "x-cg-pro-api-key";
  const endpoint = `${baseUrl}/onchain/networks/solana/${mode}?include=base_token,dex`;

  try {
    const upstream = await fetch(endpoint, {
      headers: {
        [headerName]: apiKey,
        Accept: "application/json",
      },
      next: { revalidate: 60 },
    });

    if (!upstream.ok) {
      throw new Error(`CoinGecko upstream HTTP ${upstream.status}`);
    }

    const rawJson: unknown = await upstream.json();
    const pools = transformPoolRecords(rawJson, now).slice(0, limit);
    const cachedAt = new Date(now).toISOString();

    poolCache.set(cacheKey, {
      pools,
      cachedAt,
      expiresAt: now + CACHE_TTL_MS,
      source: "live",
    });

    return NextResponse.json({
      source: "live",
      cachedAt,
      ttlSeconds: 60,
      attribution: COINGECKO_ATTRIBUTION,
      pools,
    });
  } catch (err) {
    const pools = transformPoolRecords(SOLANA_POOLS_FIXTURE, now).slice(0, limit);
    const cachedAt = new Date(now).toISOString();
    return NextResponse.json(
      {
        source: "fixture",
        fallbackReason: err instanceof Error ? err.message : "Upstream error",
        cachedAt,
        ttlSeconds: 60,
        attribution: COINGECKO_ATTRIBUTION,
        pools,
      },
      { status: 200 }
    );
  }
}
