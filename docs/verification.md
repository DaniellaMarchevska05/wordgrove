# Verification — 2026-10-22

Environment: macOS arm64, Node 26.12.0, npm 11.20.0; system Google Chrome. Implementation branch: `feat/silver-lacewing` (final product is Wordgrove with Pippa).

| Check                                       | Final result                      |
| ------------------------------------------- | --------------------------------- |
| `npm test`                                  | 26 passed, 0 failed               |
| `npx tsc --noEmit --incremental false`      | Passed                            |
| Production build                            | Passed                            |
| `npm run test:e2e`                          | 9 passed, 0 failed (10.7 seconds) |
| `node tests/pippa-interactions.browser.mjs` | 6 scenarios passed                |
| `npm audit --omit=dev --audit-level=high`   | 0 vulnerabilities                 |

Production build command:

```sh
WORDGROVE_NEXT_DIST_DIR=.next-pippa-prod \
WORDGROVE_DATA_DIR=./test-artifacts/pippa-build \
OPENAI_API_KEY= LANGFUSE_PUBLIC_KEY= LANGFUSE_SECRET_KEY= \
NEXT_TELEMETRY_DISABLED=1 npm run build
```

## Coverage

- **Unit/restart:** authoritative scheduling/scoring, duplicate/conflicting/stale attempts, validation/security/media bounds, tool/history limits and metadata tracing failures. Eleven companion tests cover due-only temporal evidence, seven-day spacing, Again/misses, clock rollback, meaning edits, pair isolation, permanent unlocks, delete/re-add, expression token matching, daily limits and replay. No quiz/XP/interval-based mastery.
- **Migration:** populated v1 and additive prototype v2 fixtures each pass through three distinct Node processes. All nine original tables (plus v2 sentinel tables) retain their exact rows at migration; schedules, XP, usage and transcripts survive. The actual prior `SqliteSaver` checkpoint retains a phrase absent from UI transcripts. New evidence, selected outfit and permanent rewards survive deletion and another process restart. No destructive reset or version downgrade.
- **Nine production E2E tests:** real text import/select/save/dedupe, CRUD, review, quiz, tutor reload/context, mobile/manual entry, strict Host/Origin and forged-field rejection, same-item concurrency, fresh-pair expression credit exactly 0→1, stale/conflicting requests, keyless live errors, wardrobe persistence, keyboard focus/held Enter, reduced motion, mocked microphone denial/transcript editing, lost committed responses with exact retries, expired one-word prompt recovery and blocked language synchronization through slow/failed/lost responses. No new provider usage records during free expression/outfit operations.
- **Six focused interactions:** empty-state add/save, release controls before secondary refresh, typed recall/rating and saved expected answer/due date, committed-response loss/exact retry, quiz focus, compact mobile action reachability and native wardrobe Escape/focus restoration. This runs against fresh isolated production port 3102 and refuses populated data.
- **Independent review:** reviewer independently passed 26 tests/typecheck and parsed the final Playwright report (9 expected, 0 unexpected/flaky/skipped). Lead independently exercised wardrobe/reload, all seven mobile screens without overflow, focus/reduced motion, mocked speech permission/transcript editing, uncertain retries, expiry recovery and quiz keyboard behavior. Reviewer independently browser-verified language synchronization; lead source-reviewed it. No observed page errors.

E2E starts its own production server at `127.0.0.1:3101` with timestamped ignored data and blank provider/tracing keys. Focused checks used a separate fresh production server:

```sh
WORDGROVE_NEXT_DIST_DIR=.next-pippa-prod \
WORDGROVE_DATA_DIR=./test-artifacts/pippa-interactions-FRESH-NAME \
OPENAI_API_KEY= LANGFUSE_PUBLIC_KEY= LANGFUSE_SECRET_KEY= \
NEXT_TELEMETRY_DISABLED=1 npm run start -- --port 3102
# In another terminal:
node tests/pippa-interactions.browser.mjs
```

## Limits and preservation

No credentialed OpenAI calls or remote Langfuse export were tested. Tracing tests use the real processor with a mock exporter. Browser speech mocks prove UI/error handling, not physical microphone capture, pronunciation or vendor recognition quality. Compact viewport testing is not a physical mobile-keyboard test. This remains a single-process loopback app.

