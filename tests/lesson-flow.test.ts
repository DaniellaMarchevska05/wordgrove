import { namedSetFixture } from "./fixtures/named-set";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.WORDGROVE_DATA_DIR = mkdtempSync(
  join(tmpdir(), "lesson-integrated-"),
);
process.env.OPENAI_API_KEY = "";
process.env.LANGFUSE_PUBLIC_KEY = "";
process.env.LANGFUSE_SECRET_KEY = "";
const { db, addWords, words, updateWord } = await import("../lib/db");
const { startLesson } = await import("../lib/lessons");
const store = await import("../lib/lesson-store");
const pair = { learning: "English", native: "Ukrainian" } as const;
test("new-generation readiness excludes old recognition; future content stays concealed and no free build wedges", async () => {
  addWords(
    [
      {
        term: "bank",
        translation: "берег",
        example: "We rest by the bank.",
        part: "noun",
      },
      {
        term: "road",
        translation: "дорога",
        example: "We walk along the road.",
        part: "noun",
      },
    ],
    "manual",
    pair,
  );
  const word = words().find((w) => w.term === "bank")!,
    now = Date.now();
  db.prepare(
    `INSERT INTO word_skills VALUES(?,0,'recognition',?,?,2,0,?,?,?,1)`,
  ).run(word.id, pair.learning, pair.native, now + 86400000, now, now);
  updateWord(word.id, {
    term: "bank",
    translation: "банк",
    example: "The bank opens today.",
    part: "noun",
  });
  db.prepare(
    `INSERT INTO word_skills VALUES(?,1,'recall',?,?,1,0,?,?,?,1)`,
  ).run(word.id, pair.learning, pair.native, now + 86400000, now, now);
  const lesson = await startLesson(crypto.randomUUID(), "free", pair);
  const steps = (
    db
      .prepare(
        "SELECT definition FROM lesson_steps WHERE lesson_id=? ORDER BY position",
      )
      .all(lesson.id) as { definition: string }[]
  ).map((s) => JSON.parse(s.definition));
  // Existing recall identifies the word as practised; no context should precede its probe.
  // Seeded historical evidence remains stored, but cannot skip the new meaning's flashcard.
  assert.equal(
    db
      .prepare(
        "SELECT * FROM word_skills WHERE generation=0 AND skill='recognition'",
      )
      .all().length,
    1,
  );
  assert(steps.some((s) => s.wordId === word.id && s.kind === "flashcard"));
  assert.equal(steps[0].kind, "match");
  assert.equal(steps[0].wordId, word.id);
  assert(!("cards" in lesson.content!));
  assert(!("translation" in lesson.targets[0]));
  store.abandonLesson(db, lesson.id, pair);
  updateWord(word.id, {
    term: "bank",
    translation: "банк",
    example: "We use ____ as a blank in bank.",
    part: "noun",
  });
  const supported = await startLesson(crypto.randomUUID(), "free", pair);
  assert.equal(supported.status, "active");
  const defs = db
    .prepare("SELECT definition FROM lesson_steps WHERE lesson_id=?")
    .all(supported.id) as { definition: string }[];
  assert(
    !defs.some((s) => {
      const d = JSON.parse(s.definition);
      return d.wordId === word.id && d.kind === "cloze";
    }),
  );
  store.abandonLesson(db, supported.id, pair);
});

