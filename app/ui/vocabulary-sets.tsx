"use client";
import {
  message as uiMessage,
  InterfaceError,
  type MessageValue,
} from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { profileKey, useProfileApi } from "./profile-context";
import { type PanelProps, type Word, type AppState } from "./types";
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
import { demoWords } from "@/lib/demo";
import type { SetCreation } from "./quick-add";
type Summary = VocabularySet & { wordCount: number };
const blankRow = (): SetDraftRow => ({
  rowId: crypto.randomUUID(),
  term: "",
  translation: "",
  example: "",
  part: "word",
});
function localValue(key: string): unknown {
  try {
    return JSON.parse(sessionStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}
function creationOwner(profile: string, requestId: unknown): SetCreation {
  const value = localValue(`wordgrove-set-create-owner:${profile}`) as {
    requestId?: unknown;
    kind?: unknown;
  } | null;
  return value?.requestId === requestId &&
    ["blank", "link", "sample"].includes(String(value?.kind))
    ? (value!.kind as SetCreation)
    : "blank";
}
export default function VocabularySets(props: PanelProps) {
  const { t, present, date, number, language } = useI18n();

  const api = useProfileApi(),
    profile = props.state.profile.id;
  const [list, setList] = useState<Summary[]>([]),
    [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState<MessageValue>(""),
    [set, setSet] = useState<VocabularySetView | null>(null),
    [opening, setOpening] = useState(false),
    [create, setCreate] = useState(false),
    [createKind, setCreateKind] = useState<SetCreation>("blank"),
    [title, setTitle] = useState(""),
    [rename, setRename] = useState(""),
    [rows, setRows] = useState<SetDraftRow[]>([]),
    [links, setLinks] = useState<string[]>([]),
    [addingExisting, setAddingExisting] = useState(false),
    [addingRows, setAddingRows] = useState(false),
    [selected, setSelected] = useState<string[]>([]),
    [message, setMessage] = useState<MessageValue>(""),
    [editWord, setEditWord] = useState<Word | null>(null),
    [, setActivity] = useState(0);
  const current = useRef(set),
    rowsRef = useRef(rows),
    mounted = useRef(true),
    generation = useRef(0),
    activeSpeech = useRef(new Map<string, () => boolean>()),
    firstNew = useRef<HTMLDivElement>(null),
    addRowButton = useRef<HTMLButtonElement>(null),
    createField = useRef<HTMLInputElement>(null),
    held = useRef(new Set<string>());
  current.current = set;
  const editInitiator = useRef<HTMLElement | null>(null),
    linking = useRef<HTMLDetailsElement>(null);
  const draftKey = (id: string) => `wordgrove-set-draft:${profile}:${id}`;
  const hasSpeech = () => [...activeSpeech.current.values()].some((fn) => fn());
  async function reloadList() {
    setLoadError("");
    try {
      const data = await api<Summary[]>("vocabulary-sets");
      if (mounted.current) setList(data);
    } catch (e) {
      if (mounted.current) setLoadError(e as Error);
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
      setMessage(uiMessage("sets.someSavedDraftRowsCouldNotBe"));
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
        payload.body.operation === "create" && create && !current.current;
    if (wasCurrent || wasCreate) {
      adopt(value.current);
      if (wasCreate && !value.current) {
        setCreate(false);
        sessionStorage.removeItem(`wordgrove-set-create-kind:${profile}`);
        sessionStorage.removeItem(`wordgrove-set-title:${profile}`);
      }
      if (wasCreate && value.current) {
        restoreRows(value.current.id);
        const kind = creationOwner(profile, payload.body.requestId);
        if (kind === "sample") {
          const seeded = `wordgrove-sample-seeded:${profile}:${value.current.id}`;
          if (!sessionStorage.getItem(seeded)) {
            if (!rowsRef.current.length)
              writeRows(
                demoWords.map((word) => ({
                  ...word,
                  rowId: crypto.randomUUID(),
                })),
              );
            sessionStorage.setItem(
              `wordgrove-set-draft-source:${profile}:${value.current.id}`,
              "demo",
            );
            sessionStorage.setItem(seeded, "1");
          }
        } else if (kind !== "link" && !rowsRef.current.length)
          writeRows([blankRow()]);
        setAddingRows(kind !== "link");
        setAddingExisting(kind === "link");
        setCreate(false);
        sessionStorage.removeItem(`wordgrove-set-create-kind:${profile}`);
        sessionStorage.removeItem(`wordgrove-set-title:${profile}`);
        requestAnimationFrame(() =>
          kind === "link"
            ? linking.current?.querySelector<HTMLElement>("summary")?.focus()
            : firstNew.current
                ?.querySelector<HTMLInputElement>("input")
                ?.focus(),
        );
      }
    }
    if (wasCreate) {
      sessionStorage.removeItem(`wordgrove-set-create-owner:${profile}`);
      sessionStorage.removeItem(`wordgrove-create-set:${profile}`);
    }
    if (payload.route === "save") {
      sessionStorage.removeItem(draftKey(value.receipt.setId));
      sessionStorage.removeItem(
        `wordgrove-set-draft-source:${profile}:${value.receipt.setId}`,
      );
      if (wasCurrent) {
        rowsRef.current = [];
        setRows([]);
        setAddingRows(false);
      }
      setMessage(
        value.current
          ? uiMessage("sets.wordsSavedToTheSet")
          : uiMessage("sets.wordsWereSavedTheSetWasLater"),
      );
    } else
      setMessage(
        value.current
          ? uiMessage("sets.setSaved")
          : uiMessage("sets.setDeletedYourSavedWordsCanBe"),
      );
    void reloadList();
    void props
      .refresh()
      .catch(() => props.notify(uiMessage("sets.savedRefresh")));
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
      if (!value) setMessage(uiMessage("sets.thisSetWasDeletedCreateOrOpen"));
    } catch (e) {
      if (mounted.current && op === generation.current)
        setLoadError(e as Error);
    } finally {
      if (mounted.current && op === generation.current) setOpening(false);
    }
  }
  useEffect(() => {
    mounted.current = true;
    void reloadList();
    try {
      setTitle(sessionStorage.getItem(`wordgrove-set-title:${profile}`) || "");
      const intentKey = `wordgrove-create-set:${profile}`,
        intent = sessionStorage.getItem(intentKey),
        savedKind = sessionStorage.getItem(
          `wordgrove-set-create-kind:${profile}`,
        );
      const pending = localValue(`wordgrove-set-pending:${profile}`) as {
          body?: { operation?: string; requestId?: string };
        } | null,
        pendingKind =
          pending?.body?.operation === "create" && pending.body.requestId
            ? creationOwner(profile, pending.body.requestId)
            : null,
        chosenKind = pendingKind || intent || savedKind;
      if (["blank", "link", "sample"].includes(chosenKind || "")) {
        const kind = chosenKind as SetCreation;
        setCreateKind(kind);
        setCreate(true);
        sessionStorage.setItem(`wordgrove-set-create-kind:${profile}`, kind);
        if (
          kind === "sample" &&
          !sessionStorage.getItem(`wordgrove-set-title:${profile}`)
        )
          setTitle("Everyday words");
        if (!pendingKind) sessionStorage.removeItem(intentKey);
        if (intent && !pendingKind) setFocusCreate(true);
        if (intent && pendingKind)
          setMessage(
            uiMessage("sets.checkThePreviousSetCreationBeforeStarting"),
          );
      } else {
        const id = sessionStorage.getItem(`wordgrove-open-set:${profile}`);
        if (id) void openSet(id, true, true);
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
  const [focusCreate, setFocusCreate] = useState(false);
  useLayoutEffect(() => {
    if (focusCreate && create) {
      setFocusCreate(false);
      createField.current?.focus();
    }
  }, [focusCreate, create]);
  function beginCreate(kind: SetCreation = "blank") {
    if (change.isLocked() || hasSpeech()) return;
    setCreateKind(kind);
    sessionStorage.setItem(`wordgrove-set-create-kind:${profile}`, kind);
    setCreate(true);
    setFocusCreate(true);
  }
  const currentWords = props.state.words.filter(
    (w) =>
      w.learning === props.state.preferences.learning &&
      w.native === props.state.preferences.native,
  );
  function mutate(body: Record<string, unknown>) {
    if (change.isLocked() || hasSpeech()) return;
    if (
      body.operation === "create" &&
      createKind === "sample" &&
      (props.state.preferences.learning !== "English" ||
        props.state.preferences.native !== "Ukrainian")
    ) {
      setMessage(
        uiMessage("sets.chooseEnglishUkrainianBeforeCreatingTheSample"),
      );
      return;
    }
    change.start("vocabulary-set-mutate", body);
    if (body.operation === "create") {
      const pending = localValue(`wordgrove-set-pending:${profile}`) as {
        body?: { operation?: string; requestId?: string };
      } | null;
      if (pending?.body?.operation === "create")
        sessionStorage.setItem(
          `wordgrove-set-create-owner:${profile}`,
          JSON.stringify({
            requestId: pending.body.requestId,
            kind: createKind,
          }),
        );
    }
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
      source:
        sessionStorage.getItem(
          `wordgrove-set-draft-source:${profile}:${current.current.id}`,
        ) === "demo"
          ? "demo"
          : "manual",
      preferences: props.state.preferences,
    });
  }
  async function editShared(id: string) {
    if (!current.current || opening || change.isLocked()) return;
    const setId = current.current.id,
      op = ++generation.current;
    editInitiator.current = document.activeElement as HTMLElement;
    setOpening(true);
    try {
      const latest = await api<AppState>("state");
      if (
        !mounted.current ||
        generation.current !== op ||
        current.current?.id !== setId
      )
        return;
      const word =
        latest.profile.id === profile
          ? latest.words.find(
              (w) =>
                w.id === id &&
                w.learning === props.state.preferences.learning &&
                w.native === props.state.preferences.native,
            )
          : undefined;
      if (!word) {
        setMessage(uiMessage("sets.thisWordIsNoLongerAvailableRead"));
        return;
      }
      props.acceptWord?.(id, word);
      setEditWord(word);
    } catch (e) {
      if (mounted.current && generation.current === op) setMessage(e as Error);
    } finally {
      if (mounted.current && generation.current === op) setOpening(false);
    }
  }
  async function learn() {
    if (!set || !selected.length || selected.length > 20 || hasSpeech()) return;
    setOpening(true);
    try {
      await props.refresh();
      if (selected.some((id) => !set.words.some((word) => word.id === id))) {
        throw new InterfaceError(
          "sets.reviewTheChangedSelectionBeforeLearning",
        );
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
      setMessage(uiMessage("sets.yourSetIsSavedCouldNotOpen"));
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
      <SetChangeStatus change={change} />
      <>
        {!set && (
          <div className="page-heading row spread wrap">
            <div>
              <h1>{t("nav.sets")}</h1>
              <p>
                {t("sets.sets")}
                {language(props.state.preferences.learning)} →{" "}
                {language(props.state.preferences.native)}
              </p>
            </div>
            <div className="row wrap">
              <button
                className="primary"
                disabled={change.locked || hasSpeech()}
                onClick={() => {
                  beginCreate();
                }}
              >
                {t("importer.createSet")}
              </button>
            </div>
          </div>
        )}
        {loadError && (
          <div className="error" role="alert">
            {present(loadError)}
            <button
              className="secondary"
              onClick={() =>
                current.current
                  ? void openSet(current.current.id)
                  : void reloadList()
              }
            >
              {t("talk.retrySets")}
            </button>
          </div>
        )}
        {message && <p role="status">{present(message)}</p>}
        {(loading || opening) && <p role="status">{t("sets.loadingSets")}</p>}
        {create && !set && (
          <form
            className="card"
            onSubmit={(e) => {
              e.preventDefault();
              mutate({ operation: "create", title });
            }}
          >
            <label>
              {t("sets.setTitle")}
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
                {t("sets.create")}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setCreate(false);
                  sessionStorage.removeItem(
                    `wordgrove-set-create-kind:${profile}`,
                  );
                }}
              >
                {t("sets.cancel")}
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
                  <p>{t("sets.wordCount", { count: s.wordCount })}</p>
                  <button
                    className="secondary"
                    onClick={() => void openSet(s.id)}
                  >
                    {t("sets.openTitle", { title: s.title })}
                  </button>
                </article>
              ))}
            </div>
            {currentWords.length > 0 && (
              <div className="card">
                <p>{t("sets.recoverCount", { count: currentWords.length })}</p>
                <button
                  className="secondary"
                  disabled={change.locked}
                  onClick={() => beginCreate("link")}
                >
                  {t("sets.linkSavedWords")}
                </button>
                <p>{t("sets.openASetToLinkThemThere")}</p>
              </div>
            )}
            {!list.length && !loading && !loadError && (
              <div className="card empty">
                <h2>{t("sets.createYourFirstSet")}</h2>
                <p>{t("sets.groupWordsYouWantToLearnTogether")}</p>
                <button
                  className="primary"
                  onClick={() => {
                    beginCreate();
                  }}
                >
                  {t("sets.createASet")}
                </button>
              </div>
            )}
          </>
        )}
        {set && (
          <section
            className="set-detail"
            aria-label={t("sets.set", { title: set.title })}
          >
            <button
              className="text-link"
              onClick={() => {
                change.invalidateFocus();
                generation.current++;
                setOpening(false);
                setEditWord(null);
                adopt(null);
                writeRows([]);
                setAddingRows(false);
              }}
            >
              {t("sets.backToSets")}
            </button>
            <div className="page-heading row spread wrap">
              <div>
                <h1>{set.title}</h1>
                <p>
                  {language(props.state.preferences.learning)} →{" "}
                  {language(props.state.preferences.native)} ·{" "}
                  {set.words.length
                    ? t("sets.ofSelected", {
                        length: selected.length,
                        length2: set.words.length,
                      })
                    : t("sets.addYourFirstWordsBelow")}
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
                    {t("sets.learnCount", { count: selected.length })}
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
                          uiMessage("sets.couldNotOpenTalkWithThisSet"),
                        );
                      }
                    }}
                  >
                    {t("sets.talkWithPippa")}
                  </button>
                </div>
              )}
            </div>
            {set.words.length > 0 && (
              <details className="set-selection-details">
                <summary>
                  {t("sets.selectionCount", {
                    selected: selected.length,
                    total: set.words.length,
                  })}
                </summary>
                <p>{t("sets.defaultUpTo10Choose120")}</p>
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
                {selected.some((id) => !set.words.some((w) => w.id === id)) && (
                  <p role="alert">
                    {t("sets.aSelectedWordWasRemovedReviewYour")}
                  </p>
                )}
                <button
                  className="text-link"
                  onClick={() =>
                    setSelected(set.words.slice(0, 10).map((w) => w.id))
                  }
                >
                  {t("sets.firstCount", {
                    count: Math.min(10, set.words.length),
                  })}
                </button>
                {selected.length > 20 && (
                  <p role="alert">{t("sets.chooseAtMost20NoneWillBe")}</p>
                )}
              </details>
            )}
            <details className="set-options">
              <summary>{t("sets.setOptions")}</summary>
              <label>
                {t("sets.setTitle")}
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
                  {t("sets.saveTitle")}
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
                  {t("sets.deleteSetKeepWords")}
                </button>
              </div>
            </details>
            <div className="card">
              <h2>{t("sets.wordsInThisSet")}</h2>
              {!set.words.length && <p>{t("sets.noWordsYetAddAWordBelow")}</p>}
              <ol className="set-member-list">
                {set.words.map((w, i) => (
                  <li key={w.id}>
                    <div className="set-member-text">
                      <strong>{w.term}</strong>
                      <span>{w.translation}</span>
                    </div>
                    <details>
                      <summary
                        aria-label={t("sets.optionsFor", { term: w.term })}
                      >
                        {t("sets.options")}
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
                          aria-label={t("sets.removeFromSet", { term: w.term })}
                        >
                          {t("sets.removeFromSet_e0c75")}
                        </button>
                        <button
                          className="text-link"
                          disabled={opening || change.locked}
                          onClick={() => {
                            void editShared(w.id);
                          }}
                        >
                          {t("sets.editWord", { term: w.term })}
                        </button>
                        {i > 0 && (
                          <button
                            className="text-link"
                            disabled={change.locked}
                            aria-label={t("sets.moveUp", { term: w.term })}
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
                            {t("sets.moveUp_77173")}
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
              <summary>{t("importer.addWords")}</summary>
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
                      {t("sets.addAnotherWord")}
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
                      {t("sets.saveWords")}
                    </button>
                    <button
                      className="text-link"
                      disabled={change.locked || hasSpeech()}
                      onClick={() => writeRows([])}
                    >
                      {t("sets.clearNewRows")}
                    </button>
                  </div>
                </div>
              )}
            </details>
            <details
              className="card set-existing"
              ref={linking}
              open={addingExisting}
              onToggle={(e) => {
                setAddingExisting(e.currentTarget.open);
                if (e.currentTarget.open) setLinks(set.words.map((w) => w.id));
              }}
            >
              <summary>{t("sets.linkSavedWords_e7001")}</summary>
              <p>{t("sets.sharedWordsKeepOneMeaningAndReview")}</p>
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
                <p role="alert">{t("sets.chooseAtMost100Words")}</p>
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
                {t("sets.membershipCount", { count: links.length })}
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
              {t("sets.importImageOrPdfToSet")}
            </button>
          </section>
        )}
      </>
      {editWord && set && (
        <Library
          key={`${profile}:${set.id}:${editWord.id}`}
          {...props}
          editRequested={editWord.id}
          initialWord={editWord}
          onClosed={() => {
            const setId = set.id;
            setEditWord(null);
            if (mounted.current && current.current?.id === setId)
              void openSet(setId, false);
            if (editInitiator.current?.isConnected)
              editInitiator.current.focus();
          }}
        />
      )}
    </div>
  );
}
