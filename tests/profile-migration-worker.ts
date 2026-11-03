import assert from "node:assert/strict";
import { namedSetFixture } from "./fixtures/named-set";
import Database from "better-sqlite3";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import {
  migrateSets,
  reserveSet,
  setTargets,
  publishSet,
  readSet,
  continueSet,
  submitSetItem,
  definitionManifest,
} from "../lib/set-store";
import { syncMeanings } from "../lib/lesson-store";
const dir = process.env.WORDGROVE_DATA_DIR!,
  phase = process.argv[2],
  thread = "00000000-0000-4000-8000-000000000001",
  pair = { learning: "English", native: "Ukrainian" } as const;
function snapshot(db: Database.Database) {
  return Object.fromEntries(
    (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as { name: string }[]
    ).map(({ name }) => [
      name,
      {
        columns: (
          db.prepare(`PRAGMA table_info("${name}")`).all() as { name: string }[]
        ).map((c) => c.name),
        rows: db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all(),
      },
    ]),
  );
}
function checkpoints() {
  const db = new Database(join(dir, "tutor.sqlite"));
  const rows = snapshot(db);
  db.close();
  return rows;
}
const seedFile = join(dir, "profile-seed.json");
if (phase.startsWith("seed")) {
  const version = Number(phase.slice(4));
  // Build the populated historical v4 fixture and real checkpoint without importing lib/db.
  execFileSync(
    process.execPath,
    ["--import", "tsx", "tests/migration-worker.ts", "v4"],
    { env: process.env, stdio: "pipe" },
  );
  const db = new Database(join(dir, "wordgrove.sqlite"));
  db.pragma("foreign_keys=ON");
  if (version === 5)
    db.exec(readFileSync("tests/fixtures/schema-v5-additions.sql", "utf8"));
  else migrateSets(db);
  const extra = randomUUID();
  db.prepare(
    "INSERT INTO words(id,term,normalized,translation,example,part,learning,native,source,created,due) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    extra,
    "orchard",
    "orchard",
    "сад",
    "An orchard grows here.",
    "noun",
    pair.learning,
    pair.native,
    "manual",
    2,
    1950000000001,
  );
  syncMeanings(db);
  const ids = ["legacy-word", extra],
    manual =
      version >= 6
        ? [
            {
              wordId: extra,
              generation: 0,
              revision: 0,
              definition: "A place where fruit trees are grown.",
            },
          ]
        : undefined;
  let runId: string;
  if (version === 5) {
    // v5's original manifest and request hash, not a current schema followed by a version downgrade.
    const { payloadDigest } = await import("../lib/lesson-store");
    runId = randomUUID();
    const requestId = randomUUID(),
      targets = ids.map((id) =>
        db
          .prepare(
            "SELECT w.*,m.generation,m.revision FROM words w JOIN word_meanings m ON m.word_id=w.id WHERE w.id=?",
          )
          .get(id),
      );
    db.prepare(
      "INSERT INTO lesson_runs(id,request_id,learning,native,mode,format,status,targets,created,updated) VALUES(?,?,?,?,?,?,'generating',?,?,?)",
    ).run(
      runId,
      requestId,
      pair.learning,
      pair.native,
      "free",
      "set-v1",
      JSON.stringify(targets),
      10,
      10,
    );
    db.prepare("INSERT INTO lesson_set_manifests VALUES(?,?,?)").run(
      runId,
      payloadDigest(
        JSON.stringify({
          format: "set-v1",
          pair,
          mode: "free",
          wordIds: ids,
          name: "",
        }),
      ),
      "",
    );
  } else
    runId = reserveSet(db, randomUUID(), "free", pair, ids, "", 10, manual).id;
  // Publish uses only original v5 manifest columns in legacy mode; new helper needs metadata, so
  // populate historical stages directly for v5 using the same serialized item contract.
  if (version === 5) {
    const overview = randomUUID(),
      match = randomUUID(),
      overviewItem = randomUUID();
    db.prepare("INSERT INTO lesson_set_stages VALUES(?,?,?,?,?,?,?)").run(
      overview,
      runId,
      0,
      "overview",
      "Your vocabulary set",
      "[]",
      "",
    );
    db.prepare("INSERT INTO lesson_set_stages VALUES(?,?,?,?,?,?,?)").run(
      match,
      runId,
      1,
      "match",
      "Match the meanings",
      JSON.stringify([
        { id: randomUUID(), label: "плекати" },
        { id: randomUUID(), label: "сад" },
      ]),
      "",
    );
    db.prepare("INSERT INTO lesson_steps VALUES(?,?,?,?)").run(
      overviewItem,
      runId,
      0,
      JSON.stringify({ kind: "overview", prompt: "Read the set." }),
    );
    db.prepare("INSERT INTO lesson_set_members VALUES(?,?,?)").run(
      overviewItem,
      overview,
      null,
    );
    for (const [index, id] of ids.entries()) {
      const item = randomUUID();
      db.prepare("INSERT INTO lesson_steps VALUES(?,?,?,?)").run(
        item,
        runId,
        index + 1,
        JSON.stringify({
          kind: "match",
          wordId: id,
          prompt: id,
          answers: [index ? "сад" : "плекати"],
        }),
      );
      db.prepare("INSERT INTO lesson_set_members VALUES(?,?,?)").run(
        item,
        match,
        id,
      );
    }
    db.prepare(
      "UPDATE lesson_runs SET status='active',cursor=0,content=? WHERE id=?",
    ).run(
      JSON.stringify({
        source: "saved-examples",
        words: ids.map((id) => ({
          wordId: id,
          definition: id === extra ? "сад" : "плекати",
        })),
      }),
      runId,
    );
    // Historical wrong receipt; no current helper/migration touched this v5 schema.
    const item = (
      db
        .prepare(
          "SELECT item_id FROM lesson_set_members WHERE stage_id=? ORDER BY rowid",
        )
        .get(match) as { item_id: string }
    ).item_id;
    const answer = {
      kind: "choice",
      choiceId: JSON.parse(
        (
          db
            .prepare("SELECT choices FROM lesson_set_stages WHERE id=?")
            .get(match) as { choices: string }
        ).choices,
      )[1].id,
    };
    db.prepare("INSERT INTO lesson_receipts VALUES(?,?,?,?,?)").run(
      item,
      runId,
      JSON.stringify(answer),
      JSON.stringify({
        itemId: item,
        wordId: "legacy-word",
        answer,
        correct: false,
        expected: "плекати",
        assisted: true,
        created: 11,
      }),
      11,
    );
    db.prepare("UPDATE lesson_runs SET cursor=1 WHERE id=?").run(runId);
  } else {
    const targets = setTargets(db, runId, pair),
      frozen = JSON.parse(definitionManifest(db, runId).definitions);
    publishSet(
      db,
      runId,
      pair,
      {
        title: "Historical definitions",
        source: "saved-examples",
        words: targets.map((w) => ({
          wordId: w.id,
          definition: frozen.find((d: { wordId: string }) => d.wordId === w.id)
            .definition,
          example: w.example,
          gapAnswerForm: w.term,
          part: "Noun",
        })),
        dialogue: "Saved examples",
        story: "Saved examples",
        questions: ["What would you say?"],
      },
      10,
    );
    const v = continueSet(
      db,
      runId,
      readSet(db, runId, pair).stage!.id,
      pair,
      undefined,
      11,
    );
    submitSetItem(
      db,
      runId,
      v.stage!.id,
      v.stage!.items[0].id,
      pair,
      {
        kind: "choice",
        choiceId: v.stage!.choices.find((c) => c.label.includes("fruit"))!.id,
      },
      12,
    );
  }
  if (version >= 7) {
    const { migrateProfiles } = await import("../lib/profiles");
    migrateProfiles(db);
  }
  if (version >= 8) {
    const { migrateLevels, captureLevel, freezeLevel } =
      await import("../lib/level-store");
    const { reservePaidJob, payloadDigest } =
      await import("../lib/lesson-store");
    migrateLevels(db);
    const context = captureLevel(db, pair),
      target = db
        .prepare(
          "SELECT w.*,m.generation,m.revision FROM words w JOIN word_meanings m ON m.word_id=w.id WHERE w.id=?",
        )
        .get(ids[0]);
    const ownerId = randomUUID();
    db.prepare(
      "INSERT INTO word_example_previews(id,request_id,learning,native,word_id,target,request_fingerprint,created) VALUES(?,?,?,?,?,?,?,?)",
    ).run(
      ownerId,
      randomUUID(),
      pair.learning,
      pair.native,
      ids[0],
      JSON.stringify(target),
      payloadDigest(
        JSON.stringify({
          contract: "saved-example-v1",
          pair,
          wordId: ids[0],
          consent: true,
        }),
      ),
      123,
    );
    freezeLevel(db, ownerId, pair, context);
    reservePaidJob(
      db,
      ownerId,
      "word-example",
      "1",
      payloadDigest(
        JSON.stringify({
          contract: "saved-example-v1",
          target,
          context,
          maxTokens: 350,
        }),
      ),
      pair,
      [target as import("../lib/lesson-types").LessonTarget],
      123,
    );
  }
  if (version === 9) {
    const { migrateManualMeanings, meaningJobDigest } =
      await import("../lib/manual-meaning-store");
    const { captureLevel } = await import("../lib/level-store");
    const { reservePaidJob, dispatchPaidJob, finishPaidJob } =
      await import("../lib/lesson-store");
    const { seedLegacyMeaning } = await import("./helpers/manual-meaning-v1");
    migrateManualMeanings(db);
    const context = captureLevel(db, pair),
      owner = seedLegacyMeaning(db, randomUUID(), "hotel", pair, context);
    const job = reservePaidJob(
      db,
      owner.id,
      "manual-meaning",
      "1",
      meaningJobDigest(owner, context),
      pair,
      [],
    );
    dispatchPaidJob(db, job.id);
    finishPaidJob(
      db,
      job.id,
      {
        suggestions: [{ term: "hotel", meaning: "готель", hint: "" }],
        note: "",
      },
      "seeded-metadata",
      () => {},
    );
  }
  const data = {
    version: db.pragma("user_version", { simple: true }),
    runId,
    snapshot: snapshot(db),
    checkpoints: checkpoints(),
  };
  writeFileSync(seedFile, JSON.stringify(data));
  console.log(JSON.stringify(data));
  db.close();
} else {
  const seed = JSON.parse(readFileSync(seedFile, "utf8"));
  const app = await import("../lib/db"),
    tutor = await import("../lib/tutor"),
    p = await import("../lib/profiles");
  if (phase === "upgrade") {
    const original = Object.fromEntries(
      Object.entries(
        seed.snapshot as Record<string, { columns: string[] }>,
      ).map(([table, data]) => [
        table,
        {
          columns: data.columns,
          rows: app.db
            .prepare(
              `SELECT ${data.columns.map((c) => '"' + c + '"').join(",")} FROM "${table}" ORDER BY rowid`,
            )
            .all(),
        },
      ]),
    );
    const unchangedCheckpoints = checkpoints();
    const owner = p.currentProfile(app.db),
      other = p.createProfile(
        app.db,
        { learning: "Czech", native: "English" },
        true,
      );
    let denied = false;
    try {
      tutor.conversationHistory(thread);
    } catch {
      denied = true;
    }
    app.addWords(
      [
        {
          term: "strom",
          translation: "tree",
          example: "To je strom.",
          part: "noun",
        },
      ],
      "manual",
      { learning: "Czech", native: "English" },
    );
    const newThread = tutor.newConversation(
      "demo",
      other,
      namedSetFixture(app.db, other, [
        app.words().find((w) => w.term === "strom" && w.learning === "Czech")!
          .id,
      ]),
    );
    await tutor.tutorTurn(newThread.id, "A Czech practice message.");
    p.switchProfile(app.db, owner.id);
    const oldHistory = tutor.conversationHistory(thread);
    const beforeDenied = checkpoints();
    await assert.rejects(
      tutor.tutorTurn(thread, "What was my earlier notebook?"),
      /read-only/,
    );
    assert.deepEqual(tutor.conversationHistory(thread), oldHistory);
    assert.deepEqual(checkpoints(), beforeDenied);
    p.switchProfile(app.db, other.id);
    app.db
      .prepare("INSERT INTO conversations VALUES(?,?,?)")
      .run("later-unowned", "demo", 1);
    const levels = await import("../lib/level-store"),
      examples = await import("../lib/word-examples");
    levels.setProfileLevel(app.db, other.id, "A1", 0);
    const collections = await import("../lib/vocabulary-sets");
    const emptySet = collections.mutateVocabularySet(
      app.db,
      {
        requestId: randomUUID(),
        operation: "create",
        title: "Empty saved set",
      },
      { learning: "Czech", native: "English" },
    ).current!;
    const named = collections.mutateVocabularySet(
      app.db,
      {
        requestId: randomUUID(),
        operation: "create",
        title: "Saved Czech set",
      },
      { learning: "Czech", native: "English" },
    ).current!;
    const collectionRequest = randomUUID();
    collections.mutateVocabularySet(
      app.db,
      {
        requestId: collectionRequest,
        operation: "members",
        setId: named.id,
        expectedRevision: named.revision,
        wordIds: [app.words().find((w) => w.term === "strom")!.id],
      },
      { learning: "Czech", native: "English" },
    );
    const previewRequest = randomUUID(),
      previewWord = app.words().find((w) => w.term === "strom")!;
    examples.reserveExample(
      app.db,
      previewRequest,
      previewWord.id,
      { learning: "Czech", native: "English" },
      levels.captureLevel(app.db, { learning: "Czech", native: "English" }),
    );
    levels.setProfileLevel(app.db, other.id, "A2", 1);
    writeFileSync(
      join(dir, "profile-ids.json"),
      JSON.stringify({
        owner: owner.id,
        other: other.id,
        newThread: newThread.id,
        previewRequest,
        previewWord: previewWord.id,
        emptySet: emptySet.id,
        populatedSet: named.id,
        collectionRequest,
      }),
    );
    console.log(
      JSON.stringify({
        version: app.db.pragma("user_version", { simple: true }),
        original,
        unchangedCheckpoints,
        denied,
        legacyReadOnly: true,
        profiles: p.profiles(app.db),
      }),
    );
  } else {
    const ids = JSON.parse(readFileSync(join(dir, "profile-ids.json"), "utf8"));
    p.migrateProfiles(app.db);
    const active = p.currentProfile(app.db).id;
    let legacyDenied = false,
      unownedDenied = false;
    try {
      tutor.conversationHistory(thread);
    } catch {
      legacyDenied = true;
    }
    try {
      tutor.conversationHistory("later-unowned");
    } catch {
      unownedDenied = true;
    }
    const czech = tutor.conversationHistory(ids.newThread);
    const examples = await import("../lib/word-examples"),
      levels = await import("../lib/level-store");
    const previewPair = { learning: "Czech", native: "English" } as const;
    const beforeJob = examples.readExample(
      app.db,
      ids.previewRequest,
      previewPair,
    )!;
    let providerCalls = 0;
    const preview = await examples.generateExample(
      app.db,
      ids.previewRequest,
      ids.previewWord,
      previewPair,
      true,
      levels.captureLevel(app.db, previewPair),
      async (_target, context) => {
        providerCalls++;
        if (context.level !== "A1")
          throw new Error("Frozen owner level was replaced after restart");
        return {
          result: {
            example: "Za domem roste velký strom.",
            targetForm: "strom",
          },
          requestId: "stub-after-restart",
          input: 0,
          output: 0,
        };
      },
    );
    const levelRecovery = {
      before: beforeJob.state,
      frozen: preview.levelContext.level,
      current: levels.captureLevel(app.db, previewPair).level,
      calls: providerCalls,
      state: preview.state,
    };

    const collections = await import("../lib/vocabulary-sets");
    const namedSets = {
      empty: collections.readVocabularySet(app.db, ids.emptySet, previewPair)!
        .words.length,
      populated: collections.readVocabularySet(
        app.db,
        ids.populatedSet,
        previewPair,
      )!.words.length,
      receiptRevision: collections.readVocabularyMutation(
        app.db,
        ids.collectionRequest,
        previewPair,
      )!.receipt.revision,
    };
    p.switchProfile(app.db, ids.owner);
    const view = readSet(app.db, seed.runId, pair);
    console.log(
      JSON.stringify({
        active,
        levelRecovery,
        namedSets,
        ids,
        legacyDenied,
        unownedDenied,
        czechMessages: czech.length,
        legacyMessages: tutor.conversationHistory(thread).length,
        cursor: view.cursor,
        receipts: view.receipts.length,
        firstCorrect: view.receipts.find((r) => r.wordId)?.correct,
        version: app.db.pragma("user_version", { simple: true }),
      }),
    );
  }
}
