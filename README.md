# Wordgrove 🌱

A private vocabulary garden: collect words, review what is due, take a quiz, and practice with Sprout. One maintainable Next.js / TypeScript application, with local SQLite storage and a persistent LangGraph.js tutor.

**Single user, on your own machine, bound to `127.0.0.1`. This MVP is not designed for public or multiuser deployment.** There are no accounts, Docker services, Redis, vector databases, or hosted agent requirements.

## Run locally

Node **22 or newer** and npm are required. Verified here on macOS arm64 with Node **26.12.0**, npm **11.20.0**. Native `better-sqlite3` and `sharp` dependencies may require platform build tools when a prebuilt binary is unavailable. No Python application service is needed.

```sh
npm ci
npm run dev
```

Open **http://127.0.0.1:3000** (use this exact host, rather than `localhost`). For a production build:

```sh
npm run build
npm run start
```

Start with your own manually entered word, paste the labeled sample text in Plant words, or choose the six-word demo on the garden. The garden demo explicitly switches preferences to **English → Ukrainian**. Change the learning/native language pair in Preferences; other collections remain saved.

### Optional paid AI

Copy `.env.example` to `.env.local`, set **server-only** `OPENAI_API_KEY`, and restart. Never prefix keys with `NEXT_PUBLIC_` or commit them. Choose Live AI explicitly when importing or starting a new tutor conversation.

| Setting                                                           | Default          | Purpose                                                               |
| ----------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------- |
| `OPENAI_MODEL`                                                    | `gpt-4.1-mini`   | Structured text/image extraction and tutor tool calling               |
| `OPENAI_TRANSCRIPTION_MODEL`                                      | `gpt-transcribe` | Audio transcription; account availability must be checked             |
| `WORDGROVE_DATA_DIR`                                              | `./data`         | Persistent local directory, relative to the process working directory |
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` | Disabled         | Optional metadata tracing; all three must be configured               |

Provider models and availability can change. Both model IDs are configurable. Live integrations require a supported model, billing, and internet; a ChatGPT subscription does not configure this server key. This implementation has **not been tested with paid OpenAI credentials**. A failed live call returns an error and preserves your saved vocabulary; it never silently substitutes demo output.

## What works

- Paste up to 12,000 characters. Live extraction produces schema-validated terms, translations, examples, and parts of speech. Review/edit/select the preview before saving; language pairs are snapshotted and duplicate normalized words are skipped.
- Import one image or audio file, up to 5 MB. Images: static PNG/JPEG/WebP, at most 16 megapixels and 6000 pixels per side, decoded and stripped of metadata. Audio: WAV/MP3/M4A/WebM, readable duration of at most 120 seconds and an audio track. MIME and magic must match. Files require live AI; original files are not persisted.
- Add, search, edit, and delete vocabulary. Data and progress follow the selected language pair. Deleting a word preserves historical reviews, streak/XP events and accuracy; deleted words no longer appear in practice.
- Review at most ten due words per session. The server compares your translation with a stored expected answer; you choose Again/Hard/Good/Easy to describe recall effort. An incorrect answer always applies Again. Exact matching ignores case, Unicode compatibility, extra whitespace and terminal punctuation. Synonyms are not automatically accepted.
- Quiz at most ten saved words. Multiple choice uses saved translations; a one-option quiz uses typed answers. Scoring and schedule changes are authoritative on the server.
- A real StateGraph tutor loop (`model → tools → model`), with read-only saved-vocabulary/progress tools and file-backed synchronous checkpoints. Difficulty uses recorded review accuracy. Server-generated conversation IDs survive reload and process restart. Demo mode uses the same graph/checkpointer with clearly labeled scripted responses, without an API call.
- Speaking prompts use a selectable saved word. Browser speech recognition is detected, handles permission/errors and has a typed fallback; speech synthesis is optional. Text matching checks token/phrase presence only. **This is not phonetic pronunciation or grammar assessment.** Speaking does not award XP or adjust scheduling.
- Persisted practice events drive progress, daily quests, garden growth, streaks and XP. Streak dates use UTC. Planting awards 5 XP per new word; a correct practice answer awards 10, a miss 2. Dashboard metrics are for the current pair.

## Architecture and durability

```mermaid
flowchart LR
  UI[Responsive React garden] --> API[Next.js Node route handlers]
  API --> V[Strict validation and local Origin / Host guards]
  V --> APP[(wordgrove.sqlite · WAL)]
  V --> GRAPH[LangGraph StateGraph]
  GRAPH --> TOOLS[Read-only vocabulary / progress]
  TOOLS --> APP
  GRAPH --> CP[(tutor.sqlite · WAL checkpoints)]
  GRAPH --> MODEL[OpenAI · live mode only]
  V --> EXTRACT[Structured extraction / transcription]
  EXTRACT --> MODEL
  API -. metadata only .-> TRACE[Optional Langfuse OTel]
