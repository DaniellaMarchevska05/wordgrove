"use client";

import { useEffect, useRef, useState } from "react";
import { Settings2, X } from "lucide-react";
import Importer from "./importer";
import Library from "./library";
import Practice from "./practice";
import LessonPanel from "./set-lesson-panel";
import TutorPanel from "./tutor-panel";
import Speaking from "./speaking";
import Settings from "./settings";
import ProgressPanel from "./progress";
import { api, type AppState, type Preferences, type Tab } from "./types";

const navigation = [
  { tab: "Review", label: "Practice" },
  { tab: "Library", label: "Words" },
  { tab: "Speaking", label: "Speak" },
  { tab: "Tutor", label: "Tutor" },
  { tab: "Garden", label: "Progress" },
] as const;

export default function Wordgrove() {
  const [state, setState] = useState<AppState | null>(null);
  const [tab, setTab] = useState<Tab>("Review");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  const pairUncertain = useRef(false);
  const syncInFlight = useRef(false);
  const [synchronizing, setSynchronizing] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  async function refresh() {
    if (pairUncertain.current) return;
    const request = ++generation.current;
    const next = await api<AppState>("state");
    if (request === generation.current) setState(next);
  }
  async function synchronizePair(confirmed = false) {
    if (syncInFlight.current) return;
    syncInFlight.current = true;
    setSyncBusy(true);
    try {
      ++generation.current;
      const next = await api<AppState>("state");
      setState(next);
      pairUncertain.current = false;
      setSynchronizing(false);
      setNotice(
        confirmed
          ? "Language preferences saved."
          : "Languages synchronized with your saved data.",
      );
    } catch {
      setSyncMessage(
        confirmed
          ? "Preferences saved. Your words could not synchronize yet."
          : "The saved language pair could not be confirmed yet.",
      );
    } finally {
      syncInFlight.current = false;
      setSyncBusy(false);
    }
  }
  async function changePreferences(pair: Preferences) {
    if (pairUncertain.current) return;
    pairUncertain.current = true;
    ++generation.current;
    setSynchronizing(true);
    setSyncBusy(true);
    setSyncMessage("Saving languages and synchronizing your words…");
    let confirmed = false;
    try {
      await api("preferences", pair);
      confirmed = true;
      setSyncMessage("Preferences saved. Synchronizing your words…");
    } catch {
      setSyncMessage("Checking which language pair is saved…");
    }
    await synchronizePair(confirmed);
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
  const props = state
    ? { state, refresh, notify: setNotice, go, changePreferences }
    : null;
  const practice = tab === "Review" || tab === "Quiz" || tab === "Lesson";
  return (
    <div className="silver-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="silver-header">
        <button
          className="silver-brand"
          disabled={synchronizing}
          onClick={() => go("Review")}
        >
          Wordgrove
        </button>
        <nav aria-label="Main navigation">
          {navigation.map(({ tab: destination, label }) => (
            <button
              key={destination}
              disabled={synchronizing}
              aria-current={
                tab === destination ||
                (destination === "Review" && practice) ||
                (destination === "Library" && tab === "Import")
                  ? "page"
                  : undefined
              }
              onClick={() => go(destination)}
            >
              {label}
            </button>
          ))}
        </nav>
        <button
          className="silver-settings"
          disabled={synchronizing}
          aria-label="Settings"
          aria-current={tab === "Settings" ? "page" : undefined}
          onClick={() => go("Settings")}
        >
          <Settings2 size={20} />
        </button>
      </header>
      <main id="main" className="silver-main" tabIndex={-1}>
        {synchronizing ? (
          <section className="silver-loading" aria-live="polite">
            <h1>Synchronizing languages</h1>
            <p>
              {syncMessage} Practice will be available as soon as the saved pair
              is confirmed.
            </p>
            <button
              className="silver-primary"
              disabled={syncBusy}
              onClick={() => void synchronizePair()}
            >
              {syncBusy ? "Synchronizing…" : "Retry synchronization"}
            </button>
          </section>
        ) : !state ? (
          <section className="silver-loading" aria-live="polite">
            <h1>
              {error ? "Could not load your words" : "Loading your words…"}
            </h1>
            {error && (
              <>
                <p role="alert">{error}</p>
                <button
                  className="silver-primary"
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
        ) : tab === "Lesson" ? (
          <LessonPanel
            key={`lesson:${state.preferences.learning}:${state.preferences.native}`}
            {...props!}
          />
        ) : practice ? (
          <Practice
            key={`${tab}:${state.preferences.learning}:${state.preferences.native}`}
            kind={tab === "Review" ? "review" : "quiz"}
            {...props!}
          />
        ) : tab === "Garden" ? (
          <ProgressPanel {...props!} />
        ) : (
          <div className="silver-existing">
            {tab === "Library" && <Library {...props!} />}
            {tab === "Import" && <Importer {...props!} />}
            {tab === "Tutor" && <TutorPanel {...props!} />}
            {tab === "Speaking" && <Speaking {...props!} />}
            {tab === "Settings" && <Settings {...props!} />}
          </div>
        )}
      </main>
      {notice && (
        <div className="silver-notice" role="status">
          <span>{notice}</span>
          <button aria-label="Dismiss message" onClick={() => setNotice("")}>
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  );
}
