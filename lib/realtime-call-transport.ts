import {
  callDiagnostic,
  providerDiagnostic,
  type CallDiagnostic,
  type DiagnosticDetails,
  type DiagnosticCode,
  responseMimeClasses,
} from "./realtime-call-diagnostics";
import OpenAI from "openai";
import type { ClientOptions } from "ws";
import { OpenAIRealtimeWS } from "openai/realtime/ws";
import type {
  RealtimeClientEvent,
  RealtimeServerEvent,
  RealtimeSessionCreateRequest,
} from "openai/resources/realtime/realtime";
import { callCaps } from "./realtime-call-store";

export class CallTransportError extends Error {
  constructor(
    readonly category:
      "deadline" | "transport" | "protocol" | "provider" | "closed",
    readonly diagnostic: CallDiagnostic = callDiagnostic("create_transport"),
  ) {
    super(category);
  }
}
export interface CallSocket {
  send(event: RealtimeClientEvent): void;
  close(): void;
}
export interface CallTransport {
  create(
    sdp: string,
    config: RealtimeSessionCreateRequest,
    signal: AbortSignal,
    remote: (id: string) => void,
  ): Promise<string>;
  attach(
    id: string,
    handlers: {
      open(): void;
      event(event: RealtimeServerEvent): void;
      error(diagnostic: CallDiagnostic): void;
      close(): void;
    },
  ): CallSocket;
  hangup(id: string): Promise<void>;
}
function productionClient() {
  return new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    baseURL: "https://api.openai.com/v1",
    maxRetries: 0,
    logLevel: "off",
  });
}
export function realtimeTransport(
  client = productionClient(),
  localTLS?: Pick<ClientOptions, "ca">,
): CallTransport {
  return {
    async create(sdp, config, signal, remote) {
      let response: Response | undefined;
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      const details: DiagnosticDetails = { bytesRead: 0, bodyComplete: false };
      const reject = (code: DiagnosticCode): never => {
        throw new CallTransportError("protocol", callDiagnostic(code, details));
      };
      try {
        response = await client.realtime.calls.create(
          { sdp, session: config },
          { signal, maxRetries: 0 },
        );
        if (!response) reject("sdp_response_missing");
        details.status = response.status;
        const mediaType = response.headers
          .get("content-type")
          ?.split(";")[0]
          .trim()
          .toLowerCase();
        details.mime = !mediaType
          ? "missing"
          : responseMimeClasses.includes(
                mediaType as (typeof responseMimeClasses)[number],
              )
            ? mediaType
            : "other";
        let url: URL | undefined;
        try {
          const location = response.headers.get("location");
          if (location) url = new URL(location, "https://api.openai.com");
        } catch {
          /* Invalid URLs are a finite Location failure, never raw diagnostics. */
        }
        if (
          !url ||
          url.origin !== "https://api.openai.com" ||
          !/^\/v1\/realtime\/calls\/[a-zA-Z0-9_-]{1,200}$/.test(url.pathname) ||
          url.search ||
          url.hash
        )
          reject("sdp_location");
        remote(url!.pathname.split("/").at(-1)!);
        if (!response.ok) reject("sdp_status");
        if (mediaType !== "application/sdp" && mediaType !== "text/plain")
          reject("sdp_mime");
        reader = response.body?.getReader();
        if (!reader) reject("sdp_body_missing");
        const chunks: Uint8Array[] = [];
        let bytes = 0;
        while (true) {
          const result = await reader!.read();
          if (signal.aborted)
            throw new CallTransportError(
              "deadline",
              callDiagnostic("sdp_deadline", details),
            );
          if (result.done) {
            details.bodyComplete = true;
            break;
          }
          bytes += result.value.byteLength;
          details.bytesRead = bytes;
          if (bytes > callCaps.answerBytes) reject("sdp_overflow");
          chunks.push(result.value);
        }
        if (!bytes) reject("sdp_empty");
        let answer: string;
        try {
          // Do not replace invalid bytes or silently strip a BOM before the v=0 check.
          answer = new TextDecoder("utf-8", {
            fatal: true,
            ignoreBOM: true,
          }).decode(Buffer.concat(chunks));
        } catch {
          reject("sdp_utf8");
        }
        const lines = answer!.split(/\r?\n/);
        if (lines.at(-1) === "") lines.pop();
        details.hasNul = answer!.includes("\0");
        details.hasVersion = lines[0] === "v=0";
        details.validFraming = lines.every((line) =>
          /^[a-z]=[^\r\n\0]*$/.test(line),
        );
        const origin = lines.findIndex((line) => line.startsWith("o="));
        const name = lines.findIndex((line) => line.startsWith("s="));
        const timing = lines.findIndex((line) => line.startsWith("t="));
        const media = lines.findIndex((line) => line.startsWith("m="));
        // Check only the required session envelope; optional SDP lines/attributes remain opaque.
        details.hasEnvelope =
          origin > 0 && name > origin && timing > name && media > timing;
        details.hasAudio = lines.some((line) =>
          /^m=audio\s+\S+\s+\S+\s+\S+/.test(line),
        );
        if (details.hasNul) reject("sdp_nul");
        if (!details.hasVersion) reject("sdp_version");
        if (!details.validFraming || !details.hasEnvelope || !details.hasAudio)
          reject("sdp_structure");
        return answer!;
      } catch (error) {
        if (error instanceof CallTransportError) throw error;
        const httpError =
          error instanceof OpenAI.APIError && typeof error.status === "number";
        throw new CallTransportError(
          signal.aborted ? "deadline" : httpError ? "provider" : "transport",
          signal.aborted
            ? callDiagnostic(
                response ? "sdp_deadline" : "create_deadline",
                response ? details : undefined,
              )
            : httpError
              ? providerDiagnostic("create_failed", error)
              : callDiagnostic(
                  response ? "sdp_transport" : "create_transport",
                  response ? details : undefined,
                ),
        );
      } finally {
        // Also cancel early header/MIME/Location rejections, before a reader exists.
        if (reader) {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        } else if (response?.body) await response.body.cancel().catch(() => {});
      }
    },
    attach(id, handlers) {
      const sdk = new OpenAIRealtimeWS(
        {
          callID: id,
          reconnect: false,
          options: {
            ...localTLS,
            maxPayload: callCaps.frameBytes,
            handshakeTimeout: callCaps.setupMilliseconds,
            perMessageDeflate: false,
          },
        },
        client,
      );
      sdk.on("error", (error) =>
        handlers.error(
          providerDiagnostic(
            error.error ? "sideband_provider" : "sideband_error",
            error,
          ),
        ),
      );
      sdk.on("event", handlers.event);
      sdk.socket.on("open", handlers.open);
      // With reconnect:false, lifecycle close is a native socket event.
      sdk.socket.on("close", handlers.close);
      return { send: (event) => sdk.send(event), close: () => sdk.close() };
    },
    async hangup(id) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        await client.realtime.calls.hangup(id, {
          signal: controller.signal,
          maxRetries: 0,
        });
      } finally {
        clearTimeout(timer);
        controller.abort();
      }
    },
  };
}
