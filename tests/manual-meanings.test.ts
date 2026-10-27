import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
process.env.WORDGROVE_DATA_DIR = mkdtempSync(join(tmpdir(), "manual-meaning-"));
process.env.OPENAI_API_KEY =
  process.env.LANGFUSE_PUBLIC_KEY =
  process.env.LANGFUSE_SECRET_KEY =
    "";
const app = await import("../lib/db"),
  service = await import("../lib/manual-meanings"),
  store = await import("../lib/manual-meaning-store"),
  levels = await import("../lib/level-store"),
  profiles = await import("../lib/profiles"),
  jobs = await import("../lib/lesson-store");
const pair = { learning: "Czech", native: "English" } as const;
function setup() {
  app.setPreferences(pair);
  return profiles.currentProfile(app.db);
}
const provider: import("../lib/manual-meanings").MeaningProvider =
  async () => ({
    result: {
      suggestions: [
        { term: "čilý", meaning: "lively", hint: "" },
        { term: "čilý", meaning: "alert", hint: "" },
      ],
      note: "",
    },
    requestId: "stub",
    input: 10,
    output: 20,
  });
// Compare every non-request/non-configuration table, including all companion/SRS records.
const learning = () =>
  JSON.stringify(
    (
      app.db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as { name: string }[]
    )
      .filter(
        ({ name }) =>
          ![
            "settings",
            "learning_profiles",
            "manual_meaning_requests",
            "generation_context",
            "paid_jobs",
            "usage",
          ].includes(name),
      )
      .map(({ name }) => ({
        name,
        rows: app.db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all(),
      })),
  );

