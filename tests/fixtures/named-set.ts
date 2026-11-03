import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { Preferences } from "../../lib/validation";
import { mutateVocabularySet } from "../../lib/vocabulary-sets";

// Callers supply the exact intended fixture IDs; never infer a profile-wide pool.
export function namedSetFixture(
  db: Database.Database,
  pair: Preferences,
  wordIds: string[],
) {
  const created = mutateVocabularySet(
    db,
    {
      operation: "create",
      requestId: randomUUID(),
      title: "Named test set",
    },
    pair,
  ).current!;
  const saved = mutateVocabularySet(
    db,
    {
      operation: "members",
      requestId: randomUUID(),
      setId: created.id,
      expectedRevision: created.revision,
      wordIds,
    },
    pair,
  ).current!;
  return { vocabularySetId: saved.id, expectedRevision: saved.revision };
}
