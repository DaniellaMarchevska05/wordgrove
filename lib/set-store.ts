import { freezeLevel, savedLevel } from "./level-store";
import type { LevelSnapshot } from "./learning-level";
import type Database from "better-sqlite3";
import { randomUUID, randomInt } from "node:crypto";
import { HttpError } from "./security";
import { answerKey, type Preferences } from "./validation";
import { assertTargets, payloadDigest, syncMeanings } from "./lesson-store";
import type { LessonTarget } from "./lesson-types";
import {
  categories,
  setFormat,
  gapDefinition,
  type SetContent,
  type SetDefinition,
  type SetChoice,
  type SetAnswer,
  type SetReceipt,
} from "./set-types";
import {
  cacheDefinitions,
  definitionContract,
  resolveDefinitions,
  validateDefinition,
  type ManualDefinition,
  type FrozenDefinition,
} from "./definitions";
type Db = Database.Database;
type Run = {
  id: string;
  request_id: string;
  learning: string;
  native: string;
  mode: "free" | "live";
  format: string;
  targets: string;
  content: string | null;
  status: string;
  cursor: number;
  created: number;
};
type Stage = {
  id: string;
  lesson_id: string;
  position: number;
  kind: SetDefinition["kind"];
  title: string;
  choices: string;
  text: string;
};
type Item = {
  id: string;
  lesson_id: string;
  position: number;
  definition: string;
  stage_id: string;
};
export function migrateSets(db: Db) {
  db.transaction(() => {
    const columns = db.prepare("PRAGMA table_info(lesson_runs)").all() as {
      name: string;
    }[];
    if (!columns.some((c) => c.name === "format"))
      db.exec(
        "ALTER TABLE lesson_runs ADD COLUMN format TEXT NOT NULL DEFAULT 'legacy-v4'",
      );
    const index = db.prepare("PRAGMA index_info(lesson_one_active)").all() as {
      name: string;
    }[];
    if (!index.some((c) => c.name === "format")) {
      db.exec("DROP INDEX IF EXISTS lesson_one_active");
      db.exec(
        "CREATE UNIQUE INDEX lesson_one_active ON lesson_runs(learning,native,format) WHERE status IN ('generating','active','paused','unknown')",
      );
    }
    db.exec(`CREATE TABLE IF NOT EXISTS lesson_set_manifests(lesson_id TEXT PRIMARY KEY,request_fingerprint TEXT NOT NULL,name TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS lesson_set_stages(id TEXT PRIMARY KEY,lesson_id TEXT NOT NULL,position INTEGER NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,choices TEXT NOT NULL,text TEXT NOT NULL,UNIQUE(lesson_id,position));
 CREATE TABLE IF NOT EXISTS lesson_set_members(item_id TEXT PRIMARY KEY,stage_id TEXT NOT NULL,word_id TEXT,UNIQUE(stage_id,word_id));
 CREATE TABLE IF NOT EXISTS lesson_set_exposure(lesson_id TEXT NOT NULL,word_id TEXT NOT NULL,generation INTEGER NOT NULL,revision INTEGER NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(lesson_id,word_id));`);
    const manifestColumns = db
      .prepare("PRAGMA table_info(lesson_set_manifests)")
      .all() as { name: string }[];
    for (const [name, sql] of Object.entries({
      matching_contract: "TEXT NOT NULL DEFAULT 'translations-v1'",
      definitions: "TEXT NOT NULL DEFAULT '[]'",
      manual_definitions: "TEXT NOT NULL DEFAULT '[]'",
    }))
      if (!manifestColumns.some((c) => c.name === name))
        db.exec(`ALTER TABLE lesson_set_manifests ADD COLUMN ${name} ${sql}`);
    db.exec(
      `CREATE TABLE IF NOT EXISTS word_definitions(word_id TEXT NOT NULL,learning TEXT NOT NULL,native TEXT NOT NULL,generation INTEGER NOT NULL,revision INTEGER NOT NULL,contract TEXT NOT NULL,definition TEXT NOT NULL,provenance TEXT NOT NULL,created INTEGER NOT NULL,version INTEGER NOT NULL,PRIMARY KEY(word_id,learning,native,generation,revision,contract));`,
    );
    if ((db.pragma("user_version", { simple: true }) as number) < 6)
      db.pragma("user_version=6");
  }).immediate();
}
function run(db: Db, id: string, p: Preferences) {
  const row = db
    .prepare(
      "SELECT * FROM lesson_runs WHERE id=? AND learning=? AND native=? AND format=?",
    )
    .get(id, p.learning, p.native, setFormat) as Run | undefined;
  if (!row)
    throw new HttpError(404, "Set lesson not found for these languages.");
  return row;
}
export function activeSet(db: Db, p: Preferences) {
  return db
    .prepare(
      "SELECT id FROM lesson_runs WHERE learning=? AND native=? AND format=? AND status IN ('active','paused','generating','unknown') ORDER BY created DESC LIMIT 1",
    )
    .get(p.learning, p.native, setFormat) as { id: string } | undefined;
}
export function reserveSet(
  db: Db,
  requestId: string,
  mode: "free" | "live",
  p: Preferences,
  wordIds: string[],
  name = "",
  now = Date.now(),
  manualDefinitions?: ManualDefinition[],
  levelContext?: LevelSnapshot,
) {
  if (
    wordIds.length < 1 ||
    wordIds.length > 20 ||
    new Set(wordIds).size !== wordIds.length
  )
    throw new HttpError(400, "Select 1–20 different words without duplicates.");
  return db
    .transaction(() => {
      const prior = db
        .prepare(
          "SELECT r.*,m.request_fingerprint,m.matching_contract FROM lesson_runs r LEFT JOIN lesson_set_manifests m ON m.lesson_id=r.id WHERE r.request_id=?",
        )
        .get(requestId) as
        | (Run & { request_fingerprint: string; matching_contract: string })
        | undefined;
      const modern = prior
        ? prior.matching_contract === definitionContract
        : manualDefinitions !== undefined;
      if (prior && !modern && manualDefinitions?.length)
        throw new HttpError(
          409,
          "An earlier request cannot accept new definition inputs.",
        );
      const fingerprint = payloadDigest(
        JSON.stringify({
          format: setFormat,
          pair: p,
          mode,
          wordIds,
          name,
          ...(modern
            ? {
                matchingContract: definitionContract,
                manualDefinitions: [...(manualDefinitions ?? [])].sort(
                  (a, b) =>
                    wordIds.indexOf(a.wordId) - wordIds.indexOf(b.wordId),
                ),
              }
            : {}),
        }),
      );
      if (prior) {
        if (prior.request_fingerprint !== fingerprint)
          throw new HttpError(
            409,
            "Conflicting set request. The saved selection and order cannot change.",
          );
        return { id: prior.id, created: false };
      }
      const active = activeSet(db, p);
      if (active)
        throw new HttpError(
          409,
          "Another set lesson is saved. Resume or explicitly abandon it before starting a different request.",
        );
      syncMeanings(db);
      const targets = wordIds.map((id) => {
        const row = db
          .prepare(
            "SELECT w.*,m.generation,m.revision FROM words w JOIN word_meanings m ON m.word_id=w.id WHERE w.id=? AND w.learning=? AND w.native=?",
          )
          .get(id, p.learning, p.native) as LessonTarget | undefined;
        if (!row)
          throw new HttpError(
            409,
            "A selected word is missing or belongs to another language pair.",
          );
        return row;
      });
      const resolved = modern
        ? resolveDefinitions(db, targets, p, manualDefinitions)
        : [];
      const missing = resolved.filter((d) => !d.definition);
      if (mode === "free" && missing.length)
        throw new HttpError(
          400,
          `Add ${p.learning} definitions for: ${missing.map((d) => targets.find((w) => w.id === d.wordId)!.term).join(", ")}. Or explicitly choose Live AI.`,
        );
      cacheDefinitions(db, p, resolved, now);
      const id = randomUUID();
      db.prepare(
        "INSERT INTO lesson_runs(id,request_id,learning,native,mode,format,status,targets,created,updated) VALUES(?,?,?,?,?,?,'generating',?,?,?)",
      ).run(
        id,
        requestId,
        p.learning,
        p.native,
        mode,
        setFormat,
        JSON.stringify(targets),
        now,
        now,
      );
      db.prepare(
        "INSERT INTO lesson_set_manifests(lesson_id,request_fingerprint,name,matching_contract,definitions,manual_definitions) VALUES(?,?,?,?,?,?)",
      ).run(
        id,
        fingerprint,
        name,
        modern ? definitionContract : "translations-v1",
        JSON.stringify(resolved),
        JSON.stringify(manualDefinitions ?? []),
      );
      freezeLevel(db, id, p, levelContext);
      return { id, created: true };
    })
    .immediate();
}
export function setTargets(db: Db, id: string, p: Preferences): LessonTarget[] {
  return JSON.parse(run(db, id, p).targets);
}
const shuffled = <T>(values: T[]) => {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};
export function publishSet(
  db: Db,
  id: string,
  p: Preferences,
  content: SetContent,
  now = Date.now(),
) {
  db.transaction(() => {
    const row = run(db, id, p);
    if (row.status === "active" || row.status === "complete") return;
    if (row.status !== "generating")
      throw new HttpError(409, "Set preparation is closed.");
    const targets = JSON.parse(row.targets) as LessonTarget[];
    assertTargets(db, targets, p);
    if (
      content.words.length !== targets.length ||
      new Set(content.words.map((w) => w.wordId)).size !== targets.length ||
      targets.some((w) => !content.words.some((c) => c.wordId === w.id))
    )
      throw new HttpError(
        502,
        "Set content must cover every selected word exactly once.",
      );
    const modern =
      definitionManifest(db, id).matching_contract === definitionContract;
    if (modern) {
      const frozen = JSON.parse(
        definitionManifest(db, id).definitions,
      ) as FrozenDefinition[];
      for (const d of frozen)
        if (
          d.definition &&
          content.words.find((c) => c.wordId === d.wordId)!.definition !==
            d.definition
        )
          throw new HttpError(
            409,
            "Prepared content changed a frozen definition.",
          );
    }
    if (modern)
      for (const w of targets)
        validateDefinition(
          content.words.find((c) => c.wordId === w.id)!.definition,
          w,
        );
    let position = 0;
    const stage = (
      kind: Stage["kind"],
      title: string,
      definitions: SetDefinition[],
      choices: SetChoice[] = [],
      text = "",
    ) => {
      if (
        ["match", "gap", "sort"].includes(kind) &&
        (definitions.length !== targets.length ||
          targets.some(
            (w) => definitions.filter((d) => d.wordId === w.id).length !== 1,
          ))
      )
        throw new HttpError(
          502,
          "A board omitted or duplicated a selected word.",
        );
      const stageId = randomUUID(),
        index = (
          db
            .prepare(
              "SELECT COUNT(*) n FROM lesson_set_stages WHERE lesson_id=?",
            )
            .get(id) as { n: number }
        ).n;
      db.prepare("INSERT INTO lesson_set_stages VALUES(?,?,?,?,?,?,?)").run(
        stageId,
        id,
        index,
        kind,
        title,
        JSON.stringify(choices),
        text,
      );
      for (const definition of definitions) {
        const itemId = randomUUID();
        db.prepare("INSERT INTO lesson_steps VALUES(?,?,?,?)").run(
          itemId,
          id,
          position++,
          JSON.stringify(definition),
        );
        db.prepare("INSERT INTO lesson_set_members VALUES(?,?,?)").run(
          itemId,
          stageId,
          definition.wordId || null,
        );
      }
    };
    stage("overview", "Your vocabulary set", [
      {
        kind: "overview",
        prompt:
          "Read the full list. Then match all the words to their meanings.",
      },
    ]);
    stage(
      "match",
      modern ? "Match the definitions" : "Match the meanings",
      targets.map((w) => ({
        kind: "match",
        wordId: w.id,
        prompt: w.term,
        answers: [content.words.find((c) => c.wordId === w.id)!.definition],
      })),
      shuffled(
        targets.map((w) => ({
          id: randomUUID(),
          label: content.words.find((c) => c.wordId === w.id)!.definition,
        })),
      ),
    );
    const gaps = targets.map((w) => {
      const c = content.words.find((c) => c.wordId === w.id)!;
      return gapDefinition(
        w,
        c.example,
        c.gapAnswerForm,
        modern ? c.definition : undefined,
      );
    });
    stage(
      "gap",
      "Complete the worksheet",
      gaps,
      shuffled(gaps.map((d) => ({ id: randomUUID(), label: d.answers![0] }))),
    );
    stage(
      "sort",
      "Sort the word classes",
      targets.map((w) => ({
        kind: "sort",
        wordId: w.id,
        prompt: w.term,
        answers: [content.words.find((c) => c.wordId === w.id)!.part],
      })),
      categories.map((label) => ({ id: randomUUID(), label })),
    );
    stage(
      "reading",
      "Read and listen",
      [
        {
          kind: "reading",
          prompt:
            content.source === "live"
              ? "Read the dialogue and story."
              : "Read the saved examples. No AI story was invented.",
        },
      ],
      [],
      content.source === "live"
        ? content.dialogue + "\n\n" + content.story
        : content.words
            .map(
              (w) => w.example || (modern ? `Definition: ${w.definition}` : ""),
            )
            .join("\n\n"),
    );
    stage("discussion", "Make it a conversation", [
      { kind: "discussion", prompt: content.questions.join("\n") },
    ]);
    db.prepare(
      "UPDATE lesson_runs SET content=?,status='active',updated=? WHERE id=?",
    ).run(JSON.stringify(content), now, id);
  }).immediate();
}
function stageRows(db: Db, id: string) {
  return db
    .prepare(
      "SELECT * FROM lesson_set_stages WHERE lesson_id=? ORDER BY position",
    )
    .all(id) as Stage[];
}
function items(db: Db, id: string) {
  return db
    .prepare(
      "SELECT s.*,m.stage_id FROM lesson_steps s JOIN lesson_set_members m ON m.item_id=s.id WHERE s.lesson_id=? ORDER BY s.position",
    )
    .all(id) as Item[];
}
export function readSet(db: Db, id: string, p: Preferences) {
  const row = run(db, id, p),
    targets = JSON.parse(row.targets) as LessonTarget[],
    stages = stageRows(db, id),
    all = items(db, id),
    stage = stages[row.cursor];
  const receipts = (
    db
      .prepare(
        "SELECT result FROM lesson_receipts WHERE lesson_id=? ORDER BY created,rowid",
      )
      .all(id) as { result: string }[]
  ).map((r) => JSON.parse(r.result) as SetReceipt);
  const unresolved = new Set(
    all
      .filter((i) => !receipts.some((r) => r.itemId === i.id))
      .map((i) => (JSON.parse(i.definition) as SetDefinition).wordId),
  );
  let stale = false;
  try {
    assertTargets(
      db,
      targets.filter(
        (w) => unresolved.has(w.id) || row.status === "generating",
      ),
      p,
    );
  } catch {
    stale = true;
  }
  const job = db
    .prepare(
      "SELECT state FROM paid_jobs WHERE owner_id=? AND operation='generate' LIMIT 1",
    )
    .get(id) as { state: string } | undefined;
  const bound = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='named_lesson_bindings'",
    )
    .get()
    ? (db
        .prepare(
          "SELECT set_id,revision,title FROM named_lesson_bindings WHERE lesson_id=?",
        )
        .get(id) as
        { set_id: string; revision: number; title: string } | undefined)
    : undefined;
  return {
    id,
    requestId: row.request_id,
    namedContext: bound
      ? {
          vocabularySetId: bound.set_id,
          expectedRevision: bound.revision,
          title: bound.title,
        }
      : null,
    levelContext: savedLevel(db, id),
    format: setFormat,
    matchingContract: definitionManifest(db, id).matching_contract,
    matchingLabel:
      definitionManifest(db, id).matching_contract === definitionContract
        ? "Match the definitions"
        : "Earlier translation practice",
    mode: row.mode,
    status: row.status,
    pair: p,
    name: (
      db
        .prepare("SELECT name FROM lesson_set_manifests WHERE lesson_id=?")
        .get(id) as { name: string }
    ).name,
    targets: targets.map(({ id, term, translation, part }) => ({
      id,
      term,
      translation,
      part,
    })),
    cursor: row.cursor,
    total: stages.length,
    stale,
    preparation:
      row.status === "generating" && (!job || job.state === "reserved")
        ? "resume"
        : "readback",
    stage: stage
      ? {
          id: stage.id,
          kind: stage.kind,
          title: stage.title,
          choices: JSON.parse(stage.choices) as SetChoice[],
          text: stage.text,
          items: all
            .filter((i) => i.stage_id === stage.id)
            .map((i) => {
              const { answers, ...definition } = JSON.parse(
                i.definition,
              ) as SetDefinition;
              return { id: i.id, ...definition };
            }),
        }
      : null,
    receipts,
  };
}
export function submitSetItem(
  db: Db,
  id: string,
  stageId: string,
  itemId: string,
  p: Preferences,
  answer: SetAnswer,
  now = Date.now(),
): SetReceipt {
  return db
    .transaction(() => {
      const row = run(db, id, p),
        stage = db
          .prepare("SELECT * FROM lesson_set_stages WHERE id=? AND lesson_id=?")
          .get(stageId, id) as Stage | undefined;
      const item = db
        .prepare(
          "SELECT s.*,m.stage_id FROM lesson_steps s JOIN lesson_set_members m ON m.item_id=s.id WHERE s.id=? AND s.lesson_id=? AND m.stage_id=?",
        )
        .get(itemId, id, stageId) as Item | undefined;
      if (!stage || !item)
        throw new HttpError(
          404,
          "This item is not a member of the issued stage.",
        );
      const payload = JSON.stringify(answer),
        prior = db
          .prepare(
            "SELECT payload,result FROM lesson_receipts WHERE step_id=? AND lesson_id=?",
          )
          .get(itemId, id) as { payload: string; result: string } | undefined;
      if (prior) {
        if (prior.payload !== payload)
          throw new HttpError(
            409,
            "Conflicting answer retry. The first answer is already saved.",
          );
        return { ...JSON.parse(prior.result), duplicate: true };
      }
      if (row.status !== "active" || stage.position !== row.cursor)
        throw new HttpError(
          409,
          "Only unresolved items in the current stage can be answered.",
        );
      const d = JSON.parse(item.definition) as SetDefinition,
        targets = JSON.parse(row.targets) as LessonTarget[],
        target = targets.find((w) => w.id === d.wordId);
      assertTargets(db, target ? [target] : targets, p);
      const exposed = db
        .prepare("SELECT COUNT(*) n FROM lesson_set_exposure WHERE lesson_id=?")
        .get(id) as { n: number };
      if (d.kind !== "overview" && exposed.n !== targets.length)
        throw new HttpError(
          409,
          "Read and acknowledge the whole vocabulary set first.",
        );
      let actual = "",
        correct: boolean | null = null;
      if (["match", "sort"].includes(d.kind)) {
        if (answer.kind !== "choice")
          throw new HttpError(400, "Choose an issued meaning or word class.");
        const choice = (JSON.parse(stage.choices) as SetChoice[]).find(
          (c) => c.id === answer.choiceId,
        );
        if (!choice)
          throw new HttpError(400, "Choice does not belong to this stage.");
        actual = choice.label;
        correct = d.answers!.some((v) => answerKey(v) === answerKey(actual));
      } else if (d.kind === "gap") {
        if (answer.kind !== "text")
          throw new HttpError(400, "Write an answer for this worksheet row.");
        actual = answer.text;
        correct = d.answers!.some((v) => answerKey(v) === answerKey(actual));
      } else if (d.kind === "discussion") {
        if (answer.kind !== "text" && answer.kind !== "ack")
          throw new HttpError(
            400,
            "Write a reflection or finish this practice.",
          );
      } else if (answer.kind !== "ack")
        throw new HttpError(400, "Acknowledge this reading stage.");
      const result: SetReceipt = {
        itemId,
        wordId: d.wordId,
        correct,
        expected: d.answers?.[0],
        answer,
        created: now,
        assisted: true,
      };
      db.prepare("INSERT INTO lesson_receipts VALUES(?,?,?,?,?)").run(
        itemId,
        id,
        payload,
        JSON.stringify(result),
        now,
      );
      if (d.kind === "overview")
        for (const w of targets)
          db.prepare(
            "INSERT OR IGNORE INTO lesson_set_exposure VALUES(?,?,?,?,?)",
          ).run(id, w.id, w.generation, w.revision ?? 0, now);
      if (target && ["match", "gap"].includes(d.kind))
        db.prepare(
          "INSERT INTO lesson_skill_evidence VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        ).run(
          randomUUID(),
          target.id,
          target.generation,
          p.learning,
          p.native,
          d.kind === "match" ? "recognition" : "recall",
          id,
          itemId,
          2,
          1,
          0,
          1,
          Number(correct),
          0,
          now,
        );
      return result;
    })
    .immediate();
}
export function continueSet(
  db: Db,
  id: string,
  stageId: string,
  p: Preferences,
  answer: SetAnswer = { kind: "ack" },
  now = Date.now(),
) {
  return db
    .transaction(() => {
      const row = run(db, id, p),
        stage = db
          .prepare("SELECT * FROM lesson_set_stages WHERE id=? AND lesson_id=?")
          .get(stageId, id) as Stage | undefined;
      if (!stage) throw new HttpError(404, "Stage not found.");
      const members = items(db, id).filter((i) => i.stage_id === stageId);
      const answerStage = ["overview", "reading", "discussion"].includes(
        stage.kind,
      );
      if (!answerStage && answer.kind !== "ack")
        throw new HttpError(
          409,
          "Stage continuation does not accept a different answer payload.",
        );
      if (stage.position < row.cursor) {
        if (answerStage)
          submitSetItem(db, id, stageId, members[0].id, p, answer, now);
        return readSet(db, id, p);
      }
      if (row.status !== "active" || stage.position !== row.cursor)
        throw new HttpError(409, "This is not the current stage.");
      if (answerStage)
        submitSetItem(db, id, stageId, members[0].id, p, answer, now);
      if (
        members.some(
          (i) =>
            !db
              .prepare(
                "SELECT 1 FROM lesson_receipts WHERE step_id=? AND lesson_id=?",
              )
              .get(i.id, id),
        )
      )
        throw new HttpError(
          409,
          "Complete every word in this stage before continuing.",
        );
      db.prepare(
        "UPDATE lesson_runs SET cursor=?,status=?,updated=? WHERE id=?",
      ).run(
        row.cursor + 1,
        row.cursor + 1 === stageRows(db, id).length ? "complete" : "active",
        now,
        id,
      );
      return readSet(db, id, p);
    })
    .immediate();
}
export function setPreparation(db: Db, id: string, p: Preferences) {
  const row = run(db, id, p);
  if (
    row.status !== "generating" ||
    readSet(db, id, p).preparation !== "resume"
  )
    throw new HttpError(409, "This preparation was already sent or closed.");
  return {
    requestId: row.request_id,
    mode: row.mode,
    wordIds: (JSON.parse(row.targets) as LessonTarget[]).map((w) => w.id),
    name: definitionManifest(db, id).name,
    manualDefinitions:
      definitionManifest(db, id).matching_contract === definitionContract
        ? (JSON.parse(
            definitionManifest(db, id).manual_definitions,
          ) as ManualDefinition[])
        : undefined,
  };
}

