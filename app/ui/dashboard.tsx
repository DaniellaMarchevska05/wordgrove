import {
  ArrowUpRight,
  BookOpen,
  Flame,
  Leaf,
  Sparkles,
  Sprout,
  Target,
  Check,
} from "lucide-react";
import Companion from "./companion";
import type { PanelProps } from "./types";
import { api } from "./types";
export default function Dashboard({ state, go, refresh, notify }: PanelProps) {
  const p = state.progress;
  async function seed() {
    try {
      const result = await api<{ added: number; duplicates: number }>(
        "demo",
        {},
      );
      await refresh();
      notify(`${result.added} demo words planted · English → Ukrainian`);
    } catch (e) {
      notify((e as Error).message);
    }
  }
  const quest = Math.min(p.today, 5);
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">
            <span className="dot" /> A LITTLE EVERY DAY
          </span>
          <h1>
            Good things
            <br />
            grow with practice<span>.</span>
          </h1>
          <p>
            A word today. A whole new world tomorrow.
            <br />
            Let’s give your vocabulary a little sunshine.
          </p>
          <button
            className="primary"
            onClick={() => go(p.due ? "Review" : "Import")}
          >
            {p.due
              ? `Water ${p.due} due word${p.due === 1 ? "" : "s"}`
              : "Plant your next words"}{" "}
            <ArrowUpRight size={18} />
          </button>
          <span className="quiet hero-note">
            {p.due
              ? "A small session. A lasting habit."
              : "Your garden grows at your own pace."}
          </span>
        </div>
        <div className="hero-art">
          <span className="speech-bubble">
            A little progress is still progress.
          </span>
          <Companion />
          <span className="art-caption">SPROUT IS ROOTING FOR YOU</span>
        </div>
      </section>
      <div className="stats-grid">
        <div className="stat">
          <span className="icon-box peach">
            <Flame size={21} />
          </span>
          <div>
            <strong>
              {p.streak} <small>day{p.streak === 1 ? "" : "s"}</small>
            </strong>
            <span>Practice streak</span>
          </div>
        </div>
        <div className="stat">
          <span className="icon-box sage">
            <BookOpen size={21} />
          </span>
          <div>
            <strong>{p.total}</strong>
            <span>Words planted</span>
          </div>
        </div>
        <div className="stat">
          <span className="icon-box lime">
            <Sparkles size={21} />
          </span>
          <div>
            <strong>
              {p.xp} <small>XP</small>
            </strong>
            <span>Little wins earned</span>
          </div>
        </div>
        <div className="stat">
          <span className="icon-box lavender">
            <Target size={21} />
          </span>
          <div>
            <strong>{p.reviews ? `${p.accuracy}%` : "—"}</strong>
            <span>Review accuracy</span>
          </div>
        </div>
      </div>
      <div className="section-heading">
        <div>
          <span className="eyebrow">MAKE ROOM TO GROW</span>
          <h2>Your daily little rituals</h2>
        </div>
        <span className="quiet">Small steps, strong roots.</span>
      </div>
      <div className="ritual-grid">
        <button className="ritual" onClick={() => go("Import")}>
          <span className="icon-box sage">
            <Sprout />
          </span>
          <ArrowUpRight className="card-arrow" size={20} />
          <h3>Plant new words</h3>
          <p>
            Turn a paragraph, photo or voice note into something worth
            remembering.
          </p>
          <span className="text-link">
            Add to your garden <span>→</span>
          </span>
        </button>
        <button className="ritual" onClick={() => go("Quiz")}>
          <span className="icon-box peach">
            <Target />
          </span>
          <ArrowUpRight className="card-arrow" size={20} />
          <h3>Take a little quiz</h3>
          <p>
            Meet your saved words again. See which ones are starting to take
            root.
          </p>
          <span className="text-link">
            Challenge yourself <span>→</span>
          </span>
        </button>
        <button className="ritual" onClick={() => go("Tutor")}>
          <span className="icon-box lime">
            <Sparkles />
          </span>
          <ArrowUpRight className="card-arrow" size={20} />
          <h3>Chat with Sprout</h3>
          <p>A patient practice buddy who knows the words you’re working on.</p>
          <span className="text-link">
            Let’s have a chat <span>→</span>
          </span>
        </button>
      </div>
      <div className="bottom-grid">
        <section className="card quest">
          <div className="row spread">
            <span className="eyebrow">TODAY’S QUEST</span>
            <span className="pill">{quest} / 5</span>
          </div>
          <h3>A little watering goes a long way</h3>
          <p>Review five words. Give your growing garden a good start.</p>
          <div className="progress-track">
            <span style={{ width: `${(quest / 5) * 100}%` }} />
          </div>
          <div className="row spread">
            <span className="quiet">
              {quest === 5
                ? "Quest complete. Lovely work!"
                : `${5 - quest} more words to go`}
            </span>
            {quest === 5 ? (
              <Check size={19} />
            ) : (
              <button className="text-link" onClick={() => go("Review")}>
                Keep growing →
              </button>
            )}
          </div>
        </section>
        <section className="card garden-card">
          <div className="row spread">
            <span className="eyebrow">YOUR GARDEN</span>
            <Leaf size={18} />
          </div>
          <h3>
            {p.xp >= 100
              ? "Taking root beautifully"
              : p.total
                ? "A lovely beginning"
                : "Every garden starts with a seed"}
          </h3>
          <p>
            {p.total
              ? `${p.mastered} words flourishing · ${p.total - p.mastered} still growing`
              : "No rush. Bring your own words or try a labeled sample."}
          </p>
          {!p.total ? (
            <button className="secondary" onClick={seed}>
              Try 6 demo words · EN → UK
            </button>
          ) : (
            <div
              className="garden-plants"
              aria-label={`${Math.min(8, Math.floor(p.xp / 20) + 1)} garden seedlings`}
            >
              {Array.from(
                { length: Math.min(8, Math.floor(p.xp / 20) + 1) },
                (_, i) => (
                  <Sprout key={i} size={28 + (i % 3) * 9} />
                ),
              )}
            </div>
          )}
          <span className="quiet">
            {!p.total
              ? "Switches to English → Ukrainian · no AI call"
              : "Growth reflects your saved words and practice events."}
          </span>
        </section>
      </div>
    </>
  );
}
