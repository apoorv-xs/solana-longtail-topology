"use client";

import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_POOL_FILTERS,
  filterSolanaPools,
  type AgeFilter,
  type MinLiquidityFilter,
  type PoolFilterState,
} from "@/lib/coingecko/filters";
import type { RiskBand, ScoredSolanaPool } from "@/lib/coingecko/schema";
import { RISK_BAND_COLORS } from "@/lib/coingecko/topology";
import { PoolInsightDrawer } from "./PoolInsightDrawer";
import { SolanaTopologyCanvas, type CameraPreset } from "./SolanaTopologyCanvas";

interface PoolsApiPayload {
  source: "live" | "cache" | "fixture";
  originSource?: "live" | "fixture";
  cachedAt: string;
  attribution: {
    text: string;
    url: string;
  };
  pools: ScoredSolanaPool[];
}

export function TopologyDashboard({ initialData }: { initialData: PoolsApiPayload }) {
  const [data, setData] = useState<PoolsApiPayload>(initialData);
  const [feedMode, setFeedMode] = useState<"pools" | "trending">("pools");
  const [filters, setFilters] = useState<PoolFilterState>(DEFAULT_POOL_FILTERS);
  const [selectedPool, setSelectedPool] = useState<ScoredSolanaPool | null>(
    initialData.pools[0] ?? null
  );
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("orbit");

  useEffect(() => {
    let active = true;
    fetch(`/api/solana/pools?mode=${feedMode}&limit=24`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: PoolsApiPayload | null) => {
        if (!active || !payload?.pools?.length) return;
        setData(payload);
        setSelectedPool(payload.pools[0] ?? null);
      })
      .catch(() => {
        // Keep current state on transient network failure
      });
    return () => {
      active = false;
    };
  }, [feedMode]);

  const filteredPools = useMemo(
    () => filterSolanaPools(data.pools, filters),
    [data.pools, filters]
  );

  const availableDexes = useMemo(
    () => Array.from(new Set(data.pools.map((p) => p.dex))).sort(),
    [data.pools]
  );

  const effectiveSource = data.originSource ?? data.source;

  const handleSelectPool = (pool: ScoredSolanaPool) => {
    setSelectedPool(pool);
    setDrawerOpen(true);
  };

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#070b12] text-slate-100 select-none">
      <SolanaTopologyCanvas
        pools={filteredPools}
        selectedPoolId={selectedPool?.id ?? null}
        onSelectPool={handleSelectPool}
        cameraPreset={cameraPreset}
      />

      {/* Top HUD + Filter Bar */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-2.5 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="pointer-events-auto rounded-xl border border-slate-800/80 bg-[#0b111c]/88 px-4 py-3 backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
              <h1 className="font-mono text-xs font-semibold tracking-widest text-slate-100 uppercase sm:text-sm">
                Solana Long-Tail Topology
              </h1>
              <span className="rounded border border-slate-700 bg-slate-900/90 px-2 py-0.5 font-mono text-[10px] tracking-wider text-slate-300 uppercase">
                {effectiveSource} · {filteredPools.length}/{data.pools.length} pools
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Elevation = Liquidity Depth · Pulse = 24h Velocity · Ring = Survival Score
            </p>
          </div>

          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            {/* Feed Mode */}
            <div className="flex items-center gap-1 rounded-xl border border-slate-800/80 bg-[#0b111c]/88 p-1 backdrop-blur-md">
              {(
                [
                  ["pools", "Top Pools"],
                  ["trending", "Trending"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setFeedMode(mode)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-[11px] transition ${
                    feedMode === mode
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Camera Presets */}
            <div className="flex items-center gap-1 rounded-xl border border-slate-800/88 bg-[#0b111c]/88 p-1 backdrop-blur-md">
              {(
                [
                  ["orbit", "Orbit 30°"],
                  ["core", "Core"],
                  ["top", "Top-Down"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCameraPreset(key)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-[11px] transition ${
                    cameraPreset === key
                      ? "bg-slate-800 text-emerald-300"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Interactive Filter Bar */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 self-start rounded-xl border border-slate-800/80 bg-[#0b111c]/85 px-3 py-2 font-mono text-[11px] backdrop-blur-md">
          <div className="flex items-center gap-1">
            {(
              [
                ["all", "All"],
                ["healthy", "Healthy"],
                ["watch", "Watch"],
                ["rug_risk", "Rug Risk"],
              ] as const
            ).map(([band, label]) => (
              <button
                key={band}
                type="button"
                onClick={() =>
                  setFilters((f) => ({ ...f, riskBand: band as "all" | RiskBand }))
                }
                className={`flex items-center gap-1.5 rounded-md px-2 py-1 transition ${
                  filters.riskBand === band
                    ? "bg-slate-800 text-slate-100"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {band !== "all" && (
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: RISK_BAND_COLORS[band] }}
                  />
                )}
                {label}
              </button>
            ))}
          </div>

          <span className="hidden h-4 w-px bg-slate-800 sm:inline-block" />

          <select
            aria-label="Filter by pool age"
            value={filters.age}
            onChange={(e) =>
              setFilters((f) => ({ ...f, age: e.target.value as AgeFilter }))
            }
            className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-slate-200 outline-none"
          >
            <option value="all">Age: Any</option>
            <option value="24h">Age: &lt; 24h</option>
            <option value="7d">Age: &lt; 7d</option>
            <option value="mature">Age: 7d+</option>
          </select>

          <select
            aria-label="Filter by minimum liquidity"
            value={filters.minLiquidity}
            onChange={(e) =>
              setFilters((f) => ({
                ...f,
                minLiquidity: Number(e.target.value) as MinLiquidityFilter,
              }))
            }
            className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-slate-200 outline-none"
          >
            <option value={0}>Min Liq: Any</option>
            <option value={10000}>Min Liq: $10K+</option>
            <option value={50000}>Min Liq: $50K+</option>
            <option value={250000}>Min Liq: $250K+</option>
          </select>

          <select
            aria-label="Filter by DEX"
            value={filters.dex}
            onChange={(e) => setFilters((f) => ({ ...f, dex: e.target.value }))}
            className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-slate-200 outline-none"
          >
            <option value="all">DEX: All</option>
            {availableDexes.map((dex) => (
              <option key={dex} value={dex}>
                {dex}
              </option>
            ))}
          </select>
        </div>
      </header>

      {/* Bottom Insight Drawer + Mandatory CoinGecko Attribution */}
      <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-start justify-between gap-3 p-4 sm:flex-row sm:items-end sm:p-6">
        {drawerOpen && selectedPool ? (
          <PoolInsightDrawer
            pool={selectedPool}
            onClose={() => setDrawerOpen(false)}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              if (!selectedPool && filteredPools[0]) {
                setSelectedPool(filteredPools[0]);
              }
              setDrawerOpen(true);
            }}
            className="pointer-events-auto rounded-lg border border-slate-800/80 bg-[#0b111c]/88 px-3 py-1.5 font-mono text-xs text-slate-300 backdrop-blur-md hover:border-emerald-500/40"
          >
            Open Insight Drawer
          </button>
        )}

        <a
          href={data.attribution.url}
          target="_blank"
          rel="noopener noreferrer"
          className="pointer-events-auto rounded-lg border border-slate-800/80 bg-[#0b111c]/88 px-3 py-1.5 text-xs text-slate-300 underline-offset-2 transition hover:border-emerald-500/40 hover:text-emerald-300 hover:underline backdrop-blur-md"
        >
          {data.attribution.text}
        </a>
      </footer>
    </div>
  );
}