test("immutable draft owner + frozen level precede job; concurrent exact request one call, conflicts/foreign owners reject, choices never change learning records", async () => {
  const p = setup();
  levels.setProfileLevel(app.db, p.id, "A1", p.level_revision);
  const id = store.automaticMeaningRequestId(p.id, "cily"),
    before = learning();
  let calls = 0,
    release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const frozen = levels.captureLevel(app.db, pair);
  const owner = store.reserveManualMeaning(
    app.db,
    { requestId: id, term: "cily", consent: true },
    pair,
    frozen,
  );
  assert.equal(store.manualMeaningJob(app.db, owner.id), undefined);
  levels.setProfileLevel(app.db, p.id, "C1", frozen.levelRevision);
  const pending = service.suggestManualMeaning(
    app.db,
    id,
    "cily",
    pair,
    true,
    levels.captureLevel(app.db, pair),
    async (o, c) => {
      calls++;
      assert.equal(o.term, "cily");
      assert.equal(c.level, "A1");
      await gate;
      return provider(o, c);
    },
  );
  assert.equal(
    (
      await service.suggestManualMeaning(
        app.db,
        id,
        "cily",
        pair,
        true,
        levels.captureLevel(app.db, pair),
        provider,
      )
    ).state,
    "dispatched",
  );
  release();
  const v = await pending;
  assert.equal(v.state, "succeeded");
  assert.equal(calls, 1);
  assert.equal(v.result!.suggestions[0].term, "čilý");
  const digest = store.manualMeaningJob(app.db, owner.id)!.payload_digest;
  await service.suggestManualMeaning(
    app.db,
    id,
    "cily",
    pair,
    true,
    levels.captureLevel(app.db, pair),
    async () => {
      throw new Error("must not send");
    },
  );
  assert.equal(
    store.manualMeaningJob(app.db, owner.id)!.payload_digest,
    digest,
  );
  for (const term of ["Cily", "čilý"])
    await assert.rejects(
      service.suggestManualMeaning(
        app.db,
        id,
        term,
        pair,
        true,
        undefined,
        provider,
      ),
      /different word/,
    );
  assert.throws(
    () =>
      store.readManualMeaning(app.db, id, {
        learning: "English",
        native: "Czech",
      }),
    /another profile|not found/,
  );
  assert.equal(learning(), before);
});
test("terminal empty suggestions, malformed/unknown and missing key never trigger automatic retry; strict payload and case/accent boundaries", async () => {
  const p = setup();
  const before = learning(),
    id = store.automaticMeaningRequestId(p.id, "nejasné");
  let calls = 0;
  const empty = await service.suggestManualMeaning(
    app.db,
    id,
    "nejasné",
    pair,
    true,
    undefined,
    async () => {
      calls++;
      return {
        result: {
          suggestions: [],
          note: "",
        },
        requestId: null,
        input: 0,
        output: 0,
      };
    },
  );
  assert.deepEqual(empty.result!.suggestions, []);
  await service.suggestManualMeaning(
    app.db,
    id,
    "nejasné",
    pair,
    true,
    undefined,
    async () => {
      calls++;
      throw new Error();
    },
  );
  assert.equal(calls, 1);
  const bad = store.automaticMeaningRequestId(p.id, "word");
  await assert.rejects(
    service.suggestManualMeaning(
      app.db,
      bad,
      "word",
      pair,
      true,
      undefined,
      async () => {
        calls++;
        return {
          result: {
            suggestions: [{ term: "x", meaning: "", hint: "" }],
            note: "",
          },
          requestId: null,
          input: 0,
          output: 0,
        };
      },
    ),
    /unconfirmed/,
  );
  assert.equal(store.readManualMeaning(app.db, bad, pair)!.state, "unknown");
  await service.suggestManualMeaning(
    app.db,
    bad,
    "word",
    pair,
    true,
    undefined,
    async () => {
      calls++;
      throw new Error();
    },
  );
  assert.equal(calls, 2);
  const missing = store.automaticMeaningRequestId(p.id, "keyless-strom");
  await assert.rejects(
    service.suggestManualMeaning(app.db, missing, "keyless-strom", pair, true),
    /OPENAI_API_KEY/,
  );
  assert.equal(
    store.readManualMeaning(app.db, missing, pair)!.state,
    "reserved",
  );
  assert.throws(() =>
    store.manualMeaningRequest.parse({
      requestId: randomUUID(),
      term: "x",
      consent: true,
      correct: true,
    }),
  );
  assert.throws(() =>
    store.manualMeaningRequest.parse({
      requestId: randomUUID(),
      term: "x\ny",
      consent: true,
    }),
  );
  assert.equal(learning(), before);
});
test("real route freezes level before body await and rejects switched ownership before dispatch; GET read-only and no key required for historical results", async () => {
  const p = setup(),
    route = await import("../app/api/[...path]/route");
  const current = levels.captureLevel(app.db, pair);
  levels.setProfileLevel(app.db, p.id, "A1", current.levelRevision);
  const id = store.automaticMeaningRequestId(p.id, "strom");
  let ready!: () => void, release!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    seen = new Promise<void>((r) => (ready = r));
  const body = JSON.stringify({ requestId: id, term: "strom", consent: true });
  const headers = {
    Host: "127.0.0.1:4600",
    Origin: "http://127.0.0.1:4600",
    "Content-Type": "application/json",
    "X-Wordgrove-Profile": p.id,
  };
  let calls = 0;
  const original = globalThis.fetch;
  try {
    process.env.OPENAI_API_KEY = "test-stub";
    globalThis.fetch = async (_url, init) => {
      calls++;
      const b = JSON.parse(String(init!.body));
      assert.match(
        JSON.stringify(b.messages),
        /Return up to THREE concise common meanings/,
      );
      return Response.json({
        id: "stub",
        object: "chat.completion",
        model: b.model,
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: JSON.stringify({
                suggestions: [{ term: "strom", meaning: "tree", hint: "" }],
                note: "",
              }),
            },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 20 },
      });
    };
    const stream = new ReadableStream({
      async pull(c) {
        ready();
        await gate;
        c.enqueue(new TextEncoder().encode(body));
        c.close();
      },
    });
    const pending = route.POST(
      new Request("http://127.0.0.1:4600/api/manual-meaning", {
        method: "POST",
        headers,
        body: stream,
        duplex: "half",
      } as RequestInit & { duplex: "half" }),
    );
    await seen;
    levels.setProfileLevel(
      app.db,
      p.id,
      "B2",
      levels.captureLevel(app.db, pair).levelRevision,
    );
    release();
    assert.equal((await pending).status, 200);
    assert.equal(calls, 1);
    assert.equal(
      store.readManualMeaning(app.db, id, pair)!.levelContext.level,
      "A1",
    );
    assert.equal(levels.captureLevel(app.db, pair).level, "B2");
    process.env.OPENAI_API_KEY = "";
    const before = app.db.prepare("SELECT * FROM paid_jobs").all();
    assert.equal(
      (
        await route.GET(
          new Request(
            `http://127.0.0.1:4600/api/manual-meaning?requestId=${id}`,
            { headers },
          ),
        )
      ).status,
      200,
    );
    assert.deepEqual(app.db.prepare("SELECT * FROM paid_jobs").all(), before);
    const other = profiles.createProfile(
      app.db,
      { learning: "English", native: "English" },
      true,
    );
    assert.equal(
      (
        await route.POST(
          new Request("http://127.0.0.1:4600/api/manual-meaning", {
            method: "POST",
            headers,
            body,
          }),
        )
      ).status,
      409,
    );
    assert.equal(calls, 1);
    profiles.switchProfile(app.db, p.id);
  } finally {
    globalThis.fetch = original;
    process.env.OPENAI_API_KEY = "";
  }
});

