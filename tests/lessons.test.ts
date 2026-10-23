import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { migrateLessons, selectTargets } from "../lib/lesson-store";
const pair = { learning: "English", native: "Ukrainian" } as const;
const now = Date.UTC(2033, 0, 1);
function fixture(count = 24) {
  const db = new Database(":memory:");
  db.exec(
    `CREATE TABLE words(id TEXT PRIMARY KEY,term TEXT,translation TEXT,example TEXT,part TEXT,learning TEXT,native TEXT,created INTEGER,due INTEGER);`,
  );
  for (let i = 0; i < count; i++)
    db.prepare("INSERT INTO words VALUES(?,?,?,?,?,?,?,?,?)").run(
      String(i),
      `word${i}`,
      `meaning${i}`,
      "",
      "noun",
      pair.learning,
      pair.native,
      i,
      now + i,
    );
  migrateLessons(db);
  return db;
}
function trained(
  db: Database.Database,
  id: string,
  skill: string,
  due: number,
  failures = 0,
  lastCorrect = 1,
) {
  db.prepare(
    `INSERT OR REPLACE INTO word_skills(word_id,generation,skill,learning,native,successes,failures,due,last_credit,last_seen,last_correct) VALUES(?,0,?,?,?,3,?,?,?, ?,?)`,
  ).run(
    id,
    skill,
    pair.learning,
    pair.native,
    failures,
    due,
    now - 1000,
    now - 1000,
    lastCorrect,
  );
}
test("adaptive scheduling reads all skills beyond the display page and ranks by skill due", () => {
  const db = fixture();
  for (let i = 0; i < 24; i++)
    for (const skill of ["recognition", "recall", "use"])
      trained(db, String(i), skill, now + 1000 + i);
  assert.deepEqual(
    selectTargets(db, pair, now).map((w) => w.id),
    ["0", "1", "2"],
  );
  trained(db, "23", "use", now - 10);
  assert.equal(selectTargets(db, pair, now)[0].id, "23");
  db.close();
});
test("a recovered historical failure does not starve currently weak and due words", () => {
  const db = fixture(4);
  for (let i = 0; i < 4; i++)
    for (const skill of ["recognition", "recall", "use"])
      trained(db, String(i), skill, now + 10000);
  trained(db, "0", "recall", now + 10000, 100, 1);
  trained(db, "1", "recall", now - 50, 1, 0);
  trained(db, "2", "recognition", now - 100, 0, 1);
  trained(db, "3", "use", now - 200, 0, 1);
  assert.deepEqual(
    selectTargets(db, pair, now).map((w) => w.id),
    ["1", "3", "2"],
  );
  db.close();
});
test("use practice becomes a target after recognition and recall are scheduled ahead", () => {
  const db = fixture(2);
  for (let i = 0; i < 2; i++)
    for (const skill of ["recognition", "recall", "use"])
      trained(db, String(i), skill, now + 10000 + i);
  db.prepare("DELETE FROM word_skills WHERE word_id='1' AND skill='use'").run();
  assert.equal(selectTargets(db, pair, now)[0].id, "1");
  db.close();
});

