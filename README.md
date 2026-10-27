# Wordgrove

Local vocabulary practice with Pippa, a small chicken companion. Collect words, recall due translations, take quizzes, write sentences and practice with a persistent tutor.

**Single user, one Node process, bound to `127.0.0.1`. This MVP is not a public or multiuser service.**

## Setup

Use Node 22.13+ (or Node 24+) and npm (verified on macOS arm64, Node 26.12.0 / npm 11.20.0). Native SQLite/image dependencies may need platform build tools.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3000. For production: `npm run build`, then `npm run start`. Data lives in `./data`; set `WORDGROVE_DATA_DIR` to another persistent directory if needed. Keep both `wordgrove.sqlite` and `tutor.sqlite`. Stop the server before copying the entire data directory for backup.

Manual entry, free lessons, reviews, quizzes, expression practice and sample words and scripted demo Tutor are free and keyless. Choose the six-word English → Ukrainian sample explicitly, or add your own words. Saved learning profiles have explicit **Learning language** and **Meanings in** choices. Use the compact header buttons on any page to switch; add Czech → English, English → English, or another supported pair without changing existing collections. Same-language meanings are definitions, while Review still grades the exact normalized saved meaning. Words, schedules, lessons, progress, Pippa’s wardrobe and Tutor conversations are journey-scoped; the server key and device-wide usage remain shared.

For optional paid AI, copy `.env.example` to `.env.local`, set server-only `OPENAI_API_KEY`, and restart. Never use a `NEXT_PUBLIC_` key. `OPENAI_MODEL` defaults to `gpt-4.1-mini`. `OPENAI_AUDIO_FEEDBACK_MODEL` defaults to `gpt-audio-1.5` for optional recording coaching. Models are configurable and account availability must be checked. Live failures return errors; demo output is never silently substituted.

## Profiles and switching

Adding a profile and opening it is atomic; choosing an existing pair reuses its ID. Existing durable language collections are discovered automatically. A lost or failed switch blocks learning until authoritative state is read; Retry synchronizes without resending the change. If the requested profile was not opened, the UI names the actual active journey and retains new-profile choices. Other tabs receive a notification and reconcile state; stale UI requests are rejected rather than redirected to another profile.

Legacy conversations had no language ownership. Upgrade binds them **once to the profile current at migration**, without inferring language from content or changing conversation/thread IDs, messages or checkpoints. Conversation/draft/focus browser keys are now profile-scoped. Legacy pointers migrate only after ownership validation; unmatched pointers remain available to their rightful profile. Worksheet UUID keys remain compatible. These are local learning journeys, not accounts or authentication.

Czech uses `cs-CZ` browser speech when supported. A missing matching voice leaves a text fallback; it never silently plays another language. Same-language extraction asks for definitions in the existing meaning field with no extra model call. Free lesson definition preparation remains explicit/manual when no matching definition exists.

## Spelling and sense during import

Live import assesses spelling and sense within the same bounded extraction call. Routine preview rows show just editable word, meaning and example fields. Corrected rows show one **Suggested spelling: original → final** line; optional **Why?** details hold the explanation. Confident corrections are prefilled before examples are written. Valid gender/inflection and proper names should be preserved, rather than changed to dictionary lemmas. Suggestions are advisory, not verified OCR, dictionary or grammar checks.

Fully structured rows with conflicting spelling assessments or unusable examples are returned for manual review without discarding valid sibling rows. Malformed, declined or incomplete responses remain rejected, with stage-specific guidance instead of a generic key/billing message. Nothing is retried automatically.

Unresolved entries show **Not included**, a plain explanation of why the meaning/example are blank, and the action to correct and select the word—or leave it out. Raw diagnostic reasons are hidden; genuine spelling suggestions retain optional explanations. Entries still start unselected with no invented meaning/example. Enter a word and meaning you have checked, then select the row manually. Editing a term/meaning hides the old suggestion/reason and clears the old example, with a short accessible hint. Final corrected/edited terms drive duplicate detection. Save stores only the usual word, meaning, example and part—assessment metadata stays in preview. Saved vocabulary is never rewritten by import. Saved cards omit routine source labels; demo entries retain a plain **Sample word** label.

## Examples at your level

In **Settings**, choose a self-assessed A1–C2 level for each profile, or leave it **Not set**. New live extraction, lesson content and Tutor turns use that profile's level as a ceiling for surrounding vocabulary and grammar. The target word may be new or harder. Content is **aimed at** the level, not CEFR-certified. Saved words and existing lessons are never rewritten by a level change; already prepared/paid requests retain their original level snapshot.

