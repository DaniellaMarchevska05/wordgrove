import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
process.env.WORDGROVE_DATA_DIR = mkdtempSync(join(tmpdir(), "set-first-"));
for (const name of Object.keys(process.env))
  if (/^(OPENAI_API_KEY|LANGFUSE_|LANGSMITH_|LANGCHAIN_|OTEL_)/.test(name))
    process.env[name] = "";
const app = await import("../lib/db");
const sets = await import("../lib/vocabulary-sets");
const profiles = await import("../lib/profiles");
const named = await import("../lib/named-lessons");
const levels = await import("../lib/level-store");
const lessonStore = await import("../lib/set-store");
const lessons = await import("../lib/set-lessons");
const p = { learning: "English", native: "Ukrainian" } as const;
function fixture(title: string, terms: string[]) {
  const set = sets.mutateVocabularySet(
    app.db,
    { requestId: randomUUID(), operation: "create", title },
    p,
  ).current!;
  return sets.saveWordsToVocabularySet(
    app.db,
    {
      requestId: randomUUID(),
      setId: set.id,
      expectedRevision: set.revision,
      source: "manual",
      words: terms.map((term) => ({
        term,
        translation: `meaning ${term}`,
        example: "",
        part: "word",
      })),
    },
    p,
    (items) => app.addWords(items, "manual", p),
  ).current!;
}
const selection = (s: ReturnType<typeof fixture>) => ({
  vocabularySetId: s.id,
  expectedRevision: s.revision,
});
test("Practice freezes only selected prompts/options, checks owner before cached receipt and retains exact retry after set deletion", () => {
  const a = fixture("selected", ["alpha", "beta"]);
  fixture("unrelated", ["foreign-sentinel"]);
  const session = app.startPractice("quiz", Date.now(), selection(a));
  assert.deepEqual(
    new Set(session.items.map((i) => i.term)),
    new Set(["alpha", "beta"]),
  );
  for (const item of session.items)
    assert.deepEqual(
      new Set(item.options),
      new Set(["meaning alpha", "meaning beta"]),
    );
  const i = session.items[0];
  const answer = `meaning ${i.term}`;
  const result = app.submitPractice(session.id, i.id, answer, "Good");
  assert.equal(result.correct, true);
  assert.equal(result.rating, "Good");
  sets.mutateVocabularySet(
    app.db,
    {
      requestId: randomUUID(),
      operation: "delete",
      setId: a.id,
      expectedRevision: a.revision,
    },
    p,
  );
  assert.equal(
    app.submitPractice(session.id, i.id, answer, "Good").duplicate,
    true,
  );
  assert.throws(
    () => app.submitPractice(session.id, i.id, answer, "Hard"),
    /Conflicting/,
  );
  app.setPreferences({ learning: "Czech", native: "English" });
  assert.throws(
    () => app.submitPractice(session.id, i.id, answer, "Good"),
    /profile/,
  );
  app.setPreferences(p);
  const j = session.items[1];
  const wrong = app.submitPractice(session.id, j.id, "wrong", "Good");
  assert.equal(wrong.rating, "Again");
  assert.deepEqual(wrong.earned, []);
});
test("missing, stale, foreign and empty scopes create no sessions; full selected membership supplies options beyond max10 prompts", () => {
  const a = fixture(
    "many",
    Array.from({ length: 21 }, (_, i) => `scope-${i}`),
  );
  const before = (
    app.db.prepare("SELECT COUNT(*) n FROM sessions").get() as { n: number }
  ).n;
  assert.throws(() => app.startPractice("review"), /named set/);
  assert.throws(
    () =>
      app.startPractice("review", Date.now(), {
        ...selection(a),
        expectedRevision: 1,
      }),
    /changed/,
  );
  app.setPreferences({ learning: "Czech", native: "English" });
  assert.throws(
    () => app.startPractice("review", Date.now(), selection(a)),
    /profile/,
  );
  app.setPreferences(p);
  const empty = sets.mutateVocabularySet(
    app.db,
    { requestId: randomUUID(), operation: "create", title: "empty" },
    p,
  ).current!;
  assert.throws(
    () =>
      app.startPractice(
        "review",
        Date.now(),
        selection({ ...empty, words: [] }),
      ),
    /Add words/,
  );
  assert.equal(
    (app.db.prepare("SELECT COUNT(*) n FROM sessions").get() as { n: number })
      .n,
    before,
  );
  const quiz = app.startPractice("quiz", Date.now(), selection(a));
  assert.equal(quiz.items.length, 10);
  for (const item of quiz.items)
    for (const option of item.options)
      assert.ok(a.words.some((w) => w.translation === option));
});
test("named lesson owner precedes mutable set/key; canonical input order, old digest and unknown no-bypass retained", async () => {
  const a = fixture("original title", ["lesson-a", "lesson-b"]);
  const context = levels.captureLevel(app.db, p);
  const input = {
    contract: "named-set-v1" as const,
    requestId: randomUUID(),
    mode: "live" as const,
    ...selection(a),
    manualDefinitions: [],
  };
  const first = named.reserveNamedLesson(app.db, p, input, context);
  const manifest = lessonStore.definitionManifest(app.db, first.id);
  const before = JSON.stringify(
    app.db
      .prepare("SELECT * FROM named_lesson_bindings WHERE request_id=?")
      .get(input.requestId),
  );
  const renamed = sets.mutateVocabularySet(
    app.db,
    {
      requestId: randomUUID(),
      operation: "rename",
      setId: a.id,
      expectedRevision: a.revision,
      title: "renamed",
    },
    p,
  ).current!;
  sets.mutateVocabularySet(
    app.db,
    {
      requestId: randomUUID(),
      operation: "delete",
      setId: a.id,
      expectedRevision: renamed.revision,
    },
    p,
  );
  app.db
    .prepare("UPDATE lesson_runs SET status='unknown' WHERE id=?")
    .run(first.id);
  const recovered = named.reserveNamedLesson(app.db, p, input, context);
  assert.deepEqual(recovered, first);
  const read = await lessons.startSet(
    input.requestId,
    input.mode,
    p,
    recovered.wordIds,
    recovered.name,
    recovered.manualDefinitions,
    context,
  );
  assert.equal(read.status, "unknown");
  assert.equal(read.name, "original title");
  assert.equal(
    JSON.stringify(
      app.db
        .prepare("SELECT * FROM named_lesson_bindings WHERE request_id=?")
        .get(input.requestId),
    ),
    before,
  );
  assert.deepEqual(lessonStore.definitionManifest(app.db, first.id), manifest);
  for (const changed of [
    { mode: "free" as const },
    { expectedRevision: 99 },
    { vocabularySetId: randomUUID() },
  ])
    assert.throws(
      () =>
        named.reserveNamedLesson(app.db, p, { ...input, ...changed }, context),
      /different/,
    );
  const b = fixture("new set", ["new-one"]);
  assert.throws(
    () =>
      named.reserveNamedLesson(
        app.db,
        p,
        { ...input, requestId: randomUUID(), ...selection(b) },
        context,
      ),
    /Another set/,
  );
  app.db
    .prepare("UPDATE lesson_runs SET status='abandoned' WHERE id=?")
    .run(first.id);
  const oversized = fixture(
    "oversize",
    Array.from({ length: 21 }, (_, i) => `lesson-limit-${i}`),
  );
  assert.throws(
    () =>
      named.reserveNamedLesson(
        app.db,
        p,
        { ...input, requestId: randomUUID(), ...selection(oversized) },
        context,
      ),
    /20/,
  );
});

