import { z } from "zod";
import { answerKey } from "./validation";
import { includesTerm, type LessonTarget } from "./lesson-types";
import { HttpError } from "./security";
export const setFormat = "set-v1" as const;
export const categories = [
  "Noun",
  "Verb",
  "Adjective",
  "Adverb",
  "Other / unspecified",
] as const;
export const setContentSchema = z
  .object({
    title: z.string().min(1).max(80),
    words: z
      .array(
        z
          .object({
            wordId: z.string().uuid(),
            definition: z.string().min(1).max(180),
            example: z.string().min(1).max(240),
            gapAnswerForm: z.string().min(1).max(100),
            part: z.enum(categories),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    dialogue: z.string().min(1).max(1500),
    story: z.string().min(1).max(1500),
    questions: z.array(z.string().min(1).max(180)).min(1).max(4),
  })
  .strict();
export type SetContent = z.infer<typeof setContentSchema> & {
  source: "saved-examples" | "live";
};
export type SetKind =
  "overview" | "match" | "gap" | "sort" | "reading" | "discussion";
export type SetDefinition = {
  kind: SetKind;
  wordId?: string;
  prompt: string;
  answers?: string[];
  text?: string;
  part?: string;
  translationFallback?: boolean;
  definitionFallback?: boolean;
};
export type SetChoice = { id: string; label: string };
export const setAnswerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("choice"), choiceId: z.string().uuid() }).strict(),
  z
    .object({
      kind: z.literal("text"),
      text: z.string().trim().min(1).max(2000),
    })
    .strict(),
  z.object({ kind: z.literal("ack") }).strict(),
]);
export type SetAnswer = z.infer<typeof setAnswerSchema>;
export type SetReceipt = {
  itemId: string;
  wordId?: string;
  correct: boolean | null;
  expected?: string;
  answer: SetAnswer;
  created: number;
  duplicate?: boolean;
  assisted: true;
};
export function category(part: string): (typeof categories)[number] {
  const key = part.trim().toLowerCase();
  return ["noun", "proper noun", "noun phrase"].includes(key)
    ? "Noun"
    : ["verb", "phrasal verb", "verb phrase"].includes(key)
      ? "Verb"
      : ["adjective", "adj"].includes(key)
        ? "Adjective"
        : ["adverb", "adv"].includes(key)
          ? "Adverb"
          : "Other / unspecified";
}
export function validateSetContent(
  value: unknown,
  targets: LessonTarget[],
): SetContent {
  const data = setContentSchema.parse(value),
    ids = new Set(targets.map((w) => w.id));
  if (
    data.words.length !== targets.length ||
    new Set(data.words.map((w) => w.wordId)).size !== targets.length ||
    data.words.some((w) => !ids.has(w.wordId))
  )
    throw new HttpError(
      502,
      "Generated set omitted or duplicated a selected word. No lesson was published.",
    );
  for (const word of data.words) {
    const target = targets.find((t) => t.id === word.wordId)!;
    if (
      !includesTerm(data.dialogue, target.term) ||
      !includesTerm(data.story, target.term) ||
      !includesTerm(word.example, word.gapAnswerForm)
    )
      throw new HttpError(
        502,
        "Generated set context or answer forms do not cover the frozen words.",
      );
  }
  return { ...data, source: "live" };
}
export function gapDefinition(
  target: LessonTarget,
  example: string,
  form: string,
  definition?: string,
): SetDefinition {
  // Match a complete token/phrase using original source offsets; never change global SRS grading.
  const escaped = form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = [
    ...example.matchAll(
      new RegExp(
        `(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`,
        "giu",
      ),
    ),
  ];
  if (matches.length === 1 && !example.includes("____")) {
    const m = matches[0],
      start = m.index!,
      answer = example.slice(start, start + m[0].length),
      prompt =
        example.slice(0, start) + "____" + example.slice(start + m[0].length);
    if (!includesTerm(prompt, form))
      return { kind: "gap", wordId: target.id, prompt, answers: [answer] };
  }
  return {
    kind: "gap",
    wordId: target.id,
    prompt: `Write the ${target.learning} word for: ${definition ?? target.translation}`,
    answers: [target.term],
    ...(definition
      ? { definitionFallback: true }
      : { translationFallback: true }),
  };
}
export const equivalent = (a: string, b: string) =>
  answerKey(a) === answerKey(b);
