"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { LangSwitch } from "./lang";
import { ThemeSwitch, useToast } from "./shell";
import { postJson } from "@/lib/client";

const COLORS = ["#5c6b4a", "#676be0", "#8a6a4b", "#4b6d78", "#7a4e5a", "#3d4a3a"];

export function SettingsForm({
  prefs,
}: {
  prefs: {
    name: string;
    bio: string;
    avatarColor: string;
    notifyTrades: boolean;
    notifyMoves: boolean;
    notifyResolutions: boolean;
    notifySocial: boolean;
  };
}) {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState(prefs.name);
  const [bio, setBio] = useState(prefs.bio);
  const [avatarColor, setAvatarColor] = useState(prefs.avatarColor);
  const [notifyTrades, setNotifyTrades] = useState(prefs.notifyTrades);
  const [notifyMoves, setNotifyMoves] = useState(prefs.notifyMoves);
  const [notifyResolutions, setNotifyResolutions] = useState(prefs.notifyResolutions);
  const [notifySocial, setNotifySocial] = useState(prefs.notifySocial);
  const [pending, setPending] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      await postJson("/api/settings", { name, bio, avatarColor, notifyTrades, notifyMoves, notifyResolutions, notifySocial });
      toast("Settings saved");
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not save settings");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="mt-5 space-y-5">
      <section className="surface p-4">
        <h2 className="text-sm font-medium text-ink">Profile</h2>
        <label className="mt-3 block text-sm text-secondary">
          Display name
          <input value={name} onChange={(event) => setName(event.target.value)} className="field mt-1" data-testid="settings-name" />
        </label>
        <label className="mt-3 block text-sm text-secondary">
          Bio
          <textarea value={bio} onChange={(event) => setBio(event.target.value)} className="field mt-1 min-h-24" data-testid="settings-bio" />
        </label>
        <div className="mt-3">
          <p className="text-sm text-secondary">Avatar color</p>
          <div className="mt-2 flex gap-2" role="radiogroup" aria-label="Avatar color">
            {COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={color}
                aria-checked={avatarColor === color}
                role="radio"
                onClick={() => setAvatarColor(color)}
                className="h-7 w-7 rounded-full"
                style={{ background: color, outline: avatarColor === color ? "2px solid var(--ink)" : "none", outlineOffset: 2 }}
              />
            ))}
          </div>
        </div>
      </section>
      <section className="surface p-4">
        <h2 className="text-sm font-medium text-ink">Language and theme</h2>
        <p className="mt-1 text-sm text-secondary">Stored on this browser.</p>
        <div className="mt-3 max-w-xs">
          <LangSwitch />
          <ThemeSwitch signedIn />
        </div>
      </section>
      <section className="surface p-4">
        <h2 className="text-sm font-medium text-ink">Notifications</h2>
        <div className="mt-3 space-y-2 text-sm text-secondary">
          <Toggle label="Trades" checked={notifyTrades} onChange={setNotifyTrades} testId="pref-trades" />
          <Toggle label="Moves and probability alerts" checked={notifyMoves} onChange={setNotifyMoves} testId="pref-moves" />
          <Toggle label="Resolutions" checked={notifyResolutions} onChange={setNotifyResolutions} testId="pref-resolutions" />
          <Toggle label="Replies, tips, and bonuses" checked={notifySocial} onChange={setNotifySocial} testId="pref-social" />
        </div>
      </section>
      <button type="submit" disabled={pending} className="btn-primary h-11 px-6" data-testid="settings-save">
        {pending ? "Saving" : "Save"}
      </button>
    </form>
  );
}

function Toggle({ label, checked, onChange, testId }: { label: string; checked: boolean; onChange: (value: boolean) => void; testId: string }) {
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={checked} data-testid={testId} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}
