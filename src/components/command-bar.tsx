"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useI18n } from "./lang";
import { SORTS, TOPICS } from "@/lib/constants";
import { postJson } from "@/lib/client";
import { cn } from "@/lib/format";
import { topicCopyKey, type CopyKey } from "@/lib/i18n";
import {
  chipsFor,
  filtersFromParams,
  filtersToParams,
  parseSearchQuery,
  suggestTokens,
  tokensToFilters,
  withoutChip,
  type FeedFilters,
  type SearchToken,
} from "@/lib/search-query";

export type FeedQuery = {
  q: string;
  topic: string;
  topics: string;
  sort: string;
  type: string;
  types: string;
  fy: string;
  saved: string;
  status: string;
  closing: string;
  closeBefore: string;
  pmin: string;
  pmax: string;
  vmin: string;
  lmin: string;
  creator: string;
  mine: string;
  view: string;
};

const SORT_KEYS: Record<string, CopyKey> = {
  trending: "trending",
  new: "newest",
  closing: "closing",
  volume: "volume",
  fresh: "fresh",
  movers: "movers",
  liquid: "liquid",
  resolved: "resolved",
};

type Suggestion = { id: string; group: string; label: string; hint: string; href?: string; insert?: string };

export function CommandBar({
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
  const router = useRouter();
  const { t } = useI18n();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const params = useMemo(() => paramsFromQuery(query), [query]);
  const filters = useMemo(() => filtersFromParams(params), [params]);
  const chips = useMemo(() => {
    const rows = chipsFor(filters);
    for (const item of filters.mine) rows.push({ key: "creator", value: item, raw: `mine:${item}` });
    return rows;
  }, [filters]);
  const [draft, setDraft] = useState(filters.text);
  const [open, setOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<Suggestion[]>([]);
  const [saveName, setSaveName] = useState("");
  const view = query.view || (density === "compact" ? "compact" : "list");

  useEffect(() => setDraft(filters.text), [filters.text]);

  useEffect(() => {
    if (!filtersOpen) return;
    const panel = document.querySelector<HTMLElement>("[data-testid=filters-panel]");
    panel?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setFiltersOpen(false);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [filtersOpen]);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      const box = document.querySelector("[data-command]");
      if (box && !box.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const word = draft.trim();
    if (!open || !word || word.includes(":")) {
      setRemote([]);
      return;
    }
    const handle = window.setTimeout(() => {
      void fetch(`/api/search?q=${encodeURIComponent(word)}`)
        .then((response) => response.json())
        .then((data: { markets?: { slug: string; question: string }[]; users?: { username: string; name: string }[]; comments?: { id: string; body: string; slug: string }[] }) => {
          const next: Suggestion[] = [];
          for (const topic of TOPICS) {
            if (topic.id !== "all" && (topic.label.toLowerCase().includes(word.toLowerCase()) || t(topicCopyKey(topic.id)).includes(word))) {
              next.push({ id: `topic-${topic.id}`, group: "Topics", label: t(topicCopyKey(topic.id)), hint: "topic", insert: `topic:${topic.id}` });
            }
          }
          for (const market of data.markets ?? []) next.push({ id: market.slug, group: "Markets", label: market.question, hint: "", href: `/market/${market.slug}` });
          for (const user of data.users ?? []) next.push({ id: user.username, group: "People", label: user.name, hint: `@${user.username}`, insert: `creator:@${user.username}` });
          for (const comment of data.comments ?? []) next.push({ id: comment.id, group: "Comments", label: comment.body, hint: "", href: `/market/${comment.slug}` });
          setRemote(next.slice(0, 8));
        })
        .catch(() => setRemote([]));
    }, 120);
    return () => window.clearTimeout(handle);
  }, [draft, open, t]);

  const tokenSuggestions: Suggestion[] = suggestTokens(lastWord(draft)).map((item) => ({ id: item.insert, group: "Filters", label: item.label, hint: "", insert: item.insert }));
  const suggestions = (draft.includes(":") || draft.trim().length < 2 ? tokenSuggestions : remote).slice(0, 8);
  const recent = open ? [...new Set([...recentSearches, ...readRecent()])].slice(0, 6) : [];

  function go(next: FeedFilters, patch?: { sort?: string; view?: string; fy?: string; saved?: string }) {
    const search = filtersToParams(next, {
      sort: patch?.sort ?? query.sort,
      fy: patch?.fy ?? query.fy,
      saved: patch?.saved ?? query.saved,
      view: patch?.view ?? (query.view || ""),
    });
    router.push(`/?${search.toString()}`);
  }

  function commitDraft(extra?: string) {
    const parsed = parseSearchQuery(`${draft} ${extra ?? ""}`.trim());
    const next = tokensToFilters(parsed.text, parsed.tokens, { ...filters, text: "" });
    next.text = parsed.text;
    setDraft(parsed.text);
    setOpen(false);
    if (parsed.text) remember(parsed.text, signedIn);
    go(next);
  }

  function remove(raw: string) {
    go(withoutChip(filters, raw));
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(suggestions.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const choice = suggestions[active];
      if (choice?.href) router.push(choice.href);
      else if (choice?.insert) commitDraft(choice.insert);
      else commitDraft();
    } else if (event.key === "Escape") setOpen(false);
    else if (event.key === "Backspace" && draft === "" && chips.length) {
      event.preventDefault();
      remove(chips[chips.length - 1].raw);
    }
  }

  function pick(choice: Suggestion) {
    if (choice.href) {
      setOpen(false);
      router.push(choice.href);
      return;
    }
    if (choice.insert) commitDraft(choice.insert);
  }

  return (
    <div className="relative mt-4">
      <div className={cn("flex items-center gap-2", (open || filtersOpen) && "relative z-50")}>
        <div className="relative min-w-0 flex-1" data-command>
          <label className="flex h-11 items-center gap-2 rounded-xl border border-line bg-card px-3" htmlFor="feed-search">
            <SearchIcon />
            <span className="sr-only">{t("search")}</span>
            <span className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar">
              {chips.map((chip) => (
                <Chip key={chip.raw} token={chip} onRemove={() => remove(chip.raw)} />
              ))}
              <input
                id="feed-search"
                ref={inputRef}
                role="combobox"
                aria-expanded={open}
                aria-controls={listId}
                aria-autocomplete="list"
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setOpen(true);
                  setActive(0);
                }}
                onFocus={() => setOpen(true)}
                onKeyDown={onKeyDown}
                placeholder={chips.length ? "" : t("search")}
                className="h-9 min-w-[8rem] flex-1 bg-transparent text-base text-ink outline-none placeholder:text-muted sm:text-sm"
                data-testid="search"
              />
            </span>
            <span className="hidden shrink-0 rounded-md border border-line px-1.5 py-0.5 text-[10px] font-medium tracking-[0.08em] text-muted sm:inline">/</span>
          </label>
          {open && (suggestions.length > 0 || (!draft && (recent.length > 0 || savedSearches.length > 0))) && (
            <div id={listId} role="listbox" className="surface absolute left-0 right-0 z-50 mt-1 max-h-80 overflow-auto p-1 !shadow-[0_16px_40px_rgba(28,30,33,0.16)]" data-testid="search-suggestions">
              {!draft && recent.length > 0 && <Group title={t("recent")}>{recent.map((item) => <Option key={item} label={item} hint="" onClick={() => { setDraft(item); commitDraft(); }} />)}</Group>}
              {!draft && savedSearches.length > 0 && <Group title={t("saved")}>{savedSearches.map((item) => <Option key={item.id} label={item.label} hint="" onClick={() => router.push(`/?${item.query}`)} />)}</Group>}
              {suggestions.length > 0 && groupSuggestions(suggestions).map(([group, rows]) => (
                <Group key={group} title={group}>
                  {rows.map((row, index) => (
                    <Option key={row.id} label={highlight(row.label, draft)} hint={row.hint} active={suggestions[active]?.id === row.id} onClick={() => pick(row)} index={index} />
                  ))}
                </Group>
              ))}
            </div>
          )}
        </div>
        <div className={cn("relative shrink-0", filtersOpen && "z-50")}>
          <button type="button" className="btn h-11 border border-line bg-card px-3 text-sm text-ink" data-testid="filters-open" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((value) => !value)}>
            {t("filters")}
          </button>
          {filtersOpen && (
            <FilterSheet
              filters={filters}
              signedIn={signedIn}
              resultCount={resultCount}
              saveName={saveName}
              setSaveName={setSaveName}
              onChange={(next) => go(next)}
              onClose={() => setFiltersOpen(false)}
              onSave={() => {
                const search = filtersToParams(filters, { sort: query.sort, fy: query.fy, view: query.view }).toString();
                void postJson("/api/search/save", { label: saveName || t("saveThis"), query: search }).then(() => {
                  setSaveName("");
                  router.refresh();
                });
              }}
            />
          )}
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <div className="topic-strip hidden min-w-0 flex-1 sm:block" role="radiogroup" aria-label={t("search")}>
          <div className="flex gap-1 overflow-x-auto no-scrollbar">
          {SORTS.filter((item) => item.id !== "resolved").map((item) => (
            <button key={item.id} type="button" role="radio" aria-checked={(query.sort || "trending") === item.id} data-testid={item.id === "trending" ? "sort" : undefined} onClick={() => go(filters, { sort: item.id })} className={cn("shrink-0 rounded-full px-2.5 py-1 text-sm", (query.sort || "trending") === item.id ? "bg-pill text-ink" : "text-secondary hover:text-ink")}>
              {t(SORT_KEYS[item.id] ?? "trending")}
            </button>
          ))}
          </div>
        </div>
        <label className="sm:hidden">
          <span className="sr-only">{t("search")}</span>
          <select data-testid="sort" value={query.sort || "trending"} onChange={(event) => go(filters, { sort: event.target.value })} className="h-9 rounded-lg border border-line bg-card px-2 text-sm text-ink">
            {SORTS.filter((item) => item.id !== "resolved").map((item) => (
              <option key={item.id} value={item.id}>{t(SORT_KEYS[item.id] ?? "trending")}</option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex shrink-0 rounded-lg border border-line p-0.5" role="radiogroup" aria-label={t("listView")}>
          {(["list", "grid", "compact"] as const).map((mode) => (
            <button key={mode} type="button" role="radio" aria-checked={view === mode} data-testid={mode === "compact" ? "density-toggle" : `view-${mode}`} className={cn("rounded-md px-2 py-1 text-[11px]", view === mode ? "bg-pill text-ink" : "text-muted")} onClick={() => setView(mode)}>
              {mode === "list" ? t("listView") : mode === "grid" ? t("gridView") : t("compactView")}
            </button>
          ))}
        </div>
      </div>

      <div className="topic-strip relative mt-3">
        <div className="flex gap-4 overflow-x-auto no-scrollbar text-sm">
          {TOPICS.map((topic) => {
            const on = topic.id === "all" ? filters.topics.length === 0 : filters.topics.includes(topic.id);
            return (
              <button key={topic.id} type="button" data-testid={`topic-${topic.id}`} onClick={() => go(withoutChip({ ...filters, topics: topic.id === "all" ? [] : [topic.id] }, "noop"))} className={cn("shrink-0", on ? "text-ink" : "text-secondary hover:text-ink")}>
                {t(topicCopyKey(topic.id))}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
        <span data-testid="result-count">{resultCount} {resultCount === 1 ? t("result") : t("results")}</span>
        {chips.length > 0 && (
          <button type="button" className="text-secondary underline decoration-line underline-offset-2" onClick={() => go(emptyish(filters))} data-testid="clear-filters">
            {t("clear")}
          </button>
        )}
      </div>

      {filtersOpen && <button type="button" className="fixed inset-0 z-40 bg-ink/20 sm:bg-transparent" aria-label={t("filters")} onClick={() => setFiltersOpen(false)} />}
    </div>
  );

  function setView(mode: "list" | "grid" | "compact") {
    document.documentElement.dataset.density = mode === "compact" ? "compact" : "comfortable";
    localStorage.setItem("tpg-density", mode === "compact" ? "compact" : "comfortable");
    if (signedIn) void fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ feedDensity: mode === "compact" ? "compact" : "comfortable" }) });
    go(filters, { view: mode });
  }
}

function emptyish(filters: FeedFilters): FeedFilters {
  return { text: "", topics: [], statuses: [], types: [], mine: [] };
  void filters;
}

function FilterSheet({ filters, signedIn, resultCount, saveName, setSaveName, onChange, onClose, onSave }: {
  filters: FeedFilters;
  signedIn: boolean;
  resultCount: number;
  saveName: string;
  setSaveName: (value: string) => void;
  onChange: (filters: FeedFilters) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  const { t } = useI18n();
  function toggleList<T extends string>(list: T[], value: T): T[] {
    return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  }
  return (
    <div tabIndex={-1} className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-50 flex max-h-[calc(100dvh-8.5rem-env(safe-area-inset-bottom))] flex-col overflow-hidden rounded-t-2xl border border-line bg-card pb-[env(safe-area-inset-bottom)] shadow-sheet outline-none sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:max-h-[min(32rem,calc(100dvh-13rem))] sm:w-[380px] sm:rounded-2xl sm:pb-0" data-testid="filters-panel" role="dialog" aria-modal="true" aria-label={t("filters")}>
      <div className="shrink-0 px-4 pb-3 pt-3 sm:px-4 sm:pb-0 sm:pt-4">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted sm:hidden" aria-hidden />
        <h2 className="text-sm font-medium text-ink">{t("filters")}</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-4 pb-4 pt-1">
      <Section title={t("statusLabel")}>
        <Toggle on={filters.statuses.length === 0} label={t("all")} onClick={() => onChange({ ...filters, statuses: [] })} />
        {(["open", "closed", "resolved"] as const).map((status) => (
          <Toggle key={status} on={filters.statuses.includes(status)} label={status === "open" ? t("statusOpen") : status === "closed" ? t("statusClosed") : t("statusResolved")} onClick={() => onChange({ ...filters, statuses: toggleList(filters.statuses, status) })} />
        ))}
      </Section>
      <Section title={t("typeLabel")}>
        <Toggle on={filters.types.length === 0} label={t("all")} onClick={() => onChange({ ...filters, types: [] })} />
        {(["binary", "multiple", "numeric", "poll"] as const).map((type) => (
          <Toggle key={type} on={filters.types.includes(type)} label={t(type === "multiple" ? "multiple" : type === "poll" ? "poll" : type === "numeric" ? "numeric" : "binary")} onClick={() => onChange({ ...filters, types: toggleList(filters.types, type) })} />
        ))}
      </Section>
      <Section title={t("topics")}>
        <div className="flex flex-wrap gap-1.5">
          {TOPICS.filter((topic) => topic.id !== "all").map((topic) => (
            <button key={topic.id} type="button" onClick={() => onChange({ ...filters, topics: toggleList(filters.topics, topic.id) })} className={cn("rounded-full px-2.5 py-1 text-xs", filters.topics.includes(topic.id) ? "bg-actionDeep text-[var(--action-ink)]" : "bg-pill text-secondary")}>
              {t(topicCopyKey(topic.id))}
            </button>
          ))}
        </div>
      </Section>
      <Section title={t("closingWindow")}>
        {([[1, "hours24"], [7, "days7"], [30, "days30"]] as const).map(([days, key]) => (
          <Toggle key={days} on={filters.closingDays === days} label={t(key)} onClick={() => onChange({ ...filters, closingDays: filters.closingDays === days ? undefined : days })} />
        ))}
      </Section>
      <Section title={t("probability")}>
        <ProbRange
          min={Math.round((filters.probMin ?? 0) * 100)}
          max={Math.round((filters.probMax ?? 1) * 100)}
          onChange={(min, max) => onChange({ ...filters, probMin: min <= 0 ? undefined : min / 100, probMax: max >= 100 ? undefined : max / 100 })}
        />
      </Section>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <NumberField label={t("volumeMin")} value={filters.volumeMin} onChange={(volumeMin) => onChange({ ...filters, volumeMin })} />
        <NumberField label={t("liquidityMin")} value={filters.liquidityMin} onChange={(liquidityMin) => onChange({ ...filters, liquidityMin })} />
      </div>
      <label className="mt-3 block text-xs text-secondary">
        {t("creator")}
        <input value={filters.creator ?? ""} onChange={(event) => onChange({ ...filters, creator: event.target.value.replace(/^@/, "").toLowerCase() || undefined })} className="field mt-1 h-9" placeholder="@name" />
      </label>
      <Section title={t("myActivity")}>
        {([["saved", "saved"], ["positions", "positionsHeld"], ["created", "createdByMe"], ["followed", "followedTopics"]] as const).map(([id, key]) => (
          <Toggle key={id} on={filters.mine.includes(id)} label={t(key)} onClick={() => onChange({ ...filters, mine: toggleList(filters.mine, id) })} />
        ))}
      </Section>
      </div>
      <div className="shrink-0 space-y-2 border-t border-line bg-card p-3">
        {signedIn && (
          <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); onSave(); }}>
            <input value={saveName} onChange={(event) => setSaveName(event.target.value)} placeholder={t("saveThis")} className="field h-9 min-w-0 flex-1" aria-label={t("saveThis")} data-testid="feed-save-name" />
            <button type="submit" className="shrink-0 whitespace-nowrap text-sm text-ink underline decoration-line underline-offset-2">{t("saveThis")}</button>
          </form>
        )}
        <div className="flex gap-2">
          <button type="button" className="btn h-11 flex-1 border border-line bg-card text-sm text-ink" onClick={() => onChange(emptyish(filters))}>{t("reset")}</button>
          <button type="button" className="btn-primary h-11 flex-1 text-sm" onClick={onClose} data-testid="show-results">
            {t("showResults")} · {resultCount}
          </button>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-4">
      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{title}</div>
      <div className="mt-2 flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Toggle({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn("rounded-full px-2.5 py-1 text-xs", on ? "bg-actionDeep text-[var(--action-ink)]" : "bg-pill text-secondary")}>
      {label}
    </button>
  );
}

