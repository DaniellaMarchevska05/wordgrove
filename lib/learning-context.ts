import type Database from "better-sqlite3";
import type { Preferences } from "./validation";
import { profileForPair } from "./profiles";
import { readVocabularySet } from "./vocabulary-sets";
import { HttpError } from "./security";

type Db = Database.Database;
export type SetSelection = {
  vocabularySetId: string;
  expectedRevision: number;
};
export class LearningContextError extends HttpError {
  readonly code = "LEARNING_SET_INVALID";
}
export function migrateLearningContexts(db: Db) {
  // Additive owners only. Never infer bindings for historical learning/checkpoints.
  db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS practice_session_contexts(session_id TEXT PRIMARY KEY REFERENCES sessions(id),profile_id TEXT NOT NULL,set_id TEXT NOT NULL,revision INTEGER NOT NULL,title TEXT NOT NULL,word_ids TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS named_lesson_bindings(request_id TEXT PRIMARY KEY,lesson_id TEXT NOT NULL UNIQUE REFERENCES lesson_runs(id),profile_id TEXT NOT NULL,set_id TEXT NOT NULL,revision INTEGER NOT NULL,title TEXT NOT NULL,word_ids TEXT NOT NULL,request_digest TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS conversation_set_bindings(conversation_id TEXT PRIMARY KEY REFERENCES conversations(id),profile_id TEXT NOT NULL,set_id TEXT NOT NULL,revision INTEGER NOT NULL,snapshot TEXT NOT NULL);
    `);
  }).immediate();
}
export function ownedLearningSet(
  db: Db,
  p: Preferences,
  selection: SetSelection,
  limit = 100,
) {
  const set = readVocabularySet(db, selection.vocabularySetId, p);
  if (!set)
    throw new LearningContextError(
      404,
      "Choose an available set in this profile.",
    );
  if (set.revision !== selection.expectedRevision)
    throw new LearningContextError(
      409,
      "This set changed. Select it again before starting.",
    );
  if (!set.words.length)
    throw new LearningContextError(
      400,
      "Add words to this set before starting.",
    );
  if (set.words.length > limit)
    throw new LearningContextError(
      400,
      "Lessons and Talk use complete sets of up to 20 words. Edit this set or choose a smaller one.",
    );
  return set;
}
export function learningProfile(db: Db, p: Preferences) {
  const profile = profileForPair(db, p);
  if (!profile)
    throw new LearningContextError(404, "Choose a learning profile.");
  return profile.id;
}
export function memberProgress(
  db: Db,
  p: Preferences,
  ids: string[],
  now = Date.now(),
) {
  if (!ids.length) return { reviews: 0, accuracy: 0, due: 0 };
  const marks = ids.map(() => "?").join(",");
  const row = db
    .prepare(
      `SELECT COUNT(*) total,COALESCE(SUM(correct),0) correct FROM attempts WHERE learning=? AND native=? AND word_id IN (${marks})`,
    )
    .get(p.learning, p.native, ...ids) as { total: number; correct: number };
  const due = db
    .prepare(
      `SELECT COUNT(*) total FROM words WHERE learning=? AND native=? AND due<=? AND id IN (${marks})`,
    )
    .get(p.learning, p.native, now, ...ids) as { total: number };
  return {
    reviews: row.total,
    accuracy: row.total ? Math.round((100 * row.correct) / row.total) : 0,
    due: due.total,
  };
}
