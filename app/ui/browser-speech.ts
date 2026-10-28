"use client";
import { useEffect, useRef, useState } from "react";
export const speechLanguage: Record<string, string> = {
  English: "en-US",
  Ukrainian: "uk-UA",
  French: "fr-FR",
  German: "de-DE",
  Polish: "pl-PL",
  Czech: "cs-CZ",
  Spanish: "es-ES",
};
type Recognition = {
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult:
    | ((event: {
        resultIndex?: number;
        results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }>;
      }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
export function useDictation(
  language: string,
  onTranscript: (text: string) => void,
) {
  const [supported, setSupported] = useState(false),
    [listening, setListening] = useState(false),
    [finalizing, setFinalizing] = useState(false),
    [error, setError] = useState("");
  const ref = useRef<Recognition | null>(null),
    callback = useRef(onTranscript),
    active = useRef(false),
    finishing = useRef(false),
    currentLanguage = useRef(language),
    generation = useRef(0),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  callback.current = onTranscript;
  currentLanguage.current = language;
  function detach() {
    const r = ref.current;
    if (r) {
      r.onresult = r.onerror = r.onend = null;
      try {
        r.abort();
      } catch {
        /* Some browsers already ended the recognition session. */
      }
      ref.current = null;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    active.current = false;
    finishing.current = false;
  }
  function cancel() {
    generation.current++;
    detach();
    setListening(false);
    setFinalizing(false);
  }
  useEffect(() => {
    const w = window as unknown as {
      SpeechRecognition?: new () => Recognition;
      webkitSpeechRecognition?: new () => Recognition;
    };
    setSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    setListening(false);
    setFinalizing(false);
    return () => {
      generation.current++;
      detach();
    };
  }, [language]);
  function start() {
    if (active.current) return;
    const w = window as unknown as {
        SpeechRecognition?: new () => Recognition;
        webkitSpeechRecognition?: new () => Recognition;
      },
      Constructor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Constructor) {
      setError("Microphone transcription is unavailable. Type instead.");
      return;
    }
    detach();
    const current = ++generation.current;
    let r: Recognition;
    try {
      r = new Constructor();
      ref.current = r;
      r.lang = speechLanguage[language];
    } catch {
      generation.current++;
      detach();
      setListening(false);
      setFinalizing(false);
      setError("Microphone could not start. Type instead.");
      return;
    }
    active.current = true;
    finishing.current = false;
    const valid = () =>
      current === generation.current &&
      ref.current === r &&
      currentLanguage.current === language;
    setError("");
    setFinalizing(false);
    const delivered = new Set<number>();
    r.onresult = (e) => {
      if (!valid()) return;
      const start = e.resultIndex ?? 0;
      Array.from(e.results)
        .slice(start)
        .forEach((result, index) => {
          const position = start + index;
          if (!result.isFinal || delivered.has(position)) return;
          delivered.add(position);
          const text = result[0]?.transcript?.trim();
          if (text) callback.current(text);
        });
    };
    r.onerror = (e) => {
      if (valid()) {
        setError(
          e.error === "not-allowed"
            ? "Microphone permission was denied. Type instead."
            : "Transcription stopped. Your draft is safe; type or try the microphone again.",
        );
        generation.current++;
        detach();
        setListening(false);
        setFinalizing(false);
      }
    };
    r.onend = () => {
      if (!valid()) return;
      generation.current++;
      active.current = false;
      finishing.current = false;
      setListening(false);
      setFinalizing(false);
      r.onresult = r.onerror = r.onend = null;
      ref.current = null;
      if (timer.current) clearTimeout(timer.current);
    };
    try {
      setListening(true);
      r.start();
      if (valid())
        timer.current = setTimeout(() => {
          if (valid()) stop();
        }, 30000);
    } catch {
      generation.current++;
      detach();
      setListening(false);
      setFinalizing(false);
      setError("Microphone could not start. Type instead.");
    }
  }
  function stop() {
    const r = ref.current;
    if (!r || finishing.current) return;
    finishing.current = true;
    if (timer.current) clearTimeout(timer.current);
    setFinalizing(true);
    try {
      r.stop();
    } catch {
      generation.current++;
      detach();
      setListening(false);
      setFinalizing(false);
      return;
    }
    if (ref.current === r)
      timer.current = setTimeout(() => {
        generation.current++;
        detach();
        setListening(false);
        setFinalizing(false);
        setError(
          "Final transcription did not finish. Your draft is safe; type the rest.",
        );
      }, 2000);
  }
  return {
    supported,
    listening,
    finalizing,
    error,
    start,
    stop,
    cancel,
    isActive: () => active.current,
  };
}
export function useBrowserVoice(language: string) {
  const [available, setAvailable] = useState(false),
    [note, setNote] = useState(""),
    [speaking, setSpeaking] = useState(false);
  const playback = useRef(0);
  function stop() {
    playback.current++;
    window.speechSynthesis?.cancel();
    setSpeaking(false);
    setNote("");
  }
  const matching = () =>
    window.speechSynthesis
      ?.getVoices()
      .filter(
        (v) =>
          v.lang.toLowerCase().split("-")[0] ===
          speechLanguage[language]?.split("-")[0],
      )
      .sort((a, b) => Number(b.localService) - Number(a.localService)) || [];
  useEffect(() => {
    const synth = window.speechSynthesis;
    setSpeaking(false);
    setNote("");
    if (!synth) return;
    const update = () => setAvailable(matching().length > 0);
    update();
    synth.addEventListener("voiceschanged", update);
    return () => {
      synth.removeEventListener("voiceschanged", update);
      playback.current++;
      synth.cancel();
    };
  }, [language]);
  function speak(text: string) {
    const voice = matching()[0];
    if (!voice) {
      setNote("No matching browser voice is available. Read the text instead.");
      return;
    }
    stop();
    const current = ++playback.current;
    const message = new SpeechSynthesisUtterance(text.slice(0, 4000));
    message.voice = voice;
    message.lang = voice.lang;
    message.onstart = () => {
      if (current === playback.current) {
        setSpeaking(true);
        setNote(
          voice.localService
            ? "Playing a local browser voice."
            : "This browser voice may use its vendor’s servers.",
        );
      }
    };
    message.onend = () => {
      if (current === playback.current) {
        setSpeaking(false);
        setNote("");
      }
    };
    message.onerror = () => {
      if (current === playback.current) {
        setSpeaking(false);
        setNote("Playback unavailable. Read the text instead.");
      }
    };
    try {
      window.speechSynthesis.speak(message);
    } catch {
      setSpeaking(false);
      setNote("Playback unavailable. Read the text instead.");
      return;
    }
  }
  return {
    available,
    note,
    speak,
    speaking,
    stop,
  };
}
