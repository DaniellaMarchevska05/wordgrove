"use client";
import { useProfileApi } from "./profile-context";
import { useEffect, useRef, useState } from "react";
import {} from "./types";
import type { coachingHistory } from "@/lib/audio-coaching";
type History = ReturnType<typeof coachingHistory>;
export default function AudioCoach({
  wordId,
  configured,
}: {
  wordId?: string;
  configured: boolean;
}) {
  const api = useProfileApi();
  const [prompt, setPrompt] = useState<{
      id: string;
      term: string;
      prompt: string;
    } | null>(null),
    [file, setFile] = useState<File | null>(null),
    [consent, setConsent] = useState(false),
    [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false),
    [error, setError] = useState(""),
    [history, setHistory] = useState<History>([]),
    [reading, setReading] = useState(false);
  const statusGeneration = useRef(0),
    confirmed = useRef(new Map<string, History[number]>());
  function mergeHistory(rows: History) {
    const merged = new Map(rows.map((j) => [j.id, j]));
    for (const [id, job] of confirmed.current)
      if (!merged.get(id)?.result) merged.set(id, job);
    return [...merged.values()].sort((a, b) => b.created - a.created);
  }
  const inFlight = useRef(false),
    generation = useRef(0);
  useEffect(() => {
    generation.current++;
    setPrompt(null);
    setFile(null);
    setConsent(false);
    setSent(false);
    setError("");
  }, [wordId]);
  useEffect(() => {
    let active = true;
    const request = ++statusGeneration.current;
    api<History>("coaching")
      .then((v) => {
        if (active && request === statusGeneration.current)
          setHistory(mergeHistory(v));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  async function prepare() {
    if (!wordId || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    const current = generation.current;
    try {
      const p = await api<{ id: string; term: string; prompt: string }>(
        "audio-prompt",
        { wordId },
      );
      if (current === generation.current) {
        setPrompt(p);
        setSent(false);
        setConsent(false);
        setFile(null);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function read() {
    const request = ++statusGeneration.current;
    setReading(true);
    try {
      const rows = await api<History>("coaching-status", {});
      if (request === statusGeneration.current) setHistory(mergeHistory(rows));
    } catch {
      if (request === statusGeneration.current)
        setError(
          "Could not read the saved request status. Your recording has not been resent.",
        );
    } finally {
      if (request === statusGeneration.current) setReading(false);
    }
  }
  async function send() {
    if (inFlight.current || !prompt || !file || !consent || sent) return;
    inFlight.current = true;
    ++statusGeneration.current;
    setReading(false);
    setBusy(true);
    setSent(true);
    setConsent(false);
    setError("");
    const data = new FormData();
    data.append("file", file);
    data.append("promptId", prompt.id);
    data.append("consent", "true");
    try {
      const saved = await api<{
        id: string;
        state: string;
        result: History[number]["result"];
      }>("audio-coach", data);
      const job = {
        id: saved.id,
        state: saved.state as History[number]["state"],
        result: saved.result,
        created: Date.now(),
      };
      confirmed.current.set(job.id, job);
      ++statusGeneration.current;
      setHistory((previous) =>
        mergeHistory([job, ...previous.filter((j) => j.id !== job.id)]),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setFile(null);
      inFlight.current = false;
      setBusy(false);
      void read();
    }
  }
  return (
    <details
      className="progress-section audio-coach settings-details"
      open={Boolean(prompt || busy || sent || error || history.length)}
    >
      <summary>Recording feedback · optional paid AI</summary>
      <p>
        Upload a WAV or MP3 for approximate pronunciation coaching. The model
        evaluates the supplied recording; it does not verify your voice, live
        microphone, grammar or mastery. This never earns learning rewards.
      </p>
      {!configured && (
        <p>
          A server-side OpenAI key is required. Free browser and typed practice
          above make no paid call.
        </p>
      )}
      <button
        className="secondary"
        disabled={!wordId || busy}
        onClick={() => void prepare()}
      >
        Prepare a recording prompt
      </button>
      {prompt && (
        <>
          <p>
            <b>Read:</b> {prompt.prompt}
          </p>
          <label>
            Recording · WAV/MP3 · 2 MB / 30 seconds maximum
            <input
              type="file"
              accept="audio/wav,audio/mpeg,audio/mp3"
              disabled={busy || sent}
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setConsent(false);
              }}
            />
          </label>
          <label className="audio-consent">
            <input
              type="checkbox"
              checked={consent}
              disabled={busy || sent}
              onChange={(e) => setConsent(e.target.checked)}
            />{" "}
            I agree to send this recording to OpenAI for a paid request. Raw
            audio is not stored locally.
          </label>
          <button
            className="primary"
            disabled={!configured || !file || !consent || busy || sent}
            onClick={() => void send()}
          >
            {busy ? "Sending…" : "Send recording · paid"}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        className="silver-link"
        disabled={reading}
        onClick={() => void read()}
      >
        Read saved feedback/status · no resend
      </button>
      <p className="hint">
        A lost response can leave billing or processing unknown. It is never
        retried automatically. Prepare a new prompt only if you intentionally
        want another paid request.
      </p>
      {history.map((j) => (
        <details key={j.id} open={j.state === "succeeded"}>
          <summary>
            {j.state === "succeeded"
              ? "Model coaching"
              : j.state === "unknown"
                ? "Outcome unknown · not resent"
                : j.state}{" "}
            · {new Date(j.created).toLocaleString()}
          </summary>
          {j.result && (
            <>
              <p>Prompt: {j.result.prompt}</p>
              <p className="lesson-reading">{j.result.text}</p>
            </>
          )}
        </details>
      ))}
    </details>
  );
}
