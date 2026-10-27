"use client";
import ManualMeaning, { type MeaningDraft } from "./manual-meaning";
import { useMeaningIntent } from "./meaning-preferences";
import { meaningLabel } from "./types";
import { useProfileApi } from "./profile-context";

import { useEffect, useRef, useState, useId } from "react";
import { WordMic, useWordDictation } from "./word-dictation";
import { Plus, X } from "lucide-react";
import { type PanelProps } from "./types";

export default function QuickAdd({ state, refresh, notify, go }: PanelProps) {
  const api = useProfileApi();
  const suggestions = useMeaningIntent();
  const wordId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const wordField = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const meaningField = useRef<HTMLInputElement>(null),
    revisionRef = useRef(0),
    viewRef = useRef(0);
  const [revision, setRevision] = useState(0),
    [open, setOpen] = useState(false);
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
      suggestions.invalidate();
      changeTerm(value);
    },
    () => pending.current,
  );
  const dictating = speech.listening || speech.finalizing;
  useEffect(() => {
    if (dictating) suggestions.invalidate();
  }, [dictating]);
  function changeTerm(value: string) {
    draft.current.term = value;
    revisionRef.current++;
    setRevision(revisionRef.current);
    setTerm(value);
  }
  function meaningDraft(): MeaningDraft {
    return {
      term: draft.current.term,
      meaning: draft.current.translation,
      revision: revisionRef.current,
      view: viewRef.current,
      profileId: state.profile.id,
      blocked: pending.current || speech.isActive(),
      meaningFocused:
        typeof document !== "undefined" &&
        document.activeElement === meaningField.current,
    };
  }

  function close() {
    if (pending.current) return;
    suggestions.invalidate();
    viewRef.current++;
    setOpen(false);
    speech.cancel();
    dialog.current?.close();
  }
  async function save() {
    if (pending.current || speech.isActive()) return;
    const { term, translation, example } = draft.current;
    if (!term.trim() || term.length > 100 || !translation.trim()) return;
    suggestions.invalidate();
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
      viewRef.current++;
      setOpen(false);
      dialog.current?.close();
      draft.current = { term: "", translation: "", example: "" };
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
          viewRef.current++;
          setOpen(true);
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
          if (!dialog.current?.open) {
            viewRef.current++;
            setOpen(false);
            speech.cancel();
          }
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
                onChange={(e) => {
                  suggestions.editWord(e.target.value);
                  changeTerm(e.target.value);
                }}
                onFocus={suggestions.focusWord}
                onBlur={suggestions.blurWord}
                onCompositionStart={suggestions.compositionStart}
                onCompositionEnd={suggestions.compositionEnd}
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
              ref={meaningField}
              value={translation}
              onFocus={() => suggestions.focusMeaning(meaningDraft())}
              onBlur={suggestions.blurMeaning}
              onCompositionStart={suggestions.compositionStart}
              onCompositionEnd={suggestions.compositionEnd}
              onChange={(e) => {
                suggestions.editMeaning();
                draft.current.translation = e.target.value;
                revisionRef.current++;
                setRevision(revisionRef.current);
                setTranslation(e.target.value);
              }}
              disabled={busy}
            />
          </label>
          {open && (
            <ManualMeaning
              intent={suggestions}
              word={term}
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
                draft.current = {
                  ...draft.current,
                  term: choice.term,
                  translation: choice.meaning,
                };
                suggestions.invalidate();
                revisionRef.current++;
                setRevision(revisionRef.current);
                setTerm(choice.term);
                setTranslation(choice.meaning);
                meaningField.current?.focus();
                return true;
              }}
            />
          )}
          <label>
            Example sentence <span className="silver-optional">Optional</span>
            <input
              maxLength={400}
              value={example}
              onChange={(e) => {
                draft.current.example = e.target.value;
                setExample(e.target.value);
              }}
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
