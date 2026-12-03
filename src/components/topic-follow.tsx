"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/client";

export function TopicFollow({ topicId, initial, signedIn }: { topicId: string; initial: boolean; signedIn: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(initial);
  async function toggle() {
    if (!signedIn) {
      router.push(`/signin?next=/topics/${topicId}`);
      return;
    }
    const next = !on;
    await postJson(`/api/topics/${topicId}/follow`, { follow: next });
    setOn(next);
    router.refresh();
  }
  return (
    <button type="button" data-testid="topic-follow" onClick={() => void toggle()} className={on ? "btn h-9 border border-line bg-card px-3 text-sm" : "btn-primary h-9 px-3 text-sm"}>
      {on ? "Following" : "Follow topic"}
    </button>
  );
}
