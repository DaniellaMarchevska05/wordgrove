"use client";
import {
  message,
  InterfaceError,
  type MessageValue,
} from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

import { createSet } from "./quick-add";
import ReplyVoice, { useReplyVoice } from "./reply-voice";
import { profileKey, useProfileApi } from "./profile-context";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Mic, Plus, Square, SlidersHorizontal } from "lucide-react";
import { useDictation } from "./browser-speech";
import { ApiError, type PanelProps } from "./types";
type Message = { id?: string; role: "user" | "assistant"; content: string };
export default function TutorPanel({ state, refresh, go }: PanelProps) {
  const { t, present, date, number, language } = useI18n();

  const api = useProfileApi();
  const scope =
    state.profile?.id ??
    `${state.preferences.learning}:${state.preferences.native}`;
  const conversationKey = profileKey("wordgrove-conversation", scope),
    draftKey = profileKey("wordgrove-tutor-draft", scope),
    setKey = profileKey("wordgrove-set-focus", scope),
    focusKey = profileKey("wordgrove-lesson-focus", scope),
    dismissKey = profileKey("wordgrove-set-dismissed", scope),
    talkKey = profileKey("wordgrove-talk-set", scope);
  const mounted = useRef(true),
    operation = useRef(0),
    legacySet = useRef(false),
    verifiedSet = useRef(false);

  const [setPointer, setSetPointer] = useState(() => {
    if (typeof window === "undefined") return "";
    if (sessionStorage.getItem(talkKey)) return "";
    const own = sessionStorage.getItem(setKey);
    if (own) return own;
    const old = sessionStorage.getItem("wordgrove-set-focus") || "";
    legacySet.current = !!old;
    return old && sessionStorage.getItem(dismissKey) !== old ? old : "";
  });
  const [contextState, setContextState] = useState<
    "none" | "pending" | "failed" | "ready"
  >(() => (setPointer ? "pending" : "none"));
  const contextGeneration = useRef(0);
  const [lessonSetId, setSetId] = useState("");
  const contextBlocked =
    contextState === "pending" ||
    contextState === "failed" ||
    (!!setPointer && !lessonSetId);
  const [setTerms, setSetTerms] = useState<string[]>([]);
  const [focusWordId, setFocusWordId] = useState("");
  const focusWords = state.words.filter(
    (w) =>
      w.learning === state.preferences.learning &&
      w.native === state.preferences.native,
  );
  const namedKey = talkKey;
  const [namedSet, setNamedSet] = useState<{
    id: string;
    title: string;
    revision: number;
    words: { term: string }[];
  } | null>(null);
  const [namedPointer, setNamedPointer] = useState(() => {
    if (typeof window === "undefined") return "";
    return sessionStorage.getItem(namedKey) || "";
  });
  const [namedLoading, setNamedLoading] = useState(Boolean(namedPointer));
  const [namedError, setNamedError] = useState<MessageValue>("");
  const [sets, setSets] = useState<
    { id: string; title: string; revision: number; wordCount: number }[]
  >([]);
  const setChooser = useRef<HTMLSelectElement>(null),
    setsRetry = useRef<HTMLButtonElement>(null),
    contextRetry = useRef<HTMLButtonElement>(null),
    historyRetry = useRef<HTMLButtonElement>(null);
  const recoveryHeld = useRef(new Set<string>());
  const recoveryIntent = useRef<{
    kind: "sets" | "context" | "history";
    generation: number;
    operation: number;
    initiator: Element | null;
  } | null>(null);
  const namedGeneration = useRef(0),
    setsGeneration = useRef(0);
  const [setsLoading, setSetsLoading] = useState(false),
    [setsError, setSetsError] = useState<MessageValue>("");
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [replyAcknowledged, setReplyAcknowledged] = useState(false);
  const replyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [id, setId] = useState("");
  const historyPending = useRef(false),
    historyIntent = useRef("");
  const [historyBlocked, setHistoryBlocked] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [mode, setMode] = useState<"demo" | "live">(
    state.liveConfigured ? "live" : "demo",
  );
  const [text, setText] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      const draft = localStorage.getItem(draftKey) || "";
      return draft.length <= 2000 ? draft : "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      operation.current++;
      loading.current = false;
      if (replyTimer.current) clearTimeout(replyTimer.current);
    };
  }, []);
  useEffect(() => {
    try {
      if (text) localStorage.setItem(draftKey, text);
      else localStorage.removeItem(draftKey);
    } catch {}
  }, [text, draftKey]);
  const [transcriptSource, setTranscriptSource] = useState(false);
  const dictation = useDictation(state.preferences.learning, (transcript) => {
    setText((previous) =>
      previous ? previous + " " + transcript : transcript,
    );
    setTranscriptSource(true);
  });
  const latestMessage = [...messages]
    .reverse()
    .find((message) => message.role === "assistant");
  const voice = useReplyVoice(
    scope,
    latestMessage?.id,
    () =>
      dictation.isActive() ||
      loading.current ||
      changingBlocked ||
      contextBlocked ||
      namedBlocked,
  );
  const loading = useRef(false);
  const [busy, setBusy] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false),
    [announcement, setAnnouncement] = useState<MessageValue>("");
  const [error, setError] = useState<MessageValue>("");
  const [optionsOpen, setOptionsOpen] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null),
    end = useRef<HTMLDivElement>(null),
    heldEnter = useRef(false),
    nearBottom = useRef(true),
    followNext = useRef(false);
  const dictating = dictation.listening || dictation.finalizing;
  const finishIntent = useRef<{
    epoch: number;
    initiator: Element | null;
  } | null>(null);
  useEffect(() => {
    if (!dictating && finishIntent.current) {
      const intent = finishIntent.current;
      finishIntent.current = null;
      if (
        mounted.current &&
        !busy &&
        intent.epoch === operation.current &&
        (document.activeElement === intent.initiator ||
          document.activeElement === document.body)
      )
        composer.current?.focus();
    }
  }, [dictating, busy]);
  useEffect(() => {
    const moved = (event: Event) => {
      if (
        recoveryIntent.current &&
        event.target !== recoveryIntent.current.initiator &&
        (event.type === "pointerdown" || event.target !== document.body)
      )
        recoveryIntent.current = null;
      if (
        finishIntent.current &&
        event.target !== finishIntent.current.initiator &&
        event.target !== document.body
      )
        finishIntent.current = null;
    };
    window.addEventListener("pointerdown", moved);
    window.addEventListener("focusin", moved);
    return () => {
      window.removeEventListener("pointerdown", moved);
      window.removeEventListener("focusin", moved);
    };
  }, []);
  useLayoutEffect(() => {
    const intent = recoveryIntent.current;
    if (
      !intent ||
      (intent.kind === "history"
        ? busy
        : intent.kind === "sets"
          ? setsLoading
          : namedLoading)
    )
      return;
    recoveryIntent.current = null;
    if (
      !mounted.current ||
      intent.operation !== operation.current ||
      intent.generation !==
        (intent.kind === "history"
          ? operation.current
          : intent.kind === "sets"
            ? setsGeneration.current
            : namedGeneration.current) ||
      (document.activeElement !== intent.initiator &&
        document.activeElement !== document.body)
    )
      return;
    if (intent.kind === "history")
      (historyBlocked ? historyRetry.current : composer.current)?.focus();
    else if (intent.kind === "sets")
      (setsError ? setsRetry.current : setChooser.current)?.focus();
    else (namedError ? contextRetry.current : composer.current)?.focus();
  }, [setsLoading, namedLoading, setsError, namedError, busy, historyBlocked]);
  function recoveryKey(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (event.repeat || recoveryHeld.current.has(event.key))
      event.preventDefault();
    else {
      recoveryHeld.current.add(event.key);
      if (event.key === "Enter") heldEnter.current = true;
    }
  }
  const changingBlocked = busy || dictating || namedLoading;
  const namedBlocked = Boolean(
    namedLoading || namedError || (namedPointer && !namedSet),
  );
  async function loadSets(explicit = false) {
    const current = ++setsGeneration.current;
    if (explicit)
      recoveryIntent.current = {
        kind: "sets",
        generation: current,
        operation: operation.current,
        initiator: document.activeElement,
      };
    setSetsLoading(true);
    setSetsError("");
    try {
      const value = await api<typeof sets>("vocabulary-sets");
      if (mounted.current && current === setsGeneration.current) setSets(value);
    } catch {
      if (mounted.current && current === setsGeneration.current)
        setSetsError(message("talk.yourSetsCouldNotLoadGeneralConversation"));
    } finally {
      if (mounted.current && current === setsGeneration.current)
        setSetsLoading(false);
    }
  }
  useEffect(() => {
    void loadSets();
    return () => {
      setsGeneration.current++;
    };
  }, []);
  async function chooseSet(value: string, preserveConversation = false) {
    if (loading.current || dictation.isActive()) return;
    voice.stop();
    setReplyAcknowledged(false);
    const current = ++namedGeneration.current;
    if (preserveConversation)
      recoveryIntent.current = {
        kind: "context",
        generation: current,
        operation: operation.current,
        initiator: document.activeElement,
      };
    if (!preserveConversation) {
      historyPending.current = false;
      historyIntent.current = "";
      setHistoryBlocked(false);
    }
    setNamedPointer(value);
    setNamedSet(null);
    setNamedError("");
    setNamedLoading(Boolean(value));
    if (!value) {
      setMode(state.liveConfigured ? "live" : "demo");
      sessionStorage.removeItem(namedKey);
      clearSet();
      setId("");
      setMessages([]);
      localStorage.removeItem(conversationKey);
      return;
    }
    clearSet(true);
    setFocusWordId("");
    if (!preserveConversation) {
      setMode(state.liveConfigured ? "live" : "demo");
      setId("");
      setMessages([]);
      setAnnouncement("");
    }
    try {
      if (!preserveConversation) sessionStorage.setItem(namedKey, value);
      const set = await api<typeof namedSet>(
        `vocabulary-set?id=${encodeURIComponent(value)}`,
      );
      if (!mounted.current || current !== namedGeneration.current) return;
      if (!set)
        throw new InterfaceError("talk.thisSetIsNoLongerAvailableChoose");
      if (!set.words.length)
        throw new InterfaceError("talk.thisSetIsEmptyAddWordsIn");
      if (set.words.length > 20)
        throw new InterfaceError("talk.talkSupportsUpTo20WordsChoose");
      clearSet();
      if (!preserveConversation) localStorage.removeItem(conversationKey);
      setNamedSet(set);
      setError("");
      if (sessionStorage.getItem(namedKey) === value)
        sessionStorage.removeItem(namedKey);
    } catch (e) {
      if (mounted.current && current === namedGeneration.current)
        setNamedError(e as Error);
    } finally {
      if (mounted.current && current === namedGeneration.current)
        setNamedLoading(false);
    }
  }
  useEffect(() => {
    if (namedPointer) void chooseSet(namedPointer);
    return () => {
      namedGeneration.current++;
    };
  }, []);
  const latestReply = [...messages]
    .reverse()
    .find((message) => message.role === "assistant")?.content;
  const talkState = dictation.finalizing
    ? t("talk.finalizing")
    : dictation.listening
      ? t("talk.listening")
      : busy
        ? loadingHistory
          ? t("talk.opening")
          : t("talk.thinking")
        : voice.speaking
          ? t("talk.speaking")
          : text.trim()
            ? t("talk.yourTurn")
            : t("talk.ready");
  useEffect(() => {
    const update = () => {
      nearBottom.current =
        document.documentElement.scrollHeight -
          window.scrollY -
          window.innerHeight <
        180;
    };
    window.addEventListener("scroll", update, { passive: true });
    update();
    return () => window.removeEventListener("scroll", update);
  }, []);
  useEffect(() => {
    if (followNext.current) {
      followNext.current = false;
      end.current?.scrollIntoView({ block: "end", behavior: "auto" });
    }
  }, [messages]);
  useEffect(() => {
    const release = (e: KeyboardEvent) => {
      if (e.key === "Enter") heldEnter.current = false;
      recoveryHeld.current.delete(e.key);
    };
    const clear = () => {
      heldEnter.current = false;
      recoveryHeld.current.clear();
    };
    window.addEventListener("keyup", release);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", clear);
    };
  }, []);
  function newChat() {
    if (loading.current || dictation.isActive() || namedLoading) return;
    voice.stop();
    setReplyAcknowledged(false);
    historyPending.current = false;
    historyIntent.current = "";
    setHistoryBlocked(false);
    setMode(state.liveConfigured ? "live" : "demo");
    setId("");
    setAnnouncement("");
    setMessages([]);
    setError("");
    localStorage.removeItem(conversationKey);
    composer.current?.focus();
  }
  function usePrompt(value: string) {
    if (changingBlocked || dictation.isActive()) return;
    setText(value);
    setTranscriptSource(false);
    composer.current?.focus();
  }

  useEffect(() => {
    const focus =
      sessionStorage.getItem(focusKey) ||
      sessionStorage.getItem("wordgrove-lesson-focus");
    if (focus && focusWords.some((w) => w.id === focus)) {
      setFocusWordId(focus);
      sessionStorage.setItem(focusKey, focus);
      if (sessionStorage.getItem("wordgrove-lesson-focus") === focus)
        sessionStorage.removeItem("wordgrove-lesson-focus");
    }
    const own = localStorage.getItem(conversationKey),
      old = localStorage.getItem("wordgrove-conversation"),
      stored = own || old;
    if (
      !namedPointer &&
      stored &&
      state.conversations.some((c) => c.id === stored)
    )
      void load(stored);
    // The conversation ID is a local pointer; the server checks its durable record.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function loadContext(pointer: string) {
    const generation = ++contextGeneration.current;
    setContextState("pending");
    try {
      const view = await api<{ targets: { term: string }[] }>(
        `set-lesson?id=${encodeURIComponent(pointer)}`,
      );
      if (generation !== contextGeneration.current) return;
      verifiedSet.current = true;
      sessionStorage.setItem(setKey, pointer);
      if (sessionStorage.getItem("wordgrove-set-focus") === pointer)
        sessionStorage.removeItem("wordgrove-set-focus");
      setSetId(pointer);
      setSetTerms(view.targets.map((w) => w.term));
      setContextState("ready");
    } catch (e) {
      if (generation !== contextGeneration.current) return;
      if (legacySet.current && e instanceof ApiError && e.status === 404) {
        setSetPointer("");
        setContextState("none");
        return;
      }
      setContextState("failed");
    }
  }
  useEffect(() => {
    if (setPointer && !namedPointer) void loadContext(setPointer);
    return () => {
      contextGeneration.current++;
    };
  }, [setPointer]);
  function clearSet(preservePointer = false) {
    contextGeneration.current++;
    setSetPointer("");
    setSetId("");
    setSetTerms([]);
    setContextState("none");
    if (preservePointer) return;
    sessionStorage.removeItem(setKey);
    if (setPointer) sessionStorage.setItem(dismissKey, setPointer);
    if (
      verifiedSet.current &&
      sessionStorage.getItem("wordgrove-set-focus") === setPointer
    )
      sessionStorage.removeItem("wordgrove-set-focus");
  }
  async function load(value: string, explicit = false) {
    if (loading.current || dictation.isActive() || namedLoading) return;
    historyPending.current = true;
    historyIntent.current = value;
    setHistoryBlocked(true);
    namedGeneration.current++;
    setNamedLoading(false);
    voice.stop();
    setReplyAcknowledged(false);
    const current = ++operation.current;
    if (explicit)
      recoveryIntent.current = {
        kind: "history",
        generation: current,
        operation: current,
        initiator: document.activeElement,
      };
    loading.current = true;
    setBusy(true);
    setLoadingHistory(true);
    setAnnouncement("");
    setError("");
    try {
      const history = await api<{
        messages: Message[];
        vocabularyContext?: typeof namedSet;
      }>(`conversation?id=${encodeURIComponent(value)}`);
      if (!mounted.current || current !== operation.current) return;
      historyPending.current = false;
      setHistoryBlocked(false);
      setId(value);
      followNext.current = true;
      setMessages(history.messages);
      setNamedSet(null);
      setNamedPointer("");
      setNamedError("");
      sessionStorage.removeItem(namedKey);
      if (history.vocabularyContext) {
        clearSet();
        setFocusWordId("");
        setNamedSet(history.vocabularyContext);
        setNamedPointer(history.vocabularyContext.id);
      }
      setMode(state.conversations.find((c) => c.id === value)?.mode || "demo");
      localStorage.setItem(conversationKey, value);
      if (localStorage.getItem("wordgrove-conversation") === value)
        localStorage.removeItem("wordgrove-conversation");
    } catch (e) {
      if (mounted.current && current === operation.current)
        setError(e as Error);
    } finally {
      if (current === operation.current) loading.current = false;
      if (mounted.current && current === operation.current) setBusy(false);
      setLoadingHistory(false);
    }
  }
  async function send() {
    if (
      !text.trim() ||
      historyPending.current ||
      (mode === "live" && !state.liveConfigured) ||
      loading.current ||
      dictation.isActive() ||
      contextBlocked ||
      namedBlocked
    )
      return;
    voice.stop();
    setReplyAcknowledged(false);
    const current = ++operation.current;
    loading.current = true;
    setBusy(true);
    setError("");
    setAnnouncement("");
    try {
      let activeId = id;
      if (!activeId) {
        const created = await api<{ id: string; mode: "demo" | "live" }>(
          "new-conversation",
          { mode },
        );
        if (!mounted.current || current !== operation.current) return;
        activeId = created.id;
        setId(activeId);
        setMode(created.mode);
        localStorage.setItem(conversationKey, activeId);
      }
      const result = await api<{ reply: string; messageId: string }>("tutor", {
        id: activeId,
        text,
        ...(focusWordId && !namedSet ? { focusWordId } : {}),
        ...(lessonSetId ? { setId: lessonSetId } : {}),
        ...(namedSet
          ? {
              vocabularySetId: namedSet.id,
              expectedRevision: namedSet.revision,
            }
          : {}),
      });
      if (!mounted.current || current !== operation.current) return;
      followNext.current = nearBottom.current;
      setMessages((previous) => [
        ...previous,
        { role: "user", content: text },
        { id: result.messageId, role: "assistant", content: result.reply },
      ]);
      setText("");
      setAnnouncement(
        message("talk.replyAnnouncement", { reply: result.reply }),
      );
      setReplyAcknowledged(true);
      if (replyTimer.current) clearTimeout(replyTimer.current);
      replyTimer.current = setTimeout(() => {
        if (mounted.current) setReplyAcknowledged(false);
      }, 260);
      void refresh().catch(() =>
        setError(message("talk.yourReplyIsSavedReloadToRefresh")),
      );
    } catch (e) {
      if (mounted.current && current === operation.current) {
        if (
          namedSet &&
          e instanceof ApiError &&
          e.code === "TALK_CONTEXT_INVALID"
        )
          setNamedError(e);
        else setError(e as Error);
      }
    } finally {
      if (current === operation.current) loading.current = false;
      if (mounted.current && current === operation.current) setBusy(false);
    }
  }
  return (
    <section className="tutor-page talk-page" aria-labelledby="tutor-title">
      <header className="tutor-header">
        <div className="tutor-title">
          <h1 id="tutor-title">{t("talk.talkWithPippa")}</h1>
          <p>
            {language(state.preferences.learning)}
            {mode === "demo" ? t("talk.sampleConversation") : ""}
          </p>
        </div>
        <div className="tutor-header-actions">
          <button
            className="silver-secondary"
            aria-label={t("talk.newChat")}
            disabled={changingBlocked}
            onClick={newChat}
          >
            <Plus size={16} aria-hidden="true" />
            {t("talk.newChat_812da")}
          </button>
          <button
            className="tutor-options-button"
            aria-label={t("talk.chatOptionsAndHistory")}
            aria-expanded={optionsOpen}
            aria-controls="tutor-options"
            onClick={() => setOptionsOpen((v) => !v)}
          >
            <SlidersHorizontal size={18} aria-hidden="true" />
            <span>{t("legacyLesson.options")}</span>
          </button>
        </div>
      </header>
      {optionsOpen && (
        <div className="tutor-options" id="tutor-options">
          <div className="tutor-mode-line">
            {!id && (
              <label>
                {t("talk.mode")}{" "}
                <select
                  disabled={changingBlocked}
                  value={mode}
                  onChange={(e) => {
                    if (!changingBlocked)
                      setMode(e.target.value as typeof mode);
                  }}
                >
                  <option value="demo">
                    {t("talk.sampleConversation_5c773")}
                  </option>
                  <option value="live" disabled={!state.liveConfigured}>
                    {t("talk.aiConversation")}
                  </option>
                </select>
              </label>
            )}
            {id && (
              <span>
                {mode === "demo"
                  ? t("talk.sampleConversation_5c773")
                  : t("talk.aiConversation_73f8d")}
              </span>
            )}
            <span className="tutor-local-note">
              {t("talk.savedOnThisDevice")}
            </span>
          </div>

          {!namedSet && !lessonSetId && (
            <label>
              {t("talk.focusWordOptional")}
              <select
                value={focusWordId}
                disabled={
                  changingBlocked || Boolean(namedSet) || Boolean(lessonSetId)
                }
                onChange={(e) => {
                  if (!changingBlocked) setFocusWordId(e.target.value);
                }}
              >
                <option value="">{t("talk.chooseASavedWord")}</option>
                {focusWords.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.term}
                  </option>
                ))}
              </select>
            </label>
          )}
          {state.conversations.length > 0 && (
            <label>
              {t("talk.continueAConversation")}
              <select
                aria-label={t("talk.continueAConversation_08d5a")}
                value={id}
                disabled={changingBlocked}
                onChange={(e) => e.target.value && void load(e.target.value)}
              >
                <option value="">{t("talk.chooseASavedConversation")}</option>
                {state.conversations.map((c) => (
                  <option key={c.id} value={c.id}>
                    {date(c.created, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}{" "}
                    · {c.mode === "live" ? t("talk.ai") : t("talk.sample")}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="hint">
            {t("talk.aiGuidanceCanBeInaccurateSampleConversations")}
          </p>
        </div>
      )}
      <div className="tutor-context">
        {namedLoading && <p role="status">{t("talk.loadingYourSetWords")}</p>}
        {namedError && (
          <div role="alert">
            <p>{present(namedError)}</p>
            <button
              className="silver-secondary"
              disabled={changingBlocked || namedLoading}
              ref={contextRetry}
              onKeyDown={recoveryKey}
              onClick={(event) => {
                if (event.detail <= 1) void chooseSet(namedPointer, true);
              }}
            >
              {t("talk.reloadSet")}
            </button>
            <button
              className="silver-link"
              disabled={changingBlocked}
              onClick={() => void chooseSet("")}
            >
              {t("talk.useGeneralChatInstead")}
            </button>
          </div>
        )}
        {namedSet && (
          <details>
            <summary>
              {namedSet.title} · {namedSet.words.length}
              {t("talk.words")}
            </summary>
            <p>{namedSet.words.map((word) => word.term).join(" · ")}</p>
          </details>
        )}
        {contextState === "pending" && (
          <p role="status">{t("talk.loadingYourCompleteVocabularySet")}</p>
        )}
        {contextState === "failed" && (
          <div role="alert">
            <p>{t("talk.yourSetContextCouldNotLoadYour")}</p>
            <button
              className="silver-secondary"
              disabled={changingBlocked}
              onClick={() => void loadContext(setPointer)}
            >
              {t("talk.retryContext")}
            </button>
          </div>
        )}
        {contextState === "ready" && (
          <details>
            <summary>
              {t("talk.contextCount", { count: setTerms.length })}
            </summary>
            <p className="tutor-set-terms">{setTerms.join(" · ")}</p>
          </details>
        )}
        {setPointer && (
          <button
            className="silver-link"
            disabled={changingBlocked}
            onClick={() => {
              if (!changingBlocked) clearSet();
            }}
          >
            {t("talk.useGeneralChatInstead")}
          </button>
        )}
        {!setPointer && focusWordId && (
          <p>
            {t("talk.focus")}{" "}
            <strong>
              {focusWords.find((w) => w.id === focusWordId)?.term}
            </strong>
          </p>
        )}
      </div>
      <div className="talk-context-choice">
        {setsError && (
          <div>
            <p className="tutor-voice-status" role="status">
              {present(setsError)}
            </p>
            <button
              className="silver-link"
              disabled={setsLoading}
              ref={setsRetry}
              onKeyDown={recoveryKey}
              onClick={(event) => {
                if (event.detail <= 1) void loadSets(true);
              }}
            >
              {t("talk.retrySets")}
            </button>
          </div>
        )}{" "}
        <label>
          {t("talk.practiseASet")}
          <select
            ref={setChooser}
            onKeyDown={(event) => {
              if (
                (event.key === "Enter" || event.key === " ") &&
                (event.repeat || recoveryHeld.current.has(event.key))
              )
                event.preventDefault();
            }}
            value={namedPointer}
            disabled={changingBlocked || namedLoading}
            onChange={(event) => void chooseSet(event.target.value)}
          >
            <option value="">{t("talk.generalConversation")}</option>
            {namedSet && !sets.some((set) => set.id === namedSet.id) && (
              <option value={namedSet.id}>
                {namedSet.title} · {namedSet.words.length}
                {t("talk.words")}
              </option>
            )}
            {sets.map((set) => (
              <option key={set.id} value={set.id}>
                {set.title} · {set.wordCount}
                {t("talk.words")}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div
        className="talk-stage"
        data-state={
          dictation.listening
            ? "listening"
            : voice.speaking
              ? "speaking"
              : busy
                ? "thinking"
                : "ready"
        }
      >
        <div className="talk-pippa">
          <img
            src={`/illustrations/pippa-pixel/${state.companion.selected}.png`}
            width={192}
            height={192}
            alt={t("talk.pippa")}
            className={replyAcknowledged ? "talk-ack" : ""}
            draggable={false}
          />
        </div>
        <p className="talk-state" role="status">
          {talkState}
        </p>
        {!latestReply && (
          <p className="talk-purpose">
            {!state.progress.total
              ? t("talk.addAFewWordsThenPractiseThem")
              : t("talk.practiseYourWordsOneQuestionAtA")}
          </p>
        )}
        {!state.progress.total && (
          <button
            className="silver-primary"
            onClick={() => createSet({ state, go })}
          >
            {t("importer.createSet")}
          </button>
        )}
        {(state.progress.total > 0 || namedSet || lessonSetId) && (
          <button
            className="silver-primary talk-voice"
            aria-label={
              dictation.finalizing
                ? t("importer.finishingDictation")
                : dictation.listening
                  ? t("talk.stopDictation")
                  : dictation.supported
                    ? t("talk.dictateMessage")
                    : t("talk.typeToPippa")
            }
            aria-pressed={dictation.listening}
            aria-describedby="tutor-mic-privacy"
            disabled={
              busy || dictation.finalizing || contextBlocked || namedBlocked
            }
            onClick={() => {
              voice.stop();
              if (!dictation.supported) {
                composer.current?.focus();
                return;
              }
              if (dictation.listening) {
                finishIntent.current = {
                  epoch: operation.current,
                  initiator: document.activeElement,
                };
                dictation.stop();
              } else {
                finishIntent.current = null;
                dictation.start();
              }
            }}
          >
            {!dictation.supported ? (
              <ArrowUp size={22} aria-hidden="true" />
            ) : dictation.listening ? (
              <Square size={22} aria-hidden="true" />
            ) : (
              <Mic size={22} aria-hidden="true" />
            )}
            {dictation.finalizing
              ? t("talk.finishing")
              : dictation.listening
                ? t("talk.doneSpeaking")
                : dictation.supported
                  ? t("talk.talkToPippa")
                  : t("talk.typeToPippa")}
          </button>
        )}
      </div>
      {latestReply && (
        <article
          className="talk-latest"
          aria-label={t("talk.pippaSLatestReply")}
        >
          <span>{t("talk.pippa")}</span>
          <p id="pippa-latest-reply" tabIndex={-1}>
            {latestReply}
          </p>
          {latestMessage?.id && (
            <ReplyVoice
              controller={voice}
              configured={state.liveConfigured}
              blocked={changingBlocked || contextBlocked || namedBlocked}
            />
          )}
        </article>
      )}
      <div
        className="tutor-conversation"
        aria-label={t("talk.conversation")}
        aria-busy={busy}
      >
        {!messages.length ? (
          <div className="tutor-empty">
            <div>
              <h2>{t("talk.whatWouldYouLikeToPractise")}</h2>
              <p>
                {lessonSetId
                  ? t("talk.letSUseTheWordsFromYour")
                  : t("talk.tryAShortConversationWithYourSaved")}
              </p>
            </div>
            <details className="talk-starters">
              <summary>{t("talk.tryAPrompt")}</summary>
              <div className="tutor-prompts">
                {[
                  "Help me practise my saved words.",
                  "Ask me about my day.",
                  "Help me write a sentence.",
                ].map((prompt) => (
                  <button
                    key={prompt}
                    className="tutor-prompt"
                    disabled={changingBlocked}
                    onClick={() => usePrompt(prompt)}
                  >
                    {t(
                      (
                        {
                          "Help me practise my saved words.":
                            "talk.promptWords",
                          "Ask me about my day.": "talk.promptDay",
                          "Help me write a sentence.": "talk.promptSentence",
                        } as const
                      )[prompt as "Help me practise my saved words."],
                    )}
                  </button>
                ))}
              </div>
            </details>
          </div>
        ) : (
          <details
            className="talk-transcript"
            open={transcriptOpen}
            onToggle={(event) => setTranscriptOpen(event.currentTarget.open)}
          >
            <summary>
              {t("talk.transcriptCount", { count: messages.length })}
            </summary>
            <div
              className="tutor-transcript"
              role="log"
              aria-live="off"
              aria-label={t("talk.savedMessages")}
            >
              {messages.map((message, i) => (
                <article
                  className={`message ${message.role}`}
                  key={i}
                  aria-label={
                    message.role === "user"
                      ? t("talk.yourMessage")
                      : t("talk.pippaSReply")
                  }
                >
                  <span>
                    {message.role === "user" ? t("talk.you") : t("talk.pippa")}
                  </span>
                  <p>{message.content}</p>
                </article>
              ))}
            </div>
          </details>
        )}
        {busy && (
          <p className="tutor-pending" role="status">
            {loadingHistory
              ? t("talk.loadingConversation")
              : t("talk.preparingAReply")}
          </p>
        )}
      </div>
      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {present(announcement)}
      </p>
      <div className="tutor-composer-area">
        {mode === "live" && !id && (
          <p className="tutor-paid-note">
            {t("talk.sendSharesYourMessageAndSelectedContext")}
          </p>
        )}
        {!state.liveConfigured && (!id || mode === "live") && (
          <p className="hint">
            {t("talk.aiConversationIsUnavailableConfigureAiIn")}
          </p>
        )}
        {historyBlocked && !busy && (
          <button
            className="silver-link"
            ref={historyRetry}
            onKeyDown={recoveryKey}
            onClick={(event) => {
              if (event.detail <= 1) void load(historyIntent.current, true);
            }}
          >
            {t("talk.checkConversation")}
          </button>
        )}
        {error && (
          <p className="error tutor-error" role="alert">
            {present(error)}
          </p>
        )}
        <form
          className="tutor-composer"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="sr-only" htmlFor="tutor-message">
            {t("talk.messageTutor")}
          </label>
          <textarea
            ref={composer}
            readOnly={busy}
            aria-busy={busy}
            id="tutor-message"
            rows={2}
            maxLength={2000}
            autoComplete="off"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setTranscriptSource(false);
            }}
            placeholder={t("talk.orTypeToPippa")}
            onKeyDown={(e) => {
              if (
                e.key !== "Enter" ||
                e.shiftKey ||
                e.nativeEvent.isComposing ||
                e.keyCode === 229
              )
                return;
              e.preventDefault();
              if (e.repeat || heldEnter.current) return;
              heldEnter.current = true;
              void send();
            }}
          />
          <div className="tutor-composer-actions">
            <span className="tutor-key-hint">
              {t("talk.enterToSendShiftEnterForA")}
            </span>
            <button
              className="silver-primary tutor-send"
              aria-label={t("talk.sendMessage")}
              disabled={
                busy ||
                dictating ||
                !text.trim() ||
                historyBlocked ||
                (mode === "live" && !state.liveConfigured) ||
                contextBlocked ||
                namedBlocked
              }
            >
              <span>{t("talk.send")}</span>
              <ArrowUp size={18} aria-hidden="true" />
            </button>
          </div>
        </form>
        <p id="tutor-mic-privacy" className="tutor-mic-privacy">
          {transcriptSource
            ? t("talk.browserTranscriptEditable")
            : dictation.supported
              ? t("talk.dictationMayUseYourBrowserVendorS")
              : t("talk.microphoneTranscriptionUnavailableTypeInstead")}
        </p>
        {dictation.error && (
          <p className="tutor-voice-status" role="status">
            {present(dictation.error)}
          </p>
        )}
        <div ref={end} />
      </div>
    </section>
  );
}
