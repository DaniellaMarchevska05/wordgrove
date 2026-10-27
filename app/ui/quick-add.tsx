"use client";
import { meaningLabel } from "./types";
import { useProfileApi } from "./profile-context";

import { useEffect, useRef, useState, useId } from "react";
import { WordMic, useWordDictation, dictationPrivacy } from "./word-dictation";
import { Plus, X } from "lucide-react";
import { type PanelProps } from "./types";

export default function QuickAdd({ state, refresh, notify, go }: PanelProps) {
  const api = useProfileApi();
  const wordId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const wordField = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [term, setTerm] = useState("");
  const [translation, setTranslation] = useState("");
  const [example, setExample] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const draft = useRef({ term, translation, example });
  draft.current = { term, translation, example };
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const speech = useWordDictation(
    state.preferences.learning,
    wordField,
    (value) => {
      draft.current.term = value;
      setTerm(value);
    },
    () => pending.current,
  );
  const dictating = speech.listening || speech.finalizing;
  function close() {
    if (pending.current) return;
    speech.cancel();
    dialog.current?.close();
  }
  async function save() {
    if (pending.current || speech.isActive()) return;
    const { term, translation, example } = draft.current;
    if (!term.trim() || term.length > 100 || !translation.trim()) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ added: number }>("save", {
        words: [{ term, translation, example, part: "word" }],
        source: "manual",
        preferences: state.preferences,
      });
      if (!mounted.current) return;
      dialog.current?.close();
      setTerm("");
      setTranslation("");
      setExample("");
      notify(result.added ? "Word saved." : "This word is already saved.");
      void refresh().catch(() =>
        notify("Word saved. Reload to update your word count."),
      );
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <>
      <button
        className="silver-primary"
        onClick={() => {
          if (pending.current) return;
          speech.cancel();
          setError("");
          dialog.current?.showModal();
          wordField.current?.focus();
        }}
      >
        <Plus size={18} /> Add a word
      </button>
      <dialog
        className="silver-dialog"
        ref={dialog}
        aria-labelledby="add-word-title"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClose={() => {
          if (!dialog.current?.open) speech.cancel();
        }}
      >
        <div className="silver-dialog-heading">
          <h2 id="add-word-title">Add a word</h2>
          <button
            className="silver-close"
            aria-label="Close add word"
            onClick={close}
            disabled={busy}
          >
            <X size={20} />
          </button>
        </div>
        <p>
          {state.preferences.learning} → {state.preferences.native}
        </p>
        <form
          {...speech.guards}
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="word-entry">
            <label htmlFor={wordId}>Word in {state.preferences.learning}</label>
            <div className="word-input-row">
              <input
                id={wordId}
                ref={wordField}
                autoFocus
                required
                maxLength={100}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                readOnly={busy || dictating}
              />
              <WordMic speech={speech} disabled={busy} />
            </div>
          </div>
          {dictating && (
            <p role="status" className="hint">
              {speech.finalizing ? "Finishing dictation…" : "Listening…"}
            </p>
          )}
          <p className="hint">{dictationPrivacy}</p>
          {speech.error && <p role="status">{speech.error}</p>}
          {term.length > 100 && (
            <p className="silver-error" role="alert">
              Keep the word to 100 characters or fewer. Edit the text to save
              it.
            </p>
          )}
          <label>
            {meaningLabel(state.preferences)} in {state.preferences.native}
            <input
              required
              maxLength={200}
              value={translation}
              onChange={(e) => setTranslation(e.target.value)}
              disabled={busy}
            />
          </label>
          <label>
            Example sentence <span className="silver-optional">Optional</span>
            <input
              maxLength={400}
              value={example}
              onChange={(e) => setExample(e.target.value)}
              disabled={busy}
            />
          </label>
          {error && (
            <p className="silver-error" role="alert">
              {error}
            </p>
          )}
          <button
            className="silver-primary"
            disabled={
              busy ||
              dictating ||
              term.length > 100 ||
              !term.trim() ||
              !translation.trim()
            }
          >
            {busy ? "Saving…" : "Save word"}
          </button>
        </form>
        <button
          className="silver-link"
          disabled={busy}
          onClick={() => {
            if (pending.current) return;
            close();
            go("Import");
          }}
        >
          Import an image or PDF
        </button>
      </dialog>
    </>
  );
}
