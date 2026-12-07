# Solana Long-Tail Liquidity & Survival Topology

**Live Production App:** https://solana-longtail-topology.vercel.app  
**Public Repository:** https://github.com/apoorv-xs/solana-longtail-topology

An interactive 60 FPS 3D cartographic bathymetry & microstructure terminal built for the **CoinGecko x Superteam "Long Tail" Hackathon** (*Analytics, Data & Media* track). It turns raw Solana onchain DEX pool telemetry into bot-wash detection, stealth-dump divergence alerts, and live market regime intelligence.

## How Coingecko API is used

- **Server-Side Proxy Only:** All requests to CoinGecko's Onchain API (`/onchain/networks/solana/pools`, `/trending_pools`, `/onchain/pools/megafilter`, and `/onchain/networks/solana/pools/{address}/ohlcv/hour`) execute strictly inside Next.js Route Handlers (`app/api/solana/pools/route.ts` and `app/api/solana/pools/[address]/ohlcv/route.ts`).
- **Zero Client Key Exposure:** `COINGECKO_API_KEY` is read exclusively from server environment variables (`process.env.COINGECKO_API_KEY`, never `NEXT_PUBLIC_*`) and sent via `x-cg-pro-api-key`.
- **60s Server Cache & Strict Zod Validation:** Live responses return `Cache-Control: public, s-maxage=60, stale-while-revalidate=120` and `X-Data-Source: live`; fallback fixtures return `Cache-Control: no-store`.
- **Attribution:** Every view includes the CoinGecko & GeckoTerminal attribution lockup with UTM referral links.

## How Solana is used

- **Microstructure Quant Engine (`lib/coingecko/schema.ts`):**
  - **Bot-Wash Inflation Index:** Computes `avgClipUsd` and `buysPerWallet` to classify `BOT_INFLATED`, `MIXED_MEV`, or `ORGANIC` flow.
  - **Stealth-Dump Detector:** Flags `STEALTH_DISTRIBUTION` when `buySellImbalance > +0.15` while `priceChange24hPct < -15%`, hard-capping `survivalScore <= 35` and `riskBand = "rug_risk"`.
  - **Momentum Decay:** Compares 1h annualized volume pace against 24h volume (`ACCELERATING`, `SUSTAINED`, `COOLING`, `EXHAUSTED`).
  - **Market Regime Aggregator (`lib/coingecko/regime.ts`):** Synthesizes % green, median 24h return, bot-inflated share, stealth-trap count, and dominant DEX share into a live Market Regime Strip.
- **Cartographic Bathymetry 3D (`components/SolanaTopologyCanvas.tsx`):** Custom GLSL `ShaderMaterial` terrain with `fwidth()` anti-aliased iso-contours, grounded monolithic liquidity pylons, fixed-capacity `InstancedMesh` (`maxCount = 50`), keyboard navigation (`J`/`K`, `1`/`2`/`3`, `Esc`), and WebGL `ErrorBoundary` 2D fallback.

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and add your CoinGecko Analyst API key:
   ```bash
   cp .env.example .env.local
   # Set COINGECKO_API_KEY=... in .env.local (never commit .env.local)
   ```
3. Run tests, lint, and production build:
   ```bash
   npm test
   npm run lint
   npm run build
   ```
4. Start locally:
   ```bash
   npm run dev
   ```

## Screenshots

### Desktop (`1280x800`)
![Desktop](docs/screenshots/desktop-1280x800.png)

### Desktop Stealth Traps Spotlight (`1280x800`)
![Desktop Spotlight](docs/screenshots/desktop-spotlight-1280x800.png)

### Mobile (`390x844`)
![Mobile](docs/screenshots/mobile-390x844.png)
