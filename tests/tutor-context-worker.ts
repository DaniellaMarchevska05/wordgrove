import assert from "node:assert/strict";
process.env.WORDGROVE_DATA_DIR = process.argv[2];
process.env.OPENAI_API_KEY = "";
process.env.LANGFUSE_PUBLIC_KEY = "";
process.env.LANGFUSE_SECRET_KEY = "";
await import("../lib/tutor");
const saver = (
  globalThis as unknown as {
    wordgroveSaver: { getTuple: (config: unknown) => Promise<unknown> };
  }
).wordgroveSaver;
const checkpoint = JSON.stringify(
  await saver.getTuple({ configurable: { thread_id: process.argv[3] } }),
);
assert.match(checkpoint, /wordgrove_vocabulary/);
assert.match(checkpoint, /Garden words/);
assert.match(checkpoint, /harvest/);
assert.match(checkpoint, /orchard/);
console.log("checkpoint-preserved");
