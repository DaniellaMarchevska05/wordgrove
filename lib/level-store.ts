import type Database from "better-sqlite3";
import {
  levelSchema,
  type LearningLevel,
  type LevelSnapshot,
} from "./learning-level";
import type { Preferences } from "./validation";
import { HttpError } from "./security";
type Db = Database.Database;
export const levelContract = "level-examples-v1" as const;
export function migrateLevels(db: Db) {
  db.transaction(() => {
    const columns = db
      .prepare("PRAGMA table_info(learning_profiles)")
      .all() as { name: string }[];
    if (!columns.some((c) => c.name === "level"))
      db.exec(
        "ALTER TABLE learning_profiles ADD COLUMN level TEXT CHECK(level IS NULL OR level IN ('A1','A2','B1','B2','C1','C2'))",
      );
    if (!columns.some((c) => c.name === "level_revision"))
      db.exec(
        "ALTER TABLE learning_profiles ADD COLUMN level_revision INTEGER NOT NULL DEFAULT 0",
      );
    db.exec(`CREATE TABLE IF NOT EXISTS generation_context(owner_id TEXT PRIMARY KEY,profile_id TEXT NOT NULL REFERENCES learning_profiles(id),level TEXT,level_revision INTEGER NOT NULL,contract TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS word_example_previews(id TEXT PRIMARY KEY,request_id TEXT NOT NULL UNIQUE,learning TEXT NOT NULL,native TEXT NOT NULL,word_id TEXT NOT NULL,target TEXT NOT NULL,request_fingerprint TEXT NOT NULL,created INTEGER NOT NULL,applied_at INTEGER,applied_revision INTEGER);`);
    if ((db.pragma("user_version", { simple: true }) as number) < 8)
      db.pragma("user_version=8");
  }).immediate();
}
export function captureLevel(db: Db, p: Preferences): LevelSnapshot {
  const profile = db
    .prepare(
      "SELECT id,level,level_revision FROM learning_profiles WHERE learning=? AND native=?",
    )
    .get(p.learning, p.native) as
    | { id: string; level: LearningLevel | null; level_revision: number }
    | undefined;
  if (!profile) throw new HttpError(404, "Learning profile not found.");
  return {
    profileId: profile.id,
    level: profile.level ?? null,
    levelRevision: profile.level_revision ?? 0,
    contract: levelContract,
  };
}
export function freezeLevel(
  db: Db,
  ownerId: string,
  p: Preferences,
  context?: LevelSnapshot,
) {
  if (!context) return;
  if (
    !db
      .prepare(
        "SELECT id FROM learning_profiles WHERE id=? AND learning=? AND native=?",
      )
      .get(context.profileId, p.learning, p.native)
  )
    throw new HttpError(
      409,
      "Level context belongs to another learning profile.",
    );
  db.prepare("INSERT INTO generation_context VALUES(?,?,?,?,?)").run(
    ownerId,
    context.profileId,
    context.level,
    context.levelRevision,
    context.contract,
  );
}
export function savedLevel(db: Db, ownerId: string): LevelSnapshot | undefined {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='generation_context'",
      )
      .get()
  )
    return;
  const row = db
    .prepare("SELECT * FROM generation_context WHERE owner_id=?")
    .get(ownerId) as
    | {
        profile_id: string;
        level: LearningLevel | null;
        level_revision: number;
        contract: string;
      }
    | undefined;
  return row
    ? {
        profileId: row.profile_id,
        level: row.level,
        levelRevision: row.level_revision,
        contract: row.contract,
      }
    : undefined;
}
export function setProfileLevel(
  db: Db,
  id: string,
  level: LearningLevel | null,
  expectedRevision: number,
) {
  return db
    .transaction(() => {
      if (level !== null) levelSchema.parse(level);
      const row = db
        .prepare("SELECT * FROM learning_profiles WHERE id=?")
        .get(id) as
        | { id: string; level: LearningLevel | null; level_revision: number }
        | undefined;
      if (!row) throw new HttpError(404, "Learning profile not found.");
      if (row.level === level) return row;
      if (row.level_revision !== expectedRevision)
        throw new HttpError(
          409,
          "Your level changed elsewhere. Synchronize and choose again.",
        );
      db.prepare(
        "UPDATE learning_profiles SET level=?,level_revision=level_revision+1 WHERE id=?",
      ).run(level, id);
      return db.prepare("SELECT * FROM learning_profiles WHERE id=?").get(id);
    })
    .immediate();
}