Real `./data`, `.env.local` and the preexisting user server on 3000 were untouched. Preview 3300 uses its existing isolated `test-artifacts/silver-v0` data. Atlas work is archived locally, not shipped. The original user-generated `next-env.d.ts` diff is preserved separately in stashes and `/tmp/lantern-atlas-preserved-next-env.patch`; it is excluded from the implementation commit. Environment files, databases, build output and browser artifacts are ignored.

## Approved baby-chick asset update — 2026-10-22

This later visual-only update replaces Pippa’s artwork with the approved yellow baby chick. Outfit IDs, rewards, APIs and databases are unchanged. The earlier full-suite results above remain the baseline; this round ran the affected checks only:

- Production rebuild and nonincremental typecheck passed.
- Targeted production Playwright: **2/2 passed** (`--grep 'wardrobe persistence|mobile navigation'`), including wardrobe/reload, keyboard/focus, mobile overflow and actual reduced-motion sprite-path checks.
- Focused interaction script: **6/6 passed** on a fresh isolated production3102 database.
- Native asset checks: all nine PNGs are48×48, use alpha0/255 and at most 11 colors, retain transparent margins and share foot row42 (pleased hop row40). One common export scale preserves body registration.
- Actual browser probes passed StrictMode cleanup, a still plain frame during reduced-motion welcome and cancellation of an active hop when the preference changes. The first live-change probe missed the brief260ms frame; a request-synchronized probe observed the active frame and passed.
- Lead independently verified192/144/96px integer display scales, pixelated rendering, bonnet/reload persistence, mobile390px without overflow, Escape/focus restoration and reduced-motion plain-frame stability with no hop request/page errors.

No paid integration, physical microphone, backend migration or new gameplay claim is added. Production3300 retains the same isolated preview data; user3000/data/env and the preserved original next-env diff remain untouched.

## Exact face correction — 2026-10-23

Asset-only correction: all eight open-eye variants now match the original Gingham face patch exactly; hop uses clean closed arches with the same beak/blush and its existing two-pixel lift. `npm run check:assets` passed all nine sprites. A separate before/after pixel comparison confirmed exactly 180 changed pixels, all inside the face mask, with identical alpha and all outside pixels preserved; Gingham changed 0 pixels and palettes remain at most 11 colors. Before/after native 48/192 contact sheets and actual desktop/mobile UI captures are retained in ignored `test-artifacts/pippa-face-fix/`.

Production rebuild, nonincremental typecheck and the two affected production Playwright tests passed (wardrobe/reload, keyboard/focus, mobile and actual reduced-motion frame checks). No backend, gameplay or data changes; the earlier full-suite results remain separate baseline evidence.

## Instant quiz feedback — 2026-10-23

New branch `feat/quiz-instant-feedback` starts from merged `origin/main` (`776e4b1`). Multiple-choice answers are native buttons that immediately submit the clicked value; only the server response decides correct/incorrect feedback. Continue advances once, without an automatic timer. Unknown outcomes lock choices and retry the same immutable item/answer/rating. Typed review/rating and one-choice typed quiz remain functional. Backend, schema and Pippa assets are unchanged.

- Final production build and nonincremental typecheck passed using isolated `.next-quiz-prod`; initial verification kept the prior `.next-pippa-prod` build intact. Playwright now defaults to canonical `.next`, with `WORDGROVE_NEXT_DIST_DIR` available as an explicit build/test override.
- Full production E2E: **14/14 passed (15.1 seconds)**, including the original nine flows plus immediate correct/wrong grading and revealed answer, normalized-equivalent option styling, exactly one POST, synchronous duplicate/held-key guards, Space/Enter focus, one Continue, delayed save, lost committed response/exact retry, refresh503 saved truth, single-choice fallback and a 195-character unbroken translation at 390px before/after grading. Feedback space is reserved from visible options; choices and expected-answer text wrap without moving Continue within a question.
- Focused interaction scenarios: **6/6 passed** on a fresh isolated 3102 database. Existing unit/migration/restart suite: **26/26 passed**. `npm run check:assets`: **9/9 passed**.
- The first new-test run used unsupported language fixtures and a viewport-relative position assertion; those test issues were corrected. A separate long-text probe found actual expected-answer overflow; wrapping/min-width constraints and a supported-length mobile regression now cover the fix.

