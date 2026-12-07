import { z } from "zod";

const numericStringSchema = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .transform((val): number | null => {
    if (val === null || val === undefined || val === "") return null;
    const parsed = typeof val === "number" ? val : Number(val);
    return Number.isFinite(parsed) ? parsed : null;
  });

const nonNegativeIntSchema = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((val): number => {
    if (val === null || val === undefined || val === "") return 0;
    const parsed = typeof val === "number" ? val : Number(val);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return Math.round(parsed);
  });

export const CoinGeckoPoolAttributesSchema = z.object({
  name: z.string().min(1),
  address: z.string().min(1),
  pool_created_at: z.string().nullable().optional(),
  base_token_price_usd: numericStringSchema,
  fdv_usd: numericStringSchema,
  market_cap_usd: numericStringSchema.optional(),
  reserve_in_usd: numericStringSchema,
  volume_usd: z
    .object({
      h24: numericStringSchema,
      h6: numericStringSchema.optional(),
      h1: numericStringSchema.optional(),
    })
    .default({ h24: 0 }),
  price_change_percentage: z
    .object({
      h24: numericStringSchema,
    })
    .default({ h24: 0 }),
  transactions: z
    .object({
      h24: z
        .object({
          buys: nonNegativeIntSchema,
          sells: nonNegativeIntSchema,
          buyers: nonNegativeIntSchema.optional(),
          sellers: nonNegativeIntSchema.optional(),
        })
        .default({ buys: 0, sells: 0 }),
    })
    .default({ h24: { buys: 0, sells: 0 } }),
});

export const CoinGeckoPoolResourceSchema = z.object({
  id: z.string().min(1),
  type: z.literal("pool"),
  attributes: CoinGeckoPoolAttributesSchema,
  relationships: z
    .object({
      dex: z
        .object({
          data: z.object({ id: z.string(), type: z.string() }).nullable().optional(),
        })
        .optional(),
      base_token: z
        .object({
          data: z.object({ id: z.string(), type: z.string() }).nullable().optional(),
        })
        .optional(),
    })
    .optional(),
});

export const CoinGeckoOnchainPoolsResponseSchema = z.object({
  data: z.array(CoinGeckoPoolResourceSchema),
});

export type CoinGeckoPoolResource = z.infer<typeof CoinGeckoPoolResourceSchema>;
export type CoinGeckoPoolInput = z.input<typeof CoinGeckoPoolResourceSchema>;
export type CoinGeckoOnchainPoolsResponse = z.infer<typeof CoinGeckoOnchainPoolsResponseSchema>;
export type CoinGeckoOnchainPoolsInput = z.input<typeof CoinGeckoOnchainPoolsResponseSchema>;

export type RiskBand = "healthy" | "watch" | "rug_risk";
export type BotWashTag = "BOT_INFLATED" | "MIXED_MEV" | "ORGANIC";
export type DivergenceSignal = "STEALTH_DISTRIBUTION" | "STEALTH_ACCUMULATION" | "NONE";
export type MomentumDecayTag = "ACCELERATING" | "SUSTAINED" | "COOLING" | "EXHAUSTED";

export interface ScoredSolanaPool {
  id: string;
  name: string;
  address: string;
  dex: string;
  createdAt: string | null;
  ageHours: number | null;
  priceUsd: number | null;
  liquidityUsd: number;
  volume24hUsd: number;
  volH1Usd: number;
  volH6Usd: number;
  fdvUsd: number | null;
  priceChange24hPct: number;
  buys24h: number;
  sells24h: number;
  buyers24h: number;
  sellers24h: number;
  volumeLiquidityVelocity: number;
  fdvLiquidityRatio: number | null;
  fdvDangerFlag: boolean;
  exitFragility: boolean;
  buySellImbalance: number;
  avgClipUsd: number;
  buysPerWallet: number;
  botWashTag: BotWashTag;
  divergenceSignal: DivergenceSignal;
  decayRatio: number;
  momentumDecayTag: MomentumDecayTag;
  survivalScore: number;
  riskBand: RiskBand;
  thesis: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function computePoolAgeHours(createdAt: string | null | undefined, nowMs = Date.now()): number | null {
  if (!createdAt) return null;
  const parsed = Date.parse(createdAt);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, roundTo((nowMs - parsed) / 3_600_000, 1));
}

