import type { CoinGeckoOnchainPoolsInput } from "./schema";

export const SOLANA_POOLS_FIXTURE: CoinGeckoOnchainPoolsInput = {
  data: [
    {
      id: "solana_7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm",
      type: "pool",
      attributes: {
        name: "SOL / USDC",
        address: "7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm",
        pool_created_at: "2024-03-14T10:15:00Z",
        base_token_price_usd: "184.42",
        fdv_usd: "108500000000",
        reserve_in_usd: "18450000",
        volume_usd: { h24: "42100000" },
        price_change_percentage: { h24: "3.45" },
        transactions: { h24: { buys: 48120, sells: 45910 } },
      },
      relationships: {
        dex: { data: { id: "orca", type: "dex" } },
      },
    },
    {
      id: "solana_58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
      type: "pool",
      attributes: {
        name: "JUP / SOL",
        address: "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
        pool_created_at: "2024-01-31T15:00:00Z",
        base_token_price_usd: "1.18",
        fdv_usd: "11800000000",
        reserve_in_usd: "3420000",
        volume_usd: { h24: "5890000" },
        price_change_percentage: { h24: "6.12" },
        transactions: { h24: { buys: 14200, sells: 11850 } },
      },
      relationships: {
        dex: { data: { id: "raydium", type: "dex" } },
      },
    },
    {
      id: "solana_9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
      type: "pool",
      attributes: {
        name: "DRIFT / USDC",
        address: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
        pool_created_at: "2024-05-16T12:00:00Z",
        base_token_price_usd: "1.46",
        fdv_usd: "1460000000",
        reserve_in_usd: "920000",
        volume_usd: { h24: "1640000" },
        price_change_percentage: { h24: "4.8" },
        transactions: { h24: { buys: 4210, sells: 3890 } },
      },
      relationships: {
        dex: { data: { id: "meteora", type: "dex" } },
      },
    },
    {
      id: "solana_3nMFwZXwY1s1M5s8vYAHqd4wGs4iSxXE4LRoUMMYqEgF",
      type: "pool",
      attributes: {
        name: "KMNO / SOL",
        address: "3nMFwZXwY1s1M5s8vYAHqd4wGs4iSxXE4LRoUMMYqEgF",
        pool_created_at: "2024-04-30T14:20:00Z",
        base_token_price_usd: "0.142",
        fdv_usd: "1420000000",
        reserve_in_usd: "410000",
        volume_usd: { h24: "980000" },
        price_change_percentage: { h24: "-2.15" },
        transactions: { h24: { buys: 2110, sells: 2340 } },
      },
      relationships: {
        dex: { data: { id: "orca", type: "dex" } },
      },
    },
    {
      id: "solana_6UmmUiYoBjSrhakAobJw8BvkmJtDVxaeBtbt7rxWo1mg",
      type: "pool",
      attributes: {
        name: "LONGTAILAI / SOL",
        address: "6UmmUiYoBjSrhakAobJw8BvkmJtDVxaeBtbt7rxWo1mg",
        pool_created_at: "2026-12-06T18:10:00Z",
        base_token_price_usd: "0.0048",
        fdv_usd: "4800000",
        reserve_in_usd: "64000",
        volume_usd: { h24: "810000" },
        price_change_percentage: { h24: "42.7" },
        transactions: { h24: { buys: 3120, sells: 2790 } },
      },
      relationships: {
        dex: { data: { id: "meteora", type: "dex" } },
      },
    },
    {
      id: "solana_8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj",
      type: "pool",
      attributes: {
        name: "RUGME / SOL",
        address: "8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj",
        pool_created_at: "2026-12-07T02:15:00Z",
        base_token_price_usd: "0.00091",
        fdv_usd: "910000",
        reserve_in_usd: "8400",
        volume_usd: { h24: "390000" },
        price_change_percentage: { h24: "-64.2" },
        transactions: { h24: { buys: 420, sells: 1380 } },
      },
      relationships: {
        dex: { data: { id: "pump-swap", type: "dex" } },
      },
    },
  ],
};
