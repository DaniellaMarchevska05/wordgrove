import { HttpError } from "./security";
export type ImportStage = "provider" | "response" | "assessment";
const failures = {
  IMPORT_AUTH: [
    502,
    "OpenAI rejected the server credentials. Check the server API key and project access before another import.",
  ],
  IMPORT_ACCESS: [
    502,
    "OpenAI denied access to this request. Check the server project's model and regional permissions.",
  ],
  IMPORT_BILLING: [
    502,
    "The provider reported an exhausted credit, spending or usage allowance. Check the project's billing/limits before another import.",
  ],
  IMPORT_RATE_LIMIT: [
    429,
    "The provider rate-limited this import. Wait before choosing another request; nothing was automatically retried.",
  ],
  IMPORT_TIMEOUT: [
    504,
    "The import timed out. Provider processing may have occurred, but no preview was confirmed. Nothing was automatically retried.",
  ],
  IMPORT_PROVIDER_SCHEMA: [
    502,
    "The provider rejected the configured structured-output request. No preview was created; this is a server/model configuration issue.",
  ],
  IMPORT_MODEL: [
    502,
    "The configured provider model was not available. Check server model access before another import.",
  ],
  IMPORT_PROVIDER_REQUEST: [
    502,
    "The provider rejected this import request. Check the selected file/model configuration. Your saved words are unchanged.",
  ],
  IMPORT_PROVIDER_UNAVAILABLE: [
    503,
    "The provider could not complete this import. No preview was confirmed and nothing was automatically retried.",
  ],
  IMPORT_RESPONSE_UNUSABLE: [
    502,
    "The AI returned no usable spelling-review result. It may have declined or the response could not be parsed. No preview was created; use manual entry or explicitly choose another paid import.",
  ],
  IMPORT_RESPONSE_SCHEMA: [
    502,
    "The AI response did not match the required spelling-review format. No preview was created. Add words manually or explicitly choose another paid import.",
  ],
  IMPORT_RESPONSE_REFUSED: [
    502,
    "The provider declined to produce this import. No preview was created; your saved words are unchanged.",
  ],
  IMPORT_RESPONSE_TRUNCATED: [
    502,
    "The AI response ended before completion. No partial preview was used. Add words manually or explicitly choose another paid import.",
  ],
} as const;
export type ImportFailureCode = keyof typeof failures;
export class ImportFailure extends HttpError {
  constructor(
    public code: ImportFailureCode,
    public stage: ImportStage,
  ) {
    const [status, message] = failures[code];
    super(status, message);
  }
}
export function classifyImportError(
  error: unknown,
  stage: ImportStage = "provider",
): ImportFailure {
  if (error instanceof ImportFailure) return error;
  const e: {
    status?: unknown;
    code?: unknown;
    name?: unknown;
    constructor?: { name?: unknown };
  } =
    error && typeof error === "object"
      ? (error as {
          status?: unknown;
          code?: unknown;
          name?: unknown;
          constructor?: { name?: unknown };
        })
      : {};
  const names = [e.name, e.constructor?.name];
  const is = (...allowed: string[]) =>
    names.some((n) => typeof n === "string" && allowed.includes(n));
  if (is("LengthFinishReasonError"))
    return new ImportFailure("IMPORT_RESPONSE_TRUNCATED", "response");
  if (is("ContentFilterFinishReasonError"))
    return new ImportFailure("IMPORT_RESPONSE_REFUSED", "response");
  if (
    is(
      "ZodError",
      "$ZodError",
      "OutputParserException",
      "StructuredOutputParserError",
      "SyntaxError",
    )
  )
    return new ImportFailure("IMPORT_RESPONSE_SCHEMA", "response");
  if (
    is(
      "AbortError",
      "TimeoutError",
      "APIConnectionTimeoutError",
      "APITimeoutError",
    )
  )
    return new ImportFailure("IMPORT_TIMEOUT", "provider");
  const status = typeof e.status === "number" ? e.status : 0,
    code = typeof e.code === "string" ? e.code : "";
  if (status === 401) return new ImportFailure("IMPORT_AUTH", "provider");
  if (status === 403) return new ImportFailure("IMPORT_ACCESS", "provider");
  if (
    [
      "insufficient_quota",
      "credit_balance_exhausted",
      "organization_spend_limit_exceeded",
      "project_spend_limit_exceeded",
      "organization_usage_limit_exceeded",
      "billing_hard_limit_reached",
    ].includes(code)
  )
    return new ImportFailure("IMPORT_BILLING", "provider");
  if (status === 429) return new ImportFailure("IMPORT_RATE_LIMIT", "provider");
  if (
    [
      "invalid_json_schema",
      "invalid_schema",
      "unsupported_response_format",
    ].includes(code)
  )
    return new ImportFailure("IMPORT_PROVIDER_SCHEMA", "provider");
  if (status === 404 || code === "model_not_found")
    return new ImportFailure("IMPORT_MODEL", "provider");
  if (status === 400 || status === 422)
    return new ImportFailure("IMPORT_PROVIDER_REQUEST", "provider");
  return new ImportFailure(
    stage === "provider"
      ? "IMPORT_PROVIDER_UNAVAILABLE"
      : "IMPORT_RESPONSE_UNUSABLE",
    stage === "provider" ? "provider" : "response",
  );
}
export const assessmentCodes = [
  "UNCHANGED_SUGGESTION_FILLED",
  "SPELLING_CONFLICT",
  "UNCERTAIN_CONTENT",
  "MISSING_MEANING",
  "MISSING_TARGET",
  "MISSING_CONTEXT",
] as const;
export type AssessmentCode = (typeof assessmentCodes)[number];
export class ImportAssessmentError extends Error {
  constructor(public code: AssessmentCode) {
    super("Import assessment requires manual review.");
  }
}
// Log only values selected from application allowlists. Never pass through an
// SDK error, name, body, message, issue path/value, source text or credentials.
export function reportImportDiagnostic(
  stage: ImportStage,
  code: ImportFailureCode | AssessmentCode,
  row?: number,
) {
  if (!["provider", "response", "assessment"].includes(stage)) return;
  if (
    !Object.hasOwn(failures, code) &&
    !assessmentCodes.includes(code as AssessmentCode)
  )
    return;
  console.warn(
    "wordgrove.import",
    JSON.stringify({
      stage,
      code,
      ...(Number.isInteger(row) && row! >= 1 && row! <= 20 ? { row } : {}),
    }),
  );
}