To improve an existing example, open **Words → Edit**, save any pending edits, then explicitly consent to **Generate example**. One bounded paid request makes a preview for the saved meaning and level. Review it, then **Apply example**; only the example changes, with no schedule, XP or cosmetic credit. Exact saved-word/phrase coverage is checked; meaning, naturalness and level remain approximate model judgments. Unknown generation outcomes are read back without automatic paid resend. Apply retries are idempotent, and edited/deleted words cannot receive stale previews. Discarding a preview makes no model call; another paid request needs fresh consent. Current level is shown before Generate; the preview retains its requested level and notes the current one if it differs. If the same call flags questionable spelling or sense, a concise saved advisory with optional **Why?** details offers no Apply action and exact retries do not spend again. Correct the saved word explicitly if needed; the generator never silently renames it.

## Features

- **Sets:** Words opens on reusable named sets, with **All words** always available. Create a title, add numbered Word/Meaning rows, save them together, then Learn. Desktop rows place Word and Meaning side by side, with compact choices beneath Meaning; mobile stays stacked. The opened set names its learning and meanings languages once beside the selected count. A set holds up to 100 shared saved Word IDs; the same word can belong to multiple sets with one meaning/review schedule. Remove from set only unlinks it; Delete set keeps its words. Editing a shared word in All words affects every set. Existing loose words are never assigned or moved automatically. New row drafts survive reload, and an unknown save keeps its exact request for readback/retry. Image/PDF import can explicitly target a set and atomically save/link selected words; saved duplicates reuse their original fields rather than overwrite them.
- **Words:** manual type/dictate entry with direct Save, search and edit/delete. Image/PDF imports retain preview/edit/select/dedupe before saving and accept one validated file up to 5 MB. PDFs use an isolated real parser (6-second deadline, 192 MB JS heap), at most ten pages, 2000 points per page side and 12,000 extracted/glyph characters; encrypted/corrupt files are rejected. Scanned pages are sent as PDF file input to live AI. PDF pages incur text/image token costs. Images are static PNG/JPEG/WebP, at most 16 MP and 6000 px per side. Vocabulary extraction rejects pasted-text/JSON and audio uploads, including spoofed image/PDF types. Uploads require live AI and are not stored.
- **Practice:** up to ten due words, typed translations and Again/Hard/Good/Easy ratings. The server grades stored expected answers, owns schedules and prevents duplicate/conflicting submissions. Incorrect answers apply Again. Matching normalizes case, whitespace, Unicode and terminal punctuation; it does not infer synonyms. Quiz mode uses saved vocabulary and also updates the existing schedule. Tap a multiple-choice answer to submit immediately, read the server-graded feedback, then press Continue. A one-choice quiz keeps typed answers.
- **Lesson:** choose an explicit ordered selection of **1–20 saved words** (default up to 10), optionally name this immutable learning run, then practise the whole set: translated overview → learning-language definition matching → banked worksheet → word-class columns → reading/listening → discussion. A named-set handoff keeps only its original selected option bank; a missing word is shown explicitly and blocks starting rather than silently shrinking the selection. Live preparation hides empty optional manual-definition inputs while retaining supplied drafts. Matching is a simultaneous two-column board. Fill all worksheet rows freely and press **Check answers once**, read every result, then Continue. Unsubmitted worksheet drafts survive reload; saved first answers, including mistakes, remain immutable. Free preparation uses exact-sense authored sample definitions or snapshot-specific saved/manual definitions; missing definitions require explicit entry or an explicit Live AI choice. Unsupported gaps use learning-language definitions, never native translations. Live content uses one bounded request and retains supplied definitions verbatim. Earlier translation boards and v4 lessons keep their original questions/receipts/cursor and explicit resume entries; start a new definition lesson only when you choose. Tutor receives the complete frozen set by validated run ID.
  **Meaning suggestions** are on by default and can be switched off in Settings, where their OpenAI transfer/cost notice appears once. Pausing in Word can read saved choices for free; a new paid lookup starts only after a fresh focus into its empty Meaning/Translation field and a 900ms pause. Typed, dictated or restored words can qualify, but mounting/restoring rows, dictation alone, setting-on and ordinary rerenders never start paid work. Typing your own meaning cancels the lookup. Choices are short clickable meanings without repeated notes or controls; a proposed spelling remains visible and changes Word only on an explicit choice. Nothing auto-fills or saves, and automatic results never steal focus. Browser dictation privacy is available in Settings and through the mic’s accessible description, without a standing paragraph in every form.

