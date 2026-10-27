import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { HttpError } from "./security";
import {
  normalize,
  wordSchema,
  type Preferences,
  type WordInput,
} from "./validation";
import { payloadDigest } from "./lesson-store";
import type { Word } from "./db";
type Db = Database.Database;
const uuid = z.string().uuid(),
  revision = z.number().int().positive();
export const setTitle = z.string().trim().min(1).max(80);
export const vocabularyMutation = z.discriminatedUnion("operation", [
  z
    .object({
      requestId: uuid,
      operation: z.literal("create"),
      title: setTitle,
    })
    .strict(),
  z
    .object({
      requestId: uuid,
      operation: z.literal("rename"),
      setId: uuid,
      expectedRevision: revision,
      title: setTitle,
    })
    .strict(),
  z
    .object({
      requestId: uuid,
      operation: z.literal("delete"),
      setId: uuid,
      expectedRevision: revision,
    })
    .strict(),
  z
    .object({
      requestId: uuid,
      operation: z.literal("members"),
      setId: uuid,
      expectedRevision: revision,
      wordIds: z.array(uuid).max(100),
    })
    .strict(),
]);
export type VocabularyMutation = z.infer<typeof vocabularyMutation>;
export type VocabularySet = {
  id: string;
  profile_id: string;
  title: string;
  revision: number;
  created: number;
  updated: number;
};
export type VocabularySetView = VocabularySet & { words: Word[] };
export type SetReceipt = {
  setId: string;
  operation: string;
  revision: number;
  added?: number;
  duplicates?: number;
  linked?: number;
};
export type SetMutationResult = {
  receipt: SetReceipt;
  current: VocabularySetView | null;
};
export function migrateVocabularySets(db: Db) {
  db.transaction(() => {
    db.exec(`CREATE TABLE IF NOT EXISTS vocabulary_sets(id TEXT PRIMARY KEY,profile_id TEXT NOT NULL REFERENCES learning_profiles(id),title TEXT NOT NULL,revision INTEGER NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS vocabulary_set_members(set_id TEXT NOT NULL REFERENCES vocabulary_sets(id) ON DELETE CASCADE,word_id TEXT NOT NULL REFERENCES words(id) ON DELETE CASCADE,position INTEGER NOT NULL,PRIMARY KEY(set_id,word_id),UNIQUE(set_id,position));
CREATE TABLE IF NOT EXISTS vocabulary_set_mutations(request_id TEXT PRIMARY KEY,profile_id TEXT NOT NULL REFERENCES learning_profiles(id),set_id TEXT NOT NULL,operation TEXT NOT NULL,payload_digest TEXT NOT NULL,result TEXT NOT NULL,created INTEGER NOT NULL);`);
    if ((db.pragma("user_version", { simple: true }) as number) < 10)
      db.pragma("user_version=10");
  }).immediate();
}
function profile(db: Db, p: Preferences) {
  const row = db
    .prepare("SELECT id FROM learning_profiles WHERE learning=? AND native=?")
    .get(p.learning, p.native) as { id: string } | undefined;
  if (!row) throw new HttpError(404, "Learning profile not found.");
  return row.id;
}
function owned(db: Db, id: string, owner: string) {
  const row = db
    .prepare("SELECT * FROM vocabulary_sets WHERE id=? AND profile_id=?")
    .get(id, owner) as VocabularySet | undefined;
  if (!row) throw new HttpError(404, "Set not found in this profile.");
  return row;
}
export function listVocabularySets(db: Db, p: Preferences) {
  return db
    .prepare(
      "SELECT s.*,COUNT(m.word_id) wordCount FROM vocabulary_sets s LEFT JOIN vocabulary_set_members m ON m.set_id=s.id WHERE s.profile_id=? GROUP BY s.id ORDER BY s.updated DESC,s.id",
    )
    .all(profile(db, p)) as (VocabularySet & { wordCount: number })[];
}
export function readVocabularySet(
  db: Db,
  id: string,
  p: Preferences,
): VocabularySetView | null {
  const row = db
    .prepare("SELECT * FROM vocabulary_sets WHERE id=? AND profile_id=?")
    .get(id, profile(db, p)) as VocabularySet | undefined;
  if (!row) return null;
  const words = db
    .prepare(
      "SELECT w.* FROM vocabulary_set_members m JOIN words w ON w.id=m.word_id WHERE m.set_id=? ORDER BY m.position",
    )
    .all(id) as Word[];
  if (words.some((w) => w.learning !== p.learning || w.native !== p.native))
    throw new HttpError(409, "A set member belongs to another profile.");
  return { ...row, words };
}
function prior(
  db: Db,
  requestId: string,
  owner: string,
  digest: string,
  p: Preferences,
): SetMutationResult | null {
  const row = db
    .prepare("SELECT * FROM vocabulary_set_mutations WHERE request_id=?")
    .get(requestId) as
    { profile_id: string; payload_digest: string; result: string } | undefined;
  if (!row) return null;
  if (row.profile_id !== owner || row.payload_digest !== digest)
    throw new HttpError(
      409,
      "This request ID already belongs to a different set change.",
    );
  const receipt = JSON.parse(row.result) as SetReceipt;
  return { receipt, current: readVocabularySet(db, receipt.setId, p) };
}
function finish(
  db: Db,
  requestId: string,
  owner: string,
  digest: string,
  receipt: SetReceipt,
  p: Preferences,
): SetMutationResult {
  db.prepare("INSERT INTO vocabulary_set_mutations VALUES(?,?,?,?,?,?,?)").run(
    requestId,
    owner,
    receipt.setId,
    receipt.operation,
    digest,
    JSON.stringify(receipt),
    Date.now(),
  );
  return { receipt, current: readVocabularySet(db, receipt.setId, p) };
}
function currentRevision(db: Db, id: string, owner: string, expected: number) {
  const row = owned(db, id, owner);
  if (row.revision !== expected)
    throw new HttpError(
      409,
      "This set changed elsewhere. Read the saved set before making another change.",
    );
  return row;
}
function validateMembers(db: Db, ids: string[], p: Preferences) {
  if (new Set(ids).size !== ids.length)
    throw new HttpError(400, "Choose each word only once.");
  if (ids.length > 100)
    throw new HttpError(400, "A set can hold up to 100 words.");
  for (const id of ids)
    if (
      !db
        .prepare("SELECT id FROM words WHERE id=? AND learning=? AND native=?")
        .get(id, p.learning, p.native)
    )
      throw new HttpError(
        409,
        "A word was removed or belongs to another profile.",
      );
}
function replaceMembers(db: Db, id: string, ids: string[]) {
  db.prepare("DELETE FROM vocabulary_set_members WHERE set_id=?").run(id);
  const insert = db.prepare("INSERT INTO vocabulary_set_members VALUES(?,?,?)");
  ids.forEach((wordId, i) => insert.run(id, wordId, i));
}
export function mutateVocabularySet(
  db: Db,
  input: VocabularyMutation,
  p: Preferences,
): SetMutationResult {
  const v = vocabularyMutation.parse(input);
  return db
    .transaction(() => {
      const owner = profile(db, p),
        digest = payloadDigest(
          JSON.stringify({
            contract: "vocabulary-set-v1",
            owner,
            pair: p,
            ...v,
          }),
        );
      const replay = prior(db, v.requestId, owner, digest, p);
      if (replay) return replay;
      if (v.operation === "create") {
        const id = randomUUID(),
          now = Date.now();
        db.prepare("INSERT INTO vocabulary_sets VALUES(?,?,?,1,?,?)").run(
          id,
          owner,
          v.title,
          now,
          now,
        );
        return finish(
          db,
          v.requestId,
          owner,
          digest,
          { setId: id, operation: v.operation, revision: 1 },
          p,
        );
      }
      const row = currentRevision(db, v.setId, owner, v.expectedRevision);
      if (v.operation === "delete")
        db.prepare("DELETE FROM vocabulary_sets WHERE id=?").run(row.id);
      else {
        if (v.operation === "members") {
          validateMembers(db, v.wordIds, p);
          replaceMembers(db, row.id, v.wordIds);
        }
        db.prepare(
          "UPDATE vocabulary_sets SET title=?,revision=revision+1,updated=? WHERE id=?",
        ).run(
          v.operation === "rename" ? v.title : row.title,
          Date.now(),
          row.id,
        );
      }
      return finish(
        db,
        v.requestId,
        owner,
        digest,
        { setId: row.id, operation: v.operation, revision: row.revision + 1 },
        p,
      );
    })
    .immediate();
}
export type SaveToSet = {
  requestId: string;
  setId: string;
  expectedRevision: number;
  words: WordInput[];
  source: "manual" | "demo" | "live";
};
export function saveWordsToVocabularySet(
  db: Db,
  input: SaveToSet,
  p: Preferences,
  save: (words: WordInput[]) => { added: number; duplicates: number },
): SetMutationResult {
  const v = z
    .object({
      requestId: uuid,
      setId: uuid,
      expectedRevision: revision,
      words: z.array(wordSchema).min(1).max(100),
      source: z.enum(["manual", "demo", "live"]),
    })
    .strict()
    .parse(input);
  return db
    .transaction(() => {
      const owner = profile(db, p),
        digest = payloadDigest(
          JSON.stringify({
            contract: "vocabulary-set-save-v1",
            owner,
            pair: p,
            ...v,
          }),
        );
      const replay = prior(db, v.requestId, owner, digest, p);
      if (replay) return replay;
      const row = currentRevision(db, v.setId, owner, v.expectedRevision);
      const result = save(v.words);
      const existing = readVocabularySet(db, row.id, p)!.words.map((w) => w.id),
        next = [...existing];
      for (const word of v.words) {
        const saved = db
          .prepare(
            "SELECT id FROM words WHERE normalized=? AND learning=? AND native=?",
          )
          .get(normalize(word.term), p.learning, p.native) as
          { id: string } | undefined;
        if (!saved)
          throw new HttpError(409, "A saved word could not be linked.");
        if (!next.includes(saved.id)) next.push(saved.id);
      }
      validateMembers(db, next, p);
      replaceMembers(db, row.id, next);
      db.prepare(
        "UPDATE vocabulary_sets SET revision=revision+1,updated=? WHERE id=?",
      ).run(Date.now(), row.id);
      return finish(
        db,
        v.requestId,
        owner,
        digest,
        {
          setId: row.id,
          operation: "save",
          revision: row.revision + 1,
          ...result,
          linked: next.length - existing.length,
        },
        p,
      );
    })
    .immediate();
}
export function readVocabularyMutation(
  db: Db,
  requestId: string,
  p: Preferences,
) {
  const owner = profile(db, p),
    row = db
      .prepare(
        "SELECT profile_id,result FROM vocabulary_set_mutations WHERE request_id=?",
      )
      .get(requestId) as { profile_id: string; result: string } | undefined;
  if (!row) return null;
  if (row.profile_id !== owner)
    throw new HttpError(404, "Saved set change not found in this profile.");
  const receipt = JSON.parse(row.result) as SetReceipt;
  return { receipt, current: readVocabularySet(db, receipt.setId, p) };
}