test("nonempty definition ordering and real paid digest survive named owner retries; legacy generating dispatched/unknown reads without key", async () => {
  const paid = await import("../lib/lesson-store");
  const legacy = await import("../lib/lessons");
  const a = fixture("definition owner", ["definition-one", "definition-two"]);
  const defs = lessonStore
    .previewDefinitions(
      app.db,
      p,
      a.words.map((w) => w.id),
    )
    .map((d, i) => ({
      wordId: d.wordId,
      generation: d.generation,
      revision: d.revision,
      definition: i
        ? "A useful idea for explaining a situation."
        : "An ordinary thing used in everyday life.",
    }));
  const input = {
    contract: "named-set-v1" as const,
    requestId: randomUUID(),
    mode: "live" as const,
    ...selection(a),
    manualDefinitions: defs,
  };
  const level = levels.captureLevel(app.db, p),
    first = named.reserveNamedLesson(app.db, p, input, level);
  const targets = lessonStore.setTargets(app.db, first.id, p);
  const job = paid.reservePaidJob(
    app.db,
    first.id,
    "generate",
    "definitions-v1",
    "immutable-test-digest",
    p,
    targets,
  );
  paid.dispatchPaidJob(app.db, job.id);
  paid.markPaidUnknown(app.db, job.id);
  const before = JSON.stringify(
    app.db.prepare("SELECT * FROM paid_jobs WHERE id=?").get(job.id),
  );
  const manifestBefore = JSON.stringify(
    lessonStore.definitionManifest(app.db, first.id),
  );
  const reordered = sets.mutateVocabularySet(
    app.db,
    {
      requestId: randomUUID(),
      operation: "members",
      setId: a.id,
      expectedRevision: a.revision,
      wordIds: a.words.map((w) => w.id).reverse(),
    },
    p,
  ).current!;
  sets.mutateVocabularySet(
    app.db,
    {
      requestId: randomUUID(),
      operation: "delete",
      setId: a.id,
      expectedRevision: reordered.revision,
    },
    p,
  );
  assert.deepEqual(
    named.reserveNamedLesson(
      app.db,
      p,
      { ...input, manualDefinitions: [...defs].reverse() },
      level,
    ),
    first,
  );
  await lessons.startSet(
    input.requestId,
    input.mode,
    p,
    first.wordIds,
    first.name,
    first.manualDefinitions,
    level,
  );
  assert.equal(
    JSON.stringify(
      app.db.prepare("SELECT * FROM paid_jobs WHERE id=?").get(job.id),
    ),
    before,
  );
  assert.equal(
    JSON.stringify(lessonStore.definitionManifest(app.db, first.id)),
    manifestBefore,
  );
  app.db
    .prepare("UPDATE lesson_runs SET status='abandoned' WHERE id=?")
    .run(first.id);
  const requestId = randomUUID(),
    old = paid.reserveLesson(app.db, requestId, "live", p);
  const oldJob = paid.reservePaidJob(
    app.db,
    old.id,
    "generate",
    "legacy-contract",
    "legacy-digest",
    p,
    paid.lessonTargets(app.db, old.id, p),
  );
  paid.dispatchPaidJob(app.db, oldJob.id);
  for (const state of ["dispatched", "unknown"]) {
    app.db
      .prepare("UPDATE paid_jobs SET state=? WHERE id=?")
      .run(state, oldJob.id);
    app.db
      .prepare("UPDATE lesson_runs SET status='generating' WHERE id=?")
      .run(old.id);
    const original = JSON.stringify(
      app.db.prepare("SELECT * FROM paid_jobs WHERE id=?").get(oldJob.id),
    );
    const saved = await legacy.startLesson(requestId, "live", p);
    assert.equal(saved.preparation, "readback");
    assert.equal(
      JSON.stringify(
        app.db.prepare("SELECT * FROM paid_jobs WHERE id=?").get(oldJob.id),
      ),
      original,
    );
  }
  app.db
    .prepare("UPDATE lesson_runs SET status='abandoned' WHERE id=?")
    .run(old.id);
});

