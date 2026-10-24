import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { demoWords } from "../lib/demo";
import {
  migrateLessons,
  syncMeanings,
  updateMeaning,
  payloadDigest,
} from "../lib/lesson-store";
import {
  migrateSets,
  reserveSet,
  setTargets,
  publishSet,
  readSet,
  continueSet,
  submitSetItem,
  submitSetWorksheet,
  previewDefinitions,
  definitionManifest,
} from "../lib/set-store";
import {
  authoredDefinition,
  resolveDefinitions,
  validateDefinition,
  type ManualDefinition,
} from "../lib/definitions";
import type { SetContent } from "../lib/set-types";
const p = { learning: "English", native: "Ukrainian" } as const;
function fixture(count = 10) {
  const db = new Database(":memory:");
  db.exec(readFileSync("tests/fixtures/schema-v1.sql", "utf8"));
  migrateLessons(db);
  migrateSets(db);
  const ids = Array.from({ length: count }, (_, i) => {
    const id = randomUUID(),
      w = demoWords[i];
    db.prepare(
      "INSERT INTO words(id,term,normalized,translation,example,part,learning,native,source,created,due) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      id,
      w?.term ?? `token${i}`,
      w?.term ?? `token${i}`,
      w?.translation ?? `переклад${i}`,
      w?.example ?? `We use token${i} today.`,
      w?.part ?? "noun",
      p.learning,
      p.native,
      "manual",
      i,
      0,
    );
    return id;
  });
  syncMeanings(db);
  return { db, ids };
}
function manual(db: Database.Database, ids: string[]): ManualDefinition[] {
  return previewDefinitions(db, p, ids)
    .filter((d) => !d.definition)
    .map((d) => ({
      wordId: d.wordId,
      generation: d.generation,
      revision: d.revision,
      definition: `A distinct numbered concept in this exercise, number ${ids.indexOf(d.wordId)}.`,
    }));
}
function prepare(db: Database.Database, ids: string[], modern = true) {
  const input = manual(db, ids),
    r = reserveSet(
      db,
      randomUUID(),
      "free",
      p,
      ids,
      "",
      Date.now(),
      modern ? input : undefined,
    ),
    targets = setTargets(db, r.id, p),
    defs = modern ? JSON.parse(definitionManifest(db, r.id).definitions) : [];
  const content: SetContent = {
    title: "Set",
    source: "saved-examples",
    words: targets.map((w) => ({
      wordId: w.id,
      definition: modern
        ? defs.find((d: { wordId: string }) => d.wordId === w.id).definition
        : w.translation,
      example: w.example,
      gapAnswerForm: w.term,
      part: "Noun",
    })),
    dialogue: "Examples",
    story: "Examples",
    questions: ["What did you notice?"],
  };
  publishSet(db, r.id, p, content);
  return readSet(db, r.id, p);
}
function gap(db: Database.Database, ids: string[], modern = true) {
  let v = prepare(db, ids, modern);
  v = continueSet(db, v.id, v.stage!.id, p);
  for (const i of v.stage!.items) {
    const target = v.targets.find((w) => w.id === i.wordId)!;
    const expected = modern
      ? JSON.parse(definitionManifest(db, v.id).definitions).find(
          (d: { wordId: string }) => d.wordId === i.wordId,
        ).definition
      : target.translation;
    submitSetItem(db, v.id, v.stage!.id, i.id, p, {
      kind: "choice",
      choiceId: v.stage!.choices.find((c) => c.label === expected)!.id,
    });
  }
  return continueSet(db, v.id, v.stage!.id, p);
}
const rows = (v: ReturnType<typeof readSet>) =>
  v.stage!.items.map((i) => ({
    itemId: i.id,
    answer: {
      kind: "text" as const,
      text: v.targets.find((w) => w.id === i.wordId)!.term,
    },
  }));
