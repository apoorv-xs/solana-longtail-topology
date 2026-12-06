"use client";

import type { ScoredSolanaPool } from "@/lib/coingecko/schema";
import { RISK_BAND_COLORS } from "@/lib/coingecko/topology";

function formatUsd(value: number | null): string {
  if (value === null) return "N/A";
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(2)}`;
}

function formatAge(ageHours: number | null): string {
  if (ageHours === null) return "Unknown";
  if (ageHours < 24) return `${ageHours.toFixed(1)}h`;
  return `${Math.round(ageHours / 24)}d`;
}

export function PoolInsightDrawer({
  pool,
  onClose,
}: {
  pool: ScoredSolanaPool;
  onClose: () => void;
}) {
  const bandColor = RISK_BAND_COLORS[pool.riskBand];
  const totalTx = Math.max(pool.buys24h + pool.sells24h, 1);
  const buyPct = Math.round((pool.buys24h / totalTx) * 100);
  const sellPct = 100 - buyPct;

  return (
    <aside
      aria-label="Pool Insight Drawer"
      className="pointer-events-auto flex w-full max-w-sm flex-col gap-3 rounded-xl border border-slate-800/90 bg-[#0b111c]/92 p-4 shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-mono text-sm font-semibold text-slate-100">
              {pool.name}
            </h2>
            <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 uppercase">
              {pool.dex}
            </span>
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-slate-400">
            Age: {formatAge(pool.ageHours)} · 24h:{" "}
            <span
              className={
                pool.priceChange24hPct >= 0 ? "text-emerald-400" : "text-rose-400"
              }
            >
              {pool.priceChange24hPct >= 0 ? "+" : ""}
              {pool.priceChange24hPct}%
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase"
            style={{
              backgroundColor: `${bandColor}22`,
              color: bandColor,
            }}
          >
            {pool.survivalScore}/100
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close insight drawer"
            className="rounded-md border border-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-400 transition hover:border-slate-600 hover:text-slate-100"
          >
            ×
          </button>
        </div>
      </div>

      {/* Key Metrics Grid */}
      <div className="grid grid-cols-3 gap-2 font-mono">
        <div className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-2">
          <div className="text-[10px] text-slate-400 uppercase">Liquidity</div>
          <div className="mt-0.5 text-xs font-semibold text-slate-100">
            {formatUsd(pool.liquidityUsd)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-2">
          <div className="text-[10px] text-slate-400 uppercase">24h Vol</div>
          <div className="mt-0.5 text-xs font-semibold text-slate-100">
            {formatUsd(pool.volume24hUsd)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-2">
          <div className="text-[10px] text-slate-400 uppercase">Vol/Liq</div>
          <div className="mt-0.5 text-xs font-semibold text-emerald-300">
            {pool.volumeLiquidityVelocity}x
          </div>
        </div>
      </div>

      {/* Buy / Sell Imbalance */}
      <div className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-2.5">
        <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
          <span>ORDER FLOW (24H)</span>
          <span>
            {pool.buys24h.toLocaleString("en-US")} buys /{" "}
            {pool.sells24h.toLocaleString("en-US")} sells (
            {pool.buySellImbalance >= 0 ? "+" : ""}
            {Math.round(pool.buySellImbalance * 100)}%)
          </span>
        </div>
        <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className="bg-emerald-400"
            style={{ width: `${buyPct}%` }}
          />
          <div
            className="bg-rose-400"
            style={{ width: `${sellPct}%` }}
          />
        </div>
      </div>

      {/* FDV-to-Liquidity Danger Flag */}
      {pool.fdvDangerFlag && (
        <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 font-mono text-[11px] text-amber-200">
          FDV/Liquidity Flag:{" "}
          {pool.fdvLiquidityRatio !== null
            ? `${pool.fdvLiquidityRatio}x FDV overhang`
            : "Thin exit liquidity (< $25K)"}
        </div>
      )}

      {/* Automated 1-Sentence Thesis */}
      <p className="text-xs leading-relaxed text-slate-300">{pool.thesis}</p>

      <div className="flex items-center justify-between border-t border-slate-800/80 pt-2 font-mono text-[10px] text-slate-400">
        <span className="truncate pr-2">
          {pool.address.slice(0, 6)}...{pool.address.slice(-6)}
        </span>
        <a
          href={`https://www.geckoterminal.com/solana/pools/${pool.address}`}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 text-emerald-300 hover:underline"
        >
          GeckoTerminal ↗
        </a>
      </div>
    </aside>
  );
}
