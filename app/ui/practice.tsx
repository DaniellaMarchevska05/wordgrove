"use client";
import { useRef, useState } from "react";
import { ArrowRight, Check, RotateCcw, Sprout, Trophy } from "lucide-react";
import type { Rating } from "@/lib/validation";
import { api, type PanelProps } from "./types";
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
};
export default function Practice({
  state,
  refresh,
  notify,
  go,
  kind,
}: { kind: "review" | "quiz" } & PanelProps) {
  const inFlight = useRef(false);
  const [session, setSession] = useState<Session | null>(null);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [rating, setRating] = useState<Rating>("Good");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);
  async function start() {
    setBusy(true);
    setError("");
    try {
      setSession(await api<Session>("practice", { kind }));
      setIndex(0);
      setScore(0);
      setDone(false);
      setResult(null);
      setAnswer("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function submit() {
    if (!session || inFlight.current || busy || result) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const value = await api<Result>("answer", {
        sessionId: session.id,
        itemId: session.items[index].id,
        answer,
        rating,
      });
      setResult(value);
      if (value.correct) setScore((s) => s + 1);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function next() {
    if (!session) return;
    if (index + 1 === session.items.length) {
      setDone(true);
      notify("Practice saved. A little more rooted.");
    } else {
      setIndex((i) => i + 1);
      setResult(null);
      setAnswer("");
      setRating("Good");
    }
  }
  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">
          {kind === "review"
            ? "WATER WHAT YOU’VE PLANTED"
            : "A FRIENDLY LITTLE CHALLENGE"}
        </span>
        <h1>
          {kind === "review"
            ? "A little daily tending"
            : "Let’s see what’s growing"}
          <span>.</span>
        </h1>
        <p>
          {state.preferences.learning} → {state.preferences.native} ·{" "}
          {kind === "review"
            ? "Up to 10 due words. Honest answers make stronger roots."
            : "Up to 10 saved words. Your answers are checked on the server."}
        </p>
      </div>
      {!session ? (
        <section className="card practice-intro">
          <Sprout size={48} />
          <h2>
            {kind === "review"
              ? `${state.progress.due} words ready for a little care`
              : "Ready to meet your words again?"}
          </h2>
          <p>
            {kind === "review"
              ? "Type the translation, then choose how recalling it felt. A missed answer always comes back sooner."
              : "Choose the right translation. With one saved word, type your answer instead."}
          </p>
          <button className="primary" disabled={busy} onClick={start}>
            {busy
              ? "Preparing…"
              : kind === "review"
                ? "Start review"
                : "Start quiz"}
            <ArrowRight size={18} />
          </button>
          <button className="text-link" onClick={() => go("Import")}>
            Plant more words
          </button>
        </section>
      ) : done ? (
        <section className="card practice-intro">
          <Trophy size={52} />
          <span className="eyebrow">A LITTLE WIN, WELL EARNED</span>
          <h2>
            {score} / {session.items.length} correct
          </h2>
          <p>
            Your practice and next review dates are saved. Come back when your
            words are ready for another drink.
          </p>
          <div className="row wrap">
            <button className="primary" onClick={() => go("Garden")}>
              Back to the garden <Sprout size={18} />
            </button>
            <button className="secondary" onClick={start}>
              <RotateCcw size={17} /> Another session
            </button>
          </div>
        </section>
      ) : (
        <section className="card practice-card">
          <div className="row spread">
            <span className="eyebrow">
              WORD {index + 1} OF {session.items.length}
            </span>
            <span className="pill">
              {kind === "review" ? "Recall & reflect" : "Translation quiz"}
            </span>
          </div>
          <div className="progress-track">
            <span
              style={{ width: `${(index / session.items.length) * 100}%` }}
            />
          </div>
          <div className="question">
            <span className="quiet">
              How would you say this in {state.preferences.native}?
            </span>
            <h2>{session.items[index].term}</h2>
            {kind === "review" && session.items[index].example && (
              <p>“{session.items[index].example}”</p>
            )}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!result) void submit();
              else next();
            }}
          >
            {kind === "quiz" && session.items[index].options.length > 1 ? (
              <div className="quiz-options">
                {session.items[index].options.map((option) => (
                  <label
                    className={answer === option ? "selected" : ""}
                    key={option}
                  >
                    <input
                      type="radio"
                      name="answer"
                      value={option}
                      checked={answer === option}
                      disabled={Boolean(result)}
                      onChange={() => setAnswer(option)}
                    />
                    {option}
                  </label>
                ))}
              </div>
            ) : (
              <label>
                Your translation
                <input
                  autoFocus
                  autoComplete="off"
                  maxLength={300}
                  value={answer}
                  disabled={Boolean(result)}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="Let it come back to you…"
                />
              </label>
            )}
            {kind === "review" && !result && (
              <fieldset className="rating-field">
                <legend>How did recalling it feel?</legend>
                <div className="ratings">
                  {(["Again", "Hard", "Good", "Easy"] as const).map((r) => (
                    <label className={rating === r ? "selected" : ""} key={r}>
                      <input
                        type="radio"
                        name="rating"
                        value={r}
                        checked={rating === r}
                        onChange={() => setRating(r)}
                      />
                      <strong>{r}</strong>
                      <small>
                        {r === "Again"
                          ? "Try soon"
                          : r === "Hard"
                            ? "A little effort"
                            : r === "Good"
                              ? "Got it"
                              : "Felt natural"}
                      </small>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {result ? (
              <div
                className={`answer-result ${result.correct ? "correct" : "incorrect"}`}
                role="status"
              >
                <strong>
                  {result.correct ? (
                    <>
                      <Check size={19} /> Lovely, that’s right!
                    </>
                  ) : (
                    "A chance to grow."
                  )}
                </strong>
                <p>
                  Expected: <b>{result.expected}</b>
                </p>
                <span>
                  +{result.xp} XP ·{" "}
                  {kind === "review" ? `Applied ${result.rating} · ` : ""}Next
                  review {new Date(result.due).toLocaleString()}
                </span>
              </div>
            ) : null}
            <button
              className="primary"
              disabled={busy || (!result && !answer.trim())}
            >
              {busy
                ? "Checking…"
                : result
                  ? index + 1 === session.items.length
                    ? "Finish practice"
                    : "Next word"
                  : "Check answer"}
              <ArrowRight size={18} />
            </button>
          </form>
        </section>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
          <button className="text-link" onClick={start}>
            Start a fresh session →
          </button>
        </div>
      )}
    </>
  );
}
