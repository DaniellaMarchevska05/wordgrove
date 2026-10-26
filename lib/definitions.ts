import type Database from "better-sqlite3";
import { demoWords } from "./demo";
import { answerKey, type Preferences } from "./validation";
import { includesTerm, type LessonTarget } from "./lesson-types";
import { HttpError } from "./security";
export const definitionContract = "definitions-v1";
export type ManualDefinition = {
  wordId: string;
  generation: number;
  revision: number;
  definition: string;
};
export type FrozenDefinition = {
  wordId: string;
  generation: number;
  revision: number;
  definition?: string;
  provenance: "authored" | "manual" | "model" | "missing";
};
const authored: Record<string, string> = {
  serendipity:
    "The chance discovery of something pleasant or useful when you were not looking for it.",
  nurture:
    "To care for and encourage someone or something so it can grow or develop.",
  resilient:
    "Able to recover or become strong again after difficulty or damage.",
  wander: "To move from place to place without a fixed route or purpose.",
  glimpse: "A quick, brief look at someone or something.",
  flourish: "To grow or develop well and successfully.",
};
export function validateDefinition(text: string, target: LessonTarget) {
  if (
    text.trim().length < 8 ||
    text.length > 180 ||
    answerKey(text) === answerKey(target.term) ||
    (target.learning !== target.native &&
      answerKey(text) === answerKey(target.translation)) ||
    includesTerm(text, target.term)
  )
    throw new HttpError(
      400,
      `Write a short ${target.learning} definition for “${target.term}” without its answer word or native translation.`,
    );
}
export function authoredDefinition(target: LessonTarget) {
  if (target.learning !== "English" || target.native !== "Ukrainian") return;
  const original = demoWords.find(
    (w) =>
      answerKey(w.term) === answerKey(target.term) &&
      answerKey(w.translation) === answerKey(target.translation) &&
      w.part.toLowerCase() === target.part.trim().toLowerCase(),
  );
  return original ? authored[original.term] : undefined;
}
export function resolveDefinitions(
  db: Database.Database,
  targets: LessonTarget[],
  p: Preferences,
  manual: ManualDefinition[] = [],
): FrozenDefinition[] {
  if (
    manual.length > 20 ||
    new Set(manual.map((d) => d.wordId)).size !== manual.length
  )
    throw new HttpError(400, "Supply each manual definition only once.");
  for (const entry of manual) {
    const target = targets.find((w) => w.id === entry.wordId);
    if (!target)
      throw new HttpError(
        400,
        "A definition belongs to a word outside the selected set.",
      );
    if (
      entry.generation !== target.generation ||
      entry.revision !== (target.revision ?? 0)
    )
      throw new HttpError(
        409,
        "A definition draft belongs to an older word snapshot. Reload the preparation.",
      );
    validateDefinition(entry.definition, target);
  }
  return targets.map((target) => {
    const base = {
      wordId: target.id,
      generation: target.generation,
      revision: target.revision ?? 0,
    };
    const definition = authoredDefinition(target);
    const supplied = manual.find((d) => d.wordId === target.id);
    if (definition) {
      if (supplied && supplied.definition !== definition)
        throw new HttpError(
          409,
          "This sample has an authored definition. Edit its word meaning before supplying a different sense.",
        );
      return { ...base, definition, provenance: "authored" as const };
    }
    if (supplied)
      return {
        ...base,
        definition: supplied.definition,
        provenance: "manual" as const,
      };
    const cached = db
      .prepare(
        "SELECT definition,provenance FROM word_definitions WHERE word_id=? AND learning=? AND native=? AND generation=? AND revision=? AND contract=?",
      )
      .get(
        target.id,
        p.learning,
        p.native,
        target.generation,
        target.revision ?? 0,
        definitionContract,
      ) as { definition: string; provenance: "manual" | "model" } | undefined;
    if (cached) {
      validateDefinition(cached.definition, target);
      return { ...base, ...cached };
    }
    return { ...base, provenance: "missing" as const };
  });
}
export function cacheDefinitions(
  db: Database.Database,
  p: Preferences,
  definitions: FrozenDefinition[],
  now = Date.now(),
) {
  for (const d of definitions)
    if (
      d.definition &&
      d.provenance !== "authored" &&
      d.provenance !== "missing"
    )
      db.prepare(
        "INSERT INTO word_definitions VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(word_id,learning,native,generation,revision,contract) DO UPDATE SET definition=excluded.definition,provenance=excluded.provenance,created=excluded.created",
      ).run(
        d.wordId,
        p.learning,
        p.native,
        d.generation,
        d.revision,
        definitionContract,
        d.definition,
        d.provenance,
        now,
        1,
      );
}
