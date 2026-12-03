import type { Metadata } from "next";
import { IBM_Plex_Mono, Instrument_Sans, Newsreader } from "next/font/google";
import { Shell, type ShellUser } from "@/components/shell";
import { getCurrentUser } from "@/lib/auth";
import { seedDatabase } from "@/lib/seed";
import "./globals.css";

const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const display = Newsreader({ subsets: ["latin"], variable: "--font-display", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-num", display: "swap" });

export const metadata: Metadata = {
  title: { default: "TriggerPointGlobal", template: "%s · TriggerPointGlobal" },
  description: "Play-money prediction markets with a calm trading desk and a constant-product market maker.",
};

export const dynamic = "force-dynamic";

let seeding: Promise<void> | null = null;

function ensureSeeded() {
  if (process.env.NEXT_PHASE === "phase-production-build") return Promise.resolve();
  if (!seeding) {
    seeding = seedDatabase().catch((error) => {
      seeding = null;
      throw error;
    });
  }
  return seeding;
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await ensureSeeded();
  const current = await getCurrentUser();
  const user: ShellUser | null = current
    ? {
        id: current.id,
        username: current.username,
        name: current.name,
        balance: current.balance,
        avatarColor: current.avatarColor,
        unread: current.unread,
      }
    : null;

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("tpg-theme");if(t==="dark")t="charcoal";if(t==="light")t="stone";if(t!=="stone"&&t!=="charcoal")t="atelier";document.documentElement.dataset.theme=t;var l=localStorage.getItem("tpg-lang");if(l!=="zh")l="en";document.documentElement.dataset.lang=l;document.documentElement.lang=l==="zh"?"zh-Hans":"en"}catch(e){document.documentElement.dataset.theme="atelier"}`,
          }}
        />
      </head>
      <body className={`${sans.variable} ${display.variable} ${mono.variable} font-sans antialiased`}>
        <Shell user={user}>{children}</Shell>
      </body>
    </html>
  );
}
