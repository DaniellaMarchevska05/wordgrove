import { namedSetFixture } from "./fixtures/named-set";
import { unchangedFixture } from "./fixtures/assessed-words";
import o200k from "js-tiktoken/ranks/o200k_base";
import cl100k from "js-tiktoken/ranks/cl100k_base";
import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { levelGuidance } from "../lib/learning-level";
import {
  captureLevel,
  migrateLevels,
  savedLevel,
  setProfileLevel,
} from "../lib/level-store";
import { migrateProfiles } from "../lib/profiles";
import {
  migrateLessons,
  reserveLesson,
  syncMeanings,
} from "../lib/lesson-store";
import { migrateSets, reserveSet } from "../lib/set-store";
const pair = { learning: "English", native: "Ukrainian" } as const;

test("legacy absent context adds no guidance; explicit Not set is a distinct frozen contract", () => {
  assert.equal(levelGuidance(undefined), "");
  assert.equal(levelGuidance(null), "");
  const context = {
    profileId: randomUUID(),
    level: null,
    levelRevision: 0,
    contract: "level-examples-v1",
  } as const;
  assert.match(levelGuidance(context), /No learner level is selected/);
  assert.doesNotMatch(levelGuidance(context), /target is A1/);
  assert.match(levelGuidance({ ...context, level: "A1" }), /target is A1/);
});

