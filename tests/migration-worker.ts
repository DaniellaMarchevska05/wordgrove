import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mutateVocabularySet } from "../lib/vocabulary-sets";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import Database from "better-sqlite3";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import {
  StateGraph,
  MessagesAnnotation,
  START,
  END,
} from "@langchain/langgraph";
import { HumanMessage, AIMessage } from "@langchain/core/messages";
const dir = process.env.WORDGROVE_DATA_DIR!;
const thread = "00000000-0000-4000-8000-000000000001";
const legacyTables = [
  "settings",
  "words",
  "sessions",
  "items",
  "attempts",
  "events",
  "conversations",
  "messages",
  "usage",
];
function snapshot(db: Database.Database) {
  const tables = [
    ...legacyTables,
    ...(readFileSync(resolve(dir, "baseline-version.txt"), "utf8") >= "3"
      ? [
          "recall_cycles",
          "recall_evidence",
          "recall_milestones",
          "companion_unlocks",
          "companion_settings",
          "expression_challenges",
          "expression_days",
        ]
      : []),
    ...(readFileSync(resolve(dir, "baseline-version.txt"), "utf8") === "4"
      ? [
          "word_meanings",
          "lesson_runs",
          "lesson_steps",
          "lesson_exposures",
          "lesson_receipts",
          "lesson_skill_evidence",
          "word_skills",
          "audio_prompts",
          "paid_jobs",
        ]
      : []),
    ...["story_rewards", "sentence_encounters"].filter((name) =>
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
        .get(name),
    ),
  ];
  return Object.fromEntries(
    tables.map((table) => [
      table,
      db
        .prepare(`SELECT * FROM ${table} ORDER BY rowid`)
        .all()
        .map((value) => {
          if (table === "lesson_runs") {
            const { format, ...original } = value as Record<string, unknown>;
            return original;
          }
          return value;
        }),
    ]),
  );
}
if (["v1", "v2", "v3", "v4"].includes(process.argv[2])) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "baseline-version.txt"), process.argv[2].slice(1));
  const db = new Database(resolve(dir, "wordgrove.sqlite"));
  db.pragma("journal_mode=WAL");
  db.exec(readFileSync("tests/fixtures/schema-v1.sql", "utf8"));
  if (process.argv[2] !== "v1")
    db.exec(readFileSync("tests/fixtures/schema-v2-additions.sql", "utf8"));
  db.prepare(
    "INSERT INTO words (id,term,normalized,translation,example,part,learning,native,source,created,due,interval,ease,reviews) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    "legacy-word",
    "nurture",
    "nurture",
    "плекати",
    "Nurture a quiet garden.",
    "verb",
    "English",
    "Ukrainian",
    "manual",
    1710000000000,
    1950000000000,
    4.7,
    2.1,
    2,
  );
  for (const kind of ["review", "quiz"]) {
    const session = `legacy-${kind}`,
      item = `item-${kind}`;
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
      session,
      kind,
      1710000000000,
    );
    db.prepare("INSERT INTO items VALUES(?,?,?,?,?,?,?,?)").run(
      item,
      session,
      "legacy-word",
      1,
      "плекати",
      "nurture",
      "[]",
      1,
    );
    db.prepare("INSERT INTO attempts VALUES(?,?,?,?,?,?,?,?,?,?)").run(
      item,
      "legacy-word",
      "плекати",
      "Good",
      "Good",
      1,
      1710000000001,
      '{"correct":true}',
      "English",
      "Ukrainian",
    );
    db.prepare("INSERT INTO events VALUES(?,?,?,?,?,?)").run(
      `event-${kind}`,
      kind,
      10,
      1710000000001,
      "English",
      "Ukrainian",
    );
  }
  db.prepare("INSERT INTO events VALUES(?,?,?,?,?,?)").run(
    "event-plant",
    "plant",
    5,
    1710000000000,
    "English",
    "Ukrainian",
  );
  db.prepare("INSERT INTO conversations VALUES(?,?,?)").run(
    thread,
    "demo",
    1710000000000,
  );
  db.prepare("INSERT INTO messages VALUES(?,?,?,?,?)").run(
    "message-user",
    thread,
    "user",
    "Legacy transcript placeholder.",
    1710000000000,
  );
  db.prepare("INSERT INTO messages VALUES(?,?,?,?,?)").run(
    "message-assistant",
    thread,
    "assistant",
    "A legacy reply.",
    1710000000001,
  );
  db.prepare("INSERT INTO usage VALUES(?,?,?,?,?,?,?,?)").run(
    "legacy-usage",
    "extraction",
    "legacy-model",
    40,
    10,
    120,
    1,
    1710000000001,
  );
  if (["v3", "v4"].includes(process.argv[2])) {
    const {
      migrateCompanion,
      recordRecall,
      startExpression,
      submitExpression,
      selectOutfit,
    } = await import("../lib/companion");
    migrateCompanion(db);
    const pair = { learning: "English", native: "Ukrainian" } as const;
    const word = {
      id: "legacy-word",
      term: "nurture",
      translation: "плекати",
      ...pair,
      due: 1710000000000,
    };
    for (const offset of [0, 8, 16])
      recordRecall(
        db,
        word,
        `prior-${offset}`,
        "review",
        true,
        "Good",
        1710000000000 + offset * 86400000,
      );
    for (const offset of [0, 1, 2]) {
      const now = 1710000000000 + offset * 86400000,
        c = startExpression(db, pair, word.id, now);
      submitExpression(
        db,
        pair,
        c.id,
        "I nurture a quiet garden.",
        "typed",
        now,
      );
    }
    selectOutfit(db, pair, "embroidery");
  }
  if (process.argv[2] === "v4") {
    db.exec(readFileSync("tests/fixtures/schema-v4-additions.sql", "utf8"));
    const target = {
      id: "legacy-word",
      generation: 0,
      revision: 0,
      term: "nurture",
      translation: "плекати",
      example: "Nurture a quiet garden.",
      part: "verb",
      learning: "English",
      native: "Ukrainian",
    };
    const id = "legacy-v4-lesson";
    db.prepare("INSERT INTO lesson_runs VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(
      id,
      "legacy-v4-request",
      "English",
      "Ukrainian",
      "free",
      "active",
      JSON.stringify([target]),
      JSON.stringify({
        title: "Legacy saved lesson",
        source: "saved-examples",
        cards: [],
        dialogue: "Nurture a quiet garden.",
        story: "Nurture a quiet garden.",
      }),
      1,
      1710000000000,
      1710000000001,
    );
    db.prepare("INSERT INTO lesson_steps VALUES(?,?,?,?)").run(
      "legacy-context",
      id,
      0,
      JSON.stringify({
        kind: "context",
        title: "Read",
        prompt: "Read the context.",
      }),
    );
    db.prepare("INSERT INTO lesson_steps VALUES(?,?,?,?)").run(
      "legacy-recall",
      id,
      1,
      JSON.stringify({
        kind: "translation",
        wordId: "legacy-word",
        title: "Recall",
        prompt: "плекати",
        expected: "nurture",
        hint: "nurture",
        skill: "recall",
      }),
    );
    db.prepare("INSERT INTO lesson_receipts VALUES(?,?,?,?,?)").run(
      "legacy-context",
      id,
      '{"answer":""}',
      JSON.stringify({
        stepId: "legacy-context",
        kind: "context",
        correct: null,
        feedback: "Practice saved.",
        assisted: false,
        independent: false,
        created: 1710000000001,
      }),
      1710000000001,
    );
    db.prepare("INSERT INTO lesson_exposures VALUES(?,?,?)").run(
      "legacy-recall",
      "hint",
      1710000000002,
    );
    db.prepare(
      "INSERT INTO lesson_skill_evidence VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      "legacy-evidence",
      "legacy-word",
      0,
      "English",
      "Ukrainian",
      "recall",
      "legacy-completed",
      "legacy-first-answer",
      1,
      1,
      0,
      0,
      1,
      1,
      1710000000000,
    );
    db.prepare("INSERT INTO word_skills VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(
      "legacy-word",
      0,
      "recall",
      "English",
      "Ukrainian",
      1,
      0,
      1950000000000,
      1710000000000,
      1710000000000,
      1,
    );
    db.prepare("INSERT INTO audio_prompts VALUES(?,?,?,?,?,?,?)").run(
      "legacy-audio",
      "English",
      "Ukrainian",
      JSON.stringify(target),
      "Nurture a quiet garden.",
      1710000000000,
      1710003600000,
    );
    db.prepare("INSERT INTO paid_jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(
      "legacy-reserved",
      "legacy-audio",
      "audio",
      "1",
      "legacy-digest",
      "English",
      "Ukrainian",
      JSON.stringify([target]),
      "reserved",
      1710000000000,
      null,
      null,
      null,
      null,
    );
  }
  const saver = SqliteSaver.fromConnString(resolve(dir, "tutor.sqlite"));
  const graph = new StateGraph(MessagesAnnotation)
    .addNode("model", () => ({ messages: [new AIMessage("A legacy reply.")] }))
    .addEdge(START, "model")
    .addEdge("model", END)
    .compile({ checkpointer: saver });
  await graph.invoke(
    {
      messages: [
        new HumanMessage("The little chicken remembers the blue notebook."),
      ],
    },
    { configurable: { thread_id: thread }, durability: "sync" },
  );
  console.log(
    JSON.stringify({
      version: db.pragma("user_version", { simple: true }),
      snapshot: snapshot(db),
      thread,
      checkpoints: checkpointSnapshot(),
    }),
  );
  db.close();
  saver.db.close();
} else {
  const {
    db,
    words,
    progress,
    deleteWord,
    startPractice,
    submitPractice,
    addWords,
  } = await import("../lib/db");
  const { tutorTurn, conversationHistory } = await import("../lib/tutor");
  const {
    companionState,
    selectOutfit,
    startExpression,
    submitExpression,
    migrateCompanion,
  } = await import("../lib/companion");
  const pair = { learning: "English", native: "Ukrainian" } as const;
  if (process.argv[2] === "upgrade") {
    const before = snapshot(db);
    const checkpoints = checkpointSnapshot();
    const history = conversationHistory(thread);
    await assert.rejects(
      tutorTurn(thread, "What was my earlier notebook?"),
      /read-only/,
    );
    assert.deepEqual(checkpointSnapshot(), checkpoints);
    assert.deepEqual(conversationHistory(thread), history);
    const historicalSet = mutateVocabularySet(
      db,
      {
        operation: "create",
        requestId: randomUUID(),
        title: "Historical migration fixture",
      },
      pair,
    ).current!;
    // Preserve this known pre-UUID historical ID and every original row. Only
    // the isolated fixture membership bypasses today's new-input UUID schema.
    db.prepare("INSERT INTO vocabulary_set_members VALUES(?,?,?)").run(
      historicalSet.id,
      "legacy-word",
      0,
    );
    const selection = {
      vocabularySetId: historicalSet.id,
      expectedRevision: historicalSet.revision,
    };
    const initial = companionState(db, pair);
    const T = Date.UTC(2033, 0, 1, 12),
      DAY = 86400000;
    for (const offset of [0, 8, 16]) {
      const session = startPractice("review", T + offset * DAY, selection);
      submitPractice(
        session.id,
        session.items[0].id,
        "плекати",
        "Hard",
        T + offset * DAY,
      );
    }
    for (const offset of [0, 1, 2]) {
      const challenge = startExpression(
        db,
        pair,
        words()[0].id,
        T + offset * DAY,
      );
      submitExpression(
        db,
        pair,
        challenge.id,
        "I nurture a quiet garden.",
        "typed",
        T + offset * DAY,
      );
    }
    selectOutfit(db, pair, "embroidery");
    addWords(
      [
        {
          term: "resilient",
          translation: "стійкий",
          example: "I remain resilient in winter.",
          part: "adjective",
        },
        {
          term: "gently",
          translation: "ніжно",
          example: "I gently open the book.",
          part: "adverb",
        },
      ],
      "manual",
      pair,
    );
    const store = await import("../lib/lesson-store");
    const sets = await import("../lib/set-store");
    const selected = words()
      .filter((w) => w.id !== "legacy-word")
      .map((w) => w.id);
    const lr = sets.reserveSet(
      db,
      "upgrade-set",
      "free",
      pair,
      selected,
      "Restarted set",
      T,
    );
    const targets = sets.setTargets(db, lr.id, pair);
    sets.publishSet(
      db,
      lr.id,
      pair,
      {
        title: "Restart set",
        source: "saved-examples",
        words: targets.map((w) => ({
          wordId: w.id,
          definition: w.translation,
          example: w.example,
          gapAnswerForm: w.term,
          part: w.part === "adverb" ? "Adverb" : "Adjective",
        })),
        dialogue: "",
        story: "",
        questions: ["Discuss the set."],
      },
      T,
    );
    let view = sets.readSet(db, lr.id, pair);
    view = sets.continueSet(
      db,
      lr.id,
      view.stage!.id,
      pair,
      { kind: "ack" },
      T,
    );
    const item = view.stage!.items[0],
      expected = view.targets.find((w) => w.id === item.wordId)!.translation;
    sets.submitSetItem(
      db,
      lr.id,
      view.stage!.id,
      item.id,
      pair,
      {
        kind: "choice",
        choiceId: view.stage!.choices.find((c) => c.label === expected)!.id,
      },
      T,
    );
    const job = store.reservePaidJob(
      db,
      lr.id,
      "audio",
      "fixture",
      "digest",
      pair,
      sets.setTargets(db, lr.id, pair),
      T,
    );
    store.dispatchPaidJob(db, job.id, T);
    const xp = progress().xp;
    if (readFileSync(resolve(dir, "baseline-version.txt"), "utf8") !== "4")
      deleteWord("legacy-word");
    migrateCompanion(db);
    console.log(
      JSON.stringify({
        version: db.pragma("user_version", { simple: true }),
        snapshot: before,
        checkpoints,
        history,
        legacyReadOnly: true,
        initial,
        companion: companionState(db, pair),
        xp,
      }),
    );
  } else {
    const store = await import("../lib/lesson-store");
    store.migrateLessons(db);
    store.recoverPaidJobs(db, Date.UTC(2033, 0, 2));
    const sets = await import("../lib/set-store");
    const active = sets.activeSet(db, pair)!;
    const resumed = sets.readSet(db, active.id, pair);
    console.log(
      JSON.stringify({
        version: db.pragma("user_version", { simple: true }),
        companion: companionState(db, pair),
        xp: progress().xp,
        words: words().length,
        resumed: {
          cursor: resumed.cursor,
          kind: resumed.stage?.kind,
          receipts: resumed.receipts.filter((r) => r.wordId).length,
          stale: resumed.stale,
        },
        paidState: (
          db
            .prepare(
              "SELECT state FROM paid_jobs WHERE operation='audio' AND revision='fixture'",
            )
            .get() as { state: string }
        ).state,
        history: conversationHistory(thread).length,
        legacyResume:
          readFileSync(resolve(dir, "baseline-version.txt"), "utf8") === "4"
            ? store.readLesson(db, "legacy-v4-lesson", pair).step?.id
            : null,
        legacyExtra: db
          .prepare(
            "SELECT name FROM sqlite_master WHERE name IN ('story_rewards','sentence_encounters') ORDER BY name",
          )
          .all(),
      }),
    );
  }
}
function checkpointSnapshot() {
  const file = new Database(resolve(dir, "tutor.sqlite"), { readonly: true });
  const tables = file
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all() as { name: string }[];
  const result = Object.fromEntries(
    tables.map(({ name }) => [
      name,
      file.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all(),
    ]),
  );
  file.close();
  return result;
}
