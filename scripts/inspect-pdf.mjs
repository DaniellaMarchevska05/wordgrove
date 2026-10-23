// Isolated parser: no rendering, attachment access, URL loading or document scripting.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
const chunks = [];
let size = 0;
for await (const chunk of process.stdin) {
  size += chunk.length;
  if (size > 5 * 1024 * 1024) process.exit(2);
  chunks.push(chunk);
}
let task;
try {
  const bytes = Buffer.concat(chunks);
  if (
    bytes.toString("ascii", 0, 5) !== "%PDF-" ||
    !bytes.subarray(-1024).toString("ascii").includes("%%EOF")
  )
    throw Error("invalid");
  task = getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
    stopAtErrors: true,
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    useWorkerFetch: false,
    maxImageSize: 16000000,
    enableXfa: false,
  });
  task.onPassword = () => {
    task.destroy();
  };
  const doc = await task.promise;
  if (doc.numPages < 1 || doc.numPages > 10) throw Error("pages");
  if ((await doc.getPermissions()) !== null) throw Error("encrypted");
  let text = "",
    glyphs = 0;
  const countGlyphs = (value) => {
    if (Array.isArray(value)) {
      for (const item of value) countGlyphs(item);
    } else if (value && typeof value === "object") {
      if (typeof value.unicode === "string") glyphs += value.unicode.length;
      else for (const item of Object.values(value)) countGlyphs(item);
    }
  };
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const [x0, y0, x1, y1] = page.view;
    if (Math.abs(x1 - x0) > 2000 || Math.abs(y1 - y0) > 2000)
      throw Error("dimensions");
    const operators = await page.getOperatorList();
    if (operators.fnArray.length > 100000) throw Error("operators");
    countGlyphs(operators.argsArray);
    if (glyphs > 12000) throw Error("text");
    const content = await page.getTextContent({ disableNormalization: true });
    for (const item of content.items)
      if ("str" in item) {
        text += item.str + " ";
        if (text.length > 12000) throw Error("text");
      }
    text += "\n";
    page.cleanup();
  }
  process.stdout.write(
    JSON.stringify({
      pages: doc.numPages,
      text: text.trim(),
      scanned: !text.trim(),
    }),
  );
} catch {
  process.exitCode = 2;
} finally {
  await task?.destroy();
}
