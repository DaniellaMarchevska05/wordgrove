"use client";
import type { LearningLevel } from "@/lib/learning-level";

import { useEffect, useRef, useState } from "react";
import {
  Settings2,
  X,
  BookOpen,
  LibraryBig,
  Mic,
  MessagesSquare,
  ChartNoAxesColumn,
} from "lucide-react";
import Importer from "./importer";
import Library from "./vocabulary-sets";
import Practice from "./practice";
import LessonPanel from "./set-lesson-panel";
import TutorPanel from "./tutor-panel";
import Speaking from "./speaking";
import Settings from "./settings";
import ProgressPanel from "./progress";
import ProfileSwitcher, { type JourneyResult } from "./profile-switcher";
import { ProfileContext } from "./profile-context";
import { api, type AppState, type Preferences, type Tab } from "./types";

const navigation = [
  { tab: "Review", label: "Practice", icon: BookOpen },
  { tab: "Library", label: "Words", icon: LibraryBig },
  { tab: "Tutor", label: "Talk", icon: MessagesSquare },
  { tab: "Garden", label: "Progress", icon: ChartNoAxesColumn },
] as const;

export default function Wordgrove() {
  const [state, setState] = useState<AppState | null>(null);
  const [tab, setTab] = useState<Tab>("Review");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  const pairUncertain = useRef(false);
  const broadcastPending = useRef(false),
    resyncRequested = useRef(false);
  const selectionIntent = useRef<{
    id?: string;
    pair?: Preferences;
    label: string;
    route: string;
    level?: LearningLevel | null;
  } | null>(null);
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
  async function synchronizePair(confirmed = false): Promise<JourneyResult> {
    if (syncInFlight.current) {
      resyncRequested.current = true;
      return "unknown";
    }
    syncInFlight.current = true;
    setSyncBusy(true);
    try {
      ++generation.current;
      let next: AppState;
      do {
        resyncRequested.current = false;
        next = await api<AppState>("state");
      } while (resyncRequested.current);
      setState(next);
      if (broadcastPending.current) {
        broadcastPending.current = false;
        try {
          localStorage.setItem(
            "wordgrove-profile-change",
            JSON.stringify({
              id: next.profile?.id,
              nonce: crypto.randomUUID(),
            }),
          );
        } catch {}
      }
      pairUncertain.current = false;
      setSynchronizing(false);
      const intent = selectionIntent.current;
      selectionIntent.current = null;
      const matches =
        !intent ||
        ((intent.id
          ? next.profile?.id === intent.id
          : next.preferences.learning === intent.pair?.learning &&
            next.preferences.native === intent.pair?.native) &&
          (intent?.level === undefined ||
            next.profile?.level === intent.level));
      if (!matches) {
        setNotice(
          intent?.route === "profile-level"
            ? `Level not saved for ${intent.label}. Current level: ${next.profile?.level ?? "Not set"}.`
            : `The requested ${intent!.label} profile was not opened. Active: ${next.preferences.learning} · meanings in ${next.preferences.native}.`,
        );
        return "not-opened";
      }
      setNotice(
        intent?.route === "profile-level"
          ? `${next.profile?.level ?? "Not set"} level saved.`
          : confirmed
            ? "Language preferences saved."
            : "Languages synchronized with your saved data.",
      );
      return "opened";
    } catch {
      setSyncMessage(
        selectionIntent.current?.route === "profile-level"
          ? confirmed
            ? "Level saved. Synchronization is still needed."
            : "The saved level could not be confirmed yet."
          : confirmed
            ? "Preferences saved. Your words could not synchronize yet."
            : "The saved language pair could not be confirmed yet.",
      );
      return "unknown";
    } finally {
      syncInFlight.current = false;
      setSyncBusy(false);
    }
  }
  async function changeJourney(
    route: string,
    body: unknown,
  ): Promise<JourneyResult> {
    if (pairUncertain.current) return "unknown";
    const input = body as Preferences & {
      id?: string;
      level?: LearningLevel | null;
    };
    const levelChange = route === "profile-level";
    const target = levelChange
      ? state?.profile
      : input.id
        ? state?.profiles?.find((p) => p.id === input.id)
        : input;
    selectionIntent.current = {
      id: levelChange ? state?.profile?.id : input.id,
      pair: input.id || levelChange ? undefined : input,
      ...(levelChange ? { level: input.level } : {}),
      label: target
        ? `${target.learning} · meanings in ${target.native}`
        : "selected",
      route,
    };
    pairUncertain.current = true;
    broadcastPending.current = true;
    ++generation.current;
    setNotice("");
    setSynchronizing(true);
    setSyncBusy(true);
    setSyncMessage(
      levelChange
        ? "Saving your level…"
        : "Saving languages and synchronizing your words…",
    );
    let confirmed = false;
    try {
      await api(route, body, levelChange ? state?.profile?.id : undefined);
      confirmed = true;
      setSyncMessage(
        levelChange
          ? "Level saved. Synchronizing…"
          : "Preferences saved. Synchronizing your words…",
      );
    } catch {
      setSyncMessage(
        levelChange
          ? "Checking which level is saved…"
          : "Checking which language pair is saved…",
      );
    }
    return await synchronizePair(confirmed);
  }
  async function changePreferences(pair: Preferences) {
    await changeJourney("preferences", pair);
  }
  async function changeLevel(level: LearningLevel | null) {
    await changeJourney("profile-level", {
      level,
      expectedRevision: state?.profile?.level_revision ?? 0,
    });
  }
  useEffect(() => {
    const requestSync = () => {
      if (pairUncertain.current) {
        resyncRequested.current = true;
        return;
      }
      pairUncertain.current = true;
      ++generation.current;
      setSynchronizing(true);
      setSyncMessage("Synchronizing the profile selected in another window…");
      void synchronizePair();
    };
    const changed = (e: StorageEvent) => {
      if (e.key === "wordgrove-profile-change") requestSync();
    };
    window.addEventListener("storage", changed);
    window.addEventListener("wordgrove-profile-stale", requestSync);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("wordgrove-profile-stale", requestSync);
    };
  }, []);
  useEffect(() => {
    void refresh().catch((e) => setError((e as Error).message));
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6500);
    return () => clearTimeout(timer);
  }, [notice]);
  const sentenceNavigation = useRef<Tab | null>(null);
  useEffect(() => {
    if (sentenceNavigation.current !== tab) return;
    sentenceNavigation.current = null;
    document.getElementById("main")?.focus();
  }, [tab]);
  function go(next: Tab) {
    sentenceNavigation.current =
      next !== tab && (next === "Speaking" || tab === "Speaking") ? next : null;
    setTab(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function acceptWord(id: string, word: AppState["words"][number] | null) {
    if (word && word.id !== id) return;
    ++generation.current;
    setState((current) =>
      current
        ? {
            ...current,
            words: word
              ? current.words.map((w) => (w.id === id ? word : w))
              : current.words.filter((w) => w.id !== id),
          }
        : current,
    );
  }
  const props = state
    ? {
        state,
        refresh,
        notify: setNotice,
        go,
        changePreferences,
        changeLevel,
        acceptWord,
      }
    : null;
  const practice = tab === "Review" || tab === "Quiz" || tab === "Lesson";
  return (
    <div className="silver-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="silver-header">
        <div className="silver-identity">
          {" "}
          <button
            className="silver-brand"
            disabled={synchronizing}
            onClick={() => go("Review")}
          >
            Wordgrove
          </button>
          {state && (
            <ProfileSwitcher
              profiles={state.profiles ?? []}
              current={state.profile}
              busy={synchronizing}
              onSwitch={(id) => changeJourney("profile-switch", { id })}
              onCreate={(pair) =>
                changeJourney("profile-create", { ...pair, activate: true })
              }
            />
          )}
        </div>
        <nav aria-label="Main navigation">
          {navigation.map(({ tab: destination, label, icon: Icon }) => (
            <button
              key={destination}
              disabled={synchronizing}
              aria-current={
                tab === destination ||
                (destination === "Review" && practice) ||
                (destination === "Library" && tab === "Import") ||
                (destination === "Review" && tab === "Speaking")
                  ? "page"
                  : undefined
              }
              onClick={() => go(destination)}
            >
              <Icon className="navigation-icon" size={20} aria-hidden="true" />
              <span>{label}</span>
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
        <ProfileContext.Provider
          key={
            state?.profile?.id
              ? `${state.profile.id}:${state.profile.level_revision ?? 0}`
              : `${state?.preferences.learning}:${state?.preferences.native}`
          }
          value={state?.profile?.id}
        >
          {synchronizing ? (
            <section className="silver-loading" aria-live="polite">
              <h1>Synchronizing languages</h1>
              <p>
                {syncMessage} Practice will be available as soon as the saved
                pair is confirmed.
              </p>
              <button
                className="silver-primary"
                id="profile-sync-retry"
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
        </ProfileContext.Provider>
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
