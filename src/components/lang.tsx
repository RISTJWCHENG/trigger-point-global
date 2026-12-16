"use client";

import { createContext, useContext, useEffect } from "react";
import { saveAccountPref } from "@/lib/client";
import { copy, type CopyKey, type Lang } from "@/lib/i18n";

const LangContext = createContext<{ lang: Lang; t: (key: CopyKey) => string }>({
  lang: "en",
  t: (key) => copy.en[key],
});

export function useI18n() {
  return useContext(LangContext);
}

export function LangProvider({ children, accountLang, signedIn = false }: { children: React.ReactNode; accountLang?: string; signedIn?: boolean }) {
  useEffect(() => {
    document.documentElement.lang = "en";
    document.documentElement.dataset.lang = "en";
    localStorage.removeItem("tpg-lang");
    if (signedIn && accountLang && accountLang !== "en") saveAccountPref({ lang: "en" });
  }, [accountLang, signedIn]);
  return <LangContext.Provider value={{ lang: "en", t: (key) => copy.en[key] }}>{children}</LangContext.Provider>;
}
