-- Frozen whole-set v5 additions from merged PR6, before the v6 definition contract.
ALTER TABLE lesson_runs ADD COLUMN format TEXT NOT NULL DEFAULT 'legacy-v4';
DROP INDEX lesson_one_active;
CREATE UNIQUE INDEX lesson_one_active ON lesson_runs(learning,native,format) WHERE status IN ('generating','active','paused','unknown');
CREATE TABLE lesson_set_manifests(lesson_id TEXT PRIMARY KEY,request_fingerprint TEXT NOT NULL,name TEXT NOT NULL);
CREATE TABLE lesson_set_stages(id TEXT PRIMARY KEY,lesson_id TEXT NOT NULL,position INTEGER NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,choices TEXT NOT NULL,text TEXT NOT NULL,UNIQUE(lesson_id,position));
CREATE TABLE lesson_set_members(item_id TEXT PRIMARY KEY,stage_id TEXT NOT NULL,word_id TEXT,UNIQUE(stage_id,word_id));
CREATE TABLE lesson_set_exposure(lesson_id TEXT NOT NULL,word_id TEXT NOT NULL,generation INTEGER NOT NULL,revision INTEGER NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(lesson_id,word_id));
PRAGMA user_version=5;
