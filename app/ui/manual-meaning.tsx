"use client";
import { useEffect, useRef, useState, useId } from "react";
import { useProfileApi } from "./profile-context";
import type { ManualMeaningView } from "@/lib/manual-meaning-store";
export type MeaningDraft = {
  term: string;
  meaning: string;
  revision: number;
  view: number;
  profileId: string;
  blocked: boolean;
};
type Choice = NonNullable<ManualMeaningView["result"]>["suggestions"][number];
type Props = {
  word: string;
  revision: number;
  view: number;
  profileId: string;
  sameLanguage: boolean;
  configured: boolean;
  sharedDisclosure?: boolean;
  getDraft: () => MeaningDraft;
  apply: (choice: Choice, expected: MeaningDraft) => boolean;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const canonical = (s: string) => s.normalize("NFC");
export default function ManualMeaning(props: Props) {
  const choiceId = useId();
  const api = useProfileApi(),
    current = useRef(props);
  current.current = props;
  const [saved, setSaved] = useState<ManualMeaningView | null | undefined>(
      undefined,
    ),
    [requestId, setRequestId] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const epoch = useRef(0),
    pending = useRef(false),
    mounted = useRef(true),
    shownFor = useRef<MeaningDraft | null>(null),
    firstUse = useRef<HTMLButtonElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const key = (d: MeaningDraft) =>
    `wordgrove-manual-meaning:profile:${d.profileId}:term:${encodeURIComponent(canonical(d.term))}`;
  const valid = (d: MeaningDraft, op: number) => {
    const now = current.current.getDraft();
    return (
      mounted.current &&
      epoch.current === op &&
      now.profileId === d.profileId &&
      now.revision === d.revision &&
      now.view === d.view &&
      canonical(now.term) === canonical(d.term)
    );
  };
  function adopt(
    value: ManualMeaningView | null,
    d: MeaningDraft,
    op: number,
    focus = false,
  ) {
    if (!valid(d, op) || current.current.getDraft().blocked) return;
    if (
      value &&
      (value.requestId !== requestIdRef.current ||
        value.profileId !== d.profileId ||
        canonical(value.term) !== canonical(d.term))
    )
      throw new Error("Saved suggestions do not match this word/profile.");
    shownFor.current = d;
    setSaved(value);
    if (focus)
      requestAnimationFrame(() => {
        if (
          valid(d, op) &&
          (document.activeElement === document.body ||
            document.activeElement === trigger.current)
        )
          firstUse.current?.focus();
      });
  }
  const requestIdRef = useRef<string | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      epoch.current++;
    };
  }, []);
  useEffect(() => {
    const op = ++epoch.current,
      d = current.current.getDraft();
    pending.current = false;
    setBusy(false);
    setSaved(undefined);
    setError("");
    shownFor.current = null;
    requestIdRef.current = null;
    setRequestId(null);
    if (!d.term.trim() || d.term.length > 100 || d.meaning.trim()) return;
    try {
      const raw = localStorage.getItem(key(d));
      if (!raw) return;
      const stored = JSON.parse(raw);
      if (
        !uuid.test(stored.requestId) ||
        stored.term !== canonical(d.term) ||
        stored.profileId !== d.profileId
      )
        return;
      requestIdRef.current = stored.requestId;
      setRequestId(stored.requestId);
      pending.current = true;
      setBusy(true);
      void api<ManualMeaningView | null>(
        `manual-meaning?requestId=${stored.requestId}`,
      )
        .then((v) => adopt(v, d, op))
        .catch((e) => {
          if (valid(d, op)) setError((e as Error).message);
        })
        .finally(() => {
          if (valid(d, op)) {
            pending.current = false;
            setBusy(false);
          }
        });
    } catch {
      setError(
        "Saved status is unavailable. You can enter the meaning yourself.",
      );
    }
    return () => {
      epoch.current++;
    };
  }, [props.word, props.revision, props.view, props.profileId, api]);
  async function read() {
    const d = current.current.getDraft(),
      id = requestIdRef.current;
    if (pending.current || d.blocked || !id) return;
    const op = ++epoch.current;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      adopt(
        await api<ManualMeaningView | null>(`manual-meaning?requestId=${id}`),
        d,
        op,
        true,
      );
    } catch (e) {
      if (valid(d, op)) setError((e as Error).message);
    } finally {
      if (valid(d, op)) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function suggest() {
    const d = current.current.getDraft();
    if (
      pending.current ||
      d.blocked ||
      d.meaning.trim() ||
      !d.term.trim() ||
      d.term.length > 100
    )
      return;
    if (saved && saved.state !== "reserved") return;
    const op = ++epoch.current;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const id = requestIdRef.current ?? crypto.randomUUID();
      localStorage.setItem(
        key(d),
        JSON.stringify({
          requestId: id,
          term: canonical(d.term),
          profileId: d.profileId,
        }),
      );
      requestIdRef.current = id;
      setRequestId(id);
      const value = await api<ManualMeaningView>("manual-meaning", {
        requestId: id,
        term: canonical(d.term),
        consent: true,
      });
      adopt(value, d, op, true);
    } catch (e) {
      if (valid(d, op)) {
        setError((e as Error).message);
        const id = requestIdRef.current;
        if (id)
          try {
            adopt(
              await api<ManualMeaningView | null>(
                `manual-meaning?requestId=${id}`,
              ),
              d,
              op,
            );
          } catch {
            /* Keep the durable ID for readback/exact retry. */
          }
      }
    } finally {
      if (valid(d, op)) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  function use(choice: Choice) {
    const d = shownFor.current,
      now = current.current.getDraft();
    if (
      !d ||
      pending.current ||
      now.blocked ||
      now.meaning.trim() ||
      now.revision !== d.revision ||
      now.view !== d.view ||
      now.profileId !== d.profileId ||
      canonical(now.term) !== canonical(d.term)
    )
      return;
    current.current.apply(choice, d);
  }
  function clear() {
    const d = current.current.getDraft();
    if (pending.current || d.blocked) return;
    epoch.current++;
    try {
      localStorage.removeItem(key(d));
    } catch {}
    requestIdRef.current = null;
    setRequestId(null);
    setSaved(undefined);
    shownFor.current = null;
    setError("");
  }
  const draft = props.getDraft(),
    locked = draft.blocked || Boolean(draft.meaning.trim()),
    terminal =
      (saved && saved.state !== "reserved") ||
      (requestId && saved === undefined);
  if (!props.word.trim() || draft.meaning.trim()) return null;
  return (
    <div className="manual-meaning full-width">
      {!terminal && (
        <>
          <button
            ref={trigger}
            type="button"
            className="text-link"
            disabled={
              busy ||
              locked ||
              !props.configured ||
              !props.word.trim() ||
              props.word.length > 100
            }
            onClick={suggest}
          >
            {busy
              ? "Getting suggestions…"
              : props.sameLanguage
                ? "Suggest meaning"
                : "Suggest translation"}
          </button>
          {!props.sharedDisclosure && (
            <p className="hint">
              This optional request sends the word to OpenAI. API charges apply.
            </p>
          )}
          {!props.configured && !props.sharedDisclosure && (
            <p className="hint">
              No server key configured. Enter the meaning yourself.
            </p>
          )}
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {saved?.state === "succeeded" && saved.result && (
        <div
          className="meaning-choices"
          role="group"
          aria-label="Meaning suggestions"
        >
          {saved.result.suggestions.map((choice, i) => (
            <button
              className="secondary meaning-choice"
              type="button"
              key={i}
              ref={i === 0 ? firstUse : undefined}
              aria-label={`Use ${choice.term}: ${choice.meaning}`}
              aria-describedby={`${choiceId}-${i}`}
              disabled={busy || locked}
              onClick={() => use(choice)}
            >
              <span id={`${choiceId}-${i}`}>
                {canonical(choice.term) !== canonical(draft.term) ? (
                  <>
                    <strong>{choice.term}</strong>
                    <span> → {choice.meaning}</span>
                  </>
                ) : (
                  <strong>{choice.meaning}</strong>
                )}
                {choice.hint && <small>{choice.hint}</small>}
              </span>
            </button>
          ))}
          {!saved.result.suggestions.length && (
            <p role="status">
              No suggestions were returned. Enter the word and meaning yourself.
            </p>
          )}
          {saved.result.note && <p className="hint">{saved.result.note}</p>}
        </div>
      )}
      {saved && ["unknown", "dispatched", "failed"].includes(saved.state) && (
        <p role="status" className="hint">
          The outcome is unconfirmed and may have been charged. Read saved
          status; this request will not be sent again.
        </p>
      )}
      {requestId && (
        <div className="row wrap">
          <button
            type="button"
            className="text-link"
            disabled={busy || draft.blocked}
            onClick={read}
          >
            Read saved suggestions
          </button>
          <button
            type="button"
            className="text-link"
            disabled={busy || draft.blocked}
            onClick={clear}
          >
            Clear suggestions
          </button>
        </div>
      )}
    </div>
  );
}
