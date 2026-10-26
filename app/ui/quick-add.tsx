"use client";
import { meaningLabel } from "./types";
import { useProfileApi } from "./profile-context";

import { useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { type PanelProps } from "./types";

export default function QuickAdd({ state, refresh, notify, go }: PanelProps) {
  const api = useProfileApi();
  const dialog = useRef<HTMLDialogElement>(null);
  const wordField = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [term, setTerm] = useState("");
  const [translation, setTranslation] = useState("");
  const [example, setExample] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ added: number }>("save", {
        words: [{ term, translation, example, part: "word" }],
        source: "manual",
        preferences: state.preferences,
      });
      dialog.current?.close();
      setTerm("");
      setTranslation("");
      setExample("");
      notify(result.added ? "Word saved." : "This word is already saved.");
      void refresh().catch(() =>
        notify("Word saved. Reload to update your word count."),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <button
        className="silver-primary"
        onClick={() => {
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
      >
        <div className="silver-dialog-heading">
          <h2 id="add-word-title">Add a word</h2>
          <button
            className="silver-close"
            aria-label="Close add word"
            onClick={() => dialog.current?.close()}
            disabled={busy}
          >
            <X size={20} />
          </button>
        </div>
        <p>
          {state.preferences.learning} → {state.preferences.native}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label>
            Word in {state.preferences.learning}
            <input
              ref={wordField}
              autoFocus
              required
              maxLength={100}
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              disabled={busy}
            />
          </label>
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
            disabled={busy || !term.trim() || !translation.trim()}
          >
            {busy ? "Saving…" : "Save word"}
          </button>
        </form>
        <button
          className="silver-link"
          disabled={busy}
          onClick={() => {
            dialog.current?.close();
            go("Import");
          }}
        >
          Import from text, image, PDF or audio
        </button>
      </dialog>
    </>
  );
}
