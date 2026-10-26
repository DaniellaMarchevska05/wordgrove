import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
test("saved-word spelling advisory is terminal with unchanged paid identity; historical literal/apostrophe results still Apply", async (t) => {
  process.env.WORDGROVE_DATA_DIR = mkdtempSync(
    join(tmpdir(), "spelling-preview-"),
  );
  process.env.OPENAI_API_KEY = "";
  process.env.LANGFUSE_PUBLIC_KEY = "";
  process.env.LANGFUSE_SECRET_KEY = "";
  const app = await import("../lib/db"),
    examples = await import("../lib/word-examples"),
    store = await import("../lib/lesson-store"),
    levels = await import("../lib/level-store"),
    routes = await import("../app/api/[...path]/route");
  app.setPreferences({ learning: "Czech", native: "English" });
  const p = app.preferences();
  app.addWords(
    [{ term: "cílý", translation: "lively", example: "", part: "adjective" }],
    "manual",
    p,
  );
  const word = app.words()[0],
    context = levels.captureLevel(app.db, p),
    requestId = randomUUID(),
    owner = examples.reserveExample(app.db, requestId, word.id, p, context),
    target = JSON.parse(owner.target);
  // Simulate a genuine previously reserved owner/job using its unchanged v1 digest.
  const digest = store.payloadDigest(
    JSON.stringify({
      contract: "saved-example-v1",
      target,
      context,
      maxTokens: 350,
    }),
  );
  const job = store.reservePaidJob(
    app.db,
    owner.id,
    "word-example",
    "1",
    digest,
    p,
    [target],
  );
  const baseline = app.db.prepare("SELECT * FROM words").all(),
    xp = app.progress().xp;
  let calls = 0;
  const original = globalThis.fetch;
  const advisory = {
    status: "needs_review" as const,
    example: "",
    targetForm: "",
    suggestedTerm: "čilý",
    reason:
      "The saved spelling may be incorrect. Review čilý for the intended lively sense.",
  };
  try {
    process.env.OPENAI_API_KEY = "stub-key";
    globalThis.fetch = async (_url, init) => {
      calls++;
      const req = JSON.parse(init!.body as string);
      assert.equal(req.max_completion_tokens ?? req.max_tokens, 350);
      assert.match(req.messages[0].content, /never force|Never force/);
      assert.match(req.messages[0].content, /needs_review/);
      const name = req.tools?.[0]?.function.name;
      return Response.json({
        id: "spelling-stub",
        object: "chat.completion",
        model: req.model,
        choices: [
          {
            index: 0,
            finish_reason: name ? "tool_calls" : "stop",
            message: name
              ? {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "review-tool",
                      type: "function",
                      function: { name, arguments: JSON.stringify(advisory) },
                    },
                  ],
                }
              : { role: "assistant", content: JSON.stringify(advisory) },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 10 },
      });
    };
    const result = await examples.generateExample(
      app.db,
      requestId,
      word.id,
      p,
      true,
      context,
    );
    assert.equal(result.state, "succeeded");
    assert.deepEqual(result.result, advisory);
    assert.equal(calls, 1);
    levels.setProfileLevel(app.db, context.profileId, "A2", 0);
    await examples.generateExample(
      app.db,
      requestId,
      word.id,
      p,
      true,
      levels.captureLevel(app.db, p),
    );
    assert.equal(calls, 1);
    assert.deepEqual(
      examples.readExample(app.db, requestId, p)!.result,
      advisory,
    );
    const current = app.db
      .prepare("SELECT * FROM paid_jobs WHERE id=?")
      .get(job.id) as { revision: string; payload_digest: string };
    assert.equal(current.revision, "1");
    assert.equal(current.payload_digest, digest);
    const response = await routes.POST(
      new Request("http://127.0.0.1:4100/api/word-example-apply", {
        method: "POST",
        headers: {
          Host: "127.0.0.1:4100",
          Origin: "http://127.0.0.1:4100",
          "Content-Type": "application/json",
          "X-Wordgrove-Profile": context.profileId,
        },
        body: JSON.stringify({ previewId: owner.id }),
      }),
    );
    assert.equal(response.status, 409);
    assert.deepEqual(app.db.prepare("SELECT * FROM words").all(), baseline);
    assert.equal(app.progress().xp, xp);
    assert.throws(() =>
      examples.validateExampleOutcome(
        { ...advisory, example: "On je čilý." },
        target,
      ),
    );
    assert.throws(() =>
      examples.validateExampleOutcome(
        { ...advisory, suggestedTerm: target.term },
        target,
      ),
    );
    assert.throws(() =>
      examples.validateExample(
        { example: "serendipity", targetForm: "serendipity" },
        { ...target, term: "serendipity" },
      ),
    );
  } finally {
    globalThis.fetch = original;
    process.env.OPENAI_API_KEY = "";
  }
  for (const [term, example] of [
    ["C++", "I learn C++ at home."],
    ["été", "Nous aimons l’été en France."],
  ])
    await t.test(
      `historical ${term} result remains byte-compatible and applicable`,
      () => {
        app.addWords(
          [{ term, translation: "old meaning", example: "", part: "word" }],
          "manual",
          p,
        );
        const w = app.words().find((w) => w.term === term)!,
          request = randomUUID(),
          context = levels.captureLevel(app.db, p),
          owner = examples.reserveExample(app.db, request, w.id, p, context),
          target = JSON.parse(owner.target);
        const digest = store.payloadDigest(
          JSON.stringify({
            contract: "saved-example-v1",
            target,
            context,
            maxTokens: 350,
          }),
        );
        const job = store.reservePaidJob(
          app.db,
          owner.id,
          "word-example",
          "1",
          digest,
          p,
          [target],
        );
        store.dispatchPaidJob(app.db, job.id);
        const old = { example, targetForm: term };
        store.finishPaidJob(app.db, job.id, old, "old-request", () => {});
        assert.deepEqual(examples.readExample(app.db, request, p)!.result, old);
        const receipt = examples.applyExample(app.db, owner.id, p) as {
          word: { term: string; example: string };
        };
        assert.equal(receipt.word.term, term);
        assert.equal(receipt.word.example, example);
        assert.equal(
          (
            app.db
              .prepare("SELECT payload_digest FROM paid_jobs WHERE id=?")
              .get(job.id) as { payload_digest: string }
          ).payload_digest,
          digest,
        );
        assert.deepEqual(examples.readExample(app.db, request, p)!.result, old);
      },
    );
});