The shared 3300 preview now runs the verified quiz build as detached PID 55935, with its existing isolated `test-artifacts/silver-v0` data and blank provider/tracing keys. User 3000/data/env and original generated-file backups remain preserved. No paid integration or physical microphone claim is added.

Lead independently verified the final 3300 UI: one correct click sends exactly one answer POST and shows saved feedback; one Continue reaches word 2; a wrong click shows the selected red choice, green correct choice and translation. Continue document position remains unchanged, first-choice/Continue focus is correct, mobile width is 390, reduced-motion transition is 0s and page errors are empty. Shared isolated demo practice gained two quiz answers during this check.

Independent review found pointer retargeting: a double-click on Continue could put its trailing click onto a taller next question’s choice. Both Continue and choices now reject `detail > 1`, while keyboard `detail: 0` remains valid. The added coordinate regression uses 195-character Cyrillic translations plus unique suffixes, records event-time targets/detail/coordinates, and proves a trailing detail 2 event reaches a NEW choice with no extra POST at desktop/mobile mouse and emulated touch. Reviewer independently confirmed the fix and deliberate keyboard activation, held keys, immutable retry/refresh503 and 200-character mobile wrapping. This is Chrome touch emulation, not a physical-device claim.

## Pippa quiz reactions — 2026-10-23

Branch `feat/pippa-quiz-reactions` starts from merged main (`196a0c8`). Each confirmed quiz item/verdict starts one 240 ms pixel-step reaction: plain Pippa uses happy/curious sprites, while selected outfits stay visible. Item scope and a generation guard cancel old frames/timers on Continue, end, navigation or replacement. Primitive item/verdict dependencies and consumed IDs prevent refresh/retry replay. Welcome/session/milestone motion shares the same coordinator, without overlap. Reduced motion gates both frames and CSS, cancels live, and does not replay consumed answers when re-enabled. No backend, schema, reward or asset changes.

- Full production Playwright: **19/19 passed (24.6 seconds)** — the prior fourteen flows plus consecutive correct/correct and wrong/wrong reactions; no reaction during pending/HTTP503/lost response; exact retry recovery once; delayed count refresh without replay; Continue before completion, new reaction surviving the prior timer deadline, end/navigation cleanup, outfit/reload persistence, and initial/live reduced motion with mobile keyboard focus.
- Production build, nonincremental typecheck and all **9 native asset checks passed**. The earlier 26 unit/restart results remain baseline evidence; this UI-only round adds no backend tests.
- Independent development React StrictMode probe observed two setups/one cleanup: cold verdict and welcome each reacted once and settled; consecutive items, stale timer cancellation, reduced motion and active unmount passed without page errors.

Production uses the separate `.next-reactions-mobile-prod` build. Detached preview `127.0.0.1:3300` (PID 58611) retains `test-artifacts/silver-v0` and blank provider/tracing keys. The isolated dev probe used port 3304 and `.next-reactions-dev`. User 3000, real data/env and the original unstaged generated-file diff remain preserved. No physical-device or paid-provider claim is added.

Lead real-server Chrome verification passed on the shared isolated demo: four consecutive correct/correct/incorrect/incorrect results produced exactly four answer animation starts and the intended sprites. Computed movement stayed on integer pixel steps without rotation/scale; Continue immediately cancelled an active wobble. Pippa was visible in that sampled mobile 390px interaction, and page errors were empty. Only ordinary quiz attempts were recorded; reactions add no learning events or rewards.

Independent production probes also passed outfit-preserving rapid Continue (first reaction cancelled before completion, next reaction ran its full 240 ms), blocked/failed count refresh without holding Continue, pending503/lost receipt with one recovered reaction, navigation cleanup and reduced motion including a selected scarf. The initial two-short-choice mobile case exposed a below-fold mascot. This is fixed with an active-quiz-only in-flow grid: the same mounted Pippa sits at native 48→96 beside feedback before Continue, with captions hidden and the accessible wardrobe label retained. The nineteenth regression samples the full image bounds during correct and incorrect reactions at 390×844, confirms the same aside DOM node across questions, and checks wardrobe Escape/focus. The full suite also covers mobile typed fallback at 96 px, long translations, four-option flow, reduced motion and the existing real-pointer guards. Review/desktop layout is unchanged; no overlay, forced scrolling, duplicate component or reaction refactor was added.

