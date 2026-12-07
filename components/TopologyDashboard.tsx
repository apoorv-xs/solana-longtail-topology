"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_POOL_FILTERS,
  filterSolanaPools,
  type MinLiquidityFilter,
  type PoolFilterState,
} from "@/lib/coingecko/filters";
import type { MarketRegimeSummary } from "@/lib/coingecko/regime";
import type { RiskBand, ScoredSolanaPool } from "@/lib/coingecko/schema";
import { computePoolTopologyLayout, RISK_BAND_COLORS } from "@/lib/coingecko/topology";
import { PoolInsightDrawer } from "./PoolInsightDrawer";
import { SolanaTopologyCanvas, type CameraPreset } from "./SolanaTopologyCanvas";

interface PoolsApiPayload {
  source: "live" | "cache" | "fixture";
  originSource?: "live" | "fixture";
  cachedAt: string;
  attribution: {
    text: string;
    url: string;
    geckoTerminalUrl?: string;
  };
  regime: MarketRegimeSummary;
  pools: ScoredSolanaPool[];
}

export function TopologyDashboard({ initialData }: { initialData: PoolsApiPayload }) {
  const [data, setData] = useState<PoolsApiPayload>(initialData);
  const [feedMode, setFeedMode] = useState<"pools" | "trending" | "megafilter">("pools");
  const [loading, setLoading] = useState<boolean>(false);
  const [filters, setFilters] = useState<PoolFilterState>(DEFAULT_POOL_FILTERS);
  const [selectedPool, setSelectedPool] = useState<ScoredSolanaPool | null>(
    initialData.pools[0] ?? null
  );
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("orbit");
  const [flyTarget, setFlyTarget] = useState<[number, number, number] | null>(null);
  const activeFetchModeRef = useRef<string | null>(null);

  useEffect(() => {
    if (activeFetchModeRef.current === feedMode) return;
    activeFetchModeRef.current = feedMode;
    const controller = new AbortController();
    setLoading(true);

    fetch(`/api/solana/pools?mode=${feedMode}&limit=24`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: PoolsApiPayload | null) => {
        if (controller.signal.aborted || !payload?.pools?.length) return;
        setData(payload);
        setSelectedPool(payload.pools[0] ?? null);
        setFlyTarget(null);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          activeFetchModeRef.current = null;
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [feedMode]);

  const filteredPools = useMemo(
    () => filterSolanaPools(data.pools, filters),
    [data.pools, filters]
  );

  const layoutNodes = useMemo(
    () => computePoolTopologyLayout(filteredPools),
    [filteredPools]
  );

  const availableDexes = useMemo(
    () => Array.from(new Set(data.pools.map((p) => p.dex))).slice(0, 4),
    [data.pools]
  );

  const effectiveSource = data.originSource ?? data.source;

  const handleSelectPool = useCallback(
    (pool: ScoredSolanaPool) => {
      setSelectedPool(pool);
      setDrawerOpen(true);
      const node = layoutNodes.find((n) => n.pool.id === pool.id);
      if (node) setFlyTarget(node.position);
    },
    [layoutNodes]
  );

  // Keyboard navigation: J/K or Left/Right step pools, 1/2/3 presets, Esc reset overview
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === "1") setCameraPreset("orbit");
      else if (e.key === "2") setCameraPreset("core");
      else if (e.key === "3") setCameraPreset("top");
      else if (e.key === "Escape") {
        setFlyTarget(null);
        setCameraPreset("orbit");
      } else if (
        (e.key === "j" || e.key === "J" || e.key === "ArrowRight") &&
        filteredPools.length > 0
      ) {
        const idx = filteredPools.findIndex((p) => p.id === selectedPool?.id);
        const next = filteredPools[(idx + 1) % filteredPools.length];
        handleSelectPool(next);
      } else if (
        (e.key === "k" || e.key === "K" || e.key === "ArrowLeft") &&
        filteredPools.length > 0
      ) {
        const idx = filteredPools.findIndex((p) => p.id === selectedPool?.id);
        const prev =
          filteredPools[(idx - 1 + filteredPools.length) % filteredPools.length];
        handleSelectPool(prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filteredPools, selectedPool, handleSelectPool]);

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#060709] text-[#ECEFF4] select-none tabular-nums">
      <SolanaTopologyCanvas
        pools={filteredPools}
        selectedPoolId={selectedPool?.id ?? null}
        onSelectPool={handleSelectPool}
        cameraPreset={cameraPreset}
        flyTarget={flyTarget}
      />

      {/* Top Swiss Terminal HUD + Live Market Regime Strip + Command Strip */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-1.5 p-3 sm:p-4">
        {/* Row 1: Title + Live Market Regime Strip + Camera Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/92 px-3 py-1.5 backdrop-blur-sm">
            <span className="inline-block h-2 w-2 rounded-[1px] bg-[#38E8B0]" />
            <h1 className="font-mono text-xs font-semibold tracking-wider text-[#ECEFF4] uppercase">
              Solana Long-Tail Topology
            </h1>
            <span className="rounded-[2px] border border-[#1C2127] bg-[#060709] px-1.5 py-0.5 font-mono text-[10px] text-[#8A94A6] uppercase">
              {loading ? "SYNCING" : effectiveSource} · {filteredPools.length}/
              {data.pools.length}
            </span>
          </div>

          {/* Camera Presets */}
          <div className="pointer-events-auto flex items-center gap-1 rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/92 p-0.5 font-mono text-[11px] backdrop-blur-sm">
            {(
              [
                ["orbit", "1·ORBIT"],
                ["core", "2·CORE"],
                ["top", "3·TOP"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setFlyTarget(null);
                  setCameraPreset(key);
                }}
                className={`rounded-[2px] px-2 py-1 transition ${
                  cameraPreset === key
                    ? "bg-[#1C2127] text-[#38E8B0]"
                    : "text-[#8A94A6] hover:text-[#ECEFF4]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Row 2: Live Market Regime Strip */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/92 px-3 py-1.5 font-mono text-[11px] backdrop-blur-sm">
          <span className="text-[#8A94A6]">{data.regime.headline}</span>
          <button
            type="button"
            onClick={() =>
              setFilters((f) => ({
                ...f,
                stealthTrapsOnly: !f.stealthTrapsOnly,
                riskBand: "all",
              }))
            }
            className={`rounded-[2px] border px-2 py-0.5 text-[10px] font-semibold uppercase transition ${
              filters.stealthTrapsOnly
                ? "border-[#FF3B5C] bg-[#FF3B5C]/20 text-[#FF3B5C]"
                : "border-[#FF3B5C]/40 bg-[#FF3B5C]/10 text-[#FF3B5C] hover:bg-[#FF3B5C]/20"
            }`}
          >
            Stealth Traps ({data.regime.stealthTrapCount})
          </button>
        </div>

        {/* Row 3: 32px Segmented Swiss-Terminal Command Strip (zero native <select>) */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/92 px-2 py-1 font-mono text-[10px] backdrop-blur-sm">
          {/* Feed Mode Tabs */}
          {(
            [
              ["pools", "Top Pools"],
              ["trending", "Trending"],
              ["megafilter", "Analyst Megafilter"],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setFeedMode(mode)}
              className={`h-6 rounded-[2px] px-2 uppercase transition ${
                feedMode === mode
                  ? "bg-[#38E8B0]/15 text-[#38E8B0]"
                  : "text-[#8A94A6] hover:text-[#ECEFF4]"
              }`}
            >
              {label}
            </button>
          ))}

          <span className="h-4 w-px bg-[#1C2127]" />

          {/* Risk Band Chips */}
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
                setFilters((f) => ({
                  ...f,
                  stealthTrapsOnly: false,
                  riskBand: band as "all" | RiskBand,
                }))
              }
              className={`flex h-6 items-center gap-1 rounded-[2px] px-2 uppercase transition ${
                !filters.stealthTrapsOnly && filters.riskBand === band
                  ? "bg-[#1C2127] text-[#ECEFF4]"
                  : "text-[#8A94A6] hover:text-[#ECEFF4]"
              }`}
            >
              {band !== "all" && (
                <span
                  className="h-1.5 w-1.5 rounded-[1px]"
                  style={{ backgroundColor: RISK_BAND_COLORS[band] }}
                />
              )}
              {label}
            </button>
          ))}

          <span className="hidden h-4 w-px bg-[#1C2127] sm:inline-block" />

          {/* Min Liquidity Pills */}
          {(
            [
              [0, "Any TVL"],
              [10_000, "$10K+"],
              [50_000, "$50K+"],
              [250_000, "$250K+"],
            ] as const
          ).map(([minLiq, label]) => (
            <button
              key={minLiq}
              type="button"
              onClick={() =>
                setFilters((f) => ({
                  ...f,
                  minLiquidity: minLiq as MinLiquidityFilter,
                }))
              }
              className={`hidden h-6 rounded-[2px] px-2 uppercase transition sm:inline-flex sm:items-center ${
                filters.minLiquidity === minLiq
                  ? "bg-[#1C2127] text-[#ECEFF4]"
                  : "text-[#8A94A6] hover:text-[#ECEFF4]"
              }`}
            >
              {label}
            </button>
          ))}

          <span className="hidden h-4 w-px bg-[#1C2127] md:inline-block" />

          {/* DEX Pills */}
          <button
            type="button"
            onClick={() => setFilters((f) => ({ ...f, dex: "all" }))}
            className={`hidden h-6 rounded-[2px] px-2 uppercase transition md:inline-flex md:items-center ${
              filters.dex === "all"
                ? "bg-[#1C2127] text-[#ECEFF4]"
                : "text-[#8A94A6] hover:text-[#ECEFF4]"
            }`}
          >
            All DEX
          </button>
          {availableDexes.map((dex) => (
            <button
              key={dex}
              type="button"
              onClick={() => setFilters((f) => ({ ...f, dex }))}
              className={`hidden h-6 rounded-[2px] px-2 uppercase transition md:inline-flex md:items-center ${
                filters.dex === dex
                  ? "bg-[#1C2127] text-[#ECEFF4]"
                  : "text-[#8A94A6] hover:text-[#ECEFF4]"
              }`}
            >
              {dex}
            </button>
          ))}
        </div>
      </header>

      {/* Bottom Insight Drawer + Official CoinGecko & GeckoTerminal SVG Lockup */}
      <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-start justify-between gap-2.5 p-3 sm:flex-row sm:items-end sm:p-4">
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
            className="pointer-events-auto rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/92 px-3 py-1.5 font-mono text-xs text-[#ECEFF4] backdrop-blur-sm hover:border-[#38E8B0]/50"
          >
            Open Insight Drawer
          </button>
        )}

        <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/92 px-3 py-1.5 text-xs text-[#8A94A6] backdrop-blur-sm">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <circle cx="12" cy="12" r="10" fill="#8DC63F" />
            <circle cx="14.5" cy="9.5" r="2" fill="#060709" />
            <path
              d="M7 14.5C8.5 16.5 12.5 17.2 15.5 15.2"
              stroke="#060709"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
          <span>Powered by</span>
          <a
            href={data.attribution.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-[#ECEFF4] underline-offset-2 hover:text-[#38E8B0] hover:underline"
          >
            CoinGecko API
          </a>
          <span>| On-chain data by</span>
          <a
            href={
              data.attribution.geckoTerminalUrl ??
              "https://www.geckoterminal.com?utm_source=coingecko-longtail&utm_medium=referral"
            }
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-[#ECEFF4] underline-offset-2 hover:text-[#38E8B0] hover:underline"
          >
            GeckoTerminal
          </a>
        </div>
      </footer>
    </div>
  );
}
