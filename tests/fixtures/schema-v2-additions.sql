-- Inert archived Atlas v2 schema, copied from 0f83616 only to test preservation.
CREATE TABLE IF NOT EXISTS story_rewards (
  learning TEXT NOT NULL,native TEXT NOT NULL,chapter TEXT NOT NULL,stop TEXT NOT NULL,
  letter_id TEXT NOT NULL,earned_at INTEGER NOT NULL,evidence_kind TEXT NOT NULL,evidence_id TEXT NOT NULL,
  PRIMARY KEY(learning,native,chapter,stop));
CREATE TABLE IF NOT EXISTS sentence_encounters (
  id TEXT PRIMARY KEY,learning TEXT NOT NULL,native TEXT NOT NULL,word_id TEXT NOT NULL,
  term_snapshot TEXT NOT NULL,created INTEGER NOT NULL,sentence TEXT,result TEXT);
CREATE INDEX IF NOT EXISTS sentence_pair ON sentence_encounters(learning,native,created);
INSERT INTO story_rewards VALUES('English','Ukrainian','first-chapter','inn','old-letter',1710000000001,'review','item-review');
INSERT INTO sentence_encounters VALUES('old-encounter','English','Ukrainian','legacy-word','nurture',1710000000001,'I nurture a quiet garden.','{"saved":true}');
PRAGMA user_version=2;