test("Unicode-equivalent duplicate source targets fall back to supported translation instead of wedging", async () => {
  addWords(
    [
      {
        term: "art",
        translation: "мистецтво",
        example: "ＡＲＴ and art are spelled alike.",
        part: "noun",
      },
    ],
    "manual",
    pair,
  );
  const lesson = await startLesson(crypto.randomUUID(), "free", pair);
  assert.equal(lesson.status, "active");
  const defs = (
    db
      .prepare("SELECT definition FROM lesson_steps WHERE lesson_id=?")
      .all(lesson.id) as { definition: string }[]
  ).map((r) => JSON.parse(r.definition));
  const art = words().find((w) => w.term === "art")!;
  assert(!defs.some((d) => d.wordId === art.id && d.kind === "cloze"));
  assert(defs.some((d) => d.wordId === art.id && d.kind === "translation"));
  store.abandonLesson(db, lesson.id, pair);
});
test("lesson GET never recovers or mutates jobs; guarded POST readback recovers owner and job together", async () => {
  const route = await import("../app/api/[...path]/route");
  const now = Date.now() - 130000,
    run = store.reserveLesson(db, "read-only-get", "live", pair, now);
  const job = store.reservePaidJob(
    db,
    run.id,
    "generate",
    "1",
    "digest",
    pair,
    store.lessonTargets(db, run.id, pair),
    now,
  );
  store.dispatchPaidJob(db, job.id, now);
  const snapshot = () => ({
    runs: db.prepare("SELECT * FROM lesson_runs").all(),
    jobs: db.prepare("SELECT * FROM paid_jobs").all(),
  });
  const before = snapshot();
  const response = await route.GET(
    new Request(`http://127.0.0.1:3400/api/lesson?id=${run.id}`, {
      headers: { Host: "127.0.0.1:3400" },
    }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(snapshot(), before);
  const refused = await route.POST(
    new Request("http://127.0.0.1:3400/api/lesson-state", {
      method: "POST",
      headers: { Host: "127.0.0.1:3400", "Content-Type": "application/json" },
      body: JSON.stringify({ lessonId: run.id, action: "read" }),
    }),
  );
  assert.equal(refused.status, 403);
  assert.deepEqual(snapshot(), before);
  const read = await route.POST(
    new Request("http://127.0.0.1:3400/api/lesson-state", {
      method: "POST",
      headers: {
        Host: "127.0.0.1:3400",
        Origin: "http://127.0.0.1:3400",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ lessonId: run.id, action: "read" }),
    }),
  );
  assert.equal(read.status, 200);
  assert.equal((await read.json()).status, "unknown");
  assert.equal(
    (
      db.prepare("SELECT state FROM paid_jobs WHERE id=?").get(job.id) as {
        state: string;
      }
    ).state,
    "unknown",
  );
  store.abandonLesson(db, run.id, pair);
});

test("one bounded live generation persists validated content; malformed/refused/truncated output never becomes a usable lesson", async () => {
  const original = globalThis.fetch;
  process.env.OPENAI_API_KEY = "stub-key";
  let calls = 0,
    invalid = "";
  const makeContent = () => {
    const targets = store.selectTargets(db, pair);
    return {
      title: "Stub lesson",
      dialogue: targets.map((w) => `I use ${w.term} today.`).join(" "),
      story: targets.map((w) => `We practise ${w.term} together.`).join(" "),
      cards: targets.map((w) => ({
        wordId: w.id,
        context: `I use ${w.term} today.`,
        example: `We use ${w.term} today.`,
        pronunciation: "Approximate guide",
        grammar: "Model advice",
      })),
      grammarTask: {
        question: "Choose the sentence.",
        options: ["We practise daily.", "We practises daily."],
        answer: "We practise daily.",
        explanation: "We practise daily. uses a plural subject and base verb.",
      },
    };
  };
  try {
    globalThis.fetch = async (_url, init) => {
      calls++;
      const request = JSON.parse(init!.body as string),
        content = makeContent();
      assert.equal(request.model, "gpt-4.1-mini");
      if (invalid === "malformed") content.cards = [];
      const message = request.tools
        ? {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "stub-tool",
                type: "function",
                function: {
                  name: "contextual_lesson",
                  arguments: JSON.stringify(content),
                },
              },
            ],
          }
        : { role: "assistant", content: JSON.stringify(content) };
      if (invalid === "refused")
        Object.assign(message, {
          content: null,
          tool_calls: [],
          refusal: "Cannot provide this output",
        });
      return new Response(
        JSON.stringify({
          id: "stub-response",
          object: "chat.completion",
          model: request.model,
          choices: [
            {
              index: 0,
              finish_reason:
                invalid === "truncated"
                  ? "length"
                  : request.tools
                    ? "tool_calls"
                    : "stop",
              message,
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 10 },
        }),
        { headers: { "Content-Type": "application/json" } },
      );
    };
    const lesson = await startLesson(crypto.randomUUID(), "live", pair);
    assert.equal(lesson.status, "active");
    assert.equal(lesson.content?.source, "live");
    assert.equal(calls, 1);
    store.abandonLesson(db, lesson.id, pair);
    for (const failure of ["malformed", "refused", "truncated"]) {
      invalid = failure;
      await assert.rejects(
        () => startLesson(crypto.randomUUID(), "live", pair),
        /could not be completed/,
      );
      const active = store.activeLesson(db, pair)!;
      const unknown = store.readLesson(db, active.id, pair);
      assert.equal(unknown.status, "unknown");
      assert.equal(unknown.total, 0);
      assert.equal(unknown.content, null);
      store.abandonLesson(db, active.id, pair);
    }
    assert.equal(calls, 4);
  } finally {
    globalThis.fetch = original;
    process.env.OPENAI_API_KEY = "";
  }
});

