import type Database from "better-sqlite3";
import { numericUsage } from "./realtime-call-store";
export type RequestUsage = {
  kind: "request";
  id: string;
  operation: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  latency: number;
  success: number;
  created: number;
};
export type CallUsage = {
  kind: "voice-call";
  id: string;
  operation: "voice-call";
  model: string;
  created: number;
  transportState: string;
  responseCount: number;
  input_tokens: number | null;
  output_tokens: number | null;
  responseUsageComplete: boolean;
  callBillingAvailable: false;
  latency: null;
};
export type UsageEntry = RequestUsage | CallUsage;
export function recentUsage(db: Database.Database): UsageEntry[] {
  const legacy = (
    db
      .prepare("SELECT * FROM usage ORDER BY created DESC,id DESC LIMIT 50")
      .all() as Omit<RequestUsage, "kind">[]
  ).map((row) => ({ ...row, kind: "request" as const }));
  const calls = db
    .prepare(
      "SELECT id,created,state,config FROM realtime_calls WHERE request_digest IS NOT NULL ORDER BY created DESC,id DESC LIMIT 50",
    )
    .all() as {
    id: string;
    created: number;
    state: string;
    config: string | null;
  }[];
  const projected: CallUsage[] = calls.map((call) => {
    const rows = db
      .prepare(
        "SELECT state,usage FROM realtime_call_responses WHERE owner_id=? AND state<>'queued' ORDER BY created,rowid",
      )
      .all(call.id) as { state: string; usage: string | null }[];
    const recorded = rows.map((row) => {
      try {
        return numericUsage(JSON.parse(row.usage || "null"));
      } catch {
        return null;
      }
    });
    const available = recorded.filter((row) => row !== null);
    let model = "";
    try {
      const value = JSON.parse(call.config || "null")?.model;
      if (typeof value === "string") model = value;
    } catch {}
    return {
      kind: "voice-call",
      id: `voice-call:${call.id}`,
      operation: "voice-call",
      created: call.created,
      model,
      transportState: call.state,
      responseCount: rows.length,
      input_tokens: available.length
        ? available.reduce((sum, row) => sum + row.input_tokens!, 0)
        : null,
      output_tokens: available.length
        ? available.reduce((sum, row) => sum + row.output_tokens!, 0)
        : null,
      responseUsageComplete:
        rows.length > 0 &&
        available.length === rows.length &&
        rows.every((row) =>
          ["completed", "cancelled", "failed", "incomplete"].includes(
            row.state,
          ),
        ),
      callBillingAvailable: false,
      latency: null,
    };
  });
  return [...legacy, ...projected]
    .sort(
      (a, b) =>
        b.created - a.created || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
    )
    .slice(0, 50);
}
