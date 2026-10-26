"use client";
import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { languages, type Preferences } from "@/lib/validation";
import type { LearningProfile } from "./types";
export type JourneyResult = "opened" | "not-opened" | "unknown";
export default function ProfileSwitcher({
  profiles,
  current,
  busy,
  onSwitch,
  onCreate,
}: {
  profiles: LearningProfile[];
  current?: LearningProfile;
  busy: boolean;
  onSwitch: (id: string) => Promise<JourneyResult>;
  onCreate: (pair: Preferences) => Promise<JourneyResult>;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    first = useRef<HTMLSelectElement>(null),
    pending = useRef(false);
  const buttons = useRef(new Map<string, HTMLButtonElement>()),
    switching = useRef(false),
    keyboardTarget = useRef<string | null>(null);
  useEffect(() => {
    if (!busy && keyboardTarget.current) {
      const id = keyboardTarget.current;
      keyboardTarget.current = null;
      requestAnimationFrame(() =>
        buttons.current.get(id)?.focus({ preventScroll: true }),
      );
    }
  }, [busy, current?.id]);
  const [learning, setLearning] = useState(""),
    [native, setNative] = useState(""),
    [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  async function add() {
    if (pending.current || busy || !learning || !native) return;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await onCreate({ learning, native } as Preferences);
      if (result === "not-opened") {
        setError(
          `The ${learning} profile was not opened. Your choices are kept; try again.`,
        );
        return;
      }
      dialog.current?.close();
      if (result === "opened") {
        setLearning("");
        setNative("");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  return (
    <>
      <div className="profile-bar" role="group" aria-label="Learning profiles">
        {profiles.map((p) => {
          const ambiguous = profiles.some(
            (other) => other.id !== p.id && other.learning === p.learning,
          );
          return (
            <button
              key={p.id}
              className="profile-button"
              aria-pressed={current?.id === p.id}
              aria-label={`${p.learning} · meanings in ${p.native}`}
              title={`${p.learning} · meanings in ${p.native}`}
              ref={(node) => {
                if (node) buttons.current.set(p.id, node);
                else buttons.current.delete(p.id);
              }}
              disabled={busy}
              onClick={(e) => {
                if (busy || switching.current || current?.id === p.id) return;
                const keyboard = e.detail === 0;
                if (keyboard) keyboardTarget.current = p.id;
                switching.current = true;
                void onSwitch(p.id)
                  .then((result) => {
                    if (keyboard)
                      requestAnimationFrame(() => {
                        if (result === "unknown")
                          document
                            .getElementById("profile-sync-retry")
                            ?.focus();
                        else
                          buttons.current
                            .get(p.id)
                            ?.focus({ preventScroll: true });
                      });
                  })
                  .finally(() => {
                    switching.current = false;
                  });
              }}
            >
              {p.learning}
              {ambiguous && <span> · {p.native}</span>}
            </button>
          );
        })}
        <button
          className="profile-add"
          aria-label="Add learning profile"
          disabled={busy}
          onClick={() => {
            setError("");
            dialog.current?.showModal();
            first.current?.focus();
          }}
        >
          <Plus size={18} aria-hidden="true" />
        </button>
      </div>
      <dialog
        className="silver-dialog"
        ref={dialog}
        aria-labelledby="profile-dialog-title"
        onCancel={(e) => {
          if (pending.current) e.preventDefault();
        }}
      >
        <div className="silver-dialog-heading">
          <h2 id="profile-dialog-title">Add learning profile</h2>
          <button
            className="silver-close"
            aria-label="Close add profile"
            disabled={saving}
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <p>
          Keep separate words, lessons, conversations and Pippa’s wardrobe for
          each journey.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <label>
            Learning language
            <select
              ref={first}
              required
              value={learning}
              disabled={saving}
              onChange={(e) => setLearning(e.target.value)}
            >
              <option value="">Choose a language</option>
              {languages.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          <label>
            Meanings in
            <select
              required
              value={native}
              disabled={saving}
              onChange={(e) => setNative(e.target.value)}
            >
              <option value="">Choose a meaning language</option>
              {languages.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          <p className="hint">
            Choose translations or learn with meanings in the same language.
            Existing profiles are reused.
          </p>
          {error && <p role="alert">{error}</p>}
          <button
            className="silver-primary"
            disabled={busy || saving || !learning || !native}
          >
            {saving ? "Opening…" : "Add and open profile"}
          </button>
        </form>
      </dialog>
    </>
  );
}
