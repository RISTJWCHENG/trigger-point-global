"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Avatar, BlankAvatar } from "./avatar";
import { CommentComposer } from "./comment-composer";
import { RichText } from "./rich-text";
import { postJson } from "@/lib/client";
import {
  CONNECTOR_GAP,
  CONNECTOR_SVG_HEIGHT,
  CONNECTOR_SVG_WIDTH,
  replyHoverPath,
  threadRestPaths,
  type HoverThreadPath,
  type RestThreadPaths,
} from "@/lib/comment-connector";
import { flowDrawAction } from "@/lib/comment-flow";
import { holdingNote, splitTradeNote } from "@/lib/comment-note";
import { parseMarkdown } from "@/lib/markdown";
import { useI18n } from "./lang";
import { cn, formatCommentTime, formatDateTime } from "@/lib/format";
import type { CommentView, MarketDetail } from "@/lib/types";

const LIKE_KEY = "tpg-comment-likes";

function BotBadge() {
  return <span className="ml-1.5 rounded-full bg-pill px-2 py-0.5 text-[12px] font-medium text-secondary">Bot</span>;
}

function readLocalLikes(): Record<string, boolean> {
  try {
    const raw = JSON.parse(localStorage.getItem(LIKE_KEY) || "{}") as unknown;
    return raw && typeof raw === "object" ? (raw as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function writeLocalLike(id: string, liked: boolean) {
  const next = { ...readLocalLikes(), [id]: liked };
  localStorage.setItem(LIKE_KEY, JSON.stringify(next));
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
        <div className="flex items-start gap-2">
          <span className="shrink-0" data-testid="comment-avatar">
            {signedIn && user ? <Avatar name={user.name} color={user.avatarColor} size={32} /> : <BlankAvatar size={32} />}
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
      <div className="mt-3 flex flex-col gap-3">
        {roots.length === 0 && <p className="text-sm text-secondary">{t("noComments")}</p>}
        {roots.map((comment) => (
          <CommentThreadBlock
            key={comment.id}
            comment={comment}
            signedIn={signedIn}
            slug={market.slug}
            user={user}
          />
        ))}
      </div>
    </div>
  );
}

function CommentThreadBlock({
  comment,
  signedIn,
  slug,
  user,
}: {
  comment: CommentView;
  signedIn: boolean;
  slug: string;
  user: { name: string; avatarColor: string } | null;
}) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(true);
  const [replyTo, setReplyTo] = useState<{ username: string } | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [replyPending, setReplyPending] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const replies = comment.replies;
  const showReplies = expanded && (replies.length > 0 || Boolean(replyTo));
  const articleRef = useRef<HTMLElement>(null);
  const [hotKey, setHotKey] = useState<string | null>(null);

  function startReply(username: string) {
    if (!signedIn) {
      router.push(`/signin?next=/market/${slug}`);
      return;
    }
    setExpanded(true);
    setReplyTo({ username });
    setReplyBody((current) => (current.startsWith(`@${username}`) ? current : `@${username} ${current}`.trimStart()));
  }

  async function submitReply() {
    if (!signedIn) {
      router.push(`/signin?next=/market/${slug}`);
      return;
    }
    setReplyPending(true);
    setReplyError(null);
    try {
      await postJson(`/api/markets/${slug}/comments`, { body: replyBody, parentId: comment.id });
      setReplyBody("");
      setReplyTo(null);
      router.refresh();
    } catch (caught) {
      setReplyError(caught instanceof Error ? caught.message : "Could not post");
    } finally {
      setReplyPending(false);
    }
  }

  return (
    <article ref={articleRef} className={cn("comment-thread relative", hotKey && "is-flowing")}>
      <ThreadRestOverlay
        articleRef={articleRef}
        active={showReplies}
        revision={`${replies.map((reply) => reply.id).join(",")}:${replyTo ? "composer" : ""}`}
      />
      <CommentRow
        comment={comment}
        signedIn={signedIn}
        slug={slug}
        parent
        replyCount={replies.length}
        expanded={expanded}
        onToggleReplies={() => setExpanded((open) => !open)}
        onReply={startReply}
      />
      {showReplies && (
        <div className="flex flex-col">
          {replies.map((reply) => (
            <div
              key={reply.id}
              data-reply-row={reply.id}
              className={cn("group/reply relative mt-3", hotKey === reply.id && "comment-reply-hot")}
              onMouseEnter={() => setHotKey(reply.id)}
              onMouseLeave={() => setHotKey((current) => (current === reply.id ? null : current))}
              onFocusCapture={() => setHotKey(reply.id)}
              onBlurCapture={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setHotKey((current) => (current === reply.id ? null : current));
                }
              }}
            >
              <CommentRow
                comment={reply}
                signedIn={signedIn}
                slug={slug}
                parent={false}
                onReply={startReply}
              />
            </div>
          ))}
          {replyTo && (
            <div
              data-reply-row="composer"
              className={cn("group/reply relative mt-3 flex items-start gap-1", hotKey === "composer" && "comment-reply-hot")}
              onMouseEnter={() => setHotKey("composer")}
              onMouseLeave={() => setHotKey((current) => (current === "composer" ? null : current))}
              onFocusCapture={() => setHotKey("composer")}
              onBlurCapture={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setHotKey((current) => (current === "composer" ? null : current));
                }
              }}
            >
              <div className="flex shrink-0 items-start">
                <ReplyConnector />
                <span data-reply-avatar className="inline-flex">
                  {signedIn && user ? <Avatar name={user.name} color={user.avatarColor} size={16} /> : <BlankAvatar size={16} />}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex items-center justify-between text-xs text-secondary">
                  Replying to @{replyTo.username}
                  <button
                    type="button"
                    className="text-ink"
                    onClick={() => {
                      setReplyTo(null);
                      setReplyBody("");
                    }}
                  >
                    Cancel
                  </button>
                </div>
                <div className="flex items-start">
                  <CommentComposer
                    value={replyBody}
                    onChange={setReplyBody}
                    onSubmit={() => void submitReply()}
                    placeholder="Write a reply"
                    pending={replyPending}
                    signedIn={signedIn}
                  />
                </div>
                {replyError ? <p className="mt-2 text-sm text-no">{replyError}</p> : null}
              </div>
            </div>
          )}
        </div>
      )}
      <ThreadFlowOverlay articleRef={articleRef} hotKey={hotKey} />
    </article>
  );
}

