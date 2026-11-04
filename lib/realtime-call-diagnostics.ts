// Finite metadata only. Never persist provider messages, parameters, or payloads.
const causes = {
  setup_deadline: ["setup", "deadline"],
  setup_unconfirmed: ["setup", "protocol"],
  setup_unavailable: ["setup", "transport"],
  create_failed: ["create", "provider"],
  create_transport: ["create", "transport"],
  create_deadline: ["create", "deadline"],
  sdp_invalid: ["sdp", "protocol"], // Retained legacy code; never reinterpret old receipts.
  sdp_location: ["sdp", "protocol"],
  sdp_status: ["sdp", "protocol"],
  sdp_mime: ["sdp", "protocol"],
  sdp_response_missing: ["sdp", "protocol"],
  sdp_body_missing: ["sdp", "protocol"],
  sdp_empty: ["sdp", "protocol"],
  sdp_overflow: ["sdp", "protocol"],
  sdp_utf8: ["sdp", "protocol"],
  sdp_nul: ["sdp", "protocol"],
  sdp_version: ["sdp", "protocol"],
  sdp_structure: ["sdp", "protocol"],
  sdp_transport: ["sdp", "transport"],
  sdp_deadline: ["sdp", "deadline"],
  sideband_error: ["sideband", "transport"],
  sideband_provider: ["sideband", "provider"],
  sideband_closed: ["sideband", "closed"],
  session_changed: ["configuration", "configuration"],
  provider_error: ["response", "provider"],
  response_identity: ["response", "protocol"],
  input_identity: ["response", "protocol"],
  foreign_response: ["response", "ownership"],
  unexpected_response: ["response", "protocol"],
  response_incomplete: ["response", "protocol"],
  response_deadline: ["response", "deadline"],
  response_limit_or_context: ["response", "ownership"],
  protocol_or_context: ["active", "protocol"],
  context_or_deadline: ["active", "ownership"],
  termination_unconfirmed: ["termination", "transport"],
  locally_abandoned: ["termination", "closed"],
  process_interrupted: ["recovery", "transport"],
} as const;
export type DiagnosticCode = keyof typeof causes;
export const configurationFields = [
  "type",
  "model",
  "instructions",
  "max_output_tokens",
  "tool_choice",
  "tools",
  "output_modalities",
  "voice",
  "tracing",
  "input_transcription",
  "turn_detection",
  "create_response",
  "interrupt_response",
  "eagerness",
  "threshold",
  "prefix_padding_ms",
  "silence_duration_ms",
] as const;
export type ConfigurationField = (typeof configurationFields)[number];
const providerCodes = [
  "invalid_request_error",
  "invalid_value",
  "unknown_parameter",
  "missing_required_parameter",
  "rate_limit_exceeded",
  "insufficient_quota",
  "model_not_found",
  "authentication_error",
  "invalid_api_key",
  "permission_denied",
  "server_error",
  "session_expired",
] as const;
const statuses = [
  200, 201, 202, 204, 400, 401, 403, 404, 408, 409, 413, 422, 429, 500, 502,
  503, 504,
];
export const responseMimeClasses = [
  "application/sdp",
  "text/plain",
  "application/json",
  "text/html",
  "missing",
  "other",
] as const;
export const diagnosticByteCap = 131073; // Answer cap + one: overflow counts saturate here.
const structureFlags = [
  "bodyComplete",
  "hasVersion",
  "hasNul",
  "validFraming",
  "hasEnvelope",
  "hasAudio",
] as const;
export type DiagnosticDetails = {
  field?: unknown;
  status?: unknown;
  providerCode?: unknown;
  mime?: unknown;
  bytesRead?: unknown;
} & Partial<Record<(typeof structureFlags)[number], unknown>>;
export function callDiagnostic(
  code: DiagnosticCode,
  details?: DiagnosticDetails,
) {
  const [phase, category] = causes[code];
  return {
    phase,
    category,
    code,
    ...(responseMimeClasses.includes(
      details?.mime as (typeof responseMimeClasses)[number],
    )
      ? { mime: details!.mime as (typeof responseMimeClasses)[number] }
      : {}),
    ...(typeof details?.bytesRead === "number" &&
    Number.isSafeInteger(details.bytesRead) &&
    details.bytesRead >= 0
      ? { bytesRead: Math.min(details.bytesRead, diagnosticByteCap) }
      : {}),
    ...(Object.fromEntries(
      structureFlags
        .filter((key) => typeof details?.[key] === "boolean")
        .map((key) => [key, details![key] as boolean]),
    ) as Partial<Record<(typeof structureFlags)[number], boolean>>),
    ...(configurationFields.includes(details?.field as ConfigurationField)
      ? { field: details!.field as ConfigurationField }
      : {}),
    ...(typeof details?.status === "number" && statuses.includes(details.status)
      ? { status: details.status }
      : {}),
    ...(providerCodes.includes(
      details?.providerCode as (typeof providerCodes)[number],
    )
      ? {
          providerCode: details!.providerCode as (typeof providerCodes)[number],
        }
      : {}),
  };
}
export type CallDiagnostic = ReturnType<typeof callDiagnostic>;
// SDK HTTP errors expose status/code; SDK WS errors expose error.code. Ignore all other fields.
export function providerDiagnostic(
  code: DiagnosticCode,
  error: unknown,
): CallDiagnostic {
  const value =
    error && typeof error === "object"
      ? (error as Record<string, unknown>)
      : {};
  const nested =
    value.error && typeof value.error === "object"
      ? (value.error as Record<string, unknown>)
      : {};
  return callDiagnostic(code, {
    status: value.status,
    providerCode: nested.code ?? value.code,
  });
}
