"use client";
import { message, type MessageValue } from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

import { useEffect, useRef, useState } from "react";
import { useProfileApi } from "./profile-context";
import type { coachingHistory } from "@/lib/audio-coaching";
type History = ReturnType<typeof coachingHistory>;

export default function RecordingHistory() {
  const { t, present, date, number } = useI18n();

  const api = useProfileApi();
  const [history, setHistory] = useState<History>([]);
  const [reading, setReading] = useState(true);
  const [error, setError] = useState<MessageValue>("");
  const mounted = useRef(false),
    epoch = useRef(0),
    busy = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const focus = useRef<{ epoch: number; initiator: HTMLButtonElement } | null>(
    null,
  );
  const held = useRef(new Set<string>());
  function merge(rows: History) {
    setHistory((previous) => {
      const merged = new Map(rows.map((row) => [row.id, row]));
      for (const row of previous)
        if (row.result && !merged.get(row.id)?.result) merged.set(row.id, row);
      return [...merged.values()].sort((a, b) => b.created - a.created);
    });
  }
  useEffect(() => {
    mounted.current = true;
    const current = ++epoch.current;
    api<History>("coaching")
      .then((rows) => {
        if (mounted.current && epoch.current === current) merge(rows);
      })
      .catch(() => {
        if (mounted.current && epoch.current === current)
          setError(message("recordings.couldNotLoadSavedFeedbackReadStatus"));
      })
      .finally(() => {
        if (mounted.current && epoch.current === current) setReading(false);
      });
    const release = (event: KeyboardEvent) => held.current.delete(event.key);
    const clear = () => held.current.clear();
    const depart = (event: Event) => {
      if (event.target !== button.current) focus.current = null;
    };
    window.addEventListener("pointerdown", depart, true);
    window.addEventListener("focusin", depart, true);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", clear);
    return () => {
      mounted.current = false;
      focus.current = null;
      ++epoch.current;
      window.removeEventListener("pointerdown", depart, true);
      window.removeEventListener("focusin", depart, true);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", clear);
    };
  }, [api]);
  useEffect(() => {
    if (reading || !focus.current) return;
    const intent = focus.current;
    focus.current = null;
    if (
      intent.epoch === epoch.current &&
      intent.initiator === button.current &&
      mounted.current &&
      (document.activeElement === document.body ||
        document.activeElement === button.current)
    )
      button.current?.focus();
  }, [reading]);
  async function read() {
    if (busy.current) return;
    busy.current = true;
    const current = ++epoch.current;
    focus.current =
      document.activeElement === button.current && button.current
        ? { epoch: current, initiator: button.current }
        : null;
    setReading(true);
    setError("");
    try {
      const rows = await api<History>("coaching-status", {});
      if (mounted.current && current === epoch.current) merge(rows);
    } catch {
      if (mounted.current && current === epoch.current)
        setError(message("recordings.couldNotReadSavedStatusNoRecording"));
    } finally {
      if (mounted.current && current === epoch.current) {
        busy.current = false;
        setReading(false);
      }
    }
  }
  if (!reading && !error && history.length === 0) return null;
  return (
    <details className="progress-section settings-details audio-coach">
      <summary>{t("recordings.pastRecordingFeedback")}</summary>
      <p>{t("recordings.savedModelAdviceFromEarlierRecordingsNo")}</p>
      {reading && <p role="status">{t("recordings.readingSavedFeedback")}</p>}
      {error && <p role="alert">{present(error)}</p>}
      <button
        ref={button}
        className="silver-link"
        disabled={reading}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          if (event.repeat || held.current.has(event.key))
            event.preventDefault();
          held.current.add(event.key);
        }}
        onClick={(event) => {
          if (event.detail <= 1) void read();
        }}
      >
        {t("recordings.readSavedFeedbackStatusNoResend")}
      </button>
      {!reading && !error && !history.length && (
        <p>{t("recordings.noSavedRecordingFeedback")}</p>
      )}
      {history.map((job) => (
        <details key={job.id} open={job.state === "succeeded"}>
          <summary>
            {job.state === "succeeded"
              ? t("recordings.modelCoaching")
              : job.state === "unknown"
                ? t("recordings.outcomeUnknownNotResent")
                : job.state === "reserved"
                  ? t("recordings.reserved")
                  : job.state === "dispatched"
                    ? t("recordings.dispatched")
                    : job.state === "failed"
                      ? t("recordings.failed")
                      : t("recordings.unavailable")}{" "}
            · {date(job.created, { dateStyle: "medium", timeStyle: "short" })}
          </summary>
          {job.result && (
            <>
              <p>
                {t("recordings.prompt")}
                {job.result.prompt}
              </p>
              <p className="lesson-reading">{job.result.text}</p>
            </>
          )}
        </details>
      ))}
    </details>
  );
}