The browser keeps a durable pointer keyed by profile and exact trimmed NFC term (case/accents preserved). All rows, tabs and revisits share a deterministic v2 request ID, independent of later level changes. Cached owner reads happen before any POST; attempted/observed/unknown owners remain read-only automatically even after a later missing response. Exceptional Read/Retry uses the same ID/body, never a new paid request. The server also blocks a new v2 request over a legacy unconfirmed lookup, validates new IDs and preserves old v1 owner fingerprints, prompts, digests and frozen contexts. Successful legacy v1 results remain historical bookkeeping and are never shown as normal choices: Word-pause reads continue to the short v2 cache without paid intent. A resolved legacy Read also checks v2 for free; a cache miss focuses a status only for that explicit action. There is no new cache table or change to Word/SRS/rewards. Translation/model quality remains advisory; no live quality certification is claimed.

Manual Word dictation uses the learning-language browser locale (including Czech `cs-CZ`), requires no OpenAI key and makes no extraction/save request by itself. It inserts into the selected text or at the caret; the transcript stays editable. Stop waits for final text; closing/changing method or profile aborts old callbacks. Drafts longer than 100 characters remain visible and must be shortened before Save. Availability varies by browser, and its speech provider may receive audio; typing always remains available. See [SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition), [stop](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/stop) and [abort](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/abort). Tutor/Speak and opt-in recording coaching remain separate.

- **Speak:** use a server-issued saved-word prompt in a sentence. Typed practice and browser transcripts are equally untrusted text. Validation checks Unicode word/phrase inclusion and two additional alphabetic tokens, not grammar or pronunciation. Unsupported/denied microphone access keeps typing available; browser recognition may use a vendor service. Optional recording coaching accepts WAV/MP3 up to 2 MB / 30 seconds with explicit paid consent each send. Feedback is approximate model advice about the supplied file, never speaker identity, verified speech or mastery. Raw recordings are discarded, and coaching grants no rewards.
- **Tutor:** conversation-first layout with a compact language/Demo/Live header, small selected-outfit Pippa, draft-only prompt chips and one textarea/mic/Send composer. Options holds mode, focus and history; pending/failed vocabulary-set gates stay visible. Enter sends, Shift+Enter adds a line, and IME composition is preserved. Dictation finalization blocks sending or changing conversation until its final transcript settles. History opens at the latest message; new replies follow only when you are near the bottom. Demo is scripted, Live is explicitly selected and paid. Existing bounded frozen-pair tools, APIs and durable conversation/checkpoint IDs are unchanged; live grammar/pronunciation advice remains approximate.
- **Progress and wardrobe:** real persisted practice history, permanent optional cosmetics and pair-specific outfit selection. Plain Pippa, bonnet and neckerchief are available immediately. Each server-graded quiz result gives Pippa a brief happy hop or curious sway, retaining her selected outfit with matching happy/raised-wing and curious-arm frames. One-shot feedback never delays Continue; reduced motion suppresses both movement and temporary frames. Active mobile quizzes keep compact Pippa beside feedback before Continue.

UX recovery: import previews receive focus, pending import/edit controls stay fixed, empty search can be cleared, and saved-lesson/definition/skill lookup errors offer explicit Retry. Progress groups skills by word with detailed rules available on demand. Confirmed recording coaching remains visible while status refresh runs; a status read never resends audio.

## Lesson evidence and recovery

The new format always shows the whole translated list first. All subsequent matching/gap answers are **supported practice**: immutable per-word receipts and assisted evidence record mistakes without promoting them into independent recall counters. Word-class sorting and discussion are practice, not grammar mastery. Stage membership, meaning generations, source revisions and issued choice IDs are server-owned; equivalent duplicate meanings are accepted. Exact retries across stage movement read the original receipt, while changed payloads conflict. Worksheet batches validate every row and prior payload before one atomic write transaction; conflicting concurrent submissions adopt the authoritative saved answers rather than overwrite them. Unknown outcomes lock the full payload for exact retry. No set exercise changes legacy review schedules, XP or cosmetic authority. Unaided due recall remains in Review. Earlier v4 evidence and lesson behavior are retained for existing runs.

Paid generation/coaching jobs reserve an immutable payload before dispatch, with network calls outside database transactions. Never-sent preparation can resume or cancel. Dispatched interruptions become **unknown**: use saved-status readback, never automatic paid resend or a silent free substitute. Local idempotency cannot guarantee exactly-once provider billing.

