import { freezeLevel, savedLevel } from "./level-store";
import type { LevelSnapshot } from "./learning-level";
import type Database from "better-sqlite3";
import { randomUUID, createHash } from "node:crypto";
import { HttpError } from "./security";
import { answerKey, type Preferences } from "./validation";
import { meaningfulSentence } from "./companion";
import {
  validateStep,
  type LessonTarget,
  type LessonContent,
  type StepDefinition,
  type LessonReceipt,
  type Skill,
} from "./lesson-types";
type Db = Database.Database;
const DAY = 86400000;
export function migrateLessons(db: Db) {
  db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS word_meanings(word_id TEXT PRIMARY KEY,generation INTEGER NOT NULL,term TEXT NOT NULL,translation TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS lesson_runs(id TEXT PRIMARY KEY,request_id TEXT NOT NULL UNIQUE,learning TEXT NOT NULL,native TEXT NOT NULL,mode TEXT NOT NULL,status TEXT NOT NULL,targets TEXT NOT NULL,content TEXT,cursor INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL,updated INTEGER NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS lesson_one_active ON lesson_runs(learning,native) WHERE status IN ('generating','active','paused','unknown');
      CREATE TABLE IF NOT EXISTS lesson_steps(id TEXT PRIMARY KEY,lesson_id TEXT NOT NULL,position INTEGER NOT NULL,definition TEXT NOT NULL,UNIQUE(lesson_id,position));
      CREATE TABLE IF NOT EXISTS lesson_exposures(step_id TEXT NOT NULL,kind TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(step_id,kind));
      CREATE TABLE IF NOT EXISTS lesson_receipts(step_id TEXT PRIMARY KEY,lesson_id TEXT NOT NULL,payload TEXT NOT NULL,result TEXT NOT NULL,created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS lesson_skill_evidence(id TEXT PRIMARY KEY,word_id TEXT NOT NULL,generation INTEGER NOT NULL,learning TEXT NOT NULL,native TEXT NOT NULL,skill TEXT NOT NULL,lesson_id TEXT NOT NULL,step_id TEXT NOT NULL UNIQUE,prompt_version INTEGER NOT NULL,first_attempt INTEGER NOT NULL,hinted INTEGER NOT NULL,exposed INTEGER NOT NULL,correct INTEGER NOT NULL,independent INTEGER NOT NULL,created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS word_skills(word_id TEXT NOT NULL,generation INTEGER NOT NULL,skill TEXT NOT NULL,learning TEXT NOT NULL,native TEXT NOT NULL,successes INTEGER NOT NULL DEFAULT 0,failures INTEGER NOT NULL DEFAULT 0,due INTEGER NOT NULL,last_credit INTEGER,last_seen INTEGER NOT NULL,last_correct INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(word_id,generation,skill));
      CREATE TABLE IF NOT EXISTS audio_prompts(id TEXT PRIMARY KEY,learning TEXT NOT NULL,native TEXT NOT NULL,target TEXT NOT NULL,prompt TEXT NOT NULL,created INTEGER NOT NULL,expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS paid_jobs(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,operation TEXT NOT NULL,revision TEXT NOT NULL,payload_digest TEXT NOT NULL,learning TEXT NOT NULL,native TEXT NOT NULL,targets TEXT NOT NULL,state TEXT NOT NULL,created INTEGER NOT NULL,dispatched INTEGER,result TEXT,request_id TEXT,error TEXT,UNIQUE(owner_id,operation,revision));
    `);
    const runColumns = db.prepare("PRAGMA table_info(lesson_runs)").all() as {
      name: string;
    }[];
    if (!runColumns.some((c) => c.name === "format"))
      db.exec(
        "ALTER TABLE lesson_runs ADD COLUMN format TEXT NOT NULL DEFAULT 'legacy-v4'",
      );
    const columns = (
      db.prepare("PRAGMA table_info(word_meanings)").all() as { name: string }[]
    ).map((c) => c.name);
    if (!columns.includes("revision"))
      db.exec(
        "ALTER TABLE word_meanings ADD COLUMN revision INTEGER NOT NULL DEFAULT 0",
      );
    if (!columns.includes("example")) {
      db.exec(
        "ALTER TABLE word_meanings ADD COLUMN example TEXT NOT NULL DEFAULT ''",
      );
      db.exec(
        "UPDATE word_meanings SET example=COALESCE((SELECT example FROM words WHERE id=word_id),'')",
      );
    }
    if (!columns.includes("part")) {
      db.exec(
        "ALTER TABLE word_meanings ADD COLUMN part TEXT NOT NULL DEFAULT ''",
      );
      db.exec(
        "UPDATE word_meanings SET part=COALESCE((SELECT part FROM words WHERE id=word_id),'')",
      );
    }
    syncMeanings(db);
    const version = db.pragma("user_version", { simple: true }) as number;
    if (version < 4) db.pragma("user_version=4");
  }).immediate();
}
export function syncMeanings(db: Db) {
  db.prepare(
    "INSERT OR IGNORE INTO word_meanings(word_id,generation,term,translation,revision,example,part) SELECT id,0,term,translation,0,example,part FROM words",
  ).run();
}
export function updateMeaning(
  db: Db,
  id: string,
  term: string,
  translation: string,
  example?: string,
  part?: string,
) {
  syncMeanings(db);
  const previous = db
    .prepare("SELECT example,part FROM word_meanings WHERE word_id=?")
    .get(id) as { example: string; part: string } | undefined;
  const nextExample = example ?? previous?.example ?? "",
    nextPart = part ?? previous?.part ?? "";
  db.prepare(
    `UPDATE word_meanings SET generation=generation+CASE WHEN term!=? OR translation!=? THEN 1 ELSE 0 END,revision=revision+CASE WHEN term!=? OR translation!=? OR example!=? OR part!=? THEN 1 ELSE 0 END,term=?,translation=?,example=?,part=? WHERE word_id=?`,
  ).run(
    term,
    translation,
    term,
    translation,
    nextExample,
    nextPart,
    term,
    translation,
    nextExample,
    nextPart,
    id,
  );
}
export function skillProgress(db: Db, p: Preferences, now = Date.now()) {
  return db
    .prepare(
      `SELECT s.*,w.term,w.translation FROM word_skills s JOIN words w ON w.id=s.word_id JOIN word_meanings m ON m.word_id=w.id AND m.generation=s.generation WHERE s.learning=? AND s.native=? ORDER BY s.failures DESC,s.due,w.created LIMIT 60`,
    )
    .all(p.learning, p.native) as {
    word_id: string;
    generation: number;
    skill: Skill;
    term: string;
    translation: string;
    successes: number;
    failures: number;
    due: number;
    last_credit: number | null;
    last_seen: number;
  }[];
}
type SkillRow = {
  word_id: string;
  generation: number;
  skill: Skill;
  successes: number;
  failures: number;
  due: number;
  last_seen: number;
  last_correct: number;
};
export function selectTargets(
  db: Db,
  p: Preferences,
  now = Date.now(),
): LessonTarget[] {
  syncMeanings(db);
  const rows = db
    .prepare(
      `SELECT w.*,m.generation,m.revision FROM words w JOIN word_meanings m ON m.word_id=w.id WHERE w.learning=? AND w.native=? ORDER BY w.created,w.id`,
    )
    .all(p.learning, p.native) as (LessonTarget & {
    due: number;
    created: number;
  })[];
  // Scheduling reads the complete current-generation state. UI pagination is never authority.
  const skills = db
    .prepare(
      `SELECT s.* FROM word_skills s JOIN word_meanings m ON m.word_id=s.word_id AND m.generation=s.generation WHERE s.learning=? AND s.native=?`,
    )
    .all(p.learning, p.native) as SkillRow[];
  const byWord = new Map<string, Partial<Record<Skill, SkillRow>>>();
  for (const skill of skills) {
    const state = byWord.get(skill.word_id) || {};
    state[skill.skill] = skill;
    byWord.set(skill.word_id, state);
  }
  const rank = (word: (typeof rows)[number]): [number, number] => {
    const state = byWord.get(word.id) || {};
    const recall = state.recall;
    const usable = (s: SkillRow | undefined) => s && s.last_seen <= now;
    // A successful later answer clears weakness; lifetime failure counters remain descriptive.
    const failed = Object.values(state).filter(
      (s) => usable(s) && s.last_correct === 0,
    );
    if (failed.length) return [0, Math.min(...failed.map((s) => s.due))];
    const due = Object.values(state).filter((s) => usable(s) && s.due <= now);
    if (due.length) return [1, Math.min(...due.map((s) => s.due))];
    if (!usable(recall)) return [2, word.due];
    if (!usable(state.recognition)) return [3, word.due];
    if (!usable(state.use)) return [4, word.due];
    return [5, Math.min(...Object.values(state).map((s) => s.due))];
  };
  return rows
    .sort((a, b) => {
      const x = rank(a),
        y = rank(b);
      return (
        x[0] - y[0] ||
        x[1] - y[1] ||
        a.created - b.created ||
        a.id.localeCompare(b.id)
      );
    })
    .slice(0, 3)
    .map(
      ({
        id,
        generation,
        revision,
        term,
        translation,
        example,
        part,
        learning,
        native,
      }) => ({
        id,
        generation,
        revision,
        term,
        translation,
        example,
        part,
        learning,
        native,
      }),
    );
}
export function assertTargets(db: Db, targets: LessonTarget[], p: Preferences) {
  for (const target of targets) {
    const current = db
      .prepare(
        `SELECT w.term,w.translation,w.learning,w.native,m.generation,m.revision FROM words w JOIN word_meanings m ON m.word_id=w.id WHERE w.id=?`,
      )
      .get(target.id) as LessonTarget | undefined;
    if (
      !current ||
      current.learning !== p.learning ||
      current.native !== p.native ||
      current.generation !== target.generation ||
      current.revision !== (target.revision ?? 0) ||
      current.term !== target.term ||
      current.translation !== target.translation
    )
      throw new HttpError(
        409,
        "A lesson word was edited or removed. Keep the saved history and start a fresh lesson.",
      );
  }
}

type RunRow = {
  id: string;
  request_id: string;
  learning: string;
  native: string;
  mode: string;
  status: string;
  format: string;
  targets: string;
  content: string | null;
  cursor: number;
  created: number;
  updated: number;
};
type StepRow = {
  id: string;
  lesson_id: string;
  position: number;
  definition: string;
};
function runRow(db: Db, id: string, p: Preferences) {
  const row = db
    .prepare("SELECT * FROM lesson_runs WHERE id=? AND learning=? AND native=?")
    .get(id, p.learning, p.native) as RunRow | undefined;
  if (!row) throw new HttpError(404, "Lesson not found for these languages.");
  return row;
}
export function activeLesson(db: Db, p: Preferences) {
  return db
    .prepare(
      "SELECT id FROM lesson_runs WHERE learning=? AND native=? AND format='legacy-v4' AND status IN ('active','paused','generating','unknown') ORDER BY created DESC LIMIT 1",
    )
    .get(p.learning, p.native) as { id: string } | undefined;
}
export function reserveLesson(
  db: Db,
  requestId: string,
  mode: "free" | "live",
  p: Preferences,
  now = Date.now(),
  levelContext?: LevelSnapshot,
) {
  return db
    .transaction(() => {
      const prior = db
        .prepare("SELECT * FROM lesson_runs WHERE request_id=?")
        .get(requestId) as RunRow | undefined;
      if (prior) {
        if (
          prior.format !== "legacy-v4" ||
          prior.learning !== p.learning ||
          prior.native !== p.native ||
          prior.mode !== mode
        )
          throw new HttpError(409, "Conflicting lesson request.");
        return { id: prior.id, created: false };
      }
      const active = activeLesson(db, p);
      if (active) {
        const existing = runRow(db, active.id, p);
        if (existing.mode !== mode)
          throw new HttpError(
            409,
            "A lesson in another mode is already in progress. Open or abandon it before starting another.",
          );
        return { id: active.id, created: false };
      }
      const targets = selectTargets(db, p, now);
      if (!targets.length)
        throw new HttpError(
          400,
          "Add at least one saved word to start a lesson.",
        );
      const id = randomUUID();
      db.prepare(
        `INSERT INTO lesson_runs(id,request_id,learning,native,mode,status,targets,created,updated) VALUES(?,?,?,?,?,'generating',?,?,?)`,
      ).run(
        id,
        requestId,
        p.learning,
        p.native,
        mode,
        JSON.stringify(targets),
        now,
        now,
      );
      freezeLevel(db, id, p, levelContext);
      return { id, created: true };
    })
    .immediate();
}
export function lessonTargets(
  db: Db,
  id: string,
  p: Preferences,
): LessonTarget[] {
  return JSON.parse(runRow(db, id, p).targets);
}
export function publishLesson(
  db: Db,
  id: string,
  p: Preferences,
  content: LessonContent,
  steps: StepDefinition[],
  now = Date.now(),
) {
  return db
    .transaction(() => {
      const run = runRow(db, id, p),
        targets = JSON.parse(run.targets) as LessonTarget[];
      if (run.status === "active" || run.status === "complete") return;
      if (run.status !== "generating")
        throw new HttpError(409, "This lesson is not ready to publish.");
      assertTargets(db, targets, p);
      if (!steps.length || steps.length > 40)
        throw new HttpError(502, "Lesson has an unsupported number of steps.");
      steps.forEach((step) => validateStep(step, targets));
      const insert = db.prepare("INSERT INTO lesson_steps VALUES(?,?,?,?)");
      steps.forEach((step, i) =>
        insert.run(randomUUID(), id, i, JSON.stringify(step)),
      );
      db.prepare(
        "UPDATE lesson_runs SET content=?,status='active',updated=? WHERE id=?",
      ).run(JSON.stringify(content), now, id);
    })
    .immediate();
}
export function failLesson(
  db: Db,
  id: string,
  p: Preferences,
  unknown = false,
  now = Date.now(),
) {
  runRow(db, id, p);
  db.prepare(
    "UPDATE lesson_runs SET status=?,updated=? WHERE id=? AND status='generating'",
  ).run(unknown ? "unknown" : "failed", now, id);
}
export function readLesson(db: Db, id: string, p: Preferences) {
  const check = runRow(db, id, p);
  if (check.format !== "legacy-v4")
    throw new HttpError(409, "Open this lesson in the set workspace.");
  const run = check,
    targets = JSON.parse(run.targets) as LessonTarget[];
  const rows = db
    .prepare("SELECT * FROM lesson_steps WHERE lesson_id=? ORDER BY position")
    .all(id) as StepRow[];
  const current = rows.find((s) => s.position === run.cursor);
  let stale = false;
  // Completed targets retain their historical snapshots; only unresolved targets can go stale.
  const unresolved = new Set(
    rows
      .filter((s) => s.position >= run.cursor)
      .map((s) => (JSON.parse(s.definition) as StepDefinition).wordId)
      .filter(Boolean),
  );
  try {
    assertTargets(
      db,
      targets.filter((w) => unresolved.has(w.id)),
      p,
    );
  } catch {
    stale = true;
  }
  let step = null;
  if (current) {
    const {
      expected: _expected,
      sourceSpan: _span,
      ...definition
    } = JSON.parse(current.definition) as StepDefinition;
    const exposures = db
      .prepare("SELECT kind FROM lesson_exposures WHERE step_id=?")
      .all(current.id) as { kind: string }[];
    step = {
      ...definition,
      id: current.id,
      position: current.position,
      hinted: exposures.some((e) => e.kind === "hint"),
      revealed: exposures.some((e) => e.kind === "reveal"),
    };
    // A hint is deliberately requested and persisted, never sent concealed in the initial payload.
    if (!step.hinted) delete step.hint;
  }
  const history = db
    .prepare(
      "SELECT result FROM lesson_receipts WHERE lesson_id=? ORDER BY created,rowid",
    )
    .all(id) as { result: string }[];
  const preparationJob = db
    .prepare(
      "SELECT state FROM paid_jobs WHERE owner_id=? AND operation='generate' ORDER BY created DESC LIMIT 1",
    )
    .get(id) as { state: string } | undefined;
  const preparation =
    run.status === "generating" &&
    (!preparationJob || preparationJob.state === "reserved")
      ? "resume"
      : run.status === "generating" || run.status === "unknown"
        ? "readback"
        : "none";
  return {
    preparation,
    id: run.id,
    levelContext: savedLevel(db, id),
    mode: run.mode,
    status: run.status,
    pair: { learning: run.learning, native: run.native },
    targets: targets.map(({ id, generation, term, learning, native }) => ({
      id,
      generation,
      term,
      learning,
      native,
    })),
    content: run.content
      ? (({ title, source }: LessonContent) => ({ title, source }))(
          JSON.parse(run.content),
        )
      : null,
    cursor: run.cursor,
    total: rows.length,
    step,
    history: history.map((r) => JSON.parse(r.result) as LessonReceipt),
    stale,
  };
}
export function pauseLesson(
  db: Db,
  id: string,
  p: Preferences,
  pause: boolean,
  now = Date.now(),
) {
  const run = runRow(db, id, p);
  if (run.status !== "active" && run.status !== "paused")
    throw new HttpError(409, "This lesson cannot be paused or resumed.");
  db.prepare("UPDATE lesson_runs SET status=?,updated=? WHERE id=?").run(
    pause ? "paused" : "active",
    now,
    id,
  );
}
export function preparationRequest(db: Db, id: string, p: Preferences) {
  const run = runRow(db, id, p),
    view = readLesson(db, id, p);
  if (run.status !== "generating" || view.preparation !== "resume")
    throw new HttpError(
      409,
      "Preparation was already sent or closed. Read its saved status instead.",
    );
  return { requestId: run.request_id, mode: run.mode as "free" | "live" };
}
export function abandonLesson(
  db: Db,
  id: string,
  p: Preferences,
  now = Date.now(),
) {
  db.transaction(() => {
    const run = runRow(db, id, p);
    if (run.status === "generating") {
      const job = db
        .prepare(
          "SELECT state FROM paid_jobs WHERE owner_id=? AND operation='generate'",
        )
        .get(id) as { state: string } | undefined;
      if (job && job.state !== "reserved")
        throw new HttpError(
          409,
          "This request was already sent. Read its status before abandoning.",
        );
      db.prepare(
        "UPDATE paid_jobs SET state='failed',error='Cancelled before dispatch.' WHERE owner_id=? AND operation='generate' AND state='reserved'",
      ).run(id);
    }
    db.prepare(
      "UPDATE lesson_runs SET status='abandoned',updated=? WHERE id=? AND status IN ('active','paused','unknown','generating')",
    ).run(now, id);
  }).immediate();
}
function currentStep(db: Db, id: string, stepId: string, p: Preferences) {
  const run = runRow(db, id, p);
  if (run.format !== "legacy-v4")
    throw new HttpError(409, "Use the set lesson answer route.");
  if (run.status !== "active")
    throw new HttpError(409, "Resume this lesson before continuing.");
  const row = db
    .prepare("SELECT * FROM lesson_steps WHERE id=? AND lesson_id=?")
    .get(stepId, id) as StepRow | undefined;
  if (!row || row.position !== run.cursor)
    throw new HttpError(
      409,
      "This is not the current lesson step. Reload the saved lesson.",
    );
  const definition = JSON.parse(row.definition) as StepDefinition,
    targets = JSON.parse(run.targets) as LessonTarget[];
  if (definition.wordId)
    assertTargets(
      db,
      targets.filter((w) => w.id === definition.wordId),
      p,
    );
  return { run, row, definition, targets };
}
export function exposeLessonStep(
  db: Db,
  id: string,
  stepId: string,
  p: Preferences,
  kind: "hint" | "reveal",
  now = Date.now(),
) {
  return db
    .transaction(() => {
      const { definition } = currentStep(db, id, stepId, p);
      if (kind === "hint" && !definition.hint)
        throw new HttpError(400, "No hint is available for this step.");
      if (kind === "reveal" && definition.kind !== "flashcard")
        throw new HttpError(400, "This step has no flashcard to reveal.");
      db.prepare("INSERT OR IGNORE INTO lesson_exposures VALUES(?,?,?)").run(
        stepId,
        kind,
        now,
      );
      return {
        text:
          kind === "hint"
            ? definition.hint!
            : definition.expected || definition.text || "",
      };
    })
    .immediate();
}
export function submitLessonStep(
  db: Db,
  id: string,
  stepId: string,
  p: Preferences,
  answer: string,
  now = Date.now(),
): LessonReceipt {
  return db
    .transaction(() => {
      // Check ownership and immutable receipt before cursor: an exact lost-response retry is safe.
      runRow(db, id, p);
      const payload = JSON.stringify({ answer });
      const prior = db
        .prepare(
          "SELECT payload,result FROM lesson_receipts WHERE step_id=? AND lesson_id=?",
        )
        .get(stepId, id) as { payload: string; result: string } | undefined;
      if (prior) {
        if (prior.payload !== payload)
          throw new HttpError(
            409,
            "Conflicting answer retry. The first answer is already saved.",
          );
        return { ...JSON.parse(prior.result), duplicate: true };
      }
      if (answer.length > 2000) throw new HttpError(400, "Answer is too long.");
      const {
        run,
        row,
        definition: d,
        targets,
      } = currentStep(db, id, stepId, p);
      const target = targets.find((w) => w.id === d.wordId);
      const exposures = db
        .prepare("SELECT kind FROM lesson_exposures WHERE step_id=?")
        .all(stepId) as { kind: string }[];
      const hinted = exposures.some((e) => e.kind === "hint"),
        revealed = exposures.some((e) => e.kind === "reveal");
      if (d.kind === "flashcard" && !revealed)
        throw new HttpError(400, "Reveal this flashcard before continuing.");
      const graded = [
        "match",
        "cloze",
        "translation",
        "order",
        "grammar",
        "use",
      ].includes(d.kind);
      let correct: boolean | null = graded
        ? answerKey(answer) === answerKey(d.expected || "")
        : null;
      if (d.kind === "use")
        correct = !!target && meaningfulSentence(answer, target.term);
      if (d.options && !d.options.includes(answer))
        throw new HttpError(400, "Choose one of the issued answers.");
      // Prior teaching within this lesson makes later retrieval assisted, even on another step.
      const priorExposure = target
        ? db
            .prepare(
              `SELECT 1 FROM lesson_receipts r JOIN lesson_steps s ON s.id=r.step_id WHERE r.lesson_id=? AND s.position<? AND (json_extract(s.definition,'$.kind') IN ('context','story') OR (json_extract(s.definition,'$.wordId')=? AND (json_extract(s.definition,'$.kind') IN ('learn','flashcard','listen','shadow','translation','cloze','match','order','grammar','use') OR EXISTS(SELECT 1 FROM lesson_exposures e WHERE e.step_id=s.id)))) LIMIT 1`,
            )
            .get(id, row.position, target.id)
        : undefined;
      const exposed = hinted || revealed || !!priorExposure;
      const latest =
        target && d.skill
          ? (db
              .prepare(
                "SELECT MAX(created) time FROM lesson_skill_evidence WHERE word_id=? AND generation=? AND skill=?",
              )
              .get(target.id, target.generation, d.skill) as {
              time: number | null;
            })
          : { time: null };
      const clockValid = latest.time === null || now >= latest.time;
      const independent =
        !!d.skill &&
        ["match", "cloze", "translation"].includes(d.kind) &&
        !exposed &&
        clockValid;
      const receipt: LessonReceipt = {
        stepId,
        kind: d.kind,
        correct,
        feedback:
          correct === null
            ? "Practice saved."
            : correct
              ? "Answer saved."
              : "First answer saved. Review the expected answer before continuing.",
        assisted: exposed,
        independent,
        created: now,
        ...(d.skill ? { skill: d.skill } : {}),
        ...(graded && d.kind !== "use" ? { expected: d.expected } : {}),
      };
      db.prepare("INSERT INTO lesson_receipts VALUES(?,?,?,?,?)").run(
        stepId,
        id,
        payload,
        JSON.stringify(receipt),
        now,
      );
      if (target && d.skill && correct !== null) {
        const qualified = clockValid && (independent || d.skill === "use");
        db.prepare(
          "INSERT INTO lesson_skill_evidence VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        ).run(
          randomUUID(),
          target.id,
          target.generation,
          p.learning,
          p.native,
          d.skill,
          id,
          stepId,
          1,
          1,
          Number(hinted),
          Number(exposed),
          Number(correct),
          Number(independent && clockValid),
          now,
        );
        if (qualified) {
          const prev = db
            .prepare(
              "SELECT * FROM word_skills WHERE word_id=? AND generation=? AND skill=?",
            )
            .get(target.id, target.generation, d.skill) as
            (SkillRow & { last_credit: number | null }) | undefined;
          const sameDay =
            prev?.last_credit !== null &&
            prev?.last_credit !== undefined &&
            Math.floor(prev.last_credit / DAY) === Math.floor(now / DAY);
          const credit = correct && !sameDay;
          const successes = (prev?.successes || 0) + Number(credit),
            failures = (prev?.failures || 0) + Number(!correct);
          const due =
            now +
            (correct ? Math.min(7, Math.max(1, successes)) * DAY : 600000);
          db.prepare(
            `INSERT INTO word_skills(word_id,generation,skill,learning,native,successes,failures,due,last_credit,last_seen,last_correct) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(word_id,generation,skill) DO UPDATE SET successes=excluded.successes,failures=excluded.failures,due=excluded.due,last_credit=excluded.last_credit,last_seen=excluded.last_seen,last_correct=excluded.last_correct`,
          ).run(
            target.id,
            target.generation,
            d.skill,
            p.learning,
            p.native,
            successes,
            failures,
            due,
            credit ? now : (prev?.last_credit ?? null),
            now,
            Number(correct),
          );
        }
      }
      const total = (
        db
          .prepare("SELECT COUNT(*) n FROM lesson_steps WHERE lesson_id=?")
          .get(id) as { n: number }
      ).n;
      db.prepare(
        "UPDATE lesson_runs SET cursor=?,status=?,updated=? WHERE id=?",
      ).run(
        run.cursor + 1,
        run.cursor + 1 === total ? "complete" : "active",
        now,
        id,
      );
      return receipt;
    })
    .immediate();
}

export type PaidJob = {
  id: string;
  owner_id: string;
  operation: string;
  revision: string;
  payload_digest: string;
  learning: string;
  native: string;
  targets: string;
  state: "reserved" | "dispatched" | "succeeded" | "failed" | "unknown";
  created: number;
  dispatched: number | null;
  result: string | null;
  request_id: string | null;
  error: string | null;
};
export const payloadDigest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
export function reservePaidJob(
  db: Db,
  ownerId: string,
  operation: string,
  revision: string,
  digest: string,
  p: Preferences,
  targets: LessonTarget[],
  now = Date.now(),
): PaidJob {
  return db
    .transaction(() => {
      if (operation === "generate") {
        const owner = runRow(db, ownerId, p);
        if (owner.status !== "generating")
          throw new HttpError(409, "Lesson preparation is no longer active.");
      }
      const prior = db
        .prepare(
          "SELECT * FROM paid_jobs WHERE owner_id=? AND operation=? AND revision=?",
        )
        .get(ownerId, operation, revision) as PaidJob | undefined;
      if (prior) {
        if (
          prior.payload_digest !== digest ||
          prior.learning !== p.learning ||
          prior.native !== p.native
        )
          throw new HttpError(409, "Conflicting paid request.");
        return prior;
      }
      assertTargets(db, targets, p);
      const id = randomUUID();
      db.prepare(
        `INSERT INTO paid_jobs(id,owner_id,operation,revision,payload_digest,learning,native,targets,state,created) VALUES(?,?,?,?,?,?,?,?,'reserved',?)`,
      ).run(
        id,
        ownerId,
        operation,
        revision,
        digest,
        p.learning,
        p.native,
        JSON.stringify(targets),
        now,
      );
      return db
        .prepare("SELECT * FROM paid_jobs WHERE id=?")
        .get(id) as PaidJob;
    })
    .immediate();
}
export function dispatchPaidJob(db: Db, id: string, now = Date.now()) {
  return db
    .transaction(() => {
      const job = db.prepare("SELECT * FROM paid_jobs WHERE id=?").get(id) as
        PaidJob | undefined;
      if (job)
        assertTargets(db, JSON.parse(job.targets), {
          learning: job.learning,
          native: job.native,
        } as Preferences);
      if (job?.operation === "generate") {
        const owner = db
          .prepare("SELECT status FROM lesson_runs WHERE id=?")
          .get(job.owner_id) as { status: string } | undefined;
        if (owner?.status !== "generating")
          throw new HttpError(
            409,
            "Lesson preparation was cancelled or closed.",
          );
      }
      const result = db
        .prepare(
          "UPDATE paid_jobs SET state='dispatched',dispatched=? WHERE id=? AND state='reserved'",
        )
        .run(now, id);
      if (result.changes !== 1)
        throw new HttpError(
          409,
          "This paid request was already dispatched. Read its saved status; do not resend it.",
        );
    })
    .immediate();
}
export function finishPaidJob(
  db: Db,
  id: string,
  result: unknown,
  requestId: string | null,
  finalize: () => void,
) {
  return db
    .transaction(() => {
      const job = db.prepare("SELECT * FROM paid_jobs WHERE id=?").get(id) as
        PaidJob | undefined;
      if (!job || job.state !== "dispatched")
        throw new HttpError(409, "Paid request is not awaiting a result.");
      finalize();
      db.prepare(
        "UPDATE paid_jobs SET state='succeeded',result=?,request_id=? WHERE id=?",
      ).run(JSON.stringify(result), requestId, id);
    })
    .immediate();
}
export function markPaidUnknown(db: Db, id: string) {
  db.transaction(() => {
    db.prepare(
      "UPDATE paid_jobs SET state='unknown',error='Outcome unknown; no automatic paid retry.' WHERE id=? AND state='dispatched'",
    ).run(id);
    db.prepare(
      "UPDATE lesson_runs SET status='unknown',updated=? WHERE status='generating' AND id IN (SELECT owner_id FROM paid_jobs WHERE id=? AND operation='generate' AND state='unknown')",
    ).run(Date.now(), id);
  }).immediate();
}
export function recoverPaidJobs(db: Db, now = Date.now()) {
  // Reserved jobs were never sent. A dispatched generation job and its owning lesson
  // become unknown together, so interrupted paid work never traps the language pair.
  db.transaction(() => {
    db.prepare(
      "UPDATE lesson_runs SET status='unknown',updated=? WHERE status='generating' AND id IN (SELECT owner_id FROM paid_jobs WHERE operation='generate' AND (state='unknown' OR (state='dispatched' AND dispatched<=?)))",
    ).run(now, now - 120000);
    db.prepare(
      "UPDATE paid_jobs SET state='unknown',error='Outcome unknown after interruption; no automatic paid retry.' WHERE state='dispatched' AND dispatched<=?",
    ).run(now - 120000);
  }).immediate();
}
