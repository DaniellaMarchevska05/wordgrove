import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import type { ReadableSpan, SpanExporter } from "@opentelemetry/sdk-trace-base";
process.env.WORDGROVE_DATA_DIR = mkdtempSync(
  join(tmpdir(), "wordgrove-tracing-"),
);
const { recordUsage, metadataSpan } = await import("../lib/observability");
const { db, usageList } = await import("../lib/db");
test("metadata-only generation timing/tokens, tool span, disabled tracing and exporter/database fail-open", async () => {
  delete process.env.LANGFUSE_PUBLIC_KEY;
  delete process.env.LANGFUSE_SECRET_KEY;
  await recordUsage("disabled", "test-model", 12, 5, 100, true);
  assert.equal(usageList().length, 1);
  const captured: ReadableSpan[] = [];
  let fail = false;
  const exporter: SpanExporter = {
    export(spans, callback) {
      captured.push(...spans);
      callback(
        fail
          ? { code: 1, error: new Error("Simulated unreachable exporter") }
          : { code: 0 },
      );
    },
    shutdown: async () => {},
  };
  const processor = new LangfuseSpanProcessor({
    exporter,
    exportMode: "immediate",
    mediaUploadEnabled: false,
    shouldExportSpan: ({ otelSpan }) => otelSpan.name.startsWith("wordgrove:"),
  });
  const sdk = new NodeSDK({
    spanProcessors: [processor],
    instrumentations: [],
  });
  sdk.start();
  process.env.LANGFUSE_PUBLIC_KEY = "test-public";
  process.env.LANGFUSE_SECRET_KEY = "test-secret";
  process.env.LANGFUSE_BASE_URL = "http://127.0.0.1:9";
  await recordUsage("extraction", "test-model", 123, 45, 250, true);
  await metadataSpan("tool:saved_vocabulary", Date.now() - 30, {
    callCount: 1,
  });
  await processor.forceFlush();
  const generation = captured.find((s) => s.name === "wordgrove:extraction")!;
  assert.ok(generation);
  assert.equal(
    generation.attributes["langfuse.observation.type"],
    "generation",
  );
  assert.equal(
    generation.attributes["langfuse.observation.model.name"],
    "test-model",
  );
  const attrs = JSON.stringify(generation.attributes);
  assert.match(attrs, /123/);
  assert.match(attrs, /45/);
  const duration = generation.duration[0] * 1000 + generation.duration[1] / 1e6;
  assert.ok(duration >= 245 && duration <= 300);
  assert.ok(captured.some((s) => s.name === "wordgrove:tool:saved_vocabulary"));
  for (const span of captured)
    for (const key of Object.keys(span.attributes))
      assert.ok(!/input$|output$|prompt|transcript|image|audio/.test(key), key);
  fail = true;
  await assert.doesNotReject(() =>
    recordUsage("offline", "test-model", 1, 1, 10, true),
  );
  db.close();
  await assert.doesNotReject(() =>
    recordUsage("db-offline", "test-model", 1, 1, 10, true),
  );
  await sdk.shutdown().catch(() => {});
});