export function definitionManifest(db: Db, id: string) {
  return db
    .prepare("SELECT * FROM lesson_set_manifests WHERE lesson_id=?")
    .get(id) as {
    name: string;
    matching_contract: string;
    definitions: string;
    manual_definitions: string;
  };
}
export function previewDefinitions(db: Db, p: Preferences, wordIds: string[]) {
  if (
    wordIds.length < 1 ||
    wordIds.length > 20 ||
    new Set(wordIds).size !== wordIds.length
  )
    throw new HttpError(400, "Select 1–20 different words.");
  // Meanings are synchronized by word mutations, not by this read-only preparation lookup.
  const targets = wordIds.map((id) => {
    const w = db
      .prepare(
        "SELECT w.*,m.generation,m.revision FROM words w JOIN word_meanings m ON m.word_id=w.id WHERE w.id=? AND w.learning=? AND w.native=?",
      )
      .get(id, p.learning, p.native) as LessonTarget | undefined;
    if (!w)
      throw new HttpError(
        409,
        "A selected word changed or belongs to another language pair.",
      );
    return w;
  });
  return resolveDefinitions(db, targets, p);
}
export type WorksheetRow = {
  itemId: string;
  answer: { kind: "text"; text: string };
};
export function submitSetWorksheet(
  db: Db,
  id: string,
  stageId: string,
  p: Preferences,
  rows: WorksheetRow[],
  now = Date.now(),
) {
  return db
    .transaction(() => {
      const owner = run(db, id, p),
        stage = db
          .prepare("SELECT * FROM lesson_set_stages WHERE id=? AND lesson_id=?")
          .get(stageId, id) as Stage | undefined;
      if (!stage || stage.kind !== "gap")
        throw new HttpError(400, "This is not a worksheet stage.");
      const members = items(db, id).filter((i) => i.stage_id === stageId);
      if (
        rows.length !== members.length ||
        rows.some(
          (r, i) =>
            r.itemId !== members[i].id ||
            r.answer.kind !== "text" ||
            !r.answer.text.trim() ||
            r.answer.text.length > 300,
        )
      )
        throw new HttpError(
          400,
          "Submit every worksheet row once in the issued order.",
        );
      let unresolved = false;
      // Check every original payload before entering the insertion loop.
      for (const r of rows) {
        const prior = db
          .prepare(
            "SELECT payload FROM lesson_receipts WHERE step_id=? AND lesson_id=?",
          )
          .get(r.itemId, id) as { payload: string } | undefined;
        if (prior && prior.payload !== JSON.stringify(r.answer))
          throw new HttpError(
            409,
            "Conflicting worksheet retry. Keep every original answer, including saved mistakes.",
          );
        if (!prior) unresolved = true;
      }
      if (unresolved) {
        if (owner.status !== "active" || stage.position !== owner.cursor)
          throw new HttpError(409, "This worksheet is not current.");
        assertTargets(db, JSON.parse(owner.targets), p);
      }
      return rows.map((r) =>
        submitSetItem(db, id, stageId, r.itemId, p, r.answer, now),
      );
    })
    .immediate();
}
