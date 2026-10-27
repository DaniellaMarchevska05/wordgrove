import {
  ImportAssessmentError,
  ImportFailure,
  type AssessmentCode,
} from "./import-errors";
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
export type AssessedWord = z.infer<typeof reviewWordSchema> & {
  reviewCode?: AssessmentCode;
};
export type ImportPreviewWord = WordInput & {
  reviewCode?: AssessmentCode;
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
        throw new ImportAssessmentError("UNCERTAIN_CONTENT");
    } else {
      if (
        suggested !== term ||
        (a.status === "unchanged" ? term !== original : term === original)
      )
        throw new ImportAssessmentError("SPELLING_CONFLICT");
      if (!w.translation) throw new ImportAssessmentError("MISSING_MEANING");
      if (!containsSurface(w.example, w.term))
        throw new ImportAssessmentError("MISSING_TARGET");
      if (!hasUsageContext(w.example, w.term))
        throw new ImportAssessmentError("MISSING_CONTEXT");
    }
  }
  return result;
}
// Only fully shaped, bounded rows can be prepared. This never reconstructs a
// missing source/assessment or recovers truncated/refused/malformed output.
export function prepareReviewedExtraction(value: unknown): {
  words: AssessedWord[];
  diagnostics: { row: number; code: AssessmentCode }[];
} {
  const shaped = reviewedExtractionSchema.safeParse(value);
  if (!shaped.success)
    throw new ImportFailure("IMPORT_RESPONSE_SCHEMA", "response");
  const diagnostics: { row: number; code: AssessmentCode }[] = [];
  const words = shaped.data.words.map((input, index): AssessedWord => {
    let row = input;
    if (
      row.spelling.status === "unchanged" &&
      row.spelling.suggestedTerm === null &&
      surface(row.term) === surface(row.spelling.originalTerm)
    ) {
      row = { ...row, spelling: { ...row.spelling, suggestedTerm: row.term } };
      diagnostics.push({ row: index + 1, code: "UNCHANGED_SUGGESTION_FILLED" });
    }
    try {
      return validateReviewedExtraction({ words: [row] }).words[0];
    } catch (error) {
      if (!(error instanceof ImportAssessmentError)) throw error;
      diagnostics.push({ row: index + 1, code: error.code });
      const reason =
        error.code === "UNCERTAIN_CONTENT"
          ? "The AI supplied details for an uncertain reading. Those guesses were removed; check the source and meaning manually."
          : error.code === "SPELLING_CONFLICT"
            ? "The AI spelling assessment was inconsistent. Check the source spelling and intended meaning manually."
            : "The AI meaning or example did not reliably match this source form. Check the word and meaning manually; the proposed example was removed.";
      return {
        ...validateReviewedExtraction({
          words: [
            {
              term: input.spelling.originalTerm,
              translation: "",
              example: "",
              part: "word",
              spelling: {
                originalTerm: input.spelling.originalTerm,
                suggestedTerm: null,
                status: "uncertain",
                reason,
              },
            },
          ],
        }).words[0],
        reviewCode: error.code,
      };
    }
  });
  return { words, diagnostics };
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