test("Talk tools and progress contain only bound members; unbound histories and overrides fail before checkpoint/provider, 20/21 bounds", async () => {
  const tutor = await import("../lib/tutor");
  const a = fixture("talk scope", ["talk-inside"]);
  const outside = fixture("other progress", ["talk-outside"]);
  const outsideSession = app.startPractice(
    "review",
    Date.now(),
    selection(outside),
  );
  app.submitPractice(
    outsideSession.id,
    outsideSession.items[0].id,
    "meaning talk-outside",
    "Good",
  );
  const tools = tutor.turnTools(p, undefined, undefined, selection(a));
  const outputs = new Map<string, unknown>();
  for (const tool of tools)
    outputs.set(tool.name, JSON.parse(String(await tool.invoke({}))));
  assert.ok(!JSON.stringify([...outputs.values()]).includes("talk-outside"));
  assert.deepEqual(outputs.get("read_progress"), {
    reviews: 0,
    accuracy: 0,
    due: 1,
  });
  assert.equal((outputs.get("read_skills") as unknown[]).length, 1);
  assert.deepEqual(outputs.get("focus_word"), {
    requested: false,
    index: null,
  });
  const twenty = fixture(
    "twenty",
    Array.from({ length: 20 }, (_, i) => `twenty-${i}`),
  );
  const conversation = tutor.newConversation("demo", p, selection(twenty));
  assert.equal(
    (await tutor.conversationVocabulary(conversation.id, p))!.words.length,
    20,
  );
  const large = fixture(
    "twenty one",
    Array.from({ length: 21 }, (_, i) => `large-${i}`),
  );
  assert.throws(() => tutor.newConversation("demo", p, selection(large)), /20/);
  const old = randomUUID();
  app.db
    .prepare("INSERT INTO conversations VALUES(?,?,?)")
    .run(old, "demo", Date.now());
  app.db
    .prepare("INSERT INTO conversation_profiles VALUES(?,?)")
    .run(old, profiles.currentProfile(app.db).id);
  assert.equal(await tutor.conversationVocabulary(old, p), null);
  await assert.rejects(
    tutor.tutorTurn(
      old,
      "hello",
      undefined,
      undefined,
      p,
      undefined,
      selection(a),
    ),
    /read-only/,
  );
  await assert.rejects(
    tutor.tutorTurn(
      conversation.id,
      "hello",
      undefined,
      undefined,
      p,
      undefined,
      selection(a),
    ),
    /original set/,
  );
  const before = JSON.stringify(
    app.db
      .prepare(
        "SELECT * FROM conversation_set_bindings WHERE conversation_id=?",
      )
      .get(conversation.id),
  );
  sets.mutateVocabularySet(
    app.db,
    {
      requestId: randomUUID(),
      operation: "rename",
      setId: twenty.id,
      expectedRevision: twenty.revision,
      title: "changed",
    },
    p,
  );
  await assert.rejects(
    tutor.tutorTurn(conversation.id, "hello", undefined, undefined, p),
    /changed/,
  );
  assert.equal(
    JSON.stringify(
      app.db
        .prepare(
          "SELECT * FROM conversation_set_bindings WHERE conversation_id=?",
        )
        .get(conversation.id),
    ),
    before,
  );
  assert.equal(
    (app.db.prepare("SELECT COUNT(*) n FROM messages").get() as { n: number })
      .n,
    0,
  );
  assert.equal(
    (app.db.prepare("SELECT COUNT(*) n FROM usage").get() as { n: number }).n,
    0,
  );
});