Lead rechecked the actual updated production CSS without injection: both verdicts in the two-choice 390×844 case kept the full 96 px sprite visible before Continue, with two-pixel motion steps, the same mounted trigger across questions, retained Gingham outfit, no overflow/page errors, and working wardrobe Escape/focus restoration.

## Complete reactions for every outfit — 2026-10-23

This PR4 correction adds fourteen versioned correct/incorrect PNGs from existing native hop/curious bases and explicit garment masks. All seven outfits now retain both their costume and the complete expression/body/wing pose. Nine original PNGs remain byte-identical; no generation call, coordinator/timer, grading, schema or reward change was made. Independent native/visual audit approved all fourteen frames, including repaired narrow bow/bonnet edges and enclosed interior.

- Full production E2E: **20/20 passed (29.1 seconds)**. The new all-outfit pass rendered/decoded all fourteen URLs, with real session/grading APIs and only cosmetic availability/selection mocked; no fake learning rewards or plain flashes. Existing retry, Continue, mobile, reduced-motion/no-frame requests and pointer guards also pass.
- Production build and nonincremental typecheck passed in isolated `.next-outfit-poses-prod`. `npm run check:assets` passes the original **9** checks plus **14** reaction checks; neutral source hashes, faces, palette, binary alpha, registration and base pose outside garment masks are enforced. No backend test expansion.
- Current detached preview: `http://127.0.0.1:3300`, PID 59868, same isolated preview data and blank keys. User 3000/data/env and original generated-file backups remain preserved. Credentialed/provider and physical-device limitations are unchanged.

## Adaptive lessons — current implementation, 2026-10-23

Branch `feat/adaptive-lessons` begins at merged main `e0973b3`. Additive v4 adds immutable pair/meaning/source snapshots, ordered steps, atomic first-answer receipts, separate recognition/recall/use schedules, and paid-job state. No lesson path calls legacy `submitPractice` or cosmetic `recordRecall`. Completed mistakes remain in history; supported answers do not become independent recall. Paid interrupted work is unknown, never automatically resent.

Final verification: **47/47 unit/media/migration/restart tests** and **28/28 production Playwright tests passed (36.3 seconds)**, with no failures, flakes or skips. Production build in `.next-lessons-prod` and nonincremental typecheck passed. The browser suite includes all twenty existing flows plus full lessons, single-tap reading/readback failure, API forgery/concurrent receipts, terminal/pre-dispatch recovery, browser dictation, delayed indexed final results, held Enter recall, and exact keyboard retry after a lost committed answer. The retry regression waits for the retry button to become enabled before keyboard activation; native `press` does not itself wait for readiness. No artificial wait or UI delay was added.

Unit coverage includes full-state scheduling beyond twenty words, current weakness recovery, old-generation exclusion, source revisions, same-day/clock-regression rules, atomic receipt/evidence rollback, hint/exposure classification, invalid live structured output, offline large-library tokenizer budget, and edit/delete after paid reservation but before dispatch. Populated v1/v2/v3 upgrade tests compare original tables, companion rows and actual checkpoint records before new work, then resume partial lessons and interrupted jobs in a new Node process.

The lead independently traversed a real 24-step keyless mobile lesson on isolated 3400: all twelve step kinds, completion, no overflow/page errors, and unchanged words/schedules/XP. This found a redundant ungraded acknowledgment; reading/practice now saves and advances with one Continue, retaining saved truth if readback fails. Graded answers retain feedback then Continue. Native Pippa assets are unchanged; all **9 + 14** checks pass. Dependency audit reports zero vulnerabilities.

