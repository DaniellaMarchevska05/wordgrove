"use client";
import { message, type MessageValue } from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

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
  const { t, present, date, number } = useI18n();

  const api = useProfileApi();
  const [editing, setEditing] = useState<Word | null>(null);
  const [deleting, setDeleting] = useState<Word | null>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [exampleBusy, setExampleBusy] = useState(false);
  const [error, setError] = useState<MessageValue>("");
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
      notify(message("library.wordUpdated"));
      void refresh().catch(
        () =>
          mounted.current &&
          notify(message("library.wordUpdatedReloadToRefreshYourCollection")),
      );
    } catch (e) {
      if (mounted.current) setError(e as Error);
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
      notify(message("library.wordRemovedYourPracticeHistoryIsKept"));
      void refresh().catch(
        () =>
          mounted.current &&
          notify(message("library.wordRemovedReloadToRefreshYourCollection")),
      );
    } catch (e) {
      if (mounted.current) setError(e as Error);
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
          <h2 id="edit-title">{t("library.editWord")}</h2>
          <button
            disabled={busy || exampleBusy}
            aria-label={t("library.closeEditDialog")}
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
              {t("importer.word_51f06")}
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
              {present(meaningLabel(state.preferences))}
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
              {t("importer.example")}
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
                notify(message("library.exampleApplied"));
                void refresh().catch(() =>
                  notify(
                    message(
                      "library.exampleAppliedReloadToRefreshYourCollection",
                    ),
                  ),
                );
              }}
            />
            {error && (
              <p className="error" role="alert">
                {present(error)}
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
              {t("library.deleteSharedWord")}
            </button>
            <button className="primary" disabled={busy || exampleBusy}>
              {busy ? t("settings.saving") : t("library.saveChanges")}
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
        <h2 id="delete-title">
          {t("library.remove")}
          {deleting?.term}”?
        </h2>
        <p>{t("library.theWordWillLeaveYourLibraryPast")}</p>
        {error && (
          <p className="error" role="alert">
            {present(error)}
          </p>
        )}
        <div className="row">
          <button
            className="secondary"
            autoFocus
            disabled={busy || exampleBusy}
            onClick={() => deletion.current?.close()}
          >
            {t("library.keepWord")}
          </button>
          <button
            className="danger"
            disabled={busy || exampleBusy}
            onClick={remove}
          >
            {busy ? t("library.removing") : t("library.removeWord")}
          </button>
        </div>
      </dialog>
    </>
  );
}
