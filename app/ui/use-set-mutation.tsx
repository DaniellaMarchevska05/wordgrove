"use client";
import { message, type MessageValue } from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useActiveSet } from "./active-set";
import { useProfileApi } from "./profile-context";
import { ApiError } from "./types";
import type { SetMutationResult } from "@/lib/vocabulary-sets";
export type PendingSetChange = {
  route: "save" | "vocabulary-set-mutate";
  scope?: string;
  body: Record<string, unknown> & { requestId: string };
};
export function useSetMutation(
  profileId: string,
  onSaved: (value: SetMutationResult, payload: PendingSetChange) => void,
  onRejected?: () => void,
  scope = "sets",
) {
  const activeSet = useActiveSet();
  const api = useProfileApi(),
    callback = useRef(onSaved),
    reject = useRef(onRejected);
  callback.current = onSaved;
  reject.current = onRejected;
  const key = `wordgrove-set-pending:${profileId}`,
    mounted = useRef(true),
    epoch = useRef(0),
    pending = useRef<PendingSetChange | null>(null),
    inFlight = useRef(false),
    focusEpoch = useRef(0),
    recovery = useRef<HTMLButtonElement>(null),
    retryButton = useRef<HTMLButtonElement>(null),
    errorElement = useRef<HTMLParagraphElement>(null);
  const [payload, setPayload] = useState<PendingSetChange | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<MessageValue>(""),
    [blockedRestore, setBlockedRestore] = useState(false);
  const [focusIntent, setFocusIntent] = useState<{
    op: number;
    view: number;
    initiator: Element | null;
    preferRetry: boolean;
  } | null>(null);
  useLayoutEffect(() => {
    if (!focusIntent || busy) return;
    setFocusIntent(null);
    const { op, view, initiator, preferRetry } = focusIntent;
    if (!mounted.current || epoch.current !== op || focusEpoch.current !== view)
      return;
    if (
      document.activeElement !== document.body &&
      document.activeElement !== initiator
    )
      return;
    (preferRetry ? retryButton.current : recovery.current)?.focus();
    if (!recovery.current) errorElement.current?.focus();
  }, [busy, focusIntent]);
  function clear() {
    pending.current = null;
    setPayload(null);
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* A confirmed receipt stays successful even if local cleanup fails. */
    }
  }
  function accept(value: SetMutationResult, p: PendingSetChange, op: number) {
    if (!mounted.current || epoch.current !== op) return;
    clear();
    setError("");
    activeSet.confirm(value);
    callback.current(value, p);
  }
  function focusAfter(
    op: number,
    view: number,
    initiator: Element | null,
    preferRetry = false,
  ) {
    setFocusIntent({ op, view, initiator, preferRetry });
  }
  async function read(initiated = true) {
    const p = pending.current;
    if (!p || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const op = ++epoch.current,
      focusView = focusEpoch.current,
      initiator = document.activeElement;
    setError("");
    let missing = false;
    try {
      const value = await api<SetMutationResult | null>(
        `vocabulary-mutation?requestId=${p.body.requestId}`,
      );
      if (value) accept(value, p, op);
      else if (mounted.current && epoch.current === op) {
        missing = true;
        setError(message("setRecovery.noSavedResultYetRetryTheSame"));
      }
    } catch (e) {
      if (mounted.current && epoch.current === op) setError(e as Error);
    } finally {
      if (mounted.current && epoch.current === op) {
        inFlight.current = false;
        setBusy(false);
        if (initiated) focusAfter(op, focusView, initiator, missing);
      }
    }
  }
  async function send(p: PendingSetChange) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    const op = ++epoch.current,
      focusView = focusEpoch.current,
      initiator = document.activeElement;
    try {
      sessionStorage.setItem(key, JSON.stringify(p));
      pending.current = p;
      setPayload(p);
      accept(await api<SetMutationResult>(p.route, p.body), p, op);
    } catch (e) {
      if (!mounted.current || epoch.current !== op) return;
      try {
        const value = await api<SetMutationResult | null>(
          `vocabulary-mutation?requestId=${p.body.requestId}`,
        );
        if (!mounted.current || epoch.current !== op) return;
        if (value) {
          accept(value, p, op);
          return;
        }
        if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
          clear();
          reject.current?.();
        }
      } catch {
        /* Unknown outcome retains the exact payload. */
      }
      if (mounted.current && epoch.current === op) setError(e as Error);
    } finally {
      if (mounted.current && epoch.current === op) {
        inFlight.current = false;
        setBusy(false);
        focusAfter(op, focusView, initiator);
      }
    }
  }
  function start(
    route: PendingSetChange["route"],
    body: Record<string, unknown>,
  ) {
    if (blockedRestore || pending.current || inFlight.current) return;
    const p = {
      route,
      scope,
      body: { ...body, requestId: crypto.randomUUID() },
    };
    void send(p);
  }
  useEffect(() => {
    mounted.current = true;
    epoch.current++;
    inFlight.current = false;
    setBusy(false);
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        if (raw.length > 128000) {
          setBlockedRestore(true);
          setError(message("setRecovery.savedChangeIsTooLargeToRestore"));
        } else {
          const v = JSON.parse(raw);
          if (
            ["save", "vocabulary-set-mutate"].includes(v.route) &&
            typeof v.body?.requestId === "string" &&
            /^[a-f0-9-]{36}$/i.test(v.body.requestId)
          ) {
            pending.current = v;
            setPayload(v);
            void read(false);
          } else {
            setBlockedRestore(true);
            setError(
              message("setRecovery.savedChangeCouldNotBeRestoredSafely"),
            );
          }
        }
      }
    } catch {
      setBlockedRestore(true);
      setError(message("setRecovery.savedChangeStatusIsUnavailableKeepYour"));
    }
    return () => {
      mounted.current = false;
      epoch.current++;
      inFlight.current = false;
    };
  }, [profileId]);
  return {
    recovery,
    retryButton,
    errorElement,
    invalidateFocus: () => {
      focusEpoch.current++;
    },
    payload,
    busy,
    error,
    start,
    read,
    retry: () => {
      if (pending.current) void send(pending.current);
    },
    locked: blockedRestore || Boolean(payload) || busy,
    isLocked: () =>
      blockedRestore || Boolean(pending.current) || inFlight.current,
  };
}
export function SetChangeStatus({
  change,
}: {
  change: ReturnType<typeof useSetMutation>;
}) {
  const { t, present, date, number } = useI18n();

  return (
    <>
      {change.error && (
        <p
          className="error"
          role="alert"
          ref={change.errorElement}
          tabIndex={-1}
        >
          {present(change.error)}
        </p>
      )}
      {change.payload && !change.busy && (
        <div className="row wrap">
          <p role="status">
            {t("setRecovery.thisChangeIsNotConfirmedYourExact")}
          </p>
          <button
            type="button"
            className="secondary"
            ref={change.recovery}
            onClick={() => void change.read()}
          >
            {t("setRecovery.readSavedChange")}
          </button>
          <button
            ref={change.retryButton}
            type="button"
            className="secondary"
            onClick={change.retry}
          >
            {t("setRecovery.retrySameChange")}
          </button>
        </div>
      )}
    </>
  );
}