function ProbRange({ min, max, onChange }: { min: number; max: number; onChange: (min: number, max: number) => void }) {
  const { t } = useI18n();
  const [live, setLive] = useState({ min, max });
  const timer = useRef<number | null>(null);
  useEffect(() => {
    if (timer.current) return;
    setLive({ min, max });
  }, [min, max]);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  function commit(nextMin: number, nextMax: number) {
    setLive({ min: nextMin, max: nextMax });
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      onChange(nextMin, nextMax);
    }, 80);
  }
  return (
    <div className="w-full">
      <div className="flex justify-between text-xs text-ink">
        <span>{live.min}%</span>
        <span>{live.max}%</span>
      </div>
      <div className="range-dual relative mt-2 h-6">
        <div className="absolute left-0 right-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-line" />
        <div className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-action" style={{ left: `${live.min}%`, width: `${Math.max(0, live.max - live.min)}%` }} />
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={live.min}
          aria-label={t("probMin")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={live.min}
          aria-valuetext={`${live.min}%`}
          onChange={(event) => commit(Math.min(Number(event.target.value), live.max), live.max)}
        />
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={live.max}
          aria-label={t("probMax")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={live.max}
          aria-valuetext={`${live.max}%`}
          onChange={(event) => commit(live.min, Math.max(Number(event.target.value), live.min))}
        />
      </div>
    </div>
  );
}

function NumberField({ label, value, onChange }: { label: string; value?: number; onChange: (value: number | undefined) => void }) {
  return (
    <label className="block text-xs text-secondary">
      {label}
      <input value={value ?? ""} inputMode="decimal" onChange={(event) => onChange(event.target.value === "" ? undefined : Number(event.target.value))} className="field mt-1 h-9" />
    </label>
  );
}

function Chip({ token, onRemove }: { token: SearchToken; onRemove: () => void }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pill px-2 py-0.5 text-xs text-ink">
      {token.raw}
      <button type="button" aria-label={token.raw} className="text-muted hover:text-ink" onClick={onRemove}>×</button>
    </span>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-1">
      <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{title}</div>
      {children}
    </div>
  );
}

