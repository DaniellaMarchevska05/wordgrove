export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { initializeRealtimeCalls } = await import("./lib/realtime-calls");
    await initializeRealtimeCalls();
  }
  if (
    process.env.NEXT_RUNTIME !== "nodejs" ||
    !process.env.LANGFUSE_PUBLIC_KEY ||
    !process.env.LANGFUSE_SECRET_KEY ||
    !process.env.LANGFUSE_BASE_URL
  )
    return;
  const { setupTracing } = await import("./lib/tracing-server");
  await setupTracing();
}
