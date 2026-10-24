import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  migrateLessons,
  reserveLesson,
  publishLesson,
  updateMeaning,
  reservePaidJob,
  dispatchPaidJob,
  abandonLesson,
} from "../lib/lesson-store";
import {
  migrateSets,
  activeSet,
  reserveSet,
  publishSet,
  readSet,
  setTargets,
  submitSetItem,
  continueSet,
} from "../lib/set-store";
import { categories, type SetContent } from "../lib/set-types";
const pair = { learning: "English", native: "Ukrainian" } as const;
function fixture(count = 10) {
  const db = new Database(":memory:");
  db.exec(readFileSync("tests/fixtures/schema-v1.sql", "utf8"));
  migrateLessons(db);
  migrateSets(db);
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const id = randomUUID();
    ids.push(id);
    db.prepare(
      "INSERT INTO words(id,term,normalized,translation,example,part,learning,native,source,created,due) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      id,
      `word${i}`,
      `word${i}`,
      `meaning${i}`,
      `We use word${i} each day.`,
      i === 0 ? "adverb" : "noun",
      pair.learning,
      pair.native,
      "manual",
      i,
      0,
    );
  }
  return { db, ids };
}
function prepare(db: Database.Database, ids: string[]) {
  const result = reserveSet(db, randomUUID(), "free", pair, ids, "Ten words");
  const targets = setTargets(db, result.id, pair);
  const content: SetContent = {
    title: "Ten words",
    source: "saved-examples",
    words: targets.map((w) => ({
      wordId: w.id,
      definition: w.translation,
      example: w.example,
      gapAnswerForm: w.term,
      part: w.part === "adverb" ? "Adverb" : "Noun",
    })),
    dialogue: "Saved examples",
    story: "Saved examples",
    questions: ["How will you use these words?"],
  };
  publishSet(db, result.id, pair, content);
  return readSet(db, result.id, pair);
}
test("ten-word stages cover exact ordered set; out-of-order receipts preserve wrong first answer and supported-only evidence", () => {
  const { db, ids } = fixture(),
    before = db.prepare("SELECT * FROM words").all();
  let view = prepare(db, ids);
  assert.deepEqual(
    view.targets.map((w) => w.id),
    ids,
  );
  assert.equal(view.total, 6);
  assert.equal(view.stage!.kind, "overview");
  view = continueSet(db, view.id, view.stage!.id, pair);
  assert.equal(
    db.prepare("SELECT * FROM lesson_set_exposure").all().length,
    10,
  );
  for (const kind of ["match", "gap", "sort"]) {
    const stage = view.stage!;
    assert.equal(stage.kind, kind);
    assert.deepEqual(
      stage.items.map((i) => i.wordId),
      ids,
    );
    assert.equal(new Set(stage.items.map((i) => i.id)).size, 10);
    assert.throws(
      () => continueSet(db, view.id, stage.id, pair),
      /Complete every/,
    );
    for (const [index, item] of [...stage.items].reverse().entries()) {
      const expected =
        kind === "match"
          ? view.targets.find((w) => w.id === item.wordId)!.translation
          : kind === "sort"
            ? item.wordId === ids[0]
              ? "Adverb"
              : "Noun"
            : view.targets.find((w) => w.id === item.wordId)!.term;
      const answer =
        kind === "gap"
          ? { kind: "text" as const, text: index === 0 ? "wrong" : expected }
          : {
              kind: "choice" as const,
              choiceId: stage.choices.find(
                (c) =>
                  c.label ===
                  (index === 0 && kind === "match" ? "meaning0" : expected),
              )!.id,
            };
      const result = submitSetItem(
        db,
        view.id,
        stage.id,
        item.id,
        pair,
        answer,
      );
      assert.equal(result.assisted, true);
      assert.equal(
        submitSetItem(db, view.id, stage.id, item.id, pair, answer).duplicate,
        true,
      );
      assert.throws(
        () =>
          submitSetItem(db, view.id, stage.id, item.id, pair, {
            kind: "text",
            text: "changed",
          }),
        /Conflicting/,
      );
    }
    view = continueSet(db, view.id, stage.id, pair);
  }
  view = continueSet(db, view.id, view.stage!.id, pair);
  const discussion = view.stage!.id;
  view = continueSet(db, view.id, discussion, pair, {
    kind: "text",
    text: "First reflection.",
  });
  assert.equal(view.status, "complete");
  assert.equal(
    continueSet(db, view.id, discussion, pair, {
      kind: "text",
      text: "First reflection.",
    }).status,
    "complete",
  );
  assert.throws(
    () =>
      continueSet(db, view.id, discussion, pair, {
        kind: "text",
        text: "Changed reflection.",
      }),
    /Conflicting/,
  );
  assert.throws(
    () => continueSet(db, view.id, discussion, pair, { kind: "ack" }),
    /Conflicting/,
  );
  assert.deepEqual(db.prepare("SELECT * FROM words").all(), before);
  assert.equal(db.prepare("SELECT * FROM word_skills").all().length, 0);
  assert.equal(db.prepare("SELECT * FROM events").all().length, 0);
  assert.equal(db.prepare("SELECT * FROM attempts").all().length, 0);
  const evidence = db
    .prepare("SELECT exposed,independent FROM lesson_skill_evidence")
    .all() as { exposed: number; independent: number }[];
  assert.equal(evidence.length, 20);
  assert(evidence.every((e) => e.exposed === 1 && e.independent === 0));
  db.close();
});
test("fingerprints bind exact ordered IDs, duplicate meanings are equivalent, foreign/future items and changed snapshots reject", () => {
  const { db, ids } = fixture(3),
    request = randomUUID(),
    reservation = reserveSet(db, request, "free", pair, ids);
  assert.throws(
    () => reserveSet(db, request, "free", pair, [...ids].reverse()),
    /Conflicting/,
  );
  assert.throws(
    () => reserveSet(db, request, "free", pair, [ids[0], ids[0]]),
    /different words/,
  );
  assert.throws(
    () => reserveSet(db, randomUUID(), "free", pair, ids),
    /Another set/,
  );
  const targets = setTargets(db, reservation.id, pair);
  publishSet(db, reservation.id, pair, {
    title: "Equal meanings",
    source: "saved-examples",
    words: targets.map((w) => ({
      wordId: w.id,
      definition: "same meaning",
      example: w.example,
      gapAnswerForm: w.term,
      part: "Noun",
    })),
    dialogue: "",
    story: "",
    questions: ["Discuss."],
  });
  let view = readSet(db, reservation.id, pair);
  const future = db
    .prepare(
      "SELECT id FROM lesson_set_stages WHERE lesson_id=? AND kind='gap'",
    )
    .get(view.id) as { id: string };
  assert.throws(
    () => continueSet(db, view.id, future.id, pair),
    /current stage/,
  );
  view = continueSet(db, view.id, view.stage!.id, pair);
  const stage = view.stage!,
    item = stage.items[0],
    answer = { kind: "choice" as const, choiceId: stage.choices[1].id };
  assert.equal(
    submitSetItem(db, view.id, stage.id, item.id, pair, answer).correct,
    true,
  );
  updateMeaning(db, ids[0], "changed", "meaning0");
  updateMeaning(db, ids[0], "word0", "meaning0");
  assert.equal(
    submitSetItem(db, view.id, stage.id, item.id, pair, answer).duplicate,
    true,
  );
  db.prepare("DELETE FROM words WHERE id=?").run(ids[1]);
  assert.throws(
    () => submitSetItem(db, view.id, stage.id, stage.items[1].id, pair, answer),
    /edited or removed/,
  );
  assert.throws(
    () =>
      submitSetItem(db, view.id, stage.id, stage.items[2].id, pair, {
        kind: "choice",
        choiceId: randomUUID(),
      }),
    /does not belong/,
  );
  assert.throws(
    () =>
      submitSetItem(
        db,
        view.id,
        stage.id,
        stage.items[2].id,
        { learning: "Spanish", native: "French" },
        answer,
      ),
    /not found/,
  );
  db.close();
});
process.env.WORDGROVE_DATA_DIR = mkdtempSync(join(tmpdir(), "sets-routes-"));
process.env.OPENAI_API_KEY = "";
process.env.LANGFUSE_PUBLIC_KEY = "";
process.env.LANGFUSE_SECRET_KEY = "";
test("wrong-format pause/resume/abandon routes reject before mutating either run or interrupted jobs", async () => {
  const { db, addWords, words } = await import("../lib/db"),
    route = await import("../app/api/[...path]/route");
  addWords(
    [
      {
        term: "art",
        translation: "мистецтво",
        example: "I enjoy art today.",
        part: "noun",
      },
    ],
    "manual",
    pair,
  );
  const legacy = reserveLesson(db, randomUUID(), "free", pair);
  publishLesson(
    db,
    legacy.id,
    pair,
    {
      title: "Legacy",
      dialogue: "",
      cards: [],
      story: "",
      source: "saved-examples",
    },
    [{ kind: "context", title: "Read", prompt: "Read." }],
  );
  const set = reserveSet(db, randomUUID(), "free", pair, [words()[0].id]);
  const job = reservePaidJob(
    db,
    legacy.id,
    "audio",
    "1",
    "digest",
    pair,
    setTargets(db, set.id, pair),
    Date.now() - 140000,
  );
  dispatchPaidJob(db, job.id, Date.now() - 140000);
  const snapshot = () =>
    JSON.stringify([
      db.prepare("SELECT * FROM lesson_runs").all(),
      db.prepare("SELECT * FROM paid_jobs").all(),
    ]);
  for (const action of ["pause", "resume", "abandon"])
    for (const [path, id] of [
      ["set-state", legacy.id],
      ["lesson-state", set.id],
    ]) {
      const before = snapshot();
      const response = await route.POST(
        new Request(`http://127.0.0.1:3500/api/${path}`, {
          method: "POST",
          headers: {
            Host: "127.0.0.1:3500",
            Origin: "http://127.0.0.1:3500",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ lessonId: id, action }),
        }),
      );
      assert([404, 409].includes(response.status));
      assert.equal(snapshot(), before);
    }
});