import {
  reserveLesson,
  publishLesson,
  readLesson,
  submitLessonStep,
  exposeLessonStep,
  updateMeaning,
  reservePaidJob,
  dispatchPaidJob,
  finishPaidJob,
  recoverPaidJobs,
} from "../lib/lesson-store";
import type { LessonContent, StepDefinition } from "../lib/lesson-types";
function lesson(db: Database.Database, steps: StepDefinition[]) {
  const { id } = reserveLesson(db, "request", "free", pair, now);
  const content: LessonContent = {
    title: "Practice",
    dialogue: "Saved examples",
    cards: [],
    story: "Saved text",
    source: "saved-examples",
  };
  publishLesson(db, id, pair, content, steps, now);
  return { id, step: readLesson(db, id, pair).step! };
}
test("failed first answer survives replay; receipt, cursor and evidence commit atomically without legacy SRS", () => {
  const db = fixture(1);
  const { id, step } = lesson(db, [
    {
      kind: "translation",
      wordId: "0",
      title: "Recall",
      prompt: "meaning0",
      expected: "word0",
      skill: "recall",
    },
  ]);
  const before = db.prepare("SELECT * FROM words").all();
  db.exec(
    "CREATE TRIGGER reject_evidence BEFORE INSERT ON lesson_skill_evidence BEGIN SELECT RAISE(ABORT,'fixture rollback'); END",
  );
  assert.throws(
    () => submitLessonStep(db, id, step.id, pair, "wrong", now),
    /fixture rollback/,
  );
  assert.equal(readLesson(db, id, pair).cursor, 0);
  assert.equal(db.prepare("SELECT * FROM lesson_receipts").all().length, 0);
  db.exec("DROP TRIGGER reject_evidence");
  const result = submitLessonStep(db, id, step.id, pair, "wrong", now);
  assert.equal(result.correct, false);
  assert.equal(result.independent, true);
  assert.equal(
    submitLessonStep(db, id, step.id, pair, "wrong", now + 100).duplicate,
    true,
  );
  assert.throws(
    () => submitLessonStep(db, id, step.id, pair, "word0", now),
    /Conflicting/,
  );
  assert.equal(
    db.prepare("SELECT * FROM lesson_skill_evidence").all().length,
    1,
  );
  assert.deepEqual(db.prepare("SELECT * FROM words").all(), before);
  assert.equal(readLesson(db, id, pair).history[0].correct, false);
  db.close();
});
test("hinted recall stays assisted and edit-away-back invalidates unfinished snapshots", () => {
  const db = fixture(1);
  const { id, step } = lesson(db, [
    {
      kind: "translation",
      wordId: "0",
      title: "Recall",
      prompt: "meaning0",
      expected: "word0",
      hint: "word0",
      skill: "recall",
    },
  ]);
  assert.equal(readLesson(db, id, pair).step?.hint, undefined);
  exposeLessonStep(db, id, step.id, pair, "hint", now);
  const result = submitLessonStep(db, id, step.id, pair, "word0", now);
  assert.equal(result.assisted, true);
  assert.equal(result.independent, false);
  assert.equal(db.prepare("SELECT * FROM word_skills").all().length, 0);
  const next = reserveLesson(db, "next", "free", pair, now + 1);
  publishLesson(
    db,
    next.id,
    pair,
    {
      title: "Again",
      dialogue: "",
      cards: [],
      story: "",
      source: "saved-examples",
    },
    [
      {
        kind: "translation",
        wordId: "0",
        title: "Recall",
        prompt: "meaning0",
        expected: "word0",
        skill: "recall",
      },
    ],
    now,
  );
  const current = readLesson(db, next.id, pair).step!;
  updateMeaning(db, "0", "different", "meaning0");
  updateMeaning(db, "0", "word0", "meaning0");
  assert.throws(
    () => submitLessonStep(db, next.id, current.id, pair, "word0", now),
    /edited or removed/,
  );
  assert.equal(readLesson(db, next.id, pair).stale, true);
  db.close();
});
test("paid reservation conflicts, dispatch once, atomic local finalize and unknown restart semantics", () => {
  const db = fixture(1),
    targets = selectTargets(db, pair, now);
  const job = reservePaidJob(
    db,
    "owner",
    "lesson",
    "1",
    "digest",
    pair,
    targets,
    now,
  );
  assert.equal(
    reservePaidJob(db, "owner", "lesson", "1", "digest", pair, targets, now).id,
    job.id,
  );
  assert.throws(
    () =>
      reservePaidJob(db, "owner", "lesson", "1", "changed", pair, targets, now),
    /Conflicting/,
  );
  recoverPaidJobs(db, now + 1000000);
  assert.equal(
    (db.prepare("SELECT state FROM paid_jobs").get() as { state: string })
      .state,
    "reserved",
  );
  dispatchPaidJob(db, job.id, now);
  assert.throws(() => dispatchPaidJob(db, job.id, now), /already dispatched/);
  assert.throws(
    () =>
      finishPaidJob(db, job.id, { text: "result" }, null, () => {
        throw Error("rollback");
      }),
    /rollback/,
  );
  assert.equal(
    (db.prepare("SELECT state FROM paid_jobs").get() as { state: string })
      .state,
    "dispatched",
  );
  recoverPaidJobs(db, now + 120000);
  assert.equal(
    (db.prepare("SELECT state FROM paid_jobs").get() as { state: string })
      .state,
    "unknown",
  );
  assert.throws(() => dispatchPaidJob(db, job.id, now), /already dispatched/);
  db.close();
});
import { abandonLesson } from "../lib/lesson-store";
test("second-tab mode mismatch cannot publish free content into paid run; recovery releases pair after abandon", () => {
  const db = fixture(1);
  const live = reserveLesson(db, "live-request", "live", pair, now);
  const job = reservePaidJob(
    db,
    live.id,
    "generate",
    "1",
    "digest",
    pair,
    selectTargets(db, pair, now),
    now,
  );
  dispatchPaidJob(db, job.id, now);
  assert.throws(
    () => reserveLesson(db, "free-request", "free", pair, now + 1),
    /another mode/,
  );
  assert.equal(readLesson(db, live.id, pair).status, "generating");
  assert.equal(readLesson(db, live.id, pair).content, null);
  recoverPaidJobs(db, now + 120001);
  assert.equal(readLesson(db, live.id, pair).status, "unknown");
  assert.equal(
    reserveLesson(db, "same-mode", "live", pair, now + 120002).id,
    live.id,
  );
  abandonLesson(db, live.id, pair, now + 120003);
  const free = reserveLesson(db, "free-request", "free", pair, now + 120004);
  assert.notEqual(free.id, live.id);
  assert.equal(
    (
      db.prepare("SELECT state FROM paid_jobs WHERE id=?").get(job.id) as {
        state: string;
      }
    ).state,
    "unknown",
  );
  db.close();
});
import { preparationRequest, markPaidUnknown } from "../lib/lesson-store";
test("never-dispatched preparation can resume or cancel; cancelled owner prevents late reservation and dispatch", () => {
  const db = fixture(1);
  const first = reserveLesson(db, "before-job", "live", pair, now);
  assert.equal(readLesson(db, first.id, pair).preparation, "resume");
  assert.deepEqual(preparationRequest(db, first.id, pair), {
    requestId: "before-job",
    mode: "live",
  });
  abandonLesson(db, first.id, pair, now);
  assert.throws(
    () =>
      reservePaidJob(
        db,
        first.id,
        "generate",
        "1",
        "digest",
        pair,
        selectTargets(db, pair, now),
        now,
      ),
    /no longer active/,
  );
  const second = reserveLesson(db, "before-dispatch", "live", pair, now);
  const job = reservePaidJob(
    db,
    second.id,
    "generate",
    "1",
    "digest",
    pair,
    selectTargets(db, pair, now),
    now,
  );
  assert.equal(readLesson(db, second.id, pair).preparation, "resume");
  abandonLesson(db, second.id, pair, now);
  assert.throws(() => dispatchPaidJob(db, job.id, now), /cancelled or closed/);
  assert.equal(
    (
      db.prepare("SELECT state FROM paid_jobs WHERE id=?").get(job.id) as {
        state: string;
      }
    ).state,
    "failed",
  );
  const third = reserveLesson(db, "after-dispatch", "live", pair, now);
  const sent = reservePaidJob(
    db,
    third.id,
    "generate",
    "1",
    "digest",
    pair,
    selectTargets(db, pair, now),
    now,
  );
  dispatchPaidJob(db, sent.id, now);
  assert.equal(readLesson(db, third.id, pair).preparation, "readback");
  assert.throws(() => preparationRequest(db, third.id, pair), /already sent/);
  assert.throws(() => abandonLesson(db, third.id, pair, now), /already sent/);
  markPaidUnknown(db, sent.id);
  assert.equal(readLesson(db, third.id, pair).status, "unknown");
  abandonLesson(db, third.id, pair, now);
  db.close();
});

