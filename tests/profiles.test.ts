import { namedSetFixture } from "./fixtures/named-set";
import { unchangedFixture } from "./fixtures/assessed-words";
import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import {
  migrateProfiles,
  profiles,
  registerProfile,
  currentProfile,
  switchProfile,
} from "../lib/profiles";
import { preferencesSchema, languages } from "../lib/validation";
function fixture() {
  const db = new Database(":memory:");
  db.exec(readFileSync("tests/fixtures/schema-v1.sql", "utf8"));
  return db;
}
test("profile registry discovers durable pairs without rewriting rows, remains stable on repeat migration and switches saved journeys", () => {
  const db = fixture();
  db.exec(
    "INSERT INTO words(id,term,normalized,translation,example,part,learning,native,source,created,due) VALUES('old-word','strom','strom','tree','','noun','Czech','English','manual',1,1950000000000)",
  );
  const before = db.prepare("SELECT * FROM words").all();
  migrateProfiles(db);
  const initial = profiles(db);
  assert.equal(initial.length, 2);
  assert.ok(
    initial.some((p) => p.learning === "Czech" && p.native === "English"),
  );
  const owner = currentProfile(db);
  assert.equal(owner.learning, "English");
  assert.equal(owner.native, "Ukrainian");
  migrateProfiles(db);
  assert.deepEqual(profiles(db), initial);
  assert.deepEqual(db.prepare("SELECT * FROM words").all(), before);
  const czech = registerProfile(db, { learning: "Czech", native: "English" });
  assert.equal(czech.id, initial.find((p) => p.learning === "Czech")!.id);
  switchProfile(db, czech.id);
  assert.equal(currentProfile(db).id, czech.id);
  assert.throws(() => switchProfile(db, "missing"), /not found/);
  assert.equal(currentProfile(db).id, czech.id);
  switchProfile(db, owner.id);
  assert.equal(currentProfile(db).id, owner.id);
  assert.deepEqual(db.prepare("SELECT * FROM words").all(), before);
  db.close();
});
test("Czech and explicitly chosen same-language profiles are valid, duplicate journeys stable, missing/invalid choices rejected", () => {
  assert.ok(languages.includes("Czech"));
  assert.deepEqual(
    preferencesSchema.parse({ learning: "English", native: "English" }),
    { learning: "English", native: "English" },
  );
  assert.throws(() => preferencesSchema.parse({ learning: "English" }));
  assert.throws(() =>
    preferencesSchema.parse({ learning: "Unknown", native: "English" }),
  );
  const db = fixture();
  migrateProfiles(db);
  const mono = registerProfile(db, { learning: "English", native: "English" });
  assert.equal(
    registerProfile(db, { learning: "English", native: "English" }).id,
    mono.id,
  );
  assert.equal(profiles(db).length, 2);
  db.close();
});

