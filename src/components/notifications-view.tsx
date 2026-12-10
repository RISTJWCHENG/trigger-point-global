"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/client";
import { cn, formatDateTime } from "@/lib/format";
import type { NotificationView } from "@/lib/types";

const GROUPS = [
  { id: "trades", label: "Trades", types: ["TRADE"] },
  { id: "moves", label: "Moves", types: ["MOVE", "ALERT"] },
  { id: "resolutions", label: "Resolutions", types: ["RESOLUTION", "DISPUTE"] },
  { id: "other", label: "Other", types: ["REPLY", "TIP", "BONUS", "MENTION"] },
] as const;

export function NotificationsView({ items }: { items: NotificationView[] }) {
  const router = useRouter();
  const [group, setGroup] = useState<string>("all");

  async function read(id?: string, href?: string) {
    await postJson("/api/notifications/read", id ? { id } : {});
    if (href) router.push(href);
    router.refresh();
  }

  const visible = items.filter((item) => {
    if (group === "all") return true;
    const match = GROUPS.find((entry) => entry.id === group);
    return match ? (match.types as readonly string[]).includes(item.type) : true;
  });

  return (
    <div className="mx-auto max-w-[720px] px-4 py-6 lg:px-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-medium tracking-tight">Notifications</h1>
        {items.some((item) => !item.read) && (
          <button type="button" onClick={() => void read()} className="text-sm text-secondary hover:text-ink" data-testid="mark-all-read">
            Mark all read
          </button>
        )}
      </div>
      <div className="mt-4 flex gap-1.5 overflow-x-auto no-scrollbar" role="group" aria-label="Notification type">
        <FilterChip on={group === "all"} onClick={() => setGroup("all")} label="All" />
        {GROUPS.map((entry) => (
          <FilterChip key={entry.id} on={group === entry.id} onClick={() => setGroup(entry.id)} label={entry.label} />
        ))}
      </div>
      <ul className="mt-4 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
        {visible.length === 0 && <li className="px-4 py-8 text-sm text-secondary">Nothing in this group. Trades, moves, and replies land here.</li>}
        {visible.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => void read(item.id, item.href)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-pill">
              <span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", item.read ? "bg-transparent" : "bg-action")} />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-ink">{item.title}</span>
                <span className="mt-0.5 block text-sm text-secondary">{item.body}</span>
                <span className="mt-1 block text-xs text-muted">{item.type} · {formatDateTime(item.createdAt)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">
        Choose which kinds arrive in <Link href="/settings" className="underline">settings</Link>.
      </p>
    </div>
  );
}

function FilterChip({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} className={cn("shrink-0 rounded-full px-3 py-1.5 text-sm", on ? "bg-actionDeep text-[var(--action-ink)]" : "bg-pill text-secondary hover:text-ink")}>
      {label}
    </button>
  );
}
