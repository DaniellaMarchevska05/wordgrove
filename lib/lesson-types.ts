import { z } from "zod";
import { answerKey, type Preferences } from "./validation";
import { HttpError } from "./security";

export type Skill = "recognition" | "recall" | "use";
export type LessonTarget = Preferences & {
  id: string;
  generation: number;
  revision?: number;
  term: string;
  translation: string;
  example: string;
  part: string;
};
export const stepKinds = [
  "context",
  "learn",
  "match",
  "flashcard",
  "cloze",
  "translation",
  "order",
  "grammar",
  "listen",
  "shadow",
  "story",
  "use",
] as const;
export type StepKind = (typeof stepKinds)[number];
export const generatedCardSchema = z
  .object({
    wordId: z.string().uuid(),
    context: z.string().min(1).max(600),
    example: z.string().min(1).max(400),
    pronunciation: z.string().min(1).max(200),
    grammar: z.string().min(1).max(500),
  })
  .strict();
export const grammarTaskSchema = z
  .object({
    question: z.string().min(1).max(400),
    options: z.array(z.string().min(1).max(300)).min(2).max(4),
    answer: z.string().min(1).max(300),
    explanation: z.string().min(1).max(700),
  })
  .strict();
export const generatedLessonSchema = z
  .object({
    title: z.string().min(1).max(100),
    dialogue: z.string().min(1).max(1600),
    cards: z.array(generatedCardSchema).min(1).max(3),
    story: z.string().min(1).max(1800),
    grammarTask: grammarTaskSchema,
  })
  .strict();
export type LessonContent = Omit<
  z.infer<typeof generatedLessonSchema>,
  "grammarTask"
> & { grammarTask?: z.infer<typeof grammarTaskSchema> } & {
  source: "authored" | "saved-examples" | "live";
};
export type StepDefinition = {
  kind: StepKind;
  wordId?: string;
  title: string;
  prompt: string;
  text?: string;
  options?: string[];
  tokens?: string[];
  hint?: string;
  skill?: Skill;
  expected?: string;
  sourceSpan?: { text: string; start: number; end: number };
};
export type PublicStep = Omit<StepDefinition, "expected" | "sourceSpan"> & {
  id: string;
  position: number;
  hinted: boolean;
  revealed: boolean;
};
export type LessonReceipt = {
  stepId: string;
  kind: StepKind;
  correct: boolean | null;
  expected?: string;
  feedback: string;
  assisted: boolean;
  independent: boolean;
  skill?: Skill;
  created: number;
  duplicate?: boolean;
};
export const tokenWords = (text: string) =>
  text
    .normalize("NFKC")
    .toLocaleLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu) || [];
export function includesTerm(text: string, term: string) {
  const words = tokenWords(text),
    target = tokenWords(term);
  return (
    target.length > 0 &&
    words.some((_, i) => target.every((part, j) => words[i + j] === part))
  );
}
export function validateContent(
  value: unknown,
  targets: LessonTarget[],
): LessonContent {
  const parsed = generatedLessonSchema.parse(value);
  const ids = new Set(targets.map((w) => w.id));
  if (
    parsed.cards.length !== targets.length ||
    new Set(parsed.cards.map((c) => c.wordId)).size !== targets.length ||
    parsed.cards.some((c) => !ids.has(c.wordId))
  )
    throw new HttpError(
      502,
      "Generated lesson did not cover the selected words. No lesson was saved.",
    );
  for (const word of targets) {
    const card = parsed.cards.find((c) => c.wordId === word.id)!;
    if (
      !includesTerm(card.example, word.term) ||
      !includesTerm(card.context, word.term) ||
      !includesTerm(parsed.story, word.term) ||
      !includesTerm(parsed.dialogue, word.term)
    )
      throw new HttpError(
        502,
        "Generated context omitted a selected word. No lesson was saved.",
      );
  }
  const task = parsed.grammarTask;
  if (
    new Set(task.options.map(answerKey)).size !== task.options.length ||
    task.options.filter((o) => answerKey(o) === answerKey(task.answer))
      .length !== 1 ||
    !task.explanation.includes(task.answer)
  )
    throw new HttpError(
      502,
      "Generated grammar answer and explanation are inconsistent.",
    );
  return { ...parsed, source: "live" };
}
export function validateStep(step: StepDefinition, targets: LessonTarget[]) {
  const target = step.wordId
    ? targets.find((w) => w.id === step.wordId)
    : undefined;
  if (step.wordId && !target)
    throw new HttpError(502, "Lesson step has an unknown target.");
  if (
    !step.title ||
    step.title.length > 100 ||
    !step.prompt ||
    step.prompt.length > 2000 ||
    (step.text?.length || 0) > 4000
  )
    throw new HttpError(502, "Lesson content exceeds its limits.");
  if (step.options) {
    if (
      step.options.length < 2 ||
      step.options.length > 4 ||
      step.options.some((o) => !o || o.length > 300) ||
      new Set(step.options.map(answerKey)).size !== step.options.length ||
      step.options.filter(
        (o) => answerKey(o) === answerKey(step.expected || ""),
      ).length !== 1
    )
      throw new HttpError(502, "Lesson choices are ambiguous.");
  }
  if (step.kind === "cloze") {
    const span = step.sourceSpan;
    if (
      !span ||
      span.start < 0 ||
      span.end <= span.start ||
      span.text.slice(span.start, span.end) !== step.expected ||
      step.prompt !==
        span.text.slice(0, span.start) + "____" + span.text.slice(span.end) ||
      (step.prompt.match(/____/g) || []).length !== 1 ||
      includesTerm(step.prompt, step.expected || "")
    )
      throw new HttpError(
        502,
        "The cloze cannot conceal one unambiguous target.",
      );
  }
  if (step.kind === "order") {
    const expected = (step.expected || "").split(/\s+/).filter(Boolean).sort();
    if (
      !step.tokens ||
      step.tokens.length < 3 ||
      step.tokens.length > 24 ||
      JSON.stringify([...step.tokens].sort()) !== JSON.stringify(expected)
    )
      throw new HttpError(
        502,
        "Sentence tokens do not match the stored answer.",
      );
  }
  if (
    step.kind === "grammar" &&
    (!step.text || !step.expected || !step.options?.includes(step.expected))
  )
    throw new HttpError(
      502,
      "Grammar practice needs an authored answer and explanation.",
    );
}
