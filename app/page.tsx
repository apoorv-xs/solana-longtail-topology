import { SOLANA_POOLS_FIXTURE } from "@/lib/coingecko/fixtures";
import { transformPoolRecords } from "@/lib/coingecko/schema";
import { TopologyDashboard } from "@/components/TopologyDashboard";

const FIXTURE_SNAPSHOT_ISO = "2026-12-07T05:00:00Z";

export default function Home() {
  const pools = transformPoolRecords(
    SOLANA_POOLS_FIXTURE,
    Date.parse(FIXTURE_SNAPSHOT_ISO)
  );
  const initialData = {
    source: "fixture" as const,
    cachedAt: FIXTURE_SNAPSHOT_ISO,
    attribution: {
      text: "Powered by Coingecko API | On-chain data provided by GeckoTerminal",
      url: "https://www.coingecko.com/en/api",
    },
    pools,
  };

  return <TopologyDashboard initialData={initialData} />;
}