test("modern profile routes reject wrong objects and delayed-body switching before writes or paid calls; dispatched work keeps original owner", async () => {
  const { mkdtempSync } = await import("node:fs"),
    { tmpdir } = await import("node:os"),
    { join } = await import("node:path"),
    { randomUUID } = await import("node:crypto");
  process.env.WORDGROVE_DATA_DIR = mkdtempSync(
    join(tmpdir(), "profile-routes-"),
  );
  process.env.OPENAI_API_KEY = "";
  process.env.LANGFUSE_PUBLIC_KEY = "";
  process.env.LANGFUSE_SECRET_KEY = "";
  const app = await import("../lib/db"),
    route = await import("../app/api/[...path]/route"),
    tutor = await import("../lib/tutor"),
    store = await import("../lib/profiles");
  const a = store.currentProfile(app.db),
    b = store.createProfile(app.db, { learning: "Czech", native: "English" });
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
    a,
  );
  const word = app.words()[0],
    selection = namedSetFixture(app.db, a, [word.id]),
    conversation = tutor.newConversation("demo", a, selection);
  const meaning = app.db
    .prepare("SELECT generation,revision FROM word_meanings WHERE word_id=?")
    .get(word.id) as { generation: number; revision: number };
  const headers = (profile: string) => ({
    Host: "127.0.0.1:3900",
    Origin: "http://127.0.0.1:3900",
    "Content-Type": "application/json",
    "X-Wordgrove-Profile": profile,
  });
  const post = (path: string, body: unknown, profile = a.id) =>
    route.POST(
      new Request(`http://127.0.0.1:3900/api/${path}`, {
        method: "POST",
        headers: headers(profile),
        body: JSON.stringify(body),
      }),
    );
  const learningSnapshot = () =>
    JSON.stringify(
      [
        "words",
        "sessions",
        "practice_session_contexts",
        "named_lesson_bindings",
        "conversation_set_bindings",
        "items",
        "attempts",
        "events",
        "lesson_runs",
        "lesson_steps",
        "lesson_receipts",
        "paid_jobs",
        "messages",
      ].map((t) => app.db.prepare(`SELECT * FROM ${t}`).all()),
    );
  let network = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    network++;
    throw new Error("No provider call permitted");
  };
  try {
    for (const [path, body] of [
      ["practice", { kind: "review", ...selection }],
      [
        "save",
        {
          words: [
            {
              term: "unexpected",
              translation: "word",
              example: "",
              part: "word",
            },
          ],
          source: "manual",
          preferences: { learning: a.learning, native: a.native },
        },
      ],
      ["new-conversation", { mode: "demo", ...selection }],
      ["extract", null],
      ["tutor", { id: conversation.id, text: "Hello" }],
      [
        "set-start",
        {
          requestId: randomUUID(),
          contract: "named-set-v1",
          mode: "free",
          ...selection,
          manualDefinitions: [
            {
              wordId: word.id,
              ...meaning,
              definition: "To help something grow and develop.",
            },
          ],
        },
      ],
    ] as const) {
      store.switchProfile(app.db, a.id);
      let controller!: ReadableStreamDefaultController<Uint8Array>,
        ready!: () => void;
      const pulled = new Promise<void>((r) => (ready = r));
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          controller = c;
        },
        pull() {
          ready();
        },
      });
      const before = learningSnapshot();
      const response = route.POST(
        new Request(`http://127.0.0.1:3900/api/${path}`, {
          method: "POST",
          headers: {
            ...headers(a.id),
            ...(path === "extract"
              ? { "Content-Type": "multipart/form-data; boundary=profile-test" }
              : {}),
          },
          body: stream,
          duplex: "half",
        } as RequestInit & { duplex: "half" }),
      );
      await pulled;
      store.switchProfile(app.db, b.id);
      if (path === "extract") {
        const { readFileSync } = await import("node:fs");
        controller.enqueue(
          new TextEncoder().encode(
            '--profile-test\r\nContent-Disposition: form-data; name="file"; filename="words.jpg"\r\nContent-Type: image/jpeg\r\n\r\n',
          ),
        );
        controller.enqueue(readFileSync("tests/fixtures/cz-source-words.jpg"));
        controller.enqueue(
          new TextEncoder().encode("\r\n--profile-test--\r\n"),
        );
      } else controller.enqueue(new TextEncoder().encode(JSON.stringify(body)));
      controller.close();
      assert.equal((await response).status, 409, path);
      assert.equal(learningSnapshot(), before, path);
    }
    for (const [path, body] of [
      [
        "edit",
        {
          id: word.id,
          term: "changed",
          translation: "changed",
          example: "",
          part: "word",
        },
      ],
      ["delete", { id: word.id }],
      [
        "save",
        {
          words: [
            { term: "foreign", translation: "word", example: "", part: "word" },
          ],
          source: "manual",
          preferences: { learning: a.learning, native: a.native },
        },
      ],
      ["tutor", { id: conversation.id, text: "Hello" }],
      ["demo", {}],
    ] as const) {
      const before = learningSnapshot();
      assert.ok(
        [404, 409].includes((await post(path, body, b.id)).status),
        path,
      );
      assert.equal(learningSnapshot(), before);
      assert.equal(store.currentProfile(app.db).id, b.id);
    }
    const history = await route.GET(
      new Request(
        `http://127.0.0.1:3900/api/conversation?id=${conversation.id}`,
        { headers: headers(b.id) },
      ),
    );
    assert.equal(history.status, 404);
    const changed = await post("practice", { kind: "review" }, a.id);
    assert.equal(changed.status, 409);
    assert.equal((await changed.json()).code, "PROFILE_CHANGED");
    assert.equal(network, 0);
    const mono = await post(
      "profile-create",
      { learning: "English", native: "English", activate: true },
      b.id,
    );
    assert.equal(mono.status, 200);
    const m = await mono.json();
    assert.equal(
      (
        await (
          await post(
            "profile-create",
            { learning: "English", native: "English", activate: true },
            m.id,
          )
        ).json()
      ).id,
      m.id,
    );
    assert.equal(
      (
        await post(
          "profile-create",
          { learning: "Czech", activate: true },
          m.id,
        )
      ).status,
      400,
    );
    assert.equal(
      (await post("profile-switch", { id: b.id, correct: true }, m.id)).status,
      400,
    );
  } finally {
    globalThis.fetch = original;
  }
  store.switchProfile(app.db, a.id);
  const audio = await import("../lib/audio-coaching");
  let releaseMedia!: () => void, started!: () => void;
  const mediaGate = new Promise<void>((r) => (releaseMedia = r)),
    mediaStarted = new Promise<void>((r) => (started = r));
  const wav = Buffer.alloc(44 + 16000);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(16000, 40);
  const file = new File([wav], "voice.wav", { type: "audio/wav" }),
    arrayBuffer = file.arrayBuffer.bind(file);
  file.arrayBuffer = async () => {
    started();
    await mediaGate;
    return arrayBuffer();
  };
  const prompt = audio.audioPrompt(app.db, a, word.id);
  let paid = 0;
  const jobs = app.db.prepare("SELECT * FROM paid_jobs").all();
  const pending = audio.coachRecording(
    app.db,
    a,
    prompt.id,
    file,
    true,
    async () => {
      paid++;
      return { text: "Mock advice", requestId: null, input: 0, output: 0 };
    },
    Date.now(),
    () => store.assertProfile(app.db, a.id),
  );
  await mediaStarted;
  store.switchProfile(app.db, b.id);
  releaseMedia();
  await assert.rejects(() => pending, /profile changed/);
  assert.equal(paid, 0);
  assert.deepEqual(app.db.prepare("SELECT * FROM paid_jobs").all(), jobs);
  store.switchProfile(app.db, a.id);
  let dispatched!: () => void, finish!: () => void;
  const dispatchedGate = new Promise<void>((r) => (dispatched = r)),
    finishGate = new Promise<void>((r) => (finish = r));
  const next = audio.audioPrompt(app.db, a, word.id);
  const provider = async () => {
    paid++;
    dispatched();
    await finishGate;
    return {
      text: "Original journey advice",
      requestId: null,
      input: 0,
      output: 0,
    };
  };
  const sent = audio.coachRecording(
    app.db,
    a,
    next.id,
    new File([wav], "voice.wav", { type: "audio/wav" }),
    true,
    provider,
  );
  await dispatchedGate;
  store.switchProfile(app.db, b.id);
  finish();
  await sent;
  assert.equal(audio.coachingHistory(app.db, b).length, 0);
  assert.equal(
    audio.coachingHistory(app.db, a)[0].result!.text,
    "Original journey advice",
  );
  await audio.coachRecording(
    app.db,
    a,
    next.id,
    new File([wav], "voice.wav", { type: "audio/wav" }),
    true,
    provider,
  );
  assert.equal(paid, 1);
});

