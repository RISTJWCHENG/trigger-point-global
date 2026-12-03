"use client";

import { useEffect, useState } from "react";

export function WelcomeSheet() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!localStorage.getItem("tpg-welcomed")) setOpen(true);
  }, []);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-4 sm:items-center">
      <button type="button" className="absolute inset-0 scrim" aria-label="Dismiss welcome" onClick={() => { localStorage.setItem("tpg-welcomed", "1"); setOpen(false); }} />
      <div className="surface relative z-10 w-full max-w-md p-5" role="dialog" aria-modal="true" aria-labelledby="welcome-title" data-testid="welcome">
        <h2 id="welcome-title" className="text-lg font-medium text-ink">Welcome to the desk</h2>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-secondary">
          <li>TP is play money. It has no cash value. A new account starts with 1,000 TP.</li>
          <li>A price is a probability. Buy the side you think is underpriced, then sell it back to the pool.</li>
          <li>Press j and k to move through the feed, b to save, t to trade, and ? for the rest.</li>
        </ul>
        <button
          type="button"
          className="btn-primary mt-4 h-10 px-4"
          data-testid="welcome-dismiss"
          onClick={() => {
            localStorage.setItem("tpg-welcomed", "1");
            setOpen(false);
          }}
        >
          Start trading
        </button>
      </div>
    </div>
  );
}
