import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { czAssessment } from "./fixtures/cz-assessment";
import {
  containsSurface,
  hasUsageContext,
  validateReviewedExtraction,
  plainImportPreview,
  savedWordFields,
  unresolvedPreview,
} from "../lib/import-review";
const reviewed = () => structuredClone(czAssessment);
test("assessed extraction requires consistent spelling metadata and preserves valid forms; uncertain means no invented data", () => {
  const words = validateReviewedExtraction({ words: reviewed() }).words;
  assert.equal(words[0].term, "čilý");
  assert.equal(words[2].term, "laskavá");
  assert.equal(words[3].term, "skvělá");
  assert.ok(unresolvedPreview(words[4]));
  assert.throws(() =>
    validateReviewedExtraction({ words: [savedWordFields(words[0])] }),
  );
  for (const change of [
    (w: (typeof words)[number]) => {
      w.spelling.status = "unchanged";
    },
    (w: (typeof words)[number]) => {
      w.spelling.suggestedTerm = "jiný";
    },
    (w: (typeof words)[number]) => {
      w.example = "Město je v létě velmi cílý.";
    },
    (w: (typeof words)[number]) => {
      w.example = "čilý!!!";
    },
  ]) {
    const w = reviewed()[0];
    change(w);
    assert.throws(() => validateReviewedExtraction({ words: [w] }));
  }
  for (const extra of [
    { translation: "invented" },
    { example: "An invented sentence." },
    { term: "guessed" },
    { spelling: { ...words[4].spelling, suggestedTerm: "guessed" } },
  ])
    assert.throws(() =>
      validateReviewedExtraction({ words: [{ ...words[4], ...extra }] }),
    );
  const manual = {
    ...words[4],
    translation: "my checked meaning",
    manuallyEdited: true,
  };
  assert.equal(unresolvedPreview(manual), false);
  assert.deepEqual(Object.keys(savedWordFields(words[0])).sort(), [
    "example",
    "part",
    "term",
    "translation",
  ]);
  assert.equal(
    plainImportPreview([savedWordFields(words[2])])[0].spelling,
    undefined,
  );
});
test("surface coverage preserves accents/boundaries and usage context supports scripts without spaces", () => {
  assert.equal(containsSurface("The party starts soon.", "art"), false);
  assert.equal(containsSurface("The artist paints.", "art"), false);
  assert.equal(containsSurface("I learn C++ at home.", "C++"), true);
  assert.equal(containsSurface("Nous aimons l’été en France.", "été"), true);
  assert.equal(containsSurface("On je čilý.", "cily"), false);
  assert.equal(containsSurface("On je čilý.", "čilý"), true);
  assert.equal(containsSurface("We look after plants.", "look after"), true);
  assert.equal(containsSurface("我喜欢学习中文。", "学习"), true);
  assert.equal(hasUsageContext("我喜欢学习中文。", "学习"), true);
  assert.equal(hasUsageContext("serendipity!!!", "serendipity"), false);
  assert.equal(
    hasUsageContext("serendipity serendipity", "serendipity"),
    false,
  );
  assert.equal(hasUsageContext("学习。", "学习"), false);
});
test("actual source-image bytes pass media validation into ONE bounded assessed provider stub; invalid/truncated metadata rejects", async () => {
  process.env.WORDGROVE_DATA_DIR = mkdtempSync(
    join(tmpdir(), "assessed-import-"),
  );
  process.env.OPENAI_API_KEY = "";
  process.env.LANGFUSE_PUBLIC_KEY = "";
  process.env.LANGFUSE_SECRET_KEY = "";
  const { extractWords } = await import("../lib/ai"),
    { validateMedia } = await import("../lib/media");
  const bytes = readFileSync("tests/fixtures/cz-source-words.jpg"),
    file = new File([bytes], "cz words.jpg", { type: "image/jpeg" }),
    media = await validateMedia(file);
  assert.equal(media.kind, "image");
  const original = globalThis.fetch;
  let calls = 0,
    bad = "";
  try {
    process.env.OPENAI_API_KEY = "stub-key";
    globalThis.fetch = async (_url, init) => {
      calls++;
      const req = JSON.parse(init!.body as string);
      assert.equal(req.max_completion_tokens ?? req.max_tokens, 2400);
      assert.match(
        req.messages[0].content,
        /Preserve valid gender, inflection/,
      );
      assert.match(req.messages[0].content, /assess|Assess/);
      assert.match(req.messages[0].content, /target is A1/);
      const image = req.messages[1].content.find(
        (x: { type: string }) => x.type === "image_url",
      ).image_url.url;
      assert.deepEqual(
        Buffer.from(image.split(",")[1], "base64"),
        media.buffer,
      );
      const words = reviewed();
      if (bad === "contradiction") words[0].spelling.status = "unchanged";
      const content = { words };
      const fn = req.tools?.[0]?.function.name;
      return Response.json({
        id: "stub-image",
        object: "chat.completion",
        model: req.model,
        choices: [
          {
            index: 0,
            finish_reason:
              bad === "truncated" ? "length" : fn ? "tool_calls" : "stop",
            message: fn
              ? {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "image-tool",
                      type: "function",
                      function: {
                        name: fn,
                        arguments: JSON.stringify(content),
                      },
                    },
                  ],
                }
              : { role: "assistant", content: JSON.stringify(content) },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 10 },
      });
    };
    const p = { learning: "Czech", native: "English" } as const,
      ctx = {
        profileId: "00000000-0000-4000-8000-000000000001",
        level: "A1",
        levelRevision: 1,
        contract: "level-examples-v1",
      } as const;
    const words = await extractWords("", p, media.buffer, undefined, ctx);
    assert.deepEqual(words, reviewed());
    assert.equal(calls, 1);
    bad = "contradiction";
    const mixed = await extractWords("", p, media.buffer, undefined, ctx);
    assert.equal(mixed[0].spelling.status, "uncertain");
    assert.equal(mixed[0].term, "cílý");
    assert.equal(mixed[0].translation, "");
    assert.equal(mixed[0].example, "");
    assert.deepEqual(mixed.slice(1), reviewed().slice(1));
    assert.equal(calls, 2);
    bad = "truncated";
    await assert.rejects(extractWords("", p, media.buffer, undefined, ctx));
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = original;
    process.env.OPENAI_API_KEY = "";
  }
});
