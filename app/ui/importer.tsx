"use client";
import { createSet } from "./quick-add";
import ManualMeaning, { type MeaningDraft } from "./manual-meaning";
import { useMeaningIntent } from "./meaning-preferences";
import { useSetMutation, SetChangeStatus } from "./use-set-mutation";
import type { VocabularySetView, VocabularySet } from "@/lib/vocabulary-sets";
import { meaningLabel } from "./types";
import {
  savedWordFields,
  unresolvedPreview,
  type ImportPreviewWord,
} from "@/lib/import-review";
import { useProfileApi } from "./profile-context";
import { useEffect, useRef, useState, useId } from "react";
import { WordMic, useWordDictation } from "./word-dictation";
import { ImagePlus, Plus, Upload } from "lucide-react";
import { type PanelProps, type WordInput, type Preferences } from "./types";

function reviewCause(code: ImportPreviewWord["reviewCode"]) {
  switch (code) {
    case "SPELLING_CONFLICT":
      return "We couldn’t confirm the spelling. The meaning and example are blank.";
    case "MISSING_MEANING":
      return "No meaning was found. The meaning and example are blank.";
    case "MISSING_TARGET":
    case "MISSING_CONTEXT":
      return "The example didn’t match this word, so the meaning and example are blank for you to check.";
    default:
      return "We couldn’t identify the spelling and meaning confidently. The meaning and example are blank.";
  }
}
function missingFieldAction(word: WordInput) {
  return !word.term.trim() && !word.translation.trim()
    ? "Enter the word and meaning, then select it—or leave it out."
    : !word.term.trim()
      ? "Enter the word, then select it—or leave it out."
      : "Add a meaning, then select it—or leave it out.";
}

