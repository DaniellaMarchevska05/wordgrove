import { VoiceFailure } from "./reply-voice-diagnostics";
import { db, usage } from "./db";
import { requireKey } from "./ai";
import { HttpError } from "./security";
import {
  prepareVoice,
  voiceJob,
  claimVoice,
  saveVoice,
  unknownVoice,
  voiceStatus,
  supportedVoice,
  type Voice,
} from "./reply-voice-store";
import { synthesizeSpeech, type SpeechClient } from "./reply-speech-transport";
export async function generateVoice(
  profile: string,
  message: string,
  voice: Voice,
  client?: SpeechClient,
) {
  const owner = prepareVoice(db, profile, message, voice),
    job = voiceJob(db, owner);
  if (job.state !== "reserved" || !supportedVoice(owner))
    return voiceStatus(db, profile, message, voice);
  if (!client) requireKey();
  claimVoice(db, owner);
  const start = Date.now();
  try {
    const result = await synthesizeSpeech(owner, client);
    saveVoice(db, owner, result.audio, result.responseId);
    try {
      usage("tutor-voice", owner.model, 0, 0, Date.now() - start, true);
    } catch {
      /* Metadata cannot change a committed paid outcome. */
    }
  } catch (error) {
    unknownVoice(
      db,
      owner,
      error instanceof VoiceFailure
        ? error.diagnostic
        : {
            phase: "completing",
            category: "protocol",
            code: "invalid_protocol",
          },
    );
    try {
      usage("tutor-voice", owner.model, 0, 0, Date.now() - start, false);
    } catch {}
    throw new HttpError(
      409,
      "AI voice outcome unknown. Read saved status; do not resend.",
    );
  }
  return voiceStatus(db, profile, message, voice);
}