test("definitions are exact-sense authored, never native translation; cache is snapshot-specific and missing preparation has no writes", () => {
  const { db, ids } = fixture();
  const d = previewDefinitions(db, p, ids);
  assert.equal(d.filter((x) => x.provenance === "authored").length, 6);
  const w = db
    .prepare(
      "SELECT w.*,m.generation,m.revision FROM words w JOIN word_meanings m ON m.word_id=w.id WHERE w.id=?",
    )
    .get(ids[4]) as Parameters<typeof authoredDefinition>[0];
  assert.equal(authoredDefinition({ ...w, part: "verb" }), undefined);
  assert.equal(authoredDefinition({ ...w, native: "French" }), undefined);
  assert.equal(
    authoredDefinition({ ...w, translation: "інше значення" }),
    undefined,
  );
  assert.throws(() => validateDefinition(w.translation, w));
  assert.throws(() =>
    validateDefinition("A glimpse of something pleasant.", w),
  );
  assert.throws(
    () => reserveSet(db, randomUUID(), "free", p, ids, "", 0, []),
    /Add English definitions/,
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) n FROM lesson_runs").get() &&
      (db.prepare("SELECT COUNT(*) n FROM lesson_runs").get() as { n: number })
        .n,
    0,
  );
  assert.equal(
    (
      db.prepare("SELECT COUNT(*) n FROM word_definitions").get() as {
        n: number;
      }
    ).n,
    0,
  );
  const supplied = manual(db, ids),
    request = randomUUID(),
    r = reserveSet(db, request, "free", p, ids, "", 1, supplied);
  assert.equal(previewDefinitions(db, p, ids)[6].provenance, "manual");
  assert.equal(
    reserveSet(db, request, "free", p, ids, "", 2, supplied).id,
    r.id,
  );
  assert.throws(
    () =>
      reserveSet(
        db,
        request,
        "free",
        p,
        ids,
        "",
        2,
        supplied.map((d, i) =>
          i
            ? d
            : {
                ...d,
                definition: "A changed definition for the same request.",
              },
        ),
      ),
    /Conflicting/,
  );
  db.prepare("UPDATE words SET example='A new source example.' WHERE id=?").run(
    ids[6],
  );
  updateMeaning(
    db,
    ids[6],
    "token6",
    "переклад6",
    "A new source example.",
    "noun",
  );
  assert.equal(previewDefinitions(db, p, ids)[6].provenance, "missing");
  assert.equal(
    reserveSet(db, request, "free", p, ids, "", 3, supplied).id,
    r.id,
    "historical readback does not re-resolve edited source",
  );
});
test("old request hashes and published receipts survive migration; old keys reject new inputs", () => {
  const { db, ids } = fixture(3);
  let v = gap(db, ids, false);
  const original = { kind: "text" as const, text: "wrong" };
  submitSetItem(db, v.id, v.stage!.id, v.stage!.items[0].id, p, original);
  const request = (
    db.prepare("SELECT request_id FROM lesson_runs WHERE id=?").get(v.id) as {
      request_id: string;
    }
  ).request_id;
  const oldHash = payloadDigest(
    JSON.stringify({
      format: "set-v1",
      pair: p,
      mode: "free",
      wordIds: ids,
      name: "",
    }),
  );
  assert.equal(
    (
      db
        .prepare(
          "SELECT request_fingerprint FROM lesson_set_manifests WHERE lesson_id=?",
        )
        .get(v.id) as { request_fingerprint: string }
    ).request_fingerprint,
    oldHash,
  );
  const snapshot = JSON.stringify(
    db.prepare("SELECT * FROM lesson_receipts").all(),
  );
  migrateSets(db);
  assert.equal(reserveSet(db, request, "free", p, ids, "", 5, []).id, v.id);
  assert.throws(
    () =>
      reserveSet(db, request, "free", p, ids, "", 5, [
        {
          wordId: ids[0],
          generation: 0,
          revision: 0,
          definition: "An unrelated manual definition.",
        },
      ]),
    /earlier request/,
  );
  assert.equal(
    readSet(db, v.id, p).matchingLabel,
    "Earlier translation practice",
  );
  assert.equal(
    JSON.stringify(db.prepare("SELECT * FROM lesson_receipts").all()),
    snapshot,
  );
});
test("whole worksheet validates every payload before writes; mixed saved mistakes remain original; historical exact retry succeeds", () => {
  const { db, ids } = fixture();
  const v = gap(db, ids, false),
    batch = rows(v);
  batch[0].answer.text = "wrong";
  for (const r of batch.slice(0, 3))
    submitSetItem(db, v.id, v.stage!.id, r.itemId, p, r.answer);
  const prior = db
    .prepare("SELECT * FROM lesson_receipts WHERE step_id IN (?,?,?)")
    .all(...batch.slice(0, 3).map((r) => r.itemId));
  const count = () =>
    (
      db.prepare("SELECT COUNT(*) n FROM lesson_receipts").get() as {
        n: number;
      }
    ).n;
  const before = count();
  const conflict = batch.map((r) => ({ ...r, answer: { ...r.answer } }));
  conflict[2].answer.text = "changed";
  assert.throws(
    () => submitSetWorksheet(db, v.id, v.stage!.id, p, conflict),
    /Conflicting/,
  );
  assert.equal(count(), before);
  for (const invalid of [
    batch.slice(1),
    [...batch.slice(0, -1), batch[0]],
    [...batch].reverse(),
  ])
    assert.throws(() => submitSetWorksheet(db, v.id, v.stage!.id, p, invalid));
  const result = submitSetWorksheet(db, v.id, v.stage!.id, p, batch);
  assert.equal(count(), before + 7);
  assert.equal(result[0].correct, false);
  assert.deepEqual(
    db
      .prepare("SELECT * FROM lesson_receipts WHERE step_id IN (?,?,?)")
      .all(...batch.slice(0, 3).map((r) => r.itemId)),
    prior,
  );
  assert.equal(readSet(db, v.id, p).cursor, 2);
  continueSet(db, v.id, v.stage!.id, p);
  assert.ok(
    submitSetWorksheet(db, v.id, v.stage!.id, p, batch).every(
      (r) => r.duplicate,
    ),
  );
  assert.throws(() => submitSetWorksheet(db, v.id, v.stage!.id, p, conflict));
  assert.equal(
    (db.prepare("SELECT COUNT(*) n FROM word_skills").get() as { n: number }).n,
    0,
  );
});
test("last-row insertion failure rolls back the entire worksheet and evidence; competing payload cannot rewrite winner", () => {
  const { db, ids } = fixture();
  const v = gap(db, ids),
    batch = rows(v),
    before = JSON.stringify(db.prepare("SELECT * FROM lesson_receipts").all()),
    evidence = JSON.stringify(
      db.prepare("SELECT * FROM lesson_skill_evidence").all(),
    );
  db.exec(
    `CREATE TRIGGER fail_last BEFORE INSERT ON lesson_receipts WHEN NEW.step_id='${batch.at(-1)!.itemId}' BEGIN SELECT RAISE(ABORT,'forced last-row failure'); END`,
  );
  assert.throws(
    () => submitSetWorksheet(db, v.id, v.stage!.id, p, batch),
    /forced/,
  );
  assert.equal(
    JSON.stringify(db.prepare("SELECT * FROM lesson_receipts").all()),
    before,
  );
  assert.equal(
    JSON.stringify(db.prepare("SELECT * FROM lesson_skill_evidence").all()),
    evidence,
  );
  assert.equal(readSet(db, v.id, p).cursor, 2);
  db.exec("DROP TRIGGER fail_last");
  submitSetWorksheet(db, v.id, v.stage!.id, p, batch);
  assert.ok(
    submitSetWorksheet(db, v.id, v.stage!.id, p, batch).every(
      (r) => r.duplicate,
    ),
  );
  assert.throws(
    () =>
      submitSetWorksheet(
        db,
        v.id,
        v.stage!.id,
        p,
        batch.map((r, i) =>
          i ? r : { ...r, answer: { kind: "text", text: "other" } },
        ),
      ),
    /Conflicting/,
  );
});

