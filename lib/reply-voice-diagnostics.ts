export const voicePhases = [
  "connecting",
  "session-configuring",
  "response-requested",
  "streaming",
  "completing",
] as const;
export const voiceCategories = [
  "connect",
  "transport",
  "closed",
  "deadline",
  "provider",
  "protocol",
  "content-mismatch",
  "limit",
] as const;
export type VoiceDiagnostic = {
  phase: (typeof voicePhases)[number];
  category: (typeof voiceCategories)[number];
  code:
    | "connection_failed"
    | "transport_failed"
    | "socket_closed"
    | "deadline_exceeded"
    | "provider_error"
    | "invalid_protocol"
    | "transcript_mismatch"
    | "output_limit";
};
export class VoiceFailure extends Error {
  constructor(readonly diagnostic: VoiceDiagnostic) {
    super(
      "AI voice outcome could not be confirmed. Read saved status; do not resend.",
    );
  }
}
export function safeVoiceDiagnostic(value: VoiceDiagnostic): VoiceDiagnostic {
  const codes = [
    "connection_failed",
    "transport_failed",
    "socket_closed",
    "deadline_exceeded",
    "provider_error",
    "invalid_protocol",
    "transcript_mismatch",
    "output_limit",
  ];
  if (
    !voicePhases.includes(value.phase) ||
    !voiceCategories.includes(value.category) ||
    !codes.includes(value.code)
  )
    throw new Error("Invalid voice diagnostic.");
  return { phase: value.phase, category: value.category, code: value.code };
}
