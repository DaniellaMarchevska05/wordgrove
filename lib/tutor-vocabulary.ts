import type Database from "better-sqlite3";
import { readVocabularySet } from "./vocabulary-sets";
import { HttpError } from "./security";
import type { Preferences } from "./validation";
export class TalkContextError extends HttpError {
  readonly code = "TALK_CONTEXT_INVALID";
}
export type NamedTutorContext = {
  vocabularySetId: string;
  expectedRevision: number;
};
export function tutorVocabulary(
  db: Database.Database,
  p: Preferences,
  context: NamedTutorContext,
) {
  const set = readVocabularySet(db, context.vocabularySetId, p);
  if (!set)
    throw new TalkContextError(
      404,
      "This set is no longer available in these languages. Choose a set again.",
    );
  if (set.revision !== context.expectedRevision)
    throw new TalkContextError(
      409,
      "This set changed. Choose it again before talking.",
    );
  if (!set.words.length)
    throw new TalkContextError(
      400,
      "This set is empty. Add words before talking.",
    );
  if (set.words.length > 20)
    throw new TalkContextError(
      400,
      "Talk supports sets of up to 20 words. Choose a smaller set.",
    );
  return {
    version: 1 as const,
    profileId: set.profile_id,
    setId: set.id,
    revision: set.revision,
    title: set.title,
    words: set.words.map((word) => ({
      id: word.id,
      term: word.term,
      translation: word.translation,
    })),
  };
}
export type TutorVocabulary = ReturnType<typeof tutorVocabulary>;
