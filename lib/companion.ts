import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { HttpError } from "./security";
import { normalize, type Preferences } from "./validation";

const DAY = 86_400_000;
export const outfits = [
  "plain",
  "bonnet",
  "neckerchief",
  "embroidery",
  "satchel",
  "ribbon",
  "flower",
] as const;
export type Outfit = (typeof outfits)[number];
type Db = Database.Database;
type RecallWord = Preferences & {
  id: string;
  term: string;
  translation: string;
  due: number;
};
const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Additive v3; preserves all legacy tables, higher versions and tutor checkpoints. */
export function migrateCompanion(db: Db) {
  db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS recall_cycles (
        word_id TEXT PRIMARY KEY, term TEXT NOT NULL, translation TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS recall_evidence (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, attempt_id TEXT NOT NULL UNIQUE,
        word_id TEXT NOT NULL, generation INTEGER NOT NULL, learning TEXT NOT NULL, native TEXT NOT NULL,
        normalized TEXT NOT NULL, term TEXT NOT NULL, translation TEXT NOT NULL,
        due INTEGER NOT NULL, eligible INTEGER NOT NULL, correct INTEGER NOT NULL,
        requested_rating TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS recall_word ON recall_evidence(word_id,generation,seq);
      CREATE TABLE IF NOT EXISTS recall_milestones (
        learning TEXT NOT NULL, native TEXT NOT NULL, normalized TEXT NOT NULL,
        term TEXT NOT NULL, translation TEXT NOT NULL, attempt_id TEXT NOT NULL, earned_at INTEGER NOT NULL,
        PRIMARY KEY(learning,native,normalized));
      CREATE TABLE IF NOT EXISTS companion_unlocks (
        learning TEXT NOT NULL, native TEXT NOT NULL, outfit TEXT NOT NULL, earned_at INTEGER NOT NULL,
        PRIMARY KEY(learning,native,outfit));
      CREATE TABLE IF NOT EXISTS companion_settings (
        learning TEXT NOT NULL, native TEXT NOT NULL, outfit TEXT NOT NULL,
        PRIMARY KEY(learning,native));
      CREATE TABLE IF NOT EXISTS expression_challenges (
        id TEXT PRIMARY KEY, learning TEXT NOT NULL, native TEXT NOT NULL, word_id TEXT NOT NULL,
        term TEXT NOT NULL, translation TEXT NOT NULL, created INTEGER NOT NULL,
        sentence TEXT, source TEXT, submitted_at INTEGER, result TEXT);
      CREATE TABLE IF NOT EXISTS expression_days (
        learning TEXT NOT NULL, native TEXT NOT NULL, day TEXT NOT NULL,
        challenge_id TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(learning,native,day));
    `);
    const version = db.pragma("user_version", { simple: true }) as number;
    if (version < 3) db.pragma("user_version = 3");
  }).immediate();
}

/** Meaning changes start a new unearned evidence cycle, even when edited back. */
export function resetRecallMeaning(
  db: Db,
  wordId: string,
  term: string,
  translation: string,
) {
  db.prepare(
    `INSERT INTO recall_cycles(word_id,term,translation,generation) VALUES(?,?,?,0)
    ON CONFLICT(word_id) DO UPDATE SET term=excluded.term,translation=excluded.translation,
    generation=recall_cycles.generation+1
    WHERE recall_cycles.term!=excluded.term OR recall_cycles.translation!=excluded.translation`,
  ).run(wordId, term, translation);
}

function unlock(db: Db, p: Preferences, outfit: Outfit, now: number) {
  return (
    db
      .prepare("INSERT OR IGNORE INTO companion_unlocks VALUES(?,?,?,?)")
      .run(p.learning, p.native, outfit, now).changes > 0
  );
}

/** Called inside the authoritative attempt transaction, before schedule replacement. */
export function recordRecall(
  db: Db,
  word: RecallWord,
  attemptId: string,
  kind: string,
  correct: boolean,
  rating: string,
  now: number,
) {
  if (kind !== "review") return [] as Outfit[];
  resetRecallMeaning(db, word.id, word.term, word.translation);
  const cycle = db
    .prepare("SELECT generation FROM recall_cycles WHERE word_id=?")
    .get(word.id) as { generation: number };
  const latest = db
    .prepare("SELECT MAX(created) created FROM recall_evidence WHERE word_id=?")
    .get(word.id) as { created: number | null };
  // Wall-clock rollback must not turn future evidence into an early reward.
  const eligible =
    word.due <= now && (latest.created === null || now >= latest.created);
  db.prepare(
    `INSERT INTO recall_evidence(attempt_id,word_id,generation,learning,native,normalized,term,translation,due,eligible,correct,requested_rating,created)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    attemptId,
    word.id,
    cycle.generation,
    word.learning,
    word.native,
    normalize(word.term),
    word.term,
    word.translation,
    word.due,
    Number(eligible),
    Number(correct),
    rating,
    now,
  );
  if (!eligible || !correct || rating === "Again") return [] as Outfit[];
  const evidence = db
    .prepare(
      `SELECT created FROM recall_evidence WHERE word_id=? AND generation=?
    AND eligible=1 AND correct=1 AND requested_rating!='Again' AND created<=?
    AND seq>COALESCE((SELECT MAX(seq) FROM recall_evidence WHERE word_id=? AND generation=?
      AND eligible=1 AND (correct=0 OR requested_rating='Again')),0) ORDER BY created`,
    )
    .all(word.id, cycle.generation, now, word.id, cycle.generation) as {
    created: number;
  }[];
  const dates = new Set(evidence.map((e) => utcDay(e.created)));
  if (
    dates.size < 3 ||
    evidence.at(-1)!.created - evidence[0].created < 7 * DAY
  )
    return [] as Outfit[];
  db.prepare(
    "INSERT OR IGNORE INTO recall_milestones VALUES(?,?,?,?,?,?,?)",
  ).run(
    word.learning,
    word.native,
    normalize(word.term),
    word.term,
    word.translation,
    attemptId,
    now,
  );
  const { count } = db
    .prepare(
      "SELECT COUNT(*) count FROM recall_milestones WHERE learning=? AND native=?",
    )
    .get(word.learning, word.native) as { count: number };
  const earned: Outfit[] = [];
  for (const [threshold, outfit] of [
    [1, "embroidery"],
    [5, "satchel"],
    [15, "ribbon"],
  ] as const) {
    if (count >= threshold && unlock(db, word, outfit, now))
      earned.push(outfit);
  }
  return earned;
}

export function companionState(db: Db, p: Preferences) {
  const milestones = db
    .prepare(
      "SELECT term,translation,earned_at FROM recall_milestones WHERE learning=? AND native=? ORDER BY earned_at DESC",
    )
    .all(p.learning, p.native) as {
    term: string;
    translation: string;
    earned_at: number;
  }[];
  const earned = db
    .prepare(
      "SELECT outfit,earned_at FROM companion_unlocks WHERE learning=? AND native=? ORDER BY earned_at",
    )
    .all(p.learning, p.native) as { outfit: Outfit; earned_at: number }[];
  const { count: expressionDays } = db
    .prepare(
      "SELECT COUNT(*) count FROM expression_days WHERE learning=? AND native=?",
    )
    .get(p.learning, p.native) as { count: number };
  const selection = db
    .prepare(
      "SELECT outfit FROM companion_settings WHERE learning=? AND native=?",
    )
    .get(p.learning, p.native) as { outfit: Outfit } | undefined;
  const available: Outfit[] = [
    "plain",
    "bonnet",
    "neckerchief",
    ...earned.map((e) => e.outfit),
  ];
  return {
    milestones,
    established: milestones.length,
    expressionDays,
    earned,
    available,
    selected: selection?.outfit || ("plain" as Outfit),
  };
}
export function selectOutfit(db: Db, p: Preferences, outfit: Outfit) {
  return db
    .transaction(() => {
      if (!companionState(db, p).available.includes(outfit))
        throw new HttpError(400, "This outfit has not been earned yet.");
      db.prepare(
        "INSERT INTO companion_settings VALUES(?,?,?) ON CONFLICT(learning,native) DO UPDATE SET outfit=excluded.outfit",
      ).run(p.learning, p.native, outfit);
      return { selected: outfit };
    })
    .immediate();
}

const tokens = (text: string) =>
  normalize(text).match(/[\p{L}\p{M}\p{N}]+/gu) || [];
/** Text inclusion only: no grammar, pronunciation, speech or fluency inference. */
export function meaningfulSentence(sentence: string, term: string) {
  const words = tokens(sentence),
    target = tokens(term);
  if (!target.length) return false;
  const found = words.some((_, i) =>
    target.every((part, j) => words[i + j] === part),
  );
  const targetParts = new Set(target);
  const extra = words.filter(
    (word) => !targetParts.has(word) && /\p{L}/u.test(word),
  );
  return found && extra.length >= 2;
}

export function startExpression(
  db: Db,
  p: Preferences,
  wordId: string,
  now = Date.now(),
) {
  const word = db
    .prepare("SELECT * FROM words WHERE id=? AND learning=? AND native=?")
    .get(wordId, p.learning, p.native) as RecallWord | undefined;
  if (!word)
    throw new HttpError(400, "Choose a saved word in your current languages.");
  const id = randomUUID();
  db.prepare(
    "INSERT INTO expression_challenges(id,learning,native,word_id,term,translation,created) VALUES(?,?,?,?,?,?,?)",
  ).run(id, p.learning, p.native, wordId, word.term, word.translation, now);
  return {
    id,
    wordId,
    term: word.term,
    translation: word.translation,
    preferences: p,
  };
}
export function submitExpression(
  db: Db,
  p: Preferences,
  id: string,
  sentence: string,
  source: "typed" | "browser",
  now = Date.now(),
) {
  return db
    .transaction(() => {
      const challenge = db
        .prepare("SELECT * FROM expression_challenges WHERE id=?")
        .get(id) as
        | (RecallWord & {
            word_id: string;
            created: number;
            result: string | null;
            sentence: string;
            source: string;
          })
        | undefined;
      if (
        !challenge ||
        challenge.learning !== p.learning ||
        challenge.native !== p.native
      )
        throw new HttpError(
          400,
          "This prompt does not belong to your current languages.",
        );
      if (challenge.result) {
        if (challenge.sentence !== sentence || challenge.source !== source)
          throw new HttpError(
            400,
            "Conflicting retry. This prompt already has a different response.",
          );
        return { ...JSON.parse(challenge.result), duplicate: true };
      }
      if (now - challenge.created > DAY)
        throw new HttpError(400, "This prompt expired. Choose the word again.");
      const word = db
        .prepare("SELECT * FROM words WHERE id=?")
        .get(challenge.word_id) as RecallWord | undefined;
      if (
        !word ||
        word.term !== challenge.term ||
        word.translation !== challenge.translation ||
        word.learning !== p.learning ||
        word.native !== p.native
      )
        throw new HttpError(
          400,
          "This word changed or was deleted. Choose a fresh prompt.",
        );
      if (
        !sentence.trim() ||
        sentence.length > 2000 ||
        !meaningfulSentence(sentence, challenge.term)
      )
        throw new HttpError(
          400,
          "Use the saved word or phrase and at least two additional words. This checks text only.",
        );
      const credited =
        db
          .prepare("INSERT OR IGNORE INTO expression_days VALUES(?,?,?,?,?)")
          .run(p.learning, p.native, utcDay(now), id, now).changes > 0;
      const { count } = db
        .prepare(
          "SELECT COUNT(*) count FROM expression_days WHERE learning=? AND native=?",
        )
        .get(p.learning, p.native) as { count: number };
      const earned =
        count >= 3 && unlock(db, p, "flower", now) ? ["flower"] : [];
      const result = {
        saved: true,
        credited,
        expressionDays: count,
        earned,
        source,
        evidence: "untrusted-text",
      };
      db.prepare(
        "UPDATE expression_challenges SET sentence=?,source=?,submitted_at=?,result=? WHERE id=?",
      ).run(sentence, source, now, JSON.stringify(result), id);
      return result;
    })
    .immediate();
}
