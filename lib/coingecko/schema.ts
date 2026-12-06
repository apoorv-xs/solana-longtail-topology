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
  fdvUsd: number | null;
  priceChange24hPct: number;
  buys24h: number;
  sells24h: number;
  volumeLiquidityVelocity: number;
  fdvLiquidityRatio: number | null;
  fdvDangerFlag: boolean;
  buySellImbalance: number;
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

/**
 * Scores a Solana onchain pool for liquidity survival vs. thin/rug risk.
 */
export function scoreSolanaPool(
  input: CoinGeckoPoolInput | CoinGeckoPoolResource,
  nowMs = Date.now()
): ScoredSolanaPool {
  const resource = CoinGeckoPoolResourceSchema.parse(input);
  const attr = resource.attributes;
  const liquidityUsd = Math.max(0, attr.reserve_in_usd ?? 0);
  const volume24hUsd = Math.max(0, attr.volume_usd.h24 ?? 0);
  const fdvUsd = attr.fdv_usd !== null && attr.fdv_usd >= 0 ? attr.fdv_usd : null;
  const priceChange24hPct = attr.price_change_percentage.h24 ?? 0;
  const buys24h = attr.transactions.h24.buys;
  const sells24h = attr.transactions.h24.sells;
  const ageHours = computePoolAgeHours(attr.pool_created_at, nowMs);

  const denomLiq = Math.max(liquidityUsd, 1);
  const volumeLiquidityVelocity = roundTo(volume24hUsd / denomLiq, 3);
  const fdvLiquidityRatio = fdvUsd !== null ? roundTo(fdvUsd / denomLiq, 2) : null;
  const fdvDangerFlag =
    (fdvLiquidityRatio !== null && fdvLiquidityRatio > 25) || liquidityUsd < 25_000;

  const totalTx = buys24h + sells24h;
  const buySellImbalance =
    totalTx > 0 ? roundTo((buys24h - sells24h) / totalTx, 3) : 0;

  // Survival score (0-100):
  // - Liquidity depth (up to 40 pts, log-scaled from $5k to $2.5M)
  // - Organic velocity (up to 25 pts; healthy turnover 0.25x-4x, penalized > 20x wash/frenzy)
  // - FDV/Liquidity balance (up to 20 pts; penalized if FDV > 25x liquidity)
  // - Order flow & age stability (up to 15 pts)
  const liqScore =
    liquidityUsd <= 0
      ? 0
      : clamp(((Math.log10(Math.max(liquidityUsd, 1000)) - 3) / 3.4) * 40, 0, 40);

  let velocityScore = 0;
  if (volumeLiquidityVelocity >= 0.2 && volumeLiquidityVelocity <= 5) {
    velocityScore = 25;
  } else if (volumeLiquidityVelocity > 5 && volumeLiquidityVelocity <= 15) {
    velocityScore = 16;
  } else if (volumeLiquidityVelocity > 0.05 && volumeLiquidityVelocity < 0.2) {
    velocityScore = 14;
  } else if (volumeLiquidityVelocity > 15) {
    velocityScore = 7;
  } else {
    velocityScore = 4;
  }

  let fdvScore = 12;
  if (fdvLiquidityRatio !== null) {
    if (fdvLiquidityRatio <= 10) fdvScore = 20;
    else if (fdvLiquidityRatio <= 25) fdvScore = 14;
    else if (fdvLiquidityRatio <= 60) fdvScore = 6;
    else fdvScore = 0;
  }

  const flowPenalty = buySellImbalance < -0.35 ? 0 : buySellImbalance > -0.15 ? 8 : 4;
  const ageBonus = ageHours === null ? 4 : ageHours >= 168 ? 7 : ageHours >= 24 ? 5 : 1;

  const survivalScore = Math.round(clamp(liqScore + velocityScore + fdvScore + flowPenalty + ageBonus, 0, 100));

  const riskBand: RiskBand =
    survivalScore >= 68 && (!fdvDangerFlag || liquidityUsd >= 250_000)
      ? "healthy"
      : survivalScore >= 42
        ? "watch"
        : "rug_risk";

  const dex = resource.relationships?.dex?.data?.id ?? "solana-dex";

  const thesis =
    riskBand === "healthy"
      ? `${attr.name} sustains $${Math.round(liquidityUsd).toLocaleString("en-US")} depth on ${dex} with ${volumeLiquidityVelocity}x 24h turnover and balanced order flow.`
      : riskBand === "watch"
        ? `${attr.name} shows ${volumeLiquidityVelocity}x turnover against $${Math.round(liquidityUsd).toLocaleString("en-US")} depth${fdvDangerFlag ? " with elevated FDV-to-liquidity overhang" : ""}; monitor sell pressure.`
        : `${attr.name} carries acute thin-pool risk ($${Math.round(liquidityUsd).toLocaleString("en-US")} depth${fdvLiquidityRatio !== null ? `, ${fdvLiquidityRatio}x FDV/Liq` : ""}) and fragile exit liquidity.`;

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
    fdvUsd: fdvUsd !== null ? roundTo(fdvUsd, 2) : null,
    priceChange24hPct: roundTo(priceChange24hPct, 2),
    buys24h,
    sells24h,
    volumeLiquidityVelocity,
    fdvLiquidityRatio,
    fdvDangerFlag,
    buySellImbalance,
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
