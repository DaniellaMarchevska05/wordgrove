"use client";
import { useEffect, useRef, useState } from "react";
import { useProfileApi } from "./profile-context";
import type { coachingHistory } from "@/lib/audio-coaching";
type History = ReturnType<typeof coachingHistory>;

export default function RecordingHistory() {
  const api = useProfileApi();
  const [history, setHistory] = useState<History>([]);
  const [reading, setReading] = useState(true);
  const [error, setError] = useState("");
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
          setError("Could not load saved feedback. Read status to try again.");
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
        setError("Could not read saved status. No recording was resent.");
    } finally {
      if (mounted.current && current === epoch.current) {
        busy.current = false;
        setReading(false);
      }
    }
  }
  return (
    <details className="progress-section settings-details audio-coach">
      <summary>Past recording feedback</summary>
      <p>
        Saved model advice from earlier recordings. No new recordings are sent
        here.
      </p>
      {reading && <p role="status">Reading saved feedback…</p>}
      {error && <p role="alert">{error}</p>}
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
        Read saved feedback/status · no resend
      </button>
      {!reading && !error && !history.length && (
        <p>No saved recording feedback.</p>
      )}
      {history.map((job) => (
        <details key={job.id} open={job.state === "succeeded"}>
          <summary>
            {job.state === "succeeded"
              ? "Model coaching"
              : job.state === "unknown"
                ? "Outcome unknown · not resent"
                : job.state}{" "}
            · {new Date(job.created).toLocaleString()}
          </summary>
          {job.result && (
            <>
              <p>Prompt: {job.result.prompt}</p>
              <p className="lesson-reading">{job.result.text}</p>
            </>
          )}
        </details>
      ))}
    </details>
  );
}
