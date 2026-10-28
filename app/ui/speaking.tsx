"use client";
import { useProfileApi } from "./profile-context";
import { useEffect, useRef, useState } from "react";
import AudioCoach from "./audio-coach";
import { Mic, Volume2 } from "lucide-react";
import { ApiError, type PanelProps } from "./types";

type Recognition = {
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { results: { transcript: string }[][] }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type Challenge = { id: string; term: string; translation: string };
type Saved = {
  saved: boolean;
  credited: boolean;
  expressionDays: number;
  earned: string[];
};
type Payload = { id: string; sentence: string; source: "typed" | "browser" };

export default function Speaking({ state, go, refresh, notify }: PanelProps) {
  const api = useProfileApi();
  const pair = state.preferences;
  const candidates = state.words.filter(
    (w) => w.learning === pair.learning && w.native === pair.native,
  );
  const [wordId, setWordId] = useState("");
  const word = candidates.find((w) => w.id === wordId) || candidates[0];
  const [supported, setSupported] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [source, setSource] = useState<"typed" | "browser">("typed");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [result, setResult] = useState<Saved | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const inFlight = useRef(false);
  const retry = useRef<Payload | null>(null);
  const generation = useRef(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const languageCode = (
    {
      English: "en-US",
      Ukrainian: "uk-UA",
      Spanish: "es-ES",
      French: "fr-FR",
      German: "de-DE",
      Polish: "pl-PL",
      Czech: "cs-CZ",
    } as Record<string, string>
  )[pair.learning];

  function abortRecognition() {
    const r = recognition.current;
    if (r) {
      r.onresult = null;
      r.onerror = null;
      r.onend = null;
      r.abort();
    }
    setListening(false);
  }
  useEffect(() => {
    const browser = window as unknown as {
      SpeechRecognition?: new () => Recognition;
      webkitSpeechRecognition?: new () => Recognition;
    };
    const Constructor =
      browser.SpeechRecognition || browser.webkitSpeechRecognition;
    setSupported(Boolean(Constructor));
    setSpeechSupported("speechSynthesis" in window);
    if (Constructor) recognition.current = new Constructor();
    return () => {
      const r = recognition.current;
      if (r) {
        r.onresult = null;
        r.onerror = null;
        r.onend = null;
        r.abort();
      }
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);
  async function loadPrompt(keepDraft = false) {
    if (!word) return;
    const current = ++generation.current;
    abortRecognition();
    window.speechSynthesis?.cancel();
    retry.current = null;
    setChallenge(null);
    setResult(null);
    setError("");
    if (!keepDraft) {
      setText("");
      setSource("typed");
    }
    try {
      const next = await api<Challenge>("expression-start", {
        wordId: word.id,
      });
      if (current === generation.current) {
        setChallenge(next);
        if (
          keepDraft &&
          (next.term !== word.term || next.translation !== word.translation)
        ) {
          setText("");
          setSource("typed");
        }
      }
    } catch (e) {
      if (current === generation.current) setError((e as Error).message);
    }
  }
  useEffect(() => {
    void loadPrompt();
    return () => {
      generation.current++;
    };
    // The prompt binds the selected immutable meaning and language pair.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word?.id, word?.term, word?.translation, pair.learning, pair.native]);

  function listen() {
    const r = recognition.current;
    if (!r || busy || result || retry.current) return;
    setError("");
    r.lang = languageCode;
    r.onresult = (event) => {
      setText(event.results[0][0].transcript);
      setSource("browser");
    };
    r.onerror = (event) => {
      setError(
        event.error === "not-allowed"
          ? "Microphone permission was declined. You can type your sentence below."
          : "Speech recognition could not finish. Try again or type below.",
      );
      setListening(false);
    };
    r.onend = () => setListening(false);
    try {
      r.start();
      setListening(true);
    } catch {
      setError("Microphone is busy. Type below or try again.");
    }
  }
  async function submit() {
    if (!challenge || inFlight.current || result) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    abortRecognition();
    const payload = retry.current || {
      id: challenge.id,
      sentence: text,
      source,
    };
    retry.current = payload;
    try {
      const saved = await api<Saved>("expression-answer", payload);
      retry.current = null;
      setResult(saved);
      void refresh().catch(() =>
        notify("Sentence saved. Reload to refresh progress."),
      );
    } catch (e) {
      if (e instanceof ApiError && e.status === 400) retry.current = null;
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="speak-page">
      <div className="page-heading">
        <button className="silver-link" onClick={() => go("Tutor")}>
          Back to Talk
        </button>
        <h1>Sentence practice</h1>
        <p>
          A quick sentence drill. Type or dictate one sentence using a saved
          word.
        </p>
      </div>
      {!word ? (
        <div className="empty">
          <h2>Add a word to practice</h2>
          <p>Save a word in {pair.learning} first.</p>
          <button className="primary" onClick={() => go("Import")}>
            Add words
          </button>
        </div>
      ) : (
        <div className="expression-work">
          <label className="expression-picker">
            Practice word · {pair.learning}
            <select
              value={word.id}
              disabled={busy || listening || Boolean(retry.current)}
              onChange={(e) => setWordId(e.target.value)}
            >
              {candidates.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.term}
                </option>
              ))}
            </select>
          </label>
          <div className="expression-cue">
            <h2>{challenge?.term || word.term}</h2>
            <p>{challenge?.translation || word.translation}</p>
            {word.example && <p className="example">{word.example}</p>}
            {speechSupported && (
              <button
                className="text-link"
                onClick={() => {
                  window.speechSynthesis.cancel();
                  const utterance = new SpeechSynthesisUtterance(
                    word.example || word.term,
                  );
                  const voice = window.speechSynthesis
                    .getVoices()
                    .filter(
                      (v) =>
                        v.lang.toLowerCase().split("-")[0] ===
                        languageCode.split("-")[0],
                    )
                    .sort(
                      (a, b) => Number(b.localService) - Number(a.localService),
                    )[0];
                  if (!voice) {
                    setError(
                      "No browser voice is available for this language. Read the example instead.",
                    );
                    return;
                  }
                  utterance.lang = voice.lang;
                  utterance.voice = voice;
                  utterance.onerror = () =>
                    setError(
                      "Browser speech playback failed. Read the example instead.",
                    );
                  window.speechSynthesis.speak(utterance);
                }}
              >
                <Volume2 size={18} /> Hear an example
              </button>
            )}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <label htmlFor="spoken-text">
              Your sentence{" "}
              <span className="input-source">
                {source === "typed" ? "Typed practice" : "Browser transcript"}
              </span>
            </label>
            <textarea
              ref={field}
              id="spoken-text"
              rows={3}
              maxLength={2000}
              value={text}
              readOnly={
                busy || Boolean(result) || Boolean(retry.current) || listening
              }
              onChange={(e) => {
                setText(e.target.value);
                setSource("typed");
              }}
              placeholder={`Use “${word.term}” and at least two other words.`}
            />
            <p className="hint expression-mic-note">
              {supported
                ? "Microphone audio may use your browser’s speech service."
                : "Microphone unavailable. Type your sentence instead."}
            </p>
            <div className="expression-actions">
              {result ? (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    void loadPrompt();
                    field.current?.focus();
                  }}
                >
                  Try another sentence
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={!challenge || !text.trim() || busy || listening}
                >
                  {busy
                    ? "Saving…"
                    : retry.current
                      ? "Retry sentence"
                      : "Check & save sentence"}
                </button>
              )}
              {supported && (
                <button
                  type="button"
                  className="secondary expression-microphone"
                  aria-label={listening ? "Stop listening" : "Use microphone"}
                  aria-pressed={listening}
                  disabled={busy || Boolean(result) || Boolean(retry.current)}
                  onClick={() =>
                    listening ? recognition.current?.stop() : listen()
                  }
                >
                  <Mic size={18} />
                  <span>{listening ? "Stop listening" : "Use microphone"}</span>
                </button>
              )}
            </div>
          </form>
          {error && (
            <p className="error" role="alert">
              {error}
              {retry.current ? " Your exact sentence is kept for retry." : ""}
            </p>
          )}
          {error && challenge && !retry.current && !busy && (
            <button className="text-link" onClick={() => void loadPrompt(true)}>
              Get fresh prompt
            </button>
          )}
          {!challenge && (
            <button className="text-link" onClick={() => void loadPrompt()}>
              Reload prompt
            </button>
          )}
          {result && (
            <div className="expression-result" role="status">
              <strong>Sentence saved</strong>
              <p>
                {result.credited
                  ? "Expression day recorded."
                  : "Today’s expression credit was already recorded."}{" "}
                {result.expressionDays} UTC{" "}
                {result.expressionDays === 1 ? "day" : "days"} so far.
              </p>
              {result.earned.length > 0 && (
                <p>
                  Pippa’s little daisy is now yours. Find it in her wardrobe.
                </p>
              )}
              <p className="hint">
                The saved word is included. This checks text only, not grammar
                or pronunciation.
              </p>
            </div>
          )}
          <details className="expression-privacy settings-details">
            <summary>About sentence practice</summary>
            <p className="hint">
              Browser recognition may send audio to your browser’s speech
              service. Both typed text and browser transcripts are unverified
              text. One expression credit per UTC day; three days earn a daisy.
              No AI API call, review credit or schedule change.
            </p>
          </details>
        </div>
      )}
      <AudioCoach
        key={`${pair.learning}:${pair.native}`}
        wordId={word?.id}
        configured={state.liveConfigured}
      />
    </section>
  );
}
