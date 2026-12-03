"use client";

import Link from "next/link";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center" role="alert">
      <h1 className="text-2xl font-medium">Something went wrong</h1>
      <p className="mt-2 text-sm text-secondary">The desk hit an unexpected error. Try the page again, or go back to the markets.</p>
      <div className="mt-5 flex justify-center gap-2">
        <button type="button" onClick={reset} className="btn-primary">
          Try again
        </button>
        <Link href="/?fy=0" className="btn border border-line bg-card text-ink hover:bg-pill">
          Markets
        </Link>
      </div>
    </div>
  );
}