const blank: WordInput = {
  term: "",
  translation: "",
  example: "",
  part: "word",
};
export default function Importer({ state, refresh, notify, go }: PanelProps) {
  const api = useProfileApi();
  const draftKey = `wordgrove-import-draft:${state.profile.id}`;
  const [restored] = useState<{
    tab: "file" | "manual";
    manual: WordInput;
    preview: ImportPreviewWord[];
    selected: number[];
    source: "demo" | "live" | "manual";
    pair: Preferences;
    destinationId: string;
  } | null>(() => {
    try {
      const raw = sessionStorage.getItem(draftKey);
      if (!raw || raw.length > 500000) return null;
      const value = JSON.parse(raw);
      return value.pair?.learning === state.preferences.learning &&
        value.pair?.native === state.preferences.native &&
        ["manual", "file"].includes(value.tab) &&
        Array.isArray(value.preview) &&
        value.preview.length <= 100 &&
        Array.isArray(value.selected) &&
        value.manual
        ? value
        : null;
    } catch {
      return null;
    }
  });
  const exampleHintId = useId();
  const wordId = useId();
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const inFlight = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [tab, setTab] = useState<"file" | "manual">(restored?.tab ?? "manual");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ImportPreviewWord[]>(
    restored?.preview ?? [],
  );
  const [selected, setSelected] = useState<Set<number>>(
    new Set(restored?.selected ?? []),
  );
  const [source, setSource] = useState<"demo" | "live" | "manual">(
    restored?.source ?? "manual",
  );
  const [pair, setPair] = useState<Preferences>(
    restored?.pair ?? state.preferences,
  );
  const [manual, setManual] = useState<WordInput>(restored?.manual ?? blank);
  const [error, setError] = useState("");
  const [clearedExamples, setClearedExamples] = useState<Set<number>>(
    new Set(),
  );
  const [file, setFile] = useState<File | null>(null);
  const [destinations, setDestinations] = useState<
      (VocabularySet & { wordCount: number })[]
    >([]),
    [destinationId, setDestinationId] = useState(() => {
      try {
        return (
          JSON.parse(
            sessionStorage.getItem(
              `wordgrove-import-set:${state.profile.id}`,
            ) || "null",
          )?.id ||
          restored?.destinationId ||
          ""
        );
      } catch {
        return "";
      }
    }),
    [destination, setDestination] = useState<VocabularySetView | null>(null),
    [destinationLoading, setDestinationLoading] = useState(false),
    [destinationError, setDestinationError] = useState("");
  const destGeneration = useRef(0);
  async function loadDestinations() {
    try {
      const values =
        await api<(VocabularySet & { wordCount: number })[]>("vocabulary-sets");
      if (mounted.current) setDestinations(values);
    } catch (e) {
      if (mounted.current) setDestinationError((e as Error).message);
    }
  }
  async function loadDestination(id: string) {
    const op = ++destGeneration.current;
    setDestination(null);
    setDestinationError("");
    if (!id) {
      setDestinationLoading(false);
      return;
    }
    setDestinationLoading(true);
    try {
      const value = await api<VocabularySetView | null>(
        `vocabulary-set?id=${id}`,
      );
      if (mounted.current && op === destGeneration.current) {
        setDestination(value);
        if (!value)
          setDestinationError(
            "This destination set was removed. Choose another set or create one.",
          );
      }
    } catch (e) {
      if (mounted.current && op === destGeneration.current)
        setDestinationError((e as Error).message);
    } finally {
      if (mounted.current && op === destGeneration.current)
        setDestinationLoading(false);
    }
  }
  useEffect(() => {
    void loadDestinations();
    sessionStorage.removeItem(`wordgrove-import-set:${state.profile.id}`);
  }, []);
  useEffect(() => {
    void loadDestination(destinationId);
    return () => {
      destGeneration.current++;
    };
  }, [destinationId]);
  const change = useSetMutation(
    state.profile.id,
    (result, payload) => {
      notify("Saved set change confirmed.");
      void refresh().catch(() =>
        notify("Change saved. Reload to refresh your sets."),
      );
      if (payload.scope !== "import") return;
      sessionStorage.removeItem(draftKey);
      if (result.current)
        sessionStorage.setItem(
          `wordgrove-open-set:${state.profile.id}`,
          result.current.id,
        );
      if (mounted.current) go("Library");
    },
    () => {
      void loadDestination(destinationId);
    },
    "import",
  );
  function saveIntoSet(
    words: WordInput[],
    source: "manual" | "demo" | "live",
    preferences: Preferences,
  ) {
    if (!destination || destinationLoading || change.isLocked()) return;
    if (
      preferences.learning !== state.preferences.learning ||
      preferences.native !== state.preferences.native
    ) {
      setError("Choose a destination in the original profile.");
      return;
    }
    change.start("save", {
      words,
      source,
      preferences,
      setId: destination.id,
      setRevision: destination.revision,
    });
  }

  const wordField = useRef<HTMLInputElement>(null);
  const suggestions = useMeaningIntent();
  const meaningField = useRef<HTMLInputElement>(null),
    revisionRef = useRef(0),
    viewRef = useRef(0);
  const [revision, setRevision] = useState(0);
  const manualDraft = useRef(manual);
  manualDraft.current = manual;
  const speech = useWordDictation(
    state.preferences.learning,
    wordField,
    (term) => {
      suggestions.invalidate();
      changeManual("term", term);
    },
    () => inFlight.current || change.isLocked(),
  );
  const dictating = speech.listening || speech.finalizing;
  useEffect(() => {
    if (dictating) suggestions.invalidate();
  }, [dictating]);
  function changeManual(key: keyof WordInput, value: string) {
    manualDraft.current = { ...manualDraft.current, [key]: value };
    if (key === "term" || key === "translation") {
      revisionRef.current++;
      setRevision(revisionRef.current);
    }
    setManual(manualDraft.current);
  }
  function meaningDraft(): MeaningDraft {
    return {
      term: manualDraft.current.term,
      meaning: manualDraft.current.translation,
      revision: revisionRef.current,
      view: viewRef.current,
      profileId: state.profile.id,
      blocked: inFlight.current || change.isLocked() || speech.isActive(),
      meaningFocused:
        typeof document !== "undefined" &&
        document.activeElement === meaningField.current,
    };
  }

  function changeMethod(next: typeof tab) {
    if (inFlight.current || change.isLocked()) return;
    suggestions.invalidate();
    viewRef.current++;
    speech.cancel();
    setTab(next);
  }
  async function saveManual() {
    if (inFlight.current || change.isLocked() || speech.isActive()) return;
    const word = { ...manualDraft.current };
    if (!word.term.trim() || word.term.length > 100 || !word.translation.trim())
      return;
    suggestions.invalidate();
    if (!destination || destinationLoading) return;
    saveIntoSet([word], "manual", state.preferences);
  }

  const norm = (s: string) =>
    s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  const savedWord = (w: WordInput, p: Preferences) =>
    [...state.words, ...(destination?.words ?? [])].find(
      (v) =>
        v.learning === p.learning &&
        v.native === p.native &&
        norm(v.term) === norm(w.term),
    );
  const duplicate = (w: WordInput, p: Preferences) => {
    const saved = savedWord(w, p);
    return Boolean(
      saved &&
      (!destinationId || destination?.words.some((v) => v.id === saved.id)),
    );
  };
  useEffect(() => {
    setSelected(
      (ids) =>
        new Set(
          [...ids].filter(
            (i) =>
              preview[i] &&
              !duplicate(preview[i], pair) &&
              !unresolvedPreview(preview[i]),
          ),
        ),
    );
  }, [destinationId, destination, state.words]);
  function repeated(
    w: ImportPreviewWord,
    input: ImportPreviewWord[],
    index: number,
  ) {
    return input.some(
      (other, i) =>
        i < index &&
        !unresolvedPreview(other) &&
        norm(other.term) === norm(w.term),
    );
  }
  function showPreview(
    input: ImportPreviewWord[],
    s: typeof source,
    p: Preferences,
  ) {
    setPreview(input);
    setClearedExamples(new Set());
    setSource(s);
    setPair(p);
    requestAnimationFrame(() => previewHeading.current?.focus());
    setSelected(
      new Set(
        input
          .map((w, i) =>
            duplicate(w, p) || repeated(w, input, i) || unresolvedPreview(w)
              ? -1
              : i,
          )
          .filter((i) => i >= 0),
      ),
    );
  }
  async function extract() {
    if (
      inFlight.current ||
      change.isLocked() ||
      speech.isActive() ||
      !destination ||
      destinationLoading
    )
      return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (!file) throw new Error("Choose a file first.");
      const body = new FormData();
      body.append("file", file);
      const result = await api<{
        words: ImportPreviewWord[];
        source: "demo" | "live";
        preferences: Preferences;
      }>("extract", body);
      if (mounted.current)
        showPreview(result.words, result.source, result.preferences);
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function save() {
    if (
      inFlight.current ||
      change.isLocked() ||
      speech.isActive() ||
      !selected.size
    )
      return;
    if (!destination || destinationLoading) return;
    const words = preview
      .filter((_, i) => selected.has(i))
      .map((w) => savedWordFields(savedWord(w, pair) ?? w));
    saveIntoSet(words, source, pair);
  }
  function edit(index: number, key: keyof WordInput, value: string) {
    if (
      (key === "term" || key === "translation") &&
      preview[index][key] !== value &&
      preview[index].example
    )
      setClearedExamples((s) => new Set([...s, index]));
    if (key === "example" && value.trim())
      setClearedExamples((s) => {
        const next = new Set(s);
        next.delete(index);
        return next;
      });
    const next = preview.map((w, i) =>
      i === index
        ? {
            ...w,
            [key]: value,
            ...(w.spelling ? { manuallyEdited: true } : {}),
            ...((key === "term" || key === "translation") && w[key] !== value
              ? { example: "" }
              : {}),
          }
        : w,
    );
    setPreview(next);
    setSelected(
      (s) =>
        new Set(
          [...s].filter(
            (i) =>
              !unresolvedPreview(next[i]) &&
              !duplicate(next[i], pair) &&
              !repeated(next[i], next, i),
          ),
        ),
    );
  }
  return (
    <>
      <div className="page-heading">
        <h1>Add words</h1>
        <p>Type or dictate a word, or import an image or PDF.</p>
      </div>
      <section className="card import-card" {...speech.guards}>
        <fieldset disabled={busy || change.locked} className="import-fields">
          <div className="segmented" aria-label="Import method">
            <button
              aria-pressed={tab === "manual"}
              onClick={() => changeMethod("manual")}
            >
              <Plus size={17} /> Add manually
            </button>
            <button
              aria-pressed={tab === "file"}
              onClick={() => changeMethod("file")}
            >
              <Upload size={17} /> Image or PDF
            </button>
          </div>
          <label>
            Destination set
            <select
              value={destinationId}
              disabled={busy || change.locked}
              onChange={(e) => {
                suggestions.invalidate();
                speech.cancel();
                viewRef.current++;
                setDestinationId(e.target.value);
              }}
            >
              <option value="" disabled>
                Choose a set
              </option>
              {destinationId &&
                !destinations.some((s) => s.id === destinationId) && (
                  <option value={destinationId}>
                    Selected set unavailable
                  </option>
                )}
              {destinations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          {!destinationId && (
            <p role="status">Choose a destination set before adding words.</p>
          )}
          <button
            className="text-link"
            disabled={busy || change.locked}
            onClick={() => {
              suggestions.invalidate();
              speech.cancel();
              viewRef.current++;
              sessionStorage.setItem(
                draftKey,
                JSON.stringify({
                  tab,
                  manual: manualDraft.current,
                  preview,
                  selected: [...selected],
                  source,
                  pair,
                  destinationId,
                }),
              );
              createSet({ state, go });
            }}
          >
            Create set
          </button>
          {destinationLoading && <p role="status">Reading destination set…</p>}
          {destinationError && (
            <div>
              <p className="error" role="alert">
                {destinationError}
              </p>
              <button
                className="text-link"
                onClick={() => {
                  void loadDestinations();
                  void loadDestination(destinationId);
                }}
              >
                Retry destination
              </button>
            </div>
          )}
          <div className="pair-note">
            Learning <strong>{state.preferences.learning}</strong> ·
            translations in <strong>{state.preferences.native}</strong>
          </div>
          {tab === "file" && (
            <>
              <div className="upload-zone">
                <span className="upload-icons">
                  <ImagePlus />
                </span>
                <h3>Choose an image or PDF</h3>
                <p>One file · up to 5 MB</p>
                <label className="secondary file-label">
                  Choose image or PDF
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,image/webp"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
                {file && <span className="pill">{file.name}</span>}
              </div>
              <details className="import-disclosure">
                <summary>File limits and privacy</summary>
                <p>PNG, JPEG or WebP images; PDF. Static images up to 16 MP.</p>
                <p>
                  PDF up to 10 pages and 12,000 text characters. Pages,
                  including scanned images, count toward provider tokens.
                </p>
                <p>
                  Files are validated before processing. Originals are not saved
                  locally.
                </p>
              </details>
            </>
          )}
          {tab === "manual" && (
            <div className="form-grid">
              <div className="word-entry">
                <label htmlFor={wordId}>Word</label>
                <div className="word-input-row">
                  <input
                    id={wordId}
                    ref={wordField}
                    readOnly={dictating}
                    maxLength={100}
                    value={manual.term}
                    onChange={(e) => {
                      suggestions.editWord(e.target.value);
                      changeManual("term", e.target.value);
                    }}
                    onFocus={suggestions.focusWord}
                    onBlur={suggestions.blurWord}
                    onCompositionStart={suggestions.compositionStart}
                    onCompositionEnd={suggestions.compositionEnd}
                  />
                  <WordMic speech={speech} disabled={busy} />
                </div>
              </div>
              <label>
                {meaningLabel(state.preferences)}
                <input
                  maxLength={200}
                  ref={meaningField}
                  value={manual.translation}
                  onChange={(e) => {
                    suggestions.editMeaning();
                    changeManual("translation", e.target.value);
                  }}
                  onFocus={() => suggestions.focusMeaning(meaningDraft())}
                  onBlur={suggestions.blurMeaning}
                  onCompositionStart={suggestions.compositionStart}
                  onCompositionEnd={suggestions.compositionEnd}
                />
              </label>
              <ManualMeaning
                intent={suggestions}
                word={manual.term}
                revision={revision}
                view={viewRef.current}
                profileId={state.profile.id}
                sameLanguage={
                  state.preferences.learning === state.preferences.native
                }
                configured={state.liveConfigured}
                getDraft={meaningDraft}
                apply={(choice, expected) => {
                  const now = meaningDraft();
                  if (
                    now.blocked ||
                    now.meaning.trim() ||
                    now.term !== expected.term ||
                    now.revision !== expected.revision ||
                    now.view !== expected.view ||
                    now.profileId !== expected.profileId
                  )
                    return false;
                  manualDraft.current = {
                    ...manualDraft.current,
                    term: choice.term,
                    translation: choice.meaning,
                  };
                  suggestions.invalidate();
                  revisionRef.current++;
                  setRevision(revisionRef.current);
                  setManual(manualDraft.current);
                  meaningField.current?.focus();
                  return true;
                }}
              />
              <label className="full-width">
                Example sentence
                <input
                  maxLength={400}
                  value={manual.example}
                  onChange={(e) => changeManual("example", e.target.value)}
                />
              </label>
              {dictating && (
                <p role="status" className="hint full-width">
                  {speech.finalizing ? "Finishing dictation…" : "Listening…"}
                </p>
              )}
              {speech.error && (
                <p className="hint full-width" role="status">
                  {speech.error}
                </p>
              )}
              {manual.term.length > 100 && (
                <p className="error full-width" role="alert">
                  Keep the word to 100 characters or fewer. Edit the text to
                  save it.
                </p>
              )}
              <p className="hint full-width">Saved on this device.</p>
            </div>
          )}
          {tab === "file" && (
            <>
              <p className="hint">
                Your file is sent to OpenAI. API charges apply.
              </p>
              {!state.liveConfigured && (
                <p className="hint">
                  File import is unavailable. Add words manually or configure AI
                  in Settings.
                </p>
              )}
            </>
          )}
          <button
            className="primary"
            disabled={
              busy ||
              change.locked ||
              !destination ||
              destinationLoading ||
              dictating ||
              (tab === "file"
                ? !file
                : !manual.term.trim() ||
                  manual.term.length > 100 ||
                  !manual.translation.trim())
            }
            onClick={() =>
              tab === "manual" ? void saveManual() : void extract()
            }
          >
            {busy
              ? tab === "manual"
                ? "Saving…"
                : "Extracting…"
              : tab === "manual"
                ? "Save word"
                : "Preview words"}
          </button>
        </fieldset>
      </section>
      <div {...speech.guards}>
        <SetChangeStatus change={change} />
      </div>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {preview.length > 0 && (
        <section className="card preview-card">
          <fieldset disabled={busy || change.locked} className="import-fields">
            <div className="section-heading">
              <div>
                <h2 ref={previewHeading} tabIndex={-1}>
                  Review before saving
                </h2>
                <p>
                  {pair.learning} → {pair.native}
                  {source === "demo" && (
                    <>
                      {" "}
                      · <strong>Sample words</strong>
                    </>
                  )}
                </p>
              </div>
              <span className="pill">{selected.size} selected</span>
            </div>
            {preview.map((w, i) => (
              <div className="preview-row" key={i}>
                <label className="check-label">
                  <input
                    type="checkbox"
                    aria-label={`Select ${w.term || "word " + (i + 1)}`}
                    disabled={
                      unresolvedPreview(w) ||
                      duplicate(w, pair) ||
                      repeated(w, preview, i)
                    }
                    checked={selected.has(i)}
                    onChange={(e) =>
                      setSelected((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(i);
                        else n.delete(i);
                        return n;
                      })
                    }
                  />
                </label>
                <div className="form-grid">
                  {(unresolvedPreview(w) ||
                    (!w.manuallyEdited &&
                      w.spelling?.status === "corrected")) && (
                    <div className="full-width import-row-note">
                      {unresolvedPreview(w) ? (
                        <>
                          {!w.manuallyEdited &&
                            w.spelling?.status === "uncertain" && (
                              <>
                                <p>
                                  <strong>Not included</strong>
                                </p>
                                <p>{reviewCause(w.reviewCode)}</p>
                              </>
                            )}
                          <p>
                            {w.manuallyEdited || !w.spelling
                              ? missingFieldAction(w)
                              : "Correct the word and meaning, then select it—or leave it out."}
                          </p>
                        </>
                      ) : (
                        <p>
                          Suggested spelling:{" "}
                          <strong>
                            {w.spelling!.originalTerm} → {w.term}
                          </strong>
                        </p>
                      )}
                      {!unresolvedPreview(w) &&
                        !w.manuallyEdited &&
                        w.spelling?.status === "corrected" &&
                        w.spelling.reason && (
                          <details className="import-disclosure">
                            <summary>Why?</summary>
                            <p>{w.spelling.reason}</p>
                          </details>
                        )}
                    </div>
                  )}
                  <label>
                    Word
                    <input
                      value={w.term}
                      maxLength={100}
                      onChange={(e) => edit(i, "term", e.target.value)}
                    />
                  </label>
                  <label>
                    {meaningLabel(state.preferences)}
                    <input
                      value={
                        destinationId && savedWord(w, pair)
                          ? savedWord(w, pair)!.translation
                          : w.translation
                      }
                      readOnly={Boolean(destinationId && savedWord(w, pair))}
                      maxLength={200}
                      onChange={(e) => edit(i, "translation", e.target.value)}
                    />
                  </label>
                  <label className="full-width">
                    Example
                    <input
                      value={w.example}
                      aria-describedby={
                        clearedExamples.has(i) && !w.example
                          ? `${exampleHintId}-${i}`
                          : undefined
                      }
                      maxLength={400}
                      onChange={(e) => edit(i, "example", e.target.value)}
                    />
                  </label>
                  {clearedExamples.has(i) && !w.example && (
                    <p className="hint full-width" id={`${exampleHintId}-${i}`}>
                      Example cleared after editing.
                    </p>
                  )}
                  {destinationId &&
                    savedWord(w, pair) &&
                    !duplicate(w, pair) && (
                      <p className="hint full-width">
                        Existing word reused: {savedWord(w, pair)!.term} —{" "}
                        {savedWord(w, pair)!.translation}. Its saved meaning and
                        example stay unchanged.
                      </p>
                    )}
                  {repeated(w, preview, i) && (
                    <span className="hint full-width">
                      Already in this import
                    </span>
                  )}
                  {duplicate(w, pair) && (
                    <span className="hint full-width">
                      {destinationId ? "Already in this set" : "Already saved"}
                    </span>
                  )}
                </div>
              </div>
            ))}
            <button
              className="primary"
              disabled={
                busy ||
                change.locked ||
                !destination ||
                destinationLoading ||
                !selected.size
              }
              onClick={save}
            >
              {busy
                ? "Saving…"
                : `Save ${selected.size} selected word${selected.size === 1 ? "" : "s"}`}{" "}
            </button>
          </fieldset>
        </section>
      )}
    </>
  );
}
