import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
process.env.WORDGROVE_DATA_DIR = mkdtempSync(join(tmpdir(), "named-sets-"));
process.env.OPENAI_API_KEY =
  process.env.LANGFUSE_PUBLIC_KEY =
  process.env.LANGFUSE_SECRET_KEY =
    "";
const app = await import("../lib/db"),
  sets = await import("../lib/vocabulary-sets"),
  profiles = await import("../lib/profiles");
const p = { learning: "Czech", native: "English" } as const;
app.setPreferences(p);
const word = (term: string) => ({
  term,
  translation: `meaning ${term}`,
  example: "",
  part: "word",
});
const create = (title = "A set") =>
  sets.mutateVocabularySet(
    app.db,
    { requestId: randomUUID(), operation: "create", title },
    p,
  ).current!;
function save(
  s: import("../lib/vocabulary-sets").VocabularySet,
  words: ReturnType<typeof word>[],
  requestId = randomUUID(),
) {
  return sets.saveWordsToVocabularySet(
    app.db,
    {
      requestId,
      setId: s.id,
      expectedRevision: s.revision,
      words,
      source: "manual",
    },
    p,
    (items) => app.addWords(items, "manual", p),
  );
}
const snapshot = () =>
  JSON.stringify(
    (
      app.db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as { name: string }[]
    ).map(({ name }) => ({
      name,
      rows: app.db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all(),
    })),
  );
