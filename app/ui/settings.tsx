"use client";

import { type MessageValue } from "@/lib/i18n/messages";

import { useI18n, useInterfaceLanguage } from "./i18n/provider";
import { locales, localeNames, type LocalePreference } from "@/lib/i18n/locale";
import { useState } from "react";
import { Check, LockKeyhole } from "lucide-react";
import { cefrLevels, type LearningLevel } from "@/lib/learning-level";
import { languages } from "@/lib/validation";
import { type PanelProps } from "./types";
import { MeaningSuggestionsSetting } from "./meaning-preferences";
import RecordingHistory from "./recording-history";
export default function Settings({
  state,
  changePreferences,
  changeLevel,
}: PanelProps) {
  const { t, present, date, number, language } = useI18n();
  const { locale, preference, choose } = useInterfaceLanguage();
  const [level, setLevel] = useState<LearningLevel | "">(
    state.profile?.level ?? "",
  );
  const [levelBusy, setLevelBusy] = useState(false),
    [levelError, setLevelError] = useState<MessageValue>("");
  async function saveLevel() {
    if (levelBusy || !changeLevel) return;
    setLevelBusy(true);
    setLevelError("");
    try {
      await changeLevel(level || null);
    } catch (e) {
      setLevelError(e as Error);
    } finally {
      setLevelBusy(false);
    }
  }
  const [pair, setPair] = useState(state.preferences);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageValue>("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      await changePreferences(pair);
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  }
  const inputTokens = state.usage.reduce((n, u) => n + u.input_tokens, 0),
    outputTokens = state.usage.reduce((n, u) => n + u.output_tokens, 0);
  return (
    <>
      <div className="page-heading">
        <h1>{t("settings.settings")}</h1>
        <p>{t("settings.languagesPrivacyAndLocalAiUsage")}</p>
      </div>
      <section className="card">
        <label>
          {t("interface.title")}
          <select
            value={preference}
            onChange={(e) => choose(e.target.value as LocalePreference)}
          >
            <option value="auto">{t("interface.auto")}</option>
            {locales.map((value) => (
              <option key={value} value={value} lang={value}>
                {localeNames[value]}
              </option>
            ))}
          </select>
        </label>
        <p className="hint">{t("interface.description")}</p>
        <p className="hint">
          {t("interface.current", { language: localeNames[locale] })}
        </p>
      </section>
      <MeaningSuggestionsSetting />
      <RecordingHistory key={state.profile.id} />
      <section className="card">
        <h2>{t("settings.yourLanguages")}</h2>
        <div className="form-grid">
          <label>
            {t("settings.iMLearning")}
            <select
              value={pair.learning}
              onChange={(e) =>
                setPair({
                  ...pair,
                  learning: e.target.value as typeof pair.learning,
                })
              }
            >
              {languages.map((l) => (
                <option key={l} value={l}>
                  {language(l)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("profiles.meaningsIn_000fa")}
            <select
              value={pair.native}
              onChange={(e) =>
                setPair({
                  ...pair,
                  native: e.target.value as typeof pair.native,
                })
              }
            >
              {languages.map((l) => (
                <option key={l} value={l}>
                  {language(l)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="hint">
          {t("settings.yourWordsAndProgressFollowTheseLanguages")}
        </p>
        {error && (
          <p className="error" role="alert">
            {present(error)}
          </p>
        )}
        <button className="primary" disabled={busy} onClick={save}>
          <Check size={17} />
          {busy ? t("settings.saving") : t("settings.savePreferences")}
        </button>
      </section>
      <section className="card">
        <h2>
          {t("settings.yourLevelIn", {
            language: language(state.preferences.learning),
          })}
        </h2>
        <label>
          {t("settings.selfAssessedLevel")}
          <select
            value={level}
            disabled={levelBusy}
            onChange={(e) => setLevel(e.target.value as LearningLevel | "")}
          >
            <option value="">{t("settings.notSet")}</option>
            {cefrLevels.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <p className="hint">{t("settings.newAiExamplesAndPracticeAreAimed")}</p>
        {levelError && <p role="alert">{present(levelError)}</p>}
        <button
          className="primary"
          disabled={levelBusy || level === (state.profile?.level ?? "")}
          onClick={() => void saveLevel()}
        >
          {levelBusy ? t("settings.saving") : t("settings.saveLevel")}
        </button>
      </section>
      <section className="card privacy-card">
        <span className="icon-box sage">
          <LockKeyhole />
        </span>
        <h2>{t("settings.aiUsageAndPrivacy")}</h2>
        <p>{t("settings.yourWordsAndProgressStayOnThis")}</p>
        <p>
          <strong>
            {state.liveConfigured
              ? t("settings.aiConfigured")
              : t("settings.aiNotConfigured")}
          </strong>{" "}
          {t("settings.conversationsVoiceCreationFileImportGeneratedLessons")}
        </p>
        <p className="hint">{t("speech.privacy")}</p>
        <details className="settings-details">
          <summary>{t("settings.serverSetupAndDataStorage")}</summary>
          <p className="hint">{t("settings.singleUserAppAt12700")}</p>
          <p className="hint">{t("settings.setOpenaiApiKeyInEnvLocal")}</p>
        </details>
      </section>
      <section className="card">
        <div className="section-heading">
          <div>
            <h2>{t("settings.recentAiUsageAllProfiles")}</h2>
          </div>
          <span className="pill">{t("settings.last50Calls")}</span>
        </div>
        <p>
          {t("settings.tokenSummary", {
            input: inputTokens,
            output: outputTokens,
          })}
        </p>
        <details className="settings-details">
          <summary>{t("settings.viewCallHistory")}</summary>
          {state.usage.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t("settings.operationModel")}</th>
                    <th>{t("settings.tokensInOut")}</th>
                    <th>{t("settings.latency")}</th>
                    <th>{t("settings.status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {state.usage.map((u) => (
                    <tr key={u.id}>
                      <td>
                        {u.operation}
                        <small className="block quiet">{u.model}</small>
                      </td>
                      <td>
                        {u.operation === "tutor-voice" &&
                        u.model === "gpt-4o-mini-tts"
                          ? t("settings.unavailableAudio")
                          : t("settings.text", {
                              input_tokens: u.input_tokens,
                              output_tokens: u.output_tokens,
                            })}
                      </td>
                      <td>
                        {t("settings.milliseconds", { count: u.latency })}
                      </td>
                      <td>
                        {u.success
                          ? t("settings.complete")
                          : t("settings.failed")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty compact">
              <p>{t("settings.noAiRequestsRecorded")}</p>
            </div>
          )}
          <p className="hint">
            {t("settings.usageIsLocalOperationalHistoryNotA")}
          </p>
        </details>
      </section>
    </>
  );
}
