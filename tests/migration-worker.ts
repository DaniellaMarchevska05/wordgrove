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
    ...(readFileSync(resolve(dir, "baseline-version.txt"), "utf8") === "3"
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
    ...["story_rewards", "sentence_encounters"].filter((name) =>
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
        .get(name),
    ),
  ];
  return Object.fromEntries(
    tables.map((table) => [
      table,
      db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all(),
    ]),
  );
}
if (["v1", "v2", "v3"].includes(process.argv[2])) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "baseline-version.txt"), process.argv[2].slice(1));
  const db = new Database(resolve(dir, "wordgrove.sqlite"));
  db.pragma("journal_mode=WAL");
  db.exec(readFileSync("tests/fixtures/schema-v1.sql", "utf8"));
  if (process.argv[2] === "v2" || process.argv[2] === "v3")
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
  if (process.argv[2] === "v3") {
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
    const reply = await tutorTurn(thread, "What was my earlier notebook?");
    const initial = companionState(db, pair);
    const T = Date.UTC(2033, 0, 1, 12),
      DAY = 86400000;
    for (const offset of [0, 8, 16]) {
      const session = startPractice("review", T + offset * DAY);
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
      ],
      "manual",
      pair,
    );
    const store = await import("../lib/lesson-store");
    const lr = store.reserveLesson(db, "upgrade-lesson", "free", pair, T);
    const content = (await import("../lib/lesson-content")).freeContent(
      store.lessonTargets(db, lr.id, pair),
    );
    store.publishLesson(
      db,
      lr.id,
      pair,
      content,
      [
        {
          kind: "context",
          title: "Read",
          prompt: "Read your words",
          text: "A saved context.",
        },
        {
          kind: "translation",
          wordId: words().find((w) => w.term === "resilient")!.id,
          title: "Recall",
          prompt: "стійкий",
          expected: "resilient",
          skill: "recall",
        },
      ],
      T,
    );
    const current = store.readLesson(db, lr.id, pair).step!;
    store.submitLessonStep(db, lr.id, current.id, pair, "", T);
    const job = store.reservePaidJob(
      db,
      lr.id,
      "audio",
      "fixture",
      "digest",
      pair,
      store.lessonTargets(db, lr.id, pair),
      T,
    );
    store.dispatchPaidJob(db, job.id, T);
    const xp = progress().xp;
    deleteWord("legacy-word");
    migrateCompanion(db);
    console.log(
      JSON.stringify({
        version: db.pragma("user_version", { simple: true }),
        snapshot: before,
        checkpoints,
        history,
        reply: reply.reply,
        initial,
        companion: companionState(db, pair),
        xp,
      }),
    );
  } else {
    const store = await import("../lib/lesson-store");
    store.migrateLessons(db);
    store.recoverPaidJobs(db, Date.UTC(2033, 0, 2));
    const active = store.activeLesson(db, pair)!;
    const resumed = store.readLesson(db, active.id, pair);
    console.log(
      JSON.stringify({
        version: db.pragma("user_version", { simple: true }),
        companion: companionState(db, pair),
        xp: progress().xp,
        words: words().length,
        resumed: {
          cursor: resumed.cursor,
          kind: resumed.step?.kind,
          stale: resumed.stale,
        },
        paidState: (
          db.prepare("SELECT state FROM paid_jobs").get() as { state: string }
        ).state,
        history: conversationHistory(thread).length,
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
