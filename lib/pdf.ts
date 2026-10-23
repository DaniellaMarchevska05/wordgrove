import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { HttpError } from "./security";
export type PdfInfo = { pages: number; text: string; scanned: boolean };
export async function validatePdf(
  file: File,
): Promise<{ buffer: Buffer; info: PdfInfo }> {
  if (
    file.type !== "application/pdf" ||
    !file.size ||
    file.size > 5 * 1024 * 1024
  )
    throw new HttpError(400, "Use one PDF up to 5 MB.");
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.toString("ascii", 0, 5) !== "%PDF-")
    throw new HttpError(400, "PDF type does not match its contents.");
  const info = await new Promise<PdfInfo>((resolveResult, reject) => {
    const child = spawn(
      process.execPath,
      [
        "--max-old-space-size=192",
        resolve(
          /* turbopackIgnore: true */ process.cwd(),
          "scripts/inspect-pdf.mjs",
        ),
      ],
      {
        stdio: ["pipe", "pipe", "ignore"],
        env: { PATH: process.env.PATH, NODE_ENV: process.env.NODE_ENV },
      },
    );
    let output = "";
    let settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill("SIGKILL");
      reject(
        new HttpError(
          400,
          "PDF could not be safely read. Use an unencrypted, valid PDF with at most 10 pages and 12,000 text characters.",
        ),
      );
    };
    const timer = setTimeout(fail, 6000);
    child.stdout.on("data", (data) => {
      output += data.toString();
      if (output.length > 65000) fail();
    });
    child.on("error", fail);
    child.stdin.on("error", () => {});
    child.on("close", (code) => {
      if (settled) return;
      if (code !== 0) return fail();
      try {
        const parsed = JSON.parse(output);
        if (
          !Number.isInteger(parsed.pages) ||
          parsed.pages < 1 ||
          parsed.pages > 10 ||
          typeof parsed.text !== "string" ||
          parsed.text.length > 12000 ||
          typeof parsed.scanned !== "boolean"
        )
          return fail();
        settled = true;
        clearTimeout(timer);
        resolveResult(parsed);
      } catch {
        fail();
      }
    });
    child.stdin.end(buffer);
  });
  return { buffer, info };
}
