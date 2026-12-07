import { NextRequest, NextResponse } from "next/server";
import { SOLANA_POOLS_FIXTURE } from "@/lib/coingecko/fixtures";
import { computeMarketRegime, type MarketRegimeSummary } from "@/lib/coingecko/regime";
import {
  transformPoolRecords,
  type ScoredSolanaPool,
} from "@/lib/coingecko/schema";

const CACHE_TTL_MS = 30_000;

interface CacheEntry {
  pools: ScoredSolanaPool[];
  regime: MarketRegimeSummary;
  cachedAt: string;
  expiresAt: number;
  source: "live" | "fixture";
}

const poolCache = new Map<string, CacheEntry>();
const inflightPools = new Map<string, Promise<CacheEntry>>();

const COINGECKO_ATTRIBUTION = {
  text: "Powered by Coingecko API | On-chain data provided by GeckoTerminal",
  url: "https://www.coingecko.com/en/api?utm_source=coingecko-longtail&utm_medium=referral",
  geckoTerminalUrl: "https://www.geckoterminal.com?utm_source=coingecko-longtail&utm_medium=referral",
} as const;

export function clearPoolsCache(): void {
  poolCache.clear();
  inflightPools.clear();
}

function buildResponseHeaders(originSource: "live" | "fixture"): HeadersInit {
  if (originSource === "live") {
    return {
      "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
      "X-Data-Source": "live",
    };
  }
  return {
    "Cache-Control": "no-store",
    "X-Data-Source": "fixture",
  };
}

async function fetchPoolsSingleflight(
  cacheKey: string,
  endpoint: string,
  headerName: string,
  apiKey: string,
  limit: number,
  staleEntry: CacheEntry | undefined
): Promise<{ entry: CacheEntry; cacheHit: boolean }> {
  const existing = inflightPools.get(cacheKey);
  if (existing) {
    const entry = await existing;
    return { entry, cacheHit: true };
  }

  const task = (async (): Promise<CacheEntry> => {
    const now = Date.now();
    try {
      const upstream = await fetch(endpoint, {
        headers: {
          [headerName]: apiKey,
          Accept: "application/json",
        },
        cache: "no-store",
      });

      if (!upstream.ok) {
        throw new Error(`CoinGecko upstream HTTP ${upstream.status}`);
      }

      const rawJson: unknown = await upstream.json();
      const pools = transformPoolRecords(rawJson, now).slice(0, limit);
      const regime = computeMarketRegime(pools);
      const entry: CacheEntry = {
        pools,
        regime,
        cachedAt: new Date(now).toISOString(),
        expiresAt: now + CACHE_TTL_MS,
        source: "live",
      };
      poolCache.set(cacheKey, entry);
      return entry;
    } catch {
      // Stale-on-error fallback: preserve live data on transient 429/5xx
      if (staleEntry && staleEntry.source === "live") {
        const refreshed: CacheEntry = {
          ...staleEntry,
          expiresAt: now + 15_000,
        };
        poolCache.set(cacheKey, refreshed);
        return refreshed;
      }
      const pools = transformPoolRecords(SOLANA_POOLS_FIXTURE, now).slice(0, limit);
      return {
        pools,
        regime: computeMarketRegime(pools),
        cachedAt: new Date(now).toISOString(),
        expiresAt: now + 10_000,
        source: "fixture",
      };
    } finally {
      inflightPools.delete(cacheKey);
    }
  })();

  inflightPools.set(cacheKey, task);
  const entry = await task;
  return { entry, cacheHit: false };
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const rawMode = request.nextUrl.searchParams.get("mode");
  const mode =
    rawMode === "trending"
      ? "trending"
      : rawMode === "megafilter"
        ? "megafilter"
        : "pools";
  const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? "20");
  const limit = Number.isFinite(limitParam) ? Math.min(50, Math.max(1, Math.round(limitParam))) : 20;
  const cacheKey = `${mode}:${limit}`;

  const now = Date.now();
  const cached = poolCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(
      {
        source: "cache",
        originSource: cached.source,
        cachedAt: cached.cachedAt,
        ttlSeconds: 30,
        attribution: COINGECKO_ATTRIBUTION,
        regime: cached.regime,
        pools: cached.pools,
      },
      { headers: buildResponseHeaders(cached.source) }
    );
  }

  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  const tier = process.env.COINGECKO_API_TIER?.trim() || "analyst";

  if (!apiKey) {
    const pools = transformPoolRecords(SOLANA_POOLS_FIXTURE, now).slice(0, limit);
    const regime = computeMarketRegime(pools);
    const cachedAt = new Date(now).toISOString();
    poolCache.set(cacheKey, {
      pools,
      regime,
      cachedAt,
      expiresAt: now + CACHE_TTL_MS,
      source: "fixture",
    });
    return NextResponse.json(
      {
        source: "fixture",
        cachedAt,
        ttlSeconds: 30,
        attribution: COINGECKO_ATTRIBUTION,
        regime,
        pools,
      },
      { headers: buildResponseHeaders("fixture") }
    );
  }

  const isDemo = tier === "demo";
  const baseUrl = isDemo
    ? "https://api.coingecko.com/api/v3"
    : "https://pro-api.coingecko.com/api/v3";
  const headerName = isDemo ? "x-cg-demo-api-key" : "x-cg-pro-api-key";
  const endpoint =
    mode === "megafilter"
      ? `${baseUrl}/onchain/pools/megafilter?networks=solana&checks=no_honeypot,good_gt_score&sort=h24_volume_usd_desc&include=base_token,dex`
      : mode === "trending"
        ? `${baseUrl}/onchain/networks/solana/trending_pools?include=base_token,dex`
        : `${baseUrl}/onchain/networks/solana/pools?include=base_token,dex`;

  const { entry, cacheHit } = await fetchPoolsSingleflight(
    cacheKey,
    endpoint,
    headerName,
    apiKey,
    limit,
    cached
  );

  return NextResponse.json(
    {
      source: cacheHit ? "cache" : entry.source,
      originSource: entry.source,
      cachedAt: entry.cachedAt,
      ttlSeconds: 30,
      attribution: COINGECKO_ATTRIBUTION,
      regime: entry.regime,
      pools: entry.pools,
    },
    { headers: buildResponseHeaders(entry.source) }
  );
}