test("large library exposes only explicit named-set members in bounded Tutor tools; tokenizer runs offline", async () => {
  const { turnTools } = await import("../lib/tutor");
  const { ChatOpenAI } = await import("@langchain/openai");
  const longPair = { learning: "French", native: "German" } as const;
  for (let n = 0; n < 24; n++)
    addWords(
      [
        {
          term: `${n} ` + "longue phrase ".repeat(7).slice(0, 94),
          translation: "lange Bedeutung ".repeat(13).slice(0, 198),
          example: "Une phrase utile pour pratiquer chaque jour. "
            .repeat(10)
            .slice(0, 399),
          part: "phrase",
        },
      ],
      "manual",
      longPair,
    );
  const selected = words().filter((w) => w.learning === longPair.learning),
    focus = selected.at(-1)!;
  for (const w of selected)
    for (const skill of ["recognition", "recall", "use"])
      db.prepare("INSERT INTO word_skills VALUES(?,0,?,?,?,3,0,?,?,?,1)").run(
        w.id,
        skill,
        longPair.learning,
        longPair.native,
        Date.now() + 86400000,
        Date.now() - 1000,
        Date.now() - 1000,
      );
  const context = namedSetFixture(db, longPair, [focus.id, selected[0].id]);
  const tools = turnTools(longPair, undefined, undefined, context),
    payload = await Promise.all(tools.map((t) => t.invoke({}))),
    serialized = JSON.stringify(payload);
  assert(Buffer.byteLength(serialized) < 5000);
  const vocabulary = JSON.parse(
    String(
      payload[tools.findIndex((tool) => tool.name === "saved_vocabulary")],
    ),
  );
  assert.deepEqual(
    vocabulary.map((word: { term: string }) => word.term),
    [focus.term, selected[0].term],
  );
  assert(!serialized.includes(focus.id));
  assert(!serialized.includes("last_seen"));
  assert(!serialized.includes("learning"));
  const tokens = await new ChatOpenAI({
    apiKey: "offline-unused",
    model: "gpt-4.1-mini",
  }).getNumTokens(serialized);
  assert(
    tokens < 3000,
    `Tool payload ${tokens} tokens must fit comfortably under the unchanged 12000 context guard.`,
  );
  const frozen = serialized;
  db.prepare("UPDATE settings SET learning=?,native=? WHERE id=1").run(
    "Spanish",
    "Polish",
  );
  assert.equal(
    JSON.stringify(await Promise.all(tools.map((t) => t.invoke({})))),
    frozen,
  );
  db.prepare("UPDATE settings SET learning=?,native=? WHERE id=1").run(
    pair.learning,
    pair.native,
  );
});
