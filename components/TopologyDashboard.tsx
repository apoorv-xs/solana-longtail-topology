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
import { formatDexName } from "@/lib/scene/lookdevConfig";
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
  const [spotlightActive, setSpotlightActive] = useState<boolean>(false);
  const [tourActive, setTourActive] = useState<boolean>(false);
  const [tourStep, setTourStep] = useState<number>(0);
  const [selectedPool, setSelectedPool] = useState<ScoredSolanaPool | null>(
    initialData.pools[0] ?? null
  );
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("orbit");
  const [flyTarget, setFlyTarget] = useState<[number, number, number] | null>(null);
  const [showLegendPopover, setShowLegendPopover] = useState<boolean>(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [mobileRegimeExpanded, setMobileRegimeExpanded] = useState<boolean>(false);
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const [secondsAgo, setSecondsAgo] = useState<number>(0);

  const activeFetchModeRef = useRef<string | null>(null);
  const lastUpdatedAtRef = useRef<number>(0);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 640);
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  useEffect(() => {
    lastUpdatedAtRef.current = Date.now();
    const timer = window.setInterval(() => {
      setSecondsAgo(Math.max(0, Math.floor((Date.now() - lastUpdatedAtRef.current) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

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
        lastUpdatedAtRef.current = Date.now();
        setSecondsAgo(0);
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

  const activeFilterCount =
    (filters.riskBand !== "all" ? 1 : 0) +
    (filters.minLiquidity > 0 ? 1 : 0) +
    (filters.dex !== "all" ? 1 : 0) +
    (filters.age !== "all" ? 1 : 0);

  const handleSelectPool = useCallback(
    (pool: ScoredSolanaPool) => {
      setSelectedPool(pool);
      setDrawerOpen(true);
      const node = layoutNodes.find((n) => n.pool.id === pool.id);
      if (node) setFlyTarget(node.position);
    },
    [layoutNodes]
  );

  const stepPool = useCallback(
    (dir: 1 | -1) => {
      if (filteredPools.length === 0) return;
      const idx = filteredPools.findIndex((p) => p.id === selectedPool?.id);
      const next =
        filteredPools[(idx + dir + filteredPools.length) % filteredPools.length];
      handleSelectPool(next);
    },
    [filteredPools, selectedPool, handleSelectPool]
  );

  const toggleSpotlight = useCallback(() => {
    setSpotlightActive((prev) => {
      const next = !prev;
      if (next) {
        const firstTrap = filteredPools.find(
          (p) => p.divergenceSignal === "STEALTH_DISTRIBUTION"
        );
        if (firstTrap) {
          setSelectedPool(firstTrap);
          const node = layoutNodes.find((n) => n.pool.id === firstTrap.id);
          if (node) setFlyTarget(node.position);
        }
      } else {
        setFlyTarget(null);
        setCameraPreset("orbit");
      }
      return next;
    });
  }, [filteredPools, layoutNodes]);

  const cycleCameraPreset = useCallback(() => {
    setFlyTarget(null);
    setCameraPreset((prev) =>
      prev === "orbit" ? "core" : prev === "core" ? "top" : "orbit"
    );
  }, []);

  const TOUR_CAPTIONS = useMemo(
    () => [
      "1/5 · 20 live Solana pools mapped by TVL height, 24h volume width, and risk distance from core.",
      "2/5 · Spotlight Mode isolates Stealth Distribution traps where bump bots mask whale exits.",
      "3/5 · High buy-to-sell tx counts at tiny average clips contradict deep 24h price drawdowns.",
      "4/5 · Every score fuses live CoinGecko Analyst pool telemetry, OHLCV drawdown, and clip heuristics.",
      "5/5 · Overhead radar exposes DEX concentration and outer-rim rug clustering in one glance.",
    ],
    []
  );

  const exitTour = useCallback(() => {
    setTourActive(false);
    setTourStep(0);
    setSpotlightActive(false);
    setFlyTarget(null);
    setCameraPreset("orbit");
  }, []);

  const toggleTour = useCallback(() => {
    setTourActive((prev) => {
      if (prev) {
        setTourStep(0);
        setSpotlightActive(false);
        setFlyTarget(null);
        setCameraPreset("orbit");
        return false;
      }
      setTourStep(0);
      return true;
    });
  }, []);

  // 5-Step Guided Tour (5.0s per step, ends cleanly after Step 5)
  useEffect(() => {
    if (!tourActive) return;
    let step = 0;

    const runStep = (idx: number) => {
      setTourStep(idx);
      const traps = [...filteredPools]
        .filter((p) => p.divergenceSignal === "STEALTH_DISTRIBUTION")
        .sort((a, b) => a.survivalScore - b.survivalScore);
      const fallbackSorted = [...filteredPools].sort(
        (a, b) => a.survivalScore - b.survivalScore
      );
      const trap1 = traps[0] ?? fallbackSorted[0];
      const trap2 = traps[1] ?? fallbackSorted[1] ?? trap1;

      if (idx === 0) {
        setSpotlightActive(false);
        setFlyTarget(null);
        setCameraPreset("orbit");
      } else if (idx === 1) {
        setCameraPreset("orbit");
        setFlyTarget(null);
        setSpotlightActive(true);
      } else if (idx === 2 && trap1) {
        setSpotlightActive(true);
        setSelectedPool(trap1);
        setDrawerOpen(true);
        const node = layoutNodes.find((n) => n.pool.id === trap1.id);
        if (node) setFlyTarget(node.position);
      } else if (idx === 3 && trap2) {
        setSpotlightActive(true);
        setSelectedPool(trap2);
        setDrawerOpen(true);
        const node = layoutNodes.find((n) => n.pool.id === trap2.id);
        if (node) setFlyTarget(node.position);
      } else if (idx === 4) {
        setSpotlightActive(false);
        setFlyTarget(null);
        setCameraPreset("top");
      }
    };

    runStep(0);
    const id = window.setInterval(() => {
      step += 1;
      if (step >= 5) {
        window.clearInterval(id);
        exitTour();
        return;
      }
      runStep(step);
    }, 5000);

    return () => window.clearInterval(id);
  }, [tourActive, filteredPools, layoutNodes, exitTour]);

  // Keyboard navigation: J/K or Left/Right step pools, 1/2/3 presets, T tour, Esc reset overview
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "t") {
        toggleTour();
      } else if (e.key === "1") {
        setTourActive(false);
        setFlyTarget(null);
        setCameraPreset("orbit");
      } else if (e.key === "2") {
        setTourActive(false);
        setFlyTarget(null);
        setCameraPreset("core");
      } else if (e.key === "3") {
        setTourActive(false);
        setFlyTarget(null);
        setCameraPreset("top");
      } else if (e.key === "Escape") {
        exitTour();
      } else if (e.key === "j" || e.key === "J" || e.key === "ArrowRight") {
        setTourActive(false);
        stepPool(1);
      } else if (e.key === "k" || e.key === "K" || e.key === "ArrowLeft") {
        setTourActive(false);
        stepPool(-1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stepPool, toggleTour, exitTour]);

  const cameraPresetLabel =
    cameraPreset === "orbit"
      ? "1·ORBIT"
      : cameraPreset === "core"
        ? "2·CORE"
        : "3·TOP";

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#050709] text-[#ECEFF4] select-none tabular-nums">
      <SolanaTopologyCanvas
        pools={filteredPools}
        selectedPoolId={selectedPool?.id ?? null}
        spotlightActive={spotlightActive}
        tourActive={tourActive}
        tourStep={tourStep}
        onUserInterrupt={() => setTourActive(false)}
        onSelectPool={(pool) => {
          setTourActive(false);
          handleSelectPool(pool);
        }}
        cameraPreset={cameraPreset}
        flyTarget={flyTarget}
      />

      {/* TOP HUD */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-1.5 p-2.5 sm:p-4">
        {isMobile ? (
          <>
            {/* Mobile Row 1: 44px Single-Row Top Bar */}
            <div className="pointer-events-auto flex h-11 items-center justify-between gap-2 rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/94 px-2.5 backdrop-blur-sm">
              <div className="flex items-center gap-2">
                <h1 className="font-mono text-[11px] font-semibold tracking-wider text-[#ECEFF4] uppercase">
                  Solana Topology
                </h1>
                <span className="flex items-center gap-1 font-mono text-[10px] text-[#38E8B0]">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#38E8B0]" />
                  {filteredPools.length}/{data.pools.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5 font-mono text-[10px]">
                <button
                  type="button"
                  onClick={cycleCameraPreset}
                  className="rounded-[2px] border border-[#1C2127] bg-[#050709] px-2 py-1 text-[#38E8B0]"
                >
                  {cameraPresetLabel}
                </button>
                <button
                  type="button"
                  onClick={toggleTour}
                  className={`rounded-[2px] border px-2 py-1 font-semibold ${
                    tourActive
                      ? "border-[#FF3B5C]/70 bg-[#FF3B5C]/15 text-[#FF3B5C]"
                      : "border-[#1C2127] bg-[#050709] text-[#ECEFF4]"
                  }`}
                >
                  {tourActive ? "STOP" : "TOUR"}
                </button>
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen(true)}
                  className="rounded-[2px] border border-[#1C2127] bg-[#050709] px-2 py-1 text-[#ECEFF4]"
                >
                  Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
                </button>
              </div>
            </div>

            {/* Mobile Row 2: 36px Single-Row Compact Regime Strip */}
            <div className="pointer-events-auto flex min-h-9 items-center justify-between gap-2 rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/94 px-2.5 py-1 font-mono text-[10px] backdrop-blur-sm">
              <button
                type="button"
                onClick={() => setMobileRegimeExpanded((v) => !v)}
                className="truncate text-left text-[#8A94A6]"
              >
                {mobileRegimeExpanded
                  ? data.regime.headline
                  : `BOT REGIME · ${data.regime.botInflatedPct}% BOT`}
              </button>
              <button
                type="button"
                onClick={toggleSpotlight}
                className={`shrink-0 rounded-[2px] border px-2 py-0.5 font-semibold uppercase ${
                  spotlightActive
                    ? "border-[#FF3B5C] bg-[#FF3B5C]/25 text-[#FF3B5C]"
                    : "border-[#FF3B5C]/40 bg-[#FF3B5C]/10 text-[#FF3B5C]"
                }`}
              >
                Traps ({data.regime.stealthTrapCount})
              </button>
            </div>
          </>
        ) : (
          <>
            {/* Desktop Row 1: Title + Live Ticker + Camera Presets */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/92 px-3 py-1.5 backdrop-blur-sm">
                <span className="inline-block h-2 w-2 rounded-[1px] bg-[#38E8B0]" />
                <h1 className="font-mono text-xs font-semibold tracking-wider text-[#ECEFF4] uppercase">
                  Solana Long-Tail Topology
                </h1>
                <span className="rounded-[2px] border border-[#1C2127] bg-[#050709] px-1.5 py-0.5 font-mono text-[10px] text-[#8A94A6] uppercase">
                  {loading ? "SYNCING" : effectiveSource} · {filteredPools.length}/
                  {data.pools.length}
                </span>
                <span className="font-mono text-[10px] text-[#8A94A6]">
                  Updated {secondsAgo}s ago
                </span>
              </div>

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
                      setTourActive(false);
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
                <span className="h-4 w-px bg-[#1C2127]" />
                <button
                  type="button"
                  onClick={toggleTour}
                  className={`rounded-[2px] border px-2 py-1 font-semibold transition ${
                    tourActive
                      ? "border-[#FF3B5C]/70 bg-[#FF3B5C]/15 text-[#FF3B5C]"
                      : "border-[#38E8B0]/35 bg-[#38E8B0]/10 text-[#38E8B0] hover:bg-[#38E8B0]/20"
                  }`}
                >
                  {tourActive ? "STOP TOUR" : "TOUR"}
                </button>
              </div>
            </div>

            {/* Desktop Row 2: Live Market Regime Strip + Stealth Traps Spotlight */}
            <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/92 px-3 py-1.5 font-mono text-[11px] backdrop-blur-sm">
              <span className="text-[#8A94A6]">{data.regime.headline}</span>
              <button
                type="button"
                onClick={toggleSpotlight}
                className={`rounded-[2px] border px-2 py-0.5 text-[10px] font-semibold uppercase transition ${
                  spotlightActive
                    ? "border-[#FF3B5C] bg-[#FF3B5C]/25 text-[#FF3B5C]"
                    : "border-[#FF3B5C]/40 bg-[#FF3B5C]/10 text-[#FF3B5C] hover:bg-[#FF3B5C]/20"
                }`}
              >
                {spotlightActive ? "Exit Spotlight · " : ""}Stealth Traps (
                {data.regime.stealthTrapCount})
              </button>
            </div>

            {/* Desktop Row 3: 32px Segmented Swiss-Terminal Command Strip */}
            <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 self-start rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/92 px-2 py-1 font-mono text-[10px] backdrop-blur-sm">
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

              <span className="h-4 w-px bg-[#1C2127]" />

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
                  className={`h-6 rounded-[2px] px-2 uppercase transition ${
                    filters.minLiquidity === minLiq
                      ? "bg-[#1C2127] text-[#ECEFF4]"
                      : "text-[#8A94A6] hover:text-[#ECEFF4]"
                  }`}
                >
                  {label}
                </button>
              ))}

              <span className="h-4 w-px bg-[#1C2127]" />

              <button
                type="button"
                onClick={() => setFilters((f) => ({ ...f, dex: "all" }))}
                className={`h-6 rounded-[2px] px-2 uppercase transition ${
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
                  className={`h-6 rounded-[2px] px-2 uppercase transition ${
                    filters.dex === dex
                      ? "bg-[#1C2127] text-[#ECEFF4]"
                      : "text-[#8A94A6] hover:text-[#ECEFF4]"
                  }`}
                >
                  {formatDexName(dex)}
                </button>
              ))}
            </div>

            {tourActive && (
              <div
                role="status"
                aria-live="polite"
                className="pointer-events-none mt-1 flex justify-center self-center"
              >
                <div className="w-full max-w-2xl overflow-hidden rounded-[2px] border border-[#1C2127] bg-[#080b10]/88 shadow-2xl backdrop-blur-sm">
                  <div className="px-3 py-1.5 font-mono text-[12px] text-[#ECEFF4]">
                    {TOUR_CAPTIONS[tourStep] ?? TOUR_CAPTIONS[0]}
                  </div>
                  <div className="h-0.5 w-full bg-[#1C2127]">
                    <div
                      className="h-full bg-[#38E8B0] transition-all duration-300"
                      style={{ width: `${((tourStep + 1) / 5) * 100}%` }}
                    />
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </header>

      {/* Mobile On-Demand 65vh Bottom Filters Sheet */}
      {isMobile && mobileFiltersOpen && (
        <div className="pointer-events-auto fixed inset-x-0 bottom-0 z-30 flex max-h-[65vh] flex-col gap-3 overflow-y-auto rounded-t-[4px] border-t border-[#293C53] bg-[#0A0C0E]/98 p-4 font-mono text-xs">
          <div className="flex items-center justify-between border-b border-[#1C2127] pb-2">
            <span className="font-semibold uppercase">Feed &amp; Risk Filters</span>
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="rounded-[2px] border border-[#1C2127] px-2 py-0.5 text-[#8A94A6]"
            >
              Done
            </button>
          </div>

          <div>
            <div className="mb-1 text-[10px] text-[#8A94A6] uppercase">Feed Source</div>
            <div className="flex flex-wrap gap-1.5">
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
                  className={`rounded-[2px] border px-2.5 py-1 text-[11px] ${
                    feedMode === mode
                      ? "border-[#38E8B0] bg-[#38E8B0]/15 text-[#38E8B0]"
                      : "border-[#1C2127] text-[#8A94A6]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1 text-[10px] text-[#8A94A6] uppercase">Risk Band</div>
            <div className="flex flex-wrap gap-1.5">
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
                  className={`rounded-[2px] border px-2.5 py-1 text-[11px] ${
                    filters.riskBand === band
                      ? "border-[#ECEFF4] bg-[#1C2127] text-[#ECEFF4]"
                      : "border-[#1C2127] text-[#8A94A6]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1 text-[10px] text-[#8A94A6] uppercase">Min Liquidity</div>
            <div className="flex flex-wrap gap-1.5">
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
                  className={`rounded-[2px] border px-2.5 py-1 text-[11px] ${
                    filters.minLiquidity === minLiq
                      ? "border-[#ECEFF4] bg-[#1C2127] text-[#ECEFF4]"
                      : "border-[#1C2127] text-[#8A94A6]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Mobile-only 1-Line Swiss-Terminal Tour Caption Pill */}
      {isMobile && tourActive && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-[184px] z-20 flex justify-center px-3"
        >
          <div className="w-full max-w-xl overflow-hidden rounded-[2px] border border-[#1C2127] bg-[#080b10]/88 shadow-2xl backdrop-blur-sm">
            <div className="px-3 py-1.5 font-mono text-[12px] text-[#ECEFF4]">
              {TOUR_CAPTIONS[tourStep] ?? TOUR_CAPTIONS[0]}
            </div>
            <div className="h-0.5 w-full bg-[#1C2127]">
              <div
                className="h-full bg-[#38E8B0] transition-all duration-300"
                style={{ width: `${((tourStep + 1) / 5) * 100}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* BOTTOM INSIGHT DRAWER + ENCODING LEGEND + COINGECKO ATTRIBUTION */}
      <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-start justify-between gap-2 p-2.5 sm:flex-row sm:items-end sm:p-4">
        {drawerOpen && selectedPool ? (
          <PoolInsightDrawer
            pool={selectedPool}
            onClose={() => setDrawerOpen(false)}
            onPrev={() => stepPool(-1)}
            onNext={() => stepPool(1)}
            isMobile={isMobile}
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

        <div className="pointer-events-auto flex w-full flex-col items-end gap-1.5 sm:w-auto">
          {/* Desktop 1-Line Collapsible Encoding Legend */}
          {!isMobile && (
            <div className="relative flex flex-col items-end">
              {showLegendPopover && (
                <div className="mb-1.5 w-80 rounded-[2px] border border-[#293C53] bg-[#0A0C0E]/96 p-2.5 font-mono text-[10px] text-[#8A94A6] shadow-2xl">
                  <div className="mb-1 font-semibold text-[#ECEFF4]">
                    3D Spatial Encoding Key
                  </div>
                  <div>1. Height (Y): Log-scaled TVL ($1K to $20M+)</div>
                  <div>2. Width (R): 24h Trading Volume</div>
                  <div>3. Rim &amp; Core Distance: Health Score (Core = Healthy)</div>
                  <div>4. Base Ring Arc: 24h Volume / TVL Turnover</div>
                  <div>5. Hatch Cage / Bands: Stealth Dump / Bot-Inflated Flow</div>
                </div>
              )}
              <button
                type="button"
                onClick={() => setShowLegendPopover((v) => !v)}
                className="rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/92 px-2.5 py-1 font-mono text-[10px] text-[#8A94A6] transition hover:border-[#293C53] hover:text-[#ECEFF4]"
              >
                HEIGHT: TVL · WIDTH: 24H VOL · RIM: RISK · RING: BOT · PULSE: STEALTH{" "}
                <span className="ml-1 text-[#38E8B0]">[?]</span>
              </button>
            </div>
          )}

          {/* CoinGecko & GeckoTerminal Attribution */}
          {isMobile ? (
            <a
              href="https://www.coingecko.com/en/api?utm_source=coingecko-longtail&utm_medium=referral"
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/94 px-3 py-1.5 text-[13.5px] text-[#ECEFF4]"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
                className="shrink-0"
              >
                <circle cx="12" cy="12" r="10" fill="#8DC63F" />
                <circle cx="14.5" cy="9.5" r="2" fill="#050709" />
                <path
                  d="M7 14.5C8.5 16.5 12.5 17.2 15.5 15.2"
                  stroke="#050709"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
              <span>Data by CoinGecko &amp; GeckoTerminal</span>
            </a>
          ) : (
            <div className="flex items-center gap-2 whitespace-nowrap rounded-[2px] border border-[#1C2127] bg-[#0A0C0E]/92 px-3 py-1.5 text-[13.5px] text-[#8A94A6] backdrop-blur-sm">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
                className="shrink-0"
              >
                <circle cx="12" cy="12" r="10" fill="#8DC63F" />
                <circle cx="14.5" cy="9.5" r="2" fill="#050709" />
                <path
                  d="M7 14.5C8.5 16.5 12.5 17.2 15.5 15.2"
                  stroke="#050709"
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
          )}
        </div>
      </footer>
    </div>
  );
}
