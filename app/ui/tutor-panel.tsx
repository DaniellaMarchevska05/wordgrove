"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, MessageCircle, Plus, Sparkles } from "lucide-react";
import Companion from "./companion";
import { api, type PanelProps } from "./types";
type Message = { role: "user" | "assistant"; content: string };
export default function TutorPanel({ state, refresh }: PanelProps) {
  const [id, setId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [mode, setMode] = useState<"demo" | "live">("demo");
  const [text, setText] = useState("");
  const loading = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const stored = localStorage.getItem("wordgrove-conversation");
    if (stored && state.conversations.some((c) => c.id === stored))
      void load(stored);
    // The conversation ID is a local pointer; the server checks its durable record.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
    if (!text.trim() || busy) return;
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
      });
      setMessages((previous) => [
        ...previous,
        { role: "user", content: text },
        { role: "assistant", content: result.reply },
      ]);
      setText("");
      await refresh();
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
        <span className="eyebrow">A PATIENT LITTLE PRACTICE BUDDY</span>
        <h1>
          Say hello to Sprout<span>.</span>
        </h1>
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
              <strong>Sprout</strong>
              <span className="quiet block">
                A little encouragement, always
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
              <Companion small />
              <h2>A safe place to try, and try again.</h2>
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
                <span>{message.role === "user" ? "YOU" : "SPROUT"}</span>
                <p>{message.content}</p>
              </div>
            ))
          )}
          {busy && <p className="quiet">Sprout is tending to your words…</p>}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <form
          className="chat-input"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="sr-only" htmlFor="tutor-message">
            Message Sprout
          </label>
          <input
            disabled={busy}
            id="tutor-message"
            maxLength={2000}
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Let’s try a little conversation…"
          />
          <button
            className="primary icon-button"
            aria-label="Send message"
            disabled={busy || !text.trim()}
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
