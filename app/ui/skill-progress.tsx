"use client";
import { useEffect, useState } from "react";
import type { skillProgress } from "@/lib/lesson-store";
import { api } from "./types";
export default function SkillProgress() {
  const [rows, setRows] = useState<ReturnType<typeof skillProgress> | null>(
      null,
    ),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api<ReturnType<typeof skillProgress>>("skills")
      .then((v) => {
        if (active) setRows(v);
      })
      .catch(() => {
        if (active)
          setError("Lesson skill history could not load. Reload to try again.");
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <section className="progress-section">
      <h2>Lesson skills</h2>
      <p>
        Recognition, first retrieval and structural use are tracked separately
        from your review schedule. Reading, hints, sentence ordering and grammar
        practice do not count as independent recall. Lessons never earn
        spaced-recall outfits.
      </p>
      {error && <p role="status">{error}</p>}
      {rows?.length ? (
        <ul className="lesson-skill-list">
          {rows.map((r) => (
            <li key={`${r.word_id}:${r.generation}:${r.skill}`}>
              <b>{r.term}</b>
              <span>
                {r.skill === "use" ? "Use the word" : r.skill} · {r.successes}{" "}
                days practised · {r.failures} answers to revisit
              </span>
              <span>Next practice {new Date(r.due).toLocaleDateString()}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {rows
            ? "Start a lesson to build separate skill history."
            : "Loading lesson skills…"}
        </p>
      )}
      <p className="hint">
        At most one credited day per word and skill. Supported answers remain in
        lesson history. These observations are not a fluency or grammar mastery
        score.
      </p>
    </section>
  );
}
