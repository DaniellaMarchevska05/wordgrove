import { namedSetFixture } from "./fixtures/named-set";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { schedule, wordSchema, enforceToolBudget } from "../lib/validation";
import { guard, boundedBody } from "../lib/security";
import { safeHistory } from "../lib/history";
process.env.WORDGROVE_DATA_DIR = mkdtempSync(join(tmpdir(), "wordgrove-unit-"));
const store = await import("../lib/db");
const {
  db,
  addWords,
  startPractice,
  submitPractice,
  words,
  progress,
  updateWord,
  deleteWord,
  setPreferences,
} = store;
function reset() {
  db.exec(
    "DELETE FROM practice_session_contexts; DELETE FROM attempts; DELETE FROM items; DELETE FROM sessions; DELETE FROM words; DELETE FROM events;",
  );
  setPreferences({ learning: "English", native: "Ukrainian" });
}
const seed = {
  term: "nurture",
  translation: "плекати",
  example: "Nurture your garden.",
  part: "verb",
};

test("scheduler fixed-clock boundaries, ratings and ease floor", () => {
  assert.deepEqual(schedule(0, 2.5, "Good", 1000), {
    interval: 1,
    ease: 2.5,
    due: 86401000,
  });
  assert.equal(schedule(0, 2.5, "Again", 1000).due, 601000);
  assert.equal(schedule(0, 2.5, "Easy", 1000).interval, 4);
  assert.equal(schedule(10, 1.3, "Hard", 1000).ease, 1.3);
  assert.equal(schedule(10, 2.5, "Good", 1000).interval, 25);
});
test("dedupe, authoritative answers, idempotent and conflicting replay", () => {
  reset();
  assert.equal(
    addWords([seed, { ...seed, term: " NURTURE " }], "manual").added,
    1,
  );
  const selection = namedSetFixture(db, store.preferences(), [words()[0].id]);
  const session = startPractice("review", Date.now(), selection);
  const item = session.items[0];
  const answer = submitPractice(session.id, item.id, "wrong", "Easy");
  assert.equal(answer.correct, false);
  assert.equal(answer.rating, "Again");
  assert.equal(answer.xp, 2);
  assert.equal(
    submitPractice(session.id, item.id, "wrong", "Easy").duplicate,
    true,
  );
  assert.throws(
    () => submitPractice(session.id, item.id, "плекати", "Easy"),
    /Conflicting/,
  );
  assert.equal(words()[0].reviews, 1);
  assert.equal(progress().xp, 7);
  assert.throws(
    () =>
      submitPractice(
        "00000000-0000-4000-8000-000000000000",
        item.id,
        "плекати",
        "Good",
      ),
    /not found/,
  );
});
test("overlapping sessions cannot review a stale word; edits invalidate snapshots", () => {
  reset();
  addWords([seed], "manual");
  const selection = namedSetFixture(db, store.preferences(), [words()[0].id]);
  const a = startPractice("quiz", Date.now(), selection),
    b = startPractice("review", Date.now(), selection);
  assert.equal(
    submitPractice(a.id, a.items[0].id, "ПЛЕКАТИ.", "Easy").correct,
    true,
  );
  assert.throws(
    () => submitPractice(b.id, b.items[0].id, "плекати", "Good"),
    /another session/,
  );
  const c = startPractice("quiz", Date.now(), selection);
  updateWord(words()[0].id, { ...seed, translation: "вирощувати" });
  assert.throws(
    () => submitPractice(c.id, c.items[0].id, "плекати", "Good"),
    /edited/,
  );
});
test("due is inclusive at exact timestamp and bounded; expired sessions rejected", () => {
  reset();
  addWords([seed], "manual");
  const word = words()[0];
  const selection = namedSetFixture(db, store.preferences(), [word.id]);
  db.prepare("UPDATE words SET due=? WHERE id=?").run(5000, word.id);
  assert.throws(() => startPractice("review", 4999, selection), /No words/);
  const s = startPractice("review", 5000, selection);
  assert.equal(s.items.length, 1);
  assert.throws(
    () =>
      submitPractice(s.id, s.items[0].id, "плекати", "Good", 5000 + 86400001),
    /expired/,
  );
});
test("history remains after deletion and progress follows selected pair", () => {
  reset();
  addWords([seed], "manual");
  const selection = namedSetFixture(db, store.preferences(), [words()[0].id]);
  const s = startPractice("quiz", Date.now(), selection);
  submitPractice(s.id, s.items[0].id, "плекати", "Good");
  deleteWord(words()[0].id);
  assert.equal(progress().reviews, 1);
  assert.equal(progress().xp, 15);
  assert.equal(progress().total, 0);
  setPreferences({ learning: "Spanish", native: "French" });
  assert.equal(progress().reviews, 0);
  assert.equal(progress().xp, 0);
  assert.equal(progress().due, 0);
});
test("validation and graph tool budget reject invalid input", () => {
  assert.throws(() => wordSchema.parse({ ...seed, term: "  " }));
  assert.throws(() => enforceToolBudget(3, 2));
  assert.throws(() => enforceToolBudget(1, 7));
  enforceToolBudget(1, 6);
});
test("tool-aware history drops partial groups, orphan tools and whole old turns", () => {
  const call = new AIMessage({
    content: "",
    tool_calls: [
      { id: "one", name: "saved_vocabulary", args: {} },
      { id: "two", name: "read_progress", args: {} },
    ],
  });
  const t1 = new ToolMessage({ content: "[]", tool_call_id: "one" }),
    t2 = new ToolMessage({ content: "{}", tool_call_id: "two" });
  assert.equal(
    safeHistory([
      t1,
      new HumanMessage("a"),
      call,
      t1,
      t2,
      new AIMessage("answer"),
    ]).length,
    5,
  );
  assert.deepEqual(
    safeHistory([new HumanMessage("a"), call, t1, new HumanMessage("b")]).map(
      (m) => m.content,
    ),
    ["a", "b"],
  );
  assert.deepEqual(
    safeHistory(
      [new HumanMessage("a"), new AIMessage("x"), new HumanMessage("b")],
      1,
    ).map((m) => m.content),
    ["b"],
  );
});
test("loopback Host and strict mutation Origin policy", () => {
  const req = (host: string, origin?: string) =>
    new Request("http://127.0.0.1/api/save", {
      headers: { host, ...(origin ? { origin } : {}) },
    });
  guard(req("127.0.0.1:3000", "http://127.0.0.1:3000"), true);
  for (const [host, origin] of [
    ["evil.com", "http://evil.com"],
    ["127.0.0.1:3000", undefined],
    ["127.0.0.1:3000", "null"],
    ["127.0.0.1:3000", "http://evil.com"],
    ["127.0.0.1.evil.com", "http://127.0.0.1.evil.com"],
  ])
    assert.throws(() => guard(req(host!, origin), true));
});
test("body reader limits actual bytes even without Content-Length", async () => {
  const req = new Request("http://127.0.0.1", {
    method: "POST",
    body: "abcdef",
  });
  await assert.rejects(() => boundedBody(req, 5), /too large/);
});
