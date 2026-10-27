import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
for (const version of [5, 6, 7, 8, 9])
  test(`populated v${version} preserves original rows/checkpoints through profile upgrade and restart without reassigning legacy ownership`, () => {
    const dir = mkdtempSync(join(tmpdir(), `profiles-v${version}-`));
    const run = (phase: string) =>
      JSON.parse(
        execFileSync(
          process.execPath,
          ["--import", "tsx", "tests/profile-migration-worker.ts", phase],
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
    const seed = run(`seed${version}`),
      up = run("upgrade"),
      restart = run("restart");
    assert.equal(seed.version, version);
    if (version === 8) {
      // 35 app tables plus the two preserved inert v2 tables in this historical fixture.
      assert.equal(Object.keys(seed.snapshot).length, 37);
      assert.equal(seed.snapshot.manual_meaning_requests, undefined);
    }
    if (version === 9) {
      assert.equal(Object.keys(seed.snapshot).length, 38);
      assert.equal(seed.snapshot.vocabulary_sets, undefined);
      assert.equal(seed.snapshot.manual_meaning_requests.rows.length, 1);
    }
    assert.equal(up.version, 10);
    assert.deepEqual(up.original, seed.snapshot);
    assert.deepEqual(up.unchangedCheckpoints, seed.checkpoints);
    assert.equal(up.denied, true);
    assert.match(up.reply, /blue notebook/);
    assert.equal(restart.version, 10);
    assert.deepEqual(restart.levelRecovery, {
      before: "reserved",
      frozen: "A1",
      current: "A2",
      calls: 1,
      state: "succeeded",
    });
    assert.deepEqual(restart.namedSets, {
      empty: 0,
      populated: 1,
      receiptRevision: 2,
    });
    assert.equal(restart.active, restart.ids.other);
    assert.equal(restart.legacyDenied, true);
    assert.equal(restart.unownedDenied, true);
    assert.equal(restart.czechMessages, 2);
    assert.equal(restart.legacyMessages, 4);
    assert.equal(restart.cursor, 1);
    assert.equal(restart.receipts, version >= 6 ? 2 : 1);
    assert.equal(restart.firstCorrect, false);
  });
