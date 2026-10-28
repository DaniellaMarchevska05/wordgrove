"use client";
import { useEffect, useRef, useState } from "react";
import { profileKey, useProfileApi } from "./profile-context";
import { type PanelProps, type Word } from "./types";
import type {
  VocabularySetView,
  VocabularySet,
  SetMutationResult,
} from "@/lib/vocabulary-sets";
import {
  useSetMutation,
  SetChangeStatus,
  type PendingSetChange,
} from "./use-set-mutation";
import SetWordRow, { type SetDraftRow } from "./set-word-row";
import Library from "./library";
type Summary = VocabularySet & { wordCount: number };
const blankRow = (): SetDraftRow => ({
  rowId: crypto.randomUUID(),
  term: "",
  translation: "",
  example: "",
  part: "word",
});
export default function VocabularySets(props: PanelProps) {
  const api = useProfileApi(),
    profile = props.state.profile.id;
  const [view, setView] = useState<"sets" | "all">("sets"),
    [list, setList] = useState<Summary[]>([]),
    [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(""),
    [set, setSet] = useState<VocabularySetView | null>(null),
    [opening, setOpening] = useState(false),
    [create, setCreate] = useState(false),
    [title, setTitle] = useState(""),
    [rename, setRename] = useState(""),
    [rows, setRows] = useState<SetDraftRow[]>([]),
    [links, setLinks] = useState<string[]>([]),
    [addingExisting, setAddingExisting] = useState(false),
    [addingRows, setAddingRows] = useState(false),
    [selected, setSelected] = useState<string[]>([]),
    [message, setMessage] = useState(""),
    [editWord, setEditWord] = useState<string | null>(null),
    [, setActivity] = useState(0);
  const current = useRef(set),
    rowsRef = useRef(rows),
    viewRef = useRef(view),
    mounted = useRef(true),
    generation = useRef(0),
    activeSpeech = useRef(new Map<string, () => boolean>()),
    firstNew = useRef<HTMLDivElement>(null),
    addRowButton = useRef<HTMLButtonElement>(null),
    createField = useRef<HTMLInputElement>(null),
    held = useRef(new Set<string>());
  current.current = set;
  viewRef.current = view;
  const draftKey = (id: string) => `wordgrove-set-draft:${profile}:${id}`;
  const hasSpeech = () => [...activeSpeech.current.values()].some((fn) => fn());
  async function reloadList() {
    setLoadError("");
    try {
      const data = await api<Summary[]>("vocabulary-sets");
      if (mounted.current) setList(data);
    } catch (e) {
      if (mounted.current) setLoadError((e as Error).message);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }
  function writeRows(value: SetDraftRow[]) {
    rowsRef.current = value;
    setRows(value);
    if (current.current)
      sessionStorage.setItem(
        draftKey(current.current.id),
        JSON.stringify(value),
      );
  }
  function restoreRows(id: string) {
    let value: SetDraftRow[] = [];
    try {
      const raw = JSON.parse(sessionStorage.getItem(draftKey(id)) || "[]");
      if (
        Array.isArray(raw) &&
        raw.length <= 100 &&
        new Set(raw.map((r) => r.rowId)).size === raw.length
      )
        value = raw
          .filter(
            (r) =>
              typeof r.rowId === "string" &&
              /^[a-f0-9-]{36}$/i.test(r.rowId) &&
              typeof r.term === "string" &&
              r.term.length <= 20000 &&
              typeof r.translation === "string" &&
              r.translation.length <= 200 &&
              typeof r.example === "string" &&
              r.example.length <= 400 &&
              typeof r.part === "string",
          )
          .map((r) => ({
            rowId: r.rowId,
            term: r.term,
            translation: r.translation,
            example: r.example,
            part: r.part,
          }));
    } catch {
      setMessage(
        "Some saved draft rows could not be restored. Saved words are unchanged.",
      );
    }
    rowsRef.current = value;
    setRows(value);
    setAddingRows(value.length > 0);
  }
  function adopt(value: VocabularySetView | null) {
    const previous = current.current,
      same = previous?.id === value?.id;
    current.current = value;
    setSet(value);
    if (value) {
      setRename((old) =>
        same && previous && old !== previous.title ? old : value.title,
      );
      setLinks(value.words.map((w) => w.id));
      setSelected((ids) =>
        same && previous?.words.length
          ? ids
          : value.words.slice(0, 10).map((w) => w.id),
      );
    }
  }
  function saved(value: SetMutationResult, payload: PendingSetChange) {
    const wasCurrent = current.current?.id === value.receipt.setId,
      wasCreate =
        payload.body.operation === "create" &&
        create &&
        viewRef.current === "sets" &&
        !current.current;
    if (wasCurrent || wasCreate) {
      adopt(value.current);
      if (wasCreate && value.current) {
        restoreRows(value.current.id);
        if (!rowsRef.current.length) writeRows([blankRow()]);
        setAddingRows(true);
        setCreate(false);
        sessionStorage.removeItem(`wordgrove-set-title:${profile}`);
        requestAnimationFrame(() =>
          firstNew.current?.querySelector<HTMLInputElement>("input")?.focus(),
        );
      }
    }
    if (payload.route === "save") {
      sessionStorage.removeItem(draftKey(value.receipt.setId));
      if (wasCurrent) {
        rowsRef.current = [];
        setRows([]);
        setAddingRows(false);
      }
      setMessage(
        value.current
          ? "Words saved to the set."
          : "Words were saved; the set was later removed.",
      );
    } else
      setMessage(
        value.current
          ? "Set saved."
          : "Set deleted. Your words are still in All words.",
      );
    void reloadList();
    void props
      .refresh()
      .catch(() => props.notify("Change saved. Reload to refresh All words."));
  }
  const change = useSetMutation(profile, saved, () => {
    if (current.current) void openSet(current.current.id, false);
  });
  async function openSet(id: string, restore = true, consumeHandoff = false) {
    if (restore) change.invalidateFocus();
    const op = ++generation.current;
    setOpening(true);
    setLoadError("");
    setMessage("");
    try {
      const value = await api<VocabularySetView | null>(
        `vocabulary-set?id=${id}`,
      );
      if (!mounted.current || op !== generation.current) return;
      adopt(value);
      if (
        consumeHandoff &&
        sessionStorage.getItem(`wordgrove-open-set:${profile}`) === id
      )
        sessionStorage.removeItem(`wordgrove-open-set:${profile}`);
      setCreate(false);
      setAddingExisting(false);
      if (value && restore) restoreRows(id);
      if (!value)
        setMessage("This set was deleted. Your words remain in All words.");
    } catch (e) {
      if (mounted.current && op === generation.current)
        setLoadError((e as Error).message);
    } finally {
      if (mounted.current && op === generation.current) setOpening(false);
    }
  }
  useEffect(() => {
    mounted.current = true;
    void reloadList();
    try {
      setTitle(sessionStorage.getItem(`wordgrove-set-title:${profile}`) || "");
      const id = sessionStorage.getItem(`wordgrove-open-set:${profile}`);
      if (id) {
        void openSet(id, true, true);
      }
    } catch {}
    const release = (e: KeyboardEvent) => held.current.delete(e.key),
      clear = () => held.current.clear();
    window.addEventListener("keyup", release);
    window.addEventListener("blur", clear);
    return () => {
      mounted.current = false;
      generation.current++;
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", clear);
    };
  }, [profile]);
  const currentWords = props.state.words.filter(
    (w) =>
      w.learning === props.state.preferences.learning &&
      w.native === props.state.preferences.native,
  );
  function mutate(body: Record<string, unknown>) {
    if (change.isLocked() || hasSpeech()) return;
    change.start("vocabulary-set-mutate", body);
  }
  function focusRow(id: string | null, setId: string) {
    requestAnimationFrame(() => {
      if (!mounted.current || current.current?.id !== setId) return;
      const field = id
        ? firstNew.current?.querySelector<HTMLInputElement>(
            `[data-row-id="${id}"] input`,
          )
        : null;
      (field ?? addRowButton.current)?.focus();
    });
  }
  function addRow() {
    if (change.isLocked() || rowsRef.current.length >= 100 || !current.current)
      return;
    const row = blankRow();
    writeRows([...rowsRef.current, row]);
    setAddingRows(true);
    focusRow(row.rowId, current.current.id);
  }
  function removeRow(id: string) {
    if (change.isLocked() || !current.current) return;
    const index = rowsRef.current.findIndex((r) => r.rowId === id),
      next = rowsRef.current.filter((r) => r.rowId !== id);
    writeRows(next);
    focusRow(
      next[Math.min(index, next.length - 1)]?.rowId ?? null,
      current.current.id,
    );
  }
  function saveRows() {
    if (!current.current || change.isLocked() || hasSpeech()) return;
    const value = rowsRef.current;
    if (
      !value.length ||
      value.some(
        (r) => !r.term.trim() || r.term.length > 100 || !r.translation.trim(),
      )
    )
      return;
    change.start("save", {
      setId: current.current.id,
      setRevision: current.current.revision,
      words: value.map(({ rowId, ...word }) => word),
      source: "manual",
      preferences: props.state.preferences,
    });
  }
  async function learn() {
    if (!set || !selected.length || selected.length > 20 || hasSpeech()) return;
    setOpening(true);
    try {
      await props.refresh();
      if (selected.some((id) => !set.words.some((word) => word.id === id))) {
        throw new Error("Review the changed selection before learning.");
      }
      sessionStorage.setItem(
        `wordgrove-lesson-selection:${profile}`,
        JSON.stringify({
          profileId: profile,
          wordIds: set.words
            .map((word) => word.id)
            .filter((id) => selected.includes(id)),
          name: set.title,
        }),
      );
      props.go("Lesson");
    } catch (e) {
      setMessage(
        "Your set is saved. Could not open the lesson; try Learn again.",
      );
    } finally {
      if (mounted.current) setOpening(false);
    }
  }
  const guards = {
    onKeyDownCapture: (e: React.KeyboardEvent<HTMLElement>) => {
      if (!["Enter", " "].includes(e.key)) return;
      if (e.nativeEvent.isComposing) {
        if (e.key === "Enter") e.preventDefault();
        return;
      }
      const action =
        e.target instanceof HTMLButtonElement ||
        (e.key === "Enter" && e.target instanceof HTMLInputElement);
      if (held.current.has(e.key) || (e.repeat && action)) {
        e.preventDefault();
        e.stopPropagation();
      } else if (action) held.current.add(e.key);
    },
    onClickCapture: (e: React.MouseEvent<HTMLElement>) => {
      if (
        e.detail > 1 &&
        e.target instanceof Element &&
        e.target.closest("button")
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
  };
  return (
    <div className="vocabulary-sets" {...guards}>
      <nav className="segmented" aria-label="Words view">
        <button
          aria-pressed={view === "sets"}
          onClick={() => {
            setView("sets");
            setEditWord(null);
          }}
        >
          Sets
        </button>
        <button
          aria-pressed={view === "all"}
          onClick={() => {
            change.invalidateFocus();
            setView("all");
          }}
        >
          All words
        </button>
      </nav>
      <SetChangeStatus change={change} />
      {view === "all" ? (
        <Library {...props} editRequested={editWord} />
      ) : (
        <>
          {!set && (
            <div className="page-heading row spread wrap">
              <div>
                <h1>Words</h1>
                <p>
                  Sets · {props.state.preferences.learning} →{" "}
                  {props.state.preferences.native}
                </p>
              </div>
              <div className="row wrap">
                <button
                  className="primary"
                  disabled={change.locked || hasSpeech()}
                  onClick={() => {
                    setCreate(true);
                    requestAnimationFrame(() => createField.current?.focus());
                  }}
                >
                  Create set
                </button>
                <button
                  className="secondary"
                  onClick={() => props.go("Import")}
                >
                  Add words
                </button>
              </div>
            </div>
          )}
          {loadError && (
            <div className="error" role="alert">
              {loadError}
              <button
                className="secondary"
                onClick={() =>
                  current.current
                    ? void openSet(current.current.id)
                    : void reloadList()
                }
              >
                Retry sets
              </button>
            </div>
          )}
          {message && <p role="status">{message}</p>}
          {(loading || opening) && <p role="status">Loading sets…</p>}
          {create && !set && (
            <form
              className="card"
              onSubmit={(e) => {
                e.preventDefault();
                mutate({ operation: "create", title });
              }}
            >
              <label>
                Set title
                <input
                  ref={createField}
                  maxLength={80}
                  value={title}
                  readOnly={change.locked}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    sessionStorage.setItem(
                      `wordgrove-set-title:${profile}`,
                      e.target.value,
                    );
                  }}
                />
              </label>
              <div className="row wrap">
                <button
                  className="primary"
                  disabled={change.locked || !title.trim()}
                >
                  Create
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setCreate(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
          {!set && !create && !opening && (
            <>
              <div className="set-card-grid">
                {list.map((s) => (
                  <article className="card" key={s.id}>
                    <h2>{s.title}</h2>
                    <p>
                      {s.wordCount} word{s.wordCount === 1 ? "" : "s"}
                    </p>
                    <button
                      className="secondary"
                      onClick={() => void openSet(s.id)}
                    >
                      Open {s.title}
                    </button>
                  </article>
                ))}
              </div>
              {!list.length && !loading && !loadError && (
                <div className="card empty">
                  <h2>Create your first set</h2>
                  <p>
                    Group words you want to learn together. Existing words stay
                    in All words.
                  </p>
                  <button
                    className="primary"
                    onClick={() => {
                      setCreate(true);
                      requestAnimationFrame(() => createField.current?.focus());
                    }}
                  >
                    Create a set
                  </button>
                </div>
              )}
            </>
          )}
          {set && (
            <section className="set-detail" aria-label={`Set ${set.title}`}>
              <button
                className="text-link"
                onClick={() => {
                  change.invalidateFocus();
                  adopt(null);
                  writeRows([]);
                  setAddingRows(false);
                }}
              >
                Back to sets
              </button>
              <div className="page-heading row spread wrap">
                <div>
                  <h1>{set.title}</h1>
                  <p>
                    {props.state.preferences.learning} →{" "}
                    {props.state.preferences.native} ·{" "}
                    {set.words.length
                      ? `${selected.length} of ${set.words.length} selected`
                      : "Add your first words below."}
                  </p>
                </div>
                {set.words.length > 0 && (
                  <div className="row">
                    <button
                      className="primary"
                      disabled={
                        !selected.length ||
                        selected.length > 20 ||
                        selected.some(
                          (id) => !set.words.some((word) => word.id === id),
                        ) ||
                        opening ||
                        change.locked ||
                        hasSpeech()
                      }
                      onClick={() => void learn()}
                    >
                      Learn {selected.length} words
                    </button>
                    <button
                      className="secondary"
                      disabled={opening || change.locked || hasSpeech()}
                      onClick={() => {
                        try {
                          sessionStorage.setItem(
                            profileKey("wordgrove-talk-set", profile),
                            set.id,
                          );
                          props.go("Tutor");
                        } catch {
                          setMessage(
                            "Could not open Talk with this set. Try again after allowing local storage.",
                          );
                        }
                      }}
                    >
                      Talk with Pippa
                    </button>
                  </div>
                )}
              </div>
              {set.words.length > 0 && (
                <details className="set-selection-details">
                  <summary>
                    Choose lesson words ({selected.length} of {set.words.length}
                    )
                  </summary>
                  <p>
                    Default up to 10. Choose 1–20 for this lesson; every
                    selected word stays included.
                  </p>
                  <div className="set-selection">
                    {set.words.map((w) => (
                      <label className="checkbox" key={w.id}>
                        <input
                          type="checkbox"
                          value={w.id}
                          checked={selected.includes(w.id)}
                          onChange={(e) =>
                            setSelected((ids) =>
                              e.target.checked
                                ? [...ids, w.id]
                                : ids.filter((id) => id !== w.id),
                            )
                          }
                        />
                        {w.term}
                      </label>
                    ))}
                  </div>
                  {selected.some(
                    (id) => !set.words.some((w) => w.id === id),
                  ) && (
                    <p role="alert">
                      A selected word was removed. Review your selection; no
                      words will be dropped automatically.
                    </p>
                  )}
                  <button
                    className="text-link"
                    onClick={() =>
                      setSelected(set.words.slice(0, 10).map((w) => w.id))
                    }
                  >
                    Use first {Math.min(10, set.words.length)} words
                  </button>
                  {selected.length > 20 && (
                    <p role="alert">
                      Choose at most 20; none will be dropped automatically.
                    </p>
                  )}
                </details>
              )}
              <details className="set-options">
                <summary>Set options</summary>
                <label>
                  Set title
                  <input
                    maxLength={80}
                    value={rename}
                    readOnly={change.locked}
                    onChange={(e) => setRename(e.target.value)}
                  />
                </label>
                <div className="row wrap">
                  <button
                    className="secondary"
                    disabled={
                      change.locked || !rename.trim() || rename === set.title
                    }
                    onClick={() =>
                      mutate({
                        operation: "rename",
                        setId: set.id,
                        expectedRevision: set.revision,
                        title: rename,
                      })
                    }
                  >
                    Save title
                  </button>
                  <button
                    className="text-link"
                    disabled={change.locked || hasSpeech()}
                    onClick={() =>
                      mutate({
                        operation: "delete",
                        setId: set.id,
                        expectedRevision: set.revision,
                      })
                    }
                  >
                    Delete set · keep words
                  </button>
                </div>
              </details>
              <div className="card">
                <h2>Words in this set</h2>
                {!set.words.length && (
                  <p>
                    No words yet. Add a word below or link an existing word.
                  </p>
                )}
                <ol className="set-member-list">
                  {set.words.map((w, i) => (
                    <li key={w.id}>
                      <div className="set-member-text">
                        <strong>{w.term}</strong>
                        <span>{w.translation}</span>
                      </div>
                      <details>
                        <summary aria-label={`Options for ${w.term}`}>
                          Options
                        </summary>
                        <div className="row wrap">
                          <button
                            className="text-link"
                            disabled={change.locked}
                            onClick={() =>
                              mutate({
                                operation: "members",
                                setId: set.id,
                                expectedRevision: set.revision,
                                wordIds: set.words
                                  .filter((v) => v.id !== w.id)
                                  .map((v) => v.id),
                              })
                            }
                            aria-label={`Remove ${w.term} from set`}
                          >
                            Remove from set
                          </button>
                          <button
                            className="text-link"
                            onClick={() => {
                              void props
                                .refresh()
                                .then(() => {
                                  setEditWord(w.id);
                                  setView("all");
                                })
                                .catch(() =>
                                  setMessage(
                                    "Could not refresh the shared word. Try again.",
                                  ),
                                );
                            }}
                          >
                            Edit shared word {w.term}
                          </button>
                          {i > 0 && (
                            <button
                              className="text-link"
                              disabled={change.locked}
                              aria-label={`Move ${w.term} up`}
                              onClick={() => {
                                const ids = set.words.map((v) => v.id);
                                [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
                                mutate({
                                  operation: "members",
                                  setId: set.id,
                                  expectedRevision: set.revision,
                                  wordIds: ids,
                                });
                              }}
                            >
                              Move up
                            </button>
                          )}
                        </div>
                      </details>
                    </li>
                  ))}
                </ol>
              </div>
              <details
                className="card set-add"
                open={addingRows}
                onToggle={(e) => {
                  if (e.currentTarget.open !== addingRows)
                    setAddingRows(e.currentTarget.open);
                }}
              >
                <summary>Add words</summary>
                {addingRows && (
                  <div ref={firstNew}>
                    {rows.map((row, i) => (
                      <SetWordRow
                        key={row.rowId}
                        row={row}
                        index={i}
                        props={props}
                        locked={change.locked}
                        isLocked={change.isLocked}
                        onActivity={() => setActivity((v) => v + 1)}
                        register={(id, active) => {
                          active
                            ? activeSpeech.current.set(id, active)
                            : activeSpeech.current.delete(id);
                          if (mounted.current) setActivity((v) => v + 1);
                        }}
                        onChange={(next) =>
                          writeRows(
                            rowsRef.current.map((v) =>
                              v.rowId === next.rowId ? next : v,
                            ),
                          )
                        }
                        onRemove={() => removeRow(row.rowId)}
                      />
                    ))}
                    <div className="row wrap">
                      <button
                        className="secondary"
                        ref={addRowButton}
                        disabled={change.locked || rows.length >= 100}
                        onClick={addRow}
                      >
                        Add another word
                      </button>
                      <button
                        className="primary"
                        disabled={
                          change.locked ||
                          hasSpeech() ||
                          !rows.length ||
                          rows.some(
                            (r) =>
                              !r.term.trim() ||
                              r.term.length > 100 ||
                              !r.translation.trim(),
                          )
                        }
                        onClick={saveRows}
                      >
                        Save words
                      </button>
                      <button
                        className="text-link"
                        disabled={change.locked || hasSpeech()}
                        onClick={() => writeRows([])}
                      >
                        Clear new rows
                      </button>
                    </div>
                  </div>
                )}
              </details>
              <details
                className="card set-existing"
                onToggle={(e) => {
                  if (e.currentTarget.open)
                    setLinks(set.words.map((w) => w.id));
                }}
              >
                <summary>Add existing words</summary>
                <p>
                  Shared words keep one meaning and review schedule. Editing one
                  affects every set.
                </p>
                {currentWords.map((w) => (
                  <label className="checkbox" key={w.id}>
                    <input
                      type="checkbox"
                      checked={links.includes(w.id)}
                      disabled={change.locked}
                      onChange={(e) =>
                        setLinks((ids) =>
                          e.target.checked
                            ? [...ids, w.id]
                            : ids.filter((id) => id !== w.id),
                        )
                      }
                    />
                    {w.term} — {w.translation}
                  </label>
                ))}
                {links.length > 100 && (
                  <p role="alert">Choose at most 100 words.</p>
                )}
                <button
                  className="secondary"
                  disabled={change.locked || links.length > 100}
                  onClick={() =>
                    mutate({
                      operation: "members",
                      setId: set.id,
                      expectedRevision: set.revision,
                      wordIds: links,
                    })
                  }
                >
                  Save membership ({links.length})
                </button>
              </details>
              <button
                className="text-link"
                disabled={change.locked || hasSpeech()}
                onClick={() => {
                  sessionStorage.setItem(
                    `wordgrove-import-set:${profile}`,
                    JSON.stringify({
                      id: set.id,
                      revision: set.revision,
                      title: set.title,
                    }),
                  );
                  props.go("Import");
                }}
              >
                Import image or PDF to set
              </button>
            </section>
          )}
        </>
      )}
    </div>
  );
}
