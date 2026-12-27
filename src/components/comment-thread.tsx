"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Avatar, BlankAvatar } from "./avatar";
import { CommentComposer } from "./comment-composer";
import { RichText } from "./rich-text";
import { postJson } from "@/lib/client";
import { parseMarkdown } from "@/lib/markdown";
import { useI18n } from "./lang";
import { cn, formatDateTime } from "@/lib/format";
import type { CommentView, MarketDetail } from "@/lib/types";

function BotBadge() {
  return <span className="rounded-full bg-pill px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-secondary">BOT</span>;
}

export function CommentThread({
  market,
  signedIn,
  user,
}: {
  market: MarketDetail;
  signedIn: boolean;
  user: { name: string; avatarColor: string } | null;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: string; username: string } | null>(null);
  const [sort, setSort] = useState<"newest" | "oldest" | "liked">("newest");
  const [sortOpen, setSortOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const sortBox = useRef<HTMLDivElement>(null);

  const sortOptions = [
    ["newest", t("commentNewest")],
    ["oldest", t("oldest")],
    ["liked", t("mostLiked")],
  ] as const;
  const sortLabel = sortOptions.find(([id]) => id === sort)?.[1] ?? t("commentNewest");

  useEffect(() => {
    if (!sortOpen) return;
    function onPointer(event: MouseEvent) {
      if (sortBox.current && !sortBox.current.contains(event.target as Node)) setSortOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setSortOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [sortOpen]);

  const roots = useMemo(() => {
    const copy = [...market.comments];
    if (sort === "oldest") return copy.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (sort === "liked") return copy.sort((a, b) => b.likes - a.likes || b.createdAt.localeCompare(a.createdAt));
    return copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [market.comments, sort]);

  function startReply(id: string, username: string) {
    setReplyTo({ id, username });
    setBody((current) => (current.startsWith(`@${username}`) ? current : `@${username} ${current}`.trimStart()));
  }

  async function submit() {
    if (!signedIn) {
      router.push(`/signin?next=/market/${market.slug}`);
      return;
    }
    setPending(true);
    setError(null);
    try {
      await postJson(`/api/markets/${market.slug}/comments`, { body, parentId: replyTo?.id });
      setBody("");
      setReplyTo(null);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not post");
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {replyTo && (
          <div className="mb-2 flex items-center justify-between text-xs text-secondary">
            {t("replyingTo")} @{replyTo.username}
            <button type="button" onClick={() => setReplyTo(null)} className="text-ink">
              {t("cancel")}
            </button>
          </div>
        )}
        <div className="flex items-start gap-3">
          <span className="mt-0.5 shrink-0" data-testid="comment-avatar">
            {user ? <Avatar name={user.name} color={user.avatarColor} size={32} /> : <BlankAvatar size={32} />}
          </span>
          <CommentComposer
            value={body}
            onChange={setBody}
            onSubmit={() => void submit()}
            placeholder={signedIn ? t("predictionPlaceholder") : t("signInComment")}
            pending={pending}
            signedIn={signedIn}
          />
        </div>
        {error ? <p className="mt-2 text-sm text-no">{error}</p> : null}
      </form>
      <div className="relative mt-2 flex justify-end" data-testid="comment-sort" ref={sortBox}>
        <div className="flex items-center gap-1 text-sm">
          <span className="text-muted">{t("sortBy")}:</span>
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={sortOpen}
            data-testid="comment-sort-button"
            onClick={() => setSortOpen((open) => !open)}
            className="inline-flex items-center gap-0.5 text-secondary hover:text-ink"
          >
            <span>{sortLabel}</span>
            <ChevronDownIcon />
          </button>
        </div>
        {sortOpen && (
          <div
            role="listbox"
            aria-label={t("sortBy")}
            data-testid="comment-sort-menu"
            className="absolute right-0 top-full z-20 mt-1 min-w-[8.5rem] rounded-lg border border-line bg-card py-1 shadow-sheet"
          >
            {sortOptions.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="option"
                aria-selected={sort === id}
                onClick={() => {
                  setSort(id);
                  setSortOpen(false);
                }}
                className={cn("block w-full px-3 py-1.5 text-left text-sm hover:bg-pill", sort === id ? "text-ink" : "text-secondary")}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="mt-5 space-y-5">
        {roots.length === 0 && <p className="text-sm text-secondary">{t("noComments")}</p>}
        {roots.map((comment) => (
          <CommentItem key={comment.id} comment={comment} signedIn={signedIn} slug={market.slug} onReply={startReply} />
        ))}
      </div>
    </div>
  );
}

function CommentItem({
  comment,
  signedIn,
  slug,
  onReply,
  nested = false,
}: {
  comment: CommentView;
  signedIn: boolean;
  slug: string;
  onReply: (id: string, username: string) => void;
  nested?: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [likes, setLikes] = useState(comment.likes);
  const [liked, setLiked] = useState(comment.liked);
  const [gone, setGone] = useState(comment.deleted);

  async function like() {
    if (!signedIn) {
      router.push(`/signin?next=/market/${slug}`);
      return;
    }
    const result = await postJson<{ liked: boolean; likes: number }>(`/api/comments/${comment.id}/like`, {});
    setLiked(result.liked);
    setLikes(result.likes);
  }

  async function save() {
    await postJson(`/api/comments/${comment.id}`, { body: draft }, "PATCH");
    setEditing(false);
    router.refresh();
  }

  async function remove() {
    await postJson(`/api/comments/${comment.id}`, {}, "DELETE");
    setGone(true);
    router.refresh();
  }

  return (
    <article data-testid={`comment-${comment.id}`}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Avatar name={comment.user.name} color={comment.user.avatarColor} size={nested ? 20 : 24} />
        <Link href={`/profile/${comment.user.username}`} className="font-medium text-ink hover:underline">
          {comment.user.name}
        </Link>
        {comment.user.isBot && <BotBadge />}
        {comment.badge && (
          <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-medium", comment.badge === "NO" || comment.badge === "Lower" ? "bg-noTint text-no" : "bg-yesTint text-yes")}>
            {comment.badge}
          </span>
        )}
        {comment.tradeNote && (
          <span className="text-xs text-secondary" data-testid="trade-note-badge">
            {comment.tradeNote}
          </span>
        )}
        <span className="text-xs text-muted">{formatDateTime(comment.createdAt)}</span>
        {comment.editedAt && !gone && <span className="text-xs text-muted">(edited)</span>}
      </div>
      {gone ? (
        <p className="mt-1.5 text-sm text-muted">This comment was deleted.</p>
      ) : editing ? (
        <div className="mt-2">
          <textarea value={draft} onChange={(event) => setDraft(event.target.value)} className="field min-h-20" data-testid="comment-edit" />
          <div className="mt-2 flex gap-2">
            <button type="button" className="btn-primary h-8 px-3 text-xs" onClick={() => void save()}>
              Save
            </button>
            <button type="button" className="btn-ghost h-8 px-3 text-xs" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <RichText blocks={parseMarkdown(comment.body)} />
      )}
      {!gone && (
        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-secondary">
          <button type="button" onClick={() => void like()} data-testid="comment-like" className={cn("hover:text-ink", liked && "text-ink")}>
            {liked ? "Liked" : "Like"} · {likes}
          </button>
          {!nested && (
            <button type="button" onClick={() => onReply(comment.id, comment.user.username)} className="hover:text-ink">
              Reply
            </button>
          )}
          {comment.mine && (
            <>
              <button type="button" data-testid="comment-edit-open" onClick={() => setEditing(true)} className="hover:text-ink">
                Edit
              </button>
              <button type="button" data-testid="comment-delete" onClick={() => void remove()} className="hover:text-ink">
                Delete
              </button>
            </>
          )}
        </div>
      )}
      {comment.replies.length > 0 && (
        <div className="mt-3 space-y-3 border-l border-line pl-4">
          {comment.replies.map((reply) => (
            <CommentItem key={reply.id} comment={reply} signedIn={signedIn} slug={slug} onReply={onReply} nested />
          ))}
        </div>
      )}
    </article>
  );
}

function ChevronDownIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
      <path
        fillRule="evenodd"
        d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
        clipRule="evenodd"
      />
    </svg>
  );
}
