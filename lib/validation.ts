import { HttpError } from "./security";
import { z } from "zod";
export const languages = [
  "English",
  "Ukrainian",
  "Spanish",
  "French",
  "German",
  "Polish",
] as const;
export const preferencesSchema = z
  .object({ learning: z.enum(languages), native: z.enum(languages) })
  .refine(
    (v) => v.learning !== v.native,
    "Choose different learning and native languages.",
  );
export const wordSchema = z.object({
  term: z.string().trim().min(1).max(100),
  translation: z.string().trim().min(1).max(200),
  example: z.string().trim().max(400).default(""),
  part: z.string().trim().max(40).default("word"),
});
const extractionWordSchema = wordSchema
  .extend({
    example: z.string().trim().max(400),
    part: z.string().trim().min(1).max(40),
  })
  .strict();
export const extractionSchema = z
  .object({ words: z.array(extractionWordSchema).min(1).max(20) })
  .strict();
export type WordInput = z.infer<typeof wordSchema>;
export type Preferences = z.infer<typeof preferencesSchema>;
export const normalize = (v: string) =>
  v.normalize("NFKC").trim().toLocaleLowerCase().replace(/\s+/g, " ");
export const answerKey = (v: string) => normalize(v).replace(/[.,!?;:]+$/g, "");
export const ratingSchema = z.enum(["Again", "Hard", "Good", "Easy"]);
export type Rating = z.infer<typeof ratingSchema>;
export function schedule(
  interval: number,
  ease: number,
  rating: Rating,
  now: number,
) {
  const day = 86_400_000;
  const next =
    rating === "Again"
      ? 10 / 1440
      : rating === "Hard"
        ? Math.max(1, interval * 1.2)
        : rating === "Good"
          ? Math.max(1, interval * ease)
          : Math.max(4, interval * ease * 1.3);
  return {
    interval: next,
    ease: Math.min(
      3,
      Math.max(
        1.3,
        ease +
          (rating === "Again"
            ? -0.2
            : rating === "Hard"
              ? -0.15
              : rating === "Easy"
                ? 0.15
                : 0),
      ),
    ),
    due: now + Math.round(next * day),
  };
}
export const MAX_TUTOR_ROUNDS = 3;
export const MAX_TOOL_CALLS = 6;
export function enforceToolBudget(round: number, calls: number) {
  if (round >= MAX_TUTOR_ROUNDS || calls > MAX_TOOL_CALLS)
    throw new HttpError(
      400,
      "Tutor limit reached. Please start a shorter request.",
    );
}
