# MVP verification — 2026-10-21

Environment: macOS arm64, Node 26.12.0, npm 11.20.0. Private repository `DaniellaMarchevska05/wordgrove`, implementation branch `feat/wordgrove-mvp`. GitHub created remote `main` with `auto_init`; no local push to `main` was used. The unrelated family repository was not touched.

## Results

| Command / check           | Result                                                                                                                                                                                                      |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`       | Passed                                                                                                                                                                                                      |
| `npm test`                | 13 tests passed, 0 failed                                                                                                                                                                                   |
| `npm run build`           | Passed, production route generation complete; no build warnings                                                                                                                                             |
| `npm run test:e2e`        | 4 tests passed, 0 failed (Google Chrome, production server, isolated fresh SQLite directory)                                                                                                                |
| `npm audit --omit=dev`    | 0 vulnerabilities                                                                                                                                                                                           |
| Prettier check            | Passed for application, libraries, tests, configuration and README                                                                                                                                          |
| Lead browser verification | Passed: production import/save, correct review/quiz, persisted progress, tutor reload/context, speaking typed fallback, desktop/mobile visual checks, no mobile horizontal overflow or observed page errors |

Browser automation starts its own production server on `http://127.0.0.1:3101`, with `WORDGROVE_DATA_DIR` set to a fresh timestamped directory under ignored `test-artifacts/`. It explicitly clears the model and tracing keys. It does not use the lead's garden on `http://127.0.0.1:3000`.

## Behavioral evidence

- **Full browser flow:** paste actual sample text → extraction preview → save six selected words → reimport confirms zero selected duplicates → edit an example in a named native dialog → review six words with server results → finish a six-word quiz → send a scripted tutor turn → reload → resume the same conversation → confirm earlier context → cancel/delete a word. Dialog Escape and restoration to the invoking delete control are checked.
- **Authoritative route tests:** reject forged `correct: true`; submit the same server-issued item concurrently and verify one progress increment and one stored-result replay; reject conflicting retry and nonexistent item; reject missing/cross-site mutation Origin and hostile Host; show honest no-key errors for live extraction/tutor; switch language pair and verify scoped progress and demo-pair rejection. This test seeds its own fixtures.
- **Mobile/browser speech:** 390×844 viewport, reduced motion, compact navigation, manual entry, saved-word selector, explicit unsupported recognition → typed fallback, Unicode token matching that rejects `art` inside `party`, no horizontal overflow. A separate mock recognition service emits permission denial; the UI presents a recoverable message and keeps typing available. No actual microphone request is made by the mock.
- **Core unit behavior:** fixed-clock due boundaries, Again/Hard/Good/Easy scheduling, ease bounds, normalized deduplication, wrong answers overriding Easy, identical/conflicting retries, stale overlapping sessions, edited/deleted words, expired sessions, preserved history after deletion, pair-scoped XP/accuracy, tool-call budget, tool-aware complete/partial history trimming, loopback/Origin checks, and actual body-byte bounds.
- **Media:** real generated PNG decoded successfully; MIME/magic mismatch, fake image, oversized file and too-wide image rejected. Generated WAV verifies readable audio duration, two-minute maximum and MIME enforcement.
- **Actual process restart:** `tests/restart.test.ts` launches two separate Node processes via `tests/restart-worker.ts`, both pointing at the same fresh on-disk directory. Process 1 saves a word, creates a server-generated conversation, and sends `I love quiet gardens.`. Process 2 confirms one saved word, 5 XP, two transcript messages and a tutor reply containing `Earlier you said: “I love quiet gardens.`. That phrase is read from recovered LangGraph messages, not from the transcript table. This proves file-backed checkpoint recovery rather than only browser reload.
- **Optional tracing:** a real `LangfuseSpanProcessor` with a mock exporter verifies generation type, model, input/output token metadata, a backdated 250 ms duration and a named tool span. Attribute assertions exclude content fields. Disabled configuration, simulated exporter failure and closed local usage database do not throw into the learning response. SDK/exporter dependencies are aligned to compatible OTel 0.223.0 releases; the final production audit is clean.

## Corrections during verification

The first unit run caught an eleven-placeholder/ten-column review insert. It was corrected, then successful authoritative review tests, production rebuild and lead browser review/quiz retest passed. Browser runs also exposed ambiguous text/status/alert selectors and a due-count badge in the navigation accessible name; the test locators were scoped correctly. Final results above refer to corrected runs.

## Explicitly unverified

- No OpenAI API key was configured (presence checked without printing a secret). No paid model, vision or transcription request was made. Provider model/account availability, charges and live structured-output/tool behavior require an opt-in credentialed smoke test.
- No credentialed Langfuse service export was performed. Processor/metadata and failure behavior are covered by the mock smoke test, not a remote dashboard assertion.
- Physical microphone permissions, audio capture, browser/vendor recognition service and actual speech synthesis output were not verified. Automated speech permission failure is simulated; typed fallback is exercised in Chrome.
- No public/multiuser, multiple-Node-process concurrency, deployment platform, or network-exposure claim is made. The app remains a one-process loopback-only MVP.

Build output, databases, environment files and Playwright artifacts remain ignored. The PR must stay unmerged; creation is held until independent reviewer approval and lead authorization.
