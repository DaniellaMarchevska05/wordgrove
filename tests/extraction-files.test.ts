import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { czAssessment } from "./fixtures/cz-assessment";
function pdf(pages = 1, text = "nurture a small garden", encrypted = false) {
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R >>`,
    `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${4 + i} 0 R`).join(" ")}] >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`,
    ...Array.from(
      { length: pages },
      () =>
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 3 0 R >> >> /Contents ${4 + pages} 0 R >>`,
    ),
  ];
  const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
  objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  let value = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((o, i) => {
    offsets.push(value.length);
    value += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const start = value.length;
  value +=
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets
      .slice(1)
      .map((n) => String(n).padStart(10, "0") + " 00000 n \n")
      .join("") +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${encrypted ? "/Encrypt << /Filter /Standard /V 1 /R 2 /O (bad) /U (bad) /P -4 >>" : ""} >>\nstartxref\n${start}\n%%EOF`;
  return new File([value], "sample.pdf", { type: "application/pdf" });
}

test("vocabulary extraction rejects retired bodies/audio/spoofs/extra fields without work; validated image/PDF preserve frozen profile and level", async () => {
  process.env.WORDGROVE_DATA_DIR = mkdtempSync(
    join(tmpdir(), "extract-files-"),
  );
  process.env.OPENAI_API_KEY = "";
  process.env.LANGFUSE_PUBLIC_KEY = process.env.LANGFUSE_SECRET_KEY = "";
  const app = await import("../lib/db"),
    route = await import("../app/api/[...path]/route"),
    profiles = await import("../lib/profiles");
  app.setPreferences({ learning: "Czech", native: "English" });
  const profile = profiles.currentProfile(app.db);
  const headers = {
    Host: "127.0.0.1:4500",
    Origin: "http://127.0.0.1:4500",
    "X-Wordgrove-Profile": profile.id,
  };
  const original = globalThis.fetch;
  let calls = 0,
    prompt = "";
  const snapshot = () =>
    JSON.stringify([
      app.words(),
      app.db.prepare("SELECT * FROM paid_jobs").all(),
      app.db.prepare("SELECT * FROM events").all(),
    ]);
  const before = snapshot();
  const send = (body: BodyInit, extra = {}) =>
    route.POST(
      new Request("http://127.0.0.1:4500/api/extract", {
        method: "POST",
        headers: { ...headers, ...extra },
        body,
      }),
    );
  const form = (file: File) => {
    const f = new FormData();
    f.append("file", file);
    return f;
  };
  try {
    globalThis.fetch = async (_url, init) => {
      calls++;
      const body = JSON.parse(String(init!.body));
      prompt = String(body.messages[0].content);
      const name = body.tools?.[0]?.function.name;
      return Response.json({
        id: "stub",
        object: "chat.completion",
        model: body.model,
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: name
              ? {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "t",
                      type: "function",
                      function: {
                        name,
                        arguments: JSON.stringify({ words: [czAssessment[2]] }),
                      },
                    },
                  ],
                }
              : {
                  role: "assistant",
                  content: JSON.stringify({ words: [czAssessment[2]] }),
                },
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 100 },
      });
    };
    process.env.OPENAI_API_KEY = "test-stub";
    for (const body of [
      { text: "word", mode: "live" },
      { text: "word", mode: "demo" },
      {},
    ])
      assert.equal(
        (
          await send(JSON.stringify(body), {
            "Content-Type": "application/json",
          })
        ).status,
        415,
      );
    assert.equal(
      (await send("word", { "Content-Type": "text/plain" })).status,
      415,
    );
    for (const type of [
      "audio/wav",
      "audio/mpeg",
      "image/png",
      "application/pdf",
    ]) {
      const wav = Buffer.alloc(64);
      wav.write("RIFF");
      wav.write("WAVE", 8);
      assert.equal(
        (await send(form(new File([wav], "spoof", { type })))).status,
        400,
      );
    }
    const image = () =>
      new File(
        [readFileSync("tests/fixtures/cz-source-words.jpg")],
        "words.jpg",
        { type: "image/jpeg" },
      );
    const extra = form(image());
    extra.append("mode", "live");
    assert.equal((await send(extra)).status, 400);
    const two = form(image());
    two.append("file", image());
    assert.equal((await send(two)).status, 400);
    assert.equal(calls, 0);
    assert.equal(snapshot(), before);
    for (const file of [image(), pdf(), pdf(1, "")]) {
      const previous: number = calls;
      assert.equal((await send(form(file))).status, 200);
      assert.equal(calls, previous + 1);
    }
    // Pause the actual multipart request body after ownership and level capture.
    app.db
      .prepare(
        "UPDATE learning_profiles SET level='A1', level_revision=1 WHERE id=?",
      )
      .run(profile.id);
    const request = new Request("http://127.0.0.1:4500/api/extract", {
      method: "POST",
      headers,
      body: form(image()),
    });
    const bytes = new Uint8Array(await request.arrayBuffer());
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>((r) => (release = r)),
      ready = new Promise<void>((r) => (started = r));
    const stream = new ReadableStream({
      async pull(controller) {
        started();
        await gate;
        controller.enqueue(bytes);
        controller.close();
      },
    });
    const pending = route.POST(
      new Request(request.url, {
        method: "POST",
        headers: request.headers,
        body: stream,
        duplex: "half",
      } as RequestInit & { duplex: "half" }),
    );
    await ready;
    app.db
      .prepare(
        "UPDATE learning_profiles SET level='C1', level_revision=2 WHERE id=?",
      )
      .run(profile.id);
    release();
    assert.equal((await pending).status, 200);
    assert.match(prompt, /A1/);
    assert.doesNotMatch(prompt, /C1/);
    assert.equal(snapshot(), before);
  } finally {
    globalThis.fetch = original;
    process.env.OPENAI_API_KEY = "";
  }
});
