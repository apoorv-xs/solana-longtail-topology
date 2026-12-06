"use client";

import { useEffect, useState } from "react";
import type { ScoredSolanaPool } from "@/lib/coingecko/schema";
import { RISK_BAND_COLORS } from "@/lib/coingecko/topology";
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
  const [selectedPool, setSelectedPool] = useState<ScoredSolanaPool | null>(
    initialData.pools[0] ?? null
  );
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("orbit");

  useEffect(() => {
    let active = true;
    fetch("/api/solana/pools?limit=24")
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: PoolsApiPayload | null) => {
        if (!active || !payload?.pools?.length) return;
        setData(payload);
        setSelectedPool((prev) => prev ?? payload.pools[0] ?? null);
      })
      .catch(() => {
        // Keep initial SSR fixture data on transient network failure
      });
    return () => {
      active = false;
    };
  }, []);

  const effectiveSource = data.originSource ?? data.source;

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#070b12] text-slate-100 select-none">
      <SolanaTopologyCanvas
        pools={data.pools}
        selectedPoolId={selectedPool?.id ?? null}
        onSelectPool={setSelectedPool}
        cameraPreset={cameraPreset}
      />

      {/* Top HUD */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-start justify-between gap-3 p-4 sm:p-6">
        <div className="pointer-events-auto rounded-xl border border-slate-800/80 bg-[#0b111c]/85 px-4 py-3 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
            <h1 className="font-mono text-xs font-semibold tracking-widest text-slate-100 uppercase sm:text-sm">
              Solana Long-Tail Topology
            </h1>
            <span className="rounded border border-slate-700 bg-slate-900/90 px-2 py-0.5 font-mono text-[10px] tracking-wider text-slate-300 uppercase">
              {effectiveSource} · {data.pools.length} pools
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Elevation = Liquidity Depth · Pulse = 24h Velocity · Ring = Survival Score
          </p>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-slate-800/80 bg-[#0b111c]/85 p-1 backdrop-blur-md">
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

          <div className="hidden items-center gap-3 rounded-xl border border-slate-800/80 bg-[#0b111c]/85 px-3 py-2 font-mono text-[11px] backdrop-blur-md sm:flex">
            <span className="flex items-center gap-1.5 text-slate-300">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: RISK_BAND_COLORS.healthy }}
              />
              Healthy
            </span>
            <span className="flex items-center gap-1.5 text-slate-300">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: RISK_BAND_COLORS.watch }}
              />
              Watch
            </span>
            <span className="flex items-center gap-1.5 text-slate-300">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: RISK_BAND_COLORS.rug_risk }}
              />
              Rug Risk
            </span>
          </div>
        </div>
      </header>

      {/* Bottom Selected Pool Preview + Mandatory CoinGecko Attribution */}
      <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-start justify-between gap-3 p-4 sm:flex-row sm:items-end sm:p-6">
        {selectedPool ? (
          <div className="pointer-events-auto w-full max-w-md rounded-xl border border-slate-800/80 bg-[#0b111c]/88 p-3.5 backdrop-blur-md">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="font-mono text-xs font-semibold text-slate-100">
                  {selectedPool.name}
                </span>
                <span className="ml-2 font-mono text-[11px] text-slate-400 uppercase">
                  {selectedPool.dex}
                </span>
              </div>
              <span
                className="rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase"
                style={{
                  backgroundColor: `${RISK_BAND_COLORS[selectedPool.riskBand]}22`,
                  color: RISK_BAND_COLORS[selectedPool.riskBand],
                }}
              >
                Score {selectedPool.survivalScore}/100
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              {selectedPool.thesis}
            </p>
          </div>
        ) : (
          <div />
        )}

        <a
          href={data.attribution.url}
          target="_blank"
          rel="noopener noreferrer"
          className="pointer-events-auto rounded-lg border border-slate-800/80 bg-[#0b111c]/85 px-3 py-1.5 text-xs text-slate-300 underline-offset-2 transition hover:border-emerald-500/40 hover:text-emerald-300 hover:underline backdrop-blur-md"
        >
          {data.attribution.text}
        </a>
      </footer>
    </div>
  );
}
