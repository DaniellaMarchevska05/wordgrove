"use client";
import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, Search, Sprout, Trash2, X } from "lucide-react";
import { api, type PanelProps, type Word } from "./types";
export default function Library({ state, refresh, notify, go }: PanelProps) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Word | null>(null);
  const [deleting, setDeleting] = useState<Word | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const firstField = useRef<HTMLInputElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) firstField.current?.focus();
  }, [editing?.id]);
  const dialog = useRef<HTMLDialogElement>(null);
  const deletion = useRef<HTMLDialogElement>(null);
  const current = state.words.filter(
    (w) =>
      w.learning === state.preferences.learning &&
      w.native === state.preferences.native,
  );
  const filtered = current.filter((w) =>
    `${w.term} ${w.translation}`.toLowerCase().includes(query.toLowerCase()),
  );
  async function save() {
    if (!editing) return;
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
      await refresh();
      dialog.current?.close();
      notify("Word updated.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setError("");
    try {
      await api("delete", { id: deleting.id });
      await refresh();
      deletion.current?.close();
      searchField.current?.focus();
      notify("Word removed. Your practice history is kept.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading row spread wrap">
        <div>
          <span className="eyebrow">YOUR COLLECTION OF POSSIBILITIES</span>
          <h1>
            The word garden<span>.</span>
          </h1>
          <p>
            {current.length} words · {state.preferences.learning} →{" "}
            {state.preferences.native}
          </p>
        </div>
        <button className="primary" onClick={() => go("Import")}>
          <Plus size={18} /> Plant words
        </button>
      </div>
      <label className="search">
        <Search size={19} />
        <input
          ref={searchField}
          aria-label="Search words"
          placeholder="Find a word in your garden…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {!filtered.length ? (
        <div className="card empty">
          <Sprout size={42} />
          <h2>
            {query ? "No matching words yet" : "A fresh patch of possibility"}
          </h2>
          <p>
            {query
              ? "Try a different search."
              : "Collect your first words to start growing."}
          </p>
          <button className="secondary" onClick={() => go("Import")}>
            Add your first words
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
                      ? "Flourishing"
                      : "Growing"}
                </span>
                <span className="word-actions">
                  <button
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
                <Sprout size={16} />
                {w.reviews} review{w.reviews === 1 ? "" : "s"}
                <span>
                  {w.source === "demo"
                    ? "Demo fixture"
                    : w.source === "live"
                      ? "AI assisted"
                      : "Your word"}
                </span>
              </div>
            </article>
          ))}
        </div>
      )}
      <dialog
        aria-labelledby="edit-title"
        ref={dialog}
        onCancel={() => setError("")}
      >
        <div className="row spread">
          <h2 id="edit-title">Tend to your word</h2>
          <button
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
                value={editing.term}
                onChange={(e) =>
                  setEditing({ ...editing, term: e.target.value })
                }
              />
            </label>
            <label>
              Translation
              <input
                required
                maxLength={200}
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
                value={editing.example}
                onChange={(e) =>
                  setEditing({ ...editing, example: e.target.value })
                }
              />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              {busy ? "Saving…" : "Save changes"}
            </button>
          </form>
        )}
      </dialog>
      <dialog aria-labelledby="delete-title" ref={deletion}>
        <h2 id="delete-title">Remove “{deleting?.term}”?</h2>
        <p>
          The word will leave your library. Past XP and practice history stay in
          your garden.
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
            onClick={() => deletion.current?.close()}
          >
            Keep word
          </button>
          <button className="danger" disabled={busy} onClick={remove}>
            {busy ? "Removing…" : "Remove word"}
          </button>
        </div>
      </dialog>
    </>
  );
}
