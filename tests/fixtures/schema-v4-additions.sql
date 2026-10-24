-- Frozen from e86a9cf lib/lesson-store.ts; populated before the v5 migration.

      CREATE TABLE IF NOT EXISTS word_meanings(word_id TEXT PRIMARY KEY,generation INTEGER NOT NULL,term TEXT NOT NULL,translation TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS lesson_runs(id TEXT PRIMARY KEY,request_id TEXT NOT NULL UNIQUE,learning TEXT NOT NULL,native TEXT NOT NULL,mode TEXT NOT NULL,status TEXT NOT NULL,targets TEXT NOT NULL,content TEXT,cursor INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL,updated INTEGER NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS lesson_one_active ON lesson_runs(learning,native) WHERE status IN ('generating','active','paused','unknown');
      CREATE TABLE IF NOT EXISTS lesson_steps(id TEXT PRIMARY KEY,lesson_id TEXT NOT NULL,position INTEGER NOT NULL,definition TEXT NOT NULL,UNIQUE(lesson_id,position));
      CREATE TABLE IF NOT EXISTS lesson_exposures(step_id TEXT NOT NULL,kind TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(step_id,kind));
      CREATE TABLE IF NOT EXISTS lesson_receipts(step_id TEXT PRIMARY KEY,lesson_id TEXT NOT NULL,payload TEXT NOT NULL,result TEXT NOT NULL,created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS lesson_skill_evidence(id TEXT PRIMARY KEY,word_id TEXT NOT NULL,generation INTEGER NOT NULL,learning TEXT NOT NULL,native TEXT NOT NULL,skill TEXT NOT NULL,lesson_id TEXT NOT NULL,step_id TEXT NOT NULL UNIQUE,prompt_version INTEGER NOT NULL,first_attempt INTEGER NOT NULL,hinted INTEGER NOT NULL,exposed INTEGER NOT NULL,correct INTEGER NOT NULL,independent INTEGER NOT NULL,created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS word_skills(word_id TEXT NOT NULL,generation INTEGER NOT NULL,skill TEXT NOT NULL,learning TEXT NOT NULL,native TEXT NOT NULL,successes INTEGER NOT NULL DEFAULT 0,failures INTEGER NOT NULL DEFAULT 0,due INTEGER NOT NULL,last_credit INTEGER,last_seen INTEGER NOT NULL,last_correct INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(word_id,generation,skill));
      CREATE TABLE IF NOT EXISTS audio_prompts(id TEXT PRIMARY KEY,learning TEXT NOT NULL,native TEXT NOT NULL,target TEXT NOT NULL,prompt TEXT NOT NULL,created INTEGER NOT NULL,expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS paid_jobs(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,operation TEXT NOT NULL,revision TEXT NOT NULL,payload_digest TEXT NOT NULL,learning TEXT NOT NULL,native TEXT NOT NULL,targets TEXT NOT NULL,state TEXT NOT NULL,created INTEGER NOT NULL,dispatched INTEGER,result TEXT,request_id TEXT,error TEXT,UNIQUE(owner_id,operation,revision));

ALTER TABLE word_meanings ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE word_meanings ADD COLUMN example TEXT NOT NULL DEFAULT '';
ALTER TABLE word_meanings ADD COLUMN part TEXT NOT NULL DEFAULT '';
UPDATE word_meanings SET example=(SELECT example FROM words WHERE id=word_id),part=(SELECT part FROM words WHERE id=word_id);
PRAGMA user_version=4;

INSERT OR IGNORE INTO word_meanings(word_id,generation,term,translation,revision,example,part) SELECT id,0,term,translation,0,example,part FROM words;
