import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import o200k from "js-tiktoken/ranks/o200k_base";
import cl100k from "js-tiktoken/ranks/cl100k_base";
const dir = mkdtempSync(join(tmpdir(), "wordgrove-talk-"));
process.env.WORDGROVE_DATA_DIR = dir;
process.env.OPENAI_API_KEY = "";
process.env.LANGFUSE_PUBLIC_KEY = "";
process.env.LANGFUSE_SECRET_KEY = "";
const pair = { learning: "English", native: "Ukrainian" } as const;

test("named Talk context is owned/revision guarded, complete and immutable before provider; sync checkpoint survives restart", async () => {
  const app = await import("../lib/db"),
    sets = await import("../lib/vocabulary-sets"),
    tutor = await import("../lib/tutor"),
    contexts = await import("../lib/tutor-vocabulary"),
    levels = await import("../lib/level-store");
  const beforeSaver = (
    globalThis as unknown as {
      wordgroveSaver: {
        db: { prepare: (sql: string) => { all: () => unknown } };
      };
    }
  ).wordgroveSaver;
  const beforeTables = beforeSaver.db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    .all();
  // Genuine historical unbound conversation: reading it must not infer a binding.
  const emptyConversation = { id: randomUUID() };
  app.db
    .prepare("INSERT INTO conversations VALUES(?,?,?)")
    .run(emptyConversation.id, "demo", Date.now());
  const { currentProfile } = await import("../lib/profiles");
  app.db
    .prepare("INSERT INTO conversation_profiles VALUES(?,?)")
    .run(emptyConversation.id, currentProfile(app.db).id);
  assert.equal(
    await tutor.conversationVocabulary(emptyConversation.id, pair),
    null,
  );
  assert.deepEqual(
    beforeSaver.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
      )
      .all(),
    beforeTables,
  );
  const legacyDb = (
    beforeSaver as unknown as { db: import("better-sqlite3").Database }
  ).db;
  legacyDb.exec(`CREATE TABLE checkpoints(thread_id TEXT NOT NULL,checkpoint_ns TEXT NOT NULL DEFAULT '',checkpoint_id TEXT NOT NULL,parent_checkpoint_id TEXT,type TEXT,checkpoint BLOB,metadata BLOB,PRIMARY KEY(thread_id,checkpoint_ns,checkpoint_id));
    CREATE TABLE writes(thread_id TEXT NOT NULL,checkpoint_ns TEXT NOT NULL DEFAULT '',checkpoint_id TEXT NOT NULL,task_id TEXT NOT NULL,idx INTEGER NOT NULL,channel TEXT NOT NULL,type TEXT,value BLOB,PRIMARY KEY(thread_id,checkpoint_ns,checkpoint_id,task_id,idx));`);
  legacyDb
    .prepare(
      "INSERT INTO checkpoints VALUES(?, '', 'legacy', NULL, 'json', ?, ?)",
    )
    .run(emptyConversation.id, Buffer.from("{}"), Buffer.from("{}"));
  legacyDb
    .prepare(
      "INSERT INTO writes VALUES(?, '', 'legacy', 'task', 0, 'messages', 'json', ?)",
    )
    .run(emptyConversation.id, Buffer.from('{"legacy":true}'));
  const legacySchema = legacyDb
    .prepare(
      "SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name",
    )
    .all();
  const legacyRows = legacyDb.prepare("SELECT * FROM checkpoints").all(),
    legacyWrites = legacyDb.prepare("SELECT * FROM writes").all();
  assert.equal(
    await tutor.conversationVocabulary(emptyConversation.id, pair),
    null,
  );
  assert.deepEqual(
    legacyDb
      .prepare(
        "SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name",
      )
      .all(),
    legacySchema,
  );
  assert.deepEqual(
    legacyDb.prepare("SELECT * FROM checkpoints").all(),
    legacyRows,
  );
  assert.deepEqual(
    legacyDb.prepare("SELECT * FROM writes").all(),
    legacyWrites,
  );
  app.addWords(
    [
      {
        term: "orchard",
        translation: "сад",
        example: "We visit an orchard.",
        part: "noun",
      },
      {
        term: "harvest",
        translation: "врожай",
        example: "We share the harvest.",
        part: "noun",
      },
      {
        term: "unrelated",
        translation: "інший",
        example: "An unrelated word.",
        part: "adjective",
      },
    ],
    "manual",
    pair,
  );
  const words = app.words();
  const created = sets.mutateVocabularySet(
    app.db,
    { operation: "create", requestId: randomUUID(), title: "Garden words" },
    pair,
  );
  const setId = created.current!.id;
  const linked = sets.mutateVocabularySet(
    app.db,
    {
      operation: "members",
      requestId: randomUUID(),
      setId,
      expectedRevision: created.current!.revision,
      wordIds: [
        words.find((w) => w.term === "harvest")!.id,
        words.find((w) => w.term === "orchard")!.id,
      ],
    },
    pair,
  );
  const input = {
    vocabularySetId: setId,
    expectedRevision: linked.current!.revision,
  };
  assert.throws(
    () =>
      contexts.tutorVocabulary(app.db, pair, { ...input, expectedRevision: 1 }),
    /changed/,
  );
  assert.throws(
    () =>
      contexts.tutorVocabulary(
        app.db,
        { learning: "Spanish", native: "French" },
        input,
      ),
    /profile|available/,
  );
  assert.throws(
    () =>
      contexts.tutorVocabulary(app.db, pair, {
        ...input,
        vocabularySetId: randomUUID(),
      }),
    /available/,
  );
  const tools = tutor.turnTools(pair, undefined, undefined, input);
  const selected = JSON.parse(
    String(await tools.find((t) => t.name === "selected_set")!.invoke({})),
  );
  assert.deepEqual(selected.terms, ["harvest", "orchard"]);
  assert.deepEqual(selected.words, [
    { term: "harvest", meaning: "врожай" },
    { term: "orchard", meaning: "сад" },
  ]);
  assert.throws(
    () => tutor.turnTools(pair, undefined, randomUUID(), input),
    /one vocabulary/,
  );
  const original = globalThis.fetch;
  let calls = 0;
  process.env.OPENAI_API_KEY = "stub-key";
  const thread = tutor.newConversation("live", pair, input);
  try {
    globalThis.fetch = async (_url, init) => {
      if (!init?.body)
        return Response.json(String(_url).includes("cl100k") ? cl100k : o200k);
      calls++;
      const saver = (
        globalThis as unknown as {
          wordgroveSaver: { getTuple: (config: unknown) => Promise<unknown> };
        }
      ).wordgroveSaver;
      const checkpoint = JSON.stringify(
        await saver.getTuple({ configurable: { thread_id: thread.id } }),
      );
      assert.match(checkpoint, /wordgrove_vocabulary/);
      assert.match(checkpoint, /Garden words/);
      assert.match(checkpoint, /harvest/);
      assert.match(checkpoint, /levelContext/);
      const request = JSON.parse(String(init.body));
      assert.doesNotMatch(
        JSON.stringify(request.messages),
        /wordgrove_vocabulary/,
      );
      if (calls === 1) {
        return Response.json({
          id: "tool-stub",
          object: "chat.completion",
          created: 1,
          model: "gpt-4.1-mini",
          choices: [
            {
              index: 0,
              finish_reason: "tool_calls",
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "read-selected",
                    type: "function",
                    function: { name: "selected_set", arguments: "{}" },
                  },
                  {
                    id: "read-saved",
                    type: "function",
                    function: { name: "saved_vocabulary", arguments: "{}" },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
        });
      }
      const toolMessages = request.messages.filter(
        (message: { role: string }) => message.role === "tool",
      );
      assert.equal(toolMessages.length, 2);
      assert.deepEqual(JSON.parse(toolMessages[0].content).terms, [
        "harvest",
        "orchard",
      ]);
      assert.deepEqual(JSON.parse(toolMessages[0].content).words, [
        { term: "harvest", meaning: "врожай" },
        { term: "orchard", meaning: "сад" },
      ]);
      assert.deepEqual(
        JSON.parse(toolMessages[1].content).map(
          (word: { term: string }) => word.term,
        ),
        ["harvest", "orchard"],
      );
      assert.doesNotMatch(JSON.stringify(toolMessages), /unrelated/);
      return Response.json({
        id: "talk-stub",
        object: "chat.completion",
        created: 1,
        model: "gpt-4.1-mini",
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: { role: "assistant", content: "What would you harvest?" },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 },
      });
    };
    await tutor.tutorTurn(
      thread.id,
      "Let’s practise.",
      undefined,
      undefined,
      pair,
      levels.captureLevel(app.db, pair),
      input,
    );
    assert.equal(calls, 2);
    assert.equal(
      (await tutor.conversationVocabulary(thread.id, pair))?.id,
      setId,
    );
    const output = execFileSync(
      process.execPath,
      ["--import", "tsx", "tests/tutor-context-worker.ts", dir, thread.id],
      { encoding: "utf8", env: { ...process.env, OPENAI_API_KEY: "" } },
    );
    assert.match(output, /checkpoint-preserved/);
    sets.mutateVocabularySet(
      app.db,
      {
        operation: "members",
        requestId: randomUUID(),
        setId,
        expectedRevision: input.expectedRevision,
        wordIds: [words.find((word) => word.term === "unrelated")!.id],
      },
      pair,
    );
    await assert.rejects(
      tutor.tutorTurn(
        thread.id,
        "Stale selection.",
        undefined,
        undefined,
        pair,
        undefined,
        input,
      ),
      /changed/,
    );
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = original;
    process.env.OPENAI_API_KEY = "";
  }
  const empty = sets.mutateVocabularySet(
    app.db,
    { operation: "create", requestId: randomUUID(), title: "Empty" },
    pair,
  ).current!;
  assert.throws(
    () =>
      contexts.tutorVocabulary(app.db, pair, {
        vocabularySetId: empty.id,
        expectedRevision: empty.revision,
      }),
    /empty/,
  );
});

