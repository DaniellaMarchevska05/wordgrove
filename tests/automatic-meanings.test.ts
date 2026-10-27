import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { seedLegacyMeaning } from "./helpers/manual-meaning-v1";
import { automaticMeaningId } from "../lib/manual-meaning-key";
process.env.WORDGROVE_DATA_DIR = mkdtempSync(
  join(tmpdir(), "automatic-meanings-"),
);
process.env.OPENAI_API_KEY =
  process.env.LANGFUSE_PUBLIC_KEY =
  process.env.LANGFUSE_SECRET_KEY =
  process.env.LANGFUSE_BASE_URL =
    "";
const app = await import("../lib/db"),
  store = await import("../lib/manual-meaning-store"),
  service = await import("../lib/manual-meanings"),
  levels = await import("../lib/level-store"),
  jobs = await import("../lib/lesson-store"),
  profiles = await import("../lib/profiles");
const pair = { learning: "Czech", native: "English" } as const;
const empty = {
  result: { suggestions: [], note: "" },
  requestId: null,
  input: 0,
  output: 0,
};
function setup() {
  app.setPreferences(pair);
  return profiles.currentProfile(app.db);
}
function legacyJob(term: string, state: "reserved" | "unknown" | "dispatched") {
  const owner = seedLegacyMeaning(app.db, randomUUID(), term, pair);
  const job = jobs.reservePaidJob(
    app.db,
    owner.id,
    "manual-meaning",
    "1",
    store.meaningJobDigest(owner, levels.savedLevel(app.db, owner.id)!),
    pair,
    [],
  );
  if (state !== "reserved") jobs.dispatchPaidJob(app.db, job.id);
  if (state === "unknown") jobs.markPaidUnknown(app.db, job.id);
  return { owner, job };
}
test("v2 identity is trim/NFC exact, case/profile sensitive and level independent; arbitrary IDs reject, concurrent/revisited owners spend once", async () => {
  const p = setup(),
    id = store.automaticMeaningRequestId(p.id, "čaj");
  assert.equal(await automaticMeaningId(p.id, " c\u030caj "), id);
  assert.notEqual(store.automaticMeaningRequestId(p.id, "Čaj"), id);
  assert.notEqual(store.automaticMeaningRequestId(p.id, "caj"), id);
  assert.notEqual(store.automaticMeaningRequestId(randomUUID(), "čaj"), id);
  const count = app.db
    .prepare("SELECT COUNT(*) n FROM manual_meaning_requests")
    .get();
  assert.throws(
    () =>
      store.reserveManualMeaning(
        app.db,
        { requestId: randomUUID(), term: "čaj", consent: true },
        pair,
      ),
    /does not match/,
  );
  assert.deepEqual(
    app.db.prepare("SELECT COUNT(*) n FROM manual_meaning_requests").get(),
    count,
  );
  levels.setProfileLevel(
    app.db,
    p.id,
    "A1",
    levels.captureLevel(app.db, pair).levelRevision,
  );
  const owner = store.reserveManualMeaning(
    app.db,
    { requestId: id, term: " čaj ", consent: true },
    pair,
  );
  assert.equal(owner.contract, "manual-meaning-v2");
  assert.equal(owner.term, "čaj");
  assert.equal(store.manualMeaningJob(app.db, owner.id), undefined);
  levels.setProfileLevel(
    app.db,
    p.id,
    "C1",
    levels.captureLevel(app.db, pair).levelRevision,
  );
  let calls = 0,
    release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const provider: import("../lib/manual-meanings").MeaningProvider = async (
    _o,
    context,
  ) => {
    calls++;
    assert.equal(context.level, "A1");
    await gate;
    return empty;
  };
  const pending = service.suggestManualMeaning(
    app.db,
    id,
    "čaj",
    pair,
    true,
    undefined,
    provider,
  );
  assert.equal(
    (
      await service.suggestManualMeaning(
        app.db,
        id,
        " c\u030caj ",
        pair,
        true,
        undefined,
        provider,
      )
    ).state,
    "dispatched",
  );
  release();
  await pending;
  const digest = store.manualMeaningJob(app.db, owner.id)!.payload_digest;
  await service.suggestManualMeaning(
    app.db,
    id,
    "čaj",
    pair,
    true,
    undefined,
    provider,
  );
  assert.equal(calls, 1);
  assert.equal(
    store.manualMeaningJob(app.db, owner.id)!.payload_digest,
    digest,
  );
  await assert.rejects(
    service.suggestManualMeaning(
      app.db,
      id,
      "Čaj",
      pair,
      true,
      undefined,
      provider,
    ),
    /different word/,
  );
  assert.equal(
    (app.db.prepare("SELECT COUNT(*) n FROM words").get() as any).n,
    0,
  );
});
test("real SDK keeps genuine reserved v1 fingerprints, whitespace, old prompt/schema/digest/frozen A1; only new v2 gets concise schema", async () => {
  const p = setup();
  levels.setProfileLevel(
    app.db,
    p.id,
    "A1",
    levels.captureLevel(app.db, pair).levelRevision,
  );
  const old = legacyJob(" hotel ", "reserved");
  const originalOwner = app.db
    .prepare("SELECT * FROM manual_meaning_requests WHERE id=?")
    .get(old.owner.id);
  const digest = old.job.payload_digest;
  levels.setProfileLevel(
    app.db,
    p.id,
    "C1",
    levels.captureLevel(app.db, pair).levelRevision,
  );
  const fetch = globalThis.fetch;
  let calls = 0;
  try {
    process.env.OPENAI_API_KEY = "test-stub";
    globalThis.fetch = async (_url, init) => {
      calls++;
      const body = JSON.parse(String(init!.body)),
        prompt = JSON.stringify(body.messages);
      assert.equal(body.max_completion_tokens ?? body.max_tokens, 450);
      if (calls === 1) {
        assert.match(prompt, /short distinguishing hint/);
        assert.match(prompt, /self-reports A1/);
      } else {
        assert.match(prompt, /concise common meanings/);
        assert.match(prompt, /bare short translation phrases only/);
        assert.match(prompt, /No parenthetical register\/sense labels/);
        assert.doesNotMatch(prompt, /short distinguishing hint/);
      }
      return Response.json({
        id: "stub",
        object: "chat.completion",
        model: body.model,
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: JSON.stringify({
                suggestions: [
                  {
                    term: "hotel",
                    meaning: "hotel",
                    hint: calls === 1 ? "historical hint" : "",
                  },
                ],
                note: calls === 1 ? "historical note" : "",
              }),
            },
          },
        ],
        usage: { prompt_tokens: 2, completion_tokens: 3 },
      });
    };
    const prior = await service.suggestManualMeaning(
      app.db,
      old.owner.request_id,
      " hotel ",
      pair,
      true,
    );
    assert.equal(prior.result!.suggestions[0].hint, "historical hint");
    assert.deepEqual(
      app.db
        .prepare("SELECT * FROM manual_meaning_requests WHERE id=?")
        .get(old.owner.id),
      originalOwner,
    );
    assert.equal(
      store.manualMeaningJob(app.db, old.owner.id)!.payload_digest,
      digest,
    );
    assert.equal(store.manualMeaningJob(app.db, old.owner.id)!.revision, "1");
    await assert.rejects(
      service.suggestManualMeaning(
        app.db,
        old.owner.request_id,
        "hotel",
        pair,
        true,
      ),
      /different word/,
    );
    const id = store.automaticMeaningRequestId(p.id, "hotel");
    const fresh = await service.suggestManualMeaning(
      app.db,
      id,
      "hotel",
      pair,
      true,
    );
    assert.equal(fresh.contract, "manual-meaning-v2");
    assert.equal(fresh.result!.suggestions[0].hint, "");
    await service.suggestManualMeaning(
      app.db,
      old.owner.request_id,
      " hotel ",
      pair,
      true,
    );
    await service.suggestManualMeaning(app.db, id, "hotel", pair, true);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = fetch;
    process.env.OPENAI_API_KEY = "";
  }
});
test("server legacy uncertain blocker survives missing browser pointers and is rechecked atomically immediately before dispatch", async () => {
  const p = setup();
  legacyJob(" bank ", "unknown");
  const id = store.automaticMeaningRequestId(p.id, "bank"),
    before = app.db
      .prepare("SELECT * FROM manual_meaning_requests ORDER BY id")
      .all();
  assert.throws(
    () =>
      store.reserveManualMeaning(
        app.db,
        { requestId: id, term: "bank", consent: true },
        pair,
      ),
    /earlier lookup.*unconfirmed/,
  );
  assert.deepEqual(
    app.db.prepare("SELECT * FROM manual_meaning_requests ORDER BY id").all(),
    before,
  );
  const lateId = store.automaticMeaningRequestId(p.id, "late");
  const owner = store.reserveManualMeaning(
    app.db,
    { requestId: lateId, term: "late", consent: true },
    pair,
  );
  let calls = 0,
    checks = 0;
  await assert.rejects(
    service.suggestManualMeaning(
      app.db,
      lateId,
      "late",
      pair,
      true,
      undefined,
      async () => {
        calls++;
        return empty;
      },
      () => {
        if (++checks === 2) legacyJob("late", "dispatched");
      },
    ),
    /earlier lookup.*unconfirmed/,
  );
  assert.equal(calls, 0);
  assert.equal(store.manualMeaningJob(app.db, owner.id)!.state, "reserved");
  // Different exact case remains a different request; no broad dictionary/cache normalization.
  const different = store.reserveManualMeaning(
    app.db,
    {
      requestId: store.automaticMeaningRequestId(p.id, "Bank"),
      term: "Bank",
      consent: true,
    },
    pair,
  );
  assert.equal(different.term, "Bank");
});