test("same-language definitions reject bare terms, cross-language cognates remain valid, and dispatched completion remains with its frozen owner after a switch", async () => {
  const p = setup(),
    before = learning();
  assert.deepEqual(
    store.validateMeaningResult(
      {
        suggestions: [{ term: "hotel", meaning: "hotel", hint: "" }],
        note: "",
      },
      pair,
    ).suggestions[0].meaning,
    "hotel",
  );
  assert.deepEqual(
    store.validateMeaningResult(
      {
        suggestions: [{ term: "hotel", meaning: "hotel.", hint: "" }],
        note: "",
      },
      { learning: "English", native: "English" },
    ).suggestions,
    [],
  );
  assert.equal(
    store.validateMeaningResult(
      {
        suggestions: [
          {
            term: "hotel",
            meaning: "A building where travellers can pay to stay.",
            hint: "",
          },
        ],
        note: "",
      },
      { learning: "English", native: "English" },
    ).suggestions.length,
    1,
  );
  const id = store.automaticMeaningRequestId(p.id, "hotel");
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const pending = service.suggestManualMeaning(
    app.db,
    id,
    "hotel",
    pair,
    true,
    undefined,
    async (o, c) => {
      await gate;
      return {
        result: {
          suggestions: [{ term: "hotel", meaning: "hotel", hint: "" }],
          note: "",
        },
        requestId: null,
        input: 0,
        output: 0,
      };
    },
  );
  profiles.createProfile(
    app.db,
    { learning: "English", native: "English" },
    true,
  );
  release();
  const v = await pending;
  assert.equal(v.profileId, p.id);
  assert.equal(v.state, "succeeded");
  assert.equal(v.term, "hotel");
  assert.equal(learning(), before);
  profiles.switchProfile(app.db, p.id);
});

test("candidate controls/separators fail closed without sanitizing or repeat spend; NFC request bounds and semantic deduplication stay local", async () => {
  setup();
  assert.throws(() =>
    store.manualMeaningRequest.parse({
      requestId: randomUUID(),
      term: "\u0344".repeat(100),
      consent: true,
    }),
  );
  for (const ch of ["\n", "\r", "\u0000", "\u2028", "\u2029"])
    for (const field of ["term", "meaning"]) {
      const term = `cat-${field}-${ch.codePointAt(0)}`;
      const id = store.automaticMeaningRequestId(
        profiles.currentProfile(app.db).id,
        term,
      );
      let calls = 0;
      const result = {
        suggestions: [
          { term: "cat", meaning: "cat", hint: "", [field]: `ca${ch}t` },
        ],
        note: "",
      };
      await assert.rejects(
        service.suggestManualMeaning(
          app.db,
          id,
          term,
          pair,
          true,
          undefined,
          async () => {
            calls++;
            return { result, requestId: null, input: 0, output: 0 };
          },
        ),
        /unconfirmed/,
      );
      assert.equal(store.readManualMeaning(app.db, id, pair)!.state, "unknown");
      await service.suggestManualMeaning(
        app.db,
        id,
        term,
        pair,
        true,
        undefined,
        async () => {
          calls++;
          throw new Error();
        },
      );
      assert.equal(calls, 1);
    }
  assert.equal(
    store.validateMeaningResult(
      {
        suggestions: [
          { term: "hotel", meaning: "hotel", hint: "" },
          { term: "hotel", meaning: "hotel", hint: "duplicate" },
        ],
        note: "",
      },
      pair,
    ).suggestions.length,
    1,
  );
});

