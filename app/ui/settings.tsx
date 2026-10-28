"use client";
import { useState } from "react";
import { Check, LockKeyhole } from "lucide-react";
import { cefrLevels, type LearningLevel } from "@/lib/learning-level";
import { languages } from "@/lib/validation";
import { type PanelProps } from "./types";
import { MeaningSuggestionsSetting } from "./meaning-preferences";
import RecordingHistory from "./recording-history";
import { dictationPrivacy } from "./word-dictation";
export default function Settings({
  state,
  changePreferences,
  changeLevel,
}: PanelProps) {
  const [level, setLevel] = useState<LearningLevel | "">(
    state.profile?.level ?? "",
  );
  const [levelBusy, setLevelBusy] = useState(false),
    [levelError, setLevelError] = useState("");
  async function saveLevel() {
    if (levelBusy || !changeLevel) return;
    setLevelBusy(true);
    setLevelError("");
    try {
      await changeLevel(level || null);
    } catch (e) {
      setLevelError((e as Error).message);
    } finally {
      setLevelBusy(false);
    }
  }
  const [pair, setPair] = useState(state.preferences);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      await changePreferences(pair);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const inputTokens = state.usage.reduce((n, u) => n + u.input_tokens, 0),
    outputTokens = state.usage.reduce((n, u) => n + u.output_tokens, 0);
  return (
    <>
      <div className="page-heading">
        <h1>Settings</h1>
        <p>Languages, privacy and local AI usage.</p>
      </div>
      <MeaningSuggestionsSetting />
      <RecordingHistory key={state.profile.id} />
      <section className="card">
        <h2>Your languages</h2>
        <div className="form-grid">
          <label>
            I’m learning
            <select
              value={pair.learning}
              onChange={(e) =>
                setPair({
                  ...pair,
                  learning: e.target.value as typeof pair.learning,
                })
              }
            >
              {languages.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          <label>
            Meanings in
            <select
              value={pair.native}
              onChange={(e) =>
                setPair({
                  ...pair,
                  native: e.target.value as typeof pair.native,
                })
              }
            >
              {languages.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="hint">
          Your words and progress follow these languages. Other collections stay
          saved.
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy} onClick={save}>
          <Check size={17} />
          {busy ? "Saving…" : "Save preferences"}
        </button>
      </section>
      <section className="card">
        <h2>Your level in {state.preferences.learning}</h2>
        <label>
          Self-assessed level
          <select
            value={level}
            disabled={levelBusy}
            onChange={(e) => setLevel(e.target.value as LearningLevel | "")}
          >
            <option value="">Not set</option>
            {cefrLevels.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <p className="hint">
          New AI examples and practice are aimed at this level. Existing saved
          examples and lessons stay unchanged. This is your preference, not a
          test result.
        </p>
        {levelError && <p role="alert">{levelError}</p>}
        <button
          className="primary"
          disabled={levelBusy || level === (state.profile?.level ?? "")}
          onClick={() => void saveLevel()}
        >
          {levelBusy ? "Saving…" : "Save level"}
        </button>
      </section>
      <section className="card privacy-card">
        <span className="icon-box sage">
          <LockKeyhole />
        </span>
        <h2>Local data & live AI</h2>
        <p>Your words and progress stay on this device.</p>
        <p>
          <strong>
            {state.liveConfigured
              ? "Server API key configured"
              : "No API key configured"}
          </strong>{" "}
          · Manual entry, review, quizzes and labeled demos are free and local.
          Live extraction, uploaded media and live tutor messages go to OpenAI
          and incur API charges.
        </p>
        <p className="hint">{dictationPrivacy}</p>
        <details className="settings-details">
          <summary>Server setup and data storage</summary>
          <p className="hint">
            Single-user app at 127.0.0.1. Vocabulary, schedules, XP and Tutor
            conversations are stored in local SQLite files.
          </p>
          <p className="hint">
            Set OPENAI_API_KEY in .env.local on the server to enable live AI.
            The key is never sent to the browser. Optional Langfuse exports
            operational metadata only. Local conversation/source content is
            private data; protect your device and backups.
          </p>
        </details>
      </section>
      <section className="card">
        <div className="section-heading">
          <div>
            <h2>Recent AI usage · all profiles</h2>
          </div>
          <span className="pill">Last 50 calls</span>
        </div>
        <p>
          {inputTokens.toLocaleString()} input tokens ·{" "}
          {outputTokens.toLocaleString()} output tokens · no estimated price
        </p>
        <details className="settings-details">
          <summary>View call history</summary>
          {state.usage.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Operation / model</th>
                    <th>Tokens in / out</th>
                    <th>Latency</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {state.usage.map((u) => (
                    <tr key={u.id}>
                      <td>
                        {u.operation}
                        <small className="block quiet">{u.model}</small>
                      </td>
                      <td>
                        {u.operation === "tutor-voice" &&
                        u.model === "gpt-4o-mini-tts"
                          ? "Unavailable · audio"
                          : `${u.input_tokens} / ${u.output_tokens}`}
                      </td>
                      <td>{u.latency} ms</td>
                      <td>{u.success ? "Complete" : "Failed"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty compact">
              <p>
                No paid API calls recorded. Demo practice never calls a model.
              </p>
            </div>
          )}
          <p className="hint">
            Usage is local operational history, not a billing statement. Failed
            calls may have provider charges. Audio generation and transcription
            costs are not fully represented by token counters. Unavailable audio
            token usage is unknown, not zero cost.
          </p>
        </details>
      </section>
    </>
  );
}
