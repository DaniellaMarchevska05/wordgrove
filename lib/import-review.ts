import { z } from "zod";
import {
  extractionSchema,
  normalize,
  wordSchema,
  type WordInput,
} from "./validation";
export const spellingSchema = z
  .object({
    originalTerm: z.string().trim().min(1).max(100),
    suggestedTerm: z.string().trim().min(1).max(100).nullable(),
    status: z.enum(["unchanged", "corrected", "uncertain"]),
    reason: z.string().trim().min(1).max(240),
  })
  .strict();
const reviewWordSchema = z
  .object({
    term: z.string().trim().min(1).max(100),
    translation: z.string().trim().max(200),
    example: z.string().trim().max(400),
    part: z.string().trim().min(1).max(40),
    spelling: spellingSchema,
  })
  .strict();
export const reviewedExtractionSchema = z
  .object({ words: z.array(reviewWordSchema).min(1).max(20) })
  .strict();
export type AssessedWord = z.infer<typeof reviewWordSchema>;
export type ImportPreviewWord = WordInput & {
  spelling?: z.infer<typeof spellingSchema>;
  manuallyEdited?: boolean;
};
const surface = (s: string) => s.normalize("NFC").trim();
// Word segmentation supplies boundaries for scripts without spaces as well as
// Latin/Cyrillic. Never strip accents or accept a target as part of another word.
export function containsSurface(text: string, term: string) {
  const value = normalize(text),
    target = normalize(term);
  if (!target) return false;
  const segments = Array.from(
    new Intl.Segmenter(undefined, { granularity: "word" }).segment(value),
  ).filter((s) => s.isWordLike);
  const starts = new Set(segments.map((s) => s.index)),
    ends = new Set(segments.map((s) => s.index + s.segment.length));
  let offset = value.indexOf(target);
  while (offset >= 0) {
    const before = Array.from(value.slice(0, offset)).at(-1) ?? "";
    const after = Array.from(value.slice(offset + target.length))[0] ?? "";
    const wordCharacter = /[\p{L}\p{M}\p{N}]/u;
    // Literal punctuation (C++) and apostrophe/elision boundaries (l’été)
    // complement dictionary segmentation without allowing art inside party.
    if (
      (starts.has(offset) || !wordCharacter.test(before)) &&
      (ends.has(offset + target.length) || !wordCharacter.test(after))
    )
      return true;
    offset = value.indexOf(target, offset + 1);
  }
  return false;
}
// Minimal contextual content, not grammar/meaning certification. Counting
// Unicode letters/numbers outside target occurrences works without spaces.
export function hasUsageContext(text: string, term: string) {
  const value = normalize(text),
    target = normalize(term);
  if (!target || !containsSurface(text, term)) return false;
  const rest = value.split(target).join("");
  return (rest.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2;
}
export function validateReviewedExtraction(value: unknown) {
  const result = reviewedExtractionSchema.parse(value);
  for (const w of result.words) {
    const a = w.spelling,
      original = surface(a.originalTerm),
      term = surface(w.term),
      suggested = a.suggestedTerm === null ? null : surface(a.suggestedTerm);
    if (a.status === "uncertain") {
      if (
        term !== original ||
        suggested !== null ||
        w.translation !== "" ||
        w.example !== "" ||
        w.part !== "word"
      )
        throw new Error(
          "Uncertain source spelling must remain unresolved without an invented meaning or example.",
        );
    } else {
      if (
        suggested !== term ||
        (a.status === "unchanged" ? term !== original : term === original)
      )
        throw new Error("Contradictory source spelling assessment.");
      if (!w.translation || !w.example || !hasUsageContext(w.example, w.term))
        throw new Error(
          "The example must contain the final assessed surface form and a meaning is required.",
        );
    }
  }
  return result;
}
// Explicit trusted adapter for the free demo/manual path, not a live-AI bypass.
export function plainImportPreview(words: WordInput[]): ImportPreviewWord[] {
  return extractionSchema.parse({ words }).words;
}
export function savedWordFields(w: ImportPreviewWord): WordInput {
  return wordSchema.parse({
    term: w.term,
    translation: w.translation,
    example: w.example,
    part: w.part,
  });
}
export function unresolvedPreview(w: ImportPreviewWord) {
  return (
    !w.term.trim() ||
    !w.translation.trim() ||
    (w.spelling?.status === "uncertain" && !w.manuallyEdited)
  );
}