test("live definition generation uses one bounded stub call, freezes learning-language definitions, rejects native/circular content without publishing", async () => {
  const { mkdtempSync } = await import("node:fs"),
    { tmpdir } = await import("node:os"),
    { join } = await import("node:path");
  process.env.WORDGROVE_DATA_DIR = mkdtempSync(
    join(tmpdir(), "definition-provider-"),
  );
  process.env.OPENAI_API_KEY = "stub-key";
  process.env.LANGFUSE_PUBLIC_KEY = "";
  process.env.LANGFUSE_SECRET_KEY = "";
  const app = await import("../lib/db"),
    { startSet } = await import("../lib/set-lessons"),
    { abandonLesson } = await import("../lib/lesson-store");
  app.addWords(
    [
      {
        term: "orbit",
        translation: "обертатися",
        part: "verb",
        example: "Planets orbit the sun.",
      },
    ],
    "manual",
    p,
  );
  const word = app.words()[0],
    original = globalThis.fetch;
  let calls = 0,
    bad = "";
  try {
    globalThis.fetch = async (_url, init) => {
      calls++;
      const req = JSON.parse(init!.body as string);
      assert.match(
        req.messages[0].content,
        /definitions EXCLUSIVELY in English/,
      );
      assert.equal(req.max_completion_tokens ?? req.max_tokens, 4200);
      const data = {
        title: "Space",
        words: [
          {
            wordId: word.id,
            definition:
              bad === "native"
                ? word.translation
                : bad === "circular"
                  ? "To orbit a larger body in space."
                  : "To move around another object in space.",
            example: "Planets orbit the sun.",
            gapAnswerForm: "orbit",
            part: "Verb",
          },
        ],
        dialogue: "We watch the planets orbit the sun.",
        story: "Objects orbit our planet.",
        questions: ["What moves around our planet?"],
      };
      return new Response(
        JSON.stringify({
          id: "stub",
          object: "chat.completion",
          model: req.model,
          choices: [
            {
              index: 0,
              finish_reason: req.tools ? "tool_calls" : "stop",
              message: req.tools
                ? {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "stub-tool",
                        type: "function",
                        function: {
                          name: "vocabulary_set",
                          arguments: JSON.stringify(data),
                        },
                      },
                    ],
                  }
                : { role: "assistant", content: JSON.stringify(data) },
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 10 },
        }),
        { headers: { "content-type": "application/json" } },
      );
    };
    const request = randomUUID(),
      v = await startSet(request, "live", p, [word.id], "", []);
    assert.equal(v.matchingContract, "definitions-v1");
    assert.equal(v.status, "active");
    assert.equal(calls, 1);
    await startSet(request, "live", p, [word.id], "", []);
    assert.equal(calls, 1);
    abandonLesson(app.db, v.id, p);
    for (const invalid of ["native", "circular"]) {
      app.db
        .prepare("DELETE FROM word_definitions WHERE word_id=?")
        .run(word.id);
      bad = invalid;
      await assert.rejects(
        () => startSet(randomUUID(), "live", p, [word.id], "", []),
        /not confirmed/,
      );
      const latest = app.db
        .prepare(
          "SELECT id,status FROM lesson_runs ORDER BY rowid DESC LIMIT 1",
        )
        .get() as { id: string; status: string };
      assert.equal(latest.status, "unknown");
      assert.equal(
        (
          app.db
            .prepare("SELECT COUNT(*) n FROM lesson_steps WHERE lesson_id=?")
            .get(latest.id) as { n: number }
        ).n,
        0,
      );
      abandonLesson(app.db, latest.id, p);
    }
    bad = "native";
    const d = {
      wordId: word.id,
      generation: 0,
      revision: 0,
      definition: "A path travelled around another body in space.",
    };
    const manualRun = await startSet(randomUUID(), "live", p, [word.id], "", [
      d,
    ]);
    const stored = JSON.parse(
      (
        app.db
          .prepare("SELECT content FROM lesson_runs WHERE id=?")
          .get(manualRun.id) as { content: string }
      ).content,
    );
    assert.equal(stored.words[0].definition, d.definition);
    assert.equal(
      previewDefinitions(app.db, p, [word.id])[0].provenance,
      "manual",
    );
    abandonLesson(app.db, manualRun.id, p);
    const replacement = {
      ...d,
      definition: "The curved course of one object around another.",
    };
    const changed = await startSet(randomUUID(), "free", p, [word.id], "", [
      replacement,
    ]);
    assert.equal(
      JSON.parse(definitionManifest(app.db, changed.id).definitions)[0]
        .definition,
      replacement.definition,
    );
  } finally {
    globalThis.fetch = original;
    process.env.OPENAI_API_KEY = "";
  }
});
