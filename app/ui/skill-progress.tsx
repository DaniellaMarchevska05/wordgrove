"use client";
import { useProfileApi } from "./profile-context";
import { useEffect, useRef, useState } from "react";
import type { skillProgress } from "@/lib/lesson-store";
import {} from "./types";
type Rows = ReturnType<typeof skillProgress>;
export default function SkillProgress() {
  const api = useProfileApi();
  const [rows, setRows] = useState<Rows | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const generation = useRef(0),
    inFlight = useRef(false);
  async function load() {
    if (inFlight.current) return;
    inFlight.current = true;
    const request = ++generation.current;
    setLoading(true);
    setError("");
    try {
      const result = await api<Rows>("skills");
      if (request === generation.current) setRows(result);
    } catch {
      if (request === generation.current)
        setError(
          "Lesson skill history could not load. Your saved practice is safe.",
        );
    } finally {
      if (request === generation.current) setLoading(false);
      inFlight.current = false;
    }
  }
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
      inFlight.current = false;
    };
  }, []);
  const grouped = new Map<string, { term: string; skills: Rows }>();
  for (const r of rows ?? []) {
    const key = `${r.word_id}:${r.generation}`;
    const group = grouped.get(key) ?? { term: r.term, skills: [] };
    group.skills.push(r);
    grouped.set(key, group);
  }
  return (
    <section className="progress-section">
      <h2>Lesson skills</h2>
      <p className="hint">
        Separate observations from earlier individual-word lessons. Whole-set
        exercises are supported practice; due recall stays in Review.
      </p>
      {loading ? (
        <p role="status">Loading lesson skills…</p>
      ) : error ? (
        <div>
          <p role="status">{error}</p>
          <button className="silver-secondary" onClick={() => void load()}>
            Retry lesson skills
          </button>
        </div>
      ) : rows?.length ? (
        <ul className="lesson-skill-groups">
          {[...grouped.entries()].map(([key, group]) => (
            <li key={key}>
              <h3>{group.term}</h3>
              <ul>
                {group.skills.map((r) => (
                  <li key={r.skill}>
                    <span>
                      <strong>
                        {r.skill === "use"
                          ? "Sentence use"
                          : r.skill === "recall"
                            ? "Recall"
                            : "Recognition"}
                      </strong>{" "}
                      · {r.successes} practice{" "}
                      {r.successes === 1 ? "day" : "days"}
                      {r.failures
                        ? ` · ${r.failures} earlier ${r.failures === 1 ? "mistake" : "mistakes"}`
                        : ""}
                    </span>
                    <span>Next {new Date(r.due).toLocaleDateString()}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          No independent skill observations yet. Supported set practice remains
          saved in your lessons.
        </p>
      )}
      <details className="progress-method">
        <summary>How lesson skill observations work</summary>
        <p>
          Reading, hints, sentence ordering and grammar exercises do not count
          as independent recall. At most one practice day is recorded per word
          and skill. These observations are not a fluency or grammar score and
          never earn spaced-recall outfits.
        </p>
      </details>
    </section>
  );
}
