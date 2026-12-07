"use client";

import { useEffect, useState } from "react";
import type {
  BotWashTag,
  DivergenceSignal,
  MomentumDecayTag,
  ScoredSolanaPool,
} from "@/lib/coingecko/schema";
import { RISK_BAND_COLORS } from "@/lib/coingecko/topology";
import { formatDexName } from "@/lib/scene/lookdevConfig";

interface OhlcvCandle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

interface OhlcvPayload {
  high24h: number;
  low24h: number;
  drawdownFromHighPct: number;
  candles: OhlcvCandle[];
}

export function formatUsd(value: number | null): string {
  if (value === null) return "N/A";
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  if (value < 100) return `$${value.toFixed(2)}`;
  return `$${value.toFixed(0)}`;
}

export function formatClipUsd(value: number): string {
  return value < 100 ? `$${value.toFixed(2)}` : `$${Math.round(value).toLocaleString("en-US")}`;
}

export function formatCompactCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}K`;
  return count.toLocaleString("en-US");
}

function formatAge(ageHours: number | null): string {
  if (ageHours === null) return "Unknown";
  if (ageHours < 24) return `${ageHours.toFixed(1)}h`;
  return `${Math.round(ageHours / 24)}d`;
}

function formatBotWashLabel(tag: BotWashTag, buysPerWallet: number): string {
  const bpw = buysPerWallet.toFixed(1);
  if (tag === "BOT_INFLATED") return `Bot-Inflated · ${bpw} buys/wallet`;
  if (tag === "MIXED_MEV") return `Mixed MEV · ${bpw} buys/wallet`;
  return `Organic Flow · ${bpw} buys/wallet`;
}

function formatMomentumLabel(tag: MomentumDecayTag): string {
  if (tag === "ACCELERATING") return "Accelerating Flow";
  if (tag === "SUSTAINED") return "Sustained Flow";
  if (tag === "COOLING") return "Cooling Flow";
  return "Exhausted Flow";
}

function formatDivergenceLabel(sig: DivergenceSignal): string {
  if (sig === "STEALTH_DISTRIBUTION") return "Stealth Distribution";
  if (sig === "STEALTH_ACCUMULATION") return "Stealth Accumulation";
  return "";
}

function OhlcvSparkline({
  candles,
  strokeColor,
}: {
  candles: OhlcvCandle[];
  strokeColor: string;
}) {
  if (candles.length < 2) return null;
  const closes = candles.map((c) => c.c);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = Math.max(max - min, min * 0.0001, 1e-9);
  const width = 280;
  const height = 42;
  const points = closes
    .map((val, idx) => {
      const x = (idx / (closes.length - 1)) * width;
      const y = height - 4 - ((val - min) / span) * (height - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-10 w-full overflow-visible"
      role="img"
      aria-label="24h hourly close sparkline"
    >
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={points}
      />
    </svg>
  );
}

export function PoolInsightDrawer({
  pool,
  onClose,
  onPrev,
  onNext,
  isMobile = false,
}: {
  pool: ScoredSolanaPool;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  isMobile?: boolean;
}) {
  const [ohlcvState, setOhlcvState] = useState<{
    address: string;
    data: OhlcvPayload | null;
  } | null>(null);
  const [showScoreInfo, setShowScoreInfo] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/solana/pools/${encodeURIComponent(pool.address)}/ohlcv`, {
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: OhlcvPayload | null) => {
        if (!controller.signal.aborted) {
          setOhlcvState({ address: pool.address, data: payload?.candles ? payload : null });
        }
      })
      .catch(() => {
        // Ignore abort / transient error
      });
    return () => controller.abort();
  }, [pool.address]);

  const ohlcvLoading = ohlcvState?.address !== pool.address;
  const ohlcv = ohlcvState?.address === pool.address ? ohlcvState.data : null;

  const bandColor = RISK_BAND_COLORS[pool.riskBand];
  const totalTx = Math.max(pool.buys24h + pool.sells24h, 1);
  const buyPct = Math.round((pool.buys24h / totalTx) * 100);
  const sellPct = 100 - buyPct;

  const ddText = ohlcv ? `${ohlcv.drawdownFromHighPct.toFixed(2)}%` : "...";

  // Mobile Collapsed Peek Sheet (164px max) vs Expanded 75vh Sheet
  if (isMobile && !mobileExpanded) {
    return (
      <aside
        aria-label="Pool Insight Drawer"
        className="pointer-events-auto flex w-full flex-col gap-2 rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/95 p-3 text-[#ECEFF4] shadow-2xl tabular-nums backdrop-blur-sm"
      >
        <div className="mx-auto h-0.5 w-8 bg-[#293C53]" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="truncate font-mono text-xs font-semibold text-[#ECEFF4]">
              {pool.name}
            </h2>
            <span className="shrink-0 rounded-[2px] border border-[#1C2127] bg-[#050709] px-1.5 py-0.5 font-mono text-[10px] text-[#8A94A6]">
              {formatDexName(pool.dex)}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
            <span className={pool.priceChange24hPct >= 0 ? "text-[#38E8B0]" : "text-[#FF3B5C]"}>
              {pool.priceChange24hPct >= 0 ? "+" : ""}
              {pool.priceChange24hPct.toFixed(1)}%
            </span>
            <span
              className="rounded-[2px] px-1.5 py-0.5 font-semibold"
              style={{ backgroundColor: `${bandColor}1F`, color: bandColor }}
            >
              {pool.survivalScore}/100
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px]">
          <div className="rounded-[2px] border border-[#1C2127] bg-[#050709] px-2 py-1">
            <span className="text-[9px] text-[#8A94A6]">TVL </span>
            <span className="font-semibold">{formatUsd(pool.liquidityUsd)}</span>
          </div>
          <div className="rounded-[2px] border border-[#1C2127] bg-[#050709] px-2 py-1">
            <span className="text-[9px] text-[#8A94A6]">CLIP </span>
            <span className="font-semibold">{formatClipUsd(pool.avgClipUsd)}</span>
          </div>
          <div className="rounded-[2px] border border-[#1C2127] bg-[#050709] px-2 py-1">
            <span className="text-[9px] text-[#8A94A6]">DD </span>
            <span className="font-semibold text-[#FF3B5C]">{ddText}</span>
          </div>
        </div>

        <div className="flex items-center justify-between font-mono text-[10px]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onPrev}
              className="rounded-[2px] border border-[#1C2127] bg-[#050709] px-2 py-1 text-[#8A94A6] hover:text-[#ECEFF4]"
            >
              &lt; Prev
            </button>
            <button
              type="button"
              onClick={() => setMobileExpanded(true)}
              className="rounded-[2px] border border-[#293C53] bg-[#131C29] px-2.5 py-1 font-semibold text-[#ECEFF4]"
            >
              Details ^
            </button>
            <button
              type="button"
              onClick={onNext}
              className="rounded-[2px] border border-[#1C2127] bg-[#050709] px-2 py-1 text-[#8A94A6] hover:text-[#ECEFF4]"
            >
              Next &gt;
            </button>
          </div>
          <a
            href={`https://www.geckoterminal.com/solana/pools/${pool.address}?utm_source=coingecko-longtail&utm_medium=referral`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#38E8B0] hover:underline"
          >
            GeckoTerminal ↗
          </a>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Pool Insight Drawer"
      className={`pointer-events-auto relative flex w-full flex-col gap-2.5 rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/94 p-3.5 text-[#ECEFF4] shadow-2xl tabular-nums backdrop-blur-sm ${
        isMobile ? "max-h-[75vh] overflow-y-auto" : "max-w-sm"
      }`}
    >
      <div className="flex items-start justify-between gap-2 border-b border-[#1C2127] pb-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-mono text-xs font-semibold tracking-wide text-[#ECEFF4]">
              {pool.name}
            </h2>
            <span className="rounded-[2px] border border-[#1C2127] bg-[#050709] px-1.5 py-0.5 font-mono text-[10px] text-[#8A94A6]">
              {formatDexName(pool.dex)}
            </span>
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-[#8A94A6]">
            Age {formatAge(pool.ageHours)} · 24h{" "}
            <span
              className={
                pool.priceChange24hPct >= 0 ? "text-[#38E8B0]" : "text-[#FF3B5C]"
              }
            >
              {pool.priceChange24hPct >= 0 ? "+" : ""}
              {pool.priceChange24hPct.toFixed(1)}%
            </span>
          </p>
        </div>

        <div className="relative flex items-center gap-1.5">
          <span
            className="rounded-[2px] px-2 py-0.5 font-mono text-[11px] font-semibold"
            style={{
              backgroundColor: `${bandColor}1F`,
              color: bandColor,
            }}
          >
            {pool.survivalScore}/100
          </span>
          <button
            type="button"
            onClick={() => setShowScoreInfo((v) => !v)}
            aria-label="Scoring breakdown"
            className="rounded-[2px] border border-[#1C2127] px-1.5 py-0.5 font-mono text-[10px] text-[#8A94A6] hover:border-[#38E8B0]/50 hover:text-[#ECEFF4]"
          >
            i
          </button>
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileExpanded(false)}
              className="rounded-[2px] border border-[#1C2127] px-1.5 py-0.5 font-mono text-[10px] text-[#8A94A6] hover:text-[#ECEFF4]"
            >
              Collapse
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close insight drawer"
              className="rounded-[2px] border border-[#1C2127] px-1.5 py-0.5 font-mono text-xs text-[#8A94A6] transition hover:border-[#38E8B0]/50 hover:text-[#ECEFF4]"
            >
              ×
            </button>
          )}

          {showScoreInfo && (
            <div className="absolute top-7 right-0 z-20 w-64 rounded-[2px] border border-[#293C53] bg-[#050709] p-2.5 font-mono text-[10px] text-[#8A94A6] shadow-2xl">
              <div className="mb-1 font-semibold text-[#ECEFF4]">
                4-Factor Survival Score
              </div>
              <div>1. Liquidity Depth (38 pts)</div>
              <div>2. Turnover Velocity (22 pts)</div>
              <div>3. FDV / Liquidity Balance (18 pts)</div>
              <div>4. Organic Flow &amp; Momentum (22 pts)</div>
              <div className="mt-1 text-[#FF3B5C]">
                Stealth Distribution caps score at 35/100.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Microstructure KPI Grid */}
      <div className="grid grid-cols-4 gap-1.5 font-mono">
        <div className="rounded-[2px] border border-[#1C2127] bg-[#050709] p-1.5">
          <div className="text-[9px] text-[#8A94A6] uppercase">TVL</div>
          <div className="mt-0.5 text-[11px] font-semibold text-[#ECEFF4]">
            {formatUsd(pool.liquidityUsd)}
          </div>
        </div>
        <div className="rounded-[2px] border border-[#1C2127] bg-[#050709] p-1.5">
          <div className="text-[9px] text-[#8A94A6] uppercase">Avg Clip</div>
          <div className="mt-0.5 text-[11px] font-semibold text-[#ECEFF4]">
            {formatClipUsd(pool.avgClipUsd)}
          </div>
        </div>
        <div className="rounded-[2px] border border-[#1C2127] bg-[#050709] p-1.5">
          <div className="text-[9px] text-[#8A94A6] uppercase">1h Pace</div>
          <div className="mt-0.5 text-[11px] font-semibold text-[#ECEFF4]">
            {pool.decayRatio.toFixed(2)}x
          </div>
        </div>
        <div className="rounded-[2px] border border-[#1C2127] bg-[#050709] p-1.5">
          <div className="text-[9px] text-[#8A94A6] uppercase">FDV/Liq</div>
          <div className="mt-0.5 text-[11px] font-semibold text-[#ECEFF4]">
            {pool.fdvLiquidityRatio !== null ? `${pool.fdvLiquidityRatio.toFixed(1)}x` : "N/A"}
          </div>
        </div>
      </div>

      {/* 24h OHLCV Sparkline + Drawdown */}
      <div className="rounded-[2px] border border-[#1C2127] bg-[#050709] p-2">
        <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-[#8A94A6]">
          <span>24H OHLCV CURVE</span>
          <span>
            {ohlcvLoading
              ? "LOADING..."
              : ohlcv
                ? `DD FROM HIGH: ${ohlcv.drawdownFromHighPct.toFixed(2)}%`
                : "NO OHLCV"}
          </span>
        </div>
        {ohlcv?.candles && (
          <OhlcvSparkline candles={ohlcv.candles} strokeColor={bandColor} />
        )}
      </div>

      {/* Quant Tags (Clean Human-Readable Micro-Typography) */}
      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
        <span
          className={`rounded-[2px] border px-1.5 py-0.5 ${
            pool.botWashTag === "BOT_INFLATED"
              ? "border-[#FF9F1C]/40 bg-[#FF9F1C]/10 text-[#FF9F1C]"
              : pool.botWashTag === "ORGANIC"
                ? "border-[#38E8B0]/40 bg-[#38E8B0]/10 text-[#38E8B0]"
                : "border-[#1C2127] bg-[#050709] text-[#8A94A6]"
          }`}
        >
          {formatBotWashLabel(pool.botWashTag, pool.buysPerWallet)}
        </span>

        <span className="rounded-[2px] border border-[#1C2127] bg-[#050709] px-1.5 py-0.5 text-[#8A94A6]">
          {formatMomentumLabel(pool.momentumDecayTag)}
        </span>

        {pool.divergenceSignal !== "NONE" && (
          <span
            className={`rounded-[2px] border px-1.5 py-0.5 font-semibold ${
              pool.divergenceSignal === "STEALTH_DISTRIBUTION"
                ? "border-[#FF3B5C]/50 bg-[#FF3B5C]/15 text-[#FF3B5C]"
                : "border-[#38E8B0]/50 bg-[#38E8B0]/15 text-[#38E8B0]"
            }`}
          >
            {formatDivergenceLabel(pool.divergenceSignal)}
          </span>
        )}
      </div>

      {/* Order Flow Bar */}
      <div className="rounded-[2px] border border-[#1C2127] bg-[#050709] p-2">
        <div className="flex items-center justify-between font-mono text-[10px] text-[#8A94A6]">
          <span>24H ORDER FLOW</span>
          <span>
            {formatCompactCount(pool.buys24h)} Buys · {formatCompactCount(pool.sells24h)} Sells (
            {pool.buySellImbalance >= 0 ? "+" : ""}
            {Math.round(pool.buySellImbalance * 100)}% net)
          </span>
        </div>
        <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-[1px] bg-[#1C2127]">
          <div className="bg-[#38E8B0]" style={{ width: `${buyPct}%` }} />
          <div className="bg-[#FF3B5C]" style={{ width: `${sellPct}%` }} />
        </div>
      </div>

      {/* Diagnostic Thesis */}
      <p className="text-[11px] leading-relaxed text-[#ECEFF4]/90">{pool.thesis}</p>

      <div className="flex items-center justify-between border-t border-[#1C2127] pt-2 font-mono text-[10px] text-[#8A94A6]">
        <span>
          {pool.address.slice(0, 6)}...{pool.address.slice(-6)} · J/K NEXT
        </span>
        <a
          href={`https://www.geckoterminal.com/solana/pools/${pool.address}?utm_source=coingecko-longtail&utm_medium=referral`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#38E8B0] hover:underline"
        >
          GeckoTerminal ↗
        </a>
      </div>
    </aside>
  );
}
