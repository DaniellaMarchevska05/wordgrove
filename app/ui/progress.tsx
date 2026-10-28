"use client";
import type { PanelProps } from "./types";
import SkillProgress from "./skill-progress";
import Pippa from "./pippa";
import { ArrowRight } from "lucide-react";

export default function ProgressPanel(props: PanelProps) {
  const { progress, companion, preferences } = props.state;
  const weekAnswers = progress.activity.reduce(
    (total, day) => total + day.count,
    0,
  );
  const nextRecall = [
    { id: "embroidery", name: "Embroidered scarf", target: 1 },
    { id: "satchel", name: "Book satchel", target: 5 },
    { id: "ribbon", name: "Ribbon bonnet", target: 15 },
  ].find(
    (reward) =>
      !companion.available.includes(
        reward.id as "embroidery" | "satchel" | "ribbon",
      ),
  );
  const nextReward =
    nextRecall ??
    (!companion.available.includes("flower")
      ? { id: "flower", name: "Little daisy", target: 3 }
      : null);
  const rewardCount =
    nextReward?.id === "flower"
      ? companion.expressionDays
      : companion.established;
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
          {nextReward ? (
            <section
              className="next-reward"
              aria-labelledby="next-reward-title"
            >
              <img
                src={`/illustrations/pippa-pixel/${nextReward.id}.png`}
                width={96}
                height={96}
                alt=""
              />
              <div>
                <p className="reward-eyebrow">Pippa’s next outfit</p>
                <h2 id="next-reward-title">{nextReward.name}</h2>
                <p>
                  {Math.min(rewardCount, nextReward.target)} /{" "}
                  {nextReward.target}{" "}
                  {nextReward.id === "flower"
                    ? "expression days"
                    : "spaced-recall words"}
                </p>
                <progress
                  aria-label={`Progress toward ${nextReward.name}`}
                  value={Math.min(rewardCount, nextReward.target)}
                  max={nextReward.target}
                />
                <button
                  className="silver-link"
                  onClick={() =>
                    props.go(nextReward.id === "flower" ? "Speaking" : "Review")
                  }
                >
                  {nextReward.id === "flower"
                    ? "Practice a sentence"
                    : "Review due words"}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
              <p className="reward-explanation">
                {nextReward.id === "flower"
                  ? "Use a saved word in a sentence on three UTC dates."
                  : "Build recall over time with due typed reviews."}{" "}
                Earned outfits stay yours.
              </p>
            </section>
          ) : (
            <p className="reward-complete">
              All Pippa’s outfits are yours to keep.
            </p>
          )}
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
            <p>
              {weekAnswers} {weekAnswers === 1 ? "answer" : "answers"} saved
              this week.
            </p>
            <details className="progress-method">
              <summary>Daily activity</summary>
              <ol className="activity-list">
                {progress.activity.map((day) => (
                  <li key={day.date}>
                    <time dateTime={day.date}>
                      {new Date(`${day.date}T12:00:00Z`).toLocaleDateString(
                        [],
                        {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                          timeZone: "UTC",
                        },
                      )}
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
            </details>
          </section>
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
                [1, "Embroidered scarf", "embroidery"],
                [5, "Book satchel", "satchel"],
                [15, "Ribbon bonnet", "ribbon"],
              ].map(([n, name, id]) => (
                <li key={n}>
                  <strong>{name}</strong>
                  <span>
                    {companion.available.includes(
                      id as "embroidery" | "satchel" | "ribbon",
                    )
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
          <SkillProgress />
        </div>
        <Pippa {...props} />
      </div>
    </section>
  );
}