function buildDiagnosticThesis(params: {
  dex: string;
  liquidityUsd: number;
  priceChange24hPct: number;
  buys24h: number;
  sells24h: number;
  avgClipUsd: number;
  buysPerWallet: number;
  botWashTag: BotWashTag;
  divergenceSignal: DivergenceSignal;
  decayRatio: number;
  momentumDecayTag: MomentumDecayTag;
  fdvLiquidityRatio: number | null;
  exitFragility: boolean;
  volumeLiquidityVelocity: number;
}): string {
  const {
    dex,
    liquidityUsd,
    priceChange24hPct,
    buys24h,
    sells24h,
    avgClipUsd,
    buysPerWallet,
    botWashTag,
    divergenceSignal,
    decayRatio,
    momentumDecayTag,
    fdvLiquidityRatio,
    exitFragility,
    volumeLiquidityVelocity,
  } = params;

  const buySellRatio = (buys24h / Math.max(sells24h, 1)).toFixed(2);
  const fdvSnippet =
    fdvLiquidityRatio !== null ? `${fdvLiquidityRatio.toFixed(1)}x FDV/liq` : `$${Math.round(liquidityUsd).toLocaleString("en-US")} depth`;

  if (divergenceSignal === "STEALTH_DISTRIBUTION") {
    return `Stealth distribution: ${buySellRatio}:1 buy-to-sell tx ratio at $${avgClipUsd.toFixed(2)} avg clip while price fell ${priceChange24hPct.toFixed(1)}% against ${fdvSnippet} fragility; bump bots are masking whale exits.`;
  }

  if (divergenceSignal === "STEALTH_ACCUMULATION") {
    return `Stealth accumulation: price rose +${priceChange24hPct.toFixed(1)}% despite net sell-count pressure at $${avgClipUsd.toFixed(2)} avg clip on ${dex}, signaling larger spot absorption.`;
  }

  if (botWashTag === "BOT_INFLATED" && momentumDecayTag === "EXHAUSTED") {
    return `Exhausted bot churn on ${dex}: $${avgClipUsd.toFixed(2)} avg clip (${buysPerWallet.toFixed(1)} buys/wallet) with 1h pace down to ${decayRatio.toFixed(2)}x of 24h volume against ${fdvSnippet}.`;
  }

  if (botWashTag === "BOT_INFLATED") {
    return `Bot-inflated flow on ${dex}: $${avgClipUsd.toFixed(2)} avg trade size and ${buysPerWallet.toFixed(1)} buys/wallet inflate ${volumeLiquidityVelocity.toFixed(1)}x turnover over $${Math.round(liquidityUsd).toLocaleString("en-US")} depth.`;
  }

  if (exitFragility && liquidityUsd < 50_000) {
    return `Thin-book trap on ${dex}: only $${Math.round(liquidityUsd).toLocaleString("en-US")} depth backs ${fdvSnippet}, creating steep slippage on moderate exits.`;
  }

  if (momentumDecayTag === "ACCELERATING") {
    return `Accelerating ${botWashTag.toLowerCase().replace("_", " ")} flow on ${dex}: 1h volume runs at ${decayRatio.toFixed(2)}x daily pace ($${avgClipUsd.toFixed(0)} avg clip) across $${Math.round(liquidityUsd).toLocaleString("en-US")} depth.`;
  }

  return `Organic ${dex} liquidity anchor: $${Math.round(liquidityUsd).toLocaleString("en-US")} depth with $${avgClipUsd.toFixed(0)} avg clip, ${decayRatio.toFixed(2)}x 1h momentum, and ${volumeLiquidityVelocity.toFixed(2)}x daily turnover.`;
}

/**
 * Scores a Solana onchain pool with microstructure bot-wash, stealth-dump divergence,
 * momentum decay, and exit fragility signals.
 */
