"use client";
import { useEffect, useRef, useState } from "react";
import { useProfileApi, profileKey } from "./profile-context";
import { ApiError, type Word } from "./types";
import type { LearningLevel, LevelSnapshot } from "@/lib/learning-level";
type Preview = {
  id: string;
  requestId: string;
  wordId: string;
  target: { term: string; translation: string };
  levelContext: LevelSnapshot;
  state: string;
  result: {
    example: string;
    status?: "generated" | "needs_review";
    suggestedTerm?: string | null;
    reason?: string;
  } | null;
  applied: boolean;
  currentWord: Word | null;
};
export default function WordExample({
  word,
  profileId,
  dirty,
  liveConfigured,
  currentLevel,
  disabled,
  onBusy,
  onApplied,
}: {
  word: Word;
  profileId: string;
  dirty: boolean;
  liveConfigured: boolean;
  currentLevel: LearningLevel | null;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onApplied: (word: Word | null) => void;
}) {
  const api = useProfileApi(),
    mounted = useRef(false),
    lock = useRef(false),
    generation = useRef(0),
    heldKeys = useRef(new Set<string>());
  useEffect(() => {
    const release = (e: KeyboardEvent) => heldKeys.current.delete(e.key);
    const clear = () => heldKeys.current.clear();
    window.addEventListener("keyup", release);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", clear);
    };
  }, []);
  const key = profileKey(`wordgrove-example:${word.id}`, profileId);
  const [requestId, setRequestId] = useState<string | null>(null),
    [preview, setPreview] = useState<Preview | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [consent, setConsent] = useState(false),
    [loading, setLoading] = useState(true),
    [applyUncertain, setApplyUncertain] = useState(false);
  const applyButton = useRef<HTMLButtonElement>(null),
    readButton = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<"apply" | "read">("read");
  const [focusTicket, setFocusTicket] = useState(0);
  useEffect(() => {
    if (!busy && focusTicket)
      (focusAfter.current === "apply"
        ? applyButton
        : readButton
      ).current?.focus();
  }, [busy, focusTicket]);
  const current = useRef({ onBusy, onApplied });
  current.current = { onBusy, onApplied };
  const adopt = (value: Preview | null, epoch: number) => {
    if (mounted.current && epoch === generation.current) {
      setPreview(value);
      if (lock.current)
        focusAfter.current = value?.result?.example ? "apply" : "read";
    }
  };
  useEffect(() => {
    mounted.current = true;
    const epoch = ++generation.current;
    const saved = localStorage.getItem(key);
    const pendingApply = localStorage.getItem(`${key}:applying`) === "true";
    setApplyUncertain(pendingApply);
    if (saved && /^[0-9a-f-]{36}$/i.test(saved)) {
      setRequestId(saved);
      current.current.onBusy(true);
      void api<Preview | null>(`word-example?requestId=${saved}`)
        .then((v) => {
          if (!mounted.current || epoch !== generation.current) return;
          if (v?.applied) {
            localStorage.removeItem(key);
            localStorage.removeItem(`${key}:applying`);
            setApplyUncertain(false);
            current.current.onApplied(v.currentWord);
            setRequestId(null);
          } else adopt(v, epoch);
        })
        .catch((e) => {
          if (mounted.current && epoch === generation.current)
            setError(e.message);
        })
        .finally(() => {
          if (mounted.current && epoch === generation.current) {
            setLoading(false);
            current.current.onBusy(
              localStorage.getItem(`${key}:applying`) === "true",
            );
          }
        });
    } else setLoading(false);
    return () => {
      mounted.current = false;
      ++generation.current;
      current.current.onBusy(false);
    };
  }, [api, key]);
  async function run(action: (epoch: number) => Promise<void>) {
    if (lock.current || disabled) return;
    lock.current = true;
    focusAfter.current = "read";
    const epoch = ++generation.current;
    setBusy(true);
    current.current.onBusy(true);
    setError("");
    try {
      await action(epoch);
    } catch (e) {
      if (mounted.current && epoch === generation.current)
        setError((e as Error).message);
    } finally {
      lock.current = false;
      if (mounted.current && epoch === generation.current) {
        setBusy(false);
        setFocusTicket((n) => n + 1);
        current.current.onBusy(
          localStorage.getItem(`${key}:applying`) === "true",
        );
      }
    }
  }
  function generate() {
    if (
      dirty ||
      !consent ||
      !liveConfigured ||
      (preview && preview.state !== "reserved")
    )
      return;
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    localStorage.setItem(key, id);
    void run(async (epoch) => {
      try {
        adopt(
          await api<Preview>("word-example", {
            requestId: id,
            wordId: word.id,
            consent: true,
          }),
          epoch,
        );
      } catch (e) {
        try {
          adopt(
            await api<Preview | null>(`word-example?requestId=${id}`),
            epoch,
          );
        } catch {}
        throw e;
      }
    });
  }
  function read() {
    if (requestId)
      void run(async (epoch) => {
        const value = await api<Preview | null>(
          `word-example?requestId=${requestId}`,
        );
        if (!mounted.current || epoch !== generation.current) return;
        if (value?.applied) {
          localStorage.removeItem(key);
          localStorage.removeItem(`${key}:applying`);
          setApplyUncertain(false);
          current.current.onApplied(value.currentWord);
        } else adopt(value, epoch);
      });
  }
  function apply() {
    if (
      !preview?.result?.example ||
      preview.result.status === "needs_review" ||
      dirty
    )
      return;
    localStorage.setItem(`${key}:applying`, "true");
    setApplyUncertain(true);
    void run(async (epoch) => {
      let receipt: { word: Word | null };
      try {
        receipt = await api<{ word: Word | null }>("word-example-apply", {
          previewId: preview.id,
        });
      } catch (e) {
        if (
          mounted.current &&
          epoch === generation.current &&
          e instanceof ApiError &&
          [400, 404, 409, 422].includes(e.status)
        ) {
          localStorage.removeItem(`${key}:applying`);
          setApplyUncertain(false);
        }
        throw e;
      }
      if (!mounted.current || epoch !== generation.current) return;
      localStorage.removeItem(key);
      localStorage.removeItem(`${key}:applying`);
      setApplyUncertain(false);
      current.current.onApplied(receipt.word);
    });
  }
  return (
    <section
      className="word-example-preview"
      aria-label="Generate a usage example"
      onKeyDownCapture={(e) => {
        if (
          !(e.target instanceof HTMLButtonElement) ||
          (e.key !== "Enter" && e.key !== " ")
        )
          return;
        if (
          e.repeat ||
          e.nativeEvent.isComposing ||
          heldKeys.current.has(e.key)
        ) {
          e.preventDefault();
          e.stopPropagation();
        } else heldKeys.current.add(e.key);
      }}
      onClickCapture={(e) => {
        if (
          e.detail > 1 &&
          e.target instanceof Element &&
          e.target.closest("button")
        ) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <h3>Example for your level</h3>
      <p className="hint">
        One live AI request uses your saved meaning and self-assessed level.
        Review the result before applying it.
      </p>
      <p className="hint">
        Current profile level: {currentLevel ?? "Not set"}. Existing previews
        keep the level used when requested.
      </p>
      {dirty && (
        <p className="hint">
          Save your changes before generating or applying an example.
        </p>
      )}
      {!preview?.result && (!preview || preview.state === "reserved") && (
        <>
          <label className="row">
            <input
              type="checkbox"
              checked={consent}
              disabled={busy || disabled || dirty || !liveConfigured}
              onChange={(e) => setConsent(e.target.checked)}
            />
            I agree to send this saved word to OpenAI for one paid example.
          </label>
          {!liveConfigured && (
            <p className="hint">
              A server API key is needed. You can still write your own example
              above.
            </p>
          )}
          <button
            type="button"
            className="secondary"
            disabled={
              busy ||
              disabled ||
              dirty ||
              !consent ||
              !liveConfigured ||
              loading
            }
            onClick={generate}
          >
            {busy
              ? "Preparing preview…"
              : requestId
                ? "Retry same example request"
                : "Generate example"}
          </button>
        </>
      )}
      {preview && (
        <div role="status">
          <p>
            <strong>{preview.target.term}</strong> ·{" "}
            {preview.target.translation}
          </p>
          <p className="hint">
            {preview.levelContext.level
              ? `Aimed at ${preview.levelContext.level}`
              : "No level was set for this preview"}{" "}
            · AI-generated; check the meaning and grammar.
          </p>
          {preview.result?.status === "needs_review" ? (
            <div>
              <p>
                <strong>
                  Review this saved word before generating an example.
                </strong>
              </p>
              <p>{preview.result.reason}</p>
              {preview.result.suggestedTerm && (
                <p>
                  AI spelling suggestion: {preview.target.term} →{" "}
                  {preview.result.suggestedTerm}
                </p>
              )}
              <p className="hint">
                No example was generated or applied. Edit and save the word
                above if needed, then discard this advisory to start a new,
                separately consented request. Suggestions are not
                dictionary-verified.
              </p>
            </div>
          ) : preview.result?.example ? (
            <>
              <p>{preview.result.example}</p>
              <button
                type="button"
                className="secondary"
                disabled={busy || disabled || dirty}
                ref={applyButton}
                onClick={apply}
              >
                {busy ? "Applying…" : "Apply example"}
              </button>
            </>
          ) : (
            preview.state !== "reserved" && (
              <p className="hint">
                {preview.state === "unknown" || preview.state === "dispatched"
                  ? "The outcome is not confirmed. This request will not be sent again. Read saved status instead."
                  : "No usable example was saved."}
              </p>
            )
          )}
        </div>
      )}
      {requestId && (
        <button
          type="button"
          className="quiet"
          disabled={busy || disabled || loading}
          ref={readButton}
          onClick={read}
        >
          Read saved preview
        </button>
      )}
      {requestId && (
        <button
          type="button"
          className="quiet"
          disabled={busy || disabled || loading || applyUncertain}
          onClick={() => {
            ++generation.current;
            localStorage.removeItem(key);
            setRequestId(null);
            setPreview(null);
            setConsent(false);
            setError("");
          }}
        >
          Discard preview and start a new request
        </button>
      )}
      {requestId &&
        preview &&
        (preview.state === "unknown" || preview.state === "dispatched") && (
          <p className="hint">
            Discarding does not cancel an already sent request or refund it. A
            new request is a separate paid send.
          </p>
        )}
      {applyUncertain && (
        <p className="hint">
          Apply is not yet confirmed. Read saved preview or retry Apply before
          editing this word.
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
