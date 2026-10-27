import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { db, setPreferences } from "../lib/db";
import {
  reserveManualMeaning,
  manualMeaningJob,
  readManualMeaning,
  meaningJobDigest,
} from "../lib/manual-meaning-store";
import { suggestManualMeaning } from "../lib/manual-meanings";
import { captureLevel, setProfileLevel, savedLevel } from "../lib/level-store";
import {
  reservePaidJob,
  dispatchPaidJob,
  markPaidUnknown,
  finishPaidJob,
} from "../lib/lesson-store";
const pair = { learning: "Czech", native: "English" } as const,
  phase = process.argv[2],
  file = join(process.env.WORDGROVE_DATA_DIR!, "manual-ids.json");
if (phase === "seed") {
  setPreferences(pair);
  const c = captureLevel(db, pair);
  setProfileLevel(db, c.profileId, "A1", c.levelRevision);
  const ids = Array.from({ length: 4 }, () => randomUUID());
  ids.forEach((id, i) => {
    const owner = reserveManualMeaning(
      db,
      { requestId: id, term: `word${i}`, consent: true },
      pair,
    );
    if (!i) return;
    const job = reservePaidJob(
      db,
      owner.id,
      "manual-meaning",
      "1",
      meaningJobDigest(owner, savedLevel(db, owner.id)!),
      pair,
      [],
    );
    if (i > 1) {
      dispatchPaidJob(db, job.id);
      if (i === 2) markPaidUnknown(db, job.id);
      else
        finishPaidJob(
          db,
          job.id,
          { suggestions: [], note: "No suggestion." },
          null,
          () => {},
        );
    }
  });
  setProfileLevel(db, c.profileId, "C1", captureLevel(db, pair).levelRevision);
  writeFileSync(file, JSON.stringify(ids));
  console.log(
    JSON.stringify({
      version: db.pragma("user_version", { simple: true }),
      states: ids.map((id) => readManualMeaning(db, id, pair)!.state),
    }),
  );
} else {
  const ids = JSON.parse(readFileSync(file, "utf8")) as string[];
  let calls = 0;
  for (const [i, id] of ids.entries())
    await suggestManualMeaning(
      db,
      id,
      `word${i}`,
      pair,
      true,
      undefined,
      async (owner, context) => {
        calls++;
        if (context.level !== "A1") throw new Error("Frozen level lost");
        return {
          result: { suggestions: [], note: "No suggestions." },
          requestId: null,
          input: 0,
          output: 0,
        };
      },
    );
  console.log(
    JSON.stringify({
      calls,
      current: captureLevel(db, pair).level,
      states: ids.map((id) => readManualMeaning(db, id, pair)!.state),
    }),
  );
}
