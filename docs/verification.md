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
