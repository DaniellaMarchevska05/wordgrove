"use client";
import { meaningLabel } from "./types";
import {
  plainImportPreview,
  savedWordFields,
  unresolvedPreview,
  type ImportPreviewWord,
} from "@/lib/import-review";
import { useProfileApi } from "./profile-context";
import { useEffect, useRef, useState, useId } from "react";
import { FileText, ImagePlus, Mic, Plus, Upload } from "lucide-react";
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
  const exampleHintId = useId();
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const inFlight = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [tab, setTab] = useState<"text" | "file" | "manual">("text");
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"demo" | "live">("demo");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ImportPreviewWord[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [source, setSource] = useState<"demo" | "live" | "manual">("manual");
  const [pair, setPair] = useState<Preferences>(state.preferences);
  const [manual, setManual] = useState<WordInput>(blank);
  const [error, setError] = useState("");
  const [clearedExamples, setClearedExamples] = useState<Set<number>>(
    new Set(),
  );
  const [file, setFile] = useState<File | null>(null);
  const norm = (s: string) =>
    s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  const duplicate = (w: WordInput, p: Preferences) =>
    state.words.some(
      (v) =>
        v.learning === p.learning &&
        v.native === p.native &&
        norm(v.term) === norm(w.term),
    );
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
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      let body: unknown = { text, mode };
      if (tab === "file") {
        if (!file) throw new Error("Choose a file first.");
        const form = new FormData();
        form.append("file", file);
        body = form;
      }
      const result = await api<{
        words: ImportPreviewWord[];
        source: "demo" | "live";
        preferences: Preferences;
      }>("extract", body);
      if (mounted.current)
        showPreview(result.words, result.source, result.preferences);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function save() {
    if (inFlight.current || !selected.size) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ added: number; duplicates: number }>("save", {
        words: preview.filter((_, i) => selected.has(i)).map(savedWordFields),
        source,
        preferences: pair,
      });
      void refresh().catch(() =>
        notify("Words saved. Reload to refresh your collection."),
      );
      notify(
        `${result.added} word${result.added === 1 ? "" : "s"} saved${result.duplicates ? ` · ${result.duplicates} duplicates skipped` : ""}`,
      );
      if (mounted.current) go("Library");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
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
        <p>Add words, or import text, an image, a PDF or a recording.</p>
      </div>
      <section className="card import-card">
        <fieldset disabled={busy} className="import-fields">
          <div className="segmented" aria-label="Import method">
            <button
              aria-pressed={tab === "text"}
              onClick={() => setTab("text")}
            >
              <FileText size={17} /> Paste text
            </button>
            <button
              aria-pressed={tab === "file"}
              onClick={() => setTab("file")}
            >
              <Upload size={17} /> Image, PDF or audio
            </button>
            <button
              aria-pressed={tab === "manual"}
              onClick={() => setTab("manual")}
            >
              <Plus size={17} /> Add manually
            </button>
          </div>
          <div className="pair-note">
            Learning <strong>{state.preferences.learning}</strong> ·
            translations in <strong>{state.preferences.native}</strong>
          </div>
          {tab === "text" && (
            <>
              <label htmlFor="source-text">Text to extract words from</label>
              <textarea
                id="source-text"
                rows={6}
                maxLength={12000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Paste a paragraph, a few sentences, or words you’d love to remember…"
              />
              <div className="row wrap spread">
                <label className="mode-select">
                  Extraction mode
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as typeof mode)}
                  >
                    <option value="demo">
                      Free demo · 6 known sample words
                    </option>
                    <option value="live">Import text · paid</option>
                  </select>
                </label>
                <button
                  className="text-link"
                  onClick={() => {
                    setText(
                      "Nurture a resilient spirit. Wander, catch a glimpse of serendipity, and flourish.",
                    );
                    setMode("demo");
                  }}
                >
                  Use sample text ↗
                </button>
              </div>
              {mode === "demo" && (
                <p className="hint">
                  English → Ukrainian sample. Free and saved locally.
                </p>
              )}
            </>
          )}
          {tab === "file" && (
            <>
              <div className="upload-zone">
                <span className="upload-icons">
                  <ImagePlus />
                  <Mic />
                </span>
                <h3>Choose an image, PDF or recording</h3>
                <p>One file · up to 5 MB</p>
                <label className="secondary file-label">
                  Choose image, PDF or audio
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,image/webp,audio/wav,audio/mpeg,audio/mp4,audio/webm"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
                {file && <span className="pill">{file.name}</span>}
              </div>
              <details className="import-disclosure">
                <summary>File limits and privacy</summary>
                <p>
                  PNG, JPEG or WebP images; PDF; WAV, MP3, M4A or WebM audio.
                  Static images up to 16 MP, audio up to 2 minutes.
                </p>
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
              <label>
                Word
                <input
                  maxLength={100}
                  value={manual.term}
                  onChange={(e) =>
                    setManual({ ...manual, term: e.target.value })
                  }
                />
              </label>
              <label>
                {meaningLabel(state.preferences)}
                <input
                  maxLength={200}
                  value={manual.translation}
                  onChange={(e) =>
                    setManual({ ...manual, translation: e.target.value })
                  }
                />
              </label>
              <label className="full-width">
                Example sentence
                <input
                  maxLength={400}
                  value={manual.example}
                  onChange={(e) =>
                    setManual({ ...manual, example: e.target.value })
                  }
                />
              </label>
              <p className="hint full-width">Free and saved on this device.</p>
            </div>
          )}
          {(tab === "file" || (tab === "text" && mode === "live")) && (
            <>
              <p className="hint">
                {tab === "file" ? "Your file" : "Your text"} is sent to OpenAI.
                API charges apply.
              </p>
              {!state.liveConfigured && (
                <p className="hint">
                  No server key configured. Add words manually or use the free
                  sample.
                </p>
              )}
            </>
          )}
          <button
            className="primary"
            disabled={
              busy ||
              (tab === "text" && !text.trim()) ||
              (tab === "file" && !file) ||
              (tab === "manual" &&
                (!manual.term.trim() || !manual.translation.trim()))
            }
            onClick={() =>
              tab === "manual"
                ? showPreview(
                    plainImportPreview([manual]),
                    "manual",
                    state.preferences,
                  )
                : void extract()
            }
          >
            {busy ? "Extracting…" : "Preview words"}
          </button>
        </fieldset>
      </section>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {preview.length > 0 && (
        <section className="card preview-card">
          <fieldset disabled={busy} className="import-fields">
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
                      value={w.translation}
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
                  {repeated(w, preview, i) && (
                    <span className="hint full-width">
                      Already in this import
                    </span>
                  )}
                  {duplicate(w, pair) && (
                    <span className="hint full-width">Already saved</span>
                  )}
                </div>
              </div>
            ))}
            <button
              className="primary"
              disabled={busy || !selected.size}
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
