"use client";
import { useI18n } from "./i18n/provider";

import type { PanelProps } from "./types";
import SkillProgress from "./skill-progress";
import Pippa from "./pippa";
import { ArrowRight } from "lucide-react";

export default function ProgressPanel(props: PanelProps) {
  const { t, present, date, number, language } = useI18n();

  const { progress, companion, preferences } = props.state;
  const weekAnswers = progress.activity.reduce(
    (total, day) => total + day.count,
    0,
  );
  const nextRecall = [
    { id: "embroidery", name: t("outfit.embroidery"), target: 1 },
    { id: "satchel", name: t("outfit.satchel"), target: 5 },
    { id: "ribbon", name: t("outfit.ribbon"), target: 15 },
  ].find(
    (reward) =>
      !companion.available.includes(
        reward.id as "embroidery" | "satchel" | "ribbon",
      ),
  );
  const nextReward = nextRecall;
  const rewardCount = companion.established;
  return (
    <section className="progress-page">
      <div className="page-heading">
        <h1>{t("nav.progress")}</h1>
        <p>
          {language(preferences.learning)} → {language(preferences.native)}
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
                <p className="reward-eyebrow">
                  {t("progress.pippaSNextOutfit")}
                </p>
                <h2 id="next-reward-title">{nextReward.name}</h2>
                <p>
                  {Math.min(rewardCount, nextReward.target)} /{" "}
                  {nextReward.target}
                  {t("progress.spacedRecallWords")}
                </p>
                <progress
                  aria-label={t("progress.progressToward", {
                    name: nextReward.name,
                  })}
                  value={Math.min(rewardCount, nextReward.target)}
                  max={nextReward.target}
                />
                <button
                  className="silver-link"
                  onClick={() => props.go("Review")}
                >
                  {t("progress.reviewDueWords")}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
              <p className="reward-explanation">
                {t("progress.buildRecallOverTimeWithDueTyped")}
              </p>
            </section>
          ) : (
            <p className="reward-complete">
              {t("progress.allSpacedRecallOutfitsAreYoursTo")}
            </p>
          )}
          <dl className="progress-summary">
            <div>
              <dt>{t("progress.savedWords")}</dt>
              <dd>{progress.total}</dd>
            </div>
            <div>
              <dt>{t("progress.readyToReview")}</dt>
              <dd>{progress.due}</dd>
            </div>
            <div>
              <dt>{t("progress.reviewsAndQuizAnswers")}</dt>
              <dd>{progress.reviews}</dd>
            </div>
            <div>
              <dt>{t("progress.correctAnswers")}</dt>
              <dd>
                {progress.reviews
                  ? t("progress.text", { accuracy: progress.accuracy })
                  : t("progress.noAnswersYet")}
              </dd>
            </div>
          </dl>
          <section className="progress-section">
            <h2>{t("progress.practiceThisWeek")}</h2>
            <p>{t("progress.weekCount", { count: weekAnswers })}</p>
            <details className="progress-method">
              <summary>{t("progress.dailyActivity")}</summary>
              <ol className="activity-list">
                {progress.activity.map((day) => (
                  <li key={day.date}>
                    <time dateTime={day.date}>
                      {date(`${day.date}T12:00:00Z`, {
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
                      {t("progress.answerCount", { count: day.count })}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="hint">
                {t("progress.savedPracticeEventsUsingUtcDatesMissed")}
              </p>
            </details>
          </section>
          <section className="progress-section">
            <h2>{t("progress.spacedRecall")}</h2>
            <p>
              <strong>
                {t("progress.milestoneCount", { count: companion.established })}
              </strong>{" "}
              {t("progress.thisRecordsRecallOverTimeNotFluency")}
            </p>
            <ul className="milestone-list">
              {[
                [1, t("outfit.embroidery"), "embroidery"],
                [5, t("outfit.satchel"), "satchel"],
                [15, t("outfit.ribbon"), "ribbon"],
              ].map(([n, name, id]) => (
                <li key={n}>
                  <strong>{name}</strong>
                  <span>
                    {companion.available.includes(
                      id as "embroidery" | "satchel" | "ribbon",
                    )
                      ? t("progress.earnedYoursToKeep")
                      : t("progress.words", {
                          value1: Math.min(companion.established, Number(n)),
                          n: n,
                        })}
                  </span>
                </li>
              ))}
            </ul>
            <details className="progress-method">
              <summary>{t("progress.howSpacedRecallOutfitsAreEarned")}</summary>{" "}
              <p>{t("progress.aWordQualifiesAfterThreeCorrectTyped")}</p>
              <p className="hint">
                {t("progress.quizzesImportedWordsXpAndIntervalLength")}
              </p>
            </details>
            {companion.milestones.length > 0 && (
              <details>
                <summary>{t("progress.wordsThatEarnedAMilestone")}</summary>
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
          {companion.expressionDays > 0 && (
            <section className="progress-section">
              <h2>{t("progress.pastSentencePractice")}</h2>
              <p>
                {t("progress.expressionCount", {
                  count: companion.expressionDays,
                })}
              </p>
            </section>
          )}
          <SkillProgress />
        </div>
        <Pippa {...props} />
      </div>
    </section>
  );
}
