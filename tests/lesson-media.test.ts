import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validatePdf } from "../lib/pdf";
process.env.WORDGROVE_DATA_DIR = mkdtempSync(join(tmpdir(), "lesson-audio-"));
process.env.OPENAI_API_KEY = "";
process.env.LANGFUSE_PUBLIC_KEY = "";
process.env.LANGFUSE_SECRET_KEY = "";
const { db, addWords, words, updateWord } = await import("../lib/db");
const { audioPrompt, coachRecording, coachingHistory, openAIPronunciation } =
  await import("../lib/audio-coaching");
const pair = { learning: "English", native: "Ukrainian" } as const;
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
function wav(seconds = 1) {
  const b = Buffer.alloc(44 + seconds * 16000);
  b.write("RIFF");
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(b.length - 44, 40);
  return new File([b], "voice.wav", { type: "audio/wav" });
}
test("real bounded PDF parser accepts text/scanned pages and rejects page bombs, encrypted, truncated, oversized and mismatched sources", async () => {
  const parsed = await validatePdf(pdf());
  assert.match(parsed.info.text, /nurture/);
  assert.equal(parsed.info.pages, 1);
  assert.equal((await validatePdf(pdf(1, ""))).info.scanned, true);
  for (const [index, source] of [
    pdf(11),
    pdf(1, "text", true),
    new File(["%PDF-1.4 broken"], "bad.pdf", { type: "application/pdf" }),
    new File(["not a pdf"], "fake.pdf", { type: "application/pdf" }),
    new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.pdf", {
      type: "application/pdf",
    }),
    pdf(1, "x".repeat(12500)),
  ].entries())
    await assert.rejects(
      () => validatePdf(source),
      `PDF rejection case ${index}`,
    );
});
test("paid audio consent/bounds/snapshot/exact retry/unknown outcome; text practice does not grant or borrow evidence", async () => {
  addWords(
    [
      {
        term: "nurture",
        translation: "плекати",
        example: "I nurture a small garden.",
        part: "verb",
      },
    ],
    "manual",
    pair,
  );
  const word = words()[0],
    prompt = audioPrompt(db, pair, word.id);
  let calls = 0;
  const provider = async () => {
    calls++;
    return {
      text: "Approximate coaching: try a clearer final sound.",
      requestId: "stub-request",
      input: 12,
      output: 8,
    };
  };
  await assert.rejects(
    () => coachRecording(db, pair, prompt.id, wav(), false, provider),
    /Confirm/,
  );
  await assert.rejects(
    () => coachRecording(db, pair, prompt.id, wav(31), true, provider),
    /30 seconds/,
  );
  await assert.rejects(
    () =>
      coachRecording(
        db,
        pair,
        prompt.id,
        new File([new Uint8Array(2 * 1024 * 1024 + 1)], "big.wav", {
          type: "audio/wav",
        }),
        true,
        provider,
      ),
    /2 MB/,
  );
  const result = await coachRecording(
    db,
    pair,
    prompt.id,
    wav(),
    true,
    provider,
  );
  assert.equal(result.state, "succeeded");
  assert.equal(
    (await coachRecording(db, pair, prompt.id, wav(), true, provider)).state,
    "succeeded",
  );
  assert.equal(calls, 1);
  await assert.rejects(
    () => coachRecording(db, pair, prompt.id, wav(2), true, provider),
    /Conflicting/,
  );
  assert.equal(
    db.prepare("SELECT * FROM lesson_skill_evidence").all().length,
    0,
  );
  assert.equal(db.prepare("SELECT * FROM recall_milestones").all().length, 0);
  const edited = audioPrompt(db, pair, word.id);
  updateWord(word.id, {
    term: "nurture",
    translation: "доглядати",
    example: word.example,
    part: word.part,
  });
  updateWord(word.id, {
    term: word.term,
    translation: word.translation,
    example: word.example,
    part: word.part,
  });
  await assert.rejects(
    () => coachRecording(db, pair, edited.id, wav(), true, provider),
    /edited or removed/,
  );
  const uncertain = audioPrompt(db, pair, word.id);
  await assert.rejects(
    () =>
      coachRecording(db, pair, uncertain.id, wav(), true, async () => {
        calls++;
        throw Error("stub unknown");
      }),
    /not confirmed/,
  );
  assert.equal(
    (await coachRecording(db, pair, uncertain.id, wav(), true, provider)).state,
    "unknown",
  );
  assert.equal(calls, 2);
  assert.equal(coachingHistory(db, pair).length, 2);
  const stored = JSON.stringify(db.prepare("SELECT * FROM paid_jobs").all());
  assert(!stored.includes("UklGR"));
  assert(!stored.includes("base64"));
});
test("audio provider request uses actual input_audio, configured model, bounded qualitative text; refuse/truncate rejected", async () => {
  const original = globalThis.fetch,
    oldKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "stub-key";
  const target = {
    ...pair,
    id: "word",
    generation: 0,
    term: "nurture",
    translation: "плекати",
    example: "",
    part: "verb",
  };
  let captured: Record<string, unknown> = {};
  try {
    globalThis.fetch = async (_url, init) => {
      captured = JSON.parse(init!.body as string);
      return new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "stop",
              message: { content: "Try a softer ending." },
            },
          ],
          usage: { prompt_tokens: 7, completion_tokens: 4 },
        }),
        { status: 200, headers: { "x-request-id": "stub" } },
      );
    };
    const input = {
      buffer: Buffer.from("validated-audio"),
      format: "wav" as const,
      target,
      prompt: "I nurture a small garden.",
    };
    const result = await openAIPronunciation(input);
    assert.equal(result.requestId, "stub");
    assert.equal(captured.model, "gpt-audio-1.5");
    assert.deepEqual(captured.modalities, ["text"]);
    assert.equal(captured.max_completion_tokens, 600);
    assert.match(JSON.stringify(captured), /input_audio/);
    assert(!JSON.stringify(captured).includes('score":'));
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            { finish_reason: "length", message: { content: "partial" } },
          ],
        }),
      );
    await assert.rejects(
      () => openAIPronunciation(input),
      /refused, truncated/,
    );
  } finally {
    globalThis.fetch = original;
    process.env.OPENAI_API_KEY = oldKey;
  }
});

