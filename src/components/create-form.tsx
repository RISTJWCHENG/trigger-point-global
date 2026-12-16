"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "./lang";
import { MIN_ANTE, TOPICS } from "@/lib/constants";
import { topicCopyKey } from "@/lib/i18n";
import { postJson } from "@/lib/client";
import { cn, formatTp } from "@/lib/format";
import { dateBuckets, valueBuckets } from "@/lib/desk";

function localInput(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CreateForm({ balance }: { balance: number }) {
  const router = useRouter();
  const { t } = useI18n();
  const [type, setType] = useState<"BINARY" | "MULTIPLE" | "POLL" | "NUMERIC">("BINARY");
  const [edges, setEdges] = useState("2, 2.5, 3");
  const [dates, setDates] = useState(false);
  const [question, setQuestion] = useState("");
  const [description, setDescription] = useState("");
  const [topic, setTopic] = useState("economics");
  const [closeAt, setCloseAt] = useState(() => localInput(new Date(Date.now() + 30 * 86_400_000)));
  const [ante, setAnte] = useState("100");
  const [probability, setProbability] = useState(50);
  const [answers, setAnswers] = useState(["", ""]);
  const [customOdds, setCustomOdds] = useState(false);
  const [odds, setOdds] = useState(["50", "50"]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const [creatorBlocked, setCreatorBlocked] = useState(false);
  const [preview, setPreview] = useState(false);
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const [allowDuplicate, setAllowDuplicate] = useState(false);

  const oddsSum = useMemo(() => odds.reduce((sum, value) => sum + (Number(value) || 0), 0), [odds]);

  useEffect(() => {
    const title = question.trim();
    if (title.length < 10) {
      setDuplicate(null);
      return;
    }
    const handle = window.setTimeout(() => {
      void fetch(`/api/search?q=${encodeURIComponent(title)}`)
        .then((response) => response.json())
        .then((data: { markets?: { question: string }[] }) => {
          const hit = (data.markets ?? []).find((market) => market.question.trim().toLowerCase() === title.toLowerCase());
          setDuplicate(hit?.question ?? null);
        })
        .catch(() => setDuplicate(null));
    }, 250);
    return () => window.clearTimeout(handle);
  }, [question]);

  function applyTemplate(id: "binary" | "choice" | "numeric") {
    setPreview(false);
    if (id === "binary") {
      setType("BINARY");
      setQuestion(t("tplBinaryQ"));
      setDescription(t("tplBinaryD"));
      setProbability(50);
    } else if (id === "choice") {
      setType("MULTIPLE");
      setQuestion(t("tplChoiceQ"));
      setDescription(t("tplChoiceD"));
      setAnswers([t("firstOutcome"), t("secondOutcome"), t("neither")]);
      setOdds(["34", "33", "33"]);
    } else {
      setType("NUMERIC");
      setQuestion(t("tplNumQ"));
      setDescription(t("tplNumD"));
      setEdges("2, 2.5, 3");
      setDates(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        question,
        description,
        type,
        topic,
        closeAt: new Date(closeAt).toISOString(),
        ante: type === "POLL" ? 0 : Number(ante),
        creatorBlocked: type !== "POLL" && creatorBlocked,
        allowDuplicate,
      };
      if (type === "BINARY") payload.probability = probability / 100;
      else if (type === "NUMERIC") {
        const labels = dates ? dateBuckets(edges.split(",")) : valueBuckets(edges.split(",").map((edge) => Number(edge.trim())));
        payload.answers = labels.map((text) => ({ text }));
      } else {
        payload.answers = answers.map((text, index) => ({
          text,
          probability: customOdds ? Number(odds[index] || 0) : undefined,
        }));
      }
      const result = await postJson<{ slug: string }>("/api/markets", payload);
      router.push(`/market/${result.slug}`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("couldNotCreate"));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="surface p-5 sm:p-6">
      <div className="flex flex-wrap gap-2 text-sm">
        {(
          [
            ["binary", t("binaryTemplate")],
            ["choice", t("choiceTemplate")],
            ["numeric", t("numericTemplate")],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" onClick={() => applyTemplate(id)} className="rounded-full bg-pill px-3 py-1 text-secondary hover:text-ink" data-testid={`template-${id}`}>
            {label}
          </button>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-pill p-1 text-sm sm:grid-cols-4">
        {(
          [
            ["BINARY", t("binary")],
            ["MULTIPLE", t("multiple")],
            ["NUMERIC", t("numeric")],
            ["POLL", t("poll")],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setType(id)}
            className={cn("rounded-md py-2", type === id ? "bg-card font-medium text-ink shadow-card" : "text-secondary")}
          >
            {label}
          </button>
        ))}
      </div>

      <label className="mt-5 block text-sm text-secondary">
        {t("question")}
        <input
          required
          data-testid="create-question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder={t("questionPh")}
          className="field mt-1"
        />
      </label>
      {duplicate && (
        <p className="mt-2 text-sm text-no" data-testid="duplicate-warning">
          {t("duplicateAsks").replace("{q}", duplicate)}
          <label className="mt-1 flex items-center gap-2 text-secondary">
            <input type="checkbox" checked={allowDuplicate} onChange={(event) => setAllowDuplicate(event.target.checked)} />
            {t("publishDuplicate")}
          </label>
        </p>
      )}
      <label className="mt-4 block text-sm text-secondary">
        {t("criteria")}
        <textarea
          required
          data-testid="create-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder={t("criteriaPh")}
          className="field mt-1 min-h-32"
        />
      </label>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block text-sm text-secondary">
          {t("topics")}
          <select value={topic} onChange={(event) => setTopic(event.target.value)} className="field mt-1" data-testid="create-topic">
            {TOPICS.filter((item) => item.id !== "all").map((item) => (
              <option key={item.id} value={item.id}>
                {t(topicCopyKey(item.id))}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm text-secondary">
          {t("closeDate")}
          <input
            required
            type="datetime-local"
            value={closeAt}
            onChange={(event) => setCloseAt(event.target.value)}
            className="field mt-1"
            data-testid="create-close"
          />
        </label>
      </div>

      {type === "NUMERIC" ? (
        <div className="mt-4">
          <label className="block text-sm text-secondary">
            {dates ? t("dateEdges") : t("valueEdges")}
            <input data-testid="create-edges" value={edges} onChange={(event) => setEdges(event.target.value)} className="field mt-1" placeholder={dates ? "2027-03-01, 2027-06-01" : "2, 2.5, 3"} />
          </label>
          <label className="mt-3 flex items-center gap-2 text-sm text-secondary">
            <input type="checkbox" checked={dates} onChange={(event) => { setDates(event.target.checked); setEdges(event.target.checked ? "2027-03-01, 2027-06-01" : "2, 2.5, 3"); }} />
            {t("edgesAreDates")}
          </label>
          <p className="mt-2 text-xs text-muted">{t("edgeHelp")}</p>
        </div>
      ) : type === "POLL" ? (
        <p className="mt-4 text-sm text-secondary">{t("pollsFree")}</p>
      ) : type === "BINARY" ? (
        <label className="mt-4 block text-sm text-secondary">
          {t("openingProb")} · <span className="num text-ink">{probability}%</span>
          <input
            type="range"
            min={1}
            max={99}
            value={probability}
            onChange={(event) => setProbability(Number(event.target.value))}
            className="mt-2 w-full"
            data-testid="create-probability"
          />
        </label>
      ) : (
        <div className="mt-4">
          <div className="flex items-center justify-between text-sm text-secondary">
            {t("answers")}
            <button
              type="button"
              className="text-ink"
              onClick={() => {
                setAnswers((current) => [...current, ""]);
                setOdds((current) => [...current, ""]);
              }}
            >
              {t("addAnswer")}
            </button>
          </div>
          <div className="mt-2 space-y-2">
            {answers.map((answer, index) => (
              <div key={index} className="flex gap-2">
                <input
                  value={answer}
                  onChange={(event) => setAnswers((current) => current.map((item, itemIndex) => (itemIndex === index ? event.target.value : item)))}
                  placeholder={t("answerN").replace("{n}", String(index + 1))}
                  className="field"
                  data-testid={`create-answer-${index}`}
                />
                {customOdds && (
                  <input
                    value={odds[index] ?? ""}
                    onChange={(event) => setOdds((current) => current.map((item, itemIndex) => (itemIndex === index ? event.target.value : item)))}
                    inputMode="decimal"
                    className="field num w-20"
                    aria-label={`Starting percent for answer ${index + 1}`}
                  />
                )}
                {answers.length > 2 && (
                  <button
                    type="button"
                    className="text-xs text-secondary"
                    onClick={() => {
                      setAnswers((current) => current.filter((_, itemIndex) => itemIndex !== index));
                      setOdds((current) => current.filter((_, itemIndex) => itemIndex !== index));
                    }}
                  >
                    {t("remove")}
                  </button>
                )}
              </div>
            ))}
          </div>
          {type === "MULTIPLE" && (
          <label className="mt-3 flex items-center gap-2 text-sm text-secondary">
            <input type="checkbox" checked={customOdds} onChange={(event) => setCustomOdds(event.target.checked)} />
            {t("setOdds")}
          </label>
          )}
          {customOdds && <p className="mt-1 text-xs text-muted">{t("oddsSum").replace("{n}", String(oddsSum || 0))}</p>}
        </div>
      )}

      {type !== "POLL" && (
      <label className="mt-4 block text-sm text-secondary">
        {t("anteLabel")}
        <span className="mt-0.5 block text-xs text-muted">
          {t("anteMin").replace("{n}", String(MIN_ANTE)).replace("{bal}", formatTp(balance))}
        </span>
        <input
          data-testid="create-ante"
          value={ante}
          onChange={(event) => setAnte(event.target.value)}
          inputMode="decimal"
          className="field num mt-1 max-w-[180px]"
        />
      </label>
      )}

      {type !== "POLL" && (
        <label className="mt-4 flex items-start gap-2 text-sm text-secondary">
          <input type="checkbox" className="mt-1" checked={creatorBlocked} onChange={(event) => setCreatorBlocked(event.target.checked)} data-testid="create-block" />
          <span>
            {t("blockSelf")}
            <span className="mt-0.5 block text-xs text-muted">{t("blockHelp")}</span>
          </span>
        </label>
      )}

      {preview && (
        <div className="surface mt-5 p-4" data-testid="create-preview">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{t("preview")} · {type}</p>
          <h2 className="mt-2 text-lg font-medium text-ink">{question || t("untitled")}</h2>
          <p className="mt-2 text-sm leading-relaxed text-secondary">{description || t("criteriaHere")}</p>
          <p className="mt-2 text-xs text-muted">
            {t(topicCopyKey(topic))} · {t("closes")} {closeAt.replace("T", " ")}
            {type !== "POLL" ? ` · ${ante || "0"} TP` : ""}
          </p>
        </div>
      )}

      {error && <p className="mt-4 text-sm text-no" role="alert">{error}</p>}
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" onClick={() => setPreview((value) => !value)} className="btn h-11 border border-line bg-card px-4 text-ink hover:bg-pill" data-testid="create-preview-toggle">
          {preview ? t("hidePreview") : t("preview")}
        </button>
        <button type="submit" disabled={pending || (Boolean(duplicate) && !allowDuplicate)} data-testid="create-submit" className="btn-primary h-11 w-full sm:w-auto sm:px-8">
          {pending ? t("creating") : t("publish")}
        </button>
      </div>
    </form>
  );
}