test("atomic lesson and set owner contexts survive level edits, migration and database reopen without changing historical owners", () => {
  const folder = mkdtempSync(join(tmpdir(), "wordgrove-level-owner-")),
    file = join(folder, "app.sqlite");
  let db = new Database(file);
  try {
    db.exec(readFileSync("tests/fixtures/schema-v1.sql", "utf8"));
    migrateLessons(db);
    migrateSets(db);
    migrateProfiles(db);
    const wordId = randomUUID();
    db.prepare(
      "INSERT INTO words(id,term,normalized,translation,example,part,learning,native,source,created,due) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      wordId,
      "nurture",
      "nurture",
      "плекати",
      "We nurture the plants.",
      "verb",
      pair.learning,
      pair.native,
      "manual",
      1,
      0,
    );
    syncMeanings(db);
    // This owner genuinely predates the level table, rather than merely having
    // its version pragma changed after a modern reservation.
    const legacyRequest = randomUUID();
    const legacy = reserveLesson(db, legacyRequest, "live", pair);
    const originalOwner = db
      .prepare("SELECT * FROM lesson_runs WHERE id=?")
      .get(legacy.id);
    assert.equal(savedLevel(db, legacy.id), undefined);
    migrateLevels(db);
    assert.equal(savedLevel(db, legacy.id), undefined);
    const unset = captureLevel(db, pair);
    assert.equal(unset.level, null);
    assert.equal(
      reserveLesson(db, legacyRequest, "live", pair, Date.now(), unset).id,
      legacy.id,
    );
    assert.equal(savedLevel(db, legacy.id), undefined);
    assert.deepEqual(
      db.prepare("SELECT * FROM lesson_runs WHERE id=?").get(legacy.id),
      originalOwner,
    );
    db.prepare("UPDATE lesson_runs SET status='abandoned' WHERE id=?").run(
      legacy.id,
    );
    const lessonRequest = randomUUID(),
      setRequest = randomUUID();
    const lesson = reserveLesson(
      db,
      lessonRequest,
      "live",
      pair,
      Date.now(),
      unset,
    );
    setProfileLevel(db, unset.profileId, "A1", 0);
    const a1 = captureLevel(db, pair);
    const set = reserveSet(
      db,
      setRequest,
      "live",
      pair,
      [wordId],
      "",
      Date.now(),
      [],
      a1,
    );
    const owners = db.prepare("SELECT * FROM lesson_runs ORDER BY id").all();
    setProfileLevel(db, unset.profileId, "B2", 1);
    db.close();
    db = new Database(file);
    migrateLevels(db);
    const b2 = captureLevel(db, pair);
    assert.equal(b2.level, "B2");
    assert.equal(b2.levelRevision, 2);
    assert.deepEqual(savedLevel(db, lesson.id), unset);
    assert.deepEqual(savedLevel(db, set.id), a1);
    assert.equal(savedLevel(db, legacy.id), undefined);
    assert.equal(
      reserveLesson(db, lessonRequest, "live", pair, Date.now(), b2).id,
      lesson.id,
    );
    assert.equal(
      reserveSet(db, setRequest, "live", pair, [wordId], "", Date.now(), [], b2)
        .id,
      set.id,
    );
    assert.deepEqual(savedLevel(db, lesson.id), unset);
    assert.deepEqual(savedLevel(db, set.id), a1);
    assert.deepEqual(
      db.prepare("SELECT * FROM lesson_runs ORDER BY id").all(),
      owners,
    );
    assert.equal(
      (db.prepare("SELECT count(*) AS n FROM paid_jobs").get() as { n: number })
        .n,
      0,
    );
  } finally {
    if (db.open) db.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test("provider stubs see one frozen level across extraction, set/legacy lesson preparation and Tutor rounds; absent owners retain original digest", async () => {
  process.env.WORDGROVE_DATA_DIR = mkdtempSync(
    join(tmpdir(), "level-prompts-"),
  );
  process.env.OPENAI_API_KEY = "";
  process.env.LANGFUSE_PUBLIC_KEY = "";
  process.env.LANGFUSE_SECRET_KEY = "";
  const app = await import("../lib/db"),
    ai = await import("../lib/ai"),
    sets = await import("../lib/set-lessons"),
    lessons = await import("../lib/lessons"),
    tutor = await import("../lib/tutor"),
    ls = await import("../lib/lesson-store");
  app.addWords(
    [
      {
        term: "nurture",
        translation: "плекати",
        example: "We nurture small plants.",
        part: "verb",
      },
    ],
    "manual",
    pair,
  );
  const word = app.words()[0],
    initial = captureLevel(app.db, pair);
  setProfileLevel(app.db, initial.profileId, "A1", 0);
  const a1 = captureLevel(app.db, pair);
  const original = globalThis.fetch;
  let purpose = "extraction",
    expectLevel = true,
    calls = 0,
    tutorRounds = 0;
  const contexts: string[] = [];
  try {
    process.env.OPENAI_API_KEY = "stub-key";
    globalThis.fetch = async (_url, init) => {
      if (!init?.body)
        return Response.json(String(_url).includes("cl100k") ? cl100k : o200k);
      calls++;
      const req = JSON.parse(init!.body as string),
        prompt = req.messages[0].content;
      contexts.push(prompt);
      if (expectLevel) {
        assert.match(prompt, /target is A1/);
        assert.doesNotMatch(prompt, /target is B2/);
      } else
        assert.doesNotMatch(
          prompt,
          /self-reported CEFR|No learner level is selected/,
        );
      const target = {
        wordId: word.id,
        context: "We nurture plants at home.",
        example: "We nurture small plants.",
        pronunciation: "Text guidance only.",
        grammar: "Use the verb with a plural subject.",
      };
      const content =
        purpose === "extraction"
          ? {
              words: unchangedFixture([
                {
                  term: word.term,
                  translation: word.translation,
                  example: target.example,
                  part: "verb",
                },
              ]),
            }
          : purpose === "set"
            ? {
                title: "Plants",
                words: [
                  {
                    wordId: word.id,
                    definition: "To care for something so it can grow.",
                    example: target.example,
                    gapAnswerForm: word.term,
                    part: "Verb",
                  },
                ],
                dialogue: target.context,
                story: target.example,
                questions: ["What do you grow?"],
              }
            : {
                title: "Plants",
                cards: [target],
                dialogue: target.context,
                story: target.example,
                grammarTask: {
                  question: "Choose the plural verb.",
                  options: ["grow", "grows"],
                  answer: "grow",
                  explanation: "Use grow with a plural subject.",
                },
              };
      let message: Record<string, unknown>,
        finish = "stop";
      if (purpose === "tutor") {
        tutorRounds++;
        if (tutorRounds === 1) {
          setProfileLevel(
            app.db,
            a1.profileId,
            "B2",
            captureLevel(app.db, pair).levelRevision,
          );
          message = {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "progress-stub",
                type: "function",
                function: { name: "read_progress", arguments: "{}" },
              },
            ],
          };
          finish = "tool_calls";
        } else
          message = {
            role: "assistant",
            content: "We nurture plants. What do you grow?",
          };
      } else if (req.tools) {
        message = {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: `stub-${calls}`,
              type: "function",
              function: {
                name: req.tools[0].function.name,
                arguments: JSON.stringify(content),
              },
            },
          ],
        };
        finish = "tool_calls";
      } else message = { role: "assistant", content: JSON.stringify(content) };
      return new Response(
        JSON.stringify({
          id: `stub-${calls}`,
          object: "chat.completion",
          model: req.model,
          choices: [{ index: 0, finish_reason: finish, message }],
          usage: { prompt_tokens: 10, completion_tokens: 10 },
        }),
        { headers: { "content-type": "application/json" } },
      );
    };
    await ai.extractWords("We nurture plants.", pair, undefined, undefined, a1);
    setProfileLevel(app.db, a1.profileId, "A2", 1);
    for (const absent of [false, true]) {
      expectLevel = !absent;
      purpose = "set";
      const request = randomUUID(),
        r = reserveSet(
          app.db,
          request,
          "live",
          pair,
          [word.id],
          "",
          Date.now(),
          [],
          absent ? undefined : a1,
        );
      const snapshots = JSON.parse(
        (
          app.db
            .prepare("SELECT targets FROM lesson_runs WHERE id=?")
            .get(r.id) as { targets: string }
        ).targets,
      );
      const manifest = app.db
        .prepare(
          "SELECT definitions FROM lesson_set_manifests WHERE lesson_id=?",
        )
        .get(r.id) as { definitions: string };
      await sets.startSet(request, "live", pair, [word.id], "", []);
      if (absent) {
        const digest = ls.payloadDigest(
          JSON.stringify({
            targets: snapshots,
            contract: "definitions-v1",
            definitions: JSON.parse(manifest.definitions),
          }),
        );
        const job = app.db
          .prepare(
            "SELECT payload_digest,revision FROM paid_jobs WHERE owner_id=?",
          )
          .get(r.id) as { payload_digest: string; revision: string };
        assert.equal(job.payload_digest, digest);
        assert.equal(job.revision, "definitions-v1");
        assert.equal(savedLevel(app.db, r.id), undefined);
      }
      const before = calls;
      await sets.startSet(request, "live", pair, [word.id], "", []);
      assert.equal(calls, before);
      ls.abandonLesson(app.db, r.id, pair);
      purpose = "lesson";
      const lessonRequest = randomUUID(),
        r2 = reserveLesson(
          app.db,
          lessonRequest,
          "live",
          pair,
          Date.now(),
          absent ? undefined : a1,
        );
      const targets = ls.lessonTargets(app.db, r2.id, pair);
      await lessons.startLesson(lessonRequest, "live", pair);
      if (absent)
        assert.equal(
          (
            app.db
              .prepare("SELECT payload_digest FROM paid_jobs WHERE owner_id=?")
              .get(r2.id) as { payload_digest: string }
          ).payload_digest,
          ls.payloadDigest(JSON.stringify(targets)),
        );
      ls.abandonLesson(app.db, r2.id, pair);
    }
    purpose = "tutor";
    expectLevel = true;
    // Reset current metadata; the stub changes it between graph rounds.
    setProfileLevel(app.db, a1.profileId, "A1", 2);
    const turnContext = captureLevel(app.db, pair),
      thread = tutor.newConversation(
        "live",
        pair,
        namedSetFixture(app.db, pair, [app.words()[0].id]),
      );
    await tutor.tutorTurn(
      thread.id,
      "Please practise this word.",
      undefined,
      undefined,
      pair,
      turnContext,
    );
    assert.equal(tutorRounds, 2);
    assert.equal(calls, 7);
  } finally {
    globalThis.fetch = original;
    process.env.OPENAI_API_KEY = "";
  }
});
