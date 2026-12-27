import Link from "next/link";
import { marketSlugFromHref, safeMediaSrc, youtubeId } from "@/lib/comment-media";
import type { Inline, MarkdownBlock } from "@/lib/markdown";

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

function Inlines({ items }: { items: Inline[] }) {
  return (
    <>
      {items.map((item, index) => {
        if (item.type === "bold") return <strong key={index}>{item.text}</strong>;
        if (item.type === "italic") return <em key={index}>{item.text}</em>;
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
            <a key={index} href={item.href} className="text-ink underline decoration-line underline-offset-2" target={item.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
              {item.text}
            </a>
          );
        }
        return <span key={index}>{item.text}</span>;
      })}
    </>
  );
}

export function RichText({ blocks }: { blocks: MarkdownBlock[] }) {
  return (
    <div className="space-y-2 text-sm leading-relaxed text-secondary">
      {blocks.map((block, index) => {
        if (block.type === "h") {
          const Tag = block.level === 2 ? "h3" : "h4";
          return (
            <Tag key={index} className="pt-1 text-sm font-medium text-ink">
              <Inlines items={block.inlines} />
            </Tag>
          );
        }
        if (block.type === "ul" || block.type === "ol") {
          const Tag = block.type === "ul" ? "ul" : "ol";
          return (
            <Tag key={index} className={block.type === "ul" ? "list-disc space-y-1 pl-5" : "list-decimal space-y-1 pl-5"}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Inlines items={item} />
                </li>
              ))}
            </Tag>
          );
        }
        return (
          <p key={index}>
            <Inlines items={block.inlines} />
          </p>
        );
      })}
    </div>
  );
}
