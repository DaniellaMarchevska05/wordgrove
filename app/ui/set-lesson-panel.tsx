"use client";
import { message, type MessageValue } from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

import { createSet } from "./quick-add";
import { profileKey, useProfileApi } from "./profile-context";
import { useEffect, useRef, useState } from "react";
import type { readSet } from "@/lib/set-store";
import type { FrozenDefinition, ManualDefinition } from "@/lib/definitions";
import type { SetAnswer, SetReceipt } from "@/lib/set-types";
import { type PanelProps } from "./types";
import Pippa from "./pippa";
import LegacyLesson from "./lesson-panel";
import { useBrowserVoice } from "./browser-speech";
type SetView = ReturnType<typeof readSet>;
type BatchPayload = {
  lessonId: string;
  stageId: string;
  rows: { itemId: string; answer: { kind: "text"; text: string } }[];
};
type Payload = {
  lessonId: string;
  stageId: string;
  itemId: string;
  answer: SetAnswer;
};
export default function SetLessonPanel(props: PanelProps) {
  const { t, present, date, number, language, inLanguage } = useI18n();

  const api = useProfileApi();
  const { state, go } = props,
    pair = state.preferences;
  const words = state.words.filter(
    (w) => w.learning === pair.learning && w.native === pair.native,
  );
  const [handoff] = useState<{ wordIds: string[]; name: string } | null>(() => {
    try {
      const value = JSON.parse(
        sessionStorage.getItem(
          `wordgrove-lesson-selection:${state.profile.id}`,
        ) || "null",
      );
      if (
        value?.profileId === state.profile.id &&
        Array.isArray(value.wordIds) &&
        value.wordIds.length >= 1 &&
        value.wordIds.length <= 20 &&
        new Set(value.wordIds).size === value.wordIds.length &&
        value.wordIds.every(
          (id: unknown) =>
            typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id),
        ) &&
        typeof value.name === "string" &&
        value.name.length <= 80
      )
        return { wordIds: value.wordIds, name: value.name };
    } catch {}
    return null;
  });
  useEffect(() => {
    sessionStorage.removeItem(`wordgrove-lesson-selection:${state.profile.id}`);
  }, []);
  const [selected, setSelected] = useState<string[]>(
      () => handoff?.wordIds ?? words.slice(0, 10).map((w) => w.id),
    ),
    [name, setName] = useState(handoff?.name ?? ""),
    [nameOpen, setNameOpen] = useState(Boolean(handoff?.name)),
    [mode, setMode] = useState<"free" | "live">(
      state.liveConfigured ? "live" : "free",
    );
  // A named-set handoff is an explicit frozen option bank, not a library filter.
  // Keep its original options even when the learner deselects an item.
  const handoffMissing = !!handoff?.wordIds.some(
    (id) => !words.some((word) => word.id === id),
  );
  const selectionWords = handoff
    ? handoff.wordIds.map(
        (id) =>
          words.find((word) => word.id === id) ?? {
            id,
            term: "Word no longer available",
            translation: "",
            unavailable: true,
          },
      )
    : words;
  const [definitionPreview, setDefinitionPreview] = useState<
      FrozenDefinition[]
    >([]),
    [manual, setManual] = useState<Record<string, string>>({}),
    [definitionsLoading, setDefinitionsLoading] = useState(true),
    [definitionsError, setDefinitionsError] = useState<MessageValue>("");
  const [definitionRetry, setDefinitionRetry] = useState(0);
  const [batchRetrying, setBatchRetrying] = useState(false);
  const batchRetry = useRef<BatchPayload | null>(null);
  const [lesson, setLesson] = useState<SetView | null>(null),
    [open, setOpen] = useState(false),
    [loading, setLoading] = useState(true),
    [legacy, setLegacy] = useState(false),
    [hasLegacy, setHasLegacy] = useState(false);
  const [savedError, setSavedError] = useState<MessageValue>(""),
    [savedRetry, setSavedRetry] = useState(0);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<MessageValue>(""),
    [source, setSource] = useState<string | null>(null),
    [drafts, setDrafts] = useState<Record<string, string>>({}),
    [reflection, setReflection] = useState(""),
    [last, setLast] = useState<SetReceipt | null>(null),
    [retrying, setRetrying] = useState(false);
  const pending = useRef(false),
    request = useRef<string | null>(null),
    retry = useRef<Payload | null>(null),
    advanceRetry = useRef<{
      lessonId: string;
      stageId: string;
      answer: SetAnswer;
    } | null>(null),
    held = useRef(new Set<string>()),
    primary = useRef<HTMLButtonElement>(null),
    wordRefs = useRef(new Map<string, HTMLButtonElement | HTMLInputElement>()),
    firstMeaning = useRef<HTMLButtonElement>(null),
    keyboardMode = useRef(false),
    focusIntent = useRef<"meaning" | "next" | "retry" | null>(null);
  const voice = useBrowserVoice(pair.learning),
    stage = lesson?.stage;
  useEffect(() => {
    let active = true;
    setDefinitionsLoading(true);
    setDefinitionsError("");
    setDefinitionPreview([]);
    if (!selected.length) {
      setDefinitionsLoading(false);
      return;
    }
    api<FrozenDefinition[]>("set-definitions", { wordIds: selected })
      .then((d) => {
        if (active) setDefinitionPreview(d);
      })
      .catch((e) => {
        if (active) setDefinitionsError(e);
      })
      .finally(() => {
        if (active) setDefinitionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selected, pair.learning, pair.native, definitionRetry]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setSavedError("");
    Promise.all([api<SetView | null>("set-lesson"), api<unknown>("lesson")])
      .then(([set, old]) => {
        if (active) {
          setLesson(set);
          setHasLegacy(!!old);
        }
      })
      .catch((e) => {
        if (active) setSavedError(e);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [savedRetry]);
  useEffect(() => {
    focusIntent.current = null;
    setSource(null);
    const storageKey =
      lesson && stage ? `wordgrove-worksheet:${lesson.id}:${stage.id}` : null;
    let restored: Record<string, string> = {};
    batchRetry.current = null;
    setBatchRetrying(false);
    if (storageKey && stage?.kind === "gap")
      try {
        const raw = JSON.parse(localStorage.getItem(storageKey) || "{}");
        for (const i of stage.items)
          if (
            typeof raw.drafts?.[i.id] === "string" &&
            raw.drafts[i.id].length <= 300
          )
            restored[i.id] = raw.drafts[i.id];
        const rows = raw.pending?.rows;
        if (
          raw.pending?.lessonId === lesson!.id &&
          raw.pending?.stageId === stage.id &&
          Array.isArray(rows) &&
          rows.length === stage.items.length &&
          rows.every(
            (
              r: { itemId: string; answer: { kind: string; text: string } },
              n: number,
            ) =>
              r.itemId === stage.items[n].id &&
              r.answer?.kind === "text" &&
              typeof r.answer.text === "string" &&
              r.answer.text.length > 0 &&
              r.answer.text.length <= 300,
          )
        ) {
          const allSaved = rows.every((r: { itemId: string }) =>
            lesson!.receipts.some((x) => x.itemId === r.itemId),
          );
          const differs = rows.some(
            (r: { itemId: string; answer: SetAnswer }) =>
              lesson!.receipts.some(
                (x) =>
                  x.itemId === r.itemId &&
                  JSON.stringify(x.answer) !== JSON.stringify(r.answer),
              ),
          );
          if (!allSaved) {
            batchRetry.current = raw.pending;
            setBatchRetrying(true);
          } else {
            localStorage.removeItem(storageKey);
            if (differs)
              setError(
                message("lesson.anotherSubmissionWasAlreadySavedYourChanges"),
              );
          }
        }
      } catch {
        /* Drafts are untrusted optional local state. */
      }
    setDrafts(restored);
    setLast(null);
    setReflection("");
    retry.current = null;
    advanceRetry.current = null;
    setRetrying(false);
    voice.stop();
  }, [stage?.id]);
  useEffect(() => {
    const up = (e: KeyboardEvent) => held.current.delete(e.key),
      clear = () => held.current.clear();
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, []);
  useEffect(() => {
    if (busy || !focusIntent.current) return;
    const intent = focusIntent.current;
    focusIntent.current = null;
    if (intent === "meaning") firstMeaning.current?.focus();
    else if (intent === "retry")
      primary.current?.focus({ preventScroll: !keyboardMode.current });
    else {
      const item = stage?.items.find(
        (i) => !lesson?.receipts.some((r) => r.itemId === i.id),
      );
      if (item) wordRefs.current.get(item.id)?.focus();
      else primary.current?.focus();
    }
  }, [
    busy,
    source,
    last?.itemId,
    retrying,
    stage?.id,
    lesson?.receipts.length,
  ]);
  const key = (e: React.KeyboardEvent) => {
    if (["Enter", " "].includes(e.key)) {
      keyboardMode.current = true;
      if (e.repeat || e.nativeEvent.isComposing || held.current.has(e.key))
        e.preventDefault();
      else held.current.add(e.key);
    }
  };
  const locked = busy || retrying || batchRetrying;
  const saved = (id: string) => lesson?.receipts.find((r) => r.itemId === id);
  async function start() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    request.current ??= crypto.randomUUID();
    try {
      setLesson(
        await api<SetView>("set-start", {
          requestId: request.current,
          mode,
          wordIds: selected,
          name,
          manualDefinitions: definitionPreview
            .filter((d) => !d.definition)
            .filter((d) => manual[d.wordId]?.trim())
            .map(
              (d) =>
                ({
                  wordId: d.wordId,
                  generation: d.generation,
                  revision: d.revision,
                  definition: manual[d.wordId].trim(),
                }) satisfies ManualDefinition,
            ),
        }),
      );
      setOpen(true);
    } catch (e) {
      setError(e as Error);
      const active = await api<SetView | null>("set-lesson").catch(() => null);
      if (active) {
        setLesson(active);
        setOpen(false);
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function control(action: "resume" | "pause" | "abandon" | "read") {
    if (!lesson || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<SetView>("set-state", {
        lessonId: lesson.id,
        action,
      });
      setLesson(action === "abandon" ? null : result);
      if (action === "abandon") {
        setOpen(false);
        request.current = null;
        retry.current = null;
        setRetrying(false);
      } else if (action === "resume") setOpen(true);
    } catch (e) {
      setError(e as Error);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function prepare() {
    if (!lesson || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      setLesson(await api<SetView>("set-prepare", { lessonId: lesson.id }));
      setOpen(true);
    } catch (e) {
      setError(e as Error);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function accept(result: SetReceipt) {
    if (keyboardMode.current) focusIntent.current = "next";
    setLesson((old) =>
      old
        ? {
            ...old,
            receipts: [
              ...old.receipts.filter((r) => r.itemId !== result.itemId),
              result,
            ],
          }
        : old,
    );
    setLast(result);
    setSource(null);
    retry.current = null;
    setRetrying(false);
  }
  async function submit(itemId: string, answer: SetAnswer) {
    if (!lesson || !stage || pending.current || advanceRetry.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setLast(null);
    const payload = retry.current ?? {
      lessonId: lesson.id,
      stageId: stage.id,
      itemId,
      answer,
    };
    retry.current = payload;
    try {
      accept(await api<SetReceipt>("set-item", payload));
    } catch (e) {
      try {
        const view = await api<SetView>(`set-lesson?id=${lesson.id}`),
          receipt = view.receipts.find((r) => r.itemId === payload.itemId);
        if (receipt) {
          setLesson(view);
          accept(receipt);
        } else {
          setError(e as Error);
          focusIntent.current = "retry";
          setRetrying(true);
        }
      } catch {
        setError(e as Error);
        focusIntent.current = "retry";
        setRetrying(true);
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function storeWorksheet(
    values: Record<string, string>,
    payload: BatchPayload | null = batchRetry.current,
  ) {
    if (!lesson || !stage) return;
    try {
      localStorage.setItem(
        `wordgrove-worksheet:${lesson.id}:${stage.id}`,
        JSON.stringify({ drafts: values, pending: payload }),
      );
    } catch {
      /* Optional draft persistence may be unavailable. */
    }
  }
  function acceptWorksheet(receipts: SetReceipt[], payload: BatchPayload) {
    setLesson((old) =>
      old
        ? {
            ...old,
            receipts: [
              ...old.receipts.filter(
                (r) => !payload.rows.some((x) => x.itemId === r.itemId),
              ),
              ...receipts,
            ],
          }
        : old,
    );
    setLast({
      itemId: `${payload.stageId}:worksheet`,
      answer: { kind: "ack" },
      correct: receipts.every((r) => r.correct === true),
      assisted: true,
      created: Math.max(...receipts.map((r) => r.created)),
    });
    batchRetry.current = null;
    setBatchRetrying(false);
    storeWorksheet({}, null);
    focusIntent.current = "retry";
  }
  async function checkWorksheet() {
    if (!lesson || !stage || stage.kind !== "gap" || pending.current) return;
    const payload = batchRetry.current ?? {
      lessonId: lesson.id,
      stageId: stage.id,
      rows: stage.items.map((i) => ({
        itemId: i.id,
        answer: {
          kind: "text" as const,
          text:
            saved(i.id)?.answer.kind === "text"
              ? (saved(i.id)!.answer as { text: string }).text
              : (drafts[i.id] || "").trim(),
        },
      })),
    };
    if (payload.rows.some((r) => !r.answer.text)) return;
    batchRetry.current = payload;
    storeWorksheet(drafts, payload);
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      acceptWorksheet(
        await api<SetReceipt[]>("set-worksheet", payload),
        payload,
      );
    } catch (e) {
      try {
        const view = await api<SetView>(`set-lesson?id=${lesson.id}`);
        const confirmed = payload.rows.map((row) =>
          view.receipts.find(
            (r) =>
              r.itemId === row.itemId &&
              JSON.stringify(r.answer) === JSON.stringify(row.answer),
          ),
        );
        setLesson(view);
        if (confirmed.every(Boolean))
          acceptWorksheet(confirmed as SetReceipt[], payload);
        else if (
          payload.rows.every((row) =>
            view.receipts.some((r) => r.itemId === row.itemId),
          )
        ) {
          batchRetry.current = null;
          setBatchRetrying(false);
          storeWorksheet({}, null);
          setLast(null);
          setError(
            message("lesson.anotherSubmissionWasAlreadySavedYourChanges"),
          );
          focusIntent.current = "retry";
        } else {
          setBatchRetrying(true);
          setError(e as Error);
          focusIntent.current = "retry";
        }
      } catch {
        setBatchRetrying(true);
        setError(e as Error);
        focusIntent.current = "retry";
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function next() {
    if (
      !lesson ||
      !stage ||
      pending.current ||
      retry.current ||
      batchRetry.current
    )
      return;
    pending.current = true;
    setBusy(true);
    setError("");
    const payload = advanceRetry.current ?? {
      lessonId: lesson.id,
      stageId: stage.id,
      answer:
        stage.kind === "discussion" && reflection.trim()
          ? { kind: "text" as const, text: reflection.trim() }
          : { kind: "ack" as const },
    };
    advanceRetry.current = payload;
    try {
      setLesson(await api<SetView>("set-next", payload));
      advanceRetry.current = null;
      setRetrying(false);
    } catch (e) {
      setError(e as Error);
      setRetrying(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const feedback = (id: string) => {
    const r = saved(id);
    return (
      <span
        className={`set-item-feedback ${r?.correct === false ? "needs-review" : ""}`}
      >
        {r
          ? r.correct === false
            ? t("lesson.review", { expected: r.expected ?? "" })
            : r.correct
              ? t("lesson.correct")
              : t("lesson.saved")
          : " "}
      </span>
    );
  };
  const completed = stage?.items.filter((i) => saved(i.id)).length || 0;
  const board = !!stage && ["match", "gap", "sort"].includes(stage.kind);
  const ready = !!stage && (!board || completed === stage.items.length);
  if (legacy)
    return (
      <>
        <button className="silver-link" onClick={() => setLegacy(false)}>
          {t("lesson.backToVocabularySets")}
        </button>
        <LegacyLesson {...props} />
      </>
    );
  return (
    <section
      className="practice-page set-lesson-page"
      aria-labelledby="set-heading"
    >
      <header className="practice-heading">
        <h1 id="set-heading">{t("nav.practice")}</h1>
        <p>
          {language(pair.learning)} → {language(pair.native)}
        </p>
      </header>
      <div className="practice-mode-row">
        <nav
          className="practice-modes"
          aria-label={t("legacyLesson.practiceMode")}
        >
          <button onClick={() => go("Review")}>
            {t("legacyLesson.review")}
          </button>
          <button onClick={() => go("Quiz")}>{t("legacyLesson.quiz")}</button>
          <button aria-current="page">{t("legacyLesson.lesson")}</button>
        </nav>
      </div>
      {hasLegacy && !open && (
        <p className="set-legacy">
          <button className="silver-link" onClick={() => setLegacy(true)}>
            {t("lesson.resumeEarlierSavedLesson")}
          </button>{" "}
          {t("lesson.originalProgressPreserved")}
        </p>
      )}
      {lesson && lesson.matchingContract !== "definitions-v1" && (
        <div className="set-legacy" role="note">
          <p>
            {lesson.matchingLabel}
            {t("lesson.theseSavedQuestionsAndFirstAnswersAre")}
          </p>
          <button
            className="silver-link"
            disabled={busy}
            onClick={() => void control("abandon")}
          >
            {t("lesson.startANewDefinitionLesson")}
          </button>
        </div>
      )}
      {loading ? (
        <p role="status">{t("lesson.loadingYourSet")}</p>
      ) : savedError ? (
        <div>
          <h2>{t("lesson.savedLessonStatusCouldNotLoad")}</h2>
          <p role="alert">{present(savedError)}</p>
          <button
            className="silver-primary"
            onClick={() => setSavedRetry((v) => v + 1)}
          >
            {t("lesson.retrySavedLesson")}
          </button>
        </div>
      ) : !lesson ? (
        <div className="set-selection">
          <h2>{t("lesson.learnAVocabularySet")}</h2>
          <p>{t("lesson.matchDefinitionsFillAWorksheetThenRead")}</p>
          {handoffMissing && (
            <p role="alert">{t("lesson.aSelectedWordIsNoLongerAvailable")}</p>
          )}
          {selectionWords.length > 20 && (
            <p>{t("lesson.chooseUpToTwentyWordsNoSmaller")}</p>
          )}
          <details className="lesson-word-options" open={!handoff}>
            <summary>
              {t("lesson.selectedCount", { count: selected.length })}
            </summary>
            <p className="hint">
              {t("lesson.selectionOrderIsSavedWithThisLesson")}
            </p>
            <div className="set-select-list">
              {selectionWords.map((w) => (
                <label key={w.id}>
                  <input
                    type="checkbox"
                    value={w.id}
                    checked={selected.includes(w.id)}
                    disabled={
                      busy ||
                      ("unavailable" in w && w.unavailable) ||
                      (!selected.includes(w.id) && selected.length === 20)
                    }
                    onChange={(e) =>
                      setSelected((ids) =>
                        e.target.checked
                          ? [...ids, w.id]
                          : ids.filter((id) => id !== w.id),
                      )
                    }
                  />
                  <span>
                    <b>
                      {"unavailable" in w && w.unavailable
                        ? t("lesson.wordUnavailable")
                        : w.term}
                    </b>
                    <span>{w.translation}</span>
                  </span>
                </label>
              ))}
            </div>
          </details>
          {!words.length && (
            <button
              className="silver-primary"
              onClick={() => createSet({ state, go })}
            >
              {t("importer.createSet")}
            </button>
          )}
          <details className="settings-details">
            <summary>{t("legacyLesson.options")}</summary>
            <label>
              {t("lesson.content")}
              <select
                value={mode}
                disabled={busy}
                onChange={(e) => setMode(e.target.value as "free" | "live")}
              >
                <option value="free">{t("legacyLesson.savedContent")}</option>
                <option value="live" disabled={!state.liveConfigured}>
                  {t("legacyLesson.aiContent")}
                </option>
              </select>
            </label>
          </details>
          {mode === "live" && (
            <p className="hint">
              {t("lesson.startLessonSendsTheSelectedWordsTo")}
            </p>
          )}
          {!state.liveConfigured && (
            <p className="hint">
              {t("legacyLesson.aiContentIsUnavailableUseSavedContent")}
            </p>
          )}
          <details
            className="lesson-name-options"
            open={nameOpen}
            onToggle={(event) => setNameOpen(event.currentTarget.open)}
          >
            <summary>{t("lesson.nameThisLessonOptional")}</summary>
            <label>
              {t("lesson.lessonNameOptional")}
              <input
                maxLength={80}
                value={name}
                disabled={busy}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          </details>
          <div className="set-definitions">
            <p>
              {t("lesson.matchingDefinitionLanguage", {
                inLanguage: inLanguage(pair.learning),
              })}
            </p>
            {definitionsLoading && (
              <p role="status">{t("lesson.checkingSavedDefinitions")}</p>
            )}
            {definitionsError && (
              <div>
                <p role="alert">{present(definitionsError)}</p>
                <button
                  className="silver-secondary"
                  disabled={definitionsLoading || busy}
                  onClick={() => setDefinitionRetry((v) => v + 1)}
                >
                  {t("lesson.retryDefinitions")}
                </button>
              </div>
            )}
            {definitionPreview
              .filter(
                (d) => !d.definition && (mode === "free" || !!manual[d.wordId]),
              )
              .map((d) => (
                <label key={d.wordId}>
                  {words.find((w) => w.id === d.wordId)?.term} ·{" "}
                  {t("lesson.definitionLanguage", {
                    inLanguage: inLanguage(pair.learning),
                  })}
                  <input
                    maxLength={180}
                    value={manual[d.wordId] || ""}
                    disabled={busy}
                    onChange={(e) => {
                      setManual((v) => ({ ...v, [d.wordId]: e.target.value }));
                      request.current = null;
                    }}
                  />
                </label>
              ))}
            {mode === "free" &&
              definitionPreview.some((d) => !d.definition) && (
                <p>{t("lesson.supplyAShortDefinitionWithoutTheAnswer")}</p>
              )}
          </div>
          <button
            className="silver-primary"
            disabled={
              busy ||
              handoffMissing ||
              !selected.length ||
              definitionsLoading ||
              !!definitionsError ||
              (mode === "free" &&
                definitionPreview.some(
                  (d) => !d.definition && !manual[d.wordId]?.trim(),
                ))
            }
            onClick={() => void start()}
            onKeyDown={key}
          >
            {busy
              ? t("legacyLesson.preparing")
              : t("lesson.startWordLesson", { length: selected.length })}
          </button>
        </div>
      ) : !open ? (
        <div className="set-saved">
          <h2>{lesson.name || t("lesson.savedTitle")}</h2>
          <p>
            {t("lesson.stageSummary", {
              count: lesson.targets.length,
              stage: Math.min(lesson.cursor + 1, 6),
            })}{" "}
            ·
            {present(
              (
                {
                  active: message("lesson.statusActive"),
                  paused: message("lesson.statusPaused"),
                  complete: message("lesson.statusComplete"),
                  unknown: message("lesson.statusUnknown"),
                  abandoned: message("lesson.statusAbandoned"),
                  preparing: message("lesson.statusPreparing"),
                } as Record<string, MessageValue>
              )[lesson.status] ?? message("lesson.statusUnknown"),
            )}
          </p>
          <button
            className="silver-primary"
            disabled={busy}
            onClick={() => {
              if (lesson.status === "paused") void control("resume");
              else setOpen(true);
            }}
          >
            {t("lesson.resumeThisSet")}
          </button>
          <button
            className="silver-link"
            disabled={busy}
            onClick={() => void control("abandon")}
          >
            {t("lesson.abandonThisSet")}
          </button>
        </div>
      ) : (
        <>
          <div className="lesson-status">
            <span>
              {lesson.mode === "free"
                ? t("legacyLesson.savedContent")
                : t("legacyLesson.aiContent_15406")}{" "}
              ·{" "}
              {t("lesson.stageSummary", {
                count: lesson.targets.length,
                stage: Math.min(lesson.cursor + 1, 6),
              })}
            </span>
            {lesson.status === "active" && (
              <button
                className="silver-link"
                disabled={locked}
                onClick={() => void control("pause")}
              >
                {t("legacyLesson.pause")}
              </button>
            )}
          </div>
          {lesson.stale ? (
            <>
              <h2>{t("lesson.aWordInThisSetChanged")}</h2>
              <p>{t("lesson.yourSavedFirstAnswersRemainInHistory")}</p>
              <button
                className="silver-primary"
                onClick={() => void control("abandon")}
              >
                {t("lesson.abandonAndChooseAgain")}
              </button>
            </>
          ) : lesson.status === "paused" ? (
            <>
              <h2>{t("lesson.yourWholeSetIsSaved")}</h2>
              <button
                className="silver-primary"
                onClick={() => void control("resume")}
              >
                {t("lesson.resumeThisSet")}
              </button>
            </>
          ) : ["failed", "abandoned"].includes(lesson.status) ? (
            <>
              <h2>{t("lesson.thisSetWasNotPrepared")}</h2>
              <button
                className="silver-primary"
                onClick={() => {
                  setMode(state.liveConfigured ? "live" : "free");
                  setLesson(null);
                  setOpen(false);
                  request.current = null;
                }}
              >
                {t("legacyLesson.newLesson")}
              </button>
            </>
          ) : ["generating", "unknown"].includes(lesson.status) ? (
            <>
              <h2>
                {lesson.status === "unknown"
                  ? t("legacyLesson.preparationNotConfirmed")
                  : t("lesson.setPreparationSaved")}
              </h2>
              <p>{t("lesson.sentRequestsAreNeverAutomaticallyBilledAgain")}</p>
              {lesson.preparation === "resume" && (
                <button
                  className="silver-primary"
                  disabled={busy}
                  onClick={() => void prepare()}
                >
                  {t("legacyLesson.resumePreparation")}
                </button>
              )}
              <button
                className="silver-link"
                disabled={busy}
                onClick={() => void control("read")}
              >
                {t("legacyLesson.readSavedStatus")}
              </button>
              <button
                className="silver-link"
                disabled={busy}
                onClick={() => void control("abandon")}
              >
                {lesson.preparation === "resume"
                  ? t("lesson.cancelPreparation")
                  : t("lesson.abandonThisSet_0e867")}
              </button>
            </>
          ) : lesson.status === "complete" ? (
            <>
              <h2>{t("lesson.setComplete")}</h2>
              <p>
                {t("lesson.firstScore", {
                  correct: lesson.receipts.filter((r) => r.correct).length,
                  revisit: lesson.receipts.filter((r) => r.correct === false)
                    .length,
                })}
              </p>
              <button
                className="silver-primary"
                onClick={() => {
                  sessionStorage.setItem(
                    profileKey(
                      "wordgrove-set-focus",
                      state.profile?.id ??
                        `${state.preferences.learning}:${state.preferences.native}`,
                    ),
                    lesson.id,
                  );
                  go("Tutor");
                }}
              >
                {t("lesson.discussThisSetWithTutor")}
              </button>
              <button
                className="silver-link"
                onClick={() => {
                  setMode(state.liveConfigured ? "live" : "free");
                  setLesson(null);
                  setOpen(false);
                  request.current = null;
                }}
              >
                {t("lesson.chooseAnotherSet")}
              </button>
            </>
          ) : (
            stage && (
              <>
                <div className="set-stage-heading">
                  <h2>
                    {stage.kind === "match"
                      ? lesson.matchingLabel
                      : stage.title}
                  </h2>
                  {board && (
                    <p aria-live="polite">
                      {t("lesson.savedScore", {
                        completed,
                        total: stage.items.length,
                      })}
                    </p>
                  )}
                </div>
                {stage.kind === "overview" && (
                  <>
                    <p>
                      {t("lesson.readEveryWordAndIts")}{" "}
                      {pair.learning === pair.native
                        ? t("practice.meaning")
                        : t("practice.translation")}
                      {t("lesson.allExercisesInThisLessonAreSupported")}
                    </p>
                    <ol className="set-overview">
                      {lesson.targets.map((w) => (
                        <li key={w.id}>
                          <b>
                            {"unavailable" in w && w.unavailable
                              ? t("lesson.wordUnavailable")
                              : w.term}
                          </b>
                          <span>{w.translation}</span>
                        </li>
                      ))}
                    </ol>
                  </>
                )}
                {stage.kind === "match" && (
                  <>
                    <p>{t("lesson.chooseAWordOnTheLeftThen")}</p>
                    <div className="set-match-board">
                      <div aria-label={t("lesson.words")}>
                        {stage.items.map((i, index) => {
                          const receipt = saved(i.id);
                          return (
                            <div key={i.id} className="set-match-row">
                              <button
                                ref={(node) => {
                                  if (node) wordRefs.current.set(i.id, node);
                                  else wordRefs.current.delete(i.id);
                                }}
                                data-item-id={i.id}
                                className="set-word"
                                aria-pressed={source === i.id}
                                disabled={locked || !!receipt}
                                onKeyDown={key}
                                onClick={(e) => {
                                  if (e.detail <= 1) {
                                    keyboardMode.current = e.detail === 0;
                                    focusIntent.current =
                                      e.detail === 0 ? "meaning" : null;
                                    setSource(i.id);
                                    setLast(null);
                                  }
                                }}
                              >
                                <span>
                                  {index + 1}. {i.prompt}
                                </span>
                                <span
                                  aria-label={
                                    receipt?.correct === false
                                      ? t("lesson.reviewThisWord")
                                      : receipt
                                        ? t("lesson.correct_48e09")
                                        : undefined
                                  }
                                >
                                  {receipt ? (receipt.correct ? "✓" : "↺") : ""}
                                </span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                      <div aria-label={t("lesson.meanings")}>
                        {stage.choices.map((c) => {
                          const links = stage.items.flatMap((item, index) => {
                            const r = saved(item.id);
                            return r &&
                              (r.expected === c.label ||
                                (r.correct &&
                                  r.answer.kind === "choice" &&
                                  r.answer.choiceId === c.id))
                              ? [index + 1]
                              : [];
                          });
                          return (
                            <div className="set-match-row" key={c.id}>
                              <button
                                data-choice-id={c.id}
                                ref={
                                  c.id === stage.choices[0].id
                                    ? firstMeaning
                                    : undefined
                                }
                                className={`set-meaning ${links.length ? "is-paired" : ""}`}
                                title={
                                  links.length
                                    ? t("lesson.pairedWithWord", {
                                        value1: links.join(", "),
                                      })
                                    : undefined
                                }
                                disabled={locked || !source}
                                onKeyDown={key}
                                onClick={(e) => {
                                  if (e.detail <= 1 && source) {
                                    keyboardMode.current = e.detail === 0;
                                    void submit(source, {
                                      kind: "choice",
                                      choiceId: c.id,
                                    });
                                  }
                                }}
                              >
                                <span
                                  className="set-pair-code"
                                  aria-hidden="true"
                                >
                                  {links.length ? links.join(",") : ""}
                                </span>
                                <span>{c.label}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    <p className="set-match-message" role="status">
                      {last
                        ? last.correct
                          ? t("lesson.correctForWord", {
                              term:
                                lesson.targets.find((w) => w.id === last.wordId)
                                  ?.term ?? "",
                            })
                          : t("lesson.reviewForWord", {
                              term:
                                lesson.targets.find((w) => w.id === last.wordId)
                                  ?.term ?? "",
                              expected: last.expected ?? "",
                            })
                        : t("lesson.pairedMeaningsShowTheMatchingWordNumber")}
                    </p>
                  </>
                )}
                {stage.kind === "gap" && (
                  <>
                    <p>{t("lesson.completeEveryRowUseTheSharedWord")}</p>
                    <div className="set-bank" aria-label={t("lesson.wordBank")}>
                      {stage.choices.map((c) => (
                        <span key={c.id}>{c.label}</span>
                      ))}
                    </div>
                    <ol className="set-worksheet">
                      {stage.items.map((i) => (
                        <li key={i.id} data-item-id={i.id}>
                          <label htmlFor={`gap-${i.id}`}>
                            {i.prompt}
                            {(i.translationFallback ||
                              i.definitionFallback) && (
                              <span className="hint">
                                {" "}
                                ·{" "}
                                {i.definitionFallback
                                  ? t("lesson.definitionCue")
                                  : t("lesson.translationPractice")}
                              </span>
                            )}
                          </label>
                          <div className="set-gap-answer">
                            <input
                              ref={(node) => {
                                if (node) wordRefs.current.set(i.id, node);
                                else wordRefs.current.delete(i.id);
                              }}
                              id={`gap-${i.id}`}
                              maxLength={300}
                              value={
                                saved(i.id)?.answer.kind === "text"
                                  ? (
                                      saved(i.id)!.answer as {
                                        kind: "text";
                                        text: string;
                                      }
                                    ).text
                                  : drafts[i.id] || ""
                              }
                              disabled={locked || !!saved(i.id)}
                              onChange={(e) => {
                                const values = {
                                  ...drafts,
                                  [i.id]: e.target.value,
                                };
                                setDrafts(values);
                                storeWorksheet(values);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  key(e);
                                  if (!e.defaultPrevented) {
                                    e.preventDefault();
                                    const nextItem = stage.items
                                      .slice(stage.items.indexOf(i) + 1)
                                      .find((x) => !saved(x.id));
                                    if (nextItem)
                                      wordRefs.current
                                        .get(nextItem.id)
                                        ?.focus();
                                    else if (
                                      stage.items.every(
                                        (x) =>
                                          saved(x.id) || drafts[x.id]?.trim(),
                                      )
                                    )
                                      void checkWorksheet();
                                  }
                                }
                              }}
                            />
                          </div>
                          {feedback(i.id)}
                        </li>
                      ))}
                    </ol>
                    {!ready && (
                      <button
                        ref={primary}
                        className="silver-primary"
                        disabled={
                          busy ||
                          (!batchRetrying &&
                            stage.items.some(
                              (i) => !saved(i.id) && !drafts[i.id]?.trim(),
                            ))
                        }
                        onKeyDown={key}
                        onClick={(e) => {
                          if (e.detail <= 1) void checkWorksheet();
                        }}
                      >
                        {batchRetrying
                          ? t("lesson.retrySameAnswers")
                          : t("lesson.checkAnswers")}
                      </button>
                    )}
                    {ready && (
                      <p role="status">
                        {t("lesson.worksheetScore", {
                          correct: stage.items.filter(
                            (i) => saved(i.id)?.correct,
                          ).length,
                          total: stage.items.length,
                        })}
                      </p>
                    )}
                  </>
                )}
                {stage.kind === "sort" && (
                  <>
                    <p>{t("lesson.chooseAWordThenPlaceItIn")}</p>
                    <div className="set-bank">
                      {stage.items.map((i) => (
                        <button
                          key={i.id}
                          ref={(node) => {
                            if (node) wordRefs.current.set(i.id, node);
                            else wordRefs.current.delete(i.id);
                          }}
                          disabled={locked || !!saved(i.id)}
                          aria-pressed={source === i.id}
                          onKeyDown={key}
                          onClick={(e) => {
                            if (e.detail <= 1) {
                              keyboardMode.current = e.detail === 0;
                              focusIntent.current =
                                e.detail === 0 ? "meaning" : null;
                              setSource(i.id);
                              setLast(null);
                            }
                          }}
                        >
                          {i.prompt}
                        </button>
                      ))}
                    </div>
                    <div className="set-class-board">
                      {stage.choices.map((c) => (
                        <section key={c.id}>
                          <button
                            ref={
                              c.id === stage.choices[0].id
                                ? firstMeaning
                                : undefined
                            }
                            disabled={locked || !source}
                            onKeyDown={key}
                            onClick={(e) => {
                              if (e.detail <= 1 && source) {
                                keyboardMode.current = e.detail === 0;
                                void submit(source, {
                                  kind: "choice",
                                  choiceId: c.id,
                                });
                              }
                            }}
                          >
                            {c.label}
                          </button>
                          <ul>
                            {stage.items
                              .filter((i) => saved(i.id)?.expected === c.label)
                              .map((i) => (
                                <li key={i.id}>
                                  <b>{i.prompt}</b>
                                  {feedback(i.id)}
                                </li>
                              ))}
                          </ul>
                        </section>
                      ))}
                    </div>
                  </>
                )}
                {stage.kind === "reading" && (
                  <>
                    <p>{stage.items[0].prompt}</p>
                    <div className="lesson-reading">{stage.text}</div>
                    <button
                      className="silver-secondary"
                      disabled={!voice.available}
                      onClick={() => voice.speak(stage.text)}
                    >
                      {t("lesson.listenToTheWholeSet")}
                    </button>
                    {!voice.available && (
                      <p>
                        {t("lesson.noMatchingBrowserVoiceReadAlongInstead")}
                      </p>
                    )}
                    {voice.note && <p role="status">{present(voice.note)}</p>}
                  </>
                )}
                {stage.kind === "discussion" && (
                  <>
                    <div className="set-bank">
                      {lesson.targets.map((w) => (
                        <span key={w.id}>{w.term}</span>
                      ))}
                    </div>
                    <p className="lesson-reading">{stage.items[0].prompt}</p>
                    <label>
                      {t("lesson.yourReflectionOptional")}
                      <textarea
                        maxLength={2000}
                        value={reflection}
                        disabled={locked}
                        onChange={(e) => setReflection(e.target.value)}
                      />
                    </label>
                    <p>{t("lesson.writeHereOrContinueThisSetWith")}</p>
                  </>
                )}
                {retrying && retry.current && (
                  <button
                    ref={primary}
                    className="silver-primary"
                    disabled={busy}
                    onKeyDown={key}
                    onClick={(e) => {
                      if (e.detail <= 1 && retry.current)
                        void submit(retry.current.itemId, retry.current.answer);
                    }}
                  >
                    {t("legacyLesson.retrySameAnswer")}
                  </button>
                )}
                <div className="set-stage-action">
                  <button
                    ref={
                      !retry.current && (stage.kind !== "gap" || ready)
                        ? primary
                        : undefined
                    }
                    className="silver-primary"
                    disabled={
                      busy ||
                      !!retry.current ||
                      batchRetrying ||
                      (!ready && !advanceRetry.current)
                    }
                    onKeyDown={key}
                    onClick={(e) => {
                      if (e.detail <= 1) void next();
                    }}
                  >
                    {advanceRetry.current
                      ? t("lesson.retryStageContinuation")
                      : stage.kind === "discussion"
                        ? t("lesson.finishSet")
                        : t("legacyLesson.continue_2e026")}
                  </button>
                </div>
                <div className="sr-only" role="status">
                  {last?.itemId.endsWith(":worksheet")
                    ? t("lesson.worksheetCheckedAnswersSaved")
                    : last
                      ? t(
                          last.correct
                            ? "lesson.correctForWord"
                            : "lesson.correctionForWord",
                          {
                            term:
                              lesson.targets.find((w) => w.id === last.wordId)
                                ?.term ?? "",
                          },
                        )
                      : ""}
                </div>
                <Pippa
                  {...props}
                  quizItemId={last?.itemId}
                  quizVerdict={
                    last?.correct === true
                      ? "correct"
                      : last?.correct === false
                        ? "incorrect"
                        : undefined
                  }
                />
              </>
            )
          )}
        </>
      )}
      {error && (
        <p className="error-text" role="alert">
          {present(error)}
        </p>
      )}
    </section>
  );
}