test("route rejects missing header, global practice and fresh legacy starts without mutations; accepts explicit named scope", async () => {
  const route = await import("../app/api/[...path]/route");
  const a = fixture("route owned", ["route-word"]);
  const post = (path: string, body: unknown, header = true) =>
    route.POST(
      new Request(`http://127.0.0.1:4900/api/${path}`, {
        method: "POST",
        headers: {
          Host: "127.0.0.1:4900",
          Origin: "http://127.0.0.1:4900",
          "Content-Type": "application/json",
          ...(header
            ? { "X-Wordgrove-Profile": profiles.currentProfile(app.db).id }
            : {}),
        },
        body: JSON.stringify(body),
      }),
    );
  const sessions = (
    app.db.prepare("SELECT COUNT(*) n FROM sessions").get() as { n: number }
  ).n;
  assert.equal(
    (await post("practice", { kind: "quiz", ...selection(a) }, false)).status,
    400,
  );
  assert.equal((await post("practice", { kind: "quiz" })).status, 400);
  assert.equal(
    (
      await post("practice", {
        kind: "quiz",
        ...selection(a),
        wordIds: a.words.map((w) => w.id),
      })
    ).status,
    400,
  );
  assert.equal(
    (await post("lesson-start", { requestId: randomUUID(), mode: "free" }))
      .status,
    409,
  );
  assert.equal(
    (
      await post("set-start", {
        requestId: randomUUID(),
        mode: "free",
        wordIds: a.words.map((w) => w.id),
        name: "invented",
      })
    ).status,
    409,
  );
  assert.equal(
    (app.db.prepare("SELECT COUNT(*) n FROM sessions").get() as { n: number })
      .n,
    sessions,
  );
  assert.equal(
    (await post("practice", { kind: "quiz", ...selection(a) })).status,
    200,
  );
  assert.equal((await post("new-conversation", { mode: "demo" })).status, 400);
});