test("empty named sets, durable create/rename/delete receipts and exact replay never restore a deleted set", () => {
  const requestId = randomUUID(),
    input = { requestId, operation: "create" as const, title: "Travel" };
  const first = sets.mutateVocabularySet(app.db, input, p),
    id = first.current!.id;
  assert.equal(first.current!.words.length, 0);
  assert.deepEqual(
    sets.mutateVocabularySet(app.db, input, p).receipt,
    first.receipt,
  );
  assert.throws(
    () => sets.mutateVocabularySet(app.db, { ...input, title: "Changed" }, p),
    /different set change/,
  );
  const renamed = sets.mutateVocabularySet(
    app.db,
    {
      requestId: randomUUID(),
      operation: "rename",
      setId: id,
      expectedRevision: first.current!.revision,
      title: "Travel Czech",
    },
    p,
  ).current!;
  assert.throws(
    () =>
      sets.mutateVocabularySet(
        app.db,
        {
          requestId: randomUUID(),
          operation: "rename",
          setId: id,
          expectedRevision: first.current!.revision,
          title: "Stale",
        },
        p,
      ),
    /changed elsewhere/,
  );
  sets.mutateVocabularySet(
    app.db,
    {
      requestId: randomUUID(),
      operation: "delete",
      setId: id,
      expectedRevision: renamed.revision,
    },
    p,
  );
  assert.equal(sets.mutateVocabularySet(app.db, input, p).current, null);
  assert.equal(sets.readVocabularySet(app.db, id, p), null);
});
test("shared canonical IDs are reused without overwriting meaning/example/source/SRS; ordered membership changes have CAS", () => {
  const a = create("First"),
    b = create("Second"),
    one = save(a, [word("strom"), word("dům")]).current!;
  const first = one.words[0];
  app.db
    .prepare(
      "UPDATE words SET reviews=7,interval=8,due=123,ease=2.1 WHERE id=?",
    )
    .run(first.id);
  const before = app.db.prepare("SELECT * FROM words WHERE id=?").get(first.id);
  const linked = save(b, [
    {
      ...word(" STROM "),
      translation: "different incoming meaning",
      example: "wrong incoming example",
    },
  ]);
  assert.equal(linked.receipt.added, 0);
  assert.equal(linked.current!.words[0].id, first.id);
  assert.deepEqual(
    app.db.prepare("SELECT * FROM words WHERE id=?").get(first.id),
    before,
  );
  const reordered = sets.mutateVocabularySet(
    app.db,
    {
      requestId: randomUUID(),
      operation: "members",
      setId: one.id,
      expectedRevision: one.revision,
      wordIds: [one.words[1].id, first.id],
    },
    p,
  ).current!;
  assert.deepEqual(
    reordered.words.map((w) => w.id),
    [one.words[1].id, first.id],
  );
  const old = snapshot();
  assert.throws(
    () =>
      sets.mutateVocabularySet(
        app.db,
        {
          requestId: randomUUID(),
          operation: "members",
          setId: one.id,
          expectedRevision: one.revision,
          wordIds: [],
        },
        p,
      ),
    /changed elsewhere/,
  );
  assert.equal(snapshot(), old);
});
test("99+2 capacity failure rolls back new words, meaning rows, XP, membership and receipt; duplicate union counts only distinct IDs", () => {
  const s = create("Capacity"),
    almost = save(
      s,
      Array.from({ length: 99 }, (_, i) => word(`cap-${i}`)),
    ).current!,
    before = snapshot();
  assert.throws(
    () => save(almost, [word("overflow-a"), word("overflow-b")]),
    /100 words/,
  );
  assert.equal(snapshot(), before);
  const last = save(almost, [word("CAP-0"), word("last"), word(" last ")]);
  assert.equal(last.current!.words.length, 100);
  assert.equal(last.receipt.added, 1);
  assert.equal(last.receipt.duplicates, 2);
  assert.equal(last.receipt.linked, 1);
});
test("concurrent final-slot appends via real POST commit exactly one; stale loser inserts no word or receipt", async () => {
  app.setPreferences(p);
  const route = await import("../app/api/[...path]/route"),
    s = save(
      create("Concurrent"),
      Array.from({ length: 99 }, (_, i) => word(`race-${i}`)),
    ).current!,
    origin = "http://127.0.0.1:4700";
  const ids = [randomUUID(), randomUUID()];
  const responses = await Promise.all(
    ids.map((requestId, i) =>
      route.POST(
        new Request(`${origin}/api/save`, {
          method: "POST",
          headers: {
            Host: "127.0.0.1:4700",
            Origin: origin,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            setId: s.id,
            setRevision: s.revision,
            requestId,
            words: [word(`winner-${i}`)],
            source: "manual",
            preferences: p,
          }),
        }),
      ),
    ),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(sets.readVocabularySet(app.db, s.id, p)!.words.length, 100);
  assert.equal(
    (
      app.db
        .prepare("SELECT count(*) n FROM words WHERE term LIKE 'winner-%'")
        .get() as { n: number }
    ).n,
    1,
  );
  assert.equal(
    ids.filter((id) => sets.readVocabularyMutation(app.db, id, p)).length,
    1,
  );
});
test("old Save replay after unlink/edit/delete returns current state, never relinks or restores frozen word data", () => {
  const s = create("History"),
    requestId = randomUUID(),
    input = {
      requestId,
      setId: s.id,
      expectedRevision: s.revision,
      words: [word("history-word")],
      source: "manual" as const,
    };
  const result = sets.saveWordsToVocabularySet(app.db, input, p, (w) =>
      app.addWords(w, "manual", p),
    ),
    w = result.current!.words[0];
  app.updateWord(w.id, {
    ...word("history-word"),
    translation: "new current meaning",
    example: "Current example.",
  });
  const replay = sets.saveWordsToVocabularySet(app.db, input, p, () => {
    throw new Error("must not save");
  });
  assert.equal(replay.current!.words[0].translation, "new current meaning");
  const empty = sets.mutateVocabularySet(
    app.db,
    {
      requestId: randomUUID(),
      operation: "members",
      setId: s.id,
      expectedRevision: result.current!.revision,
      wordIds: [],
    },
    p,
  ).current!;
  const before = snapshot();
  assert.equal(
    sets.saveWordsToVocabularySet(app.db, input, p, () => {
      throw new Error();
    }).current!.words.length,
    0,
  );
  assert.equal(snapshot(), before);
  sets.mutateVocabularySet(
    app.db,
    {
      requestId: randomUUID(),
      operation: "delete",
      setId: s.id,
      expectedRevision: empty.revision,
    },
    p,
  );
  assert.equal(
    sets.saveWordsToVocabularySet(app.db, input, p, () => {
      throw new Error();
    }).current,
    null,
  );
  assert.ok(app.words().some((v) => v.id === w.id));
});
test("foreign members/empty owned operations reject without writes even with no profile header; membership receipt cannot cross profiles", async () => {
  const a = create("Owner"),
    stored = save(a, [word("owned-word")]).current!,
    foreign = profiles.createProfile(
      app.db,
      { learning: "English", native: "English" },
      true,
    );
  app.addWords([word("foreign-word")], "manual", {
    learning: "English",
    native: "English",
  });
  const foreignWord = app.words().find((w) => w.term === "foreign-word")!;
  app.setPreferences(p);
  let before = snapshot();
  assert.throws(
    () =>
      sets.mutateVocabularySet(
        app.db,
        {
          requestId: randomUUID(),
          operation: "members",
          setId: a.id,
          expectedRevision: stored.revision,
          wordIds: [foreignWord.id],
        },
        p,
      ),
    /another profile/,
  );
  assert.equal(snapshot(), before);
  const route = await import("../app/api/[...path]/route");
  profiles.switchProfile(app.db, foreign.id);
  before = snapshot();
  const r = await route.POST(
    new Request("http://127.0.0.1:4700/api/vocabulary-set-mutate", {
      method: "POST",
      headers: {
        Host: "127.0.0.1:4700",
        Origin: "http://127.0.0.1:4700",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        requestId: randomUUID(),
        operation: "members",
        setId: a.id,
        expectedRevision: stored.revision,
        wordIds: [],
      }),
    }),
  );
  assert.equal(r.status, 404);
  assert.equal(snapshot(), before);
  app.setPreferences(p);
});
test("deleting a shared Word bumps both membership revisions atomically and leaves historical lesson snapshots untouched", () => {
  const one = save(create("Delete A"), [word("shared-delete")]).current!,
    two = save(create("Delete B"), [word("shared-delete")]).current!,
    w = one.words[0];
  const lessonId = randomUUID(),
    target = JSON.stringify([{ ...w, generation: 0, revision: 0 }]);
  app.db
    .prepare(
      "INSERT INTO lesson_runs(id,request_id,learning,native,mode,status,targets,cursor,created,updated,format) VALUES(?,?,?,?,?,'complete',?,0,1,1,'legacy-v4')",
    )
    .run(lessonId, randomUUID(), p.learning, p.native, "free", target);
  app.deleteWord(w.id);
  assert.equal(
    sets.readVocabularySet(app.db, one.id, p)!.revision,
    one.revision + 1,
  );
  assert.equal(
    sets.readVocabularySet(app.db, two.id, p)!.revision,
    two.revision + 1,
  );
  assert.equal(sets.readVocabularySet(app.db, one.id, p)!.words.length, 0);
  assert.equal(
    (
      app.db
        .prepare("SELECT targets FROM lesson_runs WHERE id=?")
        .get(lessonId) as { targets: string }
    ).targets,
    target,
  );
});
test("receipt insertion fault rolls back Save and membership in one transaction", () => {
  const s = create("Rollback"),
    before = snapshot();
  app.db.exec(
    "CREATE TEMP TRIGGER fail_set_receipt BEFORE INSERT ON vocabulary_set_mutations BEGIN SELECT RAISE(ABORT,'receipt fault'); END",
  );
  try {
    assert.throws(() => save(s, [word("must-not-exist")]), /receipt fault/);
  } finally {
    app.db.exec("DROP TRIGGER fail_set_receipt");
  }
  assert.equal(snapshot(), before);
});
