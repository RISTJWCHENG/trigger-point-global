"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { COMMENT_MAX, remainingCommentBudget, safeMediaSrc, youtubeId } from "@/lib/comment-media";
import { cn } from "@/lib/format";

type MarketHit = { slug: string; question: string; probability: number };

const GIFS = [
  { label: "Yes", href: "https://media.giphy.com/media/111ebonMs90YLu/giphy.gif" },
  { label: "No", href: "https://media.giphy.com/media/3o6Zt6ML6BklcajjsA/giphy.gif" },
  { label: "Think", href: "https://media.giphy.com/media/a5viI92PAF89q/giphy.gif" },
  { label: "Wow", href: "https://media.giphy.com/media/5VKbvrjxpVJCM/giphy.gif" },
];

const EMOJI: { title: string; items: string[] }[] = [
  { title: "Smileys", items: ["😀", "😁", "😂", "😊", "😍", "🤔", "😮", "😢", "😡", "🤯"] },
  { title: "Hands", items: ["👍", "👎", "👏", "🙌", "🙏", "💪", "👀", "🔥", "⭐", "✅"] },
  { title: "Markets", items: ["📈", "📉", "💰", "🎯", "🏆", "🧠", "📰", "⏰", "⚖️", "🎲"] },
];

type Panel = "menu" | "image" | "gif" | "embed" | "question" | "emoji" | null;

