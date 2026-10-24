"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, MessageCircle, Plus, Sparkles } from "lucide-react";
import { useDictation, useBrowserVoice } from "./browser-speech";
import { api, type PanelProps } from "./types";
type Message = { role: "user" | "assistant"; content: string };
export default function TutorPanel({ state, refresh }: PanelProps) {
  const [setPointer, setSetPointer] = useState(() =>
    typeof window === "undefined"
      ? ""
      : sessionStorage.getItem("wordgrove-set-focus") || "",
  );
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
  const [text, setText] = useState("");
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
  const [error, setError] = useState("");
  useEffect(() => {
    const focus = sessionStorage.getItem("wordgrove-lesson-focus");
    if (focus && focusWords.some((w) => w.id === focus)) setFocusWordId(focus);
    const stored = localStorage.getItem("wordgrove-conversation");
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
      setSetId(pointer);
      setSetTerms(view.targets.map((w) => w.term));
      setContextState("ready");
    } catch {
      if (generation === contextGeneration.current) setContextState("failed");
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
    sessionStorage.removeItem("wordgrove-set-focus");
  }
  async function load(value: string) {
    if (loading.current) return;
    loading.current = true;
    setBusy(true);
    setError("");
    try {
      const history = await api<{ messages: Message[] }>(
        `conversation?id=${encodeURIComponent(value)}`,
      );
      setId(value);
      setMessages(history.messages);
      setMode(state.conversations.find((c) => c.id === value)?.mode || "demo");
      localStorage.setItem("wordgrove-conversation", value);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      loading.current = false;
      setBusy(false);
    }
  }
  async function send() {
    if (
      !text.trim() ||
      loading.current ||
      dictation.listening ||
      contextBlocked
    )
      return;
    loading.current = true;
    setBusy(true);
    setError("");
    try {
      let activeId = id;
      if (!activeId) {
        const created = await api<{ id: string; mode: "demo" | "live" }>(
          "new-conversation",
          { mode },
        );
        activeId = created.id;
        setId(activeId);
        setMode(created.mode);
        localStorage.setItem("wordgrove-conversation", activeId);
      }
      const result = await api<{ reply: string }>("tutor", {
        id: activeId,
        text,
        ...(focusWordId ? { focusWordId } : {}),
        ...(lessonSetId ? { setId: lessonSetId } : {}),
      });
      setMessages((previous) => [
        ...previous,
        { role: "user", content: text },
        { role: "assistant", content: result.reply },
      ]);
      setText("");
      void refresh().catch(() =>
        setError(
          "Your reply is saved. Reload to refresh the conversation list.",
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      loading.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <h1>Tutor</h1>
        <p>
          Practice {state.preferences.learning} with your saved words. Your
          conversation grows with you.
        </p>
      </div>
      <section className="card tutor-card">
        <div className="row spread wrap tutor-toolbar">
          <div className="row">
            <span className="icon-box sage">
              <MessageCircle size={20} />
            </span>
            <div>
              <strong>Pippa · vocabulary tutor</strong>
              <span className="quiet block">
                Practice with your saved words
              </span>
            </div>
          </div>
          <div className="row wrap">
            {!id ? (
              <label className="inline-label">
                Mode
                <select
                  disabled={busy}
                  value={mode}
                  onChange={(e) => setMode(e.target.value as typeof mode)}
                >
                  <option value="demo">Free scripted demo</option>
                  <option value="live">Live AI · paid</option>
                </select>
              </label>
            ) : (
              <span className="pill">
                {mode === "demo"
                  ? "Scripted demo · no AI call"
                  : "Live AI · paid"}
              </span>
            )}
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                setId("");
                setMessages([]);
                setError("");
                localStorage.removeItem("wordgrove-conversation");
              }}
            >
              <Plus size={16} /> New chat
            </button>
          </div>
        </div>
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
              className="secondary"
              disabled={busy}
              onClick={() => void loadContext(setPointer)}
            >
              Retry context
            </button>
          </div>
        )}
        {contextState === "ready" && (
          <p className="hint">Vocabulary set: {setTerms.join(" · ")}</p>
        )}
        {setPointer && (
          <button className="silver-link" disabled={busy} onClick={clearSet}>
            Use general chat instead
          </button>
        )}
        <label className="inline-label">
          Focus word (optional)
          <select
            value={focusWordId}
            disabled={busy}
            onChange={(e) => setFocusWordId(e.target.value)}
          >
            <option value="">Choose a saved word</option>
            {focusWords.map((w) => (
              <option key={w.id} value={w.id}>
                {w.term}
              </option>
            ))}
          </select>
        </label>
        <p className="hint">
          Live feedback can suggest grammar corrections and approximate
          pronunciation guidance. It is model advice, not a verified
          pronunciation score. The free demo is scripted.
        </p>
        {state.conversations.length > 0 && (
          <label className="inline-label conversation-picker">
            Continue a conversation
            <select
              aria-label="Continue a conversation"
              value={id}
              disabled={busy}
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
        <div className="messages" aria-live="polite" aria-busy={busy}>
          {!messages.length ? (
            <div className="tutor-welcome">
              <h2>Practice a conversation</h2>
              <p>
                {mode === "demo"
                  ? "Try the free scripted tutor. It reads real saved words and progress, and remembers earlier turns, without calling a model."
                  : "Your saved vocabulary and recent conversation are sent to OpenAI. The tutor uses read-only tools to tailor practice."}
              </p>
              <button
                className="prompt-chip"
                onClick={() => setText("Help me practice my saved words.")}
              >
                Help me practice my saved words <Sparkles size={15} />
              </button>
            </div>
          ) : (
            messages.map((message, i) => (
              <div className={`message ${message.role}`} key={i}>
                <span>{message.role === "user" ? "YOU" : "PIPPA"}</span>
                <p>{message.content}</p>
              </div>
            ))
          )}
          {busy && <p className="quiet">Preparing a reply…</p>}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="tutor-voice">
          <button
            type="button"
            className="secondary"
            disabled={busy || !dictation.supported || dictation.finalizing}
            onClick={() =>
              dictation.listening ? dictation.stop() : dictation.start()
            }
          >
            {dictation.finalizing
              ? "Finishing dictation…"
              : dictation.listening
                ? "Stop dictation"
                : "Dictate message"}
          </button>
          <span>
            {transcriptSource
              ? "Browser transcript · editable"
              : dictation.supported
                ? "Microphone transcription may use your browser vendor’s servers. Edit, then Send."
                : "Microphone transcription unavailable · type instead."}
          </span>
          {dictation.error && <p role="status">{dictation.error}</p>}
          {voice.available && messages.some((m) => m.role === "assistant") && (
            <button
              type="button"
              className="silver-link"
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
        </div>
        <form
          className="chat-input"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="sr-only" htmlFor="tutor-message">
            Message tutor
          </label>
          <input
            disabled={busy}
            id="tutor-message"
            maxLength={2000}
            autoComplete="off"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setTranscriptSource(false);
            }}
            placeholder="Write a message…"
          />
          <button
            className="primary icon-button"
            aria-label="Send message"
            disabled={
              busy || dictation.listening || !text.trim() || contextBlocked
            }
          >
            <ArrowUp size={21} />
          </button>
        </form>
        <p className="hint">
          {mode === "demo"
            ? "Demo replies are scripted and clearly labeled."
            : "Live AI can make mistakes. No demo answer is substituted if a request fails."}{" "}
          Conversations are stored on this device.
        </p>
      </section>
    </>
  );
}
