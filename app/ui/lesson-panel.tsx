"use client";
import {
  lessonKindMessage,
  message,
  type MessageValue,
} from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

import { profileKey, useProfileApi } from "./profile-context";
import { useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import type { readLesson } from "@/lib/lesson-store";
import type { LessonReceipt } from "@/lib/lesson-types";
import { type PanelProps } from "./types";
import Pippa from "./pippa";
import QuickAdd from "./quick-add";
type Lesson = ReturnType<typeof readLesson>;
const languages: Record<string, string> = {
  English: "en",
  Ukrainian: "uk",
  French: "fr",
  German: "de",
  Spanish: "es",
  Polish: "pl",
  Czech: "cs",
};
export default function LessonPanel(props: PanelProps) {
  const { t, present, date, number, language } = useI18n();

  const api = useProfileApi();
  const { state, go } = props;
  const [lesson, setLesson] = useState<Lesson | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [mode, setMode] = useState<"free" | "live">(
      state.liveConfigured ? "live" : "free",
    );
  const [answer, setAnswer] = useState(""),
    [result, setResult] = useState<LessonReceipt | null>(null),
    [error, setError] = useState<MessageValue>(""),
    [revealed, setRevealed] = useState(""),
    [hint, setHint] = useState("");
  const [order, setOrder] = useState<number[]>([]),
    [voiceAvailable, setVoiceAvailable] = useState(false),
    [speechNote, setSpeechNote] = useState<MessageValue>("");
  const pending = useRef(false),
    retry = useRef<{ lessonId: string; stepId: string; answer: string } | null>(
      null,
    ),
    requestId = useRef<string | null>(null),
    input = useRef<HTMLInputElement | HTMLTextAreaElement>(null),
    continueButton = useRef<HTMLButtonElement>(null),
    firstChoice = useRef<HTMLButtonElement>(null),
    retryButton = useRef<HTMLButtonElement>(null);
  const held = useRef(new Set<string>());
  const step = lesson?.step;
  async function load() {
    const value = await api<Lesson | null>(
      lesson ? `lesson?id=${lesson.id}` : "lesson",
    );
    setLesson(value);
    return value;
  }
  useEffect(() => {
    let active = true;
    api<Lesson | null>("lesson")
      .then((v) => {
        if (active) setLesson(v);
      })
      .catch((e) => {
        if (active) setError(e);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      window.speechSynthesis?.cancel();
    };
  }, []);
  useEffect(() => {
    if (!window.speechSynthesis) return;
    const update = () =>
      setVoiceAvailable(
        window.speechSynthesis
          .getVoices()
          .some(
            (v) =>
              v.lang.toLowerCase().split("-")[0] ===
              languages[state.preferences.learning],
          ),
      );
    update();
    window.speechSynthesis.addEventListener("voiceschanged", update);
    return () =>
      window.speechSynthesis.removeEventListener("voiceschanged", update);
  }, [state.preferences.learning]);
  useEffect(() => {
    window.speechSynthesis?.cancel();
    setSpeechNote("");
    setAnswer("");
    setOrder([]);
    setRevealed("");
    setHint("");
    retry.current = null;
  }, [step?.id]);
  useEffect(() => {
    if (busy) return;
    if (retry.current && !result) retryButton.current?.focus();
    else if (result) continueButton.current?.focus();
    else if (step?.options) firstChoice.current?.focus();
    else input.current?.focus();
  }, [step?.id, result, busy]);
  useEffect(() => {
    const up = (e: KeyboardEvent) => held.current.delete(e.key),
      clear = () => held.current.clear();
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, []);
  const keyboard = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      if (e.repeat || held.current.has(e.key)) e.preventDefault();
      else held.current.add(e.key);
    }
  };
  async function start() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    requestId.current ??= crypto.randomUUID();
    try {
      setLesson(
        await api<Lesson>("lesson-start", {
          requestId: requestId.current,
          mode,
        }),
      );
    } catch (e) {
      setError(e as Error);
      await load().catch(() => {});
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function acceptReceipt(receipt: LessonReceipt, id: string) {
    retry.current = null;
    setResult(receipt);
    if (receipt.correct === null) {
      try {
        setLesson(await api<Lesson>(`lesson?id=${id}`));
        setResult(null);
        setError("");
      } catch {
        setError(message("legacyLesson.practiceSavedContinueToLoadTheNext"));
      }
    }
  }
  async function submit(value = answer) {
    if (pending.current || result || !lesson || !step) return;
    pending.current = true;
    setBusy(true);
    setError("");
    if (!retry.current) setAnswer(value);
    const payload = retry.current ?? {
      lessonId: lesson.id,
      stepId: step.id,
      answer: value,
    };
    retry.current = payload;
    try {
      await acceptReceipt(
        await api<LessonReceipt>("lesson-answer", payload),
        lesson.id,
      );
    } catch (e) {
      // Read back a durable receipt after a lost response; never replace the immutable retry.
      try {
        const saved = await api<Lesson>(`lesson?id=${lesson.id}`);
        const receipt = saved.history.find((r) => r.stepId === payload.stepId);
        if (receipt) {
          await acceptReceipt(receipt, lesson.id);
        } else setError(e as Error);
      } catch {
        setError(e as Error);
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function next() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      await load();
      setResult(null);
      setError("");
    } catch (e) {
      setError(e as Error);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function action(action: "pause" | "resume" | "abandon" | "read") {
    if (!lesson || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const value = await api<Lesson>("lesson-state", {
        lessonId: lesson.id,
        action,
      });
      setLesson(action === "abandon" ? null : value);
      if (action === "abandon") {
        requestId.current = null;
        setResult(null);
        setError("");
      }
    } catch (e) {
      setError(e as Error);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function resumePreparation() {
    if (!lesson || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      setLesson(await api<Lesson>("lesson-prepare", { lessonId: lesson.id }));
    } catch (e) {
      setError(e as Error);
      await load().catch(() => {});
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function expose(kind: "hint" | "reveal") {
    if (!lesson || !step || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const value = await api<{ text: string }>("lesson-expose", {
        lessonId: lesson.id,
        stepId: step.id,
        kind,
      });
      if (kind === "hint") setHint(value.text);
      else setRevealed(value.text);
    } catch (e) {
      setError(e as Error);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function listen() {
    const synth = window.speechSynthesis;
    if (!synth || !step?.text) return;
    const voices = synth
      .getVoices()
      .filter(
        (v) =>
          v.lang.toLowerCase().split("-")[0] ===
          languages[state.preferences.learning],
      )
      .sort((a, b) => Number(b.localService) - Number(a.localService));
    if (!voices.length) {
      setSpeechNote(message("legacyLesson.noMatchingVoiceIsAvailableReadThe"));
      return;
    }
    synth.cancel();
    const speech = new SpeechSynthesisUtterance(step.text);
    speech.voice = voices[0];
    speech.lang = voices[0].lang;
    speech.rate = 0.9;
    speech.onerror = () =>
      setSpeechNote(
        message("legacyLesson.speechPlaybackWasUnavailableReadTheSentence"),
      );
    synth.speak(speech);
    setSpeechNote(
      voices[0].localService
        ? message("speech.playingALocalBrowserVoice")
        : message("speech.thisBrowserVoiceMayUseItsVendor"),
    );
  }
  const reactionStep =
    step && ["match", "translation", "cloze"].includes(step.kind);
  const graded =
    step &&
    ["match", "translation", "cloze", "order", "grammar", "use"].includes(
      step.kind,
    );
  return (
    <section
      className="practice-page lesson-page"
      aria-labelledby="lesson-title"
    >
      <header className="practice-heading">
        <h1 id="lesson-title">{t("nav.practice")}</h1>
        <p>
          {language(state.preferences.learning)} →{" "}
          {language(state.preferences.native)}
        </p>
      </header>
      <div className="practice-mode-row">
        <nav
          className="practice-modes"
          aria-label={t("legacyLesson.practiceMode")}
        >
          <button onClick={() => go("Review")}>
            {t("legacyLesson.review")}
          </button>
          <button onClick={() => go("Quiz")}>{t("legacyLesson.quiz")}</button>
          <button aria-current="page">{t("legacyLesson.lesson")}</button>
        </nav>
      </div>
      <div className="practice-layout">
        <div className="practice-work lesson-work" data-step-id={step?.id}>
          {loading ? (
            <p role="status">{t("legacyLesson.loadingYourSavedLesson")}</p>
          ) : !lesson ? (
            <>
              <h2>{t("legacyLesson.aLittleContextThenPractice")}</h2>
              <p>{t("legacyLesson.workWithUpToThreeWordsRevisit")}</p>
              {!state.progress.total ? (
                <>
                  <h3>{t("legacyLesson.createASetToBegin")}</h3>
                  <QuickAdd {...props} />
                </>
              ) : (
                <>
                  <details className="settings-details">
                    <summary>{t("legacyLesson.options")}</summary>
                    <label htmlFor="lesson-mode">
                      {t("legacyLesson.lessonContent")}
                    </label>
                    <select
                      id="lesson-mode"
                      value={mode}
                      disabled={busy}
                      onChange={(e) =>
                        setMode(e.target.value as "free" | "live")
                      }
                    >
                      <option value="free">
                        {t("legacyLesson.savedContent")}
                      </option>
                      <option value="live" disabled={!state.liveConfigured}>
                        {t("legacyLesson.aiContent")}
                      </option>
                    </select>
                  </details>
                  {mode === "live" && (
                    <p className="hint">
                      {t("legacyLesson.startLessonSendsTheSelectedWordsTo")}
                    </p>
                  )}
                  {!state.liveConfigured && (
                    <p className="hint">
                      {t("legacyLesson.aiContentIsUnavailableUseSavedContent")}
                    </p>
                  )}
                  <button
                    className="silver-primary"
                    disabled={busy}
                    onClick={() => void start()}
                  >
                    {busy
                      ? t("legacyLesson.preparing")
                      : t("legacyLesson.startLesson")}
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <div className="lesson-status">
                <span>
                  {lesson.mode === "free"
                    ? t("legacyLesson.savedContent")
                    : t("legacyLesson.aiContent_15406")}{" "}
                  · {Math.min(lesson.cursor + 1, lesson.total)}/{lesson.total}{" "}
                  {t("legacyLesson.steps")}
                </span>
                {lesson.status === "active" && !result && (
                  <button
                    className="silver-link"
                    disabled={busy}
                    onClick={() => void action("pause")}
                  >
                    {t("legacyLesson.pause")}
                  </button>
                )}
              </div>
              {["failed", "abandoned"].includes(lesson.status) ? (
                <>
                  <h2>{t("legacyLesson.thisLessonWasNotPrepared")}</h2>
                  <p>
                    {t(
                      "legacyLesson.yourSavedWordsAndCompletedLearningHistory",
                    )}
                  </p>
                  <button
                    className="silver-primary"
                    onClick={() => {
                      setMode(state.liveConfigured ? "live" : "free");
                      setLesson(null);
                      requestId.current = null;
                      setResult(null);
                      setError("");
                    }}
                  >
                    {t("legacyLesson.newLesson")}
                  </button>
                </>
              ) : lesson.stale ? (
                <>
                  <h2>{t("legacyLesson.aSavedWordChanged")}</h2>
                  <p>
                    {t("legacyLesson.yourCompletedWorkRemainsInHistoryStart")}
                  </p>
                  <button
                    className="silver-primary"
                    disabled={busy}
                    onClick={() => void action("abandon")}
                  >
                    {t("legacyLesson.finishThisLesson")}
                  </button>
                </>
              ) : lesson.status === "paused" ? (
                <>
                  <h2>{t("legacyLesson.yourPlaceIsSaved")}</h2>
                  <button
                    className="silver-primary"
                    disabled={busy}
                    onClick={() => void action("resume")}
                  >
                    {t("legacyLesson.resumeLesson")}
                  </button>
                </>
              ) : ["generating", "unknown"].includes(lesson.status) ? (
                <>
                  <h2>
                    {lesson.status === "unknown"
                      ? t("legacyLesson.preparationNotConfirmed")
                      : t("legacyLesson.preparingYourLesson")}
                  </h2>
                  <p>{t("legacyLesson.thisRequestWillNotBeSentAgain")}</p>
                  {lesson.preparation === "resume" && (
                    <>
                      <button
                        className="silver-primary"
                        disabled={busy}
                        onClick={() => void resumePreparation()}
                      >
                        {t("legacyLesson.resumePreparation")}
                      </button>
                      <button
                        className="silver-link"
                        disabled={busy}
                        onClick={() => void action("abandon")}
                      >
                        {t("legacyLesson.cancelPreparation")}
                      </button>
                    </>
                  )}
                  <button
                    className="silver-primary"
                    disabled={busy}
                    onClick={() => void action("read")}
                  >
                    {t("legacyLesson.readSavedStatus")}
                  </button>
                  {lesson.status === "unknown" && (
                    <button
                      className="silver-link"
                      onClick={() => void action("abandon")}
                    >
                      {t("legacyLesson.abandonThisLesson")}
                    </button>
                  )}
                </>
              ) : lesson.status === "complete" && !result ? (
                <>
                  <h2>{t("legacyLesson.lessonComplete")}</h2>
                  <p>
                    {t("lesson.legacyScore", {
                      correct: lesson.history.filter((r) => r.correct === true)
                        .length,
                    })}
                  </p>
                  <button
                    className="silver-primary"
                    onClick={() => {
                      setMode(state.liveConfigured ? "live" : "free");
                      setLesson(null);
                      requestId.current = null;
                    }}
                  >
                    {t("legacyLesson.anotherLesson")}
                  </button>
                  <button
                    className="silver-link"
                    onClick={() => {
                      if (lesson.targets[0])
                        sessionStorage.setItem(
                          profileKey(
                            "wordgrove-lesson-focus",
                            state.profile?.id ??
                              `${state.preferences.learning}:${state.preferences.native}`,
                          ),
                          lesson.targets[0].id,
                        );
                      go("Tutor");
                    }}
                  >
                    {t("legacyLesson.continueWithTheTutor")}
                  </button>
                  <details>
                    <summary>{t("legacyLesson.savedFirstAnswers")}</summary>
                    {lesson.history
                      .filter((r) => r.correct !== null)
                      .map((r) => (
                        <p key={r.stepId}>
                          {present(lessonKindMessage(r.kind))}:{" "}
                          {r.correct
                            ? t("legacyLesson.correct")
                            : t("legacyLesson.reviewAgain")}
                          {r.assisted ? t("legacyLesson.assisted") : ""}
                          {r.expected
                            ? t("legacyLesson.text", { expected: r.expected })
                            : ""}
                        </p>
                      ))}
                  </details>
                </>
              ) : step ? (
                <>
                  <h2 className="lesson-step-title">{step.title}</h2>
                  <p className="lesson-prompt">{step.prompt}</p>
                  {step.text && step.kind !== "grammar" && (
                    <p className="lesson-reading">{step.text}</p>
                  )}
                  {step.kind === "flashcard" && (
                    <>
                      <button
                        className="silver-secondary"
                        disabled={busy || !!revealed || !!result}
                        onKeyDown={keyboard}
                        onClick={(e) => {
                          if (e.detail <= 1) void expose("reveal");
                        }}
                      >
                        {t("legacyLesson.revealTranslation")}
                      </button>
                      {revealed && <p className="lesson-reveal">{revealed}</p>}
                    </>
                  )}
                  {["listen", "shadow"].includes(step.kind) && (
                    <>
                      <button
                        className="silver-secondary"
                        disabled={!voiceAvailable}
                        onClick={listen}
                      >
                        {t("legacyLesson.playSentence")}
                      </button>
                      {!voiceAvailable && (
                        <p>
                          {t(
                            "legacyLesson.noMatchingBrowserVoiceReadTheSentence",
                          )}
                        </p>
                      )}
                      {speechNote && <p role="status">{present(speechNote)}</p>}
                    </>
                  )}
                  {step.kind === "order" && (
                    <>
                      <p className="lesson-assembled" aria-live="polite">
                        {order.map((i) => step.tokens![i]).join(" ") ||
                          t("lesson.orderInstruction")}
                      </p>
                      <div className="lesson-tokens">
                        {step.tokens?.map((token, i) => (
                          <button
                            key={i}
                            disabled={
                              busy ||
                              !!result ||
                              !!retry.current ||
                              order.includes(i)
                            }
                            onClick={() => setOrder((o) => [...o, i])}
                          >
                            {token}
                          </button>
                        ))}
                      </div>
                      <button
                        className="silver-link"
                        disabled={busy || !!result || !!retry.current}
                        onClick={() => setOrder([])}
                      >
                        {t("legacyLesson.startSentenceAgain")}
                      </button>
                    </>
                  )}
                  {step.options ? (
                    <fieldset
                      className="silver-options"
                      aria-label={t("legacyLesson.chooseAnAnswer")}
                      aria-busy={busy}
                      disabled={busy || !!result || !!retry.current}
                    >
                      {step.options.map((option, i) => {
                        const selected = answer === option;
                        const correct =
                          !!result &&
                          ((selected && result.correct === true) ||
                            option === result.expected);
                        const incorrect =
                          !!result && selected && result.correct === false;
                        return (
                          <button
                            ref={i === 0 ? firstChoice : undefined}
                            type="button"
                            className={`quiz-choice ${correct ? "is-correct" : incorrect ? "is-incorrect" : ""}`}
                            aria-pressed={selected}
                            key={option}
                            onKeyDown={keyboard}
                            onClick={(e) => {
                              if (e.detail <= 1) void submit(option);
                            }}
                          >
                            <span>{option}</span>
                            <span
                              className="quiz-choice-icon"
                              aria-hidden="true"
                            >
                              {correct ? (
                                <Check size={20} />
                              ) : incorrect ? (
                                <X size={20} />
                              ) : selected && busy ? (
                                "…"
                              ) : null}
                            </span>
                            {correct && (
                              <span className="sr-only">
                                {t("legacyLesson.correctAnswer")}
                              </span>
                            )}
                            {incorrect && (
                              <span className="sr-only">
                                {t("legacyLesson.yourAnswerIncorrect")}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </fieldset>
                  ) : (
                    ["translation", "cloze", "use", "shadow"].includes(
                      step.kind,
                    ) && (
                      <label>
                        {t("legacyLesson.your")}{" "}
                        {step.kind === "shadow"
                          ? t("legacyLesson.typedPractice")
                          : t("legacyLesson.answer")}
                        {["translation", "cloze"].includes(step.kind) ? (
                          <input
                            ref={(node) => {
                              input.current = node;
                            }}
                            value={answer}
                            maxLength={300}
                            autoComplete="off"
                            spellCheck={false}
                            disabled={busy || !!result || !!retry.current}
                            onChange={(e) => setAnswer(e.target.value)}
                            onKeyDown={(e) => {
                              if (
                                e.key === "Enter" &&
                                !e.nativeEvent.isComposing
                              ) {
                                keyboard(e);
                                if (!e.defaultPrevented) {
                                  e.preventDefault();
                                  if (answer.trim()) void submit(answer);
                                }
                              }
                            }}
                          />
                        ) : (
                          <textarea
                            ref={(node) => {
                              input.current = node;
                            }}
                            value={answer}
                            maxLength={2000}
                            disabled={busy || !!result || !!retry.current}
                            onChange={(e) => setAnswer(e.target.value)}
                          />
                        )}
                      </label>
                    )
                  )}
                  {!result && ["translation", "cloze"].includes(step.kind) && (
                    <button
                      className="silver-link"
                      disabled={busy || !!retry.current}
                      onClick={() => void expose("hint")}
                    >
                      {t("legacyLesson.showHintAssistedPractice")}
                    </button>
                  )}
                  {hint && <p>{hint}</p>}
                  {result && (
                    <div
                      className={`practice-response ${result.correct === false ? "incorrect" : "correct"}`}
                      role="status"
                    >
                      <b>
                        {step.kind === "use"
                          ? result.correct
                            ? t("legacyLesson.sentenceSaved")
                            : t("legacyLesson.useTheTargetWordAndTwoOther")
                          : result.correct === null
                            ? t("legacyLesson.practiceSaved")
                            : result.correct
                              ? t("legacyLesson.correctSaved")
                              : t("legacyLesson.notQuiteFirstAnswerSaved")}
                      </b>
                      {result.expected && (
                        <p>
                          {t("legacyLesson.expected")}
                          <b>{result.expected}</b>
                        </p>
                      )}
                      <p>
                        {result.assisted
                          ? t("legacyLesson.youUsedAHintOrPractisedThis")
                          : result.independent
                            ? t("legacyLesson.savedForYourNextLesson")
                            : t("legacyLesson.practiceSaved_914fd")}
                      </p>
                      {step.kind === "grammar" && <p>{step.text}</p>}
                    </div>
                  )}
                  <div className="lesson-action">
                    {result ? (
                      <button
                        ref={continueButton}
                        className="silver-primary"
                        disabled={busy}
                        onKeyDown={keyboard}
                        onClick={(e) => {
                          if (e.detail <= 1) void next();
                        }}
                      >
                        {t("legacyLesson.continue")}
                      </button>
                    ) : retry.current ? (
                      <button
                        className="silver-primary"
                        disabled={busy}
                        ref={retryButton}
                        onKeyDown={keyboard}
                        onClick={(e) => {
                          if (e.detail <= 1) void submit();
                        }}
                      >
                        {t("legacyLesson.retrySameAnswer")}
                      </button>
                    ) : (
                      !step.options && (
                        <button
                          className="silver-primary"
                          disabled={
                            busy ||
                            (step.kind === "flashcard" && !revealed) ||
                            (graded &&
                              step.kind !== "order" &&
                              !answer.trim()) ||
                            (step.kind === "order" &&
                              order.length !== step.tokens?.length)
                          }
                          onKeyDown={keyboard}
                          onClick={(e) => {
                            if (e.detail <= 1)
                              void submit(
                                step.kind === "order"
                                  ? order.map((i) => step.tokens![i]).join(" ")
                                  : answer,
                              );
                          }}
                        >
                          {busy
                            ? t("settings.saving")
                            : graded
                              ? t("legacyLesson.checkAnswer")
                              : t("legacyLesson.continue_2e026")}
                        </button>
                      )
                    )}
                  </div>
                </>
              ) : null}
            </>
          )}
          {error && (
            <p role="alert" className="error-text">
              {present(error)}
            </p>
          )}
        </div>
        <Pippa
          {...props}
          quizItemId={step?.id}
          quizVerdict={
            reactionStep && result && result.correct !== null
              ? result.correct
                ? "correct"
                : "incorrect"
              : undefined
          }
        />
      </div>
    </section>
  );
}
