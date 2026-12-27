import type { Metadata, Viewport } from "next";
import { Fraunces, Inter } from "next/font/google";
import { Shell, type ShellUser } from "@/components/shell";
import { getCurrentUser } from "@/lib/auth";
import { seedDatabase } from "@/lib/seed";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", display: "swap" });

export const metadata: Metadata = {
  title: { default: "TriggerPointGlobal", template: "%s · TriggerPointGlobal" },
  description: "Play-money prediction markets with a calm trading desk and a constant-product market maker.",
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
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
        lang: current.lang,
        theme: current.theme,
      }
    : null;

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("tpg-theme");if(t==="dark")t="charcoal";if(t==="light")t="stone";if(t!=="stone"&&t!=="charcoal")t="atelier";document.documentElement.dataset.theme=t;localStorage.removeItem("tpg-lang");document.documentElement.dataset.lang="en";document.documentElement.lang="en";var d=localStorage.getItem("tpg-density");if(d==="compact")document.documentElement.dataset.density=d;var n=localStorage.getItem("tpg.mobileNavPosition");if(n!=="left")n="right";document.documentElement.dataset.mobileNav=n;var m=localStorage.getItem("tpg.mobileLayoutMode");document.documentElement.dataset.mobileLayout=m==="minimal"?"minimal":"classic"}catch(e){document.documentElement.dataset.theme="atelier";document.documentElement.lang="en";document.documentElement.dataset.mobileNav="right";document.documentElement.dataset.mobileLayout="classic"}`,
          }}
        />
      </head>
      <body className={`${inter.variable} ${fraunces.variable} font-sans antialiased`}>
        <Shell user={user}>{children}</Shell>
      </body>
    </html>
  );
}
