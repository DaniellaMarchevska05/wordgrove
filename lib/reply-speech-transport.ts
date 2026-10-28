import OpenAI from "openai";
import type { SpeechCreateParams } from "openai/resources/audio/speech";
import type { VoiceOwner } from "./reply-voice-store";
import { supportedVoice } from "./reply-voice-store";
import { wav } from "./reply-voice-audio";
import { VoiceFailure, type VoiceDiagnostic } from "./reply-voice-diagnostics";
export type SpeechClient = {
  audio: { speech: Pick<OpenAI["audio"]["speech"], "create"> };
};
export async function synthesizeSpeech(
  owner: VoiceOwner,
  client?: SpeechClient,
) {
  if (!supportedVoice(owner))
    throw new VoiceFailure({
      phase: "connecting",
      category: "protocol",
      code: "invalid_protocol",
    });
  const caps = JSON.parse(owner.caps),
    controller = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined,
    phase: VoiceDiagnostic["phase"] = "connecting";
  const fail = (
    category: VoiceDiagnostic["category"],
    code: VoiceDiagnostic["code"],
  ) => new VoiceFailure({ phase, category, code });
  const timer = setTimeout(() => controller.abort(), caps.deadline);
  try {
    const sdk =
      client ??
      new OpenAI({
        maxRetries: 0,
        timeout: caps.deadline,
        baseURL: "https://api.openai.com/v1",
        logLevel: "off",
      });
    const response = await sdk.audio.speech.create(
      JSON.parse(caps.request) as SpeechCreateParams,
      { maxRetries: 0, signal: controller.signal, timeout: caps.deadline },
    );
    phase = "streaming";
    const contentType = response.headers
      .get("content-type")
      ?.split(";")[0]
      ?.trim()
      .toLowerCase();
    if (
      !["audio/pcm", "application/octet-stream"].includes(contentType ?? "")
    ) {
      controller.abort();
      throw fail("protocol", "invalid_protocol");
    }
    const declared = response.headers.get("content-length");
    if (
      declared !== null &&
      (!/^\d+$/.test(declared) || Number(declared) > caps.bytes)
    ) {
      controller.abort();
      throw fail("limit", "output_limit");
    }
    if (!response.body) throw fail("protocol", "invalid_protocol");
    reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let size = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (controller.signal.aborted)
        throw fail("deadline", "deadline_exceeded");
      size += chunk.value.length;
      if (size > caps.bytes) {
        controller.abort();
        await reader.cancel().catch(() => {});
        throw fail("limit", "output_limit");
      }
      chunks.push(Buffer.from(chunk.value));
    }
    phase = "completing";
    if (controller.signal.aborted) throw fail("deadline", "deadline_exceeded");
    const pcm = Buffer.concat(chunks);
    if (
      !size ||
      size % 2 ||
      !pcm.some((byte) => byte !== 0) ||
      (declared !== null && Number(declared) !== size)
    )
      throw fail("protocol", "invalid_protocol");
    return {
      audio: wav(pcm),
      responseId: response.headers.get("x-request-id"),
    };
  } catch (error) {
    if (error instanceof VoiceFailure) throw error;
    if (controller.signal.aborted) throw fail("deadline", "deadline_exceeded");
    if (error instanceof OpenAI.APIError)
      throw fail("provider", "provider_error");
    throw fail("transport", "transport_failed");
  } finally {
    clearTimeout(timer);
    if (reader) {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    controller.abort();
  }
}
