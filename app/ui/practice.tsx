"use client";
import { useProfileApi } from "./profile-context";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, X } from "lucide-react";
import type { Rating } from "@/lib/validation";
import { type PanelProps } from "./types";
import Pippa, { wardrobe } from "./pippa";
import QuickAdd from "./quick-add";

type Session = {
  id: string;
  kind: "review" | "quiz";
  items: { id: string; term: string; example: string; options: string[] }[];
};
type Result = {
  correct: boolean;
  expected: string;
  rating: Rating;
  due: number;
  xp: number;
  earned?: string[];
};
type Attempt = {
  sessionId: string;
  itemId: string;
  answer: string;
  rating: Rating;
};

export default function Practice(
  props: PanelProps & { kind: "review" | "quiz" },
) {
  const api = useProfileApi();
  const { state, refresh, notify, go, kind } = props;
  const inFlight = useRef(false);
  const retryPayload = useRef<Attempt | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const advancedItem = useRef<string | null>(null);
  const heldKeys = useRef(new Set<string>());
  const nextButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [rating, setRating] = useState<Rating>("Good");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refreshNote, setRefreshNote] = useState("");
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);
  const [sessionXp, setSessionXp] = useState(0);
  const [sessionEarned, setSessionEarned] = useState<string[]>([]);
  const active = session && !done;
  const item = session?.items[index];
  const multipleChoice =
    kind === "quiz" && Boolean(item && item.options.length > 1);
  const noWords = state.progress.total === 0;
  const available =
    kind === "review" ? state.progress.due : state.progress.total;
  const currentWords = state.words.filter(
    (w) =>
      w.learning === state.preferences.learning &&
      w.native === state.preferences.native,
  );
  const nextDue = currentWords.length
    ? Math.min(...currentWords.map((w) => w.due))
    : null;
  const sampleSession = Boolean(
    session &&
    session.items.every((i) =>
      currentWords.some((w) => w.term === i.term && w.source === "demo"),
    ),
  );

  useEffect(() => {
    const release = (event: KeyboardEvent) =>
      heldKeys.current.delete(event.key);
    const clear = () => heldKeys.current.clear();
    window.addEventListener("keyup", release);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", clear);
    };
  }, []);

  useEffect(() => {
    if (busy) return;
    if (session && !done && !result) {
      if (multipleChoice && retryPayload.current) retryButton.current?.focus();
      else if (multipleChoice) firstChoice.current?.focus();
      else input.current?.focus();
    }
    if (result) nextButton.current?.focus();
  }, [session?.id, index, result, done, busy, multipleChoice]);

  async function updateCounts() {
    try {
      await refresh();
      setRefreshNote("");
    } catch {
      setRefreshNote("Your answer is saved. Counts could not refresh yet.");
    }
  }

  async function start() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const value = await api<Session>("practice", { kind });
      retryPayload.current = null;
      advancedItem.current = null;
      setSession(value);
      notify("");
      setIndex(0);
      setScore(0);
      setSessionXp(0);
      setSessionEarned([]);
      setDone(false);
      setResult(null);
      setAnswer("");
      setRating("Good");
      setRefreshNote("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function submit(clickedAnswer?: string) {
    if (!session || !item || inFlight.current || result) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    // If the response is lost after commit, retry the exact same attempt.
    const payload =
      retryPayload.current ??
      Object.freeze({
        sessionId: session.id,
        itemId: item.id,
        answer: clickedAnswer ?? answer,
        rating,
      });
    setAnswer(payload.answer);
    retryPayload.current = payload;
    try {
      const value = await api<Result>("answer", payload);
      retryPayload.current = null;
      setResult(value);
      setSessionXp((xp) => xp + value.xp);
      setSessionEarned((earned) => [
        ...new Set([...earned, ...(value.earned ?? [])]),
      ]);
      if (value.correct) setScore((s) => s + 1);
      // The authoritative save already succeeded. A refresh is independent.
      void updateCounts();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function next() {
    if (
      !session ||
      !item ||
      !result ||
      inFlight.current ||
      advancedItem.current === item.id
    )
      return;
    advancedItem.current = item.id;
    if (index + 1 === session.items.length) {
      setDone(true);
      notify("Practice saved.");
    } else {
      setIndex((i) => i + 1);
      setResult(null);
      setAnswer("");
      setRating("Good");
      setError("");
    }
  }

  function end() {
    if (inFlight.current) return;
    setSession(null);
    setResult(null);
    setDone(false);
    retryPayload.current = null;
    setError("");
    void refresh().catch(() =>
      setRefreshNote("Reload to update your due count."),
    );
    requestAnimationFrame(() => startButton.current?.focus());
  }

  async function sample() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (
        state.preferences.learning !== "English" ||
        state.preferences.native !== "Ukrainian"
      ) {
        await props.changePreferences({
          learning: "English",
          native: "Ukrainian",
        });
        return;
      }
      await api("demo", {});
      try {
        await refresh();
        notify(
          "6 English → Ukrainian sample words are ready. Free demo, no AI call.",
        );
      } catch {
        notify("Sample words saved. Reload to update your word count.");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="silver-practice" aria-labelledby="practice-title">
      <div className="practice-heading">
        <h1 id="practice-title">Practice</h1>
        <button className="practice-pair" onClick={() => go("Settings")}>
          {state.preferences.learning} <span aria-hidden="true">→</span>{" "}
          {state.preferences.native}
          <ChevronDown size={16} />
        </button>
      </div>
      <div className="practice-mode-row">
        <nav className="practice-modes" aria-label="Practice mode">
          <button
            aria-current={kind === "review" ? "page" : undefined}
            onClick={() => go("Review")}
          >
            Review
          </button>
          <button
            aria-current={kind === "quiz" ? "page" : undefined}
            onClick={() => go("Quiz")}
          >
            Quiz
          </button>
          <button onClick={() => go("Lesson")}>Lesson</button>
        </nav>
        <span>{state.progress.due} due</span>
      </div>
      <div
        className={`practice-layout ${active ? "quiz-active" : ""} ${kind === "review" && active && !result ? "review-answering" : ""}`}
      >
        <div className="practice-work">
          {!session ? (
            <div className="practice-ready">
              {noWords ? (
                <>
                  <h2>Add a word to begin</h2>
                  <p>
                    Save a word and its{" "}
                    {state.preferences.learning === state.preferences.native
                      ? "meaning"
                      : "translation"}
                    . You can practice it right away.
                  </p>
                  <QuickAdd {...props} />
                  <div className="practice-demo-option">
                    <button
                      className="silver-link"
                      disabled={busy}
                      onClick={() => void sample()}
                    >
                      {busy
                        ? "Adding samples…"
                        : state.preferences.learning === "English" &&
                            state.preferences.native === "Ukrainian"
                          ? "Try 6 sample words"
                          : "Switch to sample languages"}
                    </button>
                    <span>English → Ukrainian · free demo</span>
                  </div>
                </>
              ) : available > 0 ? (
                <>
                  <h2>
                    {kind === "review"
                      ? `${available} ${available === 1 ? "word" : "words"} ready to review`
                      : "Practice with a quiz"}
                  </h2>
                  <p>
                    {kind === "review"
                      ? `Recall the ${state.preferences.native} ${state.preferences.learning === state.preferences.native ? "meaning" : "translation"}, one word at a time.`
                      : `Choose the ${state.preferences.learning === state.preferences.native ? "meaning" : "translation"} for each of your saved words.`}
                  </p>
                  <button
                    ref={startButton}
                    className="silver-primary"
                    disabled={busy}
                    onClick={() => void start()}
                  >
                    {busy
                      ? "Preparing…"
                      : kind === "review"
                        ? "Start practice"
                        : "Start quiz"}
                    <ArrowRight size={18} />
                  </button>
                  <p className="practice-ready-note">
                    {Math.min(available, 10)}{" "}
                    {Math.min(available, 10) === 1 ? "word" : "words"} in this
                    session · stop any time
                  </p>
                </>
              ) : (
                <>
                  <h2>You’re up to date</h2>
                  <p>
                    {nextDue
                      ? `Your next review is ${new Date(nextDue).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}.`
                      : "No words are due for this language pair."}
                  </p>
                  <button className="silver-primary" onClick={() => go("Quiz")}>
                    Try a quiz
                    <ArrowRight size={18} />
                  </button>
                  <button
                    className="silver-link ready-add"
                    onClick={() => go("Import")}
                  >
                    Add more words
                  </button>
                </>
              )}
              <details className="practice-more">
                <summary>More practice</summary>
                <button className="silver-link" onClick={() => go("Speaking")}>
                  Write a sentence
                </button>
              </details>
            </div>
          ) : done ? (
            <div className="practice-ready" role="status">
              <span className="practice-saved">
                <Check size={18} /> Session saved
              </span>
              <h2>
                {score} of {session.items.length} correct
              </h2>
              <p>Your next review dates are saved.</p>
              <p className="session-rewards">{sessionXp} XP earned</p>
              {sessionEarned.length > 0 && (
                <p className="earned-note">
                  Unlocked:{" "}
                  {sessionEarned
                    .map((id) => wardrobe.find((o) => o.id === id)?.name)
                    .join(", ")}
                  . Yours to keep.
                </p>
              )}
              <button className="silver-primary" onClick={end}>
                Done
                <Check size={18} />
              </button>
            </div>
          ) : item ? (
            <>
              <div className="practice-session-line">
                <span>
                  Word {index + 1} of {session.items.length}
                </span>
                <button className="silver-link" disabled={busy} onClick={end}>
                  End session
                </button>
              </div>
              <progress
                className="practice-progress"
                aria-label="Session progress"
                max={session.items.length}
                value={index + Number(Boolean(result))}
              />
              <div className="practice-cue">
                <p>
                  {state.preferences.learning === state.preferences.native
                    ? "Recall the saved meaning in"
                    : "Translate into"}{" "}
                  {state.preferences.native}
                </p>
                <h2>{item.term}</h2>
                {kind === "review" && item.example && (
                  <p className="practice-example">{item.example}</p>
                )}
              </div>
              <form
                className={`recall-form ${multipleChoice ? "quiz-form" : ""}`}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!result && (!multipleChoice || retryPayload.current))
                    void submit();
                }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && !(multipleChoice && e.key === " "))
                    return;
                  if (
                    e.repeat ||
                    e.nativeEvent.isComposing ||
                    heldKeys.current.has(e.key)
                  ) {
                    e.preventDefault();
                  } else {
                    heldKeys.current.add(e.key);
                  }
                }}
              >
                {multipleChoice ? (
                  <fieldset
                    className="silver-options"
                    disabled={
                      busy || Boolean(result) || Boolean(retryPayload.current)
                    }
                    aria-busy={busy}
                  >
                    <legend>
                      Choose the{" "}
                      {state.preferences.learning === state.preferences.native
                        ? "meaning"
                        : "translation"}
                    </legend>
                    {item.options.map((option, optionIndex) => {
                      const selected = answer === option;
                      const correct = Boolean(
                        result &&
                        ((selected && result.correct) ||
                          option === result.expected),
                      );
                      const incorrect = Boolean(
                        result && selected && !result.correct,
                      );
                      return (
                        <button
                          key={option}
                          ref={optionIndex === 0 ? firstChoice : undefined}
                          type="button"
                          className={`quiz-choice ${correct ? "is-correct" : incorrect ? "is-incorrect" : ""}`}
                          aria-pressed={selected}
                          onClick={(event) => {
                            if (event.detail <= 1) void submit(option);
                          }}
                        >
                          <span>{option}</span>
                          <span className="quiz-choice-icon" aria-hidden="true">
                            {correct ? (
                              <Check size={20} />
                            ) : incorrect ? (
                              <X size={20} />
                            ) : selected && busy ? (
                              "…"
                            ) : null}
                          </span>
                        </button>
                      );
                    })}
                  </fieldset>
                ) : (
                  <label className="recall-label">
                    {state.preferences.learning === state.preferences.native
                      ? "Your meaning"
                      : "Your translation"}
                    <input
                      ref={input}
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={300}
                      value={answer}
                      readOnly={
                        busy || Boolean(result) || Boolean(retryPayload.current)
                      }
                      onChange={(e) => setAnswer(e.target.value)}
                      placeholder={`Type in ${state.preferences.native}`}
                      aria-describedby={result ? "recall-result" : undefined}
                    />
                  </label>
                )}
                <div
                  className="recall-response"
                  role={multipleChoice ? "status" : undefined}
                  aria-label={multipleChoice ? "Quiz feedback" : undefined}
                  aria-live={multipleChoice ? "polite" : undefined}
                  aria-atomic={multipleChoice || undefined}
                >
                  {multipleChoice && (
                    <div className="quiz-feedback-sizing" aria-hidden="true">
                      {item.options.map((option) => (
                        <div className="quiz-feedback-shape" key={option}>
                          <strong>&nbsp;</strong>
                          <p>
                            {state.preferences.learning ===
                            state.preferences.native
                              ? "Meaning"
                              : "Translation"}
                            : <b>{option}</b>
                          </p>
                          <span>&nbsp;</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {result ? (
                    <div
                      id="recall-result"
                      className={`recall-result ${result.correct ? "is-correct" : "is-incorrect"}`}
                      role={multipleChoice ? undefined : "status"}
                    >
                      <strong>
                        {result.correct ? (
                          <>
                            <Check size={18} /> Correct · saved
                          </>
                        ) : (
                          <>
                            <X size={18} /> Not quite · saved
                          </>
                        )}
                      </strong>
                      <p>
                        {state.preferences.learning === state.preferences.native
                          ? "Meaning"
                          : "Translation"}
                        : <b>{result.expected}</b>
                      </p>
                      <span>
                        Next review{" "}
                        {new Date(result.due).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        {kind === "review" ? ` · ${result.rating}` : ""}
                      </span>
                      {Boolean(result.earned?.length) && (
                        <p className="earned-note">
                          Pippa earned{" "}
                          {result
                            .earned!.map(
                              (id) => wardrobe.find((o) => o.id === id)?.name,
                            )
                            .join(", ")}
                          . Open her wardrobe any time.
                        </p>
                      )}
                    </div>
                  ) : multipleChoice ? (
                    <p className={error ? "silver-error" : "quiz-pending"}>
                      {error
                        ? `${error} Your answer is kept for retry.`
                        : busy
                          ? "Saving your answer…"
                          : "Choose an answer above."}
                    </p>
                  ) : kind === "review" ? (
                    <fieldset
                      className="recall-rating"
                      disabled={busy || Boolean(retryPayload.current)}
                    >
                      <legend>How did recall feel?</legend>
                      <div>
                        {(["Again", "Hard", "Good", "Easy"] as const).map(
                          (value) => (
                            <label key={value}>
                              <input
                                type="radio"
                                name="rating"
                                value={value}
                                checked={rating === value}
                                onChange={() => setRating(value)}
                              />
                              <span>{value}</span>
                            </label>
                          ),
                        )}
                      </div>
                    </fieldset>
                  ) : null}
                </div>
                {error && !multipleChoice && (
                  <p className="silver-error" role="alert">
                    {error} Your answer is kept for retry.
                  </p>
                )}
                <div className="practice-action-row">
                  {result ? (
                    <button
                      ref={nextButton}
                      type="button"
                      className="silver-primary"
                      disabled={busy}
                      onClick={(e) => {
                        if (e.detail <= 1) next();
                      }}
                    >
                      {multipleChoice
                        ? "Continue"
                        : index + 1 === session.items.length
                          ? "Finish practice"
                          : "Next word"}
                      <ArrowRight size={18} />
                    </button>
                  ) : (
                    <button
                      ref={retryButton}
                      type="submit"
                      className="silver-primary"
                      disabled={
                        busy ||
                        !answer.trim() ||
                        (multipleChoice && !retryPayload.current)
                      }
                    >
                      {busy
                        ? "Saving…"
                        : retryPayload.current
                          ? "Retry answer"
                          : multipleChoice
                            ? "Continue"
                            : "Check answer"}
                      <ArrowRight size={18} />
                    </button>
                  )}
                  <span className="keyboard-hint">
                    <kbd>↵</kbd> Enter
                  </span>
                </div>
                {sampleSession && (
                  <p className="practice-fixture-note">
                    Sample vocabulary · answers save automatically
                  </p>
                )}
                {refreshNote && (
                  <p className="practice-refresh-note" role="status">
                    {refreshNote}{" "}
                    <button
                      type="button"
                      className="silver-link"
                      onClick={() => void updateCounts()}
                    >
                      Refresh counts
                    </button>
                  </p>
                )}
              </form>
            </>
          ) : null}
          {!active && error && (
            <p className="silver-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <Pippa
          {...props}
          mood={
            kind === "review" && result && !result.correct ? "curious" : "calm"
          }
          quizItemId={!done && item ? `${session?.id}:${item.id}` : undefined}
          quizVerdict={
            !done && result
              ? result.correct
                ? "correct"
                : "incorrect"
              : undefined
          }
          celebrate={
            done
              ? `${session?.id}:complete`
              : result?.earned?.length
                ? `${session?.id}:${index}`
                : ""
          }
        />
      </div>
    </section>
  );
}
