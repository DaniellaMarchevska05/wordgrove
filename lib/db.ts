import { recentUsage } from "./usage-history";
import { migrateRealtimeCalls } from "./realtime-call-store";
import {
  migrateLearningContexts,
  ownedLearningSet,
  learningProfile,
  type SetSelection,
} from "./learning-context";
import { migrateReplyVoice } from "./reply-voice-store";
import { migrateVocabularySets } from "./vocabulary-sets";
import { migrateManualMeanings } from "./manual-meaning-store";
import { migrateLevels } from "./level-store";
import { migrateProfiles, registerProfile } from "./profiles";
import { migrateSets } from "./set-store";
import { migrateLessons, syncMeanings, updateMeaning } from "./lesson-store";
import { HttpError } from "./security";
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import {
  migrateCompanion,
  recordRecall,
  resetRecallMeaning,
} from "./companion";
import {
  answerKey,
  normalize,
  schedule,
  type Preferences,
  type Rating,
  type WordInput,
} from "./validation";

export const dataDir = resolve(
  /* turbopackIgnore: true */ process.env.WORDGROVE_DATA_DIR || "./data",
);
mkdirSync(dataDir, { recursive: true });
const globalDb = globalThis as unknown as { wordgroveDb?: Database.Database };
export const db =
  globalDb.wordgroveDb ?? new Database(resolve(dataDir, "wordgrove.sqlite"));
globalDb.wordgroveDb = db;
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");
db.exec(`
CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), learning TEXT NOT NULL, native TEXT NOT NULL);
INSERT OR IGNORE INTO settings VALUES(1,'English','Ukrainian');
CREATE TABLE IF NOT EXISTS words (
 id TEXT PRIMARY KEY, term TEXT NOT NULL, normalized TEXT NOT NULL, translation TEXT NOT NULL,
 example TEXT NOT NULL, part TEXT NOT NULL, learning TEXT NOT NULL, native TEXT NOT NULL, source TEXT NOT NULL,
 created INTEGER NOT NULL, due INTEGER NOT NULL, interval REAL NOT NULL DEFAULT 0, ease REAL NOT NULL DEFAULT 2.5,
 reviews INTEGER NOT NULL DEFAULT 0, UNIQUE(normalized,learning,native));
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, kind TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id),
 word_id TEXT NOT NULL, version INTEGER NOT NULL, expected TEXT NOT NULL, prompt TEXT NOT NULL,
 options TEXT NOT NULL, submitted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY REFERENCES items(id),
 word_id TEXT NOT NULL, answer TEXT NOT NULL, requested_rating TEXT NOT NULL, rating TEXT NOT NULL,
 correct INTEGER NOT NULL, created INTEGER NOT NULL, result TEXT NOT NULL, learning TEXT NOT NULL, native TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, kind TEXT NOT NULL, xp INTEGER NOT NULL, created INTEGER NOT NULL, learning TEXT NOT NULL, native TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, mode TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
 role TEXT NOT NULL, content TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usage (id TEXT PRIMARY KEY, operation TEXT NOT NULL, model TEXT NOT NULL,
 input_tokens INTEGER NOT NULL, output_tokens INTEGER NOT NULL, latency INTEGER NOT NULL, success INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS words_due ON words(due);
CREATE INDEX IF NOT EXISTS events_created ON events(created);
`);
// An existing prototype may have additive tables. Never downgrade its version.
migrateCompanion(db);
migrateLessons(db);
migrateSets(db);
migrateProfiles(db);
migrateLevels(db);
migrateManualMeanings(db);
migrateVocabularySets(db);
migrateReplyVoice(db);
migrateLearningContexts(db);
migrateRealtimeCalls(db);
export type Word = WordInput & {
  id: string;
  learning: string;
  native: string;
  source: string;
  created: number;
  due: number;
  interval: number;
  ease: number;
  reviews: number;
};
export const preferences = () =>
  db
    .prepare("SELECT learning,native FROM settings WHERE id=1")
    .get() as Preferences;
export const setPreferences = (p: Preferences) =>
  db
    .transaction(() => {
      registerProfile(db, p);
      return db
        .prepare("UPDATE settings SET learning=?,native=? WHERE id=1")
        .run(p.learning, p.native);
    })
    .immediate();
export const words = () =>
  db.prepare("SELECT * FROM words ORDER BY created DESC,term").all() as Word[];
