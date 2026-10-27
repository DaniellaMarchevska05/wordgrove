import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { czAssessment } from "./fixtures/cz-assessment";
import {
  prepareReviewedExtraction,
  validateReviewedExtraction,
  savedWordFields,
} from "../lib/import-review";
import {
  classifyImportError,
  ImportFailure,
  reportImportDiagnostic,
  type ImportFailureCode,
} from "../lib/import-errors";
test("bounded preparation canonicalizes only identical unchanged/null; inconsistent rows quarantine without altering valid siblings", () => {
  const same = {
    ...czAssessment[2],
    spelling: { ...czAssessment[2].spelling, suggestedTerm: null },
  };
  const conflict = { ...czAssessment[0], example: "Je velmi cílý." };
  const guessed = {
    ...czAssessment[4],
    translation: "guessed meaning",
    example: "An invented example.",
  };
  const result = prepareReviewedExtraction({
    words: [czAssessment[3], same, conflict, guessed],
  });
  assert.deepEqual(result.words[0], czAssessment[3]);
  assert.equal(result.words[1].spelling.suggestedTerm, "laskavá");
  assert.equal(result.words[1].example, same.example);
  assert.deepEqual(result.diagnostics, [
    { row: 2, code: "UNCHANGED_SUGGESTION_FILLED" },
    { row: 3, code: "MISSING_TARGET" },
    { row: 4, code: "UNCERTAIN_CONTENT" },
  ]);
  for (const i of [2, 3]) {
    const w = result.words[i];
    assert.equal(
      w.term,
      i === 2 ? conflict.spelling.originalTerm : guessed.spelling.originalTerm,
    );
    assert.equal(w.translation, "");
    assert.equal(w.example, "");
    assert.equal(w.part, "word");
    assert.equal(w.spelling.status, "uncertain");
    assert.equal(w.spelling.suggestedTerm, null);
    assert.deepEqual(
      Object.keys(
        savedWordFields({ ...w, translation: "explicit manual meaning" }),
      ).sort(),
      ["example", "part", "term", "translation"],
    );
  }
  assert.throws(() => validateReviewedExtraction({ words: [same] }));
  assert.throws(() => validateReviewedExtraction({ words: [conflict] }));
  for (const malformed of [
    null,
    { words: [{ term: "laskavá" }] },
    { words: [] },
    { words: [{ ...same, spelling: { ...same.spelling, originalTerm: "" } }] },
  ])
    assert.throws(
      () => prepareReviewedExtraction(malformed),
      (e) => e instanceof ImportFailure && e.code === "IMPORT_RESPONSE_SCHEMA",
    );
});
test("error classification and logs select only fixed metadata, never provider messages/issues/values", () => {
  const cases: [object, ImportFailureCode][] = [
    [{ status: 401, message: "private-text" }, "IMPORT_AUTH"],
    [{ status: 403 }, "IMPORT_ACCESS"],
    [{ status: 429, code: "insufficient_quota" }, "IMPORT_BILLING"],
    [{ status: 429, code: "credit_balance_exhausted" }, "IMPORT_BILLING"],
    [{ status: 429, code: "rate_limit_exceeded" }, "IMPORT_RATE_LIMIT"],
    [{ name: "APIConnectionTimeoutError" }, "IMPORT_TIMEOUT"],
    [{ name: "TimeoutError" }, "IMPORT_TIMEOUT"],
    [{ status: 400, code: "invalid_json_schema" }, "IMPORT_PROVIDER_SCHEMA"],
    [{ status: 404, code: "model_not_found" }, "IMPORT_MODEL"],
    [{ status: 500 }, "IMPORT_PROVIDER_UNAVAILABLE"],
    [
      {
        name: "$ZodError",
        issues: [{ path: ["PRIVATE"], message: "PRIVATE" }],
      },
      "IMPORT_RESPONSE_SCHEMA",
    ],
    [{ name: "OutputParserException" }, "IMPORT_RESPONSE_SCHEMA"],
    [{ name: "LengthFinishReasonError" }, "IMPORT_RESPONSE_TRUNCATED"],
    [{ name: "ContentFilterFinishReasonError" }, "IMPORT_RESPONSE_REFUSED"],
  ];
  const old = console.warn,
    logs: unknown[][] = [];
  console.warn = (...args: unknown[]) => {
    logs.push(args);
  };
  try {
    for (const [error, code] of cases) {
      const result = classifyImportError({
        ...error,
        message: "PRIVATE",
        headers: { authorization: "SECRET" },
        response: "PRIVATE",
      });
      assert.equal(result.code, code);
      assert.doesNotMatch(result.message, /PRIVATE|SECRET/);
      reportImportDiagnostic(result.stage, result.code);
    }
    reportImportDiagnostic("assessment", "SPELLING_CONFLICT", 1);
    reportImportDiagnostic("response", "constructor" as ImportFailureCode);
    assert.equal(logs.length, cases.length + 1);
    assert.doesNotMatch(
      JSON.stringify(logs),
      /PRIVATE|SECRET|authorization|issues/,
    );
  } finally {
    console.warn = old;
  }
});
test("actual SDK and route separate native shape/null parse, provider and response failures; mixed assessments need one call and no writes", async () => {
  process.env.WORDGROVE_DATA_DIR = mkdtempSync(
    join(tmpdir(), "import-diagnostics-"),
  );
  process.env.OPENAI_API_KEY = "";
  process.env.LANGFUSE_PUBLIC_KEY = "";
  process.env.LANGFUSE_SECRET_KEY = "";
  const app = await import("../lib/db"),
    route = await import("../app/api/[...path]/route");
  app.setPreferences({ learning: "Czech", native: "English" });
  const profile = (await import("../lib/profiles")).currentProfile(app.db),
    before = app.words();
  const originalFetch = globalThis.fetch,
    originalWarn = console.warn;
  const logs: unknown[][] = [];
  console.warn = (...args: unknown[]) => {
    logs.push(args);
  };
  let fixture = "mixed",
    calls = 0;
  const headers = {
    Host: "127.0.0.1:4200",
    Origin: "http://127.0.0.1:4200",
    "X-Wordgrove-Profile": profile.id,
  };
  const send = () => {
    const body = new FormData();
    body.append(
      "file",
      new File(
        [readFileSync("tests/fixtures/cz-source-words.jpg")],
        "words.jpg",
        { type: "image/jpeg" },
      ),
    );
    return route.POST(
      new Request("http://127.0.0.1:4200/api/extract", {
        method: "POST",
        headers,
        body,
      }),
    );
  };
  try {
    process.env.OPENAI_API_KEY = "stub-key";
    globalThis.fetch = async (_url, init) => {
      calls++;
      const req = JSON.parse(init!.body as string);
      assert.equal(req.max_completion_tokens ?? req.max_tokens, 2400);
      const code =
        fixture === "billing"
          ? "insufficient_quota"
          : fixture === "request-schema"
            ? "invalid_json_schema"
            : fixture === "auth"
              ? "invalid_api_key"
              : "rate_limit_exceeded";
      const status =
        fixture === "auth"
          ? 401
          : fixture === "billing" || fixture === "rate"
            ? 429
            : fixture === "request-schema"
              ? 400
              : fixture === "unavailable"
                ? 503
                : 200;
      if (status !== 200)
        return Response.json(
          {
            error: {
              code,
              message: "PRIVATE-RESPONSE SECRET-KEY",
              type: "private-type",
            },
          },
          { status },
        );
      const words = structuredClone(czAssessment.slice(0, 4));
      words[2].spelling.suggestedTerm = null;
      words[0].example = "Je velmi cílý.";
      let value: unknown = { words };
      if (fixture === "missing" || fixture === "nullparse")
        value = {
          words: [
            {
              term: "laskavá",
              translation: "kind",
              example: "Moje sestra je laskavá.",
              part: "adjective",
            },
          ],
        };
      const content =
          fixture === "malformed" ? "{unclosed" : JSON.stringify(value),
        name = req.tools?.[0]?.function.name;
      if (fixture === "nullparse") assert.ok(name);
      else assert.equal(req.response_format?.type, "json_schema");
      return Response.json({
        id: "PRIVATE-REQUEST-ID",
        object: "chat.completion",
        model: req.model,
        choices: [
          {
            index: 0,
            finish_reason:
              fixture === "truncated"
                ? "length"
                : fixture === "filtered"
                  ? "content_filter"
                  : "stop",
            message:
              fixture === "refused"
                ? {
                    role: "assistant",
                    content: null,
                    refusal: "PRIVATE-REFUSAL",
                  }
                : name
                  ? {
                      role: "assistant",
                      content: null,
                      tool_calls: [
                        {
                          id: "stub-tool",
                          type: "function",
                          function: { name, arguments: content },
                        },
                      ],
                    }
                  : { role: "assistant", content },
          },
        ],
        usage: { prompt_tokens: 1476, completion_tokens: 515 },
      });
    };
    const success = await send();
    assert.equal(success.status, 200);
    const data = await success.json();
    assert.equal(calls, 1);
    assert.equal(data.words[0].term, "cílý");
    assert.equal(data.words[0].spelling.status, "uncertain");
    assert.equal(data.words[0].translation, "");
    assert.equal(data.words[2].spelling.suggestedTerm, "laskavá");
    assert.equal(data.words[3].term, "skvělá");
    assert.deepEqual(app.words(), before);
    for (const [kind, code] of [
      ["missing", "IMPORT_RESPONSE_SCHEMA"],
      ["malformed", "IMPORT_RESPONSE_SCHEMA"],
      ["refused", "IMPORT_RESPONSE_UNUSABLE"],
      ["filtered", "IMPORT_RESPONSE_REFUSED"],
      ["truncated", "IMPORT_RESPONSE_TRUNCATED"],
      ["auth", "IMPORT_AUTH"],
      ["billing", "IMPORT_BILLING"],
      ["rate", "IMPORT_RATE_LIMIT"],
      ["request-schema", "IMPORT_PROVIDER_SCHEMA"],
      ["unavailable", "IMPORT_PROVIDER_UNAVAILABLE"],
      ["nullparse", "IMPORT_RESPONSE_UNUSABLE"],
    ]) {
      fixture = kind;
      process.env.OPENAI_MODEL =
        kind === "nullparse" ? "gpt-3.5-turbo" : "gpt-4.1-mini";
      const previous: number = calls;
      const response = await send(),
        body = await response.json();
      assert.equal(body.code, code, kind);
      assert.ok(["provider", "response"].includes(body.stage));
      assert.notEqual(response.status, 400);
      assert.equal(calls, previous + 1, kind + " must never retry");
      assert.doesNotMatch(JSON.stringify(body), /PRIVATE|SECRET/);
    }
    assert.deepEqual(app.words(), before);
    assert.doesNotMatch(JSON.stringify(logs), /PRIVATE|SECRET|stub-key|issues/);
    const badInput = await route.POST(
      new Request("http://127.0.0.1:4200/api/extract", {
        method: "POST",
        headers,
        body: new FormData(),
      }),
    );
    assert.equal(badInput.status, 400);
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
    process.env.OPENAI_API_KEY = "";
    delete process.env.OPENAI_MODEL;
  }
});
