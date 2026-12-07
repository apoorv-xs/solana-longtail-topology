import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const CACHE_TTL_MS = 45_000;

const OhlcvResponseSchema = z.object({
  data: z.object({
    attributes: z.object({
      ohlcv_list: z.array(
        z.tuple([
          z.number(),
          z.number(),
          z.number(),
          z.number(),
          z.number(),
          z.number(),
        ])
      ),
    }),
  }),
});

export interface OhlcvCandle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

interface OhlcvCacheEntry {
  candles: OhlcvCandle[];
  high24h: number;
  low24h: number;
  drawdownFromHighPct: number;
  source: "live" | "fixture";
  expiresAt: number;
}

const ohlcvCache = new Map<string, OhlcvCacheEntry>();
const inflightOhlcv = new Map<string, Promise<OhlcvCacheEntry>>();

function buildFixtureCandles(nowMs: number): OhlcvCandle[] {
  const baseSec = Math.floor(nowMs / 1000) - 24 * 3600;
  return Array.from({ length: 24 }, (_, idx) => {
    const drift = Math.sin(idx * 0.45) * 0.06 - idx * 0.004;
    const o = Number((1 + drift).toFixed(4));
    const c = Number((1 + drift + Math.cos(idx * 0.7) * 0.02).toFixed(4));
    const h = Number((Math.max(o, c) * 1.018).toFixed(4));
    const l = Number((Math.min(o, c) * 0.982).toFixed(4));
    return { t: baseSec + idx * 3600, o, h, l, c, v: 50_000 + idx * 1200 };
  });
}

function summarizeCandles(candles: OhlcvCandle[]) {
  if (candles.length === 0) {
    return { high24h: 0, low24h: 0, drawdownFromHighPct: 0 };
  }
  const high24h = Math.max(...candles.map((c) => c.h));
  const low24h = Math.min(...candles.map((c) => c.l));
  const latestClose = candles[candles.length - 1].c;
  const drawdownFromHighPct =
    high24h > 0
      ? Number((((latestClose - high24h) / high24h) * 100).toFixed(2))
      : 0;
  return { high24h, low24h, drawdownFromHighPct };
}

function buildOhlcvHeaders(originSource: "live" | "fixture"): HeadersInit {
  if (originSource === "live") {
    return {
      "Cache-Control": "public, s-maxage=45, stale-while-revalidate=120",
      "X-Data-Source": "live",
    };
  }
  return {
    "Cache-Control": "no-store",
    "X-Data-Source": "fixture",
  };
}

async function fetchOhlcvSingleflight(
  address: string,
  endpoint: string,
  headerName: string,
  apiKey: string,
  staleEntry: OhlcvCacheEntry | undefined
): Promise<OhlcvCacheEntry> {
  const existing = inflightOhlcv.get(address);
  if (existing) return existing;

  const task = (async (): Promise<OhlcvCacheEntry> => {
    const now = Date.now();
    try {
      const upstream = await fetch(endpoint, {
        headers: { [headerName]: apiKey, Accept: "application/json" },
        cache: "no-store",
      });
      if (!upstream.ok) {
        throw new Error(`CoinGecko OHLCV HTTP ${upstream.status}`);
      }
      const rawJson: unknown = await upstream.json();
      const parsed = OhlcvResponseSchema.parse(rawJson);
      const candles: OhlcvCandle[] = [...parsed.data.attributes.ohlcv_list]
        .sort((a, b) => a[0] - b[0])
        .map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));
      const summary = summarizeCandles(candles);

      const entry: OhlcvCacheEntry = {
        candles,
        ...summary,
        source: "live",
        expiresAt: now + CACHE_TTL_MS,
      };
      ohlcvCache.set(address, entry);
      return entry;
    } catch {
      if (staleEntry && staleEntry.source === "live") {
        const refreshed: OhlcvCacheEntry = {
          ...staleEntry,
          expiresAt: now + 15_000,
        };
        ohlcvCache.set(address, refreshed);
        return refreshed;
      }
      const candles = buildFixtureCandles(now);
      const summary = summarizeCandles(candles);
      return {
        candles,
        ...summary,
        source: "fixture",
        expiresAt: now + 10_000,
      };
    } finally {
      inflightOhlcv.delete(address);
    }
  })();

  inflightOhlcv.set(address, task);
  return task;
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ address: string }> }
): Promise<NextResponse> {
  const { address } = await context.params;
  if (!address || !/^[A-Za-z0-9_-]{8,80}$/.test(address)) {
    return NextResponse.json({ error: "Invalid pool address" }, { status: 400 });
  }

  const now = Date.now();
  const cached = ohlcvCache.get(address);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(
      {
        source: "cache",
        originSource: cached.source,
        high24h: cached.high24h,
        low24h: cached.low24h,
        drawdownFromHighPct: cached.drawdownFromHighPct,
        candles: cached.candles,
      },
      { headers: buildOhlcvHeaders(cached.source) }
    );
  }

  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  const tier = process.env.COINGECKO_API_TIER?.trim() || "analyst";

  if (!apiKey) {
    const candles = buildFixtureCandles(now);
    const summary = summarizeCandles(candles);
    ohlcvCache.set(address, {
      candles,
      ...summary,
      source: "fixture",
      expiresAt: now + CACHE_TTL_MS,
    });
    return NextResponse.json(
      { source: "fixture", ...summary, candles },
      { headers: buildOhlcvHeaders("fixture") }
    );
  }

  const isDemo = tier === "demo";
  const baseUrl = isDemo
    ? "https://api.coingecko.com/api/v3"
    : "https://pro-api.coingecko.com/api/v3";
  const headerName = isDemo ? "x-cg-demo-api-key" : "x-cg-pro-api-key";
  const endpoint = `${baseUrl}/onchain/networks/solana/pools/${encodeURIComponent(
    address
  )}/ohlcv/hour?aggregate=1&limit=24`;

  const entry = await fetchOhlcvSingleflight(
    address,
    endpoint,
    headerName,
    apiKey,
    cached
  );

  return NextResponse.json(
    {
      source: entry.source,
      high24h: entry.high24h,
      low24h: entry.low24h,
      drawdownFromHighPct: entry.drawdownFromHighPct,
      candles: entry.candles,
    },
    { headers: buildOhlcvHeaders(entry.source) }
  );
}
