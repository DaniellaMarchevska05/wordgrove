"use client";
import type { PanelProps } from "./types";
import SkillProgress from "./skill-progress";
import Pippa from "./pippa";

export default function ProgressPanel(props: PanelProps) {
  const { progress, companion, preferences } = props.state;
  return (
    <section className="progress-page">
      <div className="page-heading">
        <h1>Progress</h1>
        <p>
          {preferences.learning} → {preferences.native}
        </p>
      </div>
      <div className="progress-layout">
        <div>
          <dl className="progress-summary">
            <div>
              <dt>Saved words</dt>
              <dd>{progress.total}</dd>
            </div>
            <div>
              <dt>Ready to review</dt>
              <dd>{progress.due}</dd>
            </div>
            <div>
              <dt>Reviews and quiz answers</dt>
              <dd>{progress.reviews}</dd>
            </div>
            <div>
              <dt>Correct answers</dt>
              <dd>
                {progress.reviews ? `${progress.accuracy}%` : "No answers yet"}
              </dd>
            </div>
          </dl>
          <section className="progress-section">
            <h2>Practice this week</h2>
            <ol className="activity-list">
              {progress.activity.map((day) => (
                <li key={day.date}>
                  <time dateTime={day.date}>
                    {new Date(`${day.date}T12:00:00Z`).toLocaleDateString([], {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      timeZone: "UTC",
                    })}
                  </time>
                  <span className="activity-track" aria-hidden="true">
                    <span
                      style={{
                        width: `${Math.min(100, (day.count / Math.max(1, ...progress.activity.map((d) => d.count))) * 100)}%`,
                      }}
                    />
                  </span>
                  <span>
                    {day.count} {day.count === 1 ? "answer" : "answers"}
                  </span>
                </li>
              ))}
            </ol>
            <p className="hint">
              Saved practice events, using UTC dates. Missed days never remove
              an outfit.
            </p>
          </section>
          <SkillProgress />
          <section className="progress-section">
            <h2>Spaced recall</h2>
            <p>
              <strong>
                {companion.established}{" "}
                {companion.established === 1 ? "word has" : "words have"}{" "}
                reached this milestone.
              </strong>{" "}
              This records recall over time, not fluency.
            </p>
            <ul className="milestone-list">
              {[
                [1, "Embroidered scarf"],
                [5, "Book satchel"],
                [15, "Ribbon bonnet"],
              ].map(([n, name]) => (
                <li key={n}>
                  <strong>{name}</strong>
                  <span>
                    {companion.established >= Number(n)
                      ? "Earned · yours to keep"
                      : `${Math.min(companion.established, Number(n))} / ${n} words`}
                  </span>
                </li>
              ))}
            </ul>
            <details className="progress-method">
              <summary>How spaced-recall outfits are earned</summary>{" "}
              <p>
                A word qualifies after three correct typed reviews on three
                different UTC dates, spanning at least seven days. Each review
                must be due. An incorrect answer or “Again” starts that word’s
                unearned count over.
              </p>
              <p className="hint">
                Quizzes, imported words, XP and interval length do not earn
                these outfits. Meaning edits start fresh; an already earned word
                can never be counted twice. Evidence starts with this version.
              </p>
            </details>
            {companion.milestones.length > 0 && (
              <details>
                <summary>Words that earned a milestone</summary>
                <ul className="earned-words">
                  {companion.milestones.map((w, i) => (
                    <li key={`${w.earned_at}:${i}`}>
                      <strong>{w.term}</strong>
                      <span>{w.translation}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
          <section className="progress-section">
            <h2>Expression practice</h2>
            <p>
              <strong>
                {companion.expressionDays}{" "}
                {companion.expressionDays === 1 ? "day" : "days"} recorded.
              </strong>{" "}
              Use a saved word in a sentence on three UTC dates to earn Pippa’s
              little daisy.
            </p>
            <details className="progress-method">
              <summary>What expression practice records</summary>{" "}
              <p className="hint">
                Typing and browser transcripts count equally, at most once per
                day. This checks text inclusion, not grammar, pronunciation or
                verified speech. It never earns spaced-recall words or changes
                review dates.
              </p>
            </details>
          </section>
        </div>
        <Pippa {...props} />
      </div>
    </section>
  );
}
