"use client";
import { message, type MessageValue } from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { MeaningDraft } from "./manual-meaning";

const key = "wordgrove-automatic-meanings";
const changed = "wordgrove-automatic-meanings-changed";
function subscribe(notify: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) notify();
  };
  window.addEventListener("storage", storage);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener(changed, notify);
  };
}
export function meaningSuggestionsEnabled() {
  try {
    return localStorage.getItem(key) !== "off";
  } catch {
    return false;
  }
}
export function useMeaningSuggestions() {
  return useSyncExternalStore(
    subscribe,
    meaningSuggestionsEnabled,
    () => false,
  );
}
export function MeaningSuggestionsSetting() {
  const { t, present, date, number } = useI18n();

  const enabled = useMeaningSuggestions();
  const [error, setError] = useState<MessageValue>("");
  return (
    <section className="card">
      <h2>{t("meaning.meaningSuggestions")}</h2>
      <label className="inline-label">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            try {
              localStorage.setItem(key, event.target.checked ? "on" : "off");
              window.dispatchEvent(new Event(changed));
              setError("");
            } catch {
              setError(
                message("meaningSettings.thisBrowserCouldnTSaveTheSetting"),
              );
            }
          }}
        />
        {t("meaningSettings.suggestionsOn")}
      </label>
      <p className="hint">
        {t("meaningSettings.enteringAnEmptyMeaningFieldForA")}
      </p>
      {error && (
        <p className="error" role="alert">
          {present(error)}
        </p>
      )}
    </section>
  );
}

type IntentState = {
  activity: number;
  active: boolean;
  wordActive: boolean;
  composing: boolean;
  intent: (MeaningDraft & { nonce: number }) | null;
};
/** Event refs invalidate intent synchronously; render state only drives scheduling. */
export function useMeaningIntent() {
  const sequence = useRef(0);
  const live = useRef<IntentState>({
    activity: 0,
    active: false,
    wordActive: false,
    composing: false,
    intent: null,
  });
  const [state, setState] = useState(live.current);
  const update = (patch: Partial<IntentState>) => {
    live.current = { ...live.current, ...patch };
    setState(live.current);
  };
  const invalidate = () =>
    update({
      activity: ++sequence.current,
      active: false,
      wordActive: false,
      composing: false,
      intent: null,
    });
  useEffect(
    () =>
      subscribe(() => {
        if (!meaningSuggestionsEnabled()) invalidate();
      }),
    [],
  );
  return {
    ...state,
    getCurrent: () => live.current,
    focusWord: () => update({ wordActive: true }),
    blurWord: () => update({ wordActive: false }),
    editWord: (_term: string) =>
      update({ intent: null, activity: ++sequence.current }),
    focusMeaning: (draft: MeaningDraft) => {
      if (
        !meaningSuggestionsEnabled() ||
        live.current.composing ||
        draft.blocked ||
        draft.meaning.trim() ||
        !draft.term.trim() ||
        draft.term.trim().normalize("NFC").length > 100
      ) {
        update({ active: false, intent: null });
        return;
      }
      const nonce = ++sequence.current;
      update({ active: true, activity: nonce, intent: { ...draft, nonce } });
    },
    blurMeaning: () => update({ active: false, intent: null }),
    editMeaning: (draft: MeaningDraft) =>
      update({
        activity: ++sequence.current,
        // An actual edit may reopen cached choices, but never grants paid intent.
        intent: null,
        active: Boolean(
          meaningSuggestionsEnabled() &&
          draft.meaningFocused &&
          !live.current.composing &&
          !draft.blocked &&
          !draft.meaning.trim() &&
          draft.term.trim() &&
          draft.term.trim().normalize("NFC").length <= 100,
        ),
        wordActive: false,
      }),
    compositionStart: () => update({ composing: true, intent: null }),
    compositionEnd: () => update({ composing: false }),
    invalidate,
  };
}
