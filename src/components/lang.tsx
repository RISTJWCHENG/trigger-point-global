"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { saveAccountPref } from "@/lib/client";
import { copy, type CopyKey, type Lang } from "@/lib/i18n";

const LangContext = createContext<{ lang: Lang; t: (key: CopyKey) => string; setLang: (lang: Lang) => void }>({
  lang: "en",
  t: (key) => copy.en[key],
  setLang: () => {},
});

export function useI18n() {
  return useContext(LangContext);
}

export function LangProvider({ children, accountLang, signedIn = false }: { children: React.ReactNode; accountLang?: string; signedIn?: boolean }) {
  const [lang, setLangState] = useState<Lang>("en");
  useEffect(() => {
    const fromAccount = accountLang === "zh" || accountLang === "en" ? accountLang : null;
    const stored = fromAccount ?? document.documentElement.dataset.lang;
    const next: Lang = stored === "zh" ? "zh" : "en";
    document.documentElement.lang = next === "zh" ? "zh-Hans" : "en";
    document.documentElement.dataset.lang = next;
    if (fromAccount) localStorage.setItem("tpg-lang", next);
    setLangState(next);
  }, [accountLang]);
  function setLang(next: Lang) {
    document.documentElement.lang = next === "zh" ? "zh-Hans" : "en";
    document.documentElement.dataset.lang = next;
    localStorage.setItem("tpg-lang", next);
    setLangState(next);
    if (signedIn) saveAccountPref({ lang: next });
  }
  return <LangContext.Provider value={{ lang, t: (key) => copy[lang][key], setLang }}>{children}</LangContext.Provider>;
}

export function LangSwitch() {
  const { lang, setLang } = useI18n();
  return (
    <div className="mt-2 flex rounded-lg bg-pill p-0.5 text-[11px] font-medium" data-testid="lang-switch" role="group" aria-label="Language">
      <button type="button" data-testid="lang-en" aria-pressed={lang === "en"} className={lang === "en" ? "flex-1 rounded-md bg-card px-2 py-1 text-ink shadow-card" : "flex-1 rounded-md px-2 py-1 text-secondary"} onClick={() => setLang("en")}>
        EN
      </button>
      <button type="button" data-testid="lang-zh" aria-pressed={lang === "zh"} className={lang === "zh" ? "flex-1 rounded-md bg-card px-2 py-1 text-ink shadow-card" : "flex-1 rounded-md px-2 py-1 text-secondary"} onClick={() => setLang("zh")}>
        中文
      </button>
    </div>
  );
}
