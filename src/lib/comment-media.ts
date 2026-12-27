import { safeHref } from "./markdown";

/** Matches the Next desk and the social canister: 1 to 2000 characters / bytes. */
export const COMMENT_MAX = 2000;

const DATA_IMAGE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export function safeMediaSrc(href: string): string | null {
  const trimmed = href.trim();
  if (DATA_IMAGE.test(trimmed) && trimmed.length <= COMMENT_MAX) return trimmed;
  const safe = safeHref(trimmed);
  if (!safe) return null;
  if (safe.startsWith("https://") || safe.startsWith("http://")) return safe;
  return null;
}

export function youtubeId(href: string): string | null {
  try {
    const url = new URL(href);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.replace(/^www\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
      return /^[\w-]{11}$/.test(id) ? id : null;
    }
    if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
      const fromQuery = url.searchParams.get("v");
      if (fromQuery && /^[\w-]{11}$/.test(fromQuery)) return fromQuery;
      const parts = url.pathname.split("/").filter(Boolean);
      if ((parts[0] === "embed" || parts[0] === "shorts") && parts[1] && /^[\w-]{11}$/.test(parts[1])) return parts[1];
    }
  } catch {
    return null;
  }
  return null;
}

export function marketSlugFromHref(href: string): string | null {
  const path = href.startsWith("http://") || href.startsWith("https://")
    ? (() => {
        try {
          return new URL(href).pathname;
        } catch {
          return "";
        }
      })()
    : href;
  const match = path.match(/^\/(?:market|m)\/([a-z0-9-]{1,80})(?:[/?#]|$)/);
  return match?.[1] ?? null;
}

export function remainingCommentBudget(body: string, extra = 0): number {
  return COMMENT_MAX - body.length - extra;
}
