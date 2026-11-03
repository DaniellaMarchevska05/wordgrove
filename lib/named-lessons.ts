import { HttpError } from "./security";
import type Database from "better-sqlite3";
import type { Preferences } from "./validation";
import type { LevelSnapshot } from "./learning-level";
import type { ManualDefinition } from "./definitions";
import { payloadDigest } from "./lesson-store";
import { reserveSet, definitionManifest, setTargets } from "./set-store";
import {
  ownedLearningSet,
  learningProfile,
  LearningContextError,
  type SetSelection,
} from "./learning-context";

export type NamedLessonRequest = SetSelection & {
  contract: "named-set-v1";
  requestId: string;
  mode: "free" | "live";
  manualDefinitions: ManualDefinition[];
};
type Binding = {
  request_id: string;
  lesson_id: string;
  profile_id: string;
  set_id: string;
  revision: number;
  title: string;
  word_ids: string;
  request_digest: string;
};
export class NamedLessonNotReserved extends HttpError {
  readonly code = "NAMED_LESSON_NOT_RESERVED";
}
export function preOwnerFailure(
  db: Database.Database,
  requestId: string,
  error: unknown,
): never {
  if (
    error instanceof HttpError &&
    !db
      .prepare("SELECT 1 FROM lesson_runs WHERE request_id=?")
      .get(requestId) &&
    !db
      .prepare("SELECT 1 FROM named_lesson_bindings WHERE request_id=?")
      .get(requestId)
  )
    throw new NamedLessonNotReserved(error.status, error.message);
  throw error;
}
export function reserveNamedLesson(
  db: Database.Database,
  p: Preferences,
  input: NamedLessonRequest,
  level: LevelSnapshot,
) {
  try {
    return db
      .transaction(() => {
        const profile = learningProfile(db, p);
        const manualDefinitions = [...input.manualDefinitions].sort((a, b) =>
          a.wordId.localeCompare(b.wordId),
        );
        if (
          new Set(manualDefinitions.map((d) => d.wordId)).size !==
          manualDefinitions.length
        )
          throw new LearningContextError(
            400,
            "Each word can have only one definition.",
          );
        const digest = payloadDigest(
          JSON.stringify({
            contract: input.contract,
            profile,
            mode: input.mode,
            vocabularySetId: input.vocabularySetId,
            expectedRevision: input.expectedRevision,
            manualDefinitions,
          }),
        );
        const prior = db
          .prepare("SELECT * FROM named_lesson_bindings WHERE request_id=?")
          .get(input.requestId) as Binding | undefined;
        if (prior) {
          if (prior.profile_id !== profile || prior.request_digest !== digest)
            throw new LearningContextError(
              409,
              "This lesson request already belongs to a different saved context.",
            );
          // Read owner before checking the key, current membership, or set existence.
          const manifest = definitionManifest(db, prior.lesson_id);
          return {
            id: prior.lesson_id,
            wordIds: JSON.parse(prior.word_ids) as string[],
            name: prior.title,
            manualDefinitions: JSON.parse(
              manifest.manual_definitions,
            ) as ManualDefinition[],
          };
        }
        if (
          db
            .prepare("SELECT 1 FROM lesson_runs WHERE request_id=?")
            .get(input.requestId)
        )
          throw new LearningContextError(
            409,
            "This request belongs to an earlier lesson. Read its saved status.",
          );
        const set = ownedLearningSet(db, p, input, 20);
        const wordIds = set.words.map((w) => w.id);
        const saved = reserveSet(
          db,
          input.requestId,
          input.mode,
          p,
          wordIds,
          set.title,
          Date.now(),
          manualDefinitions,
          level,
        );
        db.prepare(
          "INSERT INTO named_lesson_bindings VALUES(?,?,?,?,?,?,?,?)",
        ).run(
          input.requestId,
          saved.id,
          profile,
          set.id,
          set.revision,
          set.title,
          JSON.stringify(wordIds),
          digest,
        );
        return { id: saved.id, wordIds, name: set.title, manualDefinitions };
      })
      .immediate();
  } catch (error) {
    return preOwnerFailure(db, input.requestId, error);
  }
}

// A read-only view: no migration of historic owners and no inference from the current set.
export function namedLessonContext(
  db: Database.Database,
  lessonId: string,
  p: Preferences,
) {
  setTargets(db, lessonId, p);
  const binding = db
    .prepare(
      "SELECT * FROM named_lesson_bindings WHERE lesson_id=? AND profile_id=?",
    )
    .get(lessonId, learningProfile(db, p)) as Binding | undefined;
  return binding
    ? {
        vocabularySetId: binding.set_id,
        expectedRevision: binding.revision,
        title: binding.title,
      }
    : null;
}
