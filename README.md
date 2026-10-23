# Wordgrove

Local vocabulary practice with Pippa, a small chicken companion. Collect words, recall due translations, take quizzes, write sentences and practice with a persistent tutor.

**Single user, one Node process, bound to `127.0.0.1`. This MVP is not a public or multiuser service.**

## Setup

Use Node 22+ and npm (verified on macOS arm64, Node 26.12.0 / npm 11.20.0). Native SQLite/image dependencies may need platform build tools.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3000. For production: `npm run build`, then `npm run start`. Data lives in `./data`; set `WORDGROVE_DATA_DIR` to another persistent directory if needed. Keep both `wordgrove.sqlite` and `tutor.sqlite`. Stop the server before copying the entire data directory for backup.

Manual entry, reviews, quizzes, expression practice and clearly labeled demo extraction/tutor are free and keyless. Choose the six-word English → Ukrainian sample explicitly, or add your own words. Language collections and Pippa’s wardrobe are scoped to the selected learning/native pair.

For optional paid AI, copy `.env.example` to `.env.local`, set server-only `OPENAI_API_KEY`, and restart. Never use a `NEXT_PUBLIC_` key. `OPENAI_MODEL` defaults to `gpt-4.1-mini`; `OPENAI_TRANSCRIPTION_MODEL` defaults to `gpt-transcribe`. Both are configurable and account availability must be checked. Live failures return errors; demo output is never silently substituted.

## Features

- **Words:** manual entry, search, edit/delete, pasted-text extraction and preview/edit/select/dedupe before saving. Live image/audio import accepts one validated file up to 5 MB. Images are static PNG/JPEG/WebP, at most 16 MP and 6000 px per side; audio WAV/MP3/M4A/WebM must be readable and at most 120 seconds. Uploads require live AI and are not stored.
- **Practice:** up to ten due words, typed translations and Again/Hard/Good/Easy ratings. The server grades stored expected answers, owns schedules and prevents duplicate/conflicting submissions. Incorrect answers apply Again. Matching normalizes case, whitespace, Unicode and terminal punctuation; it does not infer synonyms. Quiz mode uses saved vocabulary and also updates the existing schedule. Tap a multiple-choice answer to submit immediately, read the server-graded feedback, then press Continue. A one-choice quiz keeps typed answers.
- **Speak:** use a server-issued saved-word prompt in a sentence. Typed practice and browser transcripts are equally untrusted text. Validation checks Unicode word/phrase inclusion and two additional alphabetic tokens, not grammar or pronunciation. Unsupported/denied microphone access keeps typing available; browser recognition may use a vendor service.
- **Tutor:** Pippa’s clearly scripted demo or explicitly selected live AI, with saved vocabulary/progress tools and durable conversations. Reload and actual process restart retain context.
- **Progress and wardrobe:** real persisted practice history, permanent optional cosmetics and pair-specific outfit selection. Plain Pippa, bonnet and neckerchief are available immediately. Each server-graded quiz result gives Pippa a brief happy hop or curious sway, retaining her selected outfit with matching happy/raised-wing and curious-arm frames. One-shot feedback never delays Continue; reduced motion suppresses both movement and temporary frames. Active mobile quizzes keep compact Pippa beside feedback before Continue.

## Cosmetic rules

A word reaches a spaced-recall milestone after **three correct, server-graded due typed reviews on distinct UTC dates spanning at least seven elapsed days**, since its latest eligible incorrect review or Again rating. Quizzes, imports, XP and interval length do not qualify. Evidence begins with this version; old schedules are retained without guessed historical rewards.

One, five and fifteen distinct established words unlock the embroidered scarf, book satchel and ribbon bonnet. Meaning edits restart unearned evidence. A normalized term counts once per language pair, even after delete/re-add. Earned appearance survives mistakes, deletion and restart. This is a recall milestone, not proof of fluency; it grants no bonus XP.

Expression practice on three distinct UTC dates unlocks a flower, at most one credit per day. Typing and browser transcripts receive identical credit, never vocabulary mastery or verified-speech status. Retries cannot farm rewards.

## Architecture, privacy and limits

One Next.js/TypeScript Node app uses SQLite WAL application tables and a separate file-backed LangGraph `SqliteSaver` with synchronous durability. Additive schema v3 preserves populated v1 and prototype v2 data, schedules, transcripts and checkpoints. Existing `wordgrove` browser keys and thread IDs remain compatible.

```mermaid
flowchart LR
  UI[React practice UI] --> API[Next.js guarded routes]
  API --> DB[(SQLite WAL learning records)]
  API --> Graph[LangGraph model → tools → model]
  Graph --> CP[(SQLite tutor checkpoints)]
  Graph --> Tools[Read-only vocabulary / progress]
  Tools --> DB
  Graph --> AI[Optional OpenAI]
  API --> AI
  API -. metadata only .-> Trace[Optional Langfuse]
```

Every mutation requires an exact loopback Host/Origin match; missing/null/cross-site Origin is rejected. This is not authentication against other local programs. Do not expose the port through a proxy/tunnel or share the database between server processes.

Live sources and tutor context go to OpenAI. Saved vocabulary, transcripts/checkpoints, expression sentences and usage records stay on disk. Source uploads are discarded after the request. Raw prompts, transcripts, images, audio and keys are excluded from logs/traces. Optional Langfuse requires all three `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL`; tracing is metadata-only and fails open, as does local usage logging.

Tutor limits: 55-second run, 25-second model timeout, no automatic retries, at most three model calls/six tool calls, 650 output tokens per call and a 12,000-token input check. History retains complete turn/tool groups. Extraction accepts 12,000 text characters, at most twenty output words / 2,400 tokens and a 30-second deadline; transcription also has a 30-second deadline. Aborted calls may still cost money. Set provider budgets; there is no hard dollar quota.

## Verification and next steps

```sh
npm test
npx tsc --noEmit --incremental false
npm run check:assets
npm run build
npm run test:e2e
npm audit --omit=dev
```

E2E uses the normal `.next` production build, isolated fresh data and production port 3101. For a separate build, use the same `WORDGROVE_NEXT_DIST_DIR` override for build and E2E. Tests run with provider/tracing keys blank. It defaults to installed Chrome; alternatively run `npx playwright install chromium` and `PLAYWRIGHT_CHANNEL=chromium npm run test:e2e`. The focused interaction script requires a separately started fresh production server on 3102; see [verification](docs/verification.md).

Current results: **26 unit/restart tests, 20 E2E tests and 6 focused interaction scenarios pass**. Paid OpenAI, remote Langfuse export and physical microphone behavior remain unverified. Next steps are opt-in credentialed/device checks, accepted-answer variants and export/restore UI. See [asset/font provenance](docs/assets.md).
