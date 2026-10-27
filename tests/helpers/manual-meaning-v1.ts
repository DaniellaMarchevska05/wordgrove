import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { payloadDigest } from "../../lib/lesson-store";
import { captureLevel, freezeLevel } from "../../lib/level-store";
import type { Preferences } from "../../lib/validation";
import type { MeaningOwner } from "../../lib/manual-meaning-store";

/** Original v9 SQL/contract, independent of today's new-owner defaults. */
export function seedLegacyMeaning(
  db: Database.Database,
  requestId: string,
  term: string,
  pair: Preferences,
  context = captureLevel(db, pair),
): MeaningOwner {
  const row: MeaningOwner = {
    id: randomUUID(),
    request_id: requestId,
    profile_id: context.profileId,
    learning: pair.learning,
    native: pair.native,
    term: term.normalize("NFC"),
    contract: "manual-meaning-v1",
    max_tokens: 450,
    created: 123,
    request_fingerprint: payloadDigest(
      JSON.stringify({
        contract: "manual-meaning-v1",
        profileId: context.profileId,
        pair,
        term: term.normalize("NFC"),
        consent: true,
      }),
    ),
  };
  db.transaction(() => {
    db.prepare(
      "INSERT INTO manual_meaning_requests VALUES(?,?,?,?,?,?,?,?,?,?)",
    ).run(
      row.id,
      row.request_id,
      row.profile_id,
      row.learning,
      row.native,
      row.term,
      row.request_fingerprint,
      row.contract,
      row.max_tokens,
      row.created,
    );
    freezeLevel(db, row.id, pair, context);
  }).immediate();
  return row;
}
