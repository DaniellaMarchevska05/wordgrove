"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createCallAudioMeter, type CallActivity } from "./call-audio-meter";

type Status = {
  requestId: string;
  state: string;
  active: boolean;
  endRequested: boolean;
  outcome: string;
  deadline: number;
  responseCount: number;
  responseUsageComplete: boolean;
  callBillingAvailable: false;
};
type Owner = { requestId: string; profile: string };
type Selection = { id: string; revision: number };
type Phase =
  "idle" | "connecting" | "listening" | "speaking" | "ending" | "uncertain";
type Failure =
  | "permission"
  | "unsupported"
  | "connection"
  | "playback"
  | "interrupted"
  | "ended"
  | "discovery";
const marker = (profile: string) => `wordgrove-voice-call:profile:${profile}`;
async function request<T>(
  owner: Owner,
  route: string,
  body?: unknown,
  signal?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(
    route === "voice-call" && body ? 30_000 : 10_000,
  );
  const response = await fetch(`/api/${route}`, {
    method: body === undefined ? "GET" : "POST",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: {
      "X-Wordgrove-Profile": owner.profile,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), keepalive: route === "voice-call-end" }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("call_request_failed");
  return (await response.json()) as T;
}
export function useRealtimeCall(profile: string, allowed: () => boolean) {
  const activity = useRef<CallActivity | null>(null);
  const meter = useRef<ReturnType<typeof createCallAudioMeter> | null>(null);
  const latest = useRef(allowed);
  latest.current = allowed;
  const currentProfile = useRef(profile);
  currentProfile.current = profile;
  const mounted = useRef(false),
    epoch = useRef(0),
    owner = useRef<Owner | null>(null);
  const [phase, setPhase] = useState<Phase>("idle"),
    [muted, setMuted] = useState(false),
    [status, setStatus] = useState<Status | null>(null),
    [caption, setCaption] = useState(""),
    [error, setError] = useState<Failure | null>(null),
    [discovered, setDiscovered] = useState(false);
  const discoveryReady = useRef(false),
    discoveryEpoch = useRef(0),
    checking = useRef(0),
    currentPhase = useRef<Phase>("idle"),
    stream = useRef<MediaStream | null>(null),
    peer = useRef<RTCPeerConnection | null>(null),
    channel = useRef<RTCDataChannel | null>(null),
    audio = useRef<HTMLAudioElement | null>(null),
    setup = useRef<AbortController | null>(null),
    deadline = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    setupDeadline = useRef<ReturnType<typeof setTimeout> | undefined>(
      undefined,
    ),
    watcher = useRef<ReturnType<typeof setInterval> | undefined>(undefined),
    ending = useRef<Promise<void> | null>(null),
    connected = useRef(false),
    muteIntent = useRef(false),
    output = useRef<string | null>(null),
    pendingOutput = useRef<string | null>(null),
    speech = useRef(new Set<string>()),
    playing = useRef(false),
    retiredOutput = useRef(new Set<string>());
  const transition = useCallback((next: Phase) => {
    currentPhase.current = next;
    if (mounted.current) setPhase(next);
  }, []);
  const teardown = useCallback(() => {
    ++epoch.current;
    ++checking.current;
    connected.current = false;
    meter.current?.close();
    meter.current = null;
    setup.current?.abort();
    setup.current = null;
    if (deadline.current) clearTimeout(deadline.current);
    if (setupDeadline.current) clearTimeout(setupDeadline.current);
    if (watcher.current) clearInterval(watcher.current);
    stream.current?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    stream.current = null;
    if (audio.current) {
      audio.current.onplaying =
        audio.current.onpause =
        audio.current.onended =
        audio.current.onerror =
          null;
      audio.current.pause();
      audio.current.srcObject = null;
      audio.current = null;
    }
    if (channel.current) {
      channel.current.onmessage =
        channel.current.onopen =
        channel.current.onclose =
        channel.current.onerror =
          null;
      channel.current.close();
      channel.current = null;
    }
    if (peer.current) {
      peer.current.ontrack = peer.current.onconnectionstatechange = null;
      peer.current.close();
      peer.current = null;
    }
    output.current = null;
    playing.current = false;
    retiredOutput.current.clear();
    pendingOutput.current = null;
    speech.current.clear();
  }, []);
  const discover = useCallback(async () => {
    if (owner.current) return;
    const generation = epoch.current,
      read = ++discoveryEpoch.current;
    discoveryReady.current = false;
    if (mounted.current) setDiscovered(false);
    const valid = () =>
      mounted.current &&
      currentProfile.current === profile &&
      generation === epoch.current &&
      read === discoveryEpoch.current &&
      !owner.current;
    try {
      // Always discover the real active owner: an obsolete local marker is not authority.
      const result = await request<Status | null>(
        { profile, requestId: "" },
        "voice-call",
      );
      if (!valid()) return;
      discoveryReady.current = true;
      setDiscovered(true);
      if (result?.active) {
        owner.current = { profile, requestId: result.requestId };
        setStatus(result);
        transition("uncertain");
        try {
          localStorage.setItem(marker(profile), result.requestId);
        } catch {}
      } else {
        try {
          localStorage.removeItem(marker(profile));
        } catch {}
      }
    } catch {
      if (valid()) setError("discovery");
    }
  }, [profile, transition]);
  const adoptStatus = useCallback(
    (captured: Owner, result: Status | null) => {
      if (
        owner.current?.requestId !== captured.requestId ||
        currentProfile.current !== captured.profile ||
        !mounted.current
      )
        return;
      setStatus(result);
      if (result && !result.active) {
        owner.current = null;
        try {
          localStorage.removeItem(marker(captured.profile));
        } catch {}
        transition("idle");
      } else transition("uncertain");
    },
    [transition],
  );
  const end = useCallback(
    (abandon = false, reason?: Failure): Promise<void> => {
      const captured = owner.current;
      teardown();
      if (mounted.current && reason) setError(reason);
      if (!captured) {
        transition("idle");
        return Promise.resolve();
      }
      if (ending.current) return ending.current;
      transition("ending");
      discoveryReady.current = false;
      if (mounted.current) setDiscovered(false);
      const work = (async () => {
        try {
          const result = await request<Status>(captured, "voice-call-end", {
            requestId: captured.requestId,
            ...(abandon ? { abandon: true } : {}),
          });
          adoptStatus(captured, result);
          if (!owner.current) await discover();
        } catch {
          if (
            mounted.current &&
            currentProfile.current === captured.profile &&
            owner.current?.requestId === captured.requestId
          )
            transition("uncertain");
        } finally {
          ending.current = null;
        }
      })();
      ending.current = work;
      return work;
    },
    [adoptStatus, discover, teardown, transition],
  );
  const check = useCallback(async () => {
    const captured = owner.current;
    if (!captured) return discover();
    if (ending.current) return;
    const generation = epoch.current,
      read = ++checking.current;
    const valid = () =>
      mounted.current &&
      currentProfile.current === captured.profile &&
      generation === epoch.current &&
      read === checking.current &&
      owner.current?.requestId === captured.requestId;
    try {
      const result = await request<Status | null>(
        captured,
        `voice-call?requestId=${encodeURIComponent(captured.requestId)}`,
      );
      if (!valid()) return;
      adoptStatus(captured, result);
      if (!owner.current) await discover();
    } catch {
      if (valid()) transition("uncertain");
    }
  }, [adoptStatus, discover, transition]);
  useEffect(() => {
    mounted.current = true;
    ++epoch.current;
    void discover();
    const leaving = () => {
      void end();
    };
    window.addEventListener("pagehide", leaving);
    return () => {
      mounted.current = false;
      window.removeEventListener("pagehide", leaving);
      void end();
    };
  }, [profile, discover, end]);
  const start = useCallback(
    async (selection: Selection) => {
      if (
        !discoveryReady.current ||
        owner.current ||
        currentPhase.current !== "idle" ||
        !latest.current()
      )
        return;
      const captured = { profile, requestId: crypto.randomUUID() };
      owner.current = captured;
      const generation = ++epoch.current;
      const valid = () =>
        mounted.current &&
        currentProfile.current === profile &&
        generation === epoch.current &&
        owner.current?.requestId === captured.requestId;
      try {
        localStorage.setItem(marker(profile), captured.requestId);
      } catch {}
      setStatus(null);
      setCaption("");
      setMuted(false);
      setError(null);
      muteIntent.current = false;
      transition("connecting");
      deadline.current = setTimeout(() => {
        if (valid()) void end(false, "ended");
      }, 180_000);
      setupDeadline.current = setTimeout(() => {
        if (valid() && !connected.current) void end(false, "connection");
      }, 30_000);
      try {
        if (
          !navigator.mediaDevices?.getUserMedia ||
          typeof RTCPeerConnection === "undefined"
        ) {
          await end(false, "unsupported");
          return;
        }
        meter.current = createCallAudioMeter(
          () => ({
            input:
              valid() &&
              connected.current &&
              !muteIntent.current &&
              speech.current.size > 0,
            output:
              valid() &&
              connected.current &&
              Boolean(output.current) &&
              playing.current &&
              !audio.current?.muted &&
              speech.current.size === 0 &&
              !retiredOutput.current.has(output.current!),
          }),
          (input, output) => activity.current?.(input, output),
        );
        const media = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (!valid()) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = media;
        meter.current?.mic(media);
        media.getAudioTracks().forEach((track) => {
          track.enabled = false;
          track.onended = () => {
            if (valid()) void end(false, "interrupted");
          };
        });
        const pc = new RTCPeerConnection();
        peer.current = pc;
        const sink = new Audio();
        audio.current = sink;
        sink.autoplay = true;
        const updateSpeaking = () => {
          if (valid() && connected.current)
            transition(
              output.current && playing.current && !sink.muted
                ? "speaking"
                : "listening",
            );
        };
        sink.onplaying = () => {
          playing.current = true;
          updateSpeaking();
        };
        sink.onpause = sink.onended = () => {
          playing.current = false;
          updateSpeaking();
        };
        sink.onerror = () => {
          if (valid()) void end(false, "playback");
        };
        pc.ontrack = (event) => {
          if (!valid()) return;
          event.track.onended = () => {
            if (valid()) void end(false, "interrupted");
          };
          const remote = event.streams[0] || new MediaStream([event.track]);
          sink.srcObject = remote;
          meter.current?.remote(remote);
          void sink.play().catch(() => {
            if (valid()) void end(false, "playback");
          });
        };
        pc.onconnectionstatechange = () => {
          if (
            valid() &&
            ["failed", "disconnected", "closed"].includes(pc.connectionState)
          )
            void end(false, "interrupted");
        };
        media.getAudioTracks().forEach((track) => pc.addTrack(track, media));
        const dc = pc.createDataChannel("oai-events");
        channel.current = dc;
        dc.onclose = dc.onerror = () => {
          if (valid()) void end(false, "interrupted");
        };
        dc.onmessage = (event) => {
          if (
            !valid() ||
            typeof event.data !== "string" ||
            event.data.length > 262144
          )
            return;
          try {
            const data = JSON.parse(event.data);
            if (data.type === "input_audio_buffer.speech_started") {
              if (typeof data.item_id === "string")
                speech.current.add(data.item_id);
              if (pendingOutput.current)
                retiredOutput.current.add(pendingOutput.current);
              if (output.current) retiredOutput.current.add(output.current);
              sink.muted = true;
              output.current = null;
              updateSpeaking();
            }
            if (
              data.type === "input_audio_buffer.speech_stopped" &&
              typeof data.item_id === "string"
            )
              speech.current.delete(data.item_id);
            if (
              data.type === "output_audio_buffer.started" &&
              typeof data.response_id === "string" &&
              !retiredOutput.current.has(data.response_id) &&
              speech.current.size === 0 &&
              pendingOutput.current === data.response_id
            ) {
              output.current = data.response_id;
              sink.muted = false;
              updateSpeaking();
            }
            if (
              [
                "output_audio_buffer.stopped",
                "output_audio_buffer.cleared",
              ].includes(data.type) &&
              typeof data.response_id === "string"
            ) {
              retiredOutput.current.add(data.response_id);
              if (output.current === data.response_id) {
                output.current = null;
                updateSpeaking();
              }
            }
            if (
              data.type === "response.output_audio_transcript.delta" &&
              typeof data.delta === "string"
            )
              setCaption((previous) => (previous + data.delta).slice(-2000));
            if (
              data.type === "response.created" &&
              typeof data.response?.id === "string" &&
              !retiredOutput.current.has(data.response.id)
            ) {
              pendingOutput.current = data.response.id;
              if (speech.current.size)
                retiredOutput.current.add(data.response.id);
              setCaption("");
            }
            if (data.type === "error") void end(false, "interrupted");
          } catch {
            /* Browser events are display-only, never billing or authorization evidence. */
          }
        };
        const offer = await pc.createOffer();
        if (!valid()) return;
        await pc.setLocalDescription(offer);
        if (!valid()) return;
        setup.current = new AbortController();
        const result = await request<{ status: Status; sdp?: string }>(
          captured,
          "voice-call",
          {
            requestId: captured.requestId,
            vocabularySetId: selection.id,
            expectedRevision: selection.revision,
            sdp: pc.localDescription?.sdp,
            consent: true,
          },
          setup.current.signal,
        );
        if (!valid()) return;
        if (!result.sdp || !result.status.active) {
          setStatus(result.status);
          await end(false, "connection");
          return;
        }
        await pc.setRemoteDescription({ type: "answer", sdp: result.sdp });
        if (!valid()) return;
        setStatus(result.status);
        const opened = () => {
          if (!valid() || connected.current) return;
          connected.current = true;
          if (setupDeadline.current) clearTimeout(setupDeadline.current);
          media.getAudioTracks().forEach((track) => {
            track.enabled = !muteIntent.current;
          });
          updateSpeaking();
          let reading = false;
          watcher.current = setInterval(() => {
            if (!valid() || reading) return;
            reading = true;
            void request<Status | null>(
              captured,
              `voice-call?requestId=${captured.requestId}`,
            )
              .then((saved) => {
                if (!valid()) return;
                if (!saved || !saved.active || saved.endRequested) {
                  void end(false, "ended");
                  return;
                }
                setStatus(saved);
              })
              .catch(() => {
                if (valid()) void end(false, "interrupted");
              })
              .finally(() => {
                reading = false;
              });
          }, 2000);
        };
        dc.onopen = opened;
        if (dc.readyState === "open") opened();
      } catch (error) {
        if (valid())
          await end(
            false,
            error instanceof DOMException &&
              ["NotAllowedError", "PermissionDeniedError"].includes(error.name)
              ? "permission"
              : "connection",
          );
      }
    },
    [profile, end, transition],
  );
  const toggleMute = useCallback(() => {
    if (!connected.current || !stream.current) return;
    muteIntent.current = !muteIntent.current;
    stream.current.getAudioTracks().forEach((track) => {
      track.enabled = !muteIntent.current;
    });
    setMuted(muteIntent.current);
  }, []);
  return {
    activity,
    phase,
    muted,
    status,
    caption,
    error,
    discovered,
    start,
    end,
    check,
    toggleMute,
    isActive: () => !!owner.current || currentPhase.current !== "idle",
  };
}
