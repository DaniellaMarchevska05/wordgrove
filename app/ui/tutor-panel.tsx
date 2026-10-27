"use client";
import { profileKey, useProfileApi } from "./profile-context";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Mic, Plus, Square, SlidersHorizontal } from "lucide-react";
import { useDictation, useBrowserVoice } from "./browser-speech";
import { ApiError, type PanelProps } from "./types";
type Message = { role: "user" | "assistant"; content: string };
export default function TutorPanel({ state, refresh }: PanelProps) {
  const api = useProfileApi();
  const scope =
    state.profile?.id ??
    `${state.preferences.learning}:${state.preferences.native}`;
  const conversationKey = profileKey("wordgrove-conversation", scope),
    draftKey = profileKey("wordgrove-tutor-draft", scope),
    setKey = profileKey("wordgrove-set-focus", scope),
    focusKey = profileKey("wordgrove-lesson-focus", scope),
    dismissKey = profileKey("wordgrove-set-dismissed", scope);
  const mounted = useRef(true),
    operation = useRef(0),
    legacySet = useRef(false),
    verifiedSet = useRef(false);

  const [setPointer, setSetPointer] = useState(() => {
    if (typeof window === "undefined") return "";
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
  const [id, setId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [mode, setMode] = useState<"demo" | "live">("demo");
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
  const voice = useBrowserVoice(state.preferences.learning);
  const loading = useRef(false);
  const [busy, setBusy] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false),
    [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState("");
  const [optionsOpen, setOptionsOpen] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null),
    end = useRef<HTMLDivElement>(null),
    heldEnter = useRef(false),
    nearBottom = useRef(true),
    followNext = useRef(false);
  const dictating = dictation.listening || dictation.finalizing;
  const changingBlocked = busy || dictating;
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
    };
    const clear = () => {
      heldEnter.current = false;
    };
    window.addEventListener("keyup", release);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", clear);
    };
  }, []);
  function newChat() {
    if (loading.current || dictation.isActive()) return;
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
    if (stored && state.conversations.some((c) => c.id === stored))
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
    if (setPointer) void loadContext(setPointer);
    return () => {
      contextGeneration.current++;
    };
  }, [setPointer]);
  function clearSet() {
    contextGeneration.current++;
    setSetPointer("");
    setSetId("");
    setSetTerms([]);
    setContextState("none");
    sessionStorage.removeItem(setKey);
    if (setPointer) sessionStorage.setItem(dismissKey, setPointer);
    if (
      verifiedSet.current &&
      sessionStorage.getItem("wordgrove-set-focus") === setPointer
    )
      sessionStorage.removeItem("wordgrove-set-focus");
  }
  async function load(value: string) {
    if (loading.current || dictation.isActive()) return;
    const current = ++operation.current;
    loading.current = true;
    setBusy(true);
    setLoadingHistory(true);
    setAnnouncement("");
    setError("");
    try {
      const history = await api<{ messages: Message[] }>(
        `conversation?id=${encodeURIComponent(value)}`,
      );
      if (!mounted.current || current !== operation.current) return;
      setId(value);
      followNext.current = true;
      setMessages(history.messages);
      setMode(state.conversations.find((c) => c.id === value)?.mode || "demo");
      localStorage.setItem(conversationKey, value);
      if (localStorage.getItem("wordgrove-conversation") === value)
        localStorage.removeItem("wordgrove-conversation");
    } catch (e) {
      if (mounted.current && current === operation.current)
        setError((e as Error).message);
    } finally {
      if (current === operation.current) loading.current = false;
      if (mounted.current && current === operation.current) setBusy(false);
      setLoadingHistory(false);
    }
  }
  async function send() {
    if (
      !text.trim() ||
      loading.current ||
      dictation.isActive() ||
      contextBlocked
    )
      return;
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
      const result = await api<{ reply: string }>("tutor", {
        id: activeId,
        text,
        ...(focusWordId ? { focusWordId } : {}),
        ...(lessonSetId ? { setId: lessonSetId } : {}),
      });
      if (!mounted.current || current !== operation.current) return;
      followNext.current = nearBottom.current;
      setMessages((previous) => [
        ...previous,
        { role: "user", content: text },
        { role: "assistant", content: result.reply },
      ]);
      setText("");
      setAnnouncement(`Pippa replied: ${result.reply}`);
      void refresh().catch(() =>
        setError(
          "Your reply is saved. Reload to refresh the conversation list.",
        ),
      );
    } catch (e) {
      if (mounted.current && current === operation.current)
        setError((e as Error).message);
    } finally {
      if (current === operation.current) loading.current = false;
      if (mounted.current && current === operation.current) setBusy(false);
    }
  }
  return (
    <section className="tutor-page" aria-labelledby="tutor-title">
      <header className="tutor-header">
        <div className="tutor-title">
          <h1 id="tutor-title">Tutor</h1>
          <p>
            {state.preferences.learning} ·{" "}
            {mode === "demo" ? "Free scripted demo" : "Live AI · paid"}
          </p>
        </div>
        <div className="tutor-header-actions">
          <button
            className="silver-secondary"
            disabled={changingBlocked}
            onClick={newChat}
          >
            <Plus size={16} aria-hidden="true" /> New chat
          </button>
          <button
            className="tutor-options-button"
            aria-label="Chat options and history"
            aria-expanded={optionsOpen}
            aria-controls="tutor-options"
            onClick={() => setOptionsOpen((v) => !v)}
          >
            <SlidersHorizontal size={18} aria-hidden="true" />
            <span>Options</span>
          </button>
        </div>
      </header>
      {optionsOpen && (
        <div className="tutor-options" id="tutor-options">
          <div className="tutor-mode-line">
            {!id && (
              <label>
                Mode{" "}
                <select
                  disabled={changingBlocked}
                  value={mode}
                  onChange={(e) => {
                    if (!changingBlocked)
                      setMode(e.target.value as typeof mode);
                  }}
                >
                  <option value="demo">Free scripted demo</option>
                  <option value="live">Live AI · paid</option>
                </select>
              </label>
            )}
            {id && (
              <span>
                {mode === "demo" ? "No AI calls" : "OpenAI conversation"}
              </span>
            )}
            <span className="tutor-local-note">Saved on this device</span>
          </div>

          <label>
            Focus word (optional)
            <select
              value={focusWordId}
              disabled={changingBlocked}
              onChange={(e) => {
                if (!changingBlocked) setFocusWordId(e.target.value);
              }}
            >
              <option value="">Choose a saved word</option>
              {focusWords.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.term}
                </option>
              ))}
            </select>
          </label>
          {state.conversations.length > 0 && (
            <label>
              Continue a conversation
              <select
                aria-label="Continue a conversation"
                value={id}
                disabled={changingBlocked}
                onChange={(e) => e.target.value && void load(e.target.value)}
              >
                <option value="">Choose a saved conversation</option>
                {state.conversations.map((c) => (
                  <option key={c.id} value={c.id}>
                    {new Date(c.created).toLocaleString()} · {c.mode}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p>
            Live grammar and pronunciation guidance is approximate model advice,
            not a verified score. Demo replies are scripted. Live failures never
            use a demo substitute.
          </p>
        </div>
      )}
      <div className="tutor-context">
        {contextState === "pending" && (
          <p role="status">Loading your complete vocabulary set…</p>
        )}
        {contextState === "failed" && (
          <div role="alert">
            <p>
              Your set context could not load. Your draft and saved set pointer
              are preserved.
            </p>
            <button
              className="silver-secondary"
              disabled={changingBlocked}
              onClick={() => void loadContext(setPointer)}
            >
              Retry context
            </button>
          </div>
        )}
        {contextState === "ready" && (
          <details>
            <summary>Vocabulary set: {setTerms.length} words</summary>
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
            Use general chat instead
          </button>
        )}
        {!setPointer && focusWordId && (
          <p>
            Focus:{" "}
            <strong>
              {focusWords.find((w) => w.id === focusWordId)?.term}
            </strong>
          </p>
        )}
      </div>
      <div
        className="tutor-conversation"
        aria-label="Conversation"
        aria-busy={busy}
      >
        {!messages.length ? (
          <div className="tutor-empty">
            <img
              src={`/illustrations/pippa-pixel/${state.companion.selected}.png`}
              width={48}
              height={48}
              alt="Pippa"
              draggable={false}
            />
            <div>
              <h2>What would you like to practise?</h2>
              <p>
                {lessonSetId
                  ? "Let’s use the words from your set."
                  : "Try a short conversation with your saved words."}
              </p>
            </div>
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
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div
            className="tutor-transcript"
            role="log"
            aria-live="off"
            aria-label="Saved messages"
          >
            {messages.map((message, i) => (
              <article
                className={`message ${message.role}`}
                key={i}
                aria-label={
                  message.role === "user" ? "Your message" : "Pippa’s reply"
                }
              >
                <span>{message.role === "user" ? "You" : "Pippa"}</span>
                <p>{message.content}</p>
              </article>
            ))}
          </div>
        )}
        {busy && (
          <p className="tutor-pending" role="status">
            {loadingHistory ? "Loading conversation…" : "Preparing a reply…"}
          </p>
        )}
      </div>
      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </p>
      <div className="tutor-composer-area">
        {mode === "live" && (
          <p className="tutor-paid-note">
            {id
              ? "Live AI · paid"
              : "Sending starts a paid OpenAI conversation."}{" "}
            Your message, relevant saved words and conversation are sent to
            OpenAI.
          </p>
        )}
        {error && (
          <p className="error tutor-error" role="alert">
            {error}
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
            Message tutor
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
            placeholder="Write a message…"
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
            <button
              type="button"
              className="tutor-mic"
              aria-label={
                dictation.finalizing
                  ? "Finishing dictation…"
                  : dictation.listening
                    ? "Stop dictation"
                    : "Dictate message"
              }
              aria-describedby="tutor-mic-privacy"
              aria-pressed={dictation.listening}
              disabled={busy || !dictation.supported || dictation.finalizing}
              onClick={() =>
                dictation.listening ? dictation.stop() : dictation.start()
              }
            >
              {dictation.listening ? (
                <Square size={18} aria-hidden="true" />
              ) : (
                <Mic size={18} aria-hidden="true" />
              )}
              <span>
                {dictation.finalizing
                  ? "Finishing…"
                  : dictation.listening
                    ? "Stop"
                    : "Dictate"}
              </span>
            </button>
            <span className="tutor-key-hint">
              Enter to send · Shift+Enter for a new line
            </span>
            <button
              className="silver-primary tutor-send"
              aria-label="Send message"
              disabled={busy || dictating || !text.trim() || contextBlocked}
            >
              <span>Send</span>
              <ArrowUp size={18} aria-hidden="true" />
            </button>
          </div>
        </form>
        <p id="tutor-mic-privacy" className="tutor-mic-privacy">
          {transcriptSource
            ? "Browser transcript · editable"
            : dictation.supported
              ? "Dictation may use your browser vendor’s servers. Edit before sending."
              : "Microphone transcription unavailable · type instead."}
        </p>
        {dictation.error && (
          <p className="tutor-voice-status" role="status">
            {dictation.error}
          </p>
        )}
        {voice.available && messages.some((m) => m.role === "assistant") && (
          <button
            className="silver-link tutor-listen"
            onClick={() =>
              voice.speak(
                [...messages].reverse().find((m) => m.role === "assistant")!
                  .content,
              )
            }
          >
            Listen to reply
          </button>
        )}
        {voice.note && <p role="status">{voice.note}</p>}
        <div ref={end} />
      </div>
    </section>
  );
}
