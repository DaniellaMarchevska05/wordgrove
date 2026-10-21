import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("a new Node process recovers application data AND LangGraph context", () => {
  const dir = mkdtempSync(join(tmpdir(), "wordgrove-restart-"));
  const run = (args: string[]) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        ["--import", "tsx", "tests/restart-worker.ts", ...args],
        { env: { ...process.env, WORDGROVE_DATA_DIR: dir }, encoding: "utf8" },
      )
        .trim()
        .split("\n")
        .at(-1)!,
    );
  const first = run(["first"]);
  const second = run(["second", first.id]);
  assert.equal(second.total, 1);
  assert.equal(second.xp, 5);
  assert.equal(second.history.length, 2);
  // This phrase comes from recovered graph messages, not the UI transcript table.
  assert.match(second.reply, /Earlier you said: “I love quiet gardens\./);
  console.log(
    `Restart verified: two separate Node processes, same on-disk directory, stable server-issued thread, vocabulary=1, XP=5, restored transcript=2 and checkpoint context.`,
  );
});