function CommentRow({
  comment,
  signedIn,
  slug,
  parent,
  replyCount = 0,
  expanded = true,
  onToggleReplies,
  onReply,
}: {
  comment: CommentView;
  signedIn: boolean;
  slug: string;
  parent: boolean;
  replyCount?: number;
  expanded?: boolean;
  onToggleReplies?: () => void;
  onReply: (username: string) => void;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [likes, setLikes] = useState(comment.likes);
  const [liked, setLiked] = useState(comment.liked);
  const [gone, setGone] = useState(comment.deleted);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuBox = useRef<HTMLDivElement>(null);
  const phrase = comment.tradeNote ?? holdingNote(comment.badge);

  useEffect(() => {
    const stored = readLocalLikes()[comment.id];
    if (typeof stored === "boolean" && stored !== comment.liked) {
      setLiked(stored);
      setLikes(Math.max(0, comment.likes + (stored ? 1 : -1)));
    }
  }, [comment.id, comment.liked, comment.likes]);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointer(event: MouseEvent) {
      if (menuBox.current && !menuBox.current.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  async function like() {
    if (!signedIn) return;
    const nextLiked = !liked;
    const nextLikes = Math.max(0, likes + (nextLiked ? 1 : -1));
    setLiked(nextLiked);
    setLikes(nextLikes);
    try {
      const result = await postJson<{ liked: boolean; likes: number }>(`/api/comments/${comment.id}/like`, {});
      setLiked(result.liked);
      setLikes(result.likes);
      writeLocalLike(comment.id, result.liked);
    } catch {
      writeLocalLike(comment.id, nextLiked);
    }
  }

  async function save() {
    await postJson(`/api/comments/${comment.id}`, { body: draft }, "PATCH");
    setEditing(false);
    router.refresh();
  }

  async function remove() {
    await postJson(`/api/comments/${comment.id}`, {}, "DELETE");
    setGone(true);
    setMenuOpen(false);
    router.refresh();
  }

  async function copyLink() {
    const url = `${window.location.origin}${window.location.pathname}#comment-${comment.id}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.location.hash = `comment-${comment.id}`;
    }
    setMenuOpen(false);
  }

  return (
    <div
      id={`comment-${comment.id}`}
      data-testid={`comment-${comment.id}`}
      className={cn("relative flex items-stretch", parent ? "gap-2" : "gap-1")}
    >
      {parent ? (
        <div className="relative w-8 shrink-0">
          <span data-parent-avatar className="inline-flex">
            <Avatar name={comment.user.name} color={comment.user.avatarColor} size={32} />
          </span>
        </div>
      ) : (
        <div className="flex shrink-0 items-start self-start">
          <ReplyConnector />
          <span data-reply-avatar className="inline-flex">
            <Avatar name={comment.user.name} color={comment.user.avatarColor} size={16} />
          </span>
        </div>
      )}
      <div className="comment-bubble min-w-0 flex-1 rounded-r-lg rounded-bl-lg px-3 pb-1 pt-1.5">
        <div className="flex min-h-5 items-start justify-between gap-2 text-[14px] leading-5">
          <div className="flex min-w-0 flex-wrap items-center">
            <Link
              href={`/profile/${comment.user.username}`}
              className="max-w-[200px] truncate font-semibold text-secondary hover:underline"
            >
              {comment.user.name}
            </Link>
            {comment.isCreator && <CreatorBadge />}
            {comment.user.isBot && <BotBadge />}
            {phrase && <TradePhrase note={phrase} />}
            <a
              href={`#comment-${comment.id}`}
              title={formatDateTime(comment.createdAt)}
              className="mx-1 shrink-0 text-[14px] text-muted hover:underline"
            >
              {formatCommentTime(comment.createdAt)}
            </a>
            {comment.editedAt && !gone && <span className="text-[14px] text-muted">(edited)</span>}
          </div>
          <div className="relative shrink-0" ref={menuBox}>
            <button
              type="button"
              aria-label="Comment menu"
              data-testid="comment-menu"
              onClick={() => setMenuOpen((open) => !open)}
              className="inline-flex h-4 w-4 items-center justify-center text-muted hover:text-ink"
            >
              <DotsIcon />
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-full z-20 mt-1 min-w-[8.5rem] rounded-lg border border-line bg-card py-1 shadow-sheet" data-testid="comment-menu-panel">
                <button type="button" className="block w-full px-3 py-1.5 text-left text-sm text-ink hover:bg-pill" onClick={() => void copyLink()}>
                  Copy link
                </button>
                {signedIn && !gone && (
                  <button
                    type="button"
                    className="block w-full px-3 py-1.5 text-left text-sm text-ink hover:bg-pill"
                    onClick={() => {
                      setMenuOpen(false);
                      onReply(comment.user.username);
                    }}
                  >
                    Reply
                  </button>
                )}
                {comment.mine && !gone && (
                  <>
                    <button
                      type="button"
                      data-testid="comment-edit-open"
                      className="block w-full px-3 py-1.5 text-left text-sm text-ink hover:bg-pill"
                      onClick={() => {
                        setMenuOpen(false);
                        setEditing(true);
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      data-testid="comment-delete"
                      className="block w-full px-3 py-1.5 text-left text-sm text-ink hover:bg-pill"
                      onClick={() => void remove()}
                    >
                      Delete
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
        {gone ? (
          <p className="mt-1 text-[14px] leading-[1.625] text-muted">This comment was deleted.</p>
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
          <RichText blocks={parseMarkdown(comment.body)} variant="comment" />
        )}
        {!gone && (
          <div className="flex min-h-9 items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              {parent && replyCount > 0 && (
                <button
                  type="button"
                  data-testid="comment-replies-toggle"
                  onClick={onToggleReplies}
                  className="inline-flex items-center gap-1 text-[14px] text-muted hover:text-ink"
                >
                  <TriangleIcon expanded={expanded} />
                  {replyCount === 1 ? "1 reply" : `${replyCount} replies`}
                </button>
              )}
              {signedIn && (
                <button type="button" onClick={() => onReply(comment.user.username)} className="text-[14px] text-muted hover:text-ink">
                  Reply
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => void like()}
              disabled={!signedIn}
              data-testid="comment-like"
              className={cn(
                "inline-flex min-w-[60px] items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-[14px] text-muted",
                liked && "text-no",
                !signedIn && "cursor-default opacity-70",
              )}
            >
              <HeartIcon filled={liked} />
              {likes > 0 ? <span>{likes}</span> : null}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ReplyConnector() {
  return (
    <svg
      className="comment-thread-connector -mt-3 ml-[15px]"
      width={CONNECTOR_SVG_WIDTH}
      height={CONNECTOR_SVG_HEIGHT}
      viewBox={`0 0 ${CONNECTOR_SVG_WIDTH} ${CONNECTOR_SVG_HEIGHT}`}
      overflow="visible"
      fill="none"
      aria-hidden
    />
  );
}

function ThreadRestOverlay({
  articleRef,
  active,
  revision,
}: {
  articleRef: RefObject<HTMLElement | null>;
  active: boolean;
  revision: string;
}) {
  const [paths, setPaths] = useState<RestThreadPaths | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    if (!active) {
      setPaths(null);
      return;
    }

    function measure() {
      const root = articleRef.current;
      if (!root || !active) return;
      const parent = root.querySelector("[data-parent-avatar]");
      const rows = [...root.querySelectorAll("[data-reply-row]")];
      if (!parent || rows.length === 0) {
        setPaths(null);
        return;
      }
      const rootBox = root.getBoundingClientRect();
      const parentBox = parent.getBoundingClientRect();
      const replies = rows.flatMap((row) => {
        const avatar = row.querySelector("[data-reply-avatar]");
        if (!avatar) return [];
        const avatarBox = avatar.getBoundingClientRect();
        return [
          {
            elbowY: avatarBox.top - rootBox.top + avatarBox.height / 2,
            tipX: avatarBox.left - rootBox.left - CONNECTOR_GAP,
          },
        ];
      });
      setPaths(
        threadRestPaths({
          trunkX: parentBox.left - rootBox.left + parentBox.width / 2,
          startY: parentBox.bottom - rootBox.top,
          replies,
        }),
      );
      setBox({ width: rootBox.width, height: rootBox.height });
    }

    let frame = 0;
    let observer: ResizeObserver | null = null;
    let listening: HTMLElement | null = null;
    const start = () => {
      const article = articleRef.current;
      if (!article || !active) {
        frame = window.requestAnimationFrame(start);
        return;
      }
      listening = article;
      measure();
      observer = new ResizeObserver(measure);
      observer.observe(article);
      window.addEventListener("resize", measure);
      article.addEventListener("load", measure, true);
    };
    start();
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      listening?.removeEventListener("load", measure, true);
    };
  }, [articleRef, active, revision]);

  if (!active || !paths || box.width === 0 || box.height === 0) return null;

  return (
    <svg
      className="comment-thread-rest"
      viewBox={`0 0 ${box.width} ${box.height}`}
      overflow="visible"
      aria-hidden
      data-testid="comment-thread-rest"
    >
      <path className="comment-thread-rest-line" d={paths.line} />
      <path className="comment-thread-rest-arrow" d={paths.arrow} data-testid="comment-thread-arrow" />
    </svg>
  );
}

function ThreadFlowOverlay({
  articleRef,
  hotKey,
}: {
  articleRef: RefObject<HTMLElement | null>;
  hotKey: string | null;
}) {
  const [path, setPath] = useState<HoverThreadPath | null>(null);
  const [pathKey, setPathKey] = useState<string | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [drawn, setDrawn] = useState(false);
  const holdRef = useRef<HoverThreadPath | null>(null);
  const animatedKey = useRef<string | null>(null);

  useLayoutEffect(() => {
    const article = articleRef.current;
    if (!article || !hotKey) {
      setDrawn(false);
      const timer = window.setTimeout(() => {
        holdRef.current = null;
        setPath(null);
        setPathKey(null);
      }, 320);
      return () => window.clearTimeout(timer);
    }

    function measure() {
      const root = articleRef.current;
      if (!root || !hotKey) return;
      const parent = root.querySelector("[data-parent-avatar]");
      const row = root.querySelector(`[data-reply-row="${hotKey}"]`);
      const avatar = row?.querySelector("[data-reply-avatar]");
      if (!parent || !row || !avatar) return;
      const rootBox = root.getBoundingClientRect();
      const parentBox = parent.getBoundingClientRect();
      const avatarBox = avatar.getBoundingClientRect();
      const next = replyHoverPath({
        trunkX: parentBox.left - rootBox.left + parentBox.width / 2,
        startY: parentBox.bottom - rootBox.top,
        elbowY: avatarBox.top - rootBox.top + avatarBox.height / 2,
        tipX: avatarBox.left - rootBox.left - CONNECTOR_GAP,
      });
      holdRef.current = next;
      setPath(next);
      setPathKey(hotKey);
      setBox({ width: rootBox.width, height: rootBox.height });
    }

    let frame = 0;
    let observer: ResizeObserver | null = null;
    let listening: HTMLElement | null = null;
    const start = () => {
      const article = articleRef.current;
      if (!article || !hotKey) {
        frame = window.requestAnimationFrame(start);
        return;
      }
      listening = article;
      measure();
      observer = new ResizeObserver(measure);
      observer.observe(article);
      window.addEventListener("resize", measure);
      article.addEventListener("load", measure, true);
    };
    start();
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      listening?.removeEventListener("load", measure, true);
    };
  }, [articleRef, hotKey]);

  useLayoutEffect(() => {
    const action = flowDrawAction({
      hotKey,
      pathKey,
      animatedKey: animatedKey.current,
      hasPath: pathKey !== null,
    });
    if (action === "clear") {
      animatedKey.current = null;
      setDrawn(false);
      return;
    }
    if (action === "wait") {
      setDrawn(false);
      return;
    }
    if (action === "keep") return;
    animatedKey.current = hotKey;
    setDrawn(false);
    const frame = window.requestAnimationFrame(() => setDrawn(true));
    return () => window.cancelAnimationFrame(frame);
  }, [pathKey, hotKey]);

  const drawnPath = path ?? holdRef.current;
  if (!drawnPath || box.width === 0 || box.height === 0) return null;

  return (
    <svg
      className="comment-thread-flow"
      viewBox={`0 0 ${box.width} ${box.height}`}
      overflow="visible"
      aria-hidden
    >
      <path
        className={cn("comment-thread-flow-path", drawn && "is-drawn")}
        d={drawnPath.line}
        pathLength={100}
      />
      <path className={cn("comment-thread-flow-arrow", drawn && "is-drawn")} d={drawnPath.arrow} />
    </svg>
  );
}

function TradePhrase({ note }: { note: string }) {
  return (
    <span className="ml-1 text-[14px] font-normal text-secondary" data-testid="trade-note-badge">
      {splitTradeNote(note).map((part, index) => {
        if (part.kind === "amount") return <span key={index} className="font-medium text-ink">{part.text}</span>;
        if (part.kind === "yes") return <span key={index} className="text-yes">{part.text}</span>;
        if (part.kind === "no") return <span key={index} className="text-no">{part.text}</span>;
        return <span key={index}>{part.text}</span>;
      })}
    </span>
  );
}

function CreatorBadge() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" className="ml-1 shrink-0 text-[#c4a15a]" aria-label="Market creator" data-testid="comment-creator-badge">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        d="M8 2.2v11.2M3.2 5.2h9.6M4.4 5.2 3 8.6h2.8L4.4 5.2Zm7.2 0L10.2 8.6H13L11.6 5.2ZM5.2 13.4h5.6"
      />
    </svg>
  );
}

function TriangleIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" className={cn("shrink-0 transition-transform", expanded ? "" : "-rotate-90")} aria-hidden>
      <path fill="currentColor" d="M1.1 2.2h5.8L4 6.4 1.1 2.2Z" />
    </svg>
  );
}

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 20.25s-7.5-4.35-7.5-9.15A4.35 4.35 0 0 1 12 7.1a4.35 4.35 0 0 1 7.5 4c0 4.8-7.5 9.15-7.5 9.15Z"
      />
    </svg>
  );
}

function DotsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <circle cx="3" cy="8" r="1.35" />
      <circle cx="8" cy="8" r="1.35" />
      <circle cx="13" cy="8" r="1.35" />
    </svg>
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
