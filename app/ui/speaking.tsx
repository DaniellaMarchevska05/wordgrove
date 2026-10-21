"use client";
import { useEffect, useRef, useState } from "react";
import { Mic, Volume2 } from "lucide-react";
import type { PanelProps } from "./types";
type Recognition = {
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { results: { transcript: string }[][] }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionConstructor = new () => Recognition;
export default function Speaking({ state, go }: PanelProps) {
  const [supported, setSupported] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [checked, setChecked] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const pair = state.preferences;
  const candidates = state.words.filter(
    (w) => w.learning === pair.learning && w.native === pair.native,
  );
  const [wordId, setWordId] = useState("");
  const word = candidates.find((w) => w.id === wordId) || candidates[0];
  const languageCode = (
    {
      English: "en-US",
      Ukrainian: "uk-UA",
      Spanish: "es-ES",
      French: "fr-FR",
      German: "de-DE",
      Polish: "pl-PL",
    } as Record<string, string>
  )[pair.learning];
  useEffect(() => {
    const browser = window as unknown as {
      SpeechRecognition?: RecognitionConstructor;
      webkitSpeechRecognition?: RecognitionConstructor;
    };
    const Constructor =
      browser.SpeechRecognition || browser.webkitSpeechRecognition;
    setSupported(Boolean(Constructor));
    setSpeechSupported("speechSynthesis" in window);
    if (Constructor) recognition.current = new Constructor();
    return () => {
      const instance = recognition.current;
      if (instance) {
        instance.onresult = null;
        instance.onerror = null;
        instance.onend = null;
        instance.abort();
      }
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);
  function listen() {
    const instance = recognition.current;
    if (!instance) return;
    setError("");
    setChecked(false);
    instance.lang = languageCode;
    instance.onresult = (event) => setText(event.results[0][0].transcript);
    instance.onerror = (event) => {
      setError(
        event.error === "not-allowed"
          ? "Microphone permission was declined. You can type your sentence below."
          : "Speech recognition could not finish. Please try again or type below.",
      );
      setListening(false);
    };
    instance.onend = () => setListening(false);
    try {
      instance.start();
      setListening(true);
    } catch {
      setError("Microphone is busy. Type below or try again.");
    }
  }
  const tokenize = (value: string) =>
    value
      .normalize("NFKC")
      .toLocaleLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.join(" ") || "";
  const included =
    word &&
    (" " + tokenize(text) + " ").includes(" " + tokenize(word.term) + " ");
  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">GIVE YOUR WORDS A VOICE</span>
        <h1>
          A little out-loud practice<span>.</span>
        </h1>
        <p>
          Make a sentence with a word you’ve planted. Trying is the whole point.
        </p>
      </div>
      <section className="card speaking-card">
        {word ? (
          <>
            <label className="inline-label">
              Practice word
              <select
                value={word.id}
                onChange={(e) => {
                  setWordId(e.target.value);
                  setText("");
                  setChecked(false);
                  recognition.current?.stop();
                }}
              >
                {candidates.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.term}
                  </option>
                ))}
              </select>
            </label>
            <span className="icon-box peach">
              <Mic size={26} />
            </span>
            <span className="eyebrow">
              TODAY’S SPEAKING SEED · {pair.learning.toUpperCase()}
            </span>
            <h2>{word.term}</h2>
            <p>{word.translation}</p>
            <p className="example">{word.example}</p>
            {speechSupported && (
              <button
                className="secondary"
                onClick={() => {
                  window.speechSynthesis.cancel();
                  const utterance = new SpeechSynthesisUtterance(
                    word.example || word.term,
                  );
                  utterance.lang = languageCode;
                  window.speechSynthesis.speak(utterance);
                }}
              >
                <Volume2 size={18} /> Hear an example
              </button>
            )}
            <div className="speaking-input">
              <label htmlFor="spoken-text">Your sentence · speak or type</label>
              <textarea
                id="spoken-text"
                maxLength={2000}
                rows={3}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setChecked(false);
                }}
                placeholder={`Try a sentence using “${word.term}”…`}
              />
              <div className="row wrap">
                {supported ? (
                  <button
                    className="secondary"
                    onClick={() =>
                      listening ? recognition.current?.stop() : listen()
                    }
                  >
                    <Mic size={18} />
                    {listening ? "Stop listening" : "Use microphone"}
                  </button>
                ) : (
                  <span className="pill">
                    Speech recognition unavailable · typing works here
                  </span>
                )}
                <button
                  className="primary"
                  disabled={!text.trim()}
                  onClick={() => setChecked(true)}
                >
                  Check word use
                </button>
              </div>
            </div>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            {checked && (
              <p className="answer-result" role="status">
                {included
                  ? "Your sentence includes the saved word. Lovely start!"
                  : "Try including the saved word in your sentence."}{" "}
                This checks text only, not grammar or pronunciation.
              </p>
            )}
            <p className="hint">
              Browser speech recognition may send audio to your browser’s speech
              service and may need internet. This is transcript practice, not
              phonetic pronunciation assessment. Speaking does not award XP or
              change review dates.
            </p>
          </>
        ) : (
          <>
            <h2>Give Sprout a word to work with.</h2>
            <p>Add a word in {pair.learning} first.</p>
            <button className="primary" onClick={() => go("Import")}>
              Plant words
            </button>
          </>
        )}
      </section>
    </>
  );
}
