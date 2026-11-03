"use client";
import { message, type MessageValue } from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

import { useProfileApi } from "./profile-context";
import { useEffect, useRef, useState } from "react";
import type { skillProgress } from "@/lib/lesson-store";
import {} from "./types";
type Rows = ReturnType<typeof skillProgress>;
export default function SkillProgress() {
  const { t, present, date, number } = useI18n();

  const api = useProfileApi();
  const [rows, setRows] = useState<Rows | null>(null),
    [error, setError] = useState<MessageValue>(""),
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
        setError(message("skills.lessonSkillHistoryCouldNotLoadYour"));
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
  if (!loading && !error && rows?.length === 0) return null;
  return (
    <section className="progress-section">
      <h2>{t("skills.lessonSkills")}</h2>

      {loading ? (
        <p role="status">{t("skills.loadingLessonSkills")}</p>
      ) : error ? (
        <div>
          <p role="status">{present(error)}</p>
          <button className="silver-secondary" onClick={() => void load()}>
            {t("skills.retryLessonSkills")}
          </button>
        </div>
      ) : rows?.length ? (
        <details className="progress-method">
          <summary>{t("skills.viewLessonSkillHistory")}</summary>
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
                            ? t("skills.sentenceUse")
                            : r.skill === "recall"
                              ? t("skills.recall")
                              : t("skills.recognition")}
                        </strong>{" "}
                        · {t("skills.practiceCount", { count: r.successes })}
                        {r.failures
                          ? " · " +
                            t("skills.mistakeCount", { count: r.failures })
                          : ""}
                      </span>
                      <span>{t("skills.nextDate", { date: date(r.due) })}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p>{t("skills.noIndividualWordLessonHistoryYet")}</p>
      )}
      <details className="progress-method">
        <summary>{t("skills.howLessonSkillObservationsWork")}</summary>
        <p>{t("skills.readingHintsSentenceOrderingAndGrammarExercises")}</p>
      </details>
    </section>
  );
}
