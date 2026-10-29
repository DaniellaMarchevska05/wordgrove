"use client";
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
    [definitionsError, setDefinitionsError] = useState("");
  const [definitionRetry, setDefinitionRetry] = useState(0);
  const [batchRetrying, setBatchRetrying] = useState(false);
  const batchRetry = useRef<BatchPayload | null>(null);
  const [lesson, setLesson] = useState<SetView | null>(null),
    [open, setOpen] = useState(false),
    [loading, setLoading] = useState(true),
    [legacy, setLegacy] = useState(false),
    [hasLegacy, setHasLegacy] = useState(false);
  const [savedError, setSavedError] = useState(""),
    [savedRetry, setSavedRetry] = useState(0);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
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
        if (active) setDefinitionsError(e.message);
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
        if (active) setSavedError(e.message);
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
                "Another submission was already saved; your changes were not submitted.",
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
      setError((e as Error).message);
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
      setError((e as Error).message);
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
      setError((e as Error).message);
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
          setError((e as Error).message);
          focusIntent.current = "retry";
          setRetrying(true);
        }
      } catch {
        setError((e as Error).message);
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
            "Another submission was already saved; your changes were not submitted.",
          );
          focusIntent.current = "retry";
        } else {
          setBatchRetrying(true);
          setError((e as Error).message);
          focusIntent.current = "retry";
        }
      } catch {
        setBatchRetrying(true);
        setError((e as Error).message);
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
      setError((e as Error).message);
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
            ? `↺ Review · ${r.expected}`
            : r.correct
              ? "✓ Correct"
              : "Saved"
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
          Back to vocabulary sets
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
        <h1 id="set-heading">Practice</h1>
        <p>
          {pair.learning} → {pair.native}
        </p>
      </header>
      <div className="practice-mode-row">
        <nav className="practice-modes" aria-label="Practice mode">
          <button onClick={() => go("Review")}>Review</button>
          <button onClick={() => go("Quiz")}>Quiz</button>
          <button aria-current="page">Lesson</button>
        </nav>
      </div>
      {hasLegacy && !open && (
        <p className="set-legacy">
          <button className="silver-link" onClick={() => setLegacy(true)}>
            Resume earlier saved lesson
          </button>{" "}
          · original progress preserved
        </p>
      )}
      {lesson && lesson.matchingContract !== "definitions-v1" && (
        <div className="set-legacy" role="note">
          <p>
            {lesson.matchingLabel}. These saved questions and first answers are
            unchanged.
          </p>
          <button
            className="silver-link"
            disabled={busy}
            onClick={() => void control("abandon")}
          >
            Start a new definition lesson
          </button>
        </div>
      )}
      {loading ? (
        <p role="status">Loading your set…</p>
      ) : savedError ? (
        <div>
          <h2>Saved lesson status could not load</h2>
          <p role="alert">{savedError}</p>
          <button
            className="silver-primary"
            onClick={() => setSavedRetry((v) => v + 1)}
          >
            Retry saved lesson
          </button>
        </div>
      ) : !lesson ? (
        <div className="set-selection">
          <h2>Learn a vocabulary set</h2>
          <p>Match definitions, fill a worksheet, then read and discuss.</p>
          {handoffMissing && (
            <p role="alert">
              A selected word is no longer available. Your selection has not
              been reduced; return to the set and review it.
            </p>
          )}
          {selectionWords.length > 20 && (
            <p>
              Choose up to twenty words. No smaller subset will be picked for
              you.
            </p>
          )}
          <details className="lesson-word-options" open={!handoff}>
            <summary>Selected words ({selected.length}/20)</summary>
            <p className="hint">Selection order is saved with this lesson.</p>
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
                    <b>{w.term}</b>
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
              Create set
            </button>
          )}
          <details className="settings-details">
            <summary>Options</summary>
            <label>
              Content
              <select
                value={mode}
                disabled={busy}
                onChange={(e) => setMode(e.target.value as "free" | "live")}
              >
                <option value="free">Saved content</option>
                <option value="live" disabled={!state.liveConfigured}>
                  AI content
                </option>
              </select>
            </label>
          </details>
          {mode === "live" && (
            <p className="hint">
              Start lesson sends the selected words to OpenAI to prepare
              content. API charges apply.
            </p>
          )}
          {!state.liveConfigured && (
            <p className="hint">
              AI content is unavailable. Use saved content or configure AI in
              Settings.
            </p>
          )}
          <details
            className="lesson-name-options"
            open={nameOpen}
            onToggle={(event) => setNameOpen(event.currentTarget.open)}
          >
            <summary>Name this lesson (optional)</summary>
            <label>
              Lesson name (optional)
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
              Matching uses {pair.learning} definitions. Translations appear in
              the opening list.
            </p>
            {definitionsLoading && (
              <p role="status">Checking saved definitions…</p>
            )}
            {definitionsError && (
              <div>
                <p role="alert">{definitionsError}</p>
                <button
                  className="silver-secondary"
                  disabled={definitionsLoading || busy}
                  onClick={() => setDefinitionRetry((v) => v + 1)}
                >
                  Retry definitions
                </button>
              </div>
            )}
            {definitionPreview
              .filter(
                (d) => !d.definition && (mode === "free" || !!manual[d.wordId]),
              )
              .map((d) => (
                <label key={d.wordId}>
                  {words.find((w) => w.id === d.wordId)?.term} · {pair.learning}{" "}
                  definition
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
                <p>
                  Supply a short definition without the answer word, or choose
                  AI content. Manual and model definitions are not
                  dictionary-verified.
                </p>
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
            {busy ? "Preparing…" : `Start ${selected.length}-word lesson`}
          </button>
        </div>
      ) : !open ? (
        <div className="set-saved">
          <h2>{lesson.name || "Your saved vocabulary set"}</h2>
          <p>
            {lesson.targets.length} words · stage{" "}
            {Math.min(lesson.cursor + 1, 6)} of 6 · {lesson.status}
          </p>
          <button
            className="silver-primary"
            disabled={busy}
            onClick={() => {
              if (lesson.status === "paused") void control("resume");
              else setOpen(true);
            }}
          >
            Resume this set
          </button>
          <button
            className="silver-link"
            disabled={busy}
            onClick={() => void control("abandon")}
          >
            Abandon this set
          </button>
        </div>
      ) : (
        <>
          <div className="lesson-status">
            <span>
              {lesson.mode === "free" ? "Saved content" : "AI content"} ·{" "}
              {lesson.targets.length} words · stage{" "}
              {Math.min(lesson.cursor + 1, 6)}/6
            </span>
            {lesson.status === "active" && (
              <button
                className="silver-link"
                disabled={locked}
                onClick={() => void control("pause")}
              >
                Pause
              </button>
            )}
          </div>
          {lesson.stale ? (
            <>
              <h2>A word in this set changed</h2>
              <p>
                Your saved first answers remain in history. Start a fresh set
                with the current words.
              </p>
              <button
                className="silver-primary"
                onClick={() => void control("abandon")}
              >
                Abandon and choose again
              </button>
            </>
          ) : lesson.status === "paused" ? (
            <>
              <h2>Your whole set is saved</h2>
              <button
                className="silver-primary"
                onClick={() => void control("resume")}
              >
                Resume this set
              </button>
            </>
          ) : ["failed", "abandoned"].includes(lesson.status) ? (
            <>
              <h2>This set was not prepared</h2>
              <button
                className="silver-primary"
                onClick={() => {
                  setMode(state.liveConfigured ? "live" : "free");
                  setLesson(null);
                  setOpen(false);
                  request.current = null;
                }}
              >
                New lesson
              </button>
            </>
          ) : ["generating", "unknown"].includes(lesson.status) ? (
            <>
              <h2>
                {lesson.status === "unknown"
                  ? "Preparation not confirmed"
                  : "Set preparation saved"}
              </h2>
              <p>Sent requests are never automatically billed again.</p>
              {lesson.preparation === "resume" && (
                <button
                  className="silver-primary"
                  disabled={busy}
                  onClick={() => void prepare()}
                >
                  Resume preparation
                </button>
              )}
              <button
                className="silver-link"
                disabled={busy}
                onClick={() => void control("read")}
              >
                Read saved status
              </button>
              <button
                className="silver-link"
                disabled={busy}
                onClick={() => void control("abandon")}
              >
                {lesson.preparation === "resume"
                  ? "Cancel preparation"
                  : "Abandon this set"}
              </button>
            </>
          ) : lesson.status === "complete" ? (
            <>
              <h2>Set complete</h2>
              <p>
                {lesson.receipts.filter((r) => r.correct).length} first answers
                correct ·{" "}
                {lesson.receipts.filter((r) => r.correct === false).length} to
                revisit. Corrections never rewrite first answers.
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
                Discuss this set with Tutor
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
                Choose another set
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
                      {completed}/{stage.items.length} saved
                    </p>
                  )}
                </div>
                {stage.kind === "overview" && (
                  <>
                    <p>
                      Read every word and its{" "}
                      {pair.learning === pair.native
                        ? "meaning"
                        : "translation"}
                      . All exercises in this lesson are supported practice.
                    </p>
                    <ol className="set-overview">
                      {lesson.targets.map((w) => (
                        <li key={w.id}>
                          <b>{w.term}</b>
                          <span>{w.translation}</span>
                        </li>
                      ))}
                    </ol>
                  </>
                )}
                {stage.kind === "match" && (
                  <>
                    <p>
                      Choose a word on the left, then its definition on the
                      right. First answers save immediately.
                    </p>
                    <div className="set-match-board">
                      <div aria-label="Words">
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
                                      ? "Review this word"
                                      : receipt
                                        ? "Correct"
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
                      <div aria-label="Meanings">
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
                                    ? `Paired with word ${links.join(", ")}`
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
                        ? `${lesson.targets.find((w) => w.id === last.wordId)?.term}: ${last.correct ? "✓ Correct, saved" : `↺ Review · ${last.expected}. Your first answer remains saved.`}`
                        : "Paired meanings show the matching word number."}
                    </p>
                  </>
                )}
                {stage.kind === "gap" && (
                  <>
                    <p>
                      Complete every row. Use the shared word bank; some rows
                      use a sentence form of the word.
                    </p>
                    <div className="set-bank" aria-label="Word bank">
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
                                  ? "definition cue"
                                  : "translation practice"}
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
                        {batchRetrying ? "Retry same answers" : "Check answers"}
                      </button>
                    )}
                    {ready && (
                      <p role="status">
                        Worksheet checked.{" "}
                        {stage.items.filter((i) => saved(i.id)?.correct).length}
                        /{stage.items.length} correct. Your first answers are
                        saved.
                      </p>
                    )}
                  </>
                )}
                {stage.kind === "sort" && (
                  <>
                    <p>
                      Choose a word, then place it in a word-class column.
                      “Other / unspecified” is used when a class isn’t known.
                    </p>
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
                      Listen to the whole set
                    </button>
                    {!voice.available && (
                      <p>No matching browser voice. Read along instead.</p>
                    )}
                    {voice.note && <p role="status">{voice.note}</p>}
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
                      Your reflection (optional)
                      <textarea
                        maxLength={2000}
                        value={reflection}
                        disabled={locked}
                        onChange={(e) => setReflection(e.target.value)}
                      />
                    </label>
                    <p>
                      Write here or continue this set with Tutor after
                      finishing. Speech and grammar advice remain optional.
                    </p>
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
                    Retry same answer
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
                      ? "Retry stage continuation"
                      : stage.kind === "discussion"
                        ? "Finish set"
                        : "Continue"}
                  </button>
                </div>
                <div className="sr-only" role="status">
                  {last?.itemId.endsWith(":worksheet")
                    ? "Worksheet checked, answers saved"
                    : last
                      ? `${lesson.targets.find((w) => w.id === last.wordId)?.term || ""}: ${last.correct ? "correct, saved" : "saved, review the correction"}`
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
          {error}
        </p>
      )}
    </section>
  );
}