Provider tests use stubs, never credentialed OpenAI. Audio request tests check actual `input_audio` construction, WAV duration/size/type, immutable prompt generation/revision, consent, reserve/dispatch/readback, stale reserved prompts and unknown outcomes; coaching grants no learning evidence. PDF tests invoke the isolated PDF.js parser on text/scanned, malformed/encrypted/truncated, oversized, page-count and text-bound fixtures. Browser dictation/TTS are mocked where service behavior matters; no physical microphone, real pronunciation quality, paid provider availability or credentialed Langfuse-export claim is made.

Official provider contracts checked: [PDF/file inputs](https://developers.openai.com/api/docs/guides/file-inputs), [audio Chat Completions](https://developers.openai.com/api/docs/guides/audio-chat-completions), and [PDF.js API](https://mozilla.github.io/pdf.js/api/draft/api.js.html). Model assessment remains approximate advice, not verified learning authority.

Final preview: `http://127.0.0.1:3300` serves `.next-lessons-prod` from a detached runtime, retaining `test-artifacts/silver-v0` with blank provider/tracing keys. User 3000, real data/env and original next-env backup/stash remain untouched. The temporary 3400 development preview was stopped for generated-file cleanup.

Lead final real production 3300 mobile smoke passed: three cold recalls checked with Enter; held Enter stayed on feedback; one Continue advanced context directly to the next card. Pause → reload → reopen Lesson → Resume restored the exact step ID. Words, due dates, intervals and XP stayed unchanged; width remained 390 with no page errors. The shared isolated preview is left at its active lesson for the learner to resume.

## Whole vocabulary sets — 2026-10-24

Branch `feat/vocabulary-set-lessons` starts from merged main `e86a9cf`. The teaching sequence follows the user-provided worksheet’s structure (full list, simultaneous matching, banked gaps, word classes, discussion), without publishing the PDF or importing its inconsistent spelling/forms as answer keys. New runs freeze the exact selected 1–20 IDs/order and use `set-v1`; old `legacy-v4` runs retain their contents, cursor, receipts and explicit resume entry. The active-run index is scoped by format so a new set never silently replaces an old saved run.

Each board has one server-issued receipt/evidence unit per selected word. The overview acknowledges exposure for the complete set; all new recognition/recall evidence is exposed/supported with independent=0. Word skills, canonical SRS, XP and cosmetics are unchanged. Equivalent meaning labels grade by their issued value rather than arbitrary ID equality. Exercise-local inflected answers do not change global SRS answer rules. Format checks precede state mutations; historical continuation checks the original discussion payload before returning readback.

Final complete unit/media/migration/restart suite: **54/54 passed**. It includes one-/ten-/twenty-word coverage, ordered fingerprints, out-of-order and conflicting receipts, equivalent meanings, foreign/future items, edit-away/back/deletion, wrong-format state mutation rejection and complete server-resolved Tutor set context. Populated v1–v4 upgrades use three distinct processes each, compare old rows/checkpoints before new work, resume a partial matching board, and preserve the original v4 recall step. Production build and typecheck passed in isolated `.next-sets-prod`; all **23** native assets and dependency audit (zero findings) pass.

Final production browser suite: **33/33 passed (42.5s; zero failures/flakes/skips)**: twenty original flows, eight explicitly resumed legacy-lesson flows and five whole-set flows. The final pure word-class helper edit maps phrasal verb/verb phrase and proper noun/noun phrase to their parent categories; mixed/unknown stays explicit. Its semantic regression and the final source build/typecheck passed after this browser report, with no later UI changes. Service-sensitive tests use stubs and blank credentials; no credentialed OpenAI, physical microphone, pronunciation-quality or remote Langfuse-export claim is added.

The handoff regression holds complete-set lookup pending, then returns 503: both button and Enter paths create zero paid conversations/turns, retain draft/pointer, and send the correct setId only after explicit successful Retry. It also clears pending context before a late response and verifies the banner stays absent. The test mode selector uses its combobox role and reply assertion includes the existing speaker-label wrapper; these were fixture/locator corrections, not product fallbacks.

Lead real 3500 mobile traversal passed all ten words across matching, gaps and sorting (30 per-word receipts), retained one deliberate first mistake and a partial three-row worksheet reload, read all ten terms and handed the complete set to the scripted Tutor. Words/schedules/XP stayed unchanged; no overflow or page errors. Independent keyboard probes passed Tab/Enter/Space handoff, next-unresolved focus and held-key protection; coordinate mouse/touch trailing clicks caused no extra POST. Independent Tutor probes passed pending/503 blocking, preserved draft/pointer, explicit retry with correct setId, and late-clear generation safety. All probes used isolated preview data or mocked writes.

Final detached 3300 uses `.next-sets-prod` and the existing `test-artifacts/silver-v0` with blank keys. Cutover compared the live words/XP and legacy lesson ID/cursor/step before and after; all were identical. No words were seeded or reset there. The current legacy lesson is `6a6dfff1-2778-41d4-9bbe-17cf8d58ceca`, preserved at step `1e65cbe8-90b3-471f-836a-e64ddf7ca354`. User 3000, real data/env and the original unstaged next-env backup remain preserved.

Lead final real 3300 mobile acceptance passed: the six existing library words were all preselected, Start opened the complete six-pair overview at stage 0 with no cold probe or per-word card. The new set is left at that opening list for resume. Compared with the captured live pre-cutover baseline, words were byte-identical, XP stayed 472, and legacy lesson `6a6dfff1-2778-41d4-9bbe-17cf8d58ceca` stayed at cursor 19 / shadow step `1e65cbe8-90b3-471f-836a-e64ddf7ca354`. No mobile overflow or page errors.

## Learning-language definitions and whole-worksheet checking — 2026-10-24

Branch `feat/learning-language-definitions` starts from merged PR6 (`e92f965`). New runs keep native translations in the overview and match terms to learning-language definitions. The six sample senses are authored and guarded by pair, term, translation and word class. Other words need exact-snapshot saved/manual definitions or explicitly selected live generation; missing definitions reserve no free run. Schema v6 adds a versioned definition cache and per-run contract/manual inputs without rewriting earlier content, hashes, questions or receipts. Earlier translation boards remain resumable and accurately labeled; replacing their active slot requires the explicit new-definition-lesson action.

Resolved authored/manual/cache definitions remain verbatim during paid generation; only originally missing definitions accept model output. Explicit manual replacement is honored for a new run. Equality/whole-token leakage checks reject native translations, bare terms and circular definitions; these checks cannot certify every language or sense. Manual/model provenance is retained honestly. Live tests use injected provider responses with no network billing.

Worksheet checking sends all issued rows once in server order. One immediate transaction checks every prior payload before inserting unresolved receipts/evidence; a forced final-row failure rolls everything back. Saved mistakes remain original answers. Exact replay works after stage movement; changed, missing, duplicate, reordered or foreign rows reject. New definition worksheets reject per-row public submissions. Unsubmitted local drafts are validated as untrusted text; pending batches stay frozen until exact retry or complete authoritative readback. A different complete winner clears the local lock with an explicit notice; partial readback never claims completion.

Final checks: **59/59 unit/media/migration/restart**, **36/36 production browser tests (43.1s)**, **23 native asset checks**, production build and nonincremental typecheck; dependency audit reports zero vulnerabilities. Build/test use `.next-definitions-prod` and fresh isolated test data with provider/tracing keys blank. Browser coverage adds a real ten-row fill (zero grade POSTs), draft reload (zero grade POSTs), one Check answers POST with all feedback, immutable lost-response keyboard retry, conflicting concurrent winner/reload recovery and full-batch API membership/conflict checks. The first full browser run was 35/36 because its conflict-notice locator also matched Next's route announcer; the scoped test locator was corrected before the final run.

Populated v1–v4 process/checkpoint restart tests now upgrade additively to v6. A separate independent reviewer populated-v5 migration probe preserved its original request hash and saved wrong receipts, then completed only the missing rows. Reviewer probes compared original contents across 22 tables (some empty) through repeated v6 migration and checked exact/all/different/partial readback behavior. The automated legacy-hash/receipt test separately exercises historical replay and mixed saved/new batch completion. No lesson path adds independent recall credit, legacy SRS changes, XP or cosmetic authority.

Provider, microphone, speech-service and remote Langfuse limitations remain unchanged: mocked/stubbed behavior is not credentialed or physical-device validation. The temporary 3600 preview is isolated from user 3000 and the preserved shared 3300 database.

Final same-data 3300 cutover serves `.next-definitions-prod` in a detached runtime. A fresh read-only snapshot compared every original column and row across 29 application tables before/after startup; all matched, six words and XP 472 were preserved, and live credentials remain disabled. No sample words were added and no saved run was archived automatically. Comparison hashes are retained in ignored `test-artifacts/definition-work/3300-preservation.json`.

Lead final real mobile smoke passed: 3300 resumed the original six-word discussion at stage 6/6 with the accurate Earlier translation practice label and explicit new-definition action; the lead did not replace or finish it. The isolated 3600 ten-word worksheet showed all ten saved results (nine correct, one retained mistake) and enabled Continue. Both had no overflow or page errors. Reviewer independently compared the original set/run/stages/items/20 receipts and legacy cursor/step against the pre-cutover baseline. The temporary 3600 development runtime was stopped after acceptance; 3300 remains detached and stable.

## Conversation-first Tutor — 2026-10-25

Branch `feat/tutor-conversation-ui` starts from merged PR7 (`e0b900c`). UI-only changes replace stacked setup/welcome rows with a compact header, secondary Options/history, a static selected-outfit pixel Pippa, draft-only prompts and unified textarea/mic/Send. Pending/failed set context stays visible and continues blocking Send; explicit general-chat opt-out invalidates late loads. Mode changes make no conversation/provider call; Live status and paid-send notice remain visible. New-reply-only polite announcements avoid reading the whole saved history.

Final production suite: **39/39 passed (47.7s; zero failed/flaky/skipped)** in `.next-tutor-prod`, including the previous 36 flows plus three focused Tutor flows. Tests cover the initial 390×844 composer, draft-only prompts/paid opt-in, multiline Shift+Enter, IME, held Enter, failure/success keyboard focus, read-only pending input, preserved reply after state503, latest-message history loading without nested transcript scrolling, history-error draft preservation and delayed non-iterable dictation finalization locking chat/mode/history. Existing context pending503/retry/late-clear and dictation regressions remain green. Build, nonincremental typecheck and all **23** asset checks passed. Backend/schema/dependencies/assets are unchanged; **59 unit/media/migration/restart tests and audit0 are prior unchanged-baseline evidence**, not rerun claims for this UI-only pass.

Independent reviewer Chrome probes on isolated 3700 passed context gating, delayed finalization/dedupe, Shift+Enter/IME, saved reply plus failed refresh, latest-history scrolling and the keyboard focus correction. Lead inspected actual desktop/mobile screenshots and independently sent a multiline mocked conversation: prompt chip made no POST, Enter made exactly one creation/turn with the exact text, and the composer stayed visible. The accepted 390px refinement measured textarea y485–557 and Send y565–609; privacy text is 12px/16px. No overflow/page errors were observed. Service-sensitive tests use API/browser mocks and blank keys: no credentialed provider, physical microphone or remote Langfuse claim is added.

Final detached 3300 serves `.next-tutor-prod` with the same `test-artifacts/silver-v0` and blank provider/tracing keys. Fresh before/after snapshots compared every original column/row across all 30 application tables, including definition cache: exact equality, six words and XP472 preserved, no run archived/reset or sample seed. Evidence is retained in ignored `test-artifacts/tutor-ui/3300-preservation.json`. The isolated 3700 development runtime was stopped after acceptance; user3000, real data/env and the original next-env backup/stash remain untouched.

Lead final production 3300 Chrome smoke (390×844, all writes mocked) passed: empty composer y472–622 and post-reply y480–630, prompt chip zero turns, Shift+Enter preserved the newline and Enter sent exactly one turn. The cleared textarea retained focus; replies stayed readable with no overflow/page errors. GET state remained six words / XP472 / live disabled. No chat writes were made by that smoke.

## Whole-app UX polish — 2026-10-25

Branch `feat/app-ux-polish` starts from merged PR8 (`cfc0c982`). This is a Preserve/Extension pass over the approved near-white Manrope/sage/pixel-Pippa UI, with no API, backend, schema, dependencies or art changes.

| Page / surface audited                           | Action and evidence                                                                                                                                                                                                                                                         |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Review and Quiz                                  | Left scoring, ratings, exact retries, keyboard/pointer guards and reactions unchanged. Existing browser regressions remain the authority checks.                                                                                                                            |
| Whole-set Lesson                                 | Add explicit Retry for unknown saved-run status and definition lookup failure. Unknown status blocks conflicting Start; selected IDs, lesson name and manual drafts are retained. Published content/receipts stay unchanged.                                                |
| Earlier individual-word Lesson                   | Inspected receipt, resume, retry and speech paths; left unchanged and retained existing legacy browser flows.                                                                                                                                                               |
| Words                                            | Guard pending edit/delete requests and dialogs against duplicate submit, Escape/close and mutable drafts. Empty search offers Clear search; valid long content wraps.                                                                                                       |
| Import: text/image/audio/PDF/manual              | Freeze controls and guard synchronous operations; preview receives keyboard focus. A late successful save can refresh/notify but cannot navigate an unmounted Importer. Correct PDF wording and singular save count. Existing file validation/paid opt-in remain unchanged. |
| Speak                                            | Cancel previous example playback on word change. Three-row mobile field and one action row keep Save plus 48px mic accessible together, with browser-service privacy before use.                                                                                            |
| Optional recording coaching                      | Ignore stale status reads and retain confirmed jobs; release the primary send lock independently of status refresh. Consent/sent flags and no-auto-resend behavior remain unchanged.                                                                                        |
| Tutor                                            | Inspected context, dictation, history, IME and focus guards; retained the approved conversation-first UI and its browser flows.                                                                                                                                             |
| Progress / skills                                | Weekly activity precedes compact grouped skills. Each term appears once with honest per-skill dates/counts; loading failure has Retry. Keep a short supported/independent distinction visible and put detailed rules in accessible disclosures.                             |
| Settings                                         | Inspected synchronization and validation; left unchanged after independent same-language/no-POST and uncertain-save recovery probes.                                                                                                                                        |
| Pippa / wardrobe                                 | Inspected outfit save, locked choices, focus and reduced-motion coordination; unchanged after independent failure/retry/reload/Escape probes.                                                                                                                               |
| Global navigation / notices / empty/error/mobile | Retained unknown-pair blocking and existing notice semantics. New recovery/empty states and pending navigation behavior are covered by focused browser tests; no global redesign.                                                                                           |

The four new focused browser scenarios cover Importer pending locks/one request/preview focus/late save navigation, failed Library edits and search recovery, grouped skill and Lesson retry recovery, and mobile Speak/TTS plus delayed competing audio-status responses. Provider/recognition/TTS mutations in these adversarial tests are mocked; they make no paid call or physical-device claim. Independent reviewer probes also covered preserved manual drafts, stale status order, exact learning retries, settings and wardrobe. Lead inspected actual Progress/Speak mobile render; Save and mic share y765.5–813.5 at 390×844 with 48px mic and no overflow.

Final production browser suite: **43/43 passed (47.7s; zero failures/flakes/skips)** using isolated `.next-polish-prod` and fresh test data. Production build, nonincremental typecheck and **23 native asset checks** passed. The unchanged backend’s **59 passing unit/media/migration/restart tests and audit0 are prior baseline evidence**, not rerun claims for this UI-only pass. The first run passed 42/43: its import button locator used the disappearing Preview words name during Extracting; the stable scoped locator was corrected before the final run. No product failure was hidden.

Final detached 3300 serves `.next-polish-prod` with the existing `test-artifacts/silver-v0` and blank provider/tracing keys. Fresh original-column/row snapshots across all 30 application tables matched exactly, including definition cache; six words and XP472 remain. No seed, run archival or reset occurred. Evidence: ignored `test-artifacts/ux-polish/3300-preservation.json`. The temporary 3800 dev runtime was stopped after acceptance. User3000, real data/env and original next-env/stashes remain preserved.

Lead final production 3300 Chrome acceptance passed at 390px: Clear search restored six cards; manual Preview focused Review before saving; Progress showed three word groups and three method disclosures with Practice this week first; Speak Save and mic both occupied y765.5–813.5 with a 48px mic target. No overflow/page errors; state stayed six words / XP472 / live disabled. All mutations were mocked, with no saved data changes.
