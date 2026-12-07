import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "https://solana-longtail-topology.vercel.app");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Solana Long-Tail Liquidity & Survival Topology",
  description:
    "Institutional 3D spatial intelligence for Solana DEX pool liquidity depth, bot-wash inflation, stealth distribution traps, and market regime telemetry.",
  openGraph: {
    title: "Solana Long-Tail Liquidity & Survival Topology",
    description:
      "60 FPS 3D spatial radar exposing Solana DEX bot-wash inflation, stealth distribution traps, and liquidity survival scores.",
    type: "website",
    images: [
      {
        url: "/og-topology.png",
        width: 1280,
        height: 800,
        alt: "Solana Long-Tail Liquidity & Survival Topology 3D Radar",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Solana Long-Tail Liquidity & Survival Topology",
    description:
      "60 FPS 3D spatial radar exposing Solana DEX bot-wash inflation, stealth distribution traps, and liquidity survival scores.",
    images: ["/og-topology.png"],
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
