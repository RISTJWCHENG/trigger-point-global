type Prefetch = (slug: string) => void;

let prefetch: Prefetch | null = null;

export function setMarketPrefetch(next: Prefetch | null) {
  prefetch = next;
}

export function prefetchMarket(slug: string) {
  if (!slug) return;
  prefetch?.(slug);
}
