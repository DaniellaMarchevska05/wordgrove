import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("three process restart preserves owner-only/reserved A1 work and never resends unknown/succeeded jobs", () => {
  const dir = mkdtempSync(join(tmpdir(), "meaning-restart-"));
  const run = (phase: string) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        ["--import", "tsx", "tests/manual-meaning-restart-worker.ts", phase],
        {
          env: {
            ...process.env,
            WORDGROVE_DATA_DIR: dir,
            OPENAI_API_KEY: "",
            LANGFUSE_PUBLIC_KEY: "",
            LANGFUSE_SECRET_KEY: "",
          },
          encoding: "utf8",
        },
      )
        .trim()
        .split("\n")
        .at(-1)!,
    );
  assert.deepEqual(run("seed"), {
    version: 10,
    states: ["reserved", "reserved", "unknown", "succeeded"],
  });
  assert.deepEqual(run("resume"), {
    calls: 2,
    current: "C1",
    states: ["succeeded", "succeeded", "unknown", "succeeded"],
  });
  assert.deepEqual(run("again"), {
    calls: 0,
    current: "C1",
    states: ["succeeded", "succeeded", "unknown", "succeeded"],
  });
});