test("named context refuses more than twenty complete members and profile changes before paid dispatch", async () => {
  const app = await import("../lib/db"),
    sets = await import("../lib/vocabulary-sets"),
    contexts = await import("../lib/tutor-vocabulary"),
    tutor = await import("../lib/tutor"),
    profiles = await import("../lib/profiles"),
    { ChatOpenAI } = await import("@langchain/openai");
  app.addWords(
    Array.from({ length: 21 }, (_, index) => ({
      term: `bounded${index}`,
      translation: `значення${index}`,
      example: "",
      part: "noun",
    })),
    "manual",
    pair,
  );
  const ids = app
    .words()
    .filter((word) => word.term.startsWith("bounded"))
    .map((word) => word.id);
  const created = sets.mutateVocabularySet(
    app.db,
    { operation: "create", requestId: randomUUID(), title: "Too many" },
    pair,
  ).current!;
  const large = sets.mutateVocabularySet(
    app.db,
    {
      operation: "members",
      requestId: randomUUID(),
      setId: created.id,
      expectedRevision: created.revision,
      wordIds: ids,
    },
    pair,
  ).current!;
  assert.throws(
    () =>
      contexts.tutorVocabulary(app.db, pair, {
        vocabularySetId: large.id,
        expectedRevision: large.revision,
      }),
    /up to 20/,
  );
  const small = sets.mutateVocabularySet(
    app.db,
    {
      operation: "members",
      requestId: randomUUID(),
      setId: large.id,
      expectedRevision: large.revision,
      wordIds: ids.slice(0, 2),
    },
    pair,
  ).current!;
  const owner = profiles.currentProfile(app.db);
  const foreign = profiles.createProfile(app.db, {
    learning: "Spanish",
    native: "French",
  });
  const original = ChatOpenAI.prototype.getNumTokensFromMessages;
  const fetch = globalThis.fetch;
  let calls = 0;
  process.env.OPENAI_API_KEY = "stub-key";
  try {
    ChatOpenAI.prototype.getNumTokensFromMessages = async function () {
      profiles.switchProfile(app.db, foreign.id);
      return { totalCount: 1, countPerMessage: [] };
    };
    globalThis.fetch = async () => {
      calls++;
      throw new Error("No provider call expected.");
    };
    const thread = tutor.newConversation("live", pair, {
      vocabularySetId: small.id,
      expectedRevision: small.revision,
    });
    await assert.rejects(
      tutor.tutorTurn(
        thread.id,
        "Do not dispatch after profile changes.",
        undefined,
        undefined,
        pair,
        undefined,
        { vocabularySetId: small.id, expectedRevision: small.revision },
      ),
      /profile changed/,
    );
    assert.equal(calls, 0);
  } finally {
    ChatOpenAI.prototype.getNumTokensFromMessages = original;
    globalThis.fetch = fetch;
    process.env.OPENAI_API_KEY = "";
    profiles.switchProfile(app.db, owner.id);
  }
});

