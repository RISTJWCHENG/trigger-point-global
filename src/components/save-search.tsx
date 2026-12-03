"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/client";
import { useToast } from "./shell";

export function SaveSearch({ query }: { query: string }) {
  const router = useRouter();
  const toast = useToast();
  const [label, setLabel] = useState("");
  if (!query) return null;
  return (
    <form
      className="mt-3 flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void postJson("/api/search/save", { label, query })
          .then(() => {
            toast("Search saved");
            setLabel("");
            router.refresh();
          })
          .catch((error: unknown) => toast(error instanceof Error ? error.message : "Could not save that search"));
      }}
    >
      <input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Name this search" className="field h-9 max-w-xs text-sm" aria-label="Saved search name" data-testid="save-search-name" />
      <button type="submit" className="text-sm text-ink underline decoration-line underline-offset-4" data-testid="save-search">
        Save search
      </button>
    </form>
  );
}
