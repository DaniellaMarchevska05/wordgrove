export async function setupTracing() {
  const globals = globalThis as unknown as {
    wordgroveTracingStarted?: boolean;
  };
  if (globals.wordgroveTracingStarted) return;
  try {
    const { NodeSDK } = await import("@opentelemetry/sdk-node");
    const { LangfuseSpanProcessor } = await import("@langfuse/otel");
    const sdk = new NodeSDK({
      spanProcessors: [
        new LangfuseSpanProcessor({
          mediaUploadEnabled: false,
          shouldExportSpan: ({ otelSpan }) =>
            otelSpan.name.startsWith("wordgrove:"),
        }),
      ],
      instrumentations: [],
    });
    sdk.start();
    globals.wordgroveTracingStarted = true;
    const close = () => {
      void sdk.shutdown().catch(() => {});
    };
    process.once("SIGTERM", close);
    process.once("SIGINT", close);
  } catch {
    /* Tracing is optional and fails open. */
  }
}
