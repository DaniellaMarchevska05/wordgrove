import {
  callDiagnostic,
  providerDiagnostic,
  type CallDiagnostic,
  type DiagnosticCode,
  type ConfigurationField,
} from "./realtime-call-diagnostics";
import type Database from "better-sqlite3";
import type {
  RealtimeServerEvent,
  SessionUpdateEvent,
  RealtimeSessionCreateRequest,
} from "openai/resources/realtime/realtime";
import type { NamedTutorContext } from "./tutor-vocabulary";
import { db } from "./db";
import {
  CallError,
  callById,
  callStatus,
  claimCall,
  completeResponse,
  markCallUnknown,
  nextResponse,
  observeResponse,
  queueInput,
  readCall,
  releaseCall,
  requestCallEnd,
  reserveCall,
  validateCall,
  type CallOwner,
  type callCaps,
} from "./realtime-call-store";
import {
  CallTransportError,
  realtimeTransport,
  type CallSocket,
  type CallTransport,
} from "./realtime-call-transport";

type Db = Database.Database;
const identifier = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9_-]{1,200}$/.test(value);
// Only mutable, documented fields. /calls already froze model, voice and tracing.
export function verificationUpdate() {
  return {
    type: "session.update",
    session: { type: "realtime", tools: [], tool_choice: "none" },
  } satisfies SessionUpdateEvent;
}
export function configurationMismatch(
  actual: RealtimeSessionCreateRequest,
  expected: RealtimeSessionCreateRequest,
): ConfigurationField | undefined {
  const vad = actual.audio?.input?.turn_detection;
  const frozenVad = expected.audio?.input?.turn_detection;
  const checks: [ConfigurationField, boolean][] = [
    ["type", actual.type === "realtime"],
    ["model", actual.model === expected.model],
    ["instructions", actual.instructions === expected.instructions],
    [
      "max_output_tokens",
      actual.max_output_tokens === expected.max_output_tokens,
    ],
    ["tool_choice", actual.tool_choice === "none"],
    ["tools", Array.isArray(actual.tools) && actual.tools.length === 0],
    [
      "output_modalities",
      actual.output_modalities?.length === 1 &&
        actual.output_modalities[0] === "audio",
    ],
    ["voice", actual.audio?.output?.voice === expected.audio?.output?.voice],
    ["tracing", actual.tracing == null],
    ["input_transcription", actual.audio?.input?.transcription == null],
    ["turn_detection", !!frozenVad && vad?.type === frozenVad.type],
    ["create_response", vad?.create_response === false],
    ["interrupt_response", vad?.interrupt_response === true],
    [
      "eagerness",
      frozenVad?.type !== "semantic_vad" ||
        (vad?.type === "semantic_vad" && vad.eagerness === frozenVad.eagerness),
    ],
    [
      "threshold",
      frozenVad?.type !== "server_vad" ||
        (vad?.type === "server_vad" &&
          typeof vad.threshold === "number" &&
          vad.threshold === frozenVad.threshold),
    ],
    [
      "prefix_padding_ms",
      frozenVad?.type !== "server_vad" ||
        (vad?.type === "server_vad" &&
          typeof vad.prefix_padding_ms === "number" &&
          vad.prefix_padding_ms === frozenVad.prefix_padding_ms),
    ],
    [
      "silence_duration_ms",
      frozenVad?.type !== "server_vad" ||
        (vad?.type === "server_vad" &&
          typeof vad.silence_duration_ms === "number" &&
          vad.silence_duration_ms === frozenVad.silence_duration_ms),
    ],
  ];
  return checks.find(([, valid]) => !valid)?.[0];
}
export function matchesConfiguration(
  actual: RealtimeSessionCreateRequest,
  expected: RealtimeSessionCreateRequest,
) {
  return configurationMismatch(actual, expected) === undefined;
}
class ManagedCall {
  socket?: CallSocket;
  ended = false;
  ready = false;
  speech = new Set<string>();
  finishedSpeech = new Set<string>();
  output = new Set<string>();
  finishedOutput = new Set<string>();
  setupSettled = false;
  setup = new AbortController();
  watcher?: ReturnType<typeof setInterval>;
  responseTimer?: ReturnType<typeof setTimeout>;
  currentResponse?: { intent: string; remote?: string };
  termination?: Promise<void>;
  terminationAttempts = 0;
  private acceptReady?: () => void;
  private rejectReady?: (error: Error) => void;
  constructor(
    readonly store: Db,
    readonly owner: CallOwner,
    readonly transport: CallTransport,
    readonly retired: () => void = () => {},
  ) {}
  disposeIfSettled() {
    if (!this.setupSettled || this.latest().live || this.termination) return;
    if (this.watcher) clearInterval(this.watcher);
    if (this.responseTimer) clearTimeout(this.responseTimer);
    this.socket?.close();
    this.socket = undefined;
    this.retired();
  }
  latest() {
    return callById(this.store, this.owner.id);
  }
  async begin(sdp: string) {
    const caps = JSON.parse(this.owner.caps) as typeof callCaps;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
        this.ended = true;
        this.setup.abort();
        markCallUnknown(this.store, this.owner.id, "setup_deadline");
        this.rejectReady?.(
          new CallError(409, "Voice connection was not confirmed."),
        );
        void this.terminate();
        reject(new CallError(409, "Voice connection was not confirmed."));
      }, caps.setupMilliseconds);
    });
    const work = (async () => {
      try {
        const config = JSON.parse(
          this.owner.config!,
        ) as RealtimeSessionCreateRequest;
        const answer = await this.transport.create(
          sdp,
          config,
          this.setup.signal,
          (remote) => {
            this.store
              .prepare(
                "UPDATE realtime_calls SET remote_id=? WHERE id=? AND remote_id IS NULL",
              )
              .run(remote, this.owner.id);
            if (this.ended || this.latest().end_requested)
              void this.terminate();
          },
        );
        if (this.ended || this.latest().end_requested)
          throw new CallError(409, "Voice call ended during setup.");
        const checked = new Promise<void>((resolve, reject) => {
          this.acceptReady = resolve;
          this.rejectReady = reject;
        });
        this.socket = this.transport.attach(this.latest().remote_id!, {
          open: () => {
            if (this.ended) return void this.terminate();
            this.socket?.send(verificationUpdate());
          },
          event: (event) => this.event(event),
          error: (diagnostic) => this.fail(diagnostic),
          close: () => {
            if (!this.ended) this.fail("sideband_closed");
          },
        });
        await checked;
        validateCall(this.store, this.owner);
        if (this.ended)
          throw new CallError(409, "Voice call ended during setup.");
        this.store
          .prepare(
            "UPDATE realtime_calls SET state='active',answer_exposed=1,setup_settled=1 WHERE id=? AND end_requested=0",
          )
          .run(this.owner.id);
        this.setupSettled = true;
        this.watcher = setInterval(() => {
          if (this.ended) return;
          try {
            validateCall(this.store, this.owner);
          } catch {
            this.fail("context_or_deadline");
          }
        }, 1000);
        this.watcher.unref?.();
        return answer;
      } catch (error) {
        this.ended = true;
        markCallUnknown(
          this.store,
          this.owner.id,
          error instanceof CallTransportError
            ? error.diagnostic
            : "setup_unconfirmed",
        );
        await this.terminate();
        throw error;
      } finally {
        this.setupSettled = true;
        this.store
          .prepare("UPDATE realtime_calls SET setup_settled=1 WHERE id=?")
          .run(this.owner.id);
        const current = this.latest();
        if (this.ended && !current.remote_id && !current.answer_exposed)
          releaseCall(this.store, this.owner.id, false);
        this.disposeIfSettled();
      }
    })();
    try {
      return await Promise.race([work, deadline]);
    } finally {
      if (timeout) clearTimeout(timeout);
      if (this.ended) this.setup.abort();
    }
  }
  fail(diagnostic: DiagnosticCode | CallDiagnostic) {
    if (this.ended) return;
    markCallUnknown(this.store, this.owner.id, diagnostic);
    this.ended = true;
    this.setup.abort();
    this.rejectReady?.(new CallError(409, "Voice connection was interrupted."));
    void this.terminate();
  }
  event(event: RealtimeServerEvent) {
    try {
      // Terminal receipts are still accepted while hangup drains; never trust browser reports.
      if (event.type === "response.created" || event.type === "response.done") {
        const response = event.response;
        if (!identifier(response.id)) return this.fail("response_identity");
        const intent = response.metadata?.wordgrove_intent;
        const observed =
          event.type === "response.done"
            ? completeResponse(
                this.store,
                this.owner,
                response.id,
                typeof intent === "string" ? intent : undefined,
                response.status ?? "unknown",
                response.usage,
              )
            : observeResponse(
                this.store,
                this.owner,
                response.id,
                typeof intent === "string" ? intent : undefined,
              );
        if (!observed.expected) return this.fail("unexpected_response");
        const current = this.currentResponse;
        const matchesCurrent =
          current?.intent === observed.response.id &&
          (!current.remote || current.remote === response.id);
        if (matchesCurrent) current.remote = response.id;
        // A replay is not a new terminal receipt and cannot affect another deadline.
        if (
          event.type === "response.done" &&
          "adopted" in observed &&
          observed.adopted &&
          matchesCurrent
        ) {
          if (this.responseTimer) clearTimeout(this.responseTimer);
          this.responseTimer = undefined;
          this.currentResponse = undefined;
          if (!["completed", "cancelled"].includes(response.status ?? ""))
            return this.fail("response_incomplete");
          this.drain();
        }
        return;
      }
      if (this.ended) return;
      if (event.type === "session.updated") {
        const field =
          event.session.type !== "realtime"
            ? "type"
            : configurationMismatch(
                event.session,
                JSON.parse(this.owner.config!),
              );
        if (field)
          return this.fail(callDiagnostic("session_changed", { field }));
        this.ready = true;
        this.acceptReady?.();
        return;
      }
      if (event.type === "error")
        return this.fail(
          providerDiagnostic(
            this.ready ? "provider_error" : "sideband_provider",
            event,
          ),
        );
      if (event.type === "input_audio_buffer.speech_started") {
        if (!identifier(event.item_id)) return this.fail("input_identity");
        if (!this.finishedSpeech.has(event.item_id))
          this.speech.add(event.item_id);
        return;
      }
      if (event.type === "input_audio_buffer.speech_stopped") {
        this.finishedSpeech.add(event.item_id);
        this.speech.delete(event.item_id);
        this.drain();
        return;
      }
      if (event.type === "input_audio_buffer.committed") {
        if (!identifier(event.item_id)) return this.fail("input_identity");
        validateCall(this.store, this.owner);
        queueInput(this.store, this.owner, event.item_id);
        this.drain();
        return;
      }
      if (event.type === "output_audio_buffer.started") {
        if (!this.finishedOutput.has(event.response_id))
          this.output.add(event.response_id);
        return;
      }
      if (
        event.type === "output_audio_buffer.stopped" ||
        event.type === "output_audio_buffer.cleared"
      ) {
        this.finishedOutput.add(event.response_id);
        this.output.delete(event.response_id);
        this.drain();
      }
    } catch {
      this.fail("protocol_or_context");
    }
  }
  drain() {
    if (
      this.ended ||
      !this.ready ||
      this.speech.size > 0 ||
      this.output.size > 0
    )
      return;
    try {
      const intent = nextResponse(this.store, this.owner);
      if (!intent) return;
      // The durable 'sending' intent exists before this single, non-retried send.
      const caps = JSON.parse(this.owner.caps) as typeof callCaps;
      this.currentResponse = { intent: intent.id };
      this.responseTimer = setTimeout(
        () => this.fail("response_deadline"),
        caps.responseMilliseconds,
      );
      this.responseTimer.unref?.();
      this.socket!.send({
        type: "response.create",
        event_id: intent.id,
        response: {
          metadata: { wordgrove_intent: intent.id },
          output_modalities: ["audio"],
          max_output_tokens: caps.outputTokens,
          tools: [],
          tool_choice: "none",
        },
      });
    } catch {
      this.fail("response_limit_or_context");
    }
  }
  async end() {
    this.ended = true;
    this.setup.abort();
    this.rejectReady?.(new CallError(409, "Voice call ended."));
    await this.terminate();
    const current = this.latest();
    if (this.setupSettled && !current.remote_id && !current.answer_exposed)
      releaseCall(this.store, this.owner.id, false);
    this.disposeIfSettled();
  }
  async terminate() {
    if (this.watcher) clearInterval(this.watcher);
    if (this.responseTimer) clearTimeout(this.responseTimer);
    const current = this.latest();
    if (!current.remote_id) return;
    if (this.termination) return this.termination;
    if (current.state === "closed" && !current.live) return;
    this.terminationAttempts++;
    this.store
      .prepare(
        "UPDATE realtime_calls SET state='ending',end_requested=1 WHERE id=?",
      )
      .run(this.owner.id);
    this.termination = (async () => {
      try {
        await this.transport.hangup(current.remote_id!);
        releaseCall(this.store, this.owner.id, true);
      } catch {
        markCallUnknown(this.store, this.owner.id, "termination_unconfirmed");
        this.store
          .prepare("UPDATE realtime_calls SET state='uncertain' WHERE id=?")
          .run(this.owner.id);
      } finally {
        this.socket?.close();
        this.termination = undefined;
      }
    })();
    await this.termination;
    this.disposeIfSettled();
    if (this.latest().live && this.terminationAttempts < 3) {
      const timer = setTimeout(() => void this.terminate(), 1000);
      timer.unref?.();
    }
  }
}
export class CallRuntime {
  readonly calls = new Map<string, ManagedCall>();
  constructor(
    readonly store: Db,
    readonly transport: () => CallTransport = realtimeTransport,
  ) {}
  async start(
    profile: string,
    id: string,
    selection: NamedTutorContext,
    sdp: string,
  ) {
    const { owner, fresh } = reserveCall(
      this.store,
      profile,
      id,
      selection,
      sdp,
    );
    if (!fresh) return { status: callStatus(this.store, profile, id) };
    let manager: ManagedCall | undefined;
    try {
      // A transport is created only for an explicitly reserved request, never a GET.
      const transport = this.transport();
      claimCall(this.store, owner);
      manager = new ManagedCall(this.store, owner, transport, () =>
        this.calls.delete(id),
      );
      this.calls.set(id, manager);
      const answer = await manager.begin(sdp);
      return { status: callStatus(this.store, profile, id), sdp: answer };
    } catch {
      if (!manager) {
        markCallUnknown(this.store, id, "setup_unavailable");
        releaseCall(this.store, id, false);
      }
      return { status: callStatus(this.store, profile, id) };
    }
  }
  async end(profile: string, id: string, abandon = false) {
    const owner = requestCallEnd(this.store, profile, id);
    // No create was ever reserved: End is a settled local tombstone, not uncertain hangup.
    if (owner.request_digest === null)
      return callStatus(this.store, profile, id);
    let manager = this.calls.get(id);
    if (!manager && owner.remote_id && owner.live) {
      manager = new ManagedCall(this.store, owner, this.transport(), () =>
        this.calls.delete(id),
      );
      manager.setupSettled = true;
      this.calls.set(id, manager);
    }
    if (manager) await manager.end();
    else if (!owner.remote_id && owner.setup_settled)
      releaseCall(this.store, id, false);
    const latest = readCall(this.store, profile, id)!;
    if (
      abandon &&
      latest.end_requested &&
      latest.local_closed &&
      latest.setup_settled
    ) {
      markCallUnknown(this.store, id, "locally_abandoned");
      releaseCall(this.store, id, false);
      manager?.disposeIfSettled();
    }
    return callStatus(this.store, profile, id);
  }
  async reconcileStartup() {
    const rows = this.store
      .prepare("SELECT * FROM realtime_calls WHERE live=1")
      .all() as CallOwner[];
    for (const owner of rows) {
      markCallUnknown(this.store, owner.id, "process_interrupted");
      this.store
        .prepare(
          "UPDATE realtime_calls SET end_requested=1,setup_settled=1 WHERE id=?",
        )
        .run(owner.id);
      if (owner.remote_id) {
        try {
          const manager = new ManagedCall(
            this.store,
            owner,
            this.transport(),
            () => this.calls.delete(owner.id),
          );
          manager.setupSettled = true;
          this.calls.set(owner.id, manager);
          await manager.end();
        } catch {
          /* Key unavailable: explicit End can retry termination later. */
        }
      } else if (!owner.answer_exposed)
        releaseCall(this.store, owner.id, false);
    }
  }
}
const globals = globalThis as unknown as {
  wordgroveCalls?: CallRuntime;
  wordgroveCallsStartup?: Promise<void>;
};
export const callRuntime = () =>
  (globals.wordgroveCalls ??= new CallRuntime(db));
export function initializeRealtimeCalls() {
  return (globals.wordgroveCallsStartup ??= callRuntime().reconcileStartup());
}
