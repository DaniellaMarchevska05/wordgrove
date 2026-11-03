import { namedSetFixture } from "./fixtures/named-set";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  companionState,
  meaningfulSentence,
  selectOutfit,
  startExpression,
  submitExpression,
  migrateCompanion,
} from "../lib/companion";
import type { Rating } from "../lib/validation";
process.env.WORDGROVE_DATA_DIR = mkdtempSync(join(tmpdir(), "pippa-unit-"));
const {
  db,
  addWords,
  words,
  updateWord,
  deleteWord,
  startPractice,
  submitPractice,
  setPreferences,
} = await import("../lib/db");
const pair = { learning: "English", native: "Ukrainian" } as const;
const other = { learning: "Spanish", native: "French" } as const;
const DAY = 86_400_000,
  T = Date.UTC(2032, 0, 1, 12);
const seed = {
  term: "art",
  translation: "мистецтво",
  example: "",
  part: "noun",
};
beforeEach(() => {
  db.exec(
    "DELETE FROM practice_session_contexts; DELETE FROM attempts; DELETE FROM items; DELETE FROM sessions; DELETE FROM words; DELETE FROM events; DELETE FROM recall_cycles; DELETE FROM recall_evidence; DELETE FROM recall_milestones; DELETE FROM companion_unlocks; DELETE FROM companion_settings; DELETE FROM expression_challenges; DELETE FROM expression_days;",
  );
  setPreferences(pair);
});
let selection: ReturnType<typeof namedSetFixture>;
function plant(term = "art") {
  addWords([{ ...seed, term }], "manual");
  const w = words().find((w) => w.term === term)!;
  db.prepare("UPDATE words SET due=? WHERE id=?").run(T, w.id);
  selection = namedSetFixture(db, pair, [w.id]);
  return w;
}
function answer(
  now: number,
  correct = true,
  rating: Rating = "Hard",
  kind: "review" | "quiz" = "review",
) {
  const s = startPractice(kind, now, selection),
    i = s.items[0];
  return {
    s,
    result: submitPractice(
      s.id,
      i.id,
      correct ? seed.translation : "wrong",
      rating,
      now,
    ),
  };
}
test("three distinct eligible dates spanning seven days earn once; quizzes and imports never qualify", () => {
  const w = plant();
  for (let n = 0; n < 100; n++) answer(T, true, "Good", "quiz");
  assert.equal(companionState(db, pair).established, 0);
  assert.equal(
    (
      db.prepare("SELECT COUNT(*) n FROM recall_evidence").get() as {
        n: number;
      }
    ).n,
    0,
  );
  // Restore a due date solely as a controlled test fixture; public APIs have no clock/due input.
  db.prepare("UPDATE words SET due=?,interval=0 WHERE id=?").run(T, w.id);
  answer(T);
  answer(T + DAY);
  answer(T + 3 * DAY);
  assert.equal(companionState(db, pair).established, 0);
  const last = answer(T + 7 * DAY);
  assert.deepEqual(last.result.earned, ["embroidery"]);
  assert.equal(
    submitPractice(
      last.s.id,
      last.s.items[0].id,
      seed.translation,
      "Hard",
      T + 7 * DAY,
    ).duplicate,
    true,
  );
  assert.throws(
    () =>
      submitPractice(
        last.s.id,
        last.s.items[0].id,
        "different",
        "Hard",
        T + 7 * DAY,
      ),
    /Conflicting/,
  );
  assert.equal(companionState(db, pair).established, 1);
});
test("due boundary captured before schedule; not-yet-due answers cannot earn", () => {
  const w = plant();
  const s = startPractice("review", T, selection);
  db.prepare("UPDATE words SET due=? WHERE id=?").run(T + 1, w.id);
  submitPractice(s.id, s.items[0].id, seed.translation, "Hard", T);
  const row = db.prepare("SELECT due,eligible FROM recall_evidence").get() as {
    due: number;
    eligible: number;
  };
  assert.deepEqual(row, { due: T + 1, eligible: 0 });
  assert.equal(companionState(db, pair).established, 0);
});
test("clock rollback cannot use future recalls to award early", () => {
  plant();
  answer(T, true, "Good");
  answer(T + 8 * DAY, true, "Good");
  answer(T + DAY, false, "Again", "quiz");
  const last = answer(T + DAY + 600000, true, "Good");
  assert.deepEqual(last.result.earned, []);
  assert.equal(companionState(db, pair).established, 0);
  assert.equal(
    (
      db
        .prepare(
          "SELECT eligible FROM recall_evidence ORDER BY seq DESC LIMIT 1",
        )
        .get() as { eligible: number }
    ).eligible,
    0,
  );
});
test("incorrect eligible recall and correct Again reset unearned qualification", () => {
  plant();
  answer(T);
  answer(T + DAY);
  answer(T + 3 * DAY, false);
  answer(T + 4 * DAY);
  answer(T + 7 * DAY);
  assert.equal(companionState(db, pair).established, 0);
  answer(T + 11 * DAY, true, "Again");
  answer(T + 12 * DAY);
  answer(T + 14 * DAY);
  assert.equal(companionState(db, pair).established, 0);
  answer(T + 19 * DAY);
  assert.equal(companionState(db, pair).established, 1);
});
test("meaning edits, including edit-back, cannot borrow old recall; stale pair and edited session reject", () => {
  const w = plant();
  answer(T);
  answer(T + DAY);
  updateWord(w.id, { ...seed, translation: "інше" });
  updateWord(w.id, seed);
  answer(T + 7 * DAY);
  assert.equal(companionState(db, pair).established, 0);
  const session = startPractice("quiz", T + 8 * DAY, selection);
  setPreferences(other);
  assert.throws(
    () =>
      submitPractice(
        session.id,
        session.items[0].id,
        seed.translation,
        "Good",
        T + 8 * DAY,
      ),
    /different languages|profile/,
  );
  assert.equal(companionState(db, other).established, 0);
});
test("permanent milestones and outfit survive misses/deletion, pair switching and normalized re-add", () => {
  const w = plant();
  answer(T);
  answer(T + DAY);
  answer(T + 7 * DAY);
  selectOutfit(db, pair, "embroidery");
  answer(T + 10 * DAY, false);
  deleteWord(w.id);
  assert.equal(companionState(db, pair).selected, "embroidery");
  assert.equal(companionState(db, other).selected, "plain");
  assert.throws(() => selectOutfit(db, other, "embroidery"), /not been earned/);
  const next = plant(" ART ");
  db.prepare("UPDATE words SET due=? WHERE id=?").run(T + 20 * DAY, next.id);
  answer(T + 20 * DAY);
  answer(T + 21 * DAY);
  answer(T + 27 * DAY);
  assert.equal(companionState(db, pair).established, 1);
});
test("award and schedule roll back atomically; overlapping sessions cannot double-award", () => {
  plant();
  answer(T);
  answer(T + DAY);
  const a = startPractice("review", T + 7 * DAY, selection),
    b = startPractice("review", T + 7 * DAY, selection);
  db.exec(
    "CREATE TEMP TRIGGER reject_attempt BEFORE INSERT ON attempts BEGIN SELECT RAISE(ABORT,'fixture failure'); END;",
  );
  assert.throws(
    () =>
      submitPractice(
        a.id,
        a.items[0].id,
        seed.translation,
        "Hard",
        T + 7 * DAY,
      ),
    /fixture failure/,
  );
  assert.equal(companionState(db, pair).established, 0);
  db.exec("DROP TRIGGER reject_attempt;");
  submitPractice(a.id, a.items[0].id, seed.translation, "Hard", T + 7 * DAY);
  assert.throws(
    () =>
      submitPractice(
        b.id,
        b.items[0].id,
        seed.translation,
        "Hard",
        T + 7 * DAY,
      ),
    /another session/,
  );
  assert.equal(companionState(db, pair).established, 1);
});
test("Unicode phrase validator excludes substring, repeated target and punctuation; short valid sentences work", () => {
  for (const [sentence, term] of [
    ["party is fun", "art"],
    ["art art hello", "art"],
    ["art !!!", "art"],
    ["art 1 2", "art"],
  ])
    assert.equal(meaningfulSentence(sentence, term), false);
  for (const [sentence, term] of [
    ["I go up", "up"],
    ["I am in", "in"],
    ["Мені подобається мистецтво", "мистецтво"],
    ["I look forward to spring", "look forward to"],
  ])
    assert.equal(meaningfulSentence(sentence, term), true);
});
test("expression has one credit per UTC day, same untrusted-text authority, idempotent conflicts and separate reward", () => {
  const w = plant();
  for (const [offset, source] of [
    [0, "typed"],
    [0, "browser"],
    [DAY, "browser"],
    [2 * DAY, "typed"],
  ] as const) {
    const c = startExpression(db, pair, w.id, T + offset);
    const r = submitExpression(
      db,
      pair,
      c.id,
      "I enjoy art",
      source,
      T + offset,
    );
    assert.equal(r.evidence, "untrusted-text");
    assert.equal(
      submitExpression(db, pair, c.id, "I enjoy art", source, T + offset)
        .duplicate,
      true,
    );
    assert.throws(
      () => submitExpression(db, pair, c.id, "I love art", source, T + offset),
      /Conflicting/,
    );
  }
  const state = companionState(db, pair);
  assert.equal(state.expressionDays, 3);
  assert.equal(state.established, 0);
  assert.deepEqual(
    state.earned.map((e) => e.outfit),
    ["flower"],
  );
  assert.equal(words()[0].reviews, 0);
});
test("expression rejects foreign pair/ID, expired, removed/edited prompts; failed validation remains retryable", () => {
  const w = plant(),
    c = startExpression(db, pair, w.id, T);
  assert.throws(() => startExpression(db, other, w.id, T), /current languages/);
  assert.throws(
    () => submitExpression(db, other, c.id, "I enjoy art", "browser", T),
    /current languages/,
  );
  assert.throws(
    () => submitExpression(db, pair, c.id, "party is fun", "typed", T),
    /two additional/,
  );
  assert.throws(
    () => submitExpression(db, pair, c.id, "I enjoy art", "typed", T + DAY + 1),
    /expired/,
  );
  updateWord(w.id, { ...seed, translation: "інше" });
  assert.throws(
    () => submitExpression(db, pair, c.id, "I enjoy art", "typed", T),
    /changed/,
  );
  deleteWord(w.id);
  assert.throws(
    () => submitExpression(db, pair, c.id, "I enjoy art", "typed", T),
    /deleted/,
  );
  assert.equal(companionState(db, pair).expressionDays, 0);
});
test("migration is repeatable and never downgrades a future schema version", () => {
  db.pragma("user_version=8");
  migrateCompanion(db);
  assert.equal(db.pragma("user_version", { simple: true }), 8);
});
