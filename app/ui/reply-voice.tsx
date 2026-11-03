"use client";
import { message, type MessageValue } from "@/lib/i18n/messages";
import { useI18n } from "./i18n/provider";

import { useEffect, useRef, useState, useCallback } from "react";
import { useProfileApi } from "./profile-context";
type Status = {
  state: string;
  available?: boolean;
  model?: string;
  reason?: string;
  resumable?: boolean;
};
export function useReplyVoice(
  profile: string,
  messageId: string | undefined,
  isBlocked: () => boolean,
  canGenerate: () => boolean = () => true,
) {
  const generateAllowed = useRef(canGenerate);
  generateAllowed.current = canGenerate;
  const blockedNow = useRef(isBlocked);
  blockedNow.current = isBlocked;
  const api = useProfileApi();
  const [voice, setVoice] = useState<"marin" | "cedar">("marin"),
    [status, setStatus] = useState<Status | null>(null),
    [busy, setBusy] = useState(false),
    [speaking, setSpeaking] = useState(false),
    [playLoading, setPlayLoading] = useState(false),
    [note, setNote] = useState<MessageValue>("");
  const ownerEpoch = useRef(0);
  const inFlight = useRef(false),
    readEpoch = useRef(0);
  const generation = useRef(0),
    mounted = useRef(false),
    audio = useRef<HTMLAudioElement | null>(null),
    url = useRef("");
  const stop = useCallback(() => {
    ++generation.current;
    const current = audio.current;
    audio.current = null;
    if (current) {
      current.onplaying =
        current.onended =
        current.onerror =
        current.onpause =
          null;
      current.pause();
      current.removeAttribute("src");
      current.load();
    }
    if (url.current) {
      URL.revokeObjectURL(url.current);
      url.current = "";
    }
    setSpeaking(false);
    setPlayLoading(false);
    inFlight.current = false;
    setBusy(false);
  }, []);
  const query = messageId
    ? `messageId=${encodeURIComponent(messageId)}&voice=${voice}`
    : "";
  useEffect(() => {
    mounted.current = true;
    stop();
    setStatus(null);
    setNote("");
    const epoch = ++ownerEpoch.current,
      reading = ++readEpoch.current;
    if (messageId)
      api<Status>(`reply-voice?${query}`)
        .then((value) => {
          if (
            mounted.current &&
            ownerEpoch.current === epoch &&
            reading === readEpoch.current
          )
            setStatus(value);
        })
        .catch(() => {
          if (
            mounted.current &&
            ownerEpoch.current === epoch &&
            reading === readEpoch.current
          )
            setNote(message("replyVoice.couldNotReadSavedVoiceReadStatus"));
        });
    return () => {
      mounted.current = false;
      ++ownerEpoch.current;
      stop();
    };
  }, [profile, messageId, voice, api, stop]);
  async function read() {
    if (!messageId || inFlight.current) return;
    inFlight.current = true;
    const epoch = ownerEpoch.current,
      reading = ++readEpoch.current;
    setBusy(true);
    try {
      const value = await api<Status>(`reply-voice?${query}`);
      if (
        mounted.current &&
        epoch === ownerEpoch.current &&
        reading === readEpoch.current
      ) {
        setStatus(value);
        setNote("");
      }
    } catch {
      if (mounted.current && epoch === ownerEpoch.current)
        setNote(message("replyVoice.couldNotReadSavedVoiceNoNew"));
    } finally {
      if (mounted.current && epoch === ownerEpoch.current) {
        inFlight.current = false;
        setBusy(false);
        setPlayLoading(false);
      }
    }
  }
  async function generate() {
    if (
      !generateAllowed.current() ||
      blockedNow.current() ||
      !messageId ||
      inFlight.current ||
      !["missing", "reserved"].includes(status?.state ?? "") ||
      status?.resumable === false
    )
      return;
    stop();
    inFlight.current = true;
    ++readEpoch.current;
    const epoch = ownerEpoch.current;
    setBusy(true);
    setStatus({ state: "dispatched" });
    setNote("");
    try {
      const value = await api<Status>("reply-voice", {
        messageId,
        voice,
        consent: true,
      });
      if (mounted.current && epoch === ownerEpoch.current) setStatus(value);
    } catch {
      if (mounted.current && epoch === ownerEpoch.current) {
        setStatus({ state: "unknown" });
        setNote(message("replyVoice.voiceOutcomeUnknownReadSavedStatusDo"));
      }
    } finally {
      if (mounted.current && epoch === ownerEpoch.current) {
        inFlight.current = false;
        setBusy(false);
        setPlayLoading(false);
      }
    }
  }
  async function play() {
    if (
      blockedNow.current() ||
      !messageId ||
      inFlight.current ||
      !status?.available
    )
      return;
    stop();
    inFlight.current = true;
    ++readEpoch.current;
    const epoch = generation.current;
    setBusy(true);
    setPlayLoading(true);
    setNote("");
    try {
      const response = await fetch(`/api/reply-voice-audio?${query}`, {
        cache: "no-store",
        headers: { "X-Wordgrove-Profile": profile },
      });
      if (!response.ok) throw Error();
      const blob = await response.blob();
      if (
        !mounted.current ||
        epoch !== generation.current ||
        blockedNow.current()
      )
        return;
      url.current = URL.createObjectURL(blob);
      const element = new Audio(url.current);
      audio.current = element;
      const valid = () =>
        mounted.current &&
        epoch === generation.current &&
        audio.current === element;
      element.onplaying = () => {
        if (valid()) setSpeaking(true);
      };
      element.onpause = element.onended = () => {
        if (valid()) setSpeaking(false);
      };
      element.onerror = () => {
        if (valid()) {
          setSpeaking(false);
          setNote(message("replyVoice.couldNotPlaySavedAudioNoNew"));
        }
      };
      if (blockedNow.current()) {
        stop();
        return;
      }
      await element.play();
    } catch {
      if (mounted.current && epoch === generation.current)
        setNote(message("replyVoice.couldNotPlaySavedAudioNoNew"));
    } finally {
      if (mounted.current && epoch === generation.current) {
        inFlight.current = false;
        setBusy(false);
        setPlayLoading(false);
      }
    }
  }
  return {
    identity: `${profile}:${messageId}:${voice}`,
    playLoading,
    voice,
    setVoice: (voice: "marin" | "cedar") => {
      if (!blockedNow.current()) setVoice(voice);
    },
    status,
    busy,
    speaking,
    note,
    stop,
    read,
    generate,
    play,
  };
}
export default function ReplyVoice({
  controller: v,
  configured,
  blocked,
  generationAllowed = true,
}: {
  controller: ReturnType<typeof useReplyVoice>;
  configured: boolean;
  blocked: boolean;
  generationAllowed?: boolean;
}) {
  const { t, present, date, number } = useI18n();

  const primary = useRef<HTMLButtonElement>(null),
    intent = useRef<{ identity: string; initiator: Element } | null>(null),
    held = useRef(new Set<string>());
  useEffect(() => {
    const depart = (e: Event) => {
      if (e.target !== intent.current?.initiator) intent.current = null;
    };
    const release = (e: KeyboardEvent) => held.current.delete(e.key);
    window.addEventListener("pointerdown", depart, true);
    window.addEventListener("focusin", depart, true);
    const clear = () => {
      held.current.clear();
      intent.current = null;
    };
    window.addEventListener("blur", clear);
    window.addEventListener("keyup", release);
    return () => {
      intent.current = null;
      window.removeEventListener("pointerdown", depart, true);
      window.removeEventListener("focusin", depart, true);
      window.removeEventListener("blur", clear);
      window.removeEventListener("keyup", release);
    };
  }, []);
  useEffect(() => {
    if (v.busy || !intent.current) return;
    const target = intent.current;
    intent.current = null;
    if (
      target.identity === v.identity &&
      (document.activeElement === target.initiator ||
        document.activeElement === document.body)
    )
      primary.current?.focus();
  }, [v.busy, v.status, v.identity]);
  const action = (
    e: React.MouseEvent<HTMLButtonElement>,
    fn: () => Promise<void>,
  ) => {
    if (e.detail > 1 || blocked) return;
    if (document.activeElement === e.currentTarget)
      intent.current = { identity: v.identity, initiator: e.currentTarget };
    void fn();
  };
  const recovery =
    !!v.note ||
    (!!v.status &&
      v.status.resumable !== false &&
      !["missing", "succeeded", "ineligible"].includes(v.status.state));
  return (
    <div
      className="talk-ai-voice"
      onKeyDownCapture={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        if (e.repeat || held.current.has(e.key)) e.preventDefault();
        held.current.add(e.key);
      }}
    >
      <details className="voice-options">
        <summary>{t("replyVoice.aiVoice")}</summary>
        <label>
          {t("replyVoice.aiVoice")}
          <select
            aria-label={t("replyVoice.aiVoice_955dd")}
            value={v.voice}
            disabled={v.busy || blocked}
            onChange={(e) => v.setVoice(e.target.value as "marin" | "cedar")}
          >
            <option value="marin">{t("replyVoice.marin")}</option>
            <option value="cedar">{t("replyVoice.cedar")}</option>
          </select>
        </label>
      </details>
      {generationAllowed &&
        v.status &&
        ["missing", "reserved"].includes(v.status.state) &&
        v.status.resumable !== false && (
          <p className="hint">
            {t("replyVoice.createVoiceSendsThisReplyToOpenai")}
          </p>
        )}
      {generationAllowed &&
        v.status &&
        v.status.resumable !== false &&
        ["missing", "reserved"].includes(v.status.state) && (
          <button
            ref={primary}
            className="silver-link"
            disabled={!configured || v.busy || blocked}
            onClick={(e) => action(e, v.generate)}
          >
            {v.status.state === "reserved"
              ? t("replyVoice.continueVoiceCreation")
              : t("replyVoice.createVoice")}
          </button>
        )}
      {generationAllowed &&
        !configured &&
        v.status &&
        ["missing", "reserved"].includes(v.status.state) &&
        v.status.resumable !== false && (
          <p className="hint">
            {t("replyVoice.voiceCreationIsUnavailableConfigureAiIn")}
          </p>
        )}
      {v.status?.available && (
        <button
          ref={primary}
          className="silver-link"
          disabled={v.busy || blocked}
          onClick={(e) => action(e, v.play)}
        >
          {t("replyVoice.play")}
        </button>
      )}
      {(v.speaking || v.playLoading) && (
        <button
          className="silver-link"
          onClick={(e) => {
            if (e.detail <= 1) v.stop();
          }}
        >
          {t("replyVoice.stopPlayback")}
        </button>
      )}
      {v.busy && !v.playLoading && (
        <p role="status">{t("replyVoice.generatingVoice")}</p>
      )}
      {recovery && !v.busy && (
        <>
          <p role="status">
            {v.status?.state === "reserved"
              ? t("replyVoice.thisRequestHasNotBeenSent")
              : t("replyVoice.checkSavedVoiceStatusBeforeContinuing")}
          </p>
          <button
            ref={v.status?.state === "reserved" ? undefined : primary}
            className="silver-link"
            disabled={v.busy || blocked}
            onClick={(e) => action(e, v.read)}
          >
            {t("replyVoice.checkStatus")}
          </button>
        </>
      )}
      {v.status?.resumable === false && (
        <p role="status">{t("replyVoice.unsupportedReserved")}</p>
      )}
      {v.status?.state === "ineligible" && (
        <>
          <p role="status">{t("replyVoice.ineligible")}</p>
          <button
            className="silver-link"
            onClick={(e) => {
              if (e.detail <= 1)
                document.getElementById("pippa-latest-reply")?.focus();
            }}
          >
            {t("replyVoice.readReply")}
          </button>
        </>
      )}
      {v.status?.state === "succeeded" && !v.status.available && (
        <p role="status">{t("replyVoice.savedAudioUnavailable")}</p>
      )}
      {v.note && <p role="status">{present(v.note)}</p>}
    </div>
  );
}