test("explicit no-owner rejection guarantee never applies to existing owners; complete twenty-word lesson reservation", async () => {
  const route = await import("../app/api/[...path]/route");
  const a = fixture("reject-scope", ["reject-word"]);
  const profile = profiles.currentProfile(app.db).id;
  const post = (body: unknown) =>
    route.POST(
      new Request("http://127.0.0.1:4900/api/set-start", {
        method: "POST",
        headers: {
          Host: "127.0.0.1:4900",
          Origin: "http://127.0.0.1:4900",
          "Content-Type": "application/json",
          "X-Wordgrove-Profile": profile,
        },
        body: JSON.stringify(body),
      }),
    );
  const requestId = randomUUID();
  const input = {
    contract: "named-set-v1" as const,
    requestId,
    mode: "live" as const,
    ...selection(a),
    manualDefinitions: [],
  };
  let response = await post({ ...input, expectedRevision: 999 });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "NAMED_LESSON_NOT_RESERVED");
  assert.equal(
    app.db
      .prepare("SELECT 1 FROM lesson_runs WHERE request_id=?")
      .get(requestId),
    undefined,
  );
  response = await post({
    ...input,
    manualDefinitions: [
      {
        wordId: a.words[0].id,
        generation: 0,
        revision: 0,
        definition: "short",
      },
    ],
  });
  assert.equal((await response.json()).code, "NAMED_LESSON_NOT_RESERVED");
  const owner = named.reserveNamedLesson(
    app.db,
    p,
    input,
    levels.captureLevel(app.db, p),
  );
  response = await post({ ...input, expectedRevision: 999 });
  assert.notEqual((await response.json()).code, "NAMED_LESSON_NOT_RESERVED");
  app.db
    .prepare("UPDATE lesson_runs SET status='abandoned' WHERE id=?")
    .run(owner.id);
  const twenty = fixture(
    "whole twenty",
    Array.from({ length: 20 }, (_, i) => `whole-${i}`),
  );
  const saved = named.reserveNamedLesson(
    app.db,
    p,
    { ...input, requestId: randomUUID(), ...selection(twenty) },
    levels.captureLevel(app.db, p),
  );
  assert.deepEqual(
    saved.wordIds,
    twenty.words.map((w) => w.id),
  );
  app.db
    .prepare("UPDATE lesson_runs SET status='abandoned' WHERE id=?")
    .run(saved.id);
});

test("binding migration adds only three empty tables and preserves old schema/rows", async () => {
  const Database = (await import("better-sqlite3")).default;
  const { migrateLearningContexts } = await import("../lib/learning-context");
  const isolated = new Database(":memory:");
  isolated.exec(
    "CREATE TABLE sessions(id TEXT PRIMARY KEY,kind TEXT,created INTEGER);CREATE TABLE lesson_runs(id TEXT PRIMARY KEY,request_id TEXT,targets TEXT);CREATE TABLE conversations(id TEXT PRIMARY KEY,mode TEXT,created INTEGER);INSERT INTO sessions VALUES('old','review',1);INSERT INTO lesson_runs VALUES('old','owner','immutable');INSERT INTO conversations VALUES('old','demo',2);",
  );
  const old = () =>
    JSON.stringify(
      ["sessions", "lesson_runs", "conversations"].map((name) => ({
        schema: isolated
          .prepare("SELECT sql FROM sqlite_master WHERE name=?")
          .get(name),
        columns: isolated.pragma(`table_info(${name})`),
        rows: isolated.prepare(`SELECT * FROM ${name}`).all(),
      })),
    );
  const before = old();
  migrateLearningContexts(isolated);
  assert.equal(old(), before);
  migrateLearningContexts(isolated);
  assert.equal(old(), before);
  for (const name of [
    "practice_session_contexts",
    "named_lesson_bindings",
    "conversation_set_bindings",
  ])
    assert.equal(
      (
        isolated.prepare(`SELECT COUNT(*) n FROM ${name}`).get() as {
          n: number;
        }
      ).n,
      0,
    );
  isolated.close();
});
