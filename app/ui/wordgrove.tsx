"use client";
import { useEffect, useState } from "react";
import {
  BookOpen,
  ChevronRight,
  House,
  Leaf,
  MessageCircle,
  Mic,
  Plus,
  Settings2,
  ShieldCheck,
  Sparkles,
  Sprout,
  Target,
  X,
} from "lucide-react";
import Dashboard from "./dashboard";
import Importer from "./importer";
import Library from "./library";
import Practice from "./practice";
import TutorPanel from "./tutor-panel";
import Speaking from "./speaking";
import Settings from "./settings";
import { api, type AppState, type Tab } from "./types";
const navigation = [
  { tab: "Garden", icon: House },
  { tab: "Library", icon: BookOpen },
  { tab: "Import", icon: Plus },
  { tab: "Review", icon: Sprout },
  { tab: "Quiz", icon: Target },
  { tab: "Tutor", icon: MessageCircle },
  { tab: "Speaking", icon: Mic },
] as const;
export default function Wordgrove() {
  const [state, setState] = useState<AppState | null>(null);
  const [tab, setTab] = useState<Tab>("Garden");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function refresh() {
    setState(await api<AppState>("state"));
  }
  useEffect(() => {
    void refresh().catch((e) => setError((e as Error).message));
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6500);
    return () => clearTimeout(timer);
  }, [notice]);
  function go(next: Tab) {
    setTab(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const props = state ? { state, refresh, notify: setNotice, go } : null;
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="Wordgrove home">
          <span className="brand-icon">
            <Sprout size={28} />
          </span>
          wordgrove<span className="brand-period">.</span>
        </a>
        <span className="brand-subtitle">
          A LITTLE PRACTICE. A GROWING WORLD.
        </span>
        <nav aria-label="Main navigation">
          {navigation.map(({ tab: label, icon: Icon }) => (
            <button
              key={label}
              aria-current={tab === label ? "page" : undefined}
              onClick={() => go(label)}
            >
              <Icon size={20} />
              <span>
                {label === "Garden"
                  ? "My garden"
                  : label === "Import"
                    ? "Plant words"
                    : label === "Review"
                      ? "Daily review"
                      : label === "Tutor"
                        ? "AI tutor"
                        : label}
              </span>
              {label === "Review" && Boolean(state?.progress.due) && (
                <span className="nav-count">{state?.progress.due}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-quote">
            <Leaf size={20} />
            <p>
              “Little by little,
              <br />a little becomes a lot.”
            </p>
            <span>KEEP GROWING AT YOUR OWN PACE</span>
          </div>
          <button
            className={tab === "Settings" ? "active" : ""}
            onClick={() => go("Settings")}
          >
            <Settings2 size={19} /> Preferences
          </button>
          <div className="local-footer">
            <span className="avatar">Y</span>
            <div>
              <strong>Your little space</strong>
              <span>Single learner · local first</span>
            </div>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            My space <ChevronRight size={14} />
            <strong>{tab === "Garden" ? "My garden" : tab}</strong>
          </div>
          <div className="topbar-right">
            <span className="local-badge">
              <ShieldCheck size={14} /> Local & private
            </span>
            <button className="language-badge" onClick={() => go("Settings")}>
              {state?.preferences.learning || "English"} <span>→</span>{" "}
              {state?.preferences.native || "Ukrainian"}
            </button>
            <span className="avatar small-avatar">Y</span>
          </div>
        </header>
        <main id="main" tabIndex={-1}>
          {!state ? (
            <section className="card empty">
              <Sprout size={40} />
              <h1>
                {error
                  ? "Your garden needs a moment."
                  : "Getting your garden ready…"}
              </h1>
              {error && (
                <>
                  <p className="error" role="alert">
                    {error}
                  </p>
                  <button
                    className="primary"
                    onClick={() =>
                      void refresh()
                        .then(() => setError(""))
                        .catch((e) => setError((e as Error).message))
                    }
                  >
                    Try again
                  </button>
                </>
              )}
            </section>
          ) : (
            <>
              {tab === "Garden" && <Dashboard {...props!} />}
              {tab === "Library" && <Library {...props!} />}
              {tab === "Import" && <Importer {...props!} />}
              {(tab === "Review" || tab === "Quiz") && (
                <Practice
                  key={tab}
                  kind={tab === "Review" ? "review" : "quiz"}
                  {...props!}
                />
              )}
              {tab === "Tutor" && <TutorPanel {...props!} />}
              {tab === "Speaking" && <Speaking {...props!} />}
              {tab === "Settings" && <Settings {...props!} />}
            </>
          )}
          <footer className="page-footer">
            <Sprout size={15} /> Made for small steps and curious minds.
            <span>WORDGROVE · YOUR WORDS, TAKING ROOT</span>
          </footer>
        </main>
      </div>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        {navigation.map(({ tab: label, icon: Icon }) => (
          <button
            key={label}
            aria-current={tab === label ? "page" : undefined}
            onClick={() => go(label)}
          >
            <Icon size={20} />
            <span>
              {label === "Garden"
                ? "Garden"
                : label === "Import"
                  ? "Plant"
                  : label}
            </span>
          </button>
        ))}
      </nav>
      {notice && (
        <div className="toast" role="status">
          <Sparkles size={18} />
          <span>{notice}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setNotice("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