```

`lib/db.ts` owns schema v1, vocabulary, preferences, review/quiz sessions and items, attempts, progress events, tutor transcripts and local usage. `lib/tutor.ts` compiles with `SqliteSaver` at a persistent file path and `durability: 'sync'`. Checkpoints hold graph state; application tables hold authoritative learning records. Tools do not write learning state. A request-in-progress lock prevents overlapping turns for the same thread within the single Node process.

Practice sessions issue opaque item IDs and snapshot the word, translation and review version. One immediate SQLite transaction checks the expected answer, inserts a unique attempt, updates scheduling and adds XP. An identical retry returns the stored result. A changed answer/rating retry is rejected. Overlapping sessions become stale after another review; term/translation edits and deleted words also invalidate old items. Sessions expire after 24 hours.

The scheduler is deliberately small and inspectable, not a calibrated FSRS implementation. Again schedules ten minutes; Hard uses at least one day and 1.2× the last interval; Good uses at least one day and the ease factor; Easy uses at least four days and a larger factor. Ease remains between 1.3 and 3.0. Quiz correctness applies Good or Again.

Keep `wordgrove.sqlite` **and** `tutor.sqlite` in the same durable data directory across restarts. To back up safely, stop the server, copy the entire directory (including any WAL sidecars), then restart. For a completely fresh garden, stop and point `WORDGROVE_DATA_DIR` to a new directory. There is no in-app destructive reset. Future schema versions need explicit migrations; do not replace databases with older versions.

## Limits, privacy and costs

Manual entry, saved-word review/quiz and labeled demo extraction/tutor are local and require no paid model. Demo extraction knows only six English → Ukrainian sample words; arbitrary text requires manual entry or live AI. The demo is an onboarding choice, never preloaded silently.

Live text/images/audio and live tutor conversation context are sent to OpenAI. Extracted vocabulary and tutor transcripts/checkpoints are stored locally; source uploads are held in memory for the request and discarded. No raw source text, image, audio, prompts, transcripts or keys are sent to application logs or optional traces. Your local files and backups remain sensitive. Browser speech recognition may use a separate browser/vendor service and need internet; real microphone/permission behavior has not been verified on physical devices.

All mutations require an exact `Origin: http://127.0.0.1:<port>` matching the loopback Host; missing/null/cross-origin headers are rejected. API reads also validate Host. Browser fetch supplies Origin for mutations; CLI clients must supply it explicitly. This policy helps prevent browser-originated local requests; it is **not** authentication against other local programs. Do not expose the port through tunnels/proxies or run multiple server processes against this MVP.

Budgets: one concurrent extraction, one active tutor turn per conversation, a 55-second graph timeout, 25-second model-call timeout with no automatic retries, at most three model calls and six tool calls per tutor turn, 650 output tokens per tutor call, and a 12,000-token input check. Tutor history is limited to four complete human turns with complete tool-call/result groups; saved vocabulary tools return at most twelve words. Extraction output is capped at 2,400 tokens / twenty words, with a 30-second deadline; transcription has a 30-second deadline. An aborted request can still incur provider charges. No hard dollar quota is implemented; set provider account budgets.

Optional Langfuse JS v6 / OTel initializes once server-side. Only `wordgrove:` observations are exported, with content/media upload disabled. Generation spans contain model, actual timing and input/output usage; tutor run/tool spans contain names, durations and counts. Local usage shows the latest fifty operation records; transcription token zeros do not represent duration billing. Local logging and tracing failures fail open and never replace a successful model result with a telemetry error. **Credentialed Langfuse export is unverified**; tests cover its processor with a mock exporter, metadata/timing/usage attributes, disabled configuration and exporter/database failures. No stale hardcoded cost estimator is included.

## Verification

```sh
npm run typecheck
npm test
npm run build
npm run test:e2e
npm audit --omit=dev
```

Browser tests use a fresh isolated directory under ignored `test-artifacts/` and a production server at **127.0.0.1:3101**, separate from the normal garden on 3000. The default browser is installed Google Chrome. On a fresh machine without Chrome:

```sh
npx playwright install chromium
PLAYWRIGHT_CHANNEL=chromium npm run test:e2e
```

Playwright artifacts, SQLite files, `.env*` (except the example), build output and dependencies are ignored. See [verification notes](docs/verification.md) for results and explicit unverified integrations. Unit tests create isolated temporary directories; the restart test launches **two different Node processes** against the same files and server-issued thread, then checks both application data and earlier context recovered from the graph checkpoint.

## Roadmap and limitations

1. Credentialed, opt-in provider integration smoke tests and physical-device microphone testing.
2. More language-pair demo fixtures, editable accepted-answer variants, and import source collections.
3. Calibrated scheduling, richer progress views, export/restore UI and versioned schema migrations.
4. Streaming tutor replies, transcript management and context summaries for long conversations.
5. If public/multiuser deployment is ever needed: separate design work for authentication, authorization, quotas, tenant isolation and a production database. The current local app is not that deployment architecture.

Official integration references: [LangGraph persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence), [OpenAI structured output](https://developers.openai.com/api/docs/guides/structured-outputs), [OpenAI file transcription](https://developers.openai.com/api/docs/guides/speech-to-text), [Langfuse SDK](https://langfuse.com/docs/observability/sdk/overview).