function Option({ label, hint, onClick, active }: { label: React.ReactNode; hint: string; onClick: () => void; active?: boolean; index?: number }) {
  return (
    <button type="button" role="option" aria-selected={active} onClick={onClick} className={cn("flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm", active && "bg-pill")}>
      <span className="min-w-0 truncate text-ink">{label}</span>
      {hint && <span className="shrink-0 text-xs text-muted">{hint}</span>}
    </button>
  );
}

function highlight(label: string, query: string) {
  const needle = query.trim().split(/\s+/).pop() ?? "";
  if (needle.length < 2) return label;
  const index = label.toLowerCase().indexOf(needle.toLowerCase());
  if (index < 0) return label;
  return (
    <>
      {label.slice(0, index)}
      <mark className="bg-selection text-ink">{label.slice(index, index + needle.length)}</mark>
      {label.slice(index + needle.length)}
    </>
  );
}

function groupSuggestions(rows: Suggestion[]) {
  const groups = new Map<string, Suggestion[]>();
  for (const row of rows) {
    const list = groups.get(row.group) ?? [];
    list.push(row);
    groups.set(row.group, list);
  }
  return [...groups.entries()];
}

function lastWord(value: string) {
  return value.trim().split(/\s+/).pop() ?? "";
}

function readRecent() {
  if (typeof window === "undefined") return [];
  try {
    const stored = JSON.parse(localStorage.getItem("tpg-recent") || "[]") as unknown;
    return Array.isArray(stored) ? stored.filter((item) => typeof item === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}

function remember(value: string, signedIn: boolean) {
  const recent = readRecent().filter((item) => item !== value);
  localStorage.setItem("tpg-recent", JSON.stringify([value, ...recent].slice(0, 6)));
  if (signedIn) void postJson("/api/search/recent", { query: value }).catch(() => undefined);
}

function paramsFromQuery(query: FeedQuery) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  return params;
}

export function EmptyResults({ tips }: { tips: { key: string; raw: string; extra: number }[] }) {
  const { t } = useI18n();
  const params = useSearchParams();
  return (
    <div className="surface px-4 py-10 text-center text-sm text-secondary" data-testid="empty-results">
      <p className="text-ink">{t("noMatches")}</p>
      <ul className="mt-3 space-y-2">
        {tips.slice(0, 3).map((tip) => (
          <li key={tip.raw}>
            <Link className="underline decoration-line underline-offset-2" href={`/?${dropParam(params, tip.key).toString()}`}>
              {t("loosen")} {tip.raw} · {tip.extra}
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-3">
        <Link className="text-ink underline decoration-line underline-offset-2" href="/?fy=0">{t("clear")}</Link>
      </p>
    </div>
  );
}

function dropParam(params: { toString(): string }, key: string) {
  const next = new URLSearchParams(params.toString());
  if (key === "status") next.delete("status");
  if (key === "topic") {
    next.delete("topic");
    next.delete("topics");
  }
  if (key === "type") {
    next.delete("type");
    next.delete("types");
  }
  if (key === "closes") {
    next.delete("closing");
    next.delete("closeBefore");
  }
  if (key === "prob") {
    next.delete("pmin");
    next.delete("pmax");
  }
  if (key === "vol") next.delete("vmin");
  if (key === "creator") next.delete("creator");
  if (key === "text") next.delete("q");
  return next;
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="shrink-0 text-muted" aria-hidden>
      <circle cx="11" cy="11" r="6" />
      <path d="m16 16 4 4" strokeLinecap="round" />
    </svg>
  );
}