test("reserved audio jobs revalidate meaning and expiry before their first dispatch", async () => {
  const store = await import("../lib/lesson-store");
  const word = words()[0],
    now = Date.now(),
    prompt = audioPrompt(db, pair, word.id, now);
  const target = JSON.parse(
    (
      db
        .prepare("SELECT target FROM audio_prompts WHERE id=?")
        .get(prompt.id) as { target: string }
    ).target,
  );
  const file = wav(),
    digest = store.payloadDigest(
      JSON.stringify({
        promptId: prompt.id,
        audio: store.payloadDigest(Buffer.from(await file.arrayBuffer())),
        consent: true,
      }),
    );
  const job = store.reservePaidJob(
    db,
    prompt.id,
    "audio",
    "1",
    digest,
    pair,
    [target],
    now,
  );
  let calls = 0;
  const provider = async () => {
    calls++;
    return { text: "stub", requestId: null, input: 0, output: 0 };
  };
  await assert.rejects(
    () =>
      coachRecording(db, pair, prompt.id, wav(), true, provider, now + 3600001),
    /expired/,
  );
  updateWord(word.id, {
    term: word.term,
    translation: word.translation + " changed",
    example: word.example,
    part: word.part,
  });
  await assert.rejects(
    () => coachRecording(db, pair, prompt.id, wav(), true, provider, now),
    /edited or removed/,
  );
  assert.equal(calls, 0);
  assert.equal(
    (
      db.prepare("SELECT state FROM paid_jobs WHERE id=?").get(job.id) as {
        state: string;
      }
    ).state,
    "reserved",
  );
});

test("a reserved audio job cannot spend after deletion before dispatch", async () => {
  const store = await import("../lib/lesson-store");
  const { deleteWord } = await import("../lib/db");
  const word = words()[0],
    prompt = audioPrompt(db, pair, word.id),
    target = JSON.parse(
      (
        db
          .prepare("SELECT target FROM audio_prompts WHERE id=?")
          .get(prompt.id) as { target: string }
      ).target,
    );
  const file = wav(),
    digest = store.payloadDigest(
      JSON.stringify({
        promptId: prompt.id,
        audio: store.payloadDigest(Buffer.from(await file.arrayBuffer())),
        consent: true,
      }),
    );
  const job = store.reservePaidJob(db, prompt.id, "audio", "1", digest, pair, [
    target,
  ]);
  deleteWord(word.id);
  let calls = 0;
  await assert.rejects(
    () =>
      coachRecording(db, pair, prompt.id, wav(), true, async () => {
        calls++;
        return { text: "unused", requestId: null, input: 0, output: 0 };
      }),
    /edited or removed/,
  );
  assert.throws(() => store.dispatchPaidJob(db, job.id), /edited or removed/);
  assert.equal(calls, 0);
  assert.equal(
    (
      db.prepare("SELECT state FROM paid_jobs WHERE id=?").get(job.id) as {
        state: string;
      }
    ).state,
    "reserved",
  );
});
