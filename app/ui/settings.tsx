"use client";
import { useState } from "react";
import { Check, LockKeyhole } from "lucide-react";
import { languages } from "@/lib/validation";
import { api, type PanelProps } from "./types";
export default function Settings({ state, refresh, notify }: PanelProps) {
  const [pair, setPair] = useState(state.preferences);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      await api("preferences", pair);
      await refresh();
      notify("Language preferences saved.");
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
        <span className="eyebrow">YOUR GARDEN, YOUR WAY</span>
        <h1>
          A few little preferences<span>.</span>
        </h1>
        <p>Made for one learner, on one device. Everything starts here.</p>
      </div>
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
            Translate into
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
          Library, due words and progress follow this pair. Other language
          collections stay saved. Sample fixtures support English → Ukrainian.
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
      <section className="card privacy-card">
        <span className="icon-box sage">
          <LockKeyhole />
        </span>
        <h2>Local roots. Clear boundaries.</h2>
        <p>
          Vocabulary, schedules, XP and tutor conversations are stored in local
          SQLite files. This is a single-user app bound to 127.0.0.1, with no
          accounts or public deployment support.
        </p>
        <p>
          <strong>
            {state.liveConfigured
              ? "Server API key configured"
              : "No API key configured"}
          </strong>{" "}
          · Manual entry, review, quizzes and labeled demos are free and local.
          Live extraction, uploaded media and live tutor messages go to OpenAI
          and incur API charges. Browser speech may use your browser’s provider.
        </p>
        <p className="hint">
          Set OPENAI_API_KEY in .env.local on the server to enable live AI. The
          key is never sent to the browser. Optional Langfuse exports
          operational metadata only. Local conversation/source content is
          private data; protect your device and backups.
        </p>
      </section>
      <section className="card">
        <div className="section-heading">
          <div>
            <span className="eyebrow">TRANSPARENT BY DEFAULT</span>
            <h2>Recent AI usage</h2>
          </div>
          <span className="pill">Last 50 calls</span>
        </div>
        <p>
          {inputTokens.toLocaleString()} input tokens ·{" "}
          {outputTokens.toLocaleString()} output tokens · no estimated price
        </p>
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
                      {u.input_tokens} / {u.output_tokens}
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
          calls may have provider charges. Transcription duration billing is not
          represented by token counters.
        </p>
      </section>
    </>
  );
}
