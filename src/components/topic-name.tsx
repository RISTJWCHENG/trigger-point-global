"use client";

import { topicBlurbKey, topicCopyKey } from "@/lib/i18n";
import { useI18n } from "./lang";

export function TopicName({ id }: { id: string }) {
  const { t } = useI18n();
  return <>{t(topicCopyKey(id))}</>;
}

export function TopicBlurb({ id }: { id: string }) {
  const { t } = useI18n();
  return <>{t(topicBlurbKey(id))}</>;
}

export function TopicsHeading() {
  const { t } = useI18n();
  return (
    <>
      <h1 className="text-2xl font-medium tracking-tight">{t("topics")}</h1>
      <p className="mt-1 text-sm text-secondary">{t("topicsLead")}</p>
    </>
  );
}

export function TopicSelect({ value }: { value: string }) {
  const { t } = useI18n();
  const topics = [
    ["all", "topicAll"],
    ["geopolitics", "topicGeopolitics"],
    ["economics", "topicEconomics"],
    ["ai", "topicAi"],
    ["tech", "topicTech"],
    ["crypto", "topicCrypto"],
    ["politics", "topicPolitics"],
    ["science", "topicScience"],
    ["sports", "topicSports"],
    ["culture", "topicCulture"],
  ] as const;
  return (
    <label className="block text-sm text-secondary">
      {t("topics")}
      <select name="topic" defaultValue={value} className="field mt-1" aria-label={t("topics")} data-testid="search-topic">
        {topics.map(([id, key]) => (
          <option key={id} value={id}>
            {t(key)}
          </option>
        ))}
      </select>
    </label>
  );
}
