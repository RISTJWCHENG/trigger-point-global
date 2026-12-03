"use client";

import { useRouter } from "next/navigation";
import { postJson } from "@/lib/client";
import { useToast } from "./shell";

export function DismissReport({ id, reviews, agreed, own }: { id: string; reviews: number; agreed: boolean; own: boolean }) {
  const router = useRouter();
  const toast = useToast();
  if (own) return <span className="shrink-0 text-xs text-muted">Your flag</span>;
  if (agreed) return <span className="shrink-0 text-xs text-muted">Agreed · {reviews}/2</span>;
  return (
    <button
      type="button"
      className="shrink-0 text-xs text-secondary hover:text-ink"
      data-testid="dismiss-report"
      onClick={() => {
        void postJson<{ dismissed: boolean; reviews: number }>(`/api/moderation/${id}`, {})
          .then((result) => {
            toast(result.dismissed ? "Dismissed" : `Agreed · ${result.reviews}/2`);
            router.refresh();
          })
          .catch((error: unknown) => toast(error instanceof Error ? error.message : "Could not dismiss"));
      }}
    >
      Agree to dismiss
    </button>
  );
}