test("same-language definitions accept the saved meaning but retain target-leak and length guards", async () => {
  const { validateDefinition } = await import("../lib/definitions");
  const target = {
    id: "word",
    term: "resilient",
    translation: "Able to recover after difficulty.",
    learning: "English",
    native: "English",
    part: "adjective",
    example: "",
    generation: 0,
    revision: 0,
  } as Parameters<typeof validateDefinition>[1];
  assert.doesNotThrow(() => validateDefinition(target.translation, target));
  assert.throws(() =>
    validateDefinition(target.translation, { ...target, native: "Ukrainian" }),
  );
  for (const invalid of [
    "resilient",
    "A resilient person.",
    "short",
    "x".repeat(181),
  ])
    assert.throws(() => validateDefinition(invalid, target));
});

test("monolingual extraction requests a same-language meaning in the existing field with one provider stub call", async () => {
  const { extractWords } = await import("../lib/ai");
  const original = globalThis.fetch,
    oldKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "stub-key";
  let calls = 0;
  try {
    globalThis.fetch = async (_url, init) => {
      calls++;
      const req = JSON.parse(init!.body as string);
      assert.match(
        req.messages[0].content,
        /concise English definition.*translation field/,
      );
      const content = {
        words: unchangedFixture([
          {
            term: "resilient",
            translation: "Able to recover after difficulty.",
            example: "A resilient plant grows again.",
            part: "adjective",
          },
        ]),
      };
      return new Response(
        JSON.stringify({
          id: "stub",
          object: "chat.completion",
          model: req.model,
          choices: [
            {
              index: 0,
              finish_reason: req.tools ? "tool_calls" : "stop",
              message: req.tools
                ? {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "stub-tool",
                        type: "function",
                        function: {
                          name: "vocabulary",
                          arguments: JSON.stringify(content),
                        },
                      },
                    ],
                  }
                : { role: "assistant", content: JSON.stringify(content) },
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 10 },
        }),
        { headers: { "content-type": "application/json" } },
      );
    };
    const result = await extractWords("A resilient plant grows again.", {
      learning: "English",
      native: "English",
    });
    assert.equal(result[0].translation, "Able to recover after difficulty.");
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
    process.env.OPENAI_API_KEY = oldKey;
  }
});
