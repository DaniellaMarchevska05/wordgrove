"use client";

import {
  message,
  languageMessage,
  type MessageValue,
} from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

import { useInterfaceLanguage } from "./i18n/provider";
import type { LearningLevel } from "@/lib/learning-level";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Settings2,
  X,
  BookOpen,
  LibraryBig,
  Mic,
  MessagesSquare,
  ChartNoAxesColumn,
} from "lucide-react";
import { ActiveSetProvider } from "./active-set";
import Importer from "./importer";
import Library from "./vocabulary-sets";
import Practice from "./practice";
import LessonPanel from "./set-lesson-panel";
import TutorPanel from "./tutor-panel";
import Settings from "./settings";
import ProgressPanel from "./progress";
import ProfileSwitcher, { type JourneyResult } from "./profile-switcher";
import { ProfileContext } from "./profile-context";
import { api, type AppState, type Preferences, type Tab } from "./types";

const navigation = [
  { tab: "Review", label: "Practice", icon: BookOpen },
  { tab: "Library", label: "Sets", icon: LibraryBig },
  { tab: "Tutor", label: "Talk", icon: MessagesSquare },
  { tab: "Garden", label: "Progress", icon: ChartNoAxesColumn },
] as const;

export default function Wordgrove() {
  const { t, present, date, number, language } = useI18n();

  const { ready: localeReady, confirmProfile } = useInterfaceLanguage();
  const [state, setState] = useState<AppState | null>(null);
  const [tab, setTab] = useState<Tab>("Review");
  const [error, setError] = useState<MessageValue>("");
  const [notice, setNotice] = useState<MessageValue>("");
  const generation = useRef(0);
  const pairUncertain = useRef(false);
  const broadcastPending = useRef(false),
    resyncRequested = useRef(false);
  const selectionIntent = useRef<{
    id?: string;
    pair?: Preferences;
    label: ReturnType<typeof message> | string;
    route: string;
    level?: LearningLevel | null;
  } | null>(null);
  const syncInFlight = useRef(false);
  const [synchronizing, setSynchronizing] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState<MessageValue>("");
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
            ? message("app.levelNotSavedForCurrentLevel", {
                label: intent.label,
                value2: next.profile?.level ?? message("settings.notSet"),
              })
            : message("app.theRequestedProfileWasNotOpenedActive", {
                label: intent!.label,
                learning: languageMessage(next.preferences.learning),
                native: languageMessage(next.preferences.native),
              }),
        );
        return "not-opened";
      }
      setNotice(
        intent?.route === "profile-level"
          ? message("app.levelSaved", {
              value1: next.profile?.level ?? message("settings.notSet"),
            })
          : confirmed
            ? message("app.languagePreferencesSaved")
            : message("app.languagesSynchronizedWithYourSavedData"),
      );
      return "opened";
    } catch {
      setSyncMessage(
        selectionIntent.current?.route === "profile-level"
          ? confirmed
            ? message("app.levelSavedSynchronizationIsStillNeeded")
            : message("app.theSavedLevelCouldNotBeConfirmed")
          : confirmed
            ? message("app.preferencesSavedYourWordsCouldNotSynchronize")
            : message("app.theSavedLanguagePairCouldNotBe"),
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
        ? message("profiles.meaningsIn", {
            learning: languageMessage(target.learning),
            native: languageMessage(target.native),
          })
        : "",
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
        ? message("app.savingYourLevel")
        : message("app.savingLanguagesAndSynchronizingYourWords"),
    );
    let confirmed = false;
    try {
      await api(route, body, levelChange ? state?.profile?.id : undefined);
      confirmed = true;
      setSyncMessage(
        levelChange
          ? message("app.levelSavedSynchronizing")
          : message("app.preferencesSavedSynchronizingYourWords"),
      );
    } catch {
      setSyncMessage(
        levelChange
          ? message("app.checkingWhichLevelIsSaved")
          : message("app.checkingWhichLanguagePairIsSaved"),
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
      setSyncMessage(
        message("app.synchronizingTheProfileSelectedInAnotherWindow"),
      );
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
    void refresh().catch((e) => setError(e as Error));
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6500);
    return () => clearTimeout(timer);
  }, [notice]);
  function go(next: Tab) {
    setTab(next);
    if (next === "Settings") void refresh().catch((e) => setError(e as Error));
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
  useLayoutEffect(() => {
    if (state && !synchronizing) confirmProfile(state.profile.native);
  }, [state?.profile.id, state?.profile.native, synchronizing, confirmProfile]);
  if (!localeReady)
    return (
      <div className="silver-shell" aria-busy="true">
        {t("app.wordgrove")}
      </div>
    );
  const practice = tab === "Review" || tab === "Quiz" || tab === "Lesson";
  return (
    <div className="silver-shell">
      <a className="skip-link" href="#main">
        {t("app.skipToContent")}
      </a>
      <header className="silver-header">
        <div className="silver-identity">
          {" "}
          <button
            className="silver-brand"
            disabled={synchronizing}
            onClick={() => go("Review")}
          >
            {t("app.wordgrove")}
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
        <nav aria-label={t("app.mainNavigation")}>
          {navigation.map(({ tab: destination, label, icon: Icon }) => (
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
              <Icon className="navigation-icon" size={20} aria-hidden="true" />
              <span>
                {t(
                  (
                    {
                      Review: "nav.practice",
                      Library: "nav.sets",
                      Tutor: "nav.talk",
                      Garden: "nav.progress",
                    } as const
                  )[destination],
                )}
              </span>
            </button>
          ))}
        </nav>
        <button
          className="silver-settings"
          disabled={synchronizing}
          aria-label={t("settings.settings")}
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
          <ActiveSetProvider
            key={state?.profile.id || "loading"}
            profile={state?.profile.id || "loading"}
          >
            {synchronizing ? (
              <section className="silver-loading" aria-live="polite">
                <h1>{t("app.synchronizingLanguages")}</h1>
                <p>
                  {present(syncMessage)}
                  {t("app.practiceWillBeAvailableAsSoonAs")}
                </p>
                <button
                  className="silver-primary"
                  id="profile-sync-retry"
                  disabled={syncBusy}
                  onClick={() => void synchronizePair()}
                >
                  {syncBusy
                    ? t("app.synchronizing")
                    : t("app.retrySynchronization")}
                </button>
              </section>
            ) : !state ? (
              <section className="silver-loading" aria-live="polite">
                <h1>
                  {error
                    ? t("app.couldNotLoadYourWords")
                    : t("app.loadingYourWords")}
                </h1>
                {error && (
                  <>
                    <p role="alert">{present(error)}</p>
                    <button
                      className="silver-primary"
                      onClick={() =>
                        void refresh()
                          .then(() => setError(""))
                          .catch((e) => setError(e as Error))
                      }
                    >
                      {t("app.tryAgain")}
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
                {tab === "Settings" && <Settings {...props!} />}
              </div>
            )}
          </ActiveSetProvider>
        </ProfileContext.Provider>
      </main>
      {notice && (
        <div className="silver-notice" role="status">
          <span>{present(notice)}</span>
          <button
            aria-label={t("app.dismissMessage")}
            onClick={() => setNotice("")}
          >
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  );
}
