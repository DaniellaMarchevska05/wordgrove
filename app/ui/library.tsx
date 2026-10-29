"use client";
import { meaningLabel } from "./types";
import WordExample from "./word-example";
import { useProfileApi } from "./profile-context";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { type PanelProps, type Word } from "./types";
export default function Library({
  state,
  refresh,
  notify,
  acceptWord,
  editRequested,
  initialWord,
  onClosed,
}: PanelProps & {
  editRequested: string;
  initialWord: Word;
  onClosed: () => void;
}) {
  const api = useProfileApi();
  const [editing, setEditing] = useState<Word | null>(null);
  const [deleting, setDeleting] = useState<Word | null>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [exampleBusy, setExampleBusy] = useState(false);
  const [error, setError] = useState("");
  const firstField = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (editing) firstField.current?.focus();
  }, [editing?.id]);
  const dialog = useRef<HTMLDialogElement>(null);
  const deletion = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!editRequested) return;
    const word = [initialWord].find(
      (w) =>
        w.id === editRequested &&
        w.learning === state.preferences.learning &&
        w.native === state.preferences.native,
    );
    if (word) {
      setEditing({ ...word });
      setError("");
      dialog.current?.showModal();
    }
  }, [editRequested]);
  async function save() {
    if (!editing || inFlight.current || exampleBusy) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await api("edit", {
        id: editing.id,
        term: editing.term,
        translation: editing.translation,
        example: editing.example,
        part: editing.part,
      });
      if (!mounted.current) return;
      dialog.current?.close();
      notify("Word updated.");
      void refresh().catch(
        () =>
          mounted.current &&
          notify("Word updated. Reload to refresh your collection."),
      );
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function remove() {
    if (!deleting || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await api("delete", { id: deleting.id });
      deletion.current?.close();
      if (!mounted.current) return;
      dialog.current?.close();
      notify("Word removed. Your practice history is kept.");
      void refresh().catch(
        () =>
          mounted.current &&
          notify("Word removed. Reload to refresh your collection."),
      );
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <>
      <dialog
        aria-labelledby="edit-title"
        ref={dialog}
        onClose={() => {
          if (mounted.current) onClosed();
        }}
        onCancel={(e) => {
          if (inFlight.current || exampleBusy) e.preventDefault();
          else setError("");
        }}
      >
        <div className="row spread">
          <h2 id="edit-title">Edit word</h2>
          <button
            disabled={busy || exampleBusy}
            aria-label="Close edit dialog"
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label>
              Word
              <input
                ref={firstField}
                autoFocus
                required
                maxLength={100}
                readOnly={busy || exampleBusy}
                value={editing.term}
                onChange={(e) =>
                  setEditing({ ...editing, term: e.target.value })
                }
              />
            </label>
            <label>
              {meaningLabel(state.preferences)}
              <input
                required
                maxLength={200}
                readOnly={busy || exampleBusy}
                value={editing.translation}
                onChange={(e) =>
                  setEditing({ ...editing, translation: e.target.value })
                }
              />
            </label>
            <label>
              Example
              <textarea
                maxLength={400}
                readOnly={busy || exampleBusy}
                value={editing.example}
                onChange={(e) =>
                  setEditing({ ...editing, example: e.target.value })
                }
              />
            </label>
            <WordExample
              key={`${state.profile.id}:${editing.id}`}
              word={editing}
              profileId={state.profile.id}
              liveConfigured={state.liveConfigured}
              currentLevel={state.profile.level}
              disabled={busy}
              dirty={
                ![initialWord].some(
                  (w) =>
                    w.id === editing.id &&
                    w.term === editing.term &&
                    w.translation === editing.translation &&
                    w.example === editing.example &&
                    w.part === editing.part,
                )
              }
              onBusy={setExampleBusy}
              onApplied={(word) => {
                if (!mounted.current) return;
                acceptWord?.(editing.id, word);
                dialog.current?.close();
                setEditing(null);
                notify("Example applied.");
                void refresh().catch(() =>
                  notify("Example applied. Reload to refresh your collection."),
                );
              }}
            />
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button
              type="button"
              className="text-link"
              disabled={busy || exampleBusy}
              onClick={() => {
                setDeleting(editing);
                deletion.current?.showModal();
              }}
            >
              Delete shared word
            </button>
            <button className="primary" disabled={busy || exampleBusy}>
              {busy ? "Saving…" : "Save changes"}
            </button>
          </form>
        )}
      </dialog>
      <dialog
        aria-labelledby="delete-title"
        ref={deletion}
        onCancel={(e) => {
          if (inFlight.current || exampleBusy) e.preventDefault();
        }}
      >
        <h2 id="delete-title">Remove “{deleting?.term}”?</h2>
        <p>
          The word will leave your library. Past XP and practice history stay in
          your local history.
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button
            className="secondary"
            autoFocus
            disabled={busy || exampleBusy}
            onClick={() => deletion.current?.close()}
          >
            Keep word
          </button>
          <button
            className="danger"
            disabled={busy || exampleBusy}
            onClick={remove}
          >
            {busy ? "Removing…" : "Remove word"}
          </button>
        </div>
      </dialog>
    </>
  );
}
