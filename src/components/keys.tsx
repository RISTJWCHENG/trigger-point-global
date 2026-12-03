"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useI18n } from "./lang";

export function KeyboardLayer() {
  const router = useRouter();
  const { t } = useI18n();
  const [help, setHelp] = useState(false);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    function cards() {
      return [...document.querySelectorAll<HTMLElement>("[data-testid=market-card]")];
    }
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "?") {
        event.preventDefault();
        setHelp((open) => !open);
        return;
      }
      if (event.key === "j" || event.key === "k") {
        const list = cards();
        if (!list.length) return;
        event.preventDefault();
        setIndex((current) => {
          const next = event.key === "j" ? Math.min(list.length - 1, current + 1) : Math.max(0, current - 1);
          list[next]?.scrollIntoView({ block: "center" });
          list.forEach((card, cardIndex) => card.classList.toggle("is-keyed", cardIndex === next));
          return next;
        });
      }
      if (event.key === "t") {
        const card = cards()[index];
        const slug = card?.dataset.slug;
        if (slug) router.push(`/market/${slug}`);
      }
      if (event.key === "b") {
        const card = cards()[index];
        const slug = card?.dataset.slug;
        if (!slug) return;
        void fetch(`/api/markets/${slug}/bookmark`, { method: "POST" }).then(() => router.refresh());
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, router]);

  if (!help) return null;
  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center p-4 sm:items-center">
      <button type="button" className="absolute inset-0 scrim" aria-label="Close shortcuts" onClick={() => setHelp(false)} />
      <div className="surface relative z-10 w-full max-w-sm p-5" role="dialog" aria-modal="true" aria-label={t("shortcuts")} data-testid="shortcuts">
        <h2 className="font-display text-2xl text-ink">{t("shortcuts")}</h2>
        <ul className="mt-4 space-y-2 text-sm text-secondary">
          <li><span className="num text-ink">j / k</span> move through the feed</li>
          <li><span className="num text-ink">b</span> save the focused market</li>
          <li><span className="num text-ink">t</span> open it to trade</li>
          <li><span className="num text-ink">?</span> this sheet</li>
          <li><span className="num text-ink">⌘K</span> search</li>
        </ul>
      </div>
    </div>
  );
}