test("membership changed after a tool-call response blocks the next model dispatch without rebinding", async () => {
  const app = await import("../lib/db"),
    tutor = await import("../lib/tutor"),
    sets = await import("../lib/vocabulary-sets"),
    { namedSetFixture } = await import("./fixtures/named-set"),
    { ChatOpenAI } = await import("@langchain/openai");
  app.setPreferences(pair);
  const word = app.words().find((word) => word.term === "harvest")!;
  const selection = namedSetFixture(app.db, pair, [word.id]);
  const originalFetch = globalThis.fetch;
  const originalTokens = ChatOpenAI.prototype.getNumTokensFromMessages;
  let calls = 0;
  process.env.OPENAI_API_KEY = "stub-key";
  const thread = tutor.newConversation("live", pair, selection);
  const binding = app.db
    .prepare("SELECT * FROM conversation_set_bindings WHERE conversation_id=?")
    .get(thread.id);
  try {
    ChatOpenAI.prototype.getNumTokensFromMessages = async () => ({
      totalCount: 1,
      countPerMessage: [],
    });
    globalThis.fetch = async () => {
      calls++;
      assert.equal(
        calls,
        1,
        "no second provider dispatch after membership changes",
      );
      sets.mutateVocabularySet(
        app.db,
        {
          operation: "members",
          requestId: randomUUID(),
          setId: selection.vocabularySetId,
          expectedRevision: selection.expectedRevision,
          wordIds: [],
        },
        pair,
      );
      return Response.json({
        id: "changed-set-tool-stub",
        object: "chat.completion",
        created: 1,
        model: "gpt-4.1-mini",
        choices: [
          {
            index: 0,
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "read-bound-set",
                  type: "function",
                  function: { name: "saved_vocabulary", arguments: "{}" },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
      });
    };
    await assert.rejects(
      tutor.tutorTurn(
        thread.id,
        "Practise the saved set.",
        undefined,
        undefined,
        pair,
      ),
      /changed/,
    );
    assert.equal(calls, 1);
    assert.deepEqual(
      app.db
        .prepare(
          "SELECT * FROM conversation_set_bindings WHERE conversation_id=?",
        )
        .get(thread.id),
      binding,
    );
    assert.deepEqual(tutor.conversationHistory(thread.id, pair), []);
  } finally {
    globalThis.fetch = originalFetch;
    ChatOpenAI.prototype.getNumTokensFromMessages = originalTokens;
    process.env.OPENAI_API_KEY = "";
  }
});
