"use client";

import Link from "next/link";
import { CommandBar, type FeedQuery } from "./command-bar";
import { useI18n } from "./lang";
import { cn } from "@/lib/format";

export type { FeedQuery };

export function FeedHeader({
  query,
  signedIn,
  density,
  resultCount,
  savedSearches,
  recentSearches = [],
}: {
  query: FeedQuery;
  signedIn: boolean;
  density?: "compact" | "comfortable";
  resultCount: number;
  savedSearches: { id: string; label: string; query: string }[];
  recentSearches?: string[];
}) {
  const { t } = useI18n();
  function href(patch: Partial<FeedQuery>) {
    const next = { ...query, ...patch };
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(next)) {
      if (!value) continue;
      if (key === "topic" && value === "all") continue;
      if (key === "sort" && value === "trending") continue;
      if (key === "type" && value === "all") continue;
      if (key === "fy" && value === "0") continue;
      if (key === "view" && value === "list") continue;
      params.set(key, value);
    }
    return `/?${params.toString()}`;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-medium tracking-tight text-ink">{t("markets")}</h1>
          <p className="text-sm text-secondary">{t("feedDek")}</p>
        </div>
        {signedIn && (
          <div className="flex shrink-0 rounded-lg bg-pill p-0.5 text-sm" data-testid="feed-scope">
            <Link href={href({ fy: "0", saved: "0" })} className={cn("whitespace-nowrap rounded-md px-2.5 py-1", query.fy !== "1" && query.saved !== "1" ? "bg-card text-ink shadow-card" : "text-secondary")}>
              {t("all")}
            </Link>
            <Link href={href({ fy: "1", saved: "0" })} className={cn("whitespace-nowrap rounded-md px-2.5 py-1", query.fy === "1" && query.saved !== "1" ? "bg-card text-ink shadow-card" : "text-secondary")}>
              {t("forYou")}
            </Link>
            <Link href={href({ saved: "1", fy: "0" })} className={cn("whitespace-nowrap rounded-md px-2.5 py-1", query.saved === "1" ? "bg-card text-ink shadow-card" : "text-secondary")} data-testid="saved-tab">
              {t("saved")}
            </Link>
          </div>
        )}
      </div>
      <CommandBar query={query} signedIn={signedIn} density={density} resultCount={resultCount} savedSearches={savedSearches} recentSearches={recentSearches} />
    </div>
  );
}