test("one and twenty word sets never truncate; inflected gap forms are local to their frozen exercise", async () => {
  const { gapDefinition } = await import("../lib/set-types");
  const { answerKey } = await import("../lib/validation");
  for (const count of [1, 20]) {
    const { db, ids } = fixture(count);
    const view = prepare(db, ids);
    assert.equal(view.targets.length, count);
    const stages = db
      .prepare(
        "SELECT id FROM lesson_set_stages WHERE lesson_id=? AND kind IN ('match','gap','sort')",
      )
      .all(view.id) as { id: string }[];
    for (const stage of stages)
      assert.equal(
        (
          db
            .prepare(
              "SELECT COUNT(*) n FROM lesson_set_members WHERE stage_id=?",
            )
            .get(stage.id) as { n: number }
        ).n,
        count,
      );
    db.close();
  }
  const target = {
    ...pair,
    id: randomUUID(),
    generation: 0,
    revision: 0,
    term: "inhale",
    translation: "вдихати",
    example: "",
    part: "verb",
  };
  const definition = gapDefinition(
    target,
    "She is inhaling slowly.",
    "inhaling",
  );
  assert.deepEqual(definition.answers, ["inhaling"]);
  assert.equal(definition.prompt, "She is ____ slowly.");
  assert.notEqual(answerKey("inhale"), answerKey("inhaling"));
});
test("Tutor resolves the complete frozen set server-side instead of accepting a client word list", async () => {
  const { db, addWords, words } = await import("../lib/db");
  const { turnTools } = await import("../lib/tutor");
  const existing = activeSet(db, pair);
  if (existing) abandonLesson(db, existing.id, pair);
  addWords(
    Array.from({ length: 10 }, (_, n) => ({
      term: `context${n}`,
      translation: `значення${n}`,
      example: `We use context${n} today.`,
      part: "noun",
    })),
    "manual",
    pair,
  );
  const ids = words()
      .filter((w) => w.term.startsWith("context"))
      .map((w) => w.id),
    run = reserveSet(db, randomUUID(), "free", pair, ids);
  const tools = turnTools(pair, undefined, run.id),
    setTool = tools.find((t) => t.name === "selected_set")!;
  const value = JSON.parse(String(await setTool.invoke({})));
  assert.deepEqual(
    value.terms,
    setTargets(db, run.id, pair).map((w) => w.term),
  );
  assert.equal(value.terms.length, 10);
  assert.throws(
    () =>
      turnTools({ learning: "Spanish", native: "French" }, undefined, run.id),
    /not found/,
  );
});

test("unambiguous word-class subtypes keep their parent class, mixed or unknown labels stay explicit", async () => {
  const { category } = await import("../lib/set-types");
  for (const value of ["phrasal verb", "verb phrase", " Verb "])
    assert.equal(category(value), "Verb");
  for (const value of ["proper noun", "noun phrase", "NOUN"])
    assert.equal(category(value), "Noun");
  assert.equal(category("adverb"), "Adverb");
  for (const value of ["noun / verb", "mixed", "word", ""])
    assert.equal(category(value), "Other / unspecified");
});
