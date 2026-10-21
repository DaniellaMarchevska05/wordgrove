import { usage } from "./db";
// Only operational metadata leaves the application; never content or thread IDs.
export async function recordUsage(
  operation: string,
  model: string,
  input: number,
  output: number,
  latency: number,
  success: boolean,
) {
  try {
    usage(operation, model, input, output, latency, success);
  } catch {
    /* Logging must not lose a paid result. */
  }
  if (
    !process.env.LANGFUSE_PUBLIC_KEY ||
    !process.env.LANGFUSE_SECRET_KEY ||
    !process.env.LANGFUSE_BASE_URL
  )
    return;
  try {
    const { startObservation } = await import("@langfuse/tracing");
    const end = Date.now();
    const span = startObservation(
      `wordgrove:${operation}`,
      {
        model,
        usageDetails: { input, output },
        metadata: { success },
      },
      { asType: "generation", startTime: new Date(end - latency) },
    );
    span.end(new Date(end));
  } catch {
    /* Optional telemetry must never break learning. */
  }
}
export async function metadataSpan(
  name: string,
  start: number,
  metadata: Record<string, string | number | boolean>,
) {
  if (
    !process.env.LANGFUSE_PUBLIC_KEY ||
    !process.env.LANGFUSE_SECRET_KEY ||
    !process.env.LANGFUSE_BASE_URL
  )
    return;
  try {
    const { startObservation } = await import("@langfuse/tracing");
    startObservation(
      `wordgrove:${name}`,
      { metadata },
      { startTime: new Date(start) },
    ).end();
  } catch {
    /* Metadata tracing is best effort. */
  }
}
