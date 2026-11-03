import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import OpenAI from "openai";
process.env.WORDGROVE_DATA_DIR = mkdtempSync(join(tmpdir(), "speech-"));
process.env.OPENAI_API_KEY =
  process.env.LANGFUSE_PUBLIC_KEY =
  process.env.LANGFUSE_SECRET_KEY =
    "";
const app = await import("../lib/db"),
  store = await import("../lib/reply-voice-store"),
  transport = await import("../lib/reply-speech-transport"),
  service = await import("../lib/reply-voice"),
  profiles = await import("../lib/profiles"),
  jobs = await import("../lib/lesson-store"),
  audio = await import("../lib/reply-voice-audio");
const pair = { learning: "English", native: "Ukrainian" } as const;
function fixture() {
  app.setPreferences(pair);
  const profile = profiles.currentProfile(app.db).id,
    conversation = { id: randomUUID() },
    message = randomUUID();
  // Historical unbound reply owners remain readable/playable without a new chat.
  app.db
    .prepare("INSERT INTO conversations VALUES(?,?,?)")
    .run(conversation.id, "demo", Date.now());
  app.db
    .prepare("INSERT INTO conversation_profiles VALUES(?,?)")
    .run(conversation.id, profile);
  app.db
    .prepare("INSERT INTO messages VALUES(?,?,?,?,?)")
    .run(message, conversation.id, "assistant", "Hello there.", Date.now());
  return { profile, message, conversation: conversation.id };
}
async function local(mode = "ok") {
  let requests = 0,
    body = "",
    headersArrived!: () => void,
    textStarted!: () => void;
  const errorTextStarted = new Promise<void>(
    (resolve) => (textStarted = resolve),
  );
  const headersSeen = new Promise<void>(
    (resolve) => (headersArrived = resolve),
  );
  const server = createServer((req, res) => {
    requests++;
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      if (mode === "disconnect") {
        req.socket.destroy();
        return;
      }
      if (mode === "429" || mode === "500" || mode === "error-stall") {
        res.writeHead(mode === "429" ? 429 : 500, {
          "Content-Type": "application/json",
        });
        res.flushHeaders();
        if (mode !== "error-stall")
          res.end(
            JSON.stringify({ error: { message: "private provider text" } }),
          );
        return;
      }
      const type =
        mode === "json"
          ? "application/json"
          : mode === "html"
            ? "text/html"
            : "application/octet-stream; charset=binary";
      res.writeHead(200, {
        "Content-Type": type,
        ...(mode === "declared" ? { "Content-Length": "2160001" } : {}),
        ...(mode === "truncated" ? { "Content-Length": "10" } : {}),
      });
      res.flushHeaders();
      if (mode === "stall") {
        res.write(Buffer.from([1, 0]));
        return;
      }
      if (mode === "truncated") {
        res.write(Buffer.from([1, 0]));
        res.socket?.end();
        return;
      }
      if (mode === "overflow") {
        res.end(Buffer.alloc(2160002, 1));
        return;
      }
      res.end(
        mode === "zero"
          ? Buffer.alloc(4)
          : mode === "odd"
            ? Buffer.from([1, 2, 3])
            : mode === "empty"
              ? Buffer.alloc(0)
              : Buffer.from([1, 0, 2, 0]),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error();
  const client = new OpenAI({
    apiKey: "local-test-only",
    baseURL: `http://127.0.0.1:${address.port}/v1`,
    maxRetries: 7,
    logLevel: "off",
    fetch: async (...args) => {
      const response = await fetch(...args);
      headersArrived();
      const originalText = response.text.bind(response);
      response.text = () => {
        textStarted();
        return originalText();
      };
      return response;
    },
  });
  return {
    client,
    headersSeen,
    errorTextStarted,
    count: () => requests,
    body: () => body,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
test("actual SDK Speech HTTP serializes frozen PCM request, rejects invalid bodies and never retries", async () => {
  const f = fixture(),
    owner = store.prepareVoice(app.db, f.profile, f.message, "marin");
  for (const mode of [
    "ok",
    "429",
    "500",
    "disconnect",
    "declared",
    "truncated",
    "overflow",
    "zero",
    "odd",
    "empty",
    "json",
    "html",
  ]) {
    const server = await local(mode);
    try {
      if (mode === "ok") {
        const result = await transport.synthesizeSpeech(owner, server.client);
        assert(store.validWav(result.audio, 2160000));
        assert.deepEqual(
          JSON.parse(server.body()),
          JSON.parse(JSON.parse(owner.caps).request),
        );
        assert.equal(result.audio.length, 48);
      } else
        await assert.rejects(
          transport.synthesizeSpeech(owner, server.client),
          (error) => !String(error).includes("private provider"),
        );
      assert.equal(server.count(), 1);
    } finally {
      await server.close();
    }
  }
});
test("absolute deadline remains active after headers through stalled success/error body EOF", async (context) => {
  const f = fixture(),
    owner = store.prepareVoice(app.db, f.profile, f.message, "marin");
  for (const mode of ["stall", "error-stall"]) {
    const server = await local(mode);
    context.mock.timers.enable({ apis: ["setTimeout"] });
    try {
      let bodyReady!: () => void;
      const sdkResolved = new Promise<void>((resolve) => (bodyReady = resolve));
      const observed: import("../lib/reply-speech-transport").SpeechClient = {
        audio: {
          speech: {
            create: (...args) => {
              const pending = server.client.audio.speech.create(...args);
              pending.then(
                () => bodyReady(),
                () => {},
              );
              return pending;
            },
          },
        },
      };
      const result = assert.rejects(
        transport.synthesizeSpeech(owner, observed),
        (error) => {
          assert.equal(
            (error as { diagnostic: { category: string } }).diagnostic.category,
            "deadline",
          );
          return true;
        },
      );
      await (mode === "stall" ? sdkResolved : server.errorTextStarted);
      context.mock.timers.tick(30001);
      await result;
      assert.equal(server.count(), 1);
    } finally {
      context.mock.timers.reset();
      await server.close();
    }
  }
});
function legacy(state: "reserved" | "unknown" | "succeeded", corrupt = false) {
  const f = fixture(),
    id = randomUUID(),
    text = "Hello there.",
    caps = JSON.stringify({
      characters: 1200,
      deadline: 30000,
      bytes: 2160000,
      tokens: 2048,
      maxPayload: 400000,
    }),
    model = "gpt-realtime-2.1-mini",
    contract = "reply-voice-v1",
    digest = store.hash(text);
  app.db
    .prepare(
      "INSERT INTO reply_voices(id,profile_id,message_id,voice,model,contract,text,text_hash,caps) VALUES(?,?,?,?,?,?,?,?,?)",
    )
    .run(
      id,
      f.profile,
      f.message,
      "marin",
      model,
      contract,
      text,
      digest,
      caps,
    );
  jobs.reservePaidJob(
    app.db,
    id,
    "tutor-voice",
    contract,
    store.hash(
      JSON.stringify([
        f.profile,
        f.message,
        "marin",
        model,
        contract,
        digest,
        caps,
      ]),
    ),
    pair,
    [],
  );
  const owner = store.voiceOwner(app.db, f.profile, f.message, "marin")!;
  if (state !== "reserved") {
    jobs.dispatchPaidJob(app.db, store.voiceJob(app.db, owner).id);
    if (state === "unknown") store.unknownVoice(app.db, owner);
    else
      store.saveVoice(app.db, owner, audio.wav(Buffer.alloc(4)), "old-success");
  }
  if (corrupt)
    app.db
      .prepare("UPDATE reply_voices SET audio=? WHERE id=?")
      .run(Buffer.from("corrupt"), id);
  return { ...f, owner };
}
test("old exact v1 unknown/reserved/succeeded/cache corruption win without reinterpretation or any provider access", async () => {
  const route = await import("../app/api/[...path]/route");
  let calls = 0;
  const spy = {
    audio: {
      speech: {
        create() {
          calls++;
          throw Error("provider must not run");
        },
      },
    },
  } as unknown as import("../lib/reply-speech-transport").SpeechClient;
  for (const [state, corrupt] of [
    ["unknown", false],
    ["reserved", false],
    ["succeeded", false],
    ["succeeded", true],
  ] as const) {
    const f = legacy(state, corrupt),
      before = JSON.stringify({
        owner: store.voiceOwner(app.db, f.profile, f.message, "marin"),
        job: store.voiceJob(app.db, f.owner),
      });
    const value = await service.generateVoice(
      f.profile,
      f.message,
      "marin",
      spy,
    );
    assert.equal(value.state, state);
    if (state === "reserved") {
      assert.equal(value.resumable, false);
      assert.throws(() => store.claimVoice(app.db, f.owner));
    }
    assert.equal(
      store.prepareVoice(app.db, f.profile, f.message, "marin", "changed-model")
        .id,
      f.owner.id,
    );
    const request = new Request(
      `http://127.0.0.1:3101/api/reply-voice-audio?messageId=${f.message}&voice=marin`,
      { headers: { Host: "127.0.0.1:3101", "X-Wordgrove-Profile": f.profile } },
    );
    const response = await route.GET(request);
    assert.equal(
      response.status,
      state === "succeeded" && !corrupt ? 200 : 409,
    );
    if (state === "succeeded" && !corrupt) {
      const other = profiles.createProfile(
        app.db,
        { learning: "Czech", native: "English" },
        true,
      );
      try {
        const foreign = await route.GET(
          new Request(request.url, {
            headers: {
              Host: "127.0.0.1:3101",
              "X-Wordgrove-Profile": other.id,
            },
          }),
        );
        assert.equal(foreign.status, 404);
      } finally {
        profiles.switchProfile(app.db, f.profile);
      }
    }
    assert.equal(
      JSON.stringify({
        owner: store.voiceOwner(app.db, f.profile, f.message, "marin"),
        job: store.voiceJob(app.db, f.owner),
      }),
      before,
    );
  }
  assert.equal(calls, 0);
});
test("new Speech owner concurrency, logging failure, pure metadata and invalid authority", async () => {
  const f = fixture(),
    owner = store.prepareVoice(app.db, f.profile, f.message, "marin"),
    server = await local();
  assert.equal(owner.contract, "reply-speech-v1");
  assert.equal(owner.model, "gpt-4o-mini-tts");
  assert.equal(
    JSON.parse(owner.caps).endpoint,
    "https://api.openai.com/v1/audio/speech",
  );
  app.db.exec(
    "CREATE TRIGGER fail_voice_usage BEFORE INSERT ON usage BEGIN SELECT RAISE(ABORT,'metadata failure'); END;",
  );
  try {
    const results = await Promise.allSettled([
      service.generateVoice(f.profile, f.message, "marin", server.client),
      service.generateVoice(f.profile, f.message, "marin", server.client),
    ]);
    assert(
      results.some(
        (r) => r.status === "fulfilled" && r.value.state === "succeeded",
      ),
    );
    assert.equal(server.count(), 1);
    assert.equal(
      (
        await service.generateVoice(
          f.profile,
          f.message,
          "marin",
          server.client,
        )
      ).available,
      true,
    );
    assert.equal(server.count(), 1);
  } finally {
    app.db.exec("DROP TRIGGER fail_voice_usage");
    await server.close();
  }
  const route = await import("../app/api/[...path]/route"),
    url = `http://127.0.0.1:3101/api/reply-voice?messageId=${f.message}&voice=marin`;
  assert.equal(
    (await route.GET(new Request(url, { headers: { Host: "127.0.0.1:3101" } })))
      .status,
    400,
  );
  const before = app.db.prepare("SELECT count(*) n FROM reply_voices").get();
  await route.GET(
    new Request(url, {
      headers: { Host: "127.0.0.1:3101", "X-Wordgrove-Profile": f.profile },
    }),
  );
  assert.deepEqual(
    app.db.prepare("SELECT count(*) n FROM reply_voices").get(),
    before,
  );
  const user = randomUUID();
  app.db
    .prepare("INSERT INTO messages VALUES(?,?,?,?,?)")
    .run(user, f.conversation, "user", "untrusted", Date.now());
  assert.throws(() => store.prepareVoice(app.db, f.profile, user, "marin"));
  assert.throws(() =>
    store.prepareVoice(app.db, randomUUID(), f.message, "marin"),
  );
  const over = fixture();
  app.db
    .prepare("UPDATE messages SET content=? WHERE id=?")
    .run("a".repeat(1201), over.message);
  assert.equal(
    store.voiceStatus(app.db, over.profile, over.message, "marin").state,
    "ineligible",
  );
});

test("actual HTTP failed dispatch stays unknown across repeated entry and restart with no new request", async () => {
  const f = fixture(),
    server = await local("500");
  try {
    await assert.rejects(
      service.generateVoice(f.profile, f.message, "marin", server.client),
    );
    const owner = store.voiceOwner(app.db, f.profile, f.message, "marin")!,
      job = store.voiceJob(app.db, owner);
    assert.equal(job.state, "unknown");
    assert.equal(owner.audio, null);
    assert.equal(JSON.parse(job.error!).category, "provider");
    const before = JSON.stringify({ owner, job });
    assert.equal(
      (
        await service.generateVoice(
          f.profile,
          f.message,
          "marin",
          server.client,
        )
      ).state,
      "unknown",
    );
    assert.equal(server.count(), 1);
    assert.equal(
      JSON.stringify({
        owner: store.voiceOwner(app.db, f.profile, f.message, "marin"),
        job: store.voiceJob(app.db, owner),
      }),
      before,
    );
    const Database = (await import("better-sqlite3")).default,
      reopened = new Database(
        join(process.env.WORDGROVE_DATA_DIR!, "wordgrove.sqlite"),
        { readonly: true },
      );
    assert.equal(
      store.voiceStatus(reopened, f.profile, f.message, "marin").state,
      "unknown",
    );
    assert.equal(store.voiceJob(reopened, owner).error, job.error);
    reopened.close();
  } finally {
    await server.close();
  }
});
