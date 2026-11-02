"use client";
import { useI18n } from "./i18n/provider";

import { useEffect, useId, useRef, useState } from "react";
import { useWordDictation, WordMic } from "./word-dictation";
import ManualMeaning, { type MeaningDraft } from "./manual-meaning";
import { useMeaningIntent } from "./meaning-preferences";
import { meaningLabel, type PanelProps, type WordInput } from "./types";
export type SetDraftRow = WordInput & { rowId: string };
export default function SetWordRow({
  row,
  index,
  props,
  locked,
  isLocked,
  onChange,
  onRemove,
  register,
  onActivity,
}: {
  row: SetDraftRow;
  index: number;
  props: PanelProps;
  locked: boolean;
  isLocked: () => boolean;
  onChange: (row: SetDraftRow) => void;
  onRemove: () => void;
  register: (id: string, active: (() => boolean) | null) => void;
  onActivity: () => void;
}) {
  const { t, present, date, number } = useI18n();

  const suggestions = useMeaningIntent();
  const field = useRef<HTMLInputElement>(null),
    meaning = useRef<HTMLInputElement>(null),
    latest = useRef(row),
    revision = useRef(0),
    mounted = useRef(true),
    [rev, setRev] = useState(0),
    id = useId();
  latest.current = row;
  function update(key: keyof WordInput, value: string) {
    if (isLocked()) return;
    latest.current = { ...latest.current, [key]: value };
    revision.current++;
    setRev(revision.current);
    onChange(latest.current);
  }
  const speech = useWordDictation(
    props.state.preferences.learning,
    field,
    (value) => {
      suggestions.invalidate();
      update("term", value);
    },
    isLocked,
  );
  useEffect(() => {
    onActivity();
    if (speech.listening || speech.finalizing) suggestions.invalidate();
  }, [speech.listening, speech.finalizing]);
  const norm = (s: string) =>
    s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  const existing = props.state.words.find(
    (w) =>
      w.learning === props.state.preferences.learning &&
      w.native === props.state.preferences.native &&
      norm(w.term) === norm(row.term),
  );
  const draft = (): MeaningDraft => ({
    term: latest.current.term,
    meaning: latest.current.translation,
    revision: revision.current,
    view: 0,
    profileId: props.state.profile.id,
    blocked: isLocked() || speech.isActive(),
    meaningFocused:
      typeof document !== "undefined" &&
      document.activeElement === meaning.current,
  });
  useEffect(() => {
    mounted.current = true;
    register(row.rowId, speech.isActive);
    return () => {
      mounted.current = false;
      register(row.rowId, null);
    };
  }, [row.rowId]);
  return (
    <fieldset
      className="set-editor-row"
      data-row-id={row.rowId}
      disabled={locked}
      {...speech.guards}
    >
      <legend>
        {t("importer.word_51f06")}
        {index + 1}
      </legend>
      <div className="word-entry">
        <label htmlFor={`${id}-word`}>{t("importer.word")}</label>
        <div className="word-input-row">
          <input
            id={`${id}-word`}
            ref={field}
            maxLength={100}
            value={row.term}
            readOnly={speech.listening || speech.finalizing}
            onChange={(e) => {
              suggestions.editWord(e.target.value);
              update("term", e.target.value);
            }}
            onFocus={suggestions.focusWord}
            onBlur={suggestions.blurWord}
            onCompositionStart={suggestions.compositionStart}
            onCompositionEnd={suggestions.compositionEnd}
          />
          <WordMic speech={speech} disabled={locked} />
        </div>
      </div>
      <label>
        {present(meaningLabel(props.state.preferences))}
        <input
          ref={meaning}
          maxLength={200}
          value={row.translation}
          onChange={(e) => {
            update("translation", e.target.value);
            suggestions.editMeaning(draft());
          }}
          onFocus={() => suggestions.focusMeaning(draft())}
          onBlur={suggestions.blurMeaning}
          onCompositionStart={suggestions.compositionStart}
          onCompositionEnd={suggestions.compositionEnd}
        />
      </label>
      {existing && (
        <p className="hint">
          {t("importer.existingWordReused")}
          {existing.term} — {existing.translation}
          {t("setRow.itsSavedFieldsStayUnchanged")}
        </p>
      )}
      <ManualMeaning
        intent={suggestions}
        word={row.term}
        revision={rev}
        view={0}
        profileId={props.state.profile.id}
        sameLanguage={
          props.state.preferences.learning === props.state.preferences.native
        }
        configured={props.state.liveConfigured}
        getDraft={draft}
        apply={(choice, expected) => {
          const now = draft();
          if (
            !mounted.current ||
            now.blocked ||
            now.meaning.trim() ||
            now.term !== expected.term ||
            now.revision !== expected.revision
          )
            return false;
          latest.current = {
            ...latest.current,
            term: choice.term,
            translation: choice.meaning,
          };
          suggestions.invalidate();
          revision.current++;
          setRev(revision.current);
          onChange(latest.current);
          meaning.current?.focus();
          return true;
        }}
      />
      {(speech.listening || speech.finalizing) && (
        <p className="hint" role="status">
          {speech.finalizing
            ? t("importer.finishingDictation")
            : t("importer.listening")}
        </p>
      )}
      {speech.error && (
        <p className="hint" role="status">
          {present(speech.error)}
        </p>
      )}
      {row.term.length > 100 && (
        <p role="alert">{t("setRow.keepTheWordTo100CharactersOr")}</p>
      )}
      <button
        type="button"
        className="text-link"
        onClick={() => {
          if (isLocked()) return;
          speech.cancel();
          onRemove();
        }}
        aria-label={t("setRow.removeNewWord", { value1: index + 1 })}
      >
        {t("setRow.removeRow")}
      </button>
    </fieldset>
  );
}
