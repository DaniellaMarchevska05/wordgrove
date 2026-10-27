"use client";
import { meaningLabel } from "./types";
import WordExample from "./word-example";
import { useProfileApi } from "./profile-context";
import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { type PanelProps, type Word } from "./types";
export default function Library({
  state,
  refresh,
  notify,
  go,
  acceptWord,
  editRequested,
}: PanelProps & { editRequested?: string | null }) {
  const api = useProfileApi();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Word | null>(null);
  const [deleting, setDeleting] = useState<Word | null>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [exampleBusy, setExampleBusy] = useState(false);
  const [error, setError] = useState("");
  const firstField = useRef<HTMLInputElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) firstField.current?.focus();
  }, [editing?.id]);
  const dialog = useRef<HTMLDialogElement>(null);
  const deletion = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!editRequested) return;
    const word = state.words.find(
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
  const current = state.words.filter(
    (w) =>
      w.learning === state.preferences.learning &&
      w.native === state.preferences.native,
  );
  const filtered = current.filter((w) =>
    `${w.term} ${w.translation}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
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
      dialog.current?.close();
      notify("Word updated.");
      void refresh().catch(() =>
        notify("Word updated. Reload to refresh your collection."),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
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
      searchField.current?.focus();
      notify("Word removed. Your practice history is kept.");
      void refresh().catch(() =>
        notify("Word removed. Reload to refresh your collection."),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading row spread wrap">
        <div>
          <h1>Words</h1>
          <p>
            {current.length} words · {state.preferences.learning} →{" "}
            {state.preferences.native}
          </p>
        </div>
        <button className="primary" onClick={() => go("Import")}>
          <Plus size={18} /> Add words
        </button>
      </div>
      <label className="search">
        <Search size={19} />
        <input
          ref={searchField}
          aria-label="Search words"
          placeholder="Search your words…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {!filtered.length ? (
        <div className="card empty">
          <h2>{query ? "No matching words yet" : "No words yet"}</h2>
          <p>
            {query
              ? "Try a different search."
              : "Save your first word to start practicing."}
          </p>
          <button
            className="secondary"
            onClick={() => (query ? setQuery("") : go("Import"))}
          >
            {query ? "Clear search" : "Add your first words"}
          </button>
        </div>
      ) : (
        <div className="word-grid">
          {filtered.map((w) => (
            <article className="card word-card" key={w.id}>
              <div className="row spread">
                <span className={`pill ${w.due <= Date.now() ? "due" : ""}`}>
                  {w.due <= Date.now()
                    ? "Ready to review"
                    : w.interval >= 7
                      ? "7+ day interval"
                      : "Learning"}
                </span>
                <span className="word-actions">
                  <button
                    disabled={busy || exampleBusy}
                    aria-label={`Edit ${w.term}`}
                    onClick={() => {
                      setEditing({ ...w });
                      setError("");
                      dialog.current?.showModal();
                    }}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    disabled={busy || exampleBusy}
                    aria-label={`Delete ${w.term}`}
                    onClick={() => {
                      setDeleting(w);
                      setError("");
                      deletion.current?.showModal();
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </span>
              </div>
              <h2>{w.term}</h2>
              <span className="word-part">{w.part}</span>
              <h3>{w.translation}</h3>
              <p className="example">
                {w.example || "Add an example to make this word your own."}
              </p>
              <div className="word-footer">
                {w.reviews} review{w.reviews === 1 ? "" : "s"}
                {w.source === "demo" && <span>Sample word</span>}
              </div>
            </article>
          ))}
        </div>
      )}
      <dialog
        aria-labelledby="edit-title"
        ref={dialog}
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
                !current.some(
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
