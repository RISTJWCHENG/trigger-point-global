"use client";

import { useRouter } from "next/navigation";
import { postJson } from "@/lib/client";
import { useToast } from "./shell";

export function DismissReport({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  return (
    <button
      type="button"
      className="shrink-0 text-xs text-secondary hover:text-ink"
      onClick={() => {
        void postJson(`/api/moderation/${id}`, {})
          .then(() => {
            toast("Dismissed");
            router.refresh();
          })
          .catch((error: unknown) => toast(error instanceof Error ? error.message : "Could not dismiss"));
      }}
    >
      Dismiss
    </button>
  );
}
