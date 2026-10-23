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