export function scoreSolanaPool(
  input: CoinGeckoPoolInput | CoinGeckoPoolResource,
  nowMs = Date.now()
): ScoredSolanaPool {
  const resource = CoinGeckoPoolResourceSchema.parse(input);
  const attr = resource.attributes;
  const liquidityUsd = Math.max(0, attr.reserve_in_usd ?? 0);
  const volume24hUsd = Math.max(0, attr.volume_usd.h24 ?? 0);
  const volH1Usd = Math.max(0, attr.volume_usd.h1 ?? volume24hUsd / 24);
  const volH6Usd = Math.max(0, attr.volume_usd.h6 ?? volume24hUsd / 4);
  const fdvUsd = attr.fdv_usd !== null && attr.fdv_usd >= 0 ? attr.fdv_usd : null;
  const priceChange24hPct = attr.price_change_percentage.h24 ?? 0;
  const buys24h = attr.transactions.h24.buys;
  const sells24h = attr.transactions.h24.sells;
  const buyers24h = attr.transactions.h24.buyers ?? Math.max(1, Math.round(buys24h * 0.45));
  const sellers24h = attr.transactions.h24.sellers ?? Math.max(1, Math.round(sells24h * 0.5));
  const ageHours = computePoolAgeHours(attr.pool_created_at, nowMs);

  const denomLiq = Math.max(liquidityUsd, 1);
  const volumeLiquidityVelocity = roundTo(volume24hUsd / denomLiq, 3);
  const fdvLiquidityRatio = fdvUsd !== null ? roundTo(fdvUsd / denomLiq, 2) : null;
  const exitFragility = fdvLiquidityRatio !== null && fdvLiquidityRatio > 10;
  const fdvDangerFlag =
    (fdvLiquidityRatio !== null && fdvLiquidityRatio > 25) || liquidityUsd < 25_000;

  const totalTx = buys24h + sells24h;
  const buySellImbalance =
    totalTx > 0 ? roundTo((buys24h - sells24h) / totalTx, 3) : 0;

  // 1. Bot-Wash Inflation Index
  const avgClipUsd = roundTo(volume24hUsd / Math.max(totalTx, 1), 2);
  const buysPerWallet = roundTo(buys24h / Math.max(buyers24h, 1), 2);
  const botWashTag: BotWashTag =
    avgClipUsd < 15 || buysPerWallet > 12
      ? "BOT_INFLATED"
      : avgClipUsd <= 75 || buysPerWallet >= 4
        ? "MIXED_MEV"
        : "ORGANIC";

  // 2. Stealth-Dump / Accumulation Divergence
  const divergenceSignal: DivergenceSignal =
    buySellImbalance > 0.15 && priceChange24hPct < -15
      ? "STEALTH_DISTRIBUTION"
      : buySellImbalance < -0.1 && priceChange24hPct > 15
        ? "STEALTH_ACCUMULATION"
        : "NONE";

  // 3. Momentum Decay
  const decayRatio = roundTo((volH1Usd * 24) / Math.max(volume24hUsd, 1), 2);
  const momentumDecayTag: MomentumDecayTag =
    decayRatio > 1.5
      ? "ACCELERATING"
      : decayRatio >= 0.6
        ? "SUSTAINED"
        : decayRatio >= 0.35
          ? "COOLING"
          : "EXHAUSTED";

  // Base Survival Score (0-100)
  const liqScore =
    liquidityUsd <= 0
      ? 0
      : clamp(((Math.log10(Math.max(liquidityUsd, 1000)) - 3) / 3.4) * 38, 0, 38);

  let velocityScore = 10;
  if (volumeLiquidityVelocity >= 0.2 && volumeLiquidityVelocity <= 5) {
    velocityScore = 22;
  } else if (volumeLiquidityVelocity > 5 && volumeLiquidityVelocity <= 15) {
    velocityScore = 15;
  } else if (volumeLiquidityVelocity > 15) {
    velocityScore = 6;
  }

  let fdvScore = 10;
  if (fdvLiquidityRatio !== null) {
    if (fdvLiquidityRatio <= 10) fdvScore = 18;
    else if (fdvLiquidityRatio <= 25) fdvScore = 11;
    else if (fdvLiquidityRatio <= 60) fdvScore = 5;
    else fdvScore = 0;
  }

  const botPenalty = botWashTag === "ORGANIC" ? 12 : botWashTag === "MIXED_MEV" ? 6 : 0;
  const decayBonus =
    momentumDecayTag === "ACCELERATING" || momentumDecayTag === "SUSTAINED"
      ? 5
      : momentumDecayTag === "COOLING"
        ? 2
        : 0;
  const ageBonus = ageHours === null ? 3 : ageHours >= 168 ? 5 : ageHours >= 24 ? 3 : 1;

  let survivalScore = Math.round(
    clamp(liqScore + velocityScore + fdvScore + botPenalty + decayBonus + ageBonus, 0, 100)
  );

  // Fatal Stealth-Dump Hard Cap
  if (divergenceSignal === "STEALTH_DISTRIBUTION") {
    survivalScore = Math.min(survivalScore, 35);
  }

  const riskBand: RiskBand =
    divergenceSignal === "STEALTH_DISTRIBUTION"
      ? "rug_risk"
      : survivalScore >= 68 && (!fdvDangerFlag || liquidityUsd >= 250_000)
        ? "healthy"
        : survivalScore >= 42
          ? "watch"
          : "rug_risk";

  const dex = resource.relationships?.dex?.data?.id ?? "solana-dex";

  const thesis = buildDiagnosticThesis({
    dex,
    liquidityUsd,
    priceChange24hPct,
    buys24h,
    sells24h,
    avgClipUsd,
    buysPerWallet,
    botWashTag,
    divergenceSignal,
    decayRatio,
    momentumDecayTag,
    fdvLiquidityRatio,
    exitFragility,
    volumeLiquidityVelocity,
  });

  return {
    id: resource.id,
    name: attr.name,
    address: attr.address,
    dex,
    createdAt: attr.pool_created_at ?? null,
    ageHours,
    priceUsd: attr.base_token_price_usd,
    liquidityUsd: roundTo(liquidityUsd, 2),
    volume24hUsd: roundTo(volume24hUsd, 2),
    volH1Usd: roundTo(volH1Usd, 2),
    volH6Usd: roundTo(volH6Usd, 2),
    fdvUsd: fdvUsd !== null ? roundTo(fdvUsd, 2) : null,
    priceChange24hPct: roundTo(priceChange24hPct, 2),
    buys24h,
    sells24h,
    buyers24h,
    sellers24h,
    volumeLiquidityVelocity,
    fdvLiquidityRatio,
    fdvDangerFlag,
    exitFragility,
    buySellImbalance,
    avgClipUsd,
    buysPerWallet,
    botWashTag,
    divergenceSignal,
    decayRatio,
    momentumDecayTag,
    survivalScore,
    riskBand,
    thesis,
  };
}

export function transformPoolRecords(
  payload: unknown,
  nowMs = Date.now()
): ScoredSolanaPool[] {
  const parsed = CoinGeckoOnchainPoolsResponseSchema.parse(payload);
  return parsed.data.map((pool) => scoreSolanaPool(pool, nowMs));
}