test("paused request body switched to another journey rejects before owner/job/spend; genuine SDK malformed/refused/truncated outputs do not publish or resend", async () => {
  const p = setup(),
    route = await import("../app/api/[...path]/route"),
    origin = "http://127.0.0.1:4600",
    headers = {
      Host: "127.0.0.1:4600",
      Origin: origin,
      "Content-Type": "application/json",
      "X-Wordgrove-Profile": p.id,
    };
  const original = globalThis.fetch;
  let calls = 0;
  try {
    process.env.OPENAI_API_KEY = "test-stub";
    globalThis.fetch = async () => {
      calls++;
      throw new Error("must not dispatch");
    };
    let ready!: () => void, release!: () => void;
    const gate = new Promise<void>((r) => (release = r)),
      seen = new Promise<void>((r) => (ready = r));
    const requestId = randomUUID();
    const stream = new ReadableStream({
      async pull(c) {
        ready();
        await gate;
        c.enqueue(
          new TextEncoder().encode(
            JSON.stringify({ requestId, term: "bank", consent: true }),
          ),
        );
        c.close();
      },
    });
    const pending = route.POST(
      new Request(`${origin}/api/manual-meaning`, {
        method: "POST",
        headers,
        body: stream,
        duplex: "half",
      } as RequestInit & { duplex: "half" }),
    );
    await seen;
    profiles.createProfile(
      app.db,
      { learning: "English", native: "English" },
      true,
    );
    release();
    assert.equal((await pending).status, 409);
    assert.equal(calls, 0);
    assert.equal(
      app.db
        .prepare("SELECT id FROM manual_meaning_requests WHERE request_id=?")
        .get(requestId),
      undefined,
    );
    profiles.switchProfile(app.db, p.id);
    for (const kind of ["malformed", "refused", "truncated"]) {
      const term = `bank-${kind}`;
      const id = store.automaticMeaningRequestId(p.id, term);
      const before: number = calls;
      globalThis.fetch = async (_url, init) => {
        calls++;
        const body = JSON.parse(String(init!.body));
        assert.equal(body.max_completion_tokens ?? body.max_tokens, 450);
        assert.doesNotMatch(
          JSON.stringify(body.messages),
          /Every example must|Do not invent a new meaning, change the target/,
        );
        return Response.json({
          id: "stub",
          object: "chat.completion",
          model: body.model,
          choices: [
            {
              index: 0,
              finish_reason: kind === "truncated" ? "length" : "stop",
              message:
                kind === "refused"
                  ? { role: "assistant", content: null, refusal: "PRIVATE" }
                  : { role: "assistant", content: '{"suggestions":' },
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 10 },
        });
      };
      const result = await route.POST(
        new Request(`${origin}/api/manual-meaning`, {
          method: "POST",
          headers,
          body: JSON.stringify({ requestId: id, term, consent: true }),
        }),
      );
      assert.equal(result.status, 502);
      assert.doesNotMatch(await result.text(), /PRIVATE|suggestions.*:/);
      assert.equal(store.readManualMeaning(app.db, id, pair)!.state, "unknown");
      assert.equal(store.readManualMeaning(app.db, id, pair)!.result, null);
      await service.suggestManualMeaning(app.db, id, term, pair, true);
      assert.equal(calls, before + 1);
    }
  } finally {
    globalThis.fetch = original;
    process.env.OPENAI_API_KEY = "";
    profiles.switchProfile(app.db, p.id);
  }
});
