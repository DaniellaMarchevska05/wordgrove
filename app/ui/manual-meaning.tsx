"use client";
import {
  message,
  InterfaceError,
  type MessageValue,
} from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

import { useEffect, useLayoutEffect, useRef, useState, useId } from "react";
import { useProfileApi } from "./profile-context";
import { automaticMeaningId, meaningTerm } from "@/lib/manual-meaning-key";
import {
  useMeaningSuggestions,
  meaningSuggestionsEnabled,
  type useMeaningIntent,
} from "./meaning-preferences";
import type { ManualMeaningView } from "@/lib/manual-meaning-store";
export type MeaningDraft = {
  term: string;
  meaning: string;
  revision: number;
  view: number;
  profileId: string;
  blocked: boolean;
  meaningFocused?: boolean;
};
type Choice = NonNullable<ManualMeaningView["result"]>["suggestions"][number];
type Props = {
  word: string;
  revision: number;
  view: number;
  profileId: string;
  sameLanguage: boolean;
  configured: boolean;
  intent: ReturnType<typeof useMeaningIntent>;
  getDraft: () => MeaningDraft;
  apply: (choice: Choice, expected: MeaningDraft) => boolean;
};
type Pointer = {
  requestId: string;
  term: string;
  profileId: string;
  attempted: boolean;
  blocked: boolean;
  legacy?: boolean;
  readOnly?: boolean;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const legacyKey = (d: MeaningDraft) =>
  `wordgrove-manual-meaning:profile:${d.profileId}:term:${encodeURIComponent(d.term.normalize("NFC"))}`;
const key = (d: MeaningDraft) =>
  `wordgrove-manual-meaning:v2:profile:${d.profileId}:term:${encodeURIComponent(meaningTerm(d.term))}`;
export default function ManualMeaning(props: Props) {
  const { t, present, date, number } = useI18n();

  const choiceId = useId(),
    api = useProfileApi(),
    enabled = useMeaningSuggestions();
  const current = useRef({ props, enabled });
  current.current = { props, enabled };
  const [saved, setSaved] = useState<ManualMeaningView | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<MessageValue>("");
  const [recovery, setRecovery] = useState(false);
  const [explicitCacheMiss, setExplicitCacheMiss] = useState(false);
  const [focusIntent, setFocusIntent] = useState<{
    op: number;
    draft: MeaningDraft;
    initiator: Element | null;
    retry: boolean;
  } | null>(null);
  const readButton = useRef<HTMLButtonElement>(null),
    retryButton = useRef<HTMLButtonElement>(null),
    firstChoice = useRef<HTMLButtonElement>(null),
    emptyResult = useRef<HTMLSpanElement>(null);
  const explicit = useRef(false);
  const epoch = useRef(0),
    mounted = useRef(true),
    pending = useRef(false);
  const pointer = useRef<Pointer | null>(null),
    shownFor = useRef<MeaningDraft | null>(null);
  const displayed = useRef("");
  const valid = (d: MeaningDraft, op: number) => {
    const now = current.current.props.getDraft();
    return (
      mounted.current &&
      epoch.current === op &&
      current.current.enabled &&
      meaningSuggestionsEnabled() &&
      now.profileId === d.profileId &&
      now.revision === d.revision &&
      now.view === d.view &&
      now.term.normalize("NFC") === d.term.normalize("NFC") &&
      !now.meaning.trim() &&
      !now.blocked &&
      !current.current.props.intent.getCurrent().composing
    );
  };
  function stored(d: MeaningDraft, legacy = false): Pointer | null {
    const raw = localStorage.getItem(legacy ? legacyKey(d) : key(d));
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (
      !uuid.test(v.requestId) ||
      v.profileId !== d.profileId ||
      meaningTerm(v.term) !== meaningTerm(d.term)
    )
      throw new InterfaceError("meaning.savedLookupDoesNotMatchThisWord");
    return {
      ...v,
      legacy,
      attempted: legacy || v.attempted === true,
      blocked: v.blocked === true,
    };
  }
  function keep(d: MeaningDraft, p: Pointer) {
    const prior = stored(d, Boolean(p.legacy));
    if (prior && prior.requestId !== p.requestId)
      throw new InterfaceError("meaning.savedLookupIdentityChanged");
    p = {
      ...p,
      attempted: p.attempted || Boolean(prior?.attempted),
      blocked: p.blocked || Boolean(prior?.blocked),
      readOnly: p.readOnly || Boolean(prior?.readOnly),
    };
    localStorage.setItem(p.legacy ? legacyKey(d) : key(d), JSON.stringify(p));
    pointer.current = p;
    return p;
  }
  function adopt(
    v: ManualMeaningView | null,
    d: MeaningDraft,
    op: number,
    p: Pointer,
  ) {
    if (!valid(d, op)) return;
    if (
      v &&
      (v.requestId !== p.requestId ||
        v.profileId !== d.profileId ||
        meaningTerm(v.term) !== meaningTerm(d.term))
    )
      throw new InterfaceError("meaning.savedLookupDoesNotMatchThisWord");
    if (v) {
      p = {
        ...p,
        attempted: true,
        blocked: true,
        readOnly: v.state !== "reserved",
      };
      p = keep(d, p); // Persist observed ownership BEFORE display, including cached/legacy states.
    }
    pointer.current = p;
    if (
      (p.legacy || v?.contract === "manual-meaning-v1") &&
      v?.state === "succeeded"
    ) {
      // Historical v1 text may be verbose; bookkeeping is durable, choices stay v2-only.
      shownFor.current = null;
      setSaved(null);
      setRecovery(false);
      setError("");
      return;
    }
    shownFor.current = d;
    setSaved(v);
    setRecovery(
      Boolean(v ? v.state !== "succeeded" : p.attempted || p.blocked),
    );
    if (v?.state === "succeeded") setError("");
  }
  async function readOwner(d: MeaningDraft, op: number, p: Pointer) {
    const v = await api<ManualMeaningView | null>(
      `manual-meaning?requestId=${p.requestId}`,
    );
    if (!valid(d, op)) return undefined;
    adopt(v, d, op, p);
    return v;
  }
  async function post(
    d: MeaningDraft,
    op: number,
    p: Pointer,
    automatic = false,
  ) {
    if (!valid(d, op) || !current.current.props.configured) return;
    const prior = stored(d, Boolean(p.legacy));
    if (
      p.readOnly ||
      prior?.readOnly ||
      (automatic && (prior?.attempted || prior?.blocked))
    )
      return;
    p = { ...p, attempted: true };
    p = keep(d, p); // Durable attempt BEFORE POST; cancellation/lost response never grants a new attempt.
    const value = await api<ManualMeaningView>("manual-meaning", {
      requestId: p.requestId,
      term: p.term,
      consent: true,
    });
    adopt(value, d, op, p);
    return value;
  }
  async function lookup(
    d: MeaningDraft,
    op: number,
    intent: ReturnType<typeof useMeaningIntent>["intent"],
    skipLegacy = false,
  ) {
    if (!valid(d, op)) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setExplicitCacheMiss(false);
    let p: Pointer | null = null;
    try {
      const old = skipLegacy ? null : stored(d, true);
      if (old) {
        p = old;
        const prior = await readOwner(d, op, old);
        if (!valid(d, op)) return;
        // Never upgrade or spend over an attempted/unknown legacy request.
        if (!prior || prior.state !== "succeeded") return;
      }
      const id = await automaticMeaningId(d.profileId, d.term);
      if (!valid(d, op)) return;
      p = stored(d) ?? {
        requestId: id,
        term: meaningTerm(d.term),
        profileId: d.profileId,
        attempted: false,
        blocked: false,
      };
      if (p.requestId !== id)
        throw new InterfaceError("meaning.savedLookupIdDoesNotMatchThis");
      keep(d, p);
      const value = await readOwner(d, op, p);
      if (!valid(d, op)) return;
      if (value !== null) return value;
      // Re-read shared storage after GET: another row/tab may already have attempted it.
      p = stored(d) ?? p;
      pointer.current = p;
      setRecovery(p.attempted || p.blocked);
      if (
        p.attempted ||
        p.blocked ||
        intent === null ||
        !current.current.props.intent.getCurrent().active ||
        current.current.props.intent.getCurrent().intent !== intent ||
        !meaningSuggestionsEnabled() ||
        !current.current.props.getDraft().meaningFocused ||
        intent.revision !== d.revision ||
        intent.view !== d.view ||
        intent.term !== d.term ||
        intent.profileId !== d.profileId ||
        !current.current.props.configured
      )
        return null;
      return await post(d, op, p, true);
    } catch {
      if (valid(d, op)) {
        if (p) {
          try {
            keep(d, { ...p, blocked: true });
          } catch {
            /* No durable pointer means no paid POST. */
          }
        }
        setRecovery(true);
        setError(message("meaning.suggestionsCouldnTBeConfirmedYouCan"));
      }
    } finally {
      if (mounted.current && epoch.current === op) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      epoch.current++;
      pending.current = false;
    };
  }, []);
  useEffect(() => {
    const d = current.current.props.getDraft();
    const identity = JSON.stringify([d.profileId, d.view, d.revision, d.term]);
    if (
      explicit.current &&
      displayed.current === identity &&
      enabled &&
      !props.intent.composing
    )
      return;
    explicit.current = false;
    const op = ++epoch.current;
    pending.current = false;
    setBusy(false);
    if (displayed.current !== identity || !enabled) {
      displayed.current = identity;
      setSaved(null);
      setError("");
      setRecovery(false);
      setExplicitCacheMiss(false);
      pointer.current = null;
      shownFor.current = null;
    }
    if (
      !enabled ||
      !props.intent.activity ||
      props.intent.composing ||
      !(props.intent.active || props.intent.wordActive) ||
      d.blocked ||
      d.meaning.trim() ||
      !meaningTerm(d.term) ||
      meaningTerm(d.term).length > 100
    )
      return;
    const timer = setTimeout(
      () =>
        void lookup(d, op, props.intent.active ? props.intent.intent : null),
      900,
    );
    return () => {
      clearTimeout(timer);
      if (epoch.current === op) epoch.current++;
    };
  }, [
    props.word,
    props.revision,
    props.view,
    props.profileId,
    props.intent.activity,
    props.intent.active,
    props.intent.wordActive,
    props.intent.intent,
    props.intent.composing,
    enabled,
    api,
  ]);
  async function recover(retry = false) {
    const d = current.current.props.getDraft(),
      p = pointer.current;
    if (!p || pending.current || d.blocked || d.meaning.trim()) return;
    if (retry && (p.readOnly || (saved && saved.state !== "reserved"))) return;
    const op = ++epoch.current;
    explicit.current = true;
    const initiator = document.activeElement;
    let missing = false;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const value = retry ? await post(d, op, p) : await readOwner(d, op, p);
      if (
        valid(d, op) &&
        (p.legacy || value?.contract === "manual-meaning-v1") &&
        value?.state === "succeeded"
      ) {
        const cached = await lookup(d, op, null, true); // Read-only v2 cache; never arm paid lookup.
        if (valid(d, op) && cached === null) setExplicitCacheMiss(true);
      } else missing = value === null && !pointer.current?.readOnly;
    } catch {
      if (valid(d, op))
        setError(message("meaning.suggestionsCouldnTBeConfirmedYouCan"));
    } finally {
      if (mounted.current && epoch.current === op) {
        explicit.current = false;
        pending.current = false;
        setBusy(false);
        setFocusIntent({ op, draft: d, initiator, retry: missing });
      }
    }
  }
  useLayoutEffect(() => {
    if (!focusIntent || busy) return;
    setFocusIntent(null);
    if (!valid(focusIntent.draft, focusIntent.op)) return;
    if (
      document.activeElement !== document.body &&
      document.activeElement !== focusIntent.initiator
    )
      return;
    const target =
      saved?.state === "succeeded"
        ? (firstChoice.current ?? emptyResult.current)
        : focusIntent.retry
          ? (retryButton.current ?? readButton.current)
          : readButton.current;
    (target ?? emptyResult.current)?.focus();
  }, [busy, focusIntent, saved]);
  function use(choice: Choice) {
    const d = shownFor.current,
      now = current.current.props.getDraft();
    if (
      !d ||
      pending.current ||
      now.blocked ||
      now.meaning.trim() ||
      now.revision !== d.revision ||
      now.view !== d.view ||
      now.profileId !== d.profileId ||
      now.term.normalize("NFC") !== d.term.normalize("NFC")
    )
      return;
    current.current.props.apply(choice, d);
  }
  const draft = props.getDraft(),
    choices =
      saved?.state === "succeeded" ? (saved.result?.suggestions ?? []) : [];
  if (!enabled || !props.word.trim() || draft.meaning.trim()) return null;
  const sameCandidate =
    choices.length > 0 && choices.every((c) => c.term === choices[0].term);
  const corrected =
    sameCandidate && meaningTerm(choices[0].term) !== meaningTerm(draft.term);
  return (
    <div className="manual-meaning full-width">
      {busy && (
        <span role="status" className="hint">
          {t("meaning.lookingUp")}
        </span>
      )}
      {error && (
        <p className="error" role="alert">
          {present(error)}
        </p>
      )}
      {explicitCacheMiss && !saved && (
        <span className="hint" role="status" ref={emptyResult} tabIndex={-1}>
          {t("meaning.noSavedSuggestionsEnterTheMeaningYourself")}
        </span>
      )}
      {saved?.state === "succeeded" && (
        <div
          className="meaning-choices"
          role="group"
          aria-label={t("meaning.meaningSuggestions")}
        >
          {corrected && (
            <p className="hint">
              {t("meaning.spelling")}
              {draft.term} → {choices[0].term}
            </p>
          )}
          {choices.map((choice, i) => (
            <button
              className="secondary meaning-choice"
              type="button"
              key={i}
              ref={i === 0 ? firstChoice : undefined}
              aria-label={t("meaning.use", {
                term: choice.term,
                meaning: choice.meaning,
              })}
              aria-describedby={`${choiceId}-${i}`}
              disabled={busy || draft.blocked}
              onClick={(e) => {
                if (e.detail <= 1) use(choice);
              }}
            >
              <span id={`${choiceId}-${i}`}>
                {!sameCandidate &&
                meaningTerm(choice.term) !== meaningTerm(draft.term)
                  ? t("meaning.text", { term: choice.term })
                  : ""}
                {choice.meaning}
              </span>
            </button>
          ))}
          {!choices.length && (
            <span className="hint" ref={emptyResult} tabIndex={-1}>
              {t("meaning.noSuggestionsEnterTheMeaningYourself")}
            </span>
          )}
        </div>
      )}
      {recovery && pointer.current && (
        <div className="row wrap">
          {saved &&
            ["unknown", "dispatched", "failed"].includes(saved.state) && (
              <p className="hint" role="status">
                {t("meaning.lookupUnconfirmedNoAutomaticResend")}
              </p>
            )}
          <button
            type="button"
            className="text-link"
            disabled={busy || draft.blocked}
            ref={readButton}
            onClick={() => void recover()}
          >
            {t("meaning.readSavedSuggestions")}
          </button>
          {!pointer.current?.readOnly &&
            (!saved || saved.state === "reserved") && (
              <button
                type="button"
                className="text-link"
                disabled={busy || draft.blocked || !props.configured}
                ref={retryButton}
                onClick={() => void recover(true)}
              >
                {t("meaning.retrySameLookup")}
              </button>
            )}
        </div>
      )}
    </div>
  );
}
