import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { preferencesSchema, type Preferences } from "./validation";
import type { LearningLevel } from "./learning-level";
import { HttpError } from "./security";
type Db = Database.Database;
export type LearningProfile = Preferences & {
  id: string;
  created: number;
  level: LearningLevel | null;
  level_revision: number;
};
export function registerProfile(
  db: Db,
  p: Preferences,
  now = Date.now(),
): LearningProfile {
  const pair = preferencesSchema.parse({
    learning: p.learning,
    native: p.native,
  });
  db.prepare(
    "INSERT OR IGNORE INTO learning_profiles(id,learning,native,created) VALUES(?,?,?,?)",
  ).run(randomUUID(), pair.learning, pair.native, now);
  return db
    .prepare("SELECT * FROM learning_profiles WHERE learning=? AND native=?")
    .get(pair.learning, pair.native) as LearningProfile;
}
export function migrateProfiles(db: Db) {
  db.transaction(() => {
    db.exec(
      "CREATE TABLE IF NOT EXISTS learning_profiles(id TEXT PRIMARY KEY,learning TEXT NOT NULL,native TEXT NOT NULL,created INTEGER NOT NULL,UNIQUE(learning,native))",
    );
    // Discover durable collections without copying or rewriting their learning rows.
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      )
      .all() as { name: string }[];
    for (const { name } of tables) {
      const table = '"' + name.replaceAll('"', '""') + '"';
      const columns = db.prepare(`PRAGMA table_info(${table})`).all() as {
        name: string;
      }[];
      if (
        !columns.some((c) => c.name === "learning") ||
        !columns.some((c) => c.name === "native")
      )
        continue;
      for (const pair of db
        .prepare(`SELECT DISTINCT learning,native FROM ${table}`)
        .all()) {
        const parsed = preferencesSchema.safeParse(pair);
        if (parsed.success) registerProfile(db, parsed.data);
      }
    }
    db.exec(`CREATE TABLE IF NOT EXISTS profile_metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS conversation_profiles(conversation_id TEXT PRIMARY KEY REFERENCES conversations(id),profile_id TEXT NOT NULL REFERENCES learning_profiles(id));`);
    if (
      !db
        .prepare(
          "SELECT 1 FROM profile_metadata WHERE key='legacy-conversations-v1'",
        )
        .get()
    ) {
      const owner = currentProfile(db);
      db.prepare(
        "INSERT INTO conversation_profiles(conversation_id,profile_id) SELECT id,? FROM conversations",
      ).run(owner.id);
      db.prepare(
        "INSERT INTO profile_metadata VALUES('legacy-conversations-v1',?)",
      ).run(owner.id);
    }
    if ((db.pragma("user_version", { simple: true }) as number) < 7)
      db.pragma("user_version=7");
  }).immediate();
}
export function profiles(db: Db): LearningProfile[] {
  return db
    .prepare("SELECT * FROM learning_profiles ORDER BY created,rowid")
    .all() as LearningProfile[];
}
export function currentProfile(db: Db) {
  return db
    .prepare(
      "SELECT p.* FROM learning_profiles p JOIN settings s ON s.learning=p.learning AND s.native=p.native WHERE s.id=1",
    )
    .get() as LearningProfile;
}
export function switchProfile(db: Db, id: string) {
  return db
    .transaction(() => {
      const profile = db
        .prepare("SELECT * FROM learning_profiles WHERE id=?")
        .get(id) as LearningProfile | undefined;
      if (!profile) throw new HttpError(404, "Learning profile not found.");
      db.prepare("UPDATE settings SET learning=?,native=? WHERE id=1").run(
        profile.learning,
        profile.native,
      );
      return profile;
    })
    .immediate();
}

export function profileForPair(db: Db, p: Preferences) {
  return db
    .prepare("SELECT * FROM learning_profiles WHERE learning=? AND native=?")
    .get(p.learning, p.native) as LearningProfile | undefined;
}
export function assertProfile(db: Db, id: string) {
  const active = currentProfile(db);
  if (!active || active.id !== id) throw new ProfileChangedError();
  return active;
}
export function conversationOwner(db: Db, id: string, p: Preferences) {
  const row = db
    .prepare(
      "SELECT c.id,c.mode FROM conversations c JOIN conversation_profiles o ON o.conversation_id=c.id JOIN learning_profiles p ON p.id=o.profile_id WHERE c.id=? AND p.learning=? AND p.native=?",
    )
    .get(id, p.learning, p.native) as
    { id: string; mode: "demo" | "live" } | undefined;
  if (!row)
    throw new HttpError(
      404,
      "Conversation not found for this learning profile.",
    );
  return row;
}

export function createProfile(db: Db, p: Preferences, activate = false) {
  return db
    .transaction(() => {
      const profile = registerProfile(db, p);
      if (activate) switchProfile(db, profile.id);
      return profile;
    })
    .immediate();
}

export class ProfileChangedError extends HttpError {
  constructor() {
    super(409, "Your learning profile changed. Synchronize before continuing.");
  }
}
