export const LOOKDEV_CONFIG = {
  voidHex: "#050709",
  obsidianLowHex: "#070b11",
  obsidianHighHex: "#131c29",
  gridHex: "#1d2a3b",
  contourHex: "#293c53",
  toneMappingExposure: 1.08,
  desktopFovDeg: 36,
  mobileFovDeg: 44,
  desktopTargetOffsetXRatio: 0.14,
  minDistance: 7,
  maxDistance: 38,
  maxPolarAngle: Math.PI * 0.44,
  riskColors: {
    healthy: "#38E8B0",
    watch: "#FF9F1C",
    rug_risk: "#FF3B5C",
  },
} as const;

export const DEX_SECTORS = [
  { id: "pumpswap", label: "PumpSwap", centerAngle: Math.PI * 0.25 },
  { id: "orca", label: "Orca", centerAngle: Math.PI * 0.75 },
  { id: "raydium", label: "Raydium CLMM", centerAngle: Math.PI * 1.25 },
  { id: "pancakeswap", label: "PancakeSwap V3", centerAngle: Math.PI * 1.75 },
] as const;

export function formatDexName(rawDex: string): string {
  const lower = rawDex.toLowerCase();
  if (lower.includes("pump")) return "PumpSwap";
  if (lower.includes("orca")) return "Orca";
  if (lower.includes("raydium")) return "Raydium CLMM";
  if (lower.includes("pancake")) return "PancakeSwap V3";
  if (lower.includes("meteora")) return "Meteora";
  return rawDex
    .split(/[-_]/g)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
