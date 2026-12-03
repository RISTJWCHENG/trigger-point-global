"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { copy, type CopyKey, type Lang } from "@/lib/i18n";

const LangContext = createContext<{ lang: Lang; t: (key: CopyKey) => string; setLang: (lang: Lang) => void }>({
  lang: "en",
  t: (key) => copy.en[key],
  setLang: () => {},
});

export function useI18n() {
  return useContext(LangContext);
}

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  useEffect(() => {
    const stored = document.documentElement.dataset.lang;
    if (stored === "zh" || stored === "en") setLangState(stored);
  }, []);
  function setLang(next: Lang) {
    document.documentElement.lang = next === "zh" ? "zh-Hans" : "en";
    document.documentElement.dataset.lang = next;
    localStorage.setItem("tpg-lang", next);
    setLangState(next);
  }
  return <LangContext.Provider value={{ lang, t: (key) => copy[lang][key], setLang }}>{children}</LangContext.Provider>;
}

export function LangSwitch() {
  const { lang, setLang } = useI18n();
  return (
    <div className="flex items-center gap-1 text-[11px] font-medium tracking-[0.08em]" data-testid="lang-switch">
      <button type="button" data-testid="lang-en" aria-pressed={lang === "en"} className={lang === "en" ? "text-ink" : "text-muted"} onClick={() => setLang("en")}>
        EN
      </button>
      <span className="text-line">/</span>
      <button type="button" data-testid="lang-zh" aria-pressed={lang === "zh"} className={lang === "zh" ? "text-ink" : "text-muted"} onClick={() => setLang("zh")}>
        中文
      </button>
    </div>
  );
}
