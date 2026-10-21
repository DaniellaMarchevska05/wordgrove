export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function guard(request: Request, mutation = false) {
  const host = request.headers.get("host") || "";
  if (!/^127\.0\.0\.1(?::\d{1,5})?$/.test(host))
    throw new HttpError(
      403,
      "Wordgrove accepts loopback requests only. Open http://127.0.0.1:3000.",
    );
  if (mutation && request.headers.get("origin") !== `http://${host}`) {
    throw new HttpError(403, "A matching local Origin header is required.");
  }
}
export async function boundedBody(request: Request, maxBytes: number) {
  const declared = request.headers.get("content-length");
  if (declared && Number(declared) > maxBytes)
    throw new HttpError(413, "Upload is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "Request body is required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, "Upload is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}
export async function jsonBody(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new HttpError(415, "Expected JSON.");
  try {
    return JSON.parse((await boundedBody(request, 64 * 1024)).toString("utf8"));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "Invalid JSON.");
  }
}
