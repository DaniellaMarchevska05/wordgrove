"use client";

import { message, type MessageValue } from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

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
  const { t, present, date, number, language } = useI18n();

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
    [error, setError] = useState<MessageValue>("");
  async function add() {
    if (pending.current || busy || !learning || !native) return;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await onCreate({ learning, native } as Preferences);
      if (result === "not-opened") {
        setError(
          message("profiles.theProfileWasNotOpenedYourChoices", {
            learning: learning,
          }),
        );
        return;
      }
      dialog.current?.close();
      if (result === "opened") {
        setLearning("");
        setNative("");
      }
    } catch (e) {
      setError(e as Error);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  return (
    <>
      <div
        className="profile-bar"
        role="group"
        aria-label={t("profiles.learningProfiles")}
      >
        {profiles.map((p) => {
          const ambiguous = profiles.some(
            (other) => other.id !== p.id && other.learning === p.learning,
          );
          return (
            <button
              key={p.id}
              className="profile-button"
              aria-pressed={current?.id === p.id}
              aria-label={t("profiles.meaningsIn", {
                learning: language(p.learning),
                native: language(p.native),
              })}
              title={t("profiles.meaningsIn", {
                learning: language(p.learning),
                native: language(p.native),
              })}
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
              {language(p.learning)}
              {ambiguous && <span> · {language(p.native)}</span>}
            </button>
          );
        })}
        <button
          className="profile-add"
          aria-label={t("profiles.addLearningProfile")}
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
          <h2 id="profile-dialog-title">{t("profiles.addLearningProfile")}</h2>
          <button
            className="silver-close"
            aria-label={t("profiles.closeAddProfile")}
            disabled={saving}
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <p>{t("profiles.keepSeparateWordsLessonsConversationsAndPippa")}</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <label>
            {t("profiles.learningLanguage")}
            <select
              ref={first}
              required
              value={learning}
              disabled={saving}
              onChange={(e) => setLearning(e.target.value)}
            >
              <option value="">{t("profiles.chooseALanguage")}</option>
              {languages.map((l) => (
                <option key={l} value={l}>
                  {language(l)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("profiles.meaningsIn_000fa")}
            <select
              required
              value={native}
              disabled={saving}
              onChange={(e) => setNative(e.target.value)}
            >
              <option value="">{t("profiles.chooseAMeaningLanguage")}</option>
              {languages.map((l) => (
                <option key={l} value={l}>
                  {language(l)}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">
            {t("profiles.chooseTranslationsOrLearnWithMeaningsIn")}
          </p>
          {error && <p role="alert">{present(error)}</p>}
          <button
            className="silver-primary"
            disabled={busy || saving || !learning || !native}
          >
            {saving ? t("profiles.opening") : t("profiles.addAndOpenProfile")}
          </button>
        </form>
      </dialog>
    </>
  );
}