test("same-day retries cannot add skill days, rollback cannot borrow future evidence, and source-only edits invalidate snapshots", () => {
  const db = fixture(1);
  const finish = (request: string, time: number, answer = "word0") => {
    const run = reserveLesson(db, request, "free", pair, time);
    publishLesson(
      db,
      run.id,
      pair,
      {
        title: "Probe",
        dialogue: "",
        cards: [],
        story: "",
        source: "saved-examples",
      },
      [
        {
          kind: "translation",
          wordId: "0",
          title: "Recall",
          prompt: "meaning0",
          expected: "word0",
          skill: "recall",
        },
      ],
      time,
    );
    const step = readLesson(db, run.id, pair).step!;
    return submitLessonStep(db, run.id, step.id, pair, answer, time);
  };
  finish("one", now);
  finish("same-day", now + 100);
  assert.equal(
    (
      db.prepare("SELECT successes FROM word_skills").get() as {
        successes: number;
      }
    ).successes,
    1,
  );
  finish("future", now + 8 * 86400000);
  const before = db.prepare("SELECT * FROM word_skills").all();
  const rolled = finish("regression", now + 86400000);
  assert.equal(rolled.independent, false);
  assert.deepEqual(db.prepare("SELECT * FROM word_skills").all(), before);
  const run = reserveLesson(
    db,
    "source-edit",
    "free",
    pair,
    now + 9 * 86400000,
  );
  publishLesson(
    db,
    run.id,
    pair,
    {
      title: "Source",
      dialogue: "",
      cards: [],
      story: "",
      source: "saved-examples",
    },
    [
      {
        kind: "use",
        wordId: "0",
        title: "Use",
        prompt: "Use word0",
        skill: "use",
      },
    ],
    now + 9 * 86400000,
  );
  updateMeaning(db, "0", "word0", "meaning0", "A changed example.", "noun");
  assert.equal(
    (
      db.prepare("SELECT generation FROM word_meanings").get() as {
        generation: number;
      }
    ).generation,
    0,
  );
  assert.equal(readLesson(db, run.id, pair).stale, true);
  assert.throws(
    () =>
      submitLessonStep(
        db,
        run.id,
        readLesson(db, run.id, pair).step!.id,
        pair,
        "I use word0 today",
        now,
      ),
    /edited or removed/,
  );
  db.close();
});

test("generation reservations reject edit-away/back and deletion between reservation and dispatch", () => {
  for (const change of ["edit", "delete"]) {
    const db = fixture(1),
      run = reserveLesson(db, `reserved-${change}`, "live", pair, now),
      targets = selectTargets(db, pair, now);
    const job = reservePaidJob(
      db,
      run.id,
      "generate",
      "1",
      "digest",
      pair,
      targets,
      now,
    );
    if (change === "edit") {
      updateMeaning(db, "0", "other", "meaning0");
      updateMeaning(db, "0", "word0", "meaning0");
    } else db.prepare("DELETE FROM words WHERE id='0'").run();
    assert.equal(
      reservePaidJob(db, run.id, "generate", "1", "digest", pair, targets, now)
        .id,
      job.id,
    );
    assert.throws(() => dispatchPaidJob(db, job.id, now), /edited or removed/);
    assert.equal(
      (
        db.prepare("SELECT state FROM paid_jobs WHERE id=?").get(job.id) as {
          state: string;
        }
      ).state,
      "reserved",
    );
    db.close();
  }
});
