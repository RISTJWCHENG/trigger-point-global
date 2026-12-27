import Link from "next/link";
import type { ReactNode } from "react";
import { CommentMarketCard } from "./comment-market-card";
import { marketSlugFromHref, safeMediaSrc, youtubeId } from "@/lib/comment-media";
import type { Inline, MarkdownBlock } from "@/lib/markdown";
import { cn } from "@/lib/format";

function EmbedCard({ href }: { href: string }) {
  const video = youtubeId(href);
  if (video) {
    return (
      <iframe
        title="YouTube embed"
        src={`https://www.youtube-nocookie.com/embed/${video}`}
        className="mt-2 aspect-video w-full max-w-md rounded-lg border border-line"
        allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    );
  }
  let host = href;
  try {
    host = new URL(href).hostname.replace(/^www\./, "");
  } catch {
    host = href;
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" className="mt-2 flex max-w-md items-center justify-between gap-3 rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink hover:bg-pill">
      <span className="truncate">{host}</span>
      <span className="shrink-0 text-xs text-muted">Open</span>
    </a>
  );
}

const TOKEN = /(@[A-Za-z0-9_]{2,32})|(https?:\/\/[^\s]+)/g;

function TextBits({ text, comment }: { text: string; comment: boolean }) {
  if (!comment) return <>{text}</>;
  const bits: ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(TOKEN)) {
    if (match.index === undefined) continue;
    if (match.index > cursor) bits.push(text.slice(cursor, match.index));
    const token = match[0];
    if (token.startsWith("@")) {
      bits.push(
        <Link key={`${match.index}-m`} href={`/profile/${token.slice(1)}`} className="font-medium text-action no-underline hover:underline">
          {token}
        </Link>,
      );
    } else {
      bits.push(
        <a key={`${match.index}-u`} href={token} target="_blank" rel="noreferrer" className="font-medium text-action no-underline hover:underline">
          {token}
        </a>,
      );
    }
    cursor = match.index + token.length;
  }
  if (cursor < text.length) bits.push(text.slice(cursor));
  return <>{bits}</>;
}

function Inlines({ items, comment }: { items: Inline[]; comment: boolean }) {
  return (
    <>
      {items.map((item, index) => {
        if (item.type === "bold") return <strong key={index} className={comment ? "font-semibold" : undefined}><TextBits text={item.text} comment={comment} /></strong>;
        if (item.type === "italic") return <em key={index}><TextBits text={item.text} comment={comment} /></em>;
        if (item.type === "strike") return <s key={index}><TextBits text={item.text} comment={comment} /></s>;
        if (item.type === "image") {
          const src = safeMediaSrc(item.href);
          if (!src) return <span key={index}>{item.alt}</span>;
          return (
            // Comment images are user-supplied URLs or compressed data URIs already checked by safeMediaSrc.
            // eslint-disable-next-line @next/next/no-img-element
            <img key={index} src={src} alt={item.alt} className="mt-2 max-h-48 max-w-full rounded-lg border border-line" />
          );
        }
        if (item.type === "link") {
          const market = marketSlugFromHref(item.href);
          if (market) {
            if (comment) return <CommentMarketCard key={index} slug={market} fallback={item.text} />;
            return (
              <Link
                key={index}
                href={`/market/${market}`}
                className="mt-1 inline-flex max-w-full items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm text-ink hover:bg-pill"
                data-testid="comment-market-chip"
              >
                <span className="truncate">{item.text}</span>
              </Link>
            );
          }
          if (item.text === "embed" || youtubeId(item.href)) {
            return <EmbedCard key={index} href={item.href} />;
          }
          return (
            <a
              key={index}
              href={item.href}
              className={comment ? "font-medium text-action no-underline hover:underline" : "text-ink underline decoration-line underline-offset-2"}
              target={item.href.startsWith("http") ? "_blank" : undefined}
              rel="noreferrer"
            >
              {item.text}
            </a>
          );
        }
        return <TextBits key={index} text={item.text} comment={comment} />;
      })}
    </>
  );
}

export function RichText({ blocks, variant = "default" }: { blocks: MarkdownBlock[]; variant?: "default" | "comment" }) {
  const comment = variant === "comment";
  return (
    <div className={cn(comment ? "mt-1 space-y-2 text-[14px] leading-[1.625] text-ink" : "space-y-2 text-sm leading-relaxed text-secondary")}>
      {blocks.map((block, index) => {
        if (block.type === "h") {
          const Tag = block.level === 2 ? "h3" : "h4";
          return (
            <Tag key={index} className="pt-1 text-sm font-medium text-ink">
              <Inlines items={block.inlines} comment={comment} />
            </Tag>
          );
        }
        if (block.type === "ul" || block.type === "ol") {
          const Tag = block.type === "ul" ? "ul" : "ol";
          return (
            <Tag key={index} className={block.type === "ul" ? "list-disc space-y-1 pl-5" : "list-decimal space-y-1 pl-5"}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Inlines items={item} comment={comment} />
                </li>
              ))}
            </Tag>
          );
        }
        return (
          <p key={index}>
            <Inlines items={block.inlines} comment={comment} />
          </p>
        );
      })}
    </div>
  );
}
