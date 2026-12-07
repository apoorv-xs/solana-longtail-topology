import { SOLANA_POOLS_FIXTURE } from "@/lib/coingecko/fixtures";
import { computeMarketRegime } from "@/lib/coingecko/regime";
import { transformPoolRecords } from "@/lib/coingecko/schema";
import { TopologyDashboard } from "@/components/TopologyDashboard";

const FIXTURE_SNAPSHOT_ISO = "2026-12-07T06:48:00Z";

export default function Home() {
  const pools = transformPoolRecords(
    SOLANA_POOLS_FIXTURE,
    Date.parse(FIXTURE_SNAPSHOT_ISO)
  );
  const regime = computeMarketRegime(pools);
  const initialData = {
    source: "fixture" as const,
    cachedAt: FIXTURE_SNAPSHOT_ISO,
    attribution: {
      text: "Powered by Coingecko API | On-chain data provided by GeckoTerminal",
      url: "https://www.coingecko.com/en/api?utm_source=coingecko-longtail&utm_medium=referral",
      geckoTerminalUrl: "https://www.geckoterminal.com?utm_source=coingecko-longtail&utm_medium=referral",
    },
    regime,
    pools,
  };

  return <TopologyDashboard initialData={initialData} />;
}
