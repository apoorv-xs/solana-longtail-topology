# Solana Long-Tail Liquidity & Survival Topology

An interactive 60 FPS 3D spatial intelligence dashboard built for the **CoinGecko x Superteam "Long Tail" Hackathon** (*Analytics, Data & Media* track). It transforms raw Solana onchain DEX pool telemetry into an immediate visual risk & liquidity topology.

## How Coingecko API is used

- **Server-Side Proxy Only:** All requests to CoinGecko's Onchain API (`/api/v3/onchain/networks/solana/pools` and `/trending_pools`) execute strictly inside the Next.js Route Handler at `app/api/solana/pools/route.ts`.
- **Zero Client Key Exposure:** `COINGECKO_API_KEY` is read exclusively from server environment variables (`process.env.COINGECKO_API_KEY`, never `NEXT_PUBLIC_*`) and sent via `x-cg-pro-api-key`.
- **60s Server Cache & Strict Zod Validation:** Responses are cached for 60 seconds and parsed through a strict Zod schema (`lib/coingecko/schema.ts`) before scoring and delivery to the 3D client.
- **Attribution:** Every view includes the visible attribution link: *Powered by Coingecko API | On-chain data provided by GeckoTerminal*.

## How Solana is used

- **Solana Onchain Pool Telemetry:** Pulls live Solana (`network: solana`) DEX pool reserves, 24h volume, FDV, pool creation age, and 24h buy/sell transaction counts across Orca, Raydium, Meteora, and PumpSwap.
- **3D Survival & Risk Scoring:**
  - **Elevation (Y-axis):** Log-scaled Liquidity Depth (`reserve_in_usd`).
  - **Radial Ring:** Survival Score (`0–100`), placing healthy deep-liquidity pools in the inner core and thin/rug-risk pools on the outer perimeter.
  - **Emissive Pulse & Orbital Halo Speed:** 24h Volume-to-Liquidity turnover velocity.
  - **Insight Drawer:** Clicking any 3D pool node reveals Volume/Liquidity velocity, 24h Buy/Sell order-flow imbalance, FDV-to-Liquidity overhang danger flag, and an automated 1-sentence thesis.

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

- **Desktop (`1280x800`):** `docs/screenshots/desktop-1280x800.png`
- **Mobile (`390x844`):** `docs/screenshots/mobile-390x844.png`
