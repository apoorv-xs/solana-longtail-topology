import type { ScoredSolanaPool } from "./schema";

export type MarketRegimeLabel =
  | "BOT_SATURATED_DISTRIBUTION"
  | "PUMPSWAP_ROTATION"
  | "THIN_BOOK_RISK_OFF"
  | "ORGANIC_MOMENTUM";

export interface MarketRegimeSummary {
  regimeLabel: MarketRegimeLabel;
  poolCount: number;
  greenPct: number;
  medianReturn24hPct: number;
  botInflatedPct: number;
  medianAvgClipUsd: number;
  stealthTrapCount: number;
  dominantDex: string;
  dominantDexSharePct: number;
  medianFdvLiqRatio: number;
  headline: string;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

export function computeMarketRegime(pools: ScoredSolanaPool[]): MarketRegimeSummary {
  if (pools.length === 0) {
    return {
      regimeLabel: "ORGANIC_MOMENTUM",
      poolCount: 0,
      greenPct: 0,
      medianReturn24hPct: 0,
      botInflatedPct: 0,
      medianAvgClipUsd: 0,
      stealthTrapCount: 0,
      dominantDex: "solana",
      dominantDexSharePct: 0,
      medianFdvLiqRatio: 0,
      headline: "Awaiting Solana pool telemetry.",
    };
  }

  const poolCount = pools.length;
  const greenCount = pools.filter((p) => p.priceChange24hPct > 0).length;
  const greenPct = Math.round((greenCount / poolCount) * 100);
  const medianReturn24hPct = Number(
    median(pools.map((p) => p.priceChange24hPct)).toFixed(1)
  );

  const botInflatedCount = pools.filter((p) => p.botWashTag === "BOT_INFLATED").length;
  const botInflatedPct = Math.round((botInflatedCount / poolCount) * 100);
  const medianAvgClipUsd = Number(median(pools.map((p) => p.avgClipUsd)).toFixed(2));
  const stealthTrapCount = pools.filter(
    (p) => p.divergenceSignal === "STEALTH_DISTRIBUTION"
  ).length;

  const dexCounts = new Map<string, number>();
  for (const p of pools) {
    dexCounts.set(p.dex, (dexCounts.get(p.dex) ?? 0) + 1);
  }
  let dominantDex = pools[0].dex;
  let maxDexCount = 0;
  for (const [dex, count] of dexCounts.entries()) {
    if (count > maxDexCount) {
      dominantDex = dex;
      maxDexCount = count;
    }
  }
  const dominantDexSharePct = Math.round((maxDexCount / poolCount) * 100);

  const fdvRatios = pools
    .map((p) => p.fdvLiquidityRatio)
    .filter((v): v is number => v !== null);
  const medianFdvLiqRatio = Number(median(fdvRatios).toFixed(1));

  let regimeLabel: MarketRegimeLabel = "ORGANIC_MOMENTUM";
  if (botInflatedPct >= 45 && (stealthTrapCount >= 1 || medianReturn24hPct < 0)) {
    regimeLabel = "BOT_SATURATED_DISTRIBUTION";
  } else if (dominantDex.toLowerCase().includes("pump") && dominantDexSharePct >= 35) {
    regimeLabel = "PUMPSWAP_ROTATION";
  } else if (medianFdvLiqRatio > 15 && greenPct < 45) {
    regimeLabel = "THIN_BOOK_RISK_OFF";
  }

  const headline = `${regimeLabel.replace(/_/g, " ")} · ${greenPct}% green (median ${
    medianReturn24hPct >= 0 ? "+" : ""
  }${medianReturn24hPct}%) · ${botInflatedPct}% bot-inflated ($${medianAvgClipUsd.toFixed(
    2
  )} median clip) · ${stealthTrapCount} stealth trap${
    stealthTrapCount === 1 ? "" : "s"
  } · ${dominantDex} ${dominantDexSharePct}% share`;

  return {
    regimeLabel,
    poolCount,
    greenPct,
    medianReturn24hPct,
    botInflatedPct,
    medianAvgClipUsd,
    stealthTrapCount,
    dominantDex,
    dominantDexSharePct,
    medianFdvLiqRatio,
    headline,
  };
}
