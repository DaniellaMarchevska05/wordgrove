"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { useI18n } from "./i18n/provider";
import type { useRealtimeCall } from "./use-realtime-call";
export default function RealtimeCallControls({
  call,
  configured,
  canStart,
  onStart,
}: {
  call: ReturnType<typeof useRealtimeCall>;
  configured: boolean;
  canStart: boolean;
  onStart: () => void;
}) {
  const { t } = useI18n();
  const start = useRef<HTMLButtonElement>(null),
    held = useRef(new Map<string, EventTarget>()),
    intent = useRef<{
      kind: "start" | "end";
      initiator: Element | null;
    } | null>(null),
    endButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const release = (event: KeyboardEvent) => held.current.delete(event.key);
    const clear = () => {
      held.current.clear();
      intent.current = null;
    };
    const depart = (event: Event) => {
      if (
        intent.current &&
        event.target !== intent.current.initiator &&
        (event.type === "pointerdown" || event.target !== document.body)
      )
        intent.current = null;
    };
    window.addEventListener("keyup", release);
    window.addEventListener("blur", clear);
    window.addEventListener("pointerdown", depart);
    window.addEventListener("focusin", depart);
    return () => {
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", clear);
      window.removeEventListener("pointerdown", depart);
      window.removeEventListener("focusin", depart);
    };
  }, []);
  useLayoutEffect(() => {
    const current = intent.current;
    if (!current) return;
    const target =
      current.kind === "start" && call.phase === "connecting"
        ? endButton.current
        : current.kind === "end" && call.phase === "idle" && call.discovered
          ? start.current
          : null;
    if (!target) return;
    intent.current = null;
    if (
      document.activeElement === current.initiator ||
      document.activeElement === document.body
    )
      target.focus();
  }, [call.phase, call.discovered]);
  const keyGuard = (event: React.KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (event.repeat || held.current.has(event.key)) event.preventDefault();
    else held.current.set(event.key, event.currentTarget);
  };
  const action = (event: React.MouseEvent, perform: () => void) => {
    if (event.detail > 1) return;
    // A held key cannot activate a newly committed control.
    if (
      event.detail === 0 &&
      held.current.size &&
      [...held.current.values()].some((owner) => owner !== event.currentTarget)
    )
      return;
    perform();
  };
  const live = call.phase === "listening" || call.phase === "speaking";
  return (
    <div
      className="talk-call"
      onKeyUp={(event) => {
        const origin = held.current.get(event.key);
        if (origin && origin !== event.target) event.preventDefault();
      }}
    >
      <div className="button-row">
        {call.phase === "idle" ? (
          <button
            ref={start}
            className="silver-primary talk-voice"
            disabled={!configured || !canStart || !call.discovered}
            onKeyDown={keyGuard}
            onClick={(event) =>
              action(event, () => {
                intent.current = {
                  kind: "start",
                  initiator: document.activeElement,
                };
                onStart();
              })
            }
            aria-describedby="call-notice"
          >
            <Phone size={20} aria-hidden="true" />
            {t("call.start")}
          </button>
        ) : (
          <>
            {live && (
              <button
                className="secondary"
                aria-pressed={call.muted}
                onKeyDown={keyGuard}
                onClick={(event) => action(event, call.toggleMute)}
              >
                {call.muted ? <MicOff size={18} /> : <Mic size={18} />}{" "}
                {t(call.muted ? "call.unmute" : "call.mute")}
              </button>
            )}
            <button
              ref={endButton}
              className="secondary"
              disabled={call.phase === "ending"}
              onKeyDown={keyGuard}
              onClick={(event) =>
                action(event, () => {
                  intent.current = {
                    kind: "end",
                    initiator: document.activeElement,
                  };
                  void call.end();
                })
              }
            >
              <PhoneOff size={18} aria-hidden="true" />
              {t("call.end")}
            </button>
          </>
        )}
      </div>
      {call.phase === "idle" ? (
        <p id="call-notice" className="muted">
          {t(configured ? "call.notice" : "call.unavailable")}
        </p>
      ) : (
        <p className="muted">{t("call.limit")}</p>
      )}
      {call.error && <p role="status">{t(`call.error.${call.error}`)}</p>}
      {call.phase === "idle" && !call.discovered && call.error && (
        <button
          className="secondary"
          onKeyDown={keyGuard}
          onClick={(event) => action(event, () => void call.check())}
        >
          {t("replyVoice.checkStatus")}
        </button>
      )}
      {call.phase === "uncertain" && (
        <div role="status">
          <p>{t("call.uncertainDetail")}</p>
          <button
            className="secondary"
            onKeyDown={keyGuard}
            onClick={(event) => action(event, () => void call.check())}
          >
            {t("replyVoice.checkStatus")}
          </button>
          {call.status?.endRequested && (
            <button
              className="secondary"
              onKeyDown={keyGuard}
              onClick={(event) => action(event, () => void call.end(true))}
            >
              {t("call.abandon")}
            </button>
          )}
        </div>
      )}
      {live && call.caption && (
        <p className="talk-caption" aria-label={t("call.captions")}>
          {call.caption}
        </p>
      )}
    </div>
  );
}