export function CommentComposer({
  value,
  onChange,
  onSubmit,
  placeholder,
  pending,
  signedIn,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder: string;
  pending: boolean;
  signedIn: boolean;
  disabled?: boolean;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [url, setUrl] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<MarketHit[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const empty = value.trim().length === 0;

  useEffect(() => {
    if (!panel) return;
    function onPointer(event: MouseEvent) {
      if (box.current && !box.current.contains(event.target as Node)) setPanel(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setPanel(null);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [panel]);

  useEffect(() => {
    if (panel !== "question") return;
    const handle = window.setTimeout(() => {
      const q = query.trim();
      void loadMarketHits(q)
        .then(setHits)
        .catch(() => setHits([]));
    }, 160);
    return () => window.clearTimeout(handle);
  }, [panel, query]);

  const filteredGifs = useMemo(() => GIFS.filter((item) => safeMediaSrc(item.href)), []);

  function insert(snippet: string) {
    const node = area.current;
    const start = node?.selectionStart ?? value.length;
    const end = node?.selectionEnd ?? value.length;
    const next = `${value.slice(0, start)}${snippet}${value.slice(end)}`;
    if (next.length > COMMENT_MAX) {
      setNote(`Keep the comment under ${COMMENT_MAX} characters.`);
      return false;
    }
    onChange(next);
    setNote(null);
    setPanel(null);
    requestAnimationFrame(() => {
      node?.focus();
      const cursor = start + snippet.length;
      node?.setSelectionRange(cursor, cursor);
    });
    return true;
  }

  async function compress(fileValue: File) {
    const budget = remainingCommentBudget(value, 24);
    if (budget < 80) {
      setNote("This comment is too long to add an image. Paste an image URL instead.");
      return;
    }
    const bitmap = await createImageBitmap(fileValue);
    const canvas = document.createElement("canvas");
    let size = 72;
    let quality = 0.52;
    let data = "";
    while (size >= 24) {
      const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      data = canvas.toDataURL("image/jpeg", quality);
      if (data.length <= budget && safeMediaSrc(data)) break;
      size -= 12;
      quality = Math.max(0.32, quality - 0.08);
      data = "";
    }
    bitmap.close();
    if (!data) {
      setNote("That image is too large for a 2000-character comment. Paste an image URL instead.");
      return;
    }
    insert(`![image](${data})`);
  }

  function addUrl(kind: "image" | "gif" | "embed") {
    const href = url.trim();
    const media = kind === "embed" ? href : safeMediaSrc(href);
    if (kind !== "embed" && !media) {
      setNote("Use an http(s) image URL.");
      return;
    }
    if (kind === "embed") {
      try {
        const parsed = new URL(href);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("bad");
      } catch {
        setNote("Use an http(s) link.");
        return;
      }
      insert(`[embed](${href})`);
    } else {
      insert(`![${kind}](${media})`);
    }
    setUrl("");
  }

  return (
    <div ref={box} className="relative min-w-0 flex-1">
      <div
        className={cn(
          "comment-composer-box min-h-[100px] rounded-lg border border-line bg-card px-3.5 pb-2.5 pt-3 transition-colors",
          "focus-within:border-[color-mix(in_srgb,var(--ink)_22%,var(--line))]",
        )}
        data-testid="comment-composer"
      >
        <textarea
          ref={area}
          value={value}
          onChange={(event) => onChange(event.target.value.slice(0, COMMENT_MAX))}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              if (!empty && !pending) onSubmit();
            }
          }}
          placeholder={placeholder}
          rows={2}
          maxLength={COMMENT_MAX}
          disabled={disabled}
          className="comment-composer-input min-h-[48px] w-full resize-none border-0 bg-transparent text-base leading-6 text-ink shadow-none outline-none ring-0 placeholder:text-muted focus:border-0 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 sm:text-sm sm:leading-5"
          data-testid="comment-body"
        />
        <div className="mt-1 flex items-center justify-between">
          <button
            type="button"
            data-testid="comment-insert"
            aria-label="Insert"
            title="Insert"
            onClick={() => setPanel((current) => (current ? null : "menu"))}
            className="inline-flex h-5 w-5 items-center justify-center text-muted hover:text-secondary"
          >
            <PlusCircleIcon />
          </button>
          <button
            type="button"
            disabled={pending || empty}
            data-testid="comment-submit"
            aria-label="Post comment"
            title="Post comment"
            onClick={() => {
              if (!empty && !pending) onSubmit();
            }}
            className={cn(
              "inline-flex h-5 w-5 items-center justify-center",
              empty || pending ? "text-muted" : "text-action hover:opacity-80",
            )}
          >
            <SendIcon />
          </button>
        </div>
      </div>
      {note && <p className="mt-1 text-xs text-no">{note}</p>}
      {panel && (
        <div className="absolute bottom-9 left-0 z-20 w-[min(100%,20rem)] rounded-xl border border-line bg-card p-2 shadow-sheet" data-testid="comment-insert-menu">
          {panel === "menu" && (
            <div className="flex flex-col">
              {(
                [
                  ["image", "Upload image"],
                  ["gif", "Add GIF"],
                  ["embed", "Add embed"],
                  ["question", "Add question"],
                  ["emoji", "Add emoji"],
                ] as const
              ).map(([id, label]) => (
                <button key={id} type="button" className="rounded-lg px-2.5 py-1.5 text-left text-sm text-ink hover:bg-pill" onClick={() => setPanel(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {panel === "image" && (
            <div className="space-y-2 p-1">
              <p className="text-xs text-secondary">Paste an image URL, or upload a local file. Uploads are compressed to fit the 2000-character comment limit.</p>
              <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://" className="field h-9" aria-label="Image URL" />
              <div className="flex gap-2">
                <button type="button" className="btn h-8 border border-line bg-card px-3 text-xs" onClick={() => addUrl("image")}>
                  Insert URL
                </button>
                <button type="button" className="btn h-8 border border-line bg-card px-3 text-xs" onClick={() => file.current?.click()}>
                  Choose file
                </button>
              </div>
              <input
                ref={file}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                className="hidden"
                onChange={(event) => {
                  const next = event.target.files?.[0];
                  if (next) void compress(next);
                  event.target.value = "";
                }}
              />
            </div>
          )}
          {panel === "gif" && (
            <div className="space-y-2 p-1">
              <div className="grid grid-cols-2 gap-2">
                {filteredGifs.map((item) => (
                  <button key={item.href} type="button" className="overflow-hidden rounded-lg border border-line hover:bg-pill" onClick={() => insert(`![gif](${item.href})`)}>
                    {/* Curated GIF previews use the same sanitized https URLs as posted comments. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={item.href} alt={item.label} className="h-16 w-full object-cover" />
                  </button>
                ))}
              </div>
              <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="GIF URL" className="field h-9" aria-label="GIF URL" />
              <button type="button" className="btn h-8 border border-line bg-card px-3 text-xs" onClick={() => addUrl("gif")}>
                Insert GIF
              </button>
            </div>
          )}
          {panel === "embed" && (
            <div className="space-y-2 p-1">
              <p className="text-xs text-secondary">YouTube, X, or another https link.</p>
              <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://" className="field h-9" aria-label="Embed URL" />
              {youtubeId(url) && <p className="text-xs text-muted">YouTube video detected.</p>}
              <button type="button" className="btn h-8 border border-line bg-card px-3 text-xs" onClick={() => addUrl("embed")}>
                Insert embed
              </button>
            </div>
          )}
          {panel === "question" && (
            <div className="space-y-2 p-1">
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search markets" className="field h-9" aria-label="Search markets" />
              <ul className="max-h-48 overflow-auto">
                {hits.map((market) => (
                  <li key={market.slug}>
                    <button
                      type="button"
                      className="block w-full truncate rounded-lg px-2 py-1.5 text-left text-sm text-ink hover:bg-pill"
                      onClick={() => insert(`[${market.question.replace(/[\[\]]/g, "")}](/market/${market.slug})`)}
                    >
                      {market.question}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {panel === "emoji" && (
            <div className="space-y-2 p-1">
              {EMOJI.map((group) => (
                <div key={group.title}>
                  <div className="px-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{group.title}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {group.items.map((item) => (
                      <button key={item} type="button" className="h-8 w-8 rounded-md text-base hover:bg-pill" onClick={() => insert(item)}>
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {!signedIn && <span className="sr-only">Sign in to comment</span>}
    </div>
  );
}

async function loadMarketHits(query: string): Promise<MarketHit[]> {
  const read = async (path: string) => {
    const response = await fetch(path);
    if (!response.ok) return [];
    const data = (await response.json()) as { markets?: { slug: string; question: string; probability: number }[] };
    return (data.markets ?? []).map((market) => ({ slug: market.slug, question: market.question, probability: market.probability }));
  };
  if (query) return read(`/api/search?q=${encodeURIComponent(query)}`);
  const listed = await read("/api/v0/markets?limit=12");
  if (listed.length) return listed;
  return read("/api/search?q=a");
}

function PlusCircleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <path
        fillRule="evenodd"
        d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm.75-11.25a.75.75 0 0 0-1.5 0v2.5h-2.5a.75.75 0 0 0 0 1.5h2.5v2.5a.75.75 0 0 0 1.5 0v-2.5h2.5a.75.75 0 0 0 0-1.5h-2.5v-2.5Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M3.478 2.404a.75.75 0 0 0-.926.941l2.432 7.905H13.5a.75.75 0 0 1 0 1.5H4.984l-2.432 7.905a.75.75 0 0 0 .926.94 60.519 60.519 0 0 0 18.445-8.986.75.75 0 0 0 0-1.218A60.517 60.517 0 0 0 3.478 2.404Z" />
    </svg>
  );
}
