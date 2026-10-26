import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

test("saved-word example authority, exact target validation, stable paid ownership and example-only Apply", async (t) => {
  process.env.WORDGROVE_DATA_DIR = mkdtempSync(join(tmpdir(), "word-example-"));
  process.env.OPENAI_API_KEY = "";
  process.env.LANGFUSE_PUBLIC_KEY = "";
  process.env.LANGFUSE_SECRET_KEY = "";
  const app = await import("../lib/db"),
    store = await import("../lib/word-examples"),
    levels = await import("../lib/level-store"),
    meanings = await import("../lib/lesson-store");
  const db = app.db,
    p = app.preferences();
  app.addWords(
    [
      {
        term: "nurture",
        translation: "плекати",
        example: "We nurture a garden.",
        part: "verb",
      },
    ],
    "manual",
    p,
  );
  const word = app.words()[0],
    context = levels.captureLevel(db, p),
    target = db
      .prepare(
        "SELECT w.*,m.generation,m.revision FROM words w JOIN word_meanings m ON m.word_id=w.id WHERE w.id=?",
      )
      .get(word.id) as Parameters<typeof store.validateExample>[1];
  await t.test(
    "exact normalized target/phrase only, never prefix-related words",
    () => {
      const art = { ...target, term: "art" };
      assert.throws(() =>
        store.validateExample(
          {
            example: "The artist paints a beautiful picture.",
            targetForm: "artist",
          },
          art,
        ),
      );
      assert.throws(() =>
        store.validateExample(
          {
            example: "The catalogue is on the table.",
            targetForm: "catalogue",
          },
          { ...target, term: "cat" },
        ),
      );
      assert.throws(() =>
        store.validateExample(
          {
            example: "We look carefully at this plant.",
            targetForm: "look after",
          },
          { ...target, term: "look after" },
        ),
      );
      assert.equal(
        store.validateExample(
          {
            example: "We look after the small plants.",
            targetForm: "look after",
          },
          { ...target, term: "look after" },
        ).targetForm,
        "look after",
      );
      assert.equal(
        store.validateExample(
          { example: "We discuss ART at school today.", targetForm: "art" },
          art,
        ).targetForm,
        "art",
      );
    },
  );
  let calls = 0;
  const provider: Parameters<typeof store.generateExample>[6] = async (
    frozen,
    level,
  ) => {
    calls++;
    assert.equal(frozen.id, word.id);
    assert.equal(level.level, "A1");
    return {
      result: {
        example: "We nurture small plants in our garden.",
        targetForm: "nurture",
      },
      requestId: "stub-request",
      input: 30,
      output: 20,
    };
  };
  levels.setProfileLevel(db, context.profileId, "A1", 0);
  const a1 = levels.captureLevel(db, p),
    request = randomUUID();
  const owner = store.reserveExample(db, request, word.id, p, a1);
  const original = db.prepare("SELECT * FROM words WHERE id=?").get(word.id);
  levels.setProfileLevel(db, context.profileId, "B2", 1);
  let preview: Awaited<ReturnType<typeof store.generateExample>>;
  await t.test(
    "crash before job keeps original A1, level edits/retries cannot create another paid operation",
    async () => {
      assert.equal(
        db.prepare("SELECT * FROM paid_jobs WHERE owner_id=?").get(owner.id),
        undefined,
      );
      preview = await store.generateExample(
        db,
        request,
        word.id,
        p,
        true,
        levels.captureLevel(db, p),
        provider,
      );
      assert.equal(preview.levelContext.level, "A1");
      assert.equal(preview.state, "succeeded");
      await store.generateExample(
        db,
        request,
        word.id,
        p,
        true,
        levels.captureLevel(db, p),
        provider,
      );
      assert.equal(calls, 1);
      assert.deepEqual(
        db.prepare("SELECT * FROM words WHERE id=?").get(word.id),
        original,
      );
      await assert.rejects(
        store.generateExample(db, request, randomUUID(), p, true, a1, provider),
        /Conflicting/,
      );
    },
  );
  await t.test(
    "Apply only changes example/revision and exact replay returns current word without restoring old meaning or example",
    () => {
      const evidence = () =>
        [
          "events",
          "attempts",
          "recall_evidence",
          "word_milestones",
          "profile_unlocks",
        ]
          .filter((name) =>
            db
              .prepare(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
              )
              .get(name),
          )
          .map((name) => db.prepare(`SELECT * FROM ${name}`).all());
      const before = evidence();
      const result = store.applyExample(db, preview!.id, p) as {
        word: typeof word;
        duplicate: boolean;
      };
      assert.equal(result.word.example, preview!.result!.example);
      const expected = {
        ...(original as object),
        example: preview!.result!.example,
      };
      assert.deepEqual(result.word, expected);
      assert.deepEqual(evidence(), before);
      app.updateWord(word.id, {
        term: word.term,
        translation: "нове значення",
        example: "My newer example stays here.",
        part: word.part,
      });
      const afterEdit = db
        .prepare("SELECT * FROM words WHERE id=?")
        .get(word.id);
      const replay = store.applyExample(db, preview!.id, p);
      assert.equal(replay.duplicate, true);
      assert.deepEqual(replay.word, afterEdit);
      assert.deepEqual(
        db.prepare("SELECT * FROM words WHERE id=?").get(word.id),
        afterEdit,
      );
    },
  );
  await t.test(
    "edit/delete before first dispatch and stale Apply reject without restoration",
    async () => {
      const id = randomUUID(),
        c = levels.captureLevel(db, p);
      store.reserveExample(db, id, word.id, p, c);
      app.updateWord(word.id, {
        term: word.term,
        translation: "інше",
        example: "Changed before sending.",
        part: word.part,
      });
      await assert.rejects(
        store.generateExample(db, id, word.id, p, true, c, provider),
        /edited or removed/,
      );
      assert.equal(calls, 1);
      const next = randomUUID();
      const saved = await store.generateExample(
        db,
        next,
        word.id,
        p,
        true,
        c,
        async () => ({
          result: {
            example: "We nurture the plants near our home.",
            targetForm: "nurture",
          },
          requestId: null,
          input: 0,
          output: 0,
        }),
      );
      app.deleteWord(word.id);
      assert.throws(
        () => store.applyExample(db, saved.id, p),
        /edited or removed/,
      );
    },
  );
  await t.test(
    "invalid provider output is unknown without a usable preview or automatic resend",
    async () => {
      app.addWords(
        [
          {
            term: "art",
            translation: "мистецтво",
            example: "We study art today.",
            part: "noun",
          },
        ],
        "manual",
        p,
      );
      const art = app.words()[0],
        requestId = randomUUID();
      let attempts = 0;
      const invalid: typeof provider = async () => {
        attempts++;
        return {
          result: {
            example: "The artist paints a beautiful picture.",
            targetForm: "artist",
          },
          requestId: null,
          input: 0,
          output: 0,
        };
      };
      await assert.rejects(
        store.generateExample(
          db,
          requestId,
          art.id,
          p,
          true,
          levels.captureLevel(db, p),
          invalid,
        ),
        /not confirmed/,
      );
      const read = await store.generateExample(
        db,
        requestId,
        art.id,
        p,
        true,
        levels.captureLevel(db, p),
        invalid,
      );
      assert.equal(read.state, "unknown");
      assert.equal(read.result, null);
      assert.equal(attempts, 1);
      assert.throws(
        () => store.applyExample(db, read.id, p),
        /No confirmed example/,
      );
    },
  );
  await t.test(
    "one bounded SDK provider request carries frozen guidance and accepts completed structured output",
    async () => {
      const originalFetch = globalThis.fetch;
      let sends = 0;
      try {
        process.env.OPENAI_API_KEY = "stub-key";
        globalThis.fetch = async (_url, init) => {
          sends++;
          const req = JSON.parse(init!.body as string);
          assert.equal(req.max_completion_tokens ?? req.max_tokens, 350);
          assert.match(req.messages[0].content, /target is A1/);
          assert.match(
            req.messages[0].content,
            /exact saved word or phrase unchanged/,
          );
          const result = {
            status: "generated",
            suggestedTerm: null,
            reason: "",
            example: "We make art with paper at home.",
            targetForm: "art",
          };
          const message = req.tools
            ? {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "example-tool",
                    type: "function",
                    function: {
                      name: req.tools[0].function.name,
                      arguments: JSON.stringify(result),
                    },
                  },
                ],
              }
            : { role: "assistant", content: JSON.stringify(result) };
          return Response.json({
            id: "stub-example",
            object: "chat.completion",
            model: req.model,
            choices: [
              {
                index: 0,
                finish_reason: req.tools ? "tool_calls" : "stop",
                message,
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 10 },
          });
        };
        const result = await store.openAIExample(
          { ...target, term: "art" },
          a1,
        );
        assert.equal(result.result.targetForm, "art");
        assert.equal(sends, 1);
      } finally {
        globalThis.fetch = originalFetch;
        process.env.OPENAI_API_KEY = "";
      }
    },
  );
});
