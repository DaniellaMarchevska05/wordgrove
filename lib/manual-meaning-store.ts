import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { payloadDigest, type PaidJob } from "./lesson-store";
import { captureLevel, freezeLevel, savedLevel } from "./level-store";
import { answerKey } from "./validation";
import type { LevelSnapshot } from "./learning-level";
import type { Preferences } from "./validation";
import { HttpError } from "./security";
type Db = Database.Database;
export const meaningContract = "manual-meaning-v1";
export const manualMeaningRequest = z
  .object({
    requestId: z.string().uuid(),
    term: z
      .string()
      .min(1)
      .max(100)
      .refine((s) => Boolean(s.trim()) && !/[\r\n\p{Cc}\p{Zl}\p{Zp}]/u.test(s))
      .transform((s) => s.normalize("NFC"))
      .refine(
        (s) => s.length <= 100,
        "Keep the normalized word to 100 characters or fewer.",
      ),
    consent: z.literal(true),
  })
  .strict();
export const meaningResultSchema = z
  .object({
    suggestions: z
      .array(
        z
          .object({
            term: z
              .string()
              .min(1)
              .max(100)
              .refine(
                (s) =>
                  Boolean(s.trim()) &&
                  !/[\r\n\p{Cc}\p{Zl}\p{Zp}]/u.test(s) &&
                  s.normalize("NFC").length <= 100,
              ),
            meaning: z
              .string()
              .min(1)
              .max(200)
              .refine(
                (s) =>
                  Boolean(s.trim()) && !/[\r\n\p{Cc}\p{Zl}\p{Zp}]/u.test(s),
              ),
            hint: z.string().trim().max(120),
          })
          .strict(),
      )
      .max(3),
    note: z.string().trim().max(200),
  })
  .strict();
export type MeaningResult = z.infer<typeof meaningResultSchema>;
export function validateMeaningResult(
  value: unknown,
  owner: { learning: string; native: string },
) {
  const result = meaningResultSchema.parse(value),
    seen = new Set<string>();
  const suggestions = result.suggestions.filter((choice) => {
    const term = answerKey(choice.term),
      meaning = answerKey(choice.meaning);
    if (owner.learning === owner.native && term === meaning) return false;
    const key = JSON.stringify([term, meaning]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    ...result,
    suggestions,
    note:
      result.note ||
      (result.suggestions.length && !suggestions.length
        ? "No usable meaning was returned. Enter the meaning yourself."
        : ""),
  };
}

export type MeaningOwner = {
  id: string;
  request_id: string;
  profile_id: string;
  learning: string;
  native: string;
  term: string;
  request_fingerprint: string;
  created: number;
  contract: string;
  max_tokens: number;
};
export function migrateManualMeanings(db: Db) {
  db.transaction(() => {
    db.exec(`CREATE TABLE IF NOT EXISTS manual_meaning_requests (
      id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, profile_id TEXT NOT NULL REFERENCES learning_profiles(id),
      learning TEXT NOT NULL, native TEXT NOT NULL, term TEXT NOT NULL, request_fingerprint TEXT NOT NULL,
      contract TEXT NOT NULL, max_tokens INTEGER NOT NULL, created INTEGER NOT NULL);`);
    if ((db.pragma("user_version", { simple: true }) as number) < 9)
      db.pragma("user_version=9");
  }).immediate();
}
function owner(
  db: Db,
  requestId: string,
  p: Preferences,
): MeaningOwner | undefined {
  const row = db
    .prepare("SELECT * FROM manual_meaning_requests WHERE request_id=?")
    .get(requestId) as MeaningOwner | undefined;
  if (row && (row.learning !== p.learning || row.native !== p.native))
    throw new HttpError(409, "Suggestion request belongs to another profile.");
  if (
    row &&
    !db
      .prepare(
        "SELECT id FROM learning_profiles WHERE id=? AND learning=? AND native=?",
      )
      .get(row.profile_id, p.learning, p.native)
  )
    throw new HttpError(
      409,
      "Suggestion owner does not match this learning profile.",
    );
  return row;
}
export function reserveManualMeaning(
  db: Db,
  input: z.infer<typeof manualMeaningRequest>,
  p: Preferences,
  context = captureLevel(db, p),
) {
  const v = manualMeaningRequest.parse(input);
  return db
    .transaction(() => {
      const fingerprint = payloadDigest(
        JSON.stringify({
          contract: meaningContract,
          profileId: context.profileId,
          pair: p,
          term: v.term,
          consent: v.consent,
        }),
      );
      const prior = owner(db, v.requestId, p);
      if (prior) {
        if (prior.request_fingerprint !== fingerprint)
          throw new HttpError(
            409,
            "This request ID already belongs to a different word or request.",
          );
        return prior;
      }
      const id = randomUUID();
      db.prepare(
        "INSERT INTO manual_meaning_requests VALUES(?,?,?,?,?,?,?,?,?,?)",
      ).run(
        id,
        v.requestId,
        context.profileId,
        p.learning,
        p.native,
        v.term,
        fingerprint,
        meaningContract,
        450,
        Date.now(),
      );
      freezeLevel(db, id, p, context);
      return owner(db, v.requestId, p)!;
    })
    .immediate();
}
export function manualMeaningJob(db: Db, ownerId: string) {
  return db
    .prepare(
      "SELECT * FROM paid_jobs WHERE owner_id=? AND operation='manual-meaning' AND revision='1'",
    )
    .get(ownerId) as PaidJob | undefined;
}
export function readManualMeaning(db: Db, requestId: string, p: Preferences) {
  const row = owner(db, requestId, p);
  if (!row) return null;
  const job = manualMeaningJob(db, row.id);
  return {
    requestId: row.request_id,
    term: row.term,
    profileId: row.profile_id,
    levelContext: savedLevel(db, row.id)!,
    state: job?.state ?? "reserved",
    result: job?.result
      ? meaningResultSchema.parse(JSON.parse(job.result))
      : null,
  };
}
export type ManualMeaningView = NonNullable<
  ReturnType<typeof readManualMeaning>
>;

export function meaningJobDigest(owner: MeaningOwner, context: LevelSnapshot) {
  return payloadDigest(
    JSON.stringify({
      contract: owner.contract,
      term: owner.term,
      profileId: owner.profile_id,
      pair: { learning: owner.learning, native: owner.native },
      context,
      maxTokens: owner.max_tokens,
      consent: true,
    }),
  );
}
