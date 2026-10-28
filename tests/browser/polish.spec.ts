import { openSentencePractice } from "./helpers/navigation";
import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
const main = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", {
      name: name === "Tutor" ? "Talk" : name,
      exact: true,
    });
async function fixture(page: Page, request: APIRequestContext, live = false) {
  const state = await (await request.get("/api/state")).json();
  const word = {
    id: crypto.randomUUID(),
    term: "nurture",
    normalized: "nurture",
    translation: "плекати",
    example: "We nurture our garden.",
    part: "verb",
    learning: "English",
    native: "Ukrainian",
    source: "demo",
    created: 0,
    due: 0,
    interval: 0,
    ease: 2.5,
    reviews: 0,
  };
  await page.route("**/api/state", (route) =>
    route.fulfill({
      json: {
        ...state,
        preferences: { learning: "English", native: "Ukrainian" },
        words: [
          word,
          {
            ...word,
            id: crypto.randomUUID(),
            term: "wander",
            normalized: "wander",
            translation: "блукати",
          },
        ],
        liveConfigured: live,
        progress: { ...state.progress, total: 2, due: 2 },
      },
    }),
  );
  return word;
}
test("import operations freeze inputs, hand focus to preview and never navigate away after a late save", async ({
  page,
  request,
}) => {
  await fixture(page, request);
  let releaseExtract!: () => void, releaseSave!: () => void;
  const extracting = new Promise<void>((r) => (releaseExtract = r)),
    saving = new Promise<void>((r) => (releaseSave = r));
  let calls = 0,
    saves = 0;
  await page.route("**/api/extract", async (route) => {
    calls++;
    await extracting;
    await route.fulfill({
      json: {
        words: [
          {
            term: "orchard",
            translation: "сад",
            example: "We visited an orchard.",
            part: "noun",
          },
        ],
        source: "live",
        preferences: { learning: "English", native: "Ukrainian" },
      },
    });
  });
  await page.route("**/api/save", async (route) => {
    saves++;
    await saving;
    await route.fulfill({ json: { added: 1, duplicates: 0 } });
  });
  await page.goto("/");
  await main(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Add words", exact: true }).click();
  await page.getByRole("button", { name: "Image or PDF", exact: true }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/cz-source-words.jpg");
  const preview = page.locator(".import-card .primary");
  await preview.click();
  await expect(preview).toBeDisabled();
  await expect(page.locator("input[type=file]")).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Add manually", exact: true }),
  ).toBeDisabled();
  expect(calls).toBe(1);
  releaseExtract();
  await expect(
    page.getByRole("heading", { name: "Review before saving", exact: true }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: "Save 1 selected word", exact: true })
    .click();
  for (const control of await page.locator(".preview-card input").all())
    await expect(control).toBeDisabled();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  releaseSave();
  await expect(
    page.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "1 word saved" }),
  ).toBeVisible();
  expect(saves).toBe(1);
});
test("Words search recovery and edit pending guards preserve a failed draft without duplicate edits", async ({
  page,
  request,
}) => {
  await fixture(page, request);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let edits = 0;
  await page.route("**/api/edit", async (route) => {
    edits++;
    await gate;
    await route.fulfill({ status: 503, json: { error: "Save unavailable" } });
  });
  await page.goto("/");
  await main(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByLabel("Search words").fill("not-saved");
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(page.getByLabel("Search words")).toHaveValue("");
  await expect(page.locator(".word-card")).toHaveCount(2);
  await page.getByRole("button", { name: "Edit nurture", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit word", exact: true }),
    field = dialog.getByRole("textbox", { name: "Word", exact: true });
  await field.fill("nurtured");
  await field.press("Enter");
  await expect(field).toHaveAttribute("readonly", "");
  await expect(
    page.getByRole("button", { name: "Close edit dialog", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await field.press("Enter");
  expect(edits).toBe(1);
  release();
  await expect(dialog.getByRole("alert")).toHaveText("Save unavailable");
  await expect(field).toHaveValue("nurtured");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
});
test("skill errors retry into grouped observations; saved-lesson and definition failures have explicit recovery without losing selection/name", async ({
  page,
  request,
}) => {
  const word = await fixture(page, request);
  let skillsFail = true,
    savedFail = true,
    definitionsFail = true;
  await page.route("**/api/skills", (route) =>
    route.fulfill(
      skillsFail
        ? { status: 503, json: { error: "Unavailable" } }
        : {
            json: ["recognition", "recall", "use"].map((skill) => ({
              word_id: word.id,
              generation: 0,
              skill,
              term: word.term,
              successes: 1,
              failures: 0,
              due: Date.now() + 100000,
            })),
          },
    ),
  );
  await page.route("**/api/set-lesson", (route) =>
    route.fulfill(
      savedFail
        ? { status: 503, json: { error: "Saved status unavailable" } }
        : { json: null },
    ),
  );
  await page.route("**/api/lesson", (route) => route.fulfill({ json: null }));
  await page.route("**/api/set-definitions", (route) =>
    route.fulfill(
      definitionsFail
        ? { status: 503, json: { error: "Definitions unavailable" } }
        : {
            json: route
              .request()
              .postDataJSON()
              .wordIds.map((wordId: string) => ({
                wordId,
                generation: 0,
                revision: 0,
                provenance: "missing",
              })),
          },
    ),
  );
  await page.goto("/");
  await main(page, "Progress").click();
  await expect(
    page.getByRole("button", { name: "Retry lesson skills", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Loading lesson skills…", { exact: true }),
  ).toHaveCount(0);
  skillsFail = false;
  await page
    .getByRole("button", { name: "Retry lesson skills", exact: true })
    .click();
  await expect(page.locator(".lesson-skill-groups>li")).toHaveCount(1);
  await expect(page.locator(".lesson-skill-groups>li>ul>li")).toHaveCount(3);
  await main(page, "Practice").click();
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Retry saved lesson", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Start \d+-word lesson$/ }),
  ).toHaveCount(0);
  savedFail = false;
  await page
    .getByRole("button", { name: "Retry saved lesson", exact: true })
    .click();
  await page.getByText("Name this lesson (optional)", { exact: true }).click();
  await page.getByLabel("Lesson name (optional)").fill("My chosen set");
  await expect(
    page.getByRole("button", { name: "Start 2-word lesson", exact: true }),
  ).toBeDisabled();
  definitionsFail = false;
  await page
    .getByRole("button", { name: "Retry definitions", exact: true })
    .click();
  await expect(page.getByLabel("Lesson name (optional)")).toHaveValue(
    "My chosen set",
  );
  await expect(page.locator(".set-select-list input:checked")).toHaveCount(2);
  await page
    .getByRole("textbox", { name: "nurture · English definition", exact: true })
    .fill("To care for something so it can grow.");
  await page
    .getByRole("textbox", { name: "wander · English definition", exact: true })
    .fill("To move about without a fixed route.");
  await expect(
    page.getByRole("button", { name: "Start 2-word lesson", exact: true }),
  ).toBeEnabled();
});
test("Write a sentence keeps both mobile actions visible and cancels old playback; confirmed audio feedback survives stale status without a busy lock", async ({
  page,
  request,
}) => {
  const word = await fixture(page, request, true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const counts = { speak: 0, cancel: 0 };
    Object.assign(window, { speechCounts: counts });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        text: string;
        constructor(text: string) {
          this.text = text;
        }
      },
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [{ lang: "en-US", localService: true }],
        cancel: () => counts.cancel++,
        speak: () => counts.speak++,
        addEventListener() {},
        removeEventListener() {},
      },
    });
    Object.defineProperty(window, "SpeechRecognition", {
      value: class {
        start() {}
        abort() {}
        stop() {}
      },
      configurable: true,
    });
  });
  await page.route("**/api/expression-start", (route) =>
    route.fulfill({
      json: {
        id: crypto.randomUUID(),
        term: "nurture",
        translation: "плекати",
      },
    }),
  );
  await page.route("**/api/audio-prompt", (route) =>
    route.fulfill({
      json: {
        id: crypto.randomUUID(),
        term: word.term,
        prompt: "We nurture our garden.",
      },
    }),
  );
  await page.route("**/api/coaching", (route) => route.fulfill({ json: [] }));
  let releaseOld!: () => void, releaseNew!: () => void;
  const old = new Promise<void>((r) => (releaseOld = r)),
    newer = new Promise<void>((r) => (releaseNew = r));
  let reads = 0,
    paid = 0;
  await page.route("**/api/coaching-status", async (route) => {
    reads++;
    if (reads === 1) await old;
    else await newer;
    await route.fulfill({ json: [] });
  });
  await page.route("**/api/audio-coach", (route) => {
    paid++;
    return route.fulfill({
      json: {
        id: crypto.randomUUID(),
        state: "succeeded",
        result: {
          prompt: "We nurture our garden.",
          text: "Mocked approximate coaching.",
        },
      },
    });
  });
  await page.goto("/");
  await openSentencePractice(page);
  const mic = page.getByRole("button", { name: "Use microphone", exact: true }),
    save = page.getByRole("button", {
      name: "Check & save sentence",
      exact: true,
    });
  for (const button of [mic, save]) {
    const b = await button.boundingBox();
    expect(b!.y + b!.height).toBeLessThanOrEqual(844);
  }
  await page
    .getByRole("button", { name: "Hear an example", exact: true })
    .click();
  const before = await page.evaluate(
    () =>
      (window as unknown as { speechCounts: { cancel: number } }).speechCounts
        .cancel,
  );
  await page
    .getByLabel("Practice word · English")
    .selectOption({ label: "wander" });
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { speechCounts: { cancel: number } }).speechCounts
          .cancel,
    ),
  ).toBeGreaterThan(before);
  await page
    .getByText("Recording feedback · optional paid AI", { exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Read saved feedback/status · no resend",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Prepare a recording prompt", exact: true })
    .click();
  await page
    .getByLabel("Recording · WAV/MP3 · 2 MB / 30 seconds maximum")
    .setInputFiles({
      name: "sample.wav",
      mimeType: "audio/wav",
      buffer: Buffer.from("mock recording bytes"),
    });
  await page
    .getByRole("checkbox", { name: /I agree to send this recording/ })
    .check();
  await page
    .getByRole("button", { name: "Send recording · paid", exact: true })
    .click();
  await expect(
    page.getByText("Mocked approximate coaching.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Prepare a recording prompt",
      exact: true,
    }),
  ).toBeEnabled();
  expect(paid).toBe(1);
  await expect.poll(() => reads).toBe(2);
  releaseNew();
  releaseOld();
  await expect(
    page.getByText("Mocked approximate coaching.", { exact: true }),
  ).toBeVisible();
  expect(paid).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
