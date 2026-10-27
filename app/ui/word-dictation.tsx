"use client";
import {
  useEffect,
  useId,
  useRef,
  type RefObject,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { Mic, Square } from "lucide-react";
import { useDictation } from "./browser-speech";

/** A speech session edits one frozen input selection, never a later draft. */
export function useWordDictation(
  language: string,
  input: RefObject<HTMLInputElement | null>,
  onChange: (value: string) => void,
  blocked: () => boolean,
) {
  const insertion = useRef({
    before: "",
    after: "",
    fragments: [] as string[],
    collapsed: true,
  });
  const held = useRef(new Set<string>());
  const speech = useDictation(language, (fragment) => {
    const value = insertion.current;
    value.fragments.push(fragment);
    const text = value.fragments.join(" ");
    const boundary = (left: string, right: string) =>
      /[\p{L}\p{N}]$/u.test(left) &&
      /^[\p{L}\p{N}]/u.test(right) &&
      !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]$/u.test(
        left,
      ) &&
      !/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
        right,
      );
    const beforeSpace =
      value.collapsed && boundary(value.before, text) ? " " : "";
    const afterSpace =
      value.collapsed && boundary(text, value.after) ? " " : "";
    onChange(value.before + beforeSpace + text + afterSpace + value.after);
  });
  useEffect(() => {
    const release = (event: globalThis.KeyboardEvent) =>
      held.current.delete(event.key);
    const clear = () => held.current.clear();
    window.addEventListener("keyup", release);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", clear);
    };
  }, []);
  function toggle() {
    if (blocked() || speech.finalizing) return;
    if (speech.isActive()) {
      speech.stop();
      return;
    }
    const field = input.current;
    if (!field) return;
    insertion.current = {
      before: field.value.slice(0, field.selectionStart ?? field.value.length),
      after: field.value.slice(field.selectionEnd ?? field.value.length),
      fragments: [],
      collapsed: field.selectionStart === field.selectionEnd,
    };
    speech.start();
  }
  return {
    ...speech,
    toggle,
    guards: {
      onKeyDownCapture(event: KeyboardEvent<HTMLElement>) {
        if (event.key !== "Enter" && event.key !== " ") return;
        if (event.nativeEvent.isComposing) {
          if (event.key === "Enter") event.preventDefault();
          return;
        }
        const activates =
          event.target instanceof HTMLButtonElement ||
          (event.key === "Enter" && event.target instanceof HTMLInputElement);
        if (held.current.has(event.key) || (event.repeat && activates)) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (activates) held.current.add(event.key);
      },
      onClickCapture(event: MouseEvent<HTMLElement>) {
        if (
          event.detail > 1 &&
          event.target instanceof Element &&
          event.target.closest("button")
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
    },
  };
}
export function WordMic({
  speech,
  disabled,
}: {
  speech: ReturnType<typeof useWordDictation>;
  disabled: boolean;
}) {
  const privacyId = useId();
  return (
    <>
      <span className="sr-only" id={privacyId}>
        {dictationPrivacy}
      </span>
      <button
        type="button"
        className="secondary word-mic"
        disabled={disabled || !speech.supported}
        aria-disabled={speech.finalizing}
        aria-label={
          speech.finalizing
            ? "Finishing dictation"
            : speech.listening
              ? "Stop listening"
              : "Dictate word"
        }
        aria-pressed={speech.listening}
        aria-describedby={privacyId}
        onClick={speech.toggle}
      >
        {speech.listening ? <Square size={18} /> : <Mic size={18} />}
      </button>
    </>
  );
}
export const dictationPrivacy =
  "Browser dictation may send audio to your browser’s speech provider. You can always type instead.";
