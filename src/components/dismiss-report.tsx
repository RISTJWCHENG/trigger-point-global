"use client";

import { useRouter } from "next/navigation";
import { postJson } from "@/lib/client";
import { useToast } from "./shell";

export function DismissReport({ id, own, canResolve }: { id: string; own: boolean; canResolve: boolean }) {
  const router = useRouter();
  const toast = useToast();
  if (own) return <span className="shrink-0 text-xs text-muted">Your flag</span>;
  if (!canResolve) return <span className="shrink-0 text-xs text-muted">Needs a resolver</span>;
  return (
    <button
      type="button"
      className="shrink-0 text-xs text-secondary hover:text-ink"
      data-testid="dismiss-report"
      onClick={() => {
        void postJson<{ dismissed: boolean }>(`/api/moderation/${id}`, {})
          .then(() => {
            toast("Dismissed");
            router.refresh();
          })
          .catch((error: unknown) => toast(error instanceof Error ? error.message : "Could not dismiss"));
      }}
    >
      Agree to dismiss
    </button>
  );
}
