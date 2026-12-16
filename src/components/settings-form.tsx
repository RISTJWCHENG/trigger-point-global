"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LangSwitch, useI18n } from "./lang";
import { ThemeSwitch, useToast } from "./shell";
import { postJson } from "@/lib/client";

const COLORS = ["#5c6b4a", "#676be0", "#8a6a4b", "#4b6d78", "#7a4e5a", "#3d4a3a"];

export function SettingsForm({
  prefs,
  apiKey,
}: {
  apiKey: string | null;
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
  const { t } = useI18n();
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
      toast(t("settingsSaved"));
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not save settings");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
    <form onSubmit={(event) => void save(event)} className="mt-5 space-y-5">
      <section className="surface p-4">
        <h2 className="text-sm font-medium text-ink">{t("profile")}</h2>
        <label className="mt-3 block text-sm text-secondary">
          {t("displayName")}
          <input value={name} onChange={(event) => setName(event.target.value)} className="field mt-1" data-testid="settings-name" />
        </label>
        <label className="mt-3 block text-sm text-secondary">
          {t("bio")}
          <textarea value={bio} onChange={(event) => setBio(event.target.value)} className="field mt-1 min-h-24" data-testid="settings-bio" />
        </label>
        <div className="mt-3">
          <p className="text-sm text-secondary">{t("avatarColor")}</p>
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
        <h2 className="text-sm font-medium text-ink">{t("languageTheme")}</h2>
        <p className="mt-1 text-sm text-secondary">{t("themeNote")}</p>
        <div className="mt-3 max-w-xs">
          <LangSwitch />
          <ThemeSwitch signedIn />
        </div>
      </section>
      <section className="surface p-4">
        <h2 className="text-sm font-medium text-ink">{t("notifications")}</h2>
        <div className="mt-3 space-y-2 text-sm text-secondary">
          <Toggle label={t("notifyTrades")} checked={notifyTrades} onChange={setNotifyTrades} testId="pref-trades" />
          <Toggle label={t("notifyMoves")} checked={notifyMoves} onChange={setNotifyMoves} testId="pref-moves" />
          <Toggle label={t("notifyResolutions")} checked={notifyResolutions} onChange={setNotifyResolutions} testId="pref-resolutions" />
          <Toggle label={t("notifyOther")} checked={notifySocial} onChange={setNotifySocial} testId="pref-social" />
        </div>
      </section>
      <button type="submit" disabled={pending} className="btn-primary h-11 px-6" data-testid="settings-save">
        {pending ? t("adding") : t("saveName")}
      </button>
    </form>
    <ApiKeyPanel initial={apiKey} />
  </>
  );
}

function ApiKeyPanel({ initial }: { initial: string | null }) {
  const toast = useToast();
  const { t } = useI18n();
  const [key, setKey] = useState<string | null>(initial);
  useEffect(() => {
    if (initial) return;
    void fetch("/api/settings/api-key")
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { apiKey?: string | null } | null) => {
        if (body?.apiKey) setKey(body.apiKey);
      })
      .catch(() => undefined);
  }, [initial]);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function run(action: "rotate" | "revoke") {
    setPending(true);
    try {
      const result = await postJson<{ apiKey: string | null }>("/api/settings/api-key", { action });
      setKey(result.apiKey);
      setRevealed(action === "rotate" ? result.apiKey : null);
      toast(action === "rotate" ? t("newApiKey") : t("keyRevoked"));
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not update the key");
    } finally {
      setPending(false);
    }
  }
  const tail = !key ? t("noKeyYet") : key.includes("…") ? key : `${key.slice(0, 8)}…${key.slice(-4)}`;
  return (
    <section className="surface mt-5 p-4" data-testid="api-key-panel">
      <h2 className="text-sm font-medium text-ink">{t("readApiKey")}</h2>
      <p className="mt-1 text-sm text-secondary">{t("apiKeyHelp")}</p>
      <p className="num mt-3 text-sm text-ink" data-testid="api-key-tail">{revealed ?? tail}</p>
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn h-9 border border-line bg-card px-3 text-sm text-ink" data-testid="api-key-rotate" disabled={pending} onClick={() => void run("rotate")}>
          {key ? t("rotateKey") : t("createKey")}
        </button>
        {key && (
          <button type="button" className="btn h-9 border border-line bg-card px-3 text-sm text-ink" data-testid="api-key-revoke" disabled={pending} onClick={() => void run("revoke")}>
            {t("revoke")}
          </button>
        )}
      </div>
    </section>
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