## Cosmetic rules

A word reaches a spaced-recall milestone after **three correct, server-graded due typed reviews on distinct UTC dates spanning at least seven elapsed days**, since its latest eligible incorrect review or Again rating. Quizzes, imports, XP and interval length do not qualify. Evidence begins with this version; old schedules are retained without guessed historical rewards.

One, five and fifteen distinct established words unlock the embroidered scarf, book satchel and ribbon bonnet. Meaning edits restart unearned evidence. A normalized term counts once per language pair, even after delete/re-add. Earned appearance survives mistakes, deletion and restart. This is a recall milestone, not proof of fluency; it grants no bonus XP.

Expression practice on three distinct UTC dates unlocks a flower, at most one credit per day. Typing and browser transcripts receive identical credit, never vocabulary mastery or verified-speech status. Retries cannot farm rewards.

## Architecture, privacy and limits

One Next.js/TypeScript Node app uses SQLite WAL application tables and a separate file-backed LangGraph `SqliteSaver` with synchronous durability. Additive schema v10 preserves populated v1–v9 data, schedules, paid owners/results, transcripts and checkpoints. Reusable vocabulary sets/members and profile-owned mutation receipts are separate from frozen lesson sets. Revision CAS and atomic save/membership receipts protect concurrent changes; exact historical replay returns the current set (or deleted state), never restores removed membership. Each run has a format discriminator; global schema version never decides its grading behavior. Lesson receipts/evidence/schedules are separate from legacy SRS and cosmetics; monotonic meaning generations and source revisions protect edited prompts. Existing `wordgrove` browser keys and thread IDs remain compatible.

```mermaid
flowchart LR
  UI[React practice UI] --> API[Next.js guarded routes]
  API --> DB[(SQLite WAL learning records)]
  API --> Graph[LangGraph model → tools → model]
  Graph --> CP[(SQLite tutor checkpoints)]
  Graph --> Tools[Read-only vocabulary / skills / focus]
  Tools --> DB
  Graph --> AI[Optional OpenAI]
  API --> AI
  API -. metadata only .-> Trace[Optional Langfuse]
```

Every mutation requires an exact loopback Host/Origin match; missing/null/cross-site Origin is rejected. This is not authentication against other local programs. Do not expose the port through a proxy/tunnel or share the database between server processes.

Live sources and tutor context go to OpenAI. Saved vocabulary, transcripts/checkpoints, expression sentences and usage records stay on disk. Source uploads are discarded after the request. Raw prompts, transcripts, images, audio and keys are excluded from logs/traces. Optional Langfuse requires all three `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL`; tracing is metadata-only and fails open, as does local usage logging.

Manual meaning suggestions: one call, 450 output tokens / 30-second deadline; lesson generation: one call, 4,200 output tokens / 30-second deadline; audio coaching: 600 output tokens / 30 seconds. Browser TTS never autoplays or falls back to another language; local voices are preferred. Tutor limits: 55-second run, 25-second model timeout, no automatic retries, at most three model calls/six tool calls, 650 output tokens per call and a 12,000-token input check. History retains complete turn/tool groups. Image/PDF extraction returns at most twenty output words / 2,400 tokens with a 30-second deadline; parsed PDFs are capped at 12,000 text characters. Aborted calls may still cost money. Set provider budgets; there is no hard dollar quota.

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

Latest follow-up: **14 targeted production browser tests, build/typecheck**. The prior PR19 baseline remains **108 unit/media/migration/restart tests, 85 full production E2E tests and 23 native asset checks**; unchanged backend/assets were not rerun for this component-only fix. See [verification](docs/verification.md). Provider/speech behavior was stubbed; paid OpenAI, remote Langfuse export and physical microphone behavior remain unverified. See [asset/font provenance](docs/assets.md).

Lesson sizing: **10 is a short-session product default**, **20 is the existing lesson/generation bound**, and **100 is an operational saved-set capacity**. These are distinct from a scientifically optimal pack size. [Nakata and Webb’s study](https://doi.org/10.1017/S0272263115000236) compared 4/10/20-item learning with spacing controlled and found little size effect when spacing was equivalent. The title + term/definition editor and selectable suggestions take interaction cues from [Quizlet’s official creation flow](https://help.quizlet.com/hc/en-us/articles/360029780752-Creating-flashcard-sets); Wordgrove reuses saved lookups; new paid suggestions follow a deliberate empty-Meaning focus and pause, not each keystroke.