function event(
  kind: string,
  xp: number,
  now = Date.now(),
  p: Preferences = preferences(),
) {
  db.prepare("INSERT INTO events VALUES(?,?,?,?,?,?)").run(
    randomUUID(),
    kind,
    xp,
    now,
    p.learning,
    p.native,
  );
}
export function addWords(
  input: WordInput[],
  source: string,
  p = preferences(),
) {
  return db.transaction(() => {
    registerProfile(db, p);
    let added = 0;
    for (const w of input) {
      const result = db
        .prepare(
          "INSERT OR IGNORE INTO words(id,term,normalized,translation,example,part,learning,native,source,created,due) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          randomUUID(),
          w.term,
          normalize(w.term),
          w.translation,
          w.example,
          w.part,
          p.learning,
          p.native,
          source,
          Date.now(),
          Date.now(),
        );
      added += result.changes;
    }
    syncMeanings(db);
    if (added) event("plant", added * 5, Date.now(), p);
    return { added, duplicates: input.length - added };
  })();
}
export function updateWord(id: string, w: WordInput) {
  return db
    .transaction(() => {
      updateMeaning(db, id, w.term, w.translation, w.example, w.part);
      const result = db
        .prepare(
          "UPDATE words SET term=?,normalized=?,translation=?,example=?,part=? WHERE id=?",
        )
        .run(w.term, normalize(w.term), w.translation, w.example, w.part, id);
      if (!result.changes) throw new HttpError(400, "Word not found.");
      resetRecallMeaning(db, id, w.term, w.translation);
    })
    .immediate();
}
export function deleteWord(id: string) {
  db.transaction(() => {
    db.prepare(
      "UPDATE vocabulary_sets SET revision=revision+1,updated=? WHERE id IN (SELECT set_id FROM vocabulary_set_members WHERE word_id=?)",
    ).run(Date.now(), id);
    if (!db.prepare("DELETE FROM words WHERE id=?").run(id).changes)
      throw new HttpError(400, "Word not found.");
  }).immediate();
}
export function progress(now = Date.now(), p = preferences()) {
  const list = words().filter(
    (w) => w.learning === p.learning && w.native === p.native,
  );
  const reviews = db
    .prepare(
      "SELECT COUNT(*) total,COALESCE(SUM(correct),0) correct FROM attempts WHERE learning=? AND native=?",
    )
    .get(p.learning, p.native) as { total: number; correct: number };
  const events = db
    .prepare(
      "SELECT kind,xp,created FROM events WHERE learning=? AND native=? ORDER BY created DESC",
    )
    .all(p.learning, p.native) as {
    kind: string;
    xp: number;
    created: number;
  }[];
  const dayKey = (n: number) => new Date(n).toISOString().slice(0, 10);
  const dates = new Set(
    events
      .filter((e) => e.kind === "review" || e.kind === "quiz")
      .map((e) => dayKey(e.created)),
  );
  let streak = 0;
  let cursor = Date.UTC(
    new Date(now).getUTCFullYear(),
    new Date(now).getUTCMonth(),
    new Date(now).getUTCDate(),
  );
  if (!dates.has(dayKey(cursor))) cursor -= 86_400_000;
  while (dates.has(dayKey(cursor))) {
    streak++;
    cursor -= 86_400_000;
  }
  return {
    total: list.length,
    due: list.filter((w) => w.due <= now).length,
    mastered: list.filter((w) => w.interval >= 7).length,
    reviews: reviews.total,
    accuracy: reviews.total
      ? Math.round((reviews.correct / reviews.total) * 100)
      : 0,
    xp: events.reduce((s, e) => s + e.xp, 0),
    streak,
    today: events.filter(
      (e) => e.kind === "review" && dayKey(e.created) === dayKey(now),
    ).length,
    activity: Array.from({ length: 7 }, (_, i) => {
      const date = dayKey(now - (6 - i) * 86_400_000);
      return {
        date,
        count: events.filter(
          (e) =>
            dayKey(e.created) === date &&
            (e.kind === "review" || e.kind === "quiz"),
        ).length,
      };
    }),
  };
}
export function startPractice(
  kind: "review" | "quiz",
  now = Date.now(),
  selection?: SetSelection,
  p: Preferences = preferences(),
) {
  return db
    .transaction(() => {
      if (!selection)
        throw new HttpError(
          400,
          "Choose a named set before starting practice.",
        );
      const set = ownedLearningSet(db, p, selection);
      const selected = set.words
        .filter((w) => kind !== "review" || w.due <= now)
        .sort((a, b) => a.due - b.due || a.created - b.created)
        .slice(0, 10);
      if (!selected.length)
        throw new HttpError(
          400,
          kind === "review"
            ? "No words are due for these languages."
            : "Save some words in these languages first.",
        );
      const id = randomUUID();
      db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(id, kind, now);
      db.prepare(
        "INSERT INTO practice_session_contexts VALUES(?,?,?,?,?,?)",
      ).run(
        id,
        set.profile_id,
        set.id,
        set.revision,
        set.title,
        JSON.stringify(set.words.map((w) => w.id)),
      );
      const translations = [...new Set(set.words.map((w) => w.translation))];
      const items = selected.map((w) => {
        const itemId = randomUUID();
        const options = [
          w.translation,
          ...translations
            .filter((t) => t !== w.translation)
            .sort(() => Math.random() - 0.5)
            .slice(0, 3),
        ].sort(() => Math.random() - 0.5);
        db.prepare(
          "INSERT INTO items(id,session_id,word_id,version,expected,prompt,options) VALUES(?,?,?,?,?,?,?)",
        ).run(
          itemId,
          id,
          w.id,
          w.reviews,
          w.translation,
          w.term,
          JSON.stringify(options),
        );
        return {
          id: itemId,
          term: w.term,
          example: w.example,
          options: kind === "quiz" ? options : [],
        };
      });
      return {
        id,
        kind,
        items,
        context: { id: set.id, revision: set.revision, title: set.title },
      };
    })
    .immediate();
}
export function submitPractice(
  sessionId: string,
  itemId: string,
  answer: string,
  rating: Rating,
  now = Date.now(),
) {
  return db
    .transaction(() => {
      const item = db
        .prepare(
          "SELECT items.*,sessions.kind,sessions.created FROM items JOIN sessions ON sessions.id=items.session_id WHERE items.id=? AND session_id=?",
        )
        .get(itemId, sessionId) as
        | {
            word_id: string;
            expected: string;
            prompt: string;
            kind: string;
            created: number;
            version: number;
          }
        | undefined;
      if (!item) throw new HttpError(400, "Practice item not found.");
      const pair = preferences();
      const binding = db
        .prepare("SELECT * FROM practice_session_contexts WHERE session_id=?")
        .get(sessionId) as { profile_id: string; word_ids: string } | undefined;
      if (
        binding &&
        (binding.profile_id !== learningProfile(db, pair) ||
          !(JSON.parse(binding.word_ids) as string[]).includes(item.word_id))
      )
        throw new HttpError(
          404,
          "Practice session not found for this profile.",
        );
      // Historical receipts still carry their original pair even if their word was deleted.
      const receiptOwner = db
        .prepare("SELECT learning,native FROM attempts WHERE id=?")
        .get(itemId) as Preferences | undefined;
      if (
        receiptOwner &&
        (receiptOwner.learning !== pair.learning ||
          receiptOwner.native !== pair.native)
      )
        throw new HttpError(
          404,
          "Practice session not found for this profile.",
        );
      const prior = db
        .prepare(
          "SELECT result,answer,requested_rating FROM attempts WHERE id=?",
        )
        .get(itemId) as
        | { result: string; answer: string; requested_rating: string }
        | undefined;
      if (prior) {
        if (prior.answer !== answer || prior.requested_rating !== rating)
          throw new HttpError(
            400,
            "Conflicting retry. This item already has a different answer.",
          );
        return { ...JSON.parse(prior.result), duplicate: true };
      }
      if (now - item.created > 86_400_000)
        throw new HttpError(
          400,
          "This session expired. Start a fresh session.",
        );
      const w = db
        .prepare("SELECT * FROM words WHERE id=?")
        .get(item.word_id) as Word;
      if (!w)
        throw new HttpError(
          400,
          "This word was deleted. Start a fresh session.",
        );
      if (w.learning !== pair.learning || w.native !== pair.native)
        throw new HttpError(
          400,
          "This session belongs to different languages. Start a fresh session.",
        );
      if (w.term !== item.prompt || w.translation !== item.expected)
        throw new HttpError(
          400,
          "This word was edited. Start a fresh session.",
        );
      if (w.reviews !== item.version)
        throw new HttpError(
          400,
          "This word was already reviewed in another session. Start a fresh session.",
        );
      const correct = answerKey(answer) === answerKey(item.expected);
      const applied: Rating = correct
        ? item.kind === "quiz"
          ? "Good"
          : rating
        : "Again";
      const next = schedule(w.interval, w.ease, applied, now);
      const result = {
        correct,
        expected: item.expected,
        rating: applied,
        due: next.due,
        xp: correct ? 10 : 2,
        earned: recordRecall(
          db,
          w as Word & Preferences,
          itemId,
          item.kind,
          correct,
          rating,
          now,
        ),
      };
      db.prepare(
        "INSERT INTO attempts(id,word_id,answer,requested_rating,rating,correct,created,result,learning,native) VALUES(?,?,?,?,?,?,?,?,?,?)",
      ).run(
        itemId,
        w.id,
        answer,
        rating,
        applied,
        Number(correct),
        now,
        JSON.stringify(result),
        w.learning,
        w.native,
      );
      db.prepare("UPDATE items SET submitted=1 WHERE id=?").run(itemId);
      db.prepare(
        "UPDATE words SET due=?,interval=?,ease=?,reviews=reviews+1 WHERE id=?",
      ).run(next.due, next.interval, next.ease, w.id);
      event(item.kind, result.xp, now, {
        learning: w.learning,
        native: w.native,
      } as Preferences);
      return result;
    })
    .immediate();
}
export function usage(
  operation: string,
  model: string,
  input: number,
  output: number,
  latency: number,
  success: boolean,
) {
  db.prepare("INSERT INTO usage VALUES(?,?,?,?,?,?,?,?)").run(
    randomUUID(),
    operation,
    model,
    input,
    output,
    latency,
    Number(success),
    Date.now(),
  );
}
export const usageList = () => recentUsage(db);
