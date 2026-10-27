import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

for (const version of [1, 2, 3, 4])
  test(`populated v${version} and actual tutor checkpoints survive additive v10 migration and process restart`, () => {
    const dir = mkdtempSync(join(tmpdir(), `pippa-v${version}-upgrade-`));
    const run = (phase: string) =>
      JSON.parse(
        execFileSync(
          process.execPath,
          ["--import", "tsx", "tests/migration-worker.ts", phase],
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
    const legacy = run(`v${version}`),
      upgraded = run("upgrade"),
      restarted = run("restart");
    assert.equal(legacy.version, version);
    assert.equal(upgraded.version, 10);
    assert.equal(restarted.version, 10);
    assert.deepEqual(
      upgraded.snapshot,
      legacy.snapshot,
      "All nine legacy tables and any v2 additions stay unchanged on migration.",
    );
    assert.deepEqual(
      upgraded.checkpoints,
      legacy.checkpoints,
      "Checkpoint records remain unchanged before new tutor interaction.",
    );
    assert.equal(upgraded.history.length, 2);
    assert.match(
      upgraded.reply,
      /Earlier you said: “The little chicken remembers the blue notebook\./,
    );
    assert.equal(
      upgraded.initial.established,
      version >= 3 ? 1 : 0,
      "Historical intervals/counts cannot backfill reward evidence.",
    );
    assert.equal(upgraded.companion.established, 1);
    assert.equal(upgraded.companion.expressionDays, version >= 3 ? 6 : 3);
    assert.equal(upgraded.companion.selected, "embroidery");
    assert.deepEqual(restarted.companion, upgraded.companion);
    assert.equal(upgraded.xp, 65);
    assert.equal(restarted.xp, 65);
    assert.equal(restarted.words, version === 4 ? 3 : 2);
    assert.equal(restarted.history, 4);
    assert.equal(restarted.legacyExtra.length, version >= 2 ? 2 : 0);
    assert.deepEqual(restarted.resumed, {
      cursor: 1,
      kind: "match",
      receipts: 1,
      stale: false,
    });
    assert.equal(restarted.paidState, "unknown");
    assert.equal(
      restarted.legacyResume,
      version === 4 ? "legacy-recall" : null,
    );
    console.log(
      `v${version} -> v10: three separate Node processes, all legacy rows/checkpoints preserved, checkpoint-only phrase recalled, outfit/rewards survive deletion/restart; no bonus XP.`,
    );
  });
