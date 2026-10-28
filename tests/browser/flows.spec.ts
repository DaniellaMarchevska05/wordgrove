import { openSentencePractice } from "./helpers/navigation";
import { demoWords } from "../../lib/demo";
import { test, expect, type Page } from "@playwright/test";
const origin = "http://127.0.0.1:3101";
let pageErrors: string[] = [];
test.beforeEach(async ({ page, request }) => {
  pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await request.post("/api/preferences", {
    data: { learning: "English", native: "Ukrainian" },
    headers: { Origin: origin },
  });
});
test.afterEach(() => expect(pageErrors).toEqual([]));
async function go(page: Page, name: string) {
  if (name === "Write a sentence") return openSentencePractice(page);
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", {
      name: name === "Tutor" ? "Talk" : name,
      exact: true,
    })
    .click();
}
test("image preview (stubbed extraction) → select/save/dedupe → edit → review → quiz → tutor → persistence", async ({
  page,
}) => {
  await page.route("**/api/extract", (r) =>
    r.fulfill({
      json: {
        words: demoWords,
        source: "live",
        preferences: { learning: "English", native: "Ukrainian" },
      },
    }),
  );
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Practice", exact: true }),
  ).toBeVisible();
  await go(page, "Words");
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Add words", exact: true }).click();
  await page.getByRole("button", { name: "Image or PDF", exact: true }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/cz-source-words.jpg");
  await page
    .getByRole("button", { name: "Preview words", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review before saving" }),
  ).toBeVisible();
  await expect(page.getByText("Sample words", { exact: true })).toHaveCount(0);
  await page.getByRole("checkbox").first().uncheck();
  await expect(
    page.getByRole("button", { name: "Save 5 selected words" }),
  ).toBeEnabled();
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "Save 6 selected words" }).click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await expect(page.locator(".word-card")).toHaveCount(6);
  await go(page, "Words");
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Add words", exact: true }).click();
  await page.getByRole("button", { name: "Image or PDF", exact: true }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/cz-source-words.jpg");
  await page
    .getByRole("button", { name: "Preview words", exact: true })
    .click();
  await expect(page.getByText("0 selected", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save 0 selected words" }),
  ).toBeDisabled();
  await go(page, "Words");
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Edit nurture", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit word" });
  await expect(edit).toBeVisible();
  await edit
    .getByRole("textbox", { name: "Example", exact: true })
    .fill("Nurture your new language habit.");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).not.toBeVisible();
  await expect(
    page
      .locator(".word-card .example")
      .filter({ hasText: "Nurture your new language habit." }),
  ).toBeVisible();
  await go(page, "Practice");
  await page
    .getByRole("button", { name: "Start practice", exact: true })
    .click();
  for (let i = 0; i < 6; i++) {
    await page.getByLabel("Your translation").fill("deliberately wrong");
    await page
      .getByRole("button", { name: "Check answer", exact: true })
      .click();
    await expect(
      page.getByText("Not quite · saved", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", {
        name: i === 5 ? "Finish practice" : "Next word",
        exact: true,
      })
      .click();
  }
  await expect(
    page.getByRole("heading", { name: "0 of 6 correct" }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Practice mode" })
    .getByRole("button", { name: "Quiz", exact: true })
    .click();
  await page.getByRole("button", { name: "Start quiz", exact: true }).click();
  for (let i = 0; i < 6; i++) {
    await page.locator(".silver-options button").first().click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  }
  await expect(
    page.getByRole("heading", { name: /of 6 correct/ }),
  ).toBeVisible();
  await go(page, "Tutor");
  await page.getByLabel("Message tutor").fill("I love peaceful gardens.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".message.assistant")).toHaveCount(1);
  await expect(page.locator(".message.assistant")).toContainText("Free demo");
  await page.reload();
  await go(page, "Tutor");
  await expect(page.locator(".message.assistant")).toHaveCount(1);
  await page.getByLabel("Message tutor").fill("Do you remember me?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".message.assistant").last()).toContainText(
    "I love peaceful gardens.",
  );
  await go(page, "Words");
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await expect(page.locator(".word-card")).toHaveCount(6);
  await page
    .getByRole("button", { name: "Delete glimpse", exact: true })
    .click();
  const deletion = page.getByRole("dialog", { name: "Remove “glimpse”?" });
  await expect(deletion).toBeVisible();
  await deletion.getByRole("button", { name: "Keep word" }).press("Escape");
  await expect(deletion).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Delete glimpse", exact: true }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: "Delete glimpse", exact: true })
    .click();
  await deletion
    .getByRole("button", { name: "Remove word", exact: true })
    .click();
  await expect(page.locator(".word-card")).toHaveCount(5);
  await page.screenshot({
    path: "test-artifacts/pippa-words-desktop.png",
    fullPage: true,
  });
});
test("API guards, forged correctness, concurrent duplicates/conflicts, no-key live and language pairing", async ({
  request,
}) => {
  const post = (
    path: string,
    data: unknown,
    headers: Record<string, string> = { Origin: origin },
  ) => request.post(`/api/${path}`, { data, headers });
  expect((await post("demo", {}, {})).status()).toBe(403);
  expect(
    (await post("demo", {}, { Origin: "https://evil.example" })).status(),
  ).toBe(403);
  expect(
    (
      await request.get("/api/state", { headers: { Host: "evil.example" } })
    ).status(),
  ).toBe(403);
  await post("demo", {});
  const session = await (await post("practice", { kind: "quiz" })).json();
  const body = {
    sessionId: session.id,
    itemId: session.items[0].id,
    answer: "definitely wrong",
    rating: "Easy",
  };
  expect((await post("answer", { ...body, correct: true })).status()).toBe(400);
  const before = (await (await request.get("/api/state")).json()).progress
    .reviews;
  const concurrent = await Promise.all([
    post("answer", body),
    post("answer", body),
  ]);
  expect(concurrent.every((r) => r.status() === 200)).toBe(true);
  const results = await Promise.all(concurrent.map((r) => r.json()));
  expect(
    results.every((r) => r.correct === false && r.rating === "Again"),
  ).toBe(true);
  expect(results.filter((r) => r.duplicate)).toHaveLength(1);
  expect(
    (await (await request.get("/api/state")).json()).progress.reviews,
  ).toBe(before + 1);
  expect((await post("answer", { ...body, answer: "changed" })).status()).toBe(
    400,
  );
  expect(
    (
      await post("answer", {
        ...body,
        itemId: "00000000-0000-4000-8000-000000000000",
      })
    ).status(),
  ).toBe(400);
  const live = await post("extract", { mode: "live", text: "A new garden" });
  expect(live.status()).toBe(415);
  const { readFileSync } = await import("node:fs");
  const supported = await request.post("/api/extract", {
    headers: { Origin: origin },
    multipart: {
      file: {
        name: "words.jpg",
        mimeType: "image/jpeg",
        buffer: readFileSync("tests/fixtures/cz-source-words.jpg"),
      },
    },
  });
  expect(supported.status()).toBe(400);
  expect((await supported.json()).error).toContain("OPENAI_API_KEY");
  expect((await post("new-conversation", { mode: "live" })).status()).toBe(400);
  await post("preferences", { learning: "Spanish", native: "French" });
  const state = await (await request.get("/api/state")).json();
  expect(state.progress.due).toBe(0);
  expect(state.progress.reviews).toBe(0);
  expect(
    (await post("extract", { mode: "demo", text: "nurture" })).status(),
  ).toBe(415);
  await post("preferences", { learning: "English", native: "Ukrainian" });
});
test("mobile navigation, manual entry, keyboard dialogs and speech typed fallback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    for (const name of ["SpeechRecognition", "webkitSpeechRecognition"]) {
      Object.defineProperty(window, name, {
        value: undefined,
        configurable: true,
      });
    }
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await go(page, "Words");
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Add words", exact: true }).click();
  await page.getByRole("button", { name: "Add manually" }).click();
  await page.getByLabel("Word", { exact: true }).fill("art");
  await page.getByLabel("Translation", { exact: true }).fill("мистецтво");
  await page.getByRole("button", { name: "Save word", exact: true }).click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "art", exact: true }),
  ).toBeVisible();
  await go(page, "Write a sentence");
  await expect(
    page.getByText("Microphone unavailable. Type your sentence instead.", {
      exact: false,
    }),
  ).toBeVisible();
  await page
    .getByLabel("Practice word", { exact: false })
    .selectOption({ label: "art" });
  await page.getByLabel("Your sentence", { exact: false }).fill("A party.");
  await page.getByRole("button", { name: "Check & save sentence" }).click();
  await expect(page.locator(".error[role=alert]")).toContainText(
    "at least two additional words",
  );
  await page.getByLabel("Your sentence", { exact: false }).fill("I enjoy art.");
  await page.getByRole("button", { name: "Check & save sentence" }).click();
  await expect(page.locator(".expression-result[role=status]")).toContainText(
    "Sentence saved",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "test-artifacts/mobile.png", fullPage: true });
});

test("speech permission error is recoverable with typed fallback (mock browser service)", async ({
  page,
  request,
}) => {
  await request.post("/api/demo", { data: {}, headers: { Origin: origin } });
  await page.addInitScript(() => {
    class DeniedRecognition {
      lang = "en-US";
      onresult: unknown = null;
      onerror: ((event: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        queueMicrotask(() => this.onerror?.({ error: "not-allowed" }));
      }
      stop() {
        this.onend?.();
      }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: DeniedRecognition,
      configurable: true,
    });
  });
  await page.goto("/");
  await go(page, "Write a sentence");
  await page.getByRole("button", { name: "Use microphone" }).click();
  await expect(page.locator(".error[role=alert]")).toContainText(
    "Microphone permission was declined",
  );
  await page
    .getByLabel("Your sentence", { exact: false })
    .fill("I can still type a sentence.");
  await expect(
    page.getByRole("button", { name: "Check & save sentence" }),
  ).toBeEnabled();
});

test("new expression and wardrobe routes reject forged authority, bad origins, stale words and concurrent replay", async ({
  request,
}) => {
  const post = (
    path: string,
    data: unknown,
    headers: Record<string, string> = { Origin: origin },
  ) => request.post(`/api/${path}`, { data, headers });
  const freshPair = { learning: "Spanish", native: "German" };
  await post("preferences", freshPair);
  await post("save", {
    words: [{ term: "arte", translation: "Kunst", example: "", part: "noun" }],
    source: "manual",
    preferences: freshPair,
  });
  let state = await (await request.get("/api/state")).json();
  const word = state.words.find(
    (w: { learning: string }) => w.learning === "Spanish",
  );
  const challenge = await (
    await post("expression-start", { wordId: word.id })
  ).json();
  const body = {
    id: challenge.id,
    sentence: `I remember ${word.term} today`,
    source: "typed",
  };
  for (const [route, data] of [
    ["outfit", { outfit: "bonnet" }],
    ["expression-start", { wordId: word.id }],
    ["expression-answer", body],
  ] as const) {
    for (const headers of [
      {},
      { Origin: "null" },
      { Origin: "https://evil.example" },
    ])
      expect(
        (await post(route, data, headers as Record<string, string>)).status(),
      ).toBe(403);
  }
  for (const forged of [
    { correct: true },
    { mastered: true },
    { stage: 3 },
    { date: "2035-01-01" },
    { evidenceSource: "audio" },
    { mode: "speech" },
  ])
    expect(
      (await post("expression-answer", { ...body, ...forged })).status(),
    ).toBe(400);
  expect(
    (await post("expression-answer", { ...body, source: "audio" })).status(),
  ).toBe(400);
  expect((await post("outfit", { outfit: "ribbon" })).status()).toBe(400);
  expect(
    (await post("outfit", { outfit: "bonnet", unlocked: true })).status(),
  ).toBe(400);
  const usageBefore = state.usage;
  const before = state.companion.expressionDays;
  expect(before).toBe(0);
  const responses = await Promise.all([
    post("expression-answer", body),
    post("expression-answer", body),
  ]);
  expect(responses.every((r) => r.status() === 200)).toBe(true);
  const results = await Promise.all(responses.map((r) => r.json()));
  expect(results.filter((r) => r.duplicate)).toHaveLength(1);
  expect(results.every((r) => r.evidence === "untrusted-text")).toBe(true);
  expect(
    (
      await post("expression-answer", {
        ...body,
        sentence: `I enjoy ${word.term} today`,
      })
    ).status(),
  ).toBe(400);
  state = await (await request.get("/api/state")).json();
  expect(state.companion.expressionDays).toBe(before + 1);
  expect(state.companion.established).toBe(0);
  expect(state.usage).toEqual(usageBefore);
  const stale = await (
    await post("expression-start", { wordId: word.id })
  ).json();
  await post("edit", {
    id: word.id,
    term: word.term,
    translation: word.translation + " edited",
    example: word.example,
    part: word.part,
  });
  expect(
    (await post("expression-answer", { ...body, id: stale.id })).status(),
  ).toBe(400);
  await post("edit", {
    id: word.id,
    term: word.term,
    translation: word.translation,
    example: word.example,
    part: word.part,
  });
  await post("preferences", { learning: "Spanish", native: "French" });
  expect((await post("expression-answer", body)).status()).toBe(400);
  expect((await post("expression-start", { wordId: word.id })).status()).toBe(
    400,
  );
});

test("wardrobe persistence, keyboard review retry, held Enter, quiz focus and reduced-motion mobile", async ({
  page,
  request,
}) => {
  await request.post("/api/save", {
    headers: { Origin: origin },
    data: {
      words: [
        {
          term: "steadfast",
          translation: "непохитний",
          example: "A steadfast friend.",
          part: "adjective",
        },
      ],
      source: "manual",
      preferences: { learning: "English", native: "Ukrainian" },
    },
  });
  await page.goto("/");
  const wardrobe = page.getByRole("dialog", { name: "Pippa’s wardrobe" });
  const trigger = page.getByRole("button", { name: "Pippa’s wardrobe" });
  await trigger.click();
  await wardrobe.getByRole("button", { name: /Linen bonnet/ }).click();
  await expect(
    wardrobe.getByRole("button", { name: /Linen bonnet/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.reload();
  await expect(page.locator(".pippa-trigger img")).toHaveAttribute(
    "src",
    "/illustrations/pippa-pixel/bonnet.png",
  );
  await page
    .getByRole("button", { name: "Start practice", exact: true })
    .click();
  const input = page.getByLabel("Your translation", { exact: true });
  await expect(input).toBeFocused();
  const term = await page.locator(".practice-cue h2").innerText();
  const before = await (await request.get("/api/state")).json();
  const expected = before.words.find(
    (w: { term: string }) => w.term === term,
  ).translation;
  const payloads: unknown[] = [];
  await page.route("**/api/answer", async (route) => {
    payloads.push(route.request().postDataJSON());
    if (payloads.length === 1) {
      expect((await route.fetch()).status()).toBe(200);
      await route.abort("failed");
    } else await route.continue();
  });
  await input.fill(expected);
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await expect(page.locator(".silver-error[role=alert]")).toContainText(
    "kept for retry",
  );
  await expect(input).toHaveValue(expected);
  await page.route("**/api/state", (route) =>
    route.fulfill({
      status: 503,
      contentType: "text/html",
      body: "unavailable",
    }),
  );
  await page.getByRole("button", { name: "Retry answer", exact: true }).click();
  await expect(
    page.getByText("Correct · saved", { exact: true }),
  ).toBeVisible();
  const next = page.getByRole("button", {
    name: /^(Next word|Finish practice)$/,
  });
  await expect(next).toBeFocused();
  await expect(next).toBeEnabled();
  expect(payloads).toHaveLength(2);
  expect(payloads[1]).toEqual(payloads[0]);
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  expect(payloads).toHaveLength(2);
  await page.unroute("**/api/state");
  const after = await (await request.get("/api/state")).json();
  expect(after.progress.reviews).toBe(before.progress.reviews + 1);
  await go(page, "Practice");
  await page
    .getByRole("navigation", { name: "Practice mode" })
    .getByRole("button", { name: "Quiz", exact: true })
    .click();
  await page.getByRole("button", { name: "Start quiz", exact: true }).click();
  const first = page.locator(".silver-options button").first();
  await expect(first).toBeFocused();
  await first.click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.locator(".silver-options button").first()).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await trigger.click();
  await wardrobe.getByRole("button", { name: /Just Pippa/ }).click();
  await page.keyboard.press("Escape");
  let hopRequests = 0;
  await page.route(
    "**/illustrations/pippa-pixel/{hop.png,reactions-v1/*.png}",
    async (route) => {
      hopRequests++;
      await route.continue();
    },
  );
  await page.evaluate(() => localStorage.removeItem("wordgrove-pippa-welcome"));
  await page.reload();
  await expect(page.locator(".pippa-trigger img")).toHaveAttribute(
    "src",
    "/illustrations/pippa-pixel/plain.png",
  );
  await page.waitForTimeout(300); // Observe the whole one-shot welcome window.
  expect(hopRequests).toBe(0);
  await expect(page.locator(".pippa-trigger img")).toHaveAttribute(
    "src",
    "/illustrations/pippa-pixel/plain.png",
  );
  expect(
    await page
      .locator(".pippa-trigger img")
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  await page.screenshot({
    path: "test-artifacts/pippa-practice-mobile.png",
    fullPage: true,
  });
  for (const tab of [
    "Words",
    "Write a sentence",
    "Tutor",
    "Progress",
    "Practice",
  ]) {
    await go(page, tab);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(390);
  }
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("browser transcript edits become typed; exact lost-response retry and saved receipt survive refresh failure", async ({
  page,
  request,
}) => {
  await request.post("/api/demo", { data: {}, headers: { Origin: origin } });
  await page.addInitScript(() => {
    class MockRecognition {
      lang = "en-US";
      onresult: ((e: unknown) => void) | null = null;
      onerror: unknown = null;
      onend: (() => void) | null = null;
      start() {
        setTimeout(() => {
          this.onresult?.({
            results: [[{ transcript: "I nurture a small garden" }]],
          });
          this.onend?.();
        }, 20);
      }
      stop() {
        this.onend?.();
      }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: MockRecognition,
      configurable: true,
    });
  });
  await page.goto("/");
  await go(page, "Write a sentence");
  await page
    .getByLabel("Practice word", { exact: false })
    .selectOption({ label: "nurture" });
  await page.getByRole("button", { name: "Use microphone" }).click();
  await expect(page.locator(".input-source")).toHaveText("Browser transcript");
  const field = page.getByLabel("Your sentence", { exact: false });
  await field.fill("I nurture a quiet garden");
  await expect(page.locator(".input-source")).toHaveText("Typed practice");
  const payloads: unknown[] = [];
  await page.route("**/api/expression-answer", async (route) => {
    payloads.push(route.request().postDataJSON());
    if (payloads.length === 1) {
      expect((await route.fetch()).status()).toBe(200);
      await route.abort("failed");
    } else await route.continue();
  });
  await page.getByRole("button", { name: "Check & save sentence" }).click();
  await expect(
    page.getByRole("button", { name: "Retry sentence", exact: true }),
  ).toBeEnabled();
  await expect(field).toHaveValue("I nurture a quiet garden");
  await expect(
    page.getByRole("button", { name: "Get fresh prompt" }),
  ).toHaveCount(0);
  await page.route("**/api/state", (route) =>
    route.fulfill({
      status: 503,
      contentType: "text/html",
      body: "unavailable",
    }),
  );
  await page
    .getByRole("button", { name: "Retry sentence", exact: true })
    .click();
  await expect(page.locator(".expression-result")).toContainText(
    "Sentence saved",
  );
  expect(payloads).toHaveLength(2);
  expect(payloads[0]).toEqual(payloads[1]);
  expect((payloads[0] as { source: string }).source).toBe("typed");
});

test("one-word learner can recover expired expression prompt without losing same-meaning draft", async ({
  page,
  request,
}) => {
  const preferences = { learning: "French", native: "Polish" };
  await request.post("/api/preferences", {
    headers: { Origin: origin },
    data: preferences,
  });
  await request.post("/api/save", {
    headers: { Origin: origin },
    data: {
      words: [
        { term: "art", translation: "sztuka", example: "", part: "noun" },
      ],
      source: "manual",
      preferences,
    },
  });
  await page.goto("/");
  await go(page, "Write a sentence");
  await expect(
    page.getByLabel("Practice word", { exact: false }).locator("option"),
  ).toHaveCount(1);
  const field = page.getByLabel("Your sentence", { exact: false });
  await field.fill("I enjoy art");
  let expire = true;
  await page.route("**/api/expression-answer", async (route) => {
    if (expire) {
      expire = false;
      await route.fulfill({
        status: 400,
        json: { error: "This prompt expired. Choose the word again." },
      });
    } else await route.continue();
  });
  await page.getByRole("button", { name: "Check & save sentence" }).click();
  await page.getByRole("button", { name: "Get fresh prompt" }).click();
  await expect(field).toHaveValue("I enjoy art");
  await page.getByRole("button", { name: "Check & save sentence" }).click();
  await expect(page.locator(".expression-result")).toContainText(
    "Sentence saved",
  );
});

test("language save blocks all learning until authoritative synchronization, including lost POST response", async ({
  page,
}) => {
  for (const lost of [false, true]) {
    await page.goto("/");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page
      .getByLabel("I’m learning")
      .selectOption(lost ? "German" : "Spanish");
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/state", async (route) => {
      await gate;
      await route.fulfill({
        status: 503,
        contentType: "text/html",
        body: "unavailable",
      });
    });
    if (lost)
      await page.route("**/api/preferences", async (route) => {
        expect((await route.fetch()).status()).toBe(200);
        await route.abort("failed");
      });
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(
      page.getByRole("heading", { name: "Synchronizing languages" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("button", { name: "Practice", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Start practice", exact: true }),
    ).toHaveCount(0);
    release();
    await expect(
      page.getByRole("button", { name: "Retry synchronization" }),
    ).toBeEnabled();
    if (!lost)
      await expect(
        page.getByText(
          "Preferences saved. Your words could not synchronize yet.",
          { exact: false },
        ),
      ).toBeVisible();
    await page.unroute("**/api/state");
    await page.getByRole("button", { name: "Retry synchronization" }).click();
    await expect(
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("I’m learning")).toHaveValue(
      lost ? "German" : "Spanish",
    );
    await go(page, "Practice");
    await expect(page.locator(".practice-pair")).toContainText(
      lost ? "German" : "Spanish",
    );
    await expect(
      page.getByRole("heading", { name: "Add a word to begin" }),
    ).toBeVisible();
    await page.unroute("**/api/preferences");
  }
});

async function quizFixture(
  request: import("@playwright/test").APIRequestContext,
  learning: string,
  native: string,
  count = 2,
  longTranslation = false,
) {
  const preferences = { learning, native };
  await request.post("/api/preferences", {
    headers: { Origin: origin },
    data: preferences,
  });
  const words = [
    {
      term: "bonjour",
      translation: "hola",
      example: "Bonjour, mon ami.",
      part: "greeting",
    },
    {
      term: "merci",
      translation: "gracias",
      example: "Merci beaucoup.",
      part: "expression",
    },
  ].slice(0, count);
  if (longTranslation)
    words[0].translation = "довгепояснення".repeat(14).slice(0, 195);
  const response = await request.post("/api/save", {
    headers: { Origin: origin },
    data: { words, source: "manual", preferences },
  });
  expect(response.ok()).toBe(true);
  return words;
}
async function openQuiz(page: Page) {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Practice mode" })
    .getByRole("button", { name: "Quiz", exact: true })
    .click();
  await page.getByRole("button", { name: "Start quiz", exact: true }).click();
}

test("quiz choice tap grades once immediately; correct/wrong feedback needs one Continue", async ({
  page,
  request,
}) => {
  const words = await quizFixture(request, "French", "Spanish");
  const posts: unknown[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/answer")) posts.push(r.postDataJSON());
  });
  await openQuiz(page);
  await expect(page.locator(".silver-options button").first()).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Check answer", exact: true }),
  ).toHaveCount(0);
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await expect(next).toBeDisabled();
  const initialY = await next.evaluate(
    (el) => el.getBoundingClientRect().y + window.scrollY,
  );
  let term = await page.locator(".practice-cue h2").innerText();
  let expected = words.find((w) => w.term === term)!.translation;
  await page.getByRole("button", { name: expected, exact: true }).click();
  const feedback = page.getByRole("status", { name: "Quiz feedback" });
  await expect(feedback).toContainText("Correct · saved");
  await expect(feedback).toContainText(`Translation: ${expected}`);
  expect(posts).toHaveLength(1);
  await expect(
    page.getByRole("button", { name: expected, exact: true }),
  ).toHaveClass(/is-correct/);
  await expect(next).toBeFocused();
  expect(
    await next.evaluate((el) => el.getBoundingClientRect().y + window.scrollY),
  ).toBe(initialY);
  await expect(page.getByText("Word 1 of 2", { exact: true })).toBeVisible();
  await next.evaluate((el) => {
    (el as HTMLButtonElement).click();
    (el as HTMLButtonElement).click();
  });
  await expect(page.getByText("Word 2 of 2", { exact: true })).toBeVisible();
  await expect(page.locator(".silver-options button").first()).toBeFocused();
  expect(posts).toHaveLength(1);
  term = await page.locator(".practice-cue h2").innerText();
  expected = words.find((w) => w.term === term)!.translation;
  const wrong = words.find((w) => w.translation !== expected)!.translation;
  await page.getByRole("button", { name: wrong, exact: true }).click();
  await expect(feedback).toContainText("Not quite · saved");
  await expect(feedback).toContainText(`Translation: ${expected}`);
  await expect(
    page.getByRole("button", { name: wrong, exact: true }),
  ).toHaveClass(/is-incorrect/);
  await expect(
    page.getByRole("button", { name: expected, exact: true }),
  ).toHaveClass(/is-correct/);
  expect(posts).toHaveLength(2);
  await next.click();
  await expect(
    page.getByRole("heading", { name: "1 of 2 correct", exact: true }),
  ).toBeVisible();
  // Raw options may differ while server answer normalization accepts both.
  await request.post("/api/preferences", {
    headers: { Origin: origin },
    data: { learning: "German", native: "Polish" },
  });
  await request.post("/api/save", {
    headers: { Origin: origin },
    data: {
      preferences: { learning: "German", native: "Polish" },
      source: "manual",
      words: [
        { term: "alpha", translation: "плекати", example: "", part: "verb" },
        { term: "beta", translation: "ПЛЕКАТИ.", example: "", part: "verb" },
      ],
    },
  });
  await openQuiz(page);
  const aliasTerm = await page.locator(".practice-cue h2").innerText();
  const acceptedAlias = aliasTerm === "alpha" ? "ПЛЕКАТИ." : "плекати";
  const aliasChoice = page.getByRole("button", {
    name: acceptedAlias,
    exact: true,
  });
  await aliasChoice.click();
  await expect(feedback).toContainText("Correct · saved");
  await expect(aliasChoice).toHaveClass(/is-correct/);
});

test("quiz pending double tap locks answer; exact lost-response retry survives refresh503", async ({
  page,
  request,
}) => {
  const words = await quizFixture(request, "English", "German");
  await openQuiz(page);
  const term = await page.locator(".practice-cue h2").innerText();
  const answer = words.find((w) => w.term === term)!.translation;
  const before = await (await request.get("/api/state")).json();
  const payloads: unknown[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/answer", async (route) => {
    payloads.push(route.request().postDataJSON());
    if (payloads.length === 1) {
      await gate;
      expect((await route.fetch()).status()).toBe(200);
      await route.abort("failed");
    } else await route.continue();
  });
  const choice = page.getByRole("button", { name: answer, exact: true });
  await choice.evaluate((el) => {
    (el as HTMLButtonElement).click();
    (el as HTMLButtonElement).click();
  });
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  await expect(choice).toBeDisabled();
  await expect(
    page.getByRole("status", { name: "Quiz feedback" }),
  ).toContainText("Saving your answer");
  for (const button of await page.locator(".silver-options button").all())
    await expect(button).toBeDisabled();
  expect(payloads).toHaveLength(1);
  release();
  const retry = page.getByRole("button", { name: "Retry answer", exact: true });
  await expect(retry).toBeFocused();
  await expect(choice).toBeDisabled();
  await page.route("**/api/state", (route) =>
    route.fulfill({
      status: 503,
      contentType: "text/html",
      body: "unavailable",
    }),
  );
  await retry.click();
  await expect(
    page.getByRole("status", { name: "Quiz feedback" }),
  ).toContainText("Correct · saved");
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await expect(next).toBeEnabled();
  await expect(next).toBeFocused();
  expect(payloads).toHaveLength(2);
  expect(payloads[1]).toEqual(payloads[0]);
  await expect(
    page.getByText("Your answer is saved. Counts could not refresh yet.", {
      exact: false,
    }),
  ).toBeVisible();
  await next.click();
  await expect(page.getByText("Word 2 of 2", { exact: true })).toBeVisible();
  await page.unroute("**/api/state");
  const after = await (await request.get("/api/state")).json();
  expect(after.progress.reviews).toBe(before.progress.reviews + 1);
});

test("quiz Space/held Enter do not answer and advance twice; mobile reduced motion", async ({
  page,
  request,
}) => {
  await quizFixture(request, "German", "French", 2, true);
  let posts = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/answer")) posts++;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openQuiz(page);
  const first = page.locator(".silver-options button").first();
  await expect(first).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  const initialContinueY = await page
    .getByRole("button", { name: "Continue", exact: true })
    .evaluate((el) => el.getBoundingClientRect().y + window.scrollY);
  await first.press("Space");
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await expect(next).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  expect(
    await next.evaluate((el) => el.getBoundingClientRect().y + window.scrollY),
  ).toBe(initialContinueY);
  expect(posts).toBe(1);
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await expect(page.getByText("Word 2 of 2", { exact: true })).toBeVisible();
  await expect(first).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  expect(posts).toBe(1);
  await page.keyboard.up("Enter");
  await page.keyboard.down("Enter");
  await expect(next).toBeFocused();
  await page.keyboard.down("Enter");
  await expect(page.getByText("Word 2 of 2", { exact: true })).toBeVisible();
  expect(posts).toBe(2);
  await page.keyboard.up("Enter");
  expect(
    await first.evaluate((el) => getComputedStyle(el).transitionDuration),
  ).toBe("0s");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.screenshot({
    path: "test-artifacts/quiz-instant-mobile.png",
    fullPage: true,
  });
  await next.scrollIntoViewIfNeeded();
  await expect(next).toBeInViewport();
  await next.press("Enter");
  await expect(
    page.getByRole("heading", { name: /of 2 correct/ }),
  ).toBeVisible();
});

test("typed Review ratings and single-choice typed quiz fallback remain functional", async ({
  page,
  request,
}) => {
  const [word] = await quizFixture(request, "Ukrainian", "Polish", 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Start practice", exact: true })
    .click();
  await page
    .getByLabel("Your translation", { exact: true })
    .fill(word.translation);
  await page.getByRole("radio", { name: "Hard", exact: true }).check();
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await expect(
    page.getByText("Correct · saved", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".recall-result")).toContainText("Hard");
  await page
    .getByRole("button", { name: "Finish practice", exact: true })
    .click();
  await openQuiz(page);
  await expect(page.locator(".silver-options")).toHaveCount(0);
  const input = page.getByLabel("Your translation", { exact: true });
  await expect(input).toBeFocused();
  await input.fill(word.translation);
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await expect(
    page.getByText("Correct · saved", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".pippa-trigger img")).toHaveCSS("width", "96px");
  await expect(
    page.getByRole("button", { name: "Finish practice", exact: true }),
  ).toBeInViewport();
  await page
    .getByRole("button", { name: "Finish practice", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "1 of 1 correct", exact: true }),
  ).toBeVisible();
});

test("trailing double-click/tap cannot retarget Continue into a taller next question", async ({
  browser,
  request,
}) => {
  await quizFixture(request, "English", "Polish");
  for (const mode of [
    "desktop-mouse",
    "mobile-mouse",
    "mobile-touch",
  ] as const) {
    const mobile = mode !== "desktop-mouse";
    const context = await browser.newContext({
      baseURL: origin,
      viewport: mobile
        ? { width: 390, height: 1000 }
        : { width: 1440, height: 1100 },
      hasTouch: mode === "mobile-touch",
      isMobile: mode === "mobile-touch",
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const longTranslation = "довгепояснення".repeat(16).slice(0, 195);
      const options = ["A", "B", "C", "D"].map(
        (letter) => longTranslation + letter,
      );
      await page.route("**/api/practice", (route) =>
        route.fulfill({
          json: {
            id: "pointer-regression",
            kind: "quiz",
            items: [
              {
                id: "i-short",
                term: "Short question",
                example: "",
                options: ["right", "wrong"],
              },
              { id: "i-long", term: "Tall question", example: "", options },
            ],
          },
        }),
      );
      const posted: { itemId: string }[] = [];
      await page.route("**/api/answer", async (route) => {
        posted.push(route.request().postDataJSON());
        await route.fulfill({
          json: {
            correct: true,
            expected: "right",
            rating: "Good",
            due: Date.now() + 86400000,
            xp: 10,
          },
        });
      });
      await openQuiz(page);
      await page.getByRole("button", { name: "right", exact: true }).click();
      const next = page.getByRole("button", { name: "Continue", exact: true });
      await expect(next).toBeFocused();
      await next.scrollIntoViewIfNeeded();
      const box = (await next.boundingBox())!;
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await page.evaluate(() => {
        const events: {
          choice: boolean;
          detail: number;
          x: number;
          y: number;
          textLength: number;
        }[] = [];
        (window as unknown as { pointerClicks: typeof events }).pointerClicks =
          events;
        document.addEventListener(
          "click",
          (event) => {
            const button = (event.target as Element).closest("button");
            events.push({
              choice: Boolean(button?.classList.contains("quiz-choice")),
              detail: event.detail,
              x: event.clientX,
              y: event.clientY,
              textLength: button?.textContent?.trim().length || 0,
            });
          },
          true,
        );
      });
      // Real pointer coordinates: the old Continue DOM node disappears after click one.
      if (mode === "mobile-touch") {
        await page.touchscreen.tap(point.x, point.y);
        await page.waitForTimeout(60);
        await page.touchscreen.tap(point.x, point.y);
      } else {
        await page.mouse.dblclick(point.x, point.y, { delay: 60 });
      }
      await expect(
        page.getByText("Word 2 of 2", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("status", { name: "Quiz feedback" }),
      ).toContainText("Choose an answer above");
      expect(posted, mode).toEqual([
        expect.objectContaining({ itemId: "i-short" }),
      ]);
      const clicks = await page.evaluate(
        () =>
          (
            window as unknown as {
              pointerClicks: {
                choice: boolean;
                detail: number;
                x: number;
                y: number;
                textLength: number;
              }[];
            }
          ).pointerClicks,
      );
      expect(
        clicks.some(
          (event) =>
            event.choice &&
            event.detail === 2 &&
            event.textLength === 196 &&
            Math.abs(event.x - point.x) < 2 &&
            Math.abs(event.y - point.y) < 2,
        ),
        `${mode} must exercise a retargeted trailing click`,
      ).toBe(true);
      await expect(
        page.locator(".silver-options button").first(),
      ).toBeEnabled();
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

type PippaReaction = { kind: string; src: string | null; time: number };
async function recordPippa(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("wordgrove-pippa-welcome", "seen");
    const events: PippaReaction[] = [];
    (window as unknown as { pippaReactions: PippaReaction[] }).pippaReactions =
      events;
    const frames: { kind: string; time: number }[] = [];
    (window as unknown as { pippaFrames: typeof frames }).pippaFrames = frames;
    let previous = "";
    new MutationObserver(() => {
      const image = document.querySelector(".pippa-trigger img");
      const kind = image?.className || "still";
      if (kind !== previous) {
        frames.push({ kind, time: performance.now() });
        previous = kind;
      }
    }).observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "src"],
    });
    document.addEventListener("animationstart", (event) => {
      const image = event.target;
      if (
        image instanceof HTMLImageElement &&
        image.className.includes("pippa-answer-")
      ) {
        events.push({
          kind: image.className,
          src: image.getAttribute("src"),
          time: performance.now(),
        });
      }
    });
  });
}
async function pippaEvents(page: Page) {
  return page.evaluate(
    () =>
      (window as unknown as { pippaReactions: PippaReaction[] }).pippaReactions,
  );
}
async function reactionFixture(
  request: import("@playwright/test").APIRequestContext,
  learning: string,
  native: string,
) {
  const preferences = { learning, native };
  await request.post("/api/preferences", {
    headers: { Origin: origin },
    data: preferences,
  });
  const words = [
    ["one", "один"],
    ["two", "два"],
    ["three", "три"],
    ["four", "чотири"],
  ].map(([term, translation]) => ({
    term,
    translation,
    example: "",
    part: "word",
  }));
  expect(
    (
      await request.post("/api/save", {
        headers: { Origin: origin },
        data: { preferences, words, source: "manual" },
      })
    ).ok(),
  ).toBe(true);
  return words;
}
async function chooseVerdict(
  page: Page,
  words: { term: string; translation: string }[],
  correct: boolean,
) {
  const term = await page.locator(".practice-cue h2").innerText();
  const answer = words.find((w) =>
    correct ? w.term === term : w.term !== term,
  )!.translation;
  await page.getByRole("button", { name: answer, exact: true }).click();
  await expect(
    page.getByRole("status", { name: "Quiz feedback" }),
  ).toContainText(correct ? "Correct · saved" : "Not quite · saved");
}

test("Pippa reacts once for each correct-correct and wrong-wrong server result", async ({
  page,
  request,
}) => {
  const words = await reactionFixture(request, "German", "Ukrainian");
  await recordPippa(page);
  await openQuiz(page);
  const sprite = page.locator(".pippa-trigger img");
  for (let i = 0; i < 4; i++) {
    const correct = i < 2;
    await chooseVerdict(page, words, correct);
    await expect.poll(async () => (await pippaEvents(page)).length).toBe(i + 1);
    const events = await pippaEvents(page);
    expect(events[i].kind).toBe(
      correct ? "pippa-answer-correct" : "pippa-answer-incorrect",
    );
    expect(events[i].src).toBe(
      `/illustrations/pippa-pixel/reactions-v1/plain-${correct ? "correct" : "incorrect"}.png`,
    );
    await expect(sprite).not.toHaveClass(/pippa-answer-/);
    await expect(sprite).toHaveAttribute(
      "src",
      "/illustrations/pippa-pixel/plain.png",
    );
    expect((await pippaEvents(page)).length).toBe(i + 1);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  }
  await expect(
    page.getByRole("heading", { name: "2 of 4 correct", exact: true }),
  ).toBeVisible();
  expect((await pippaEvents(page)).length).toBe(4);
});

test("Pippa stays still for pending/HTTP error/lost response; recovered retry reacts once despite count refresh", async ({
  page,
  request,
}) => {
  const words = await reactionFixture(request, "Polish", "German");
  await recordPippa(page);
  await openQuiz(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  const payloads: unknown[] = [];
  await page.route("**/api/answer", async (route) => {
    payloads.push(route.request().postDataJSON());
    if (payloads.length === 1) {
      await pending;
      await route.fulfill({ status: 503, json: { error: "Try again." } });
    } else if (payloads.length === 2) {
      expect((await route.fetch()).status()).toBe(200);
      await route.abort("failed");
    } else await route.continue();
  });
  const term = await page.locator(".practice-cue h2").innerText();
  await page
    .getByRole("button", {
      name: words.find((w) => w.term === term)!.translation,
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("status", { name: "Quiz feedback" }),
  ).toContainText("Saving your answer");
  await page.waitForTimeout(280);
  expect(await pippaEvents(page)).toEqual([]);
  await expect(page.locator(".pippa-trigger img")).toHaveAttribute(
    "src",
    "/illustrations/pippa-pixel/plain.png",
  );
  release();
  const retry = page.getByRole("button", { name: "Retry answer", exact: true });
  await expect(retry).toBeVisible();
  expect(await pippaEvents(page)).toEqual([]);
  await retry.click();
  await expect(retry).toBeVisible();
  expect(await pippaEvents(page)).toEqual([]);
  let refresh!: () => void;
  const delayedRefresh = new Promise<void>((resolve) => (refresh = resolve));
  await page.route("**/api/state", async (route) => {
    await delayedRefresh;
    await route.continue();
  });
  await retry.click();
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toBeEnabled();
  await expect.poll(async () => (await pippaEvents(page)).length).toBe(1);
  expect(payloads).toHaveLength(3);
  expect(payloads[1]).toEqual(payloads[0]);
  expect(payloads[2]).toEqual(payloads[0]);
  await expect(page.locator(".pippa-trigger img")).not.toHaveClass(
    /pippa-answer-/,
  );
  const refreshed = page.waitForResponse((r) => r.url().endsWith("/api/state"));
  refresh();
  await refreshed;
  await page.waitForTimeout(280);
  expect((await pippaEvents(page)).length).toBe(1);
});

test("Continue cancels Pippa without waiting; outfits stay visible and stale timers cannot clear next reaction", async ({
  page,
  request,
}) => {
  const words = await reactionFixture(request, "Polish", "French");
  await request.post("/api/outfit", {
    headers: { Origin: origin },
    data: { outfit: "bonnet" },
  });
  await recordPippa(page);
  await openQuiz(page);
  const sprite = page.locator(".pippa-trigger img");
  await chooseVerdict(page, words, true);
  await expect.poll(async () => (await pippaEvents(page)).length).toBe(1);
  await expect(sprite).toHaveAttribute(
    "src",
    "/illustrations/pippa-pixel/reactions-v1/bonnet-correct.png",
  );
  await expect(sprite).toHaveClass("pippa-answer-correct");
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.locator(".silver-options button").first()).toBeFocused();
  await expect(sprite).not.toHaveClass(/pippa-answer-/);
  await chooseVerdict(page, words, false);
  await expect.poll(async () => (await pippaEvents(page)).length).toBe(2);
  await expect(sprite).toHaveAttribute(
    "src",
    "/illustrations/pippa-pixel/reactions-v1/bonnet-incorrect.png",
  );
  expect(
    (await pippaEvents(page)).every((event) =>
      event.src?.startsWith("/illustrations/pippa-pixel/reactions-v1/bonnet-"),
    ),
  ).toBe(true);
  await expect(sprite).not.toHaveClass(/pippa-answer-/);
  const frames = await page.evaluate(
    () =>
      (window as unknown as { pippaFrames: { kind: string; time: number }[] })
        .pippaFrames,
  );
  const correctStart = frames.findIndex(
    (frame) => frame.kind === "pippa-answer-correct",
  );
  const incorrectStart = frames.findIndex(
    (frame) => frame.kind === "pippa-answer-incorrect",
  );
  expect(
    frames[correctStart + 1].time - frames[correctStart].time,
  ).toBeLessThan(240);
  expect(
    frames[incorrectStart + 1].time - frames[incorrectStart].time,
  ).toBeGreaterThanOrEqual(200);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await chooseVerdict(page, words, true);
  await expect.poll(async () => (await pippaEvents(page)).length).toBe(3);
  await expect(sprite).toHaveClass("pippa-answer-correct");
  await page.getByRole("button", { name: "End session", exact: true }).click();
  await expect(sprite).not.toHaveClass(/pippa-answer-/);
  await page.waitForTimeout(280);
  expect((await pippaEvents(page)).length).toBe(3);
  await page.getByRole("button", { name: "Start quiz", exact: true }).click();
  await chooseVerdict(page, words, true);
  await expect.poll(async () => (await pippaEvents(page)).length).toBe(4);
  await go(page, "Progress");
  await expect(sprite).not.toHaveClass(/pippa-answer-/);
  await page.waitForTimeout(280);
  expect((await pippaEvents(page)).length).toBe(4);
  await page.reload();
  await expect(sprite).toHaveAttribute(
    "src",
    "/illustrations/pippa-pixel/bonnet.png",
  );
  expect(await pippaEvents(page)).toEqual([]);
});

test("Pippa reduced-motion answers stay still; live cancellation and re-enabling never replay consumed results", async ({
  page,
  request,
}) => {
  const words = await reactionFixture(request, "Ukrainian", "French");
  await recordPippa(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openQuiz(page);
  const sprite = page.locator(".pippa-trigger img");
  await chooseVerdict(page, words, true);
  await page.waitForTimeout(280);
  expect(await pippaEvents(page)).toEqual([]);
  await expect(sprite).toHaveAttribute(
    "src",
    "/illustrations/pippa-pixel/plain.png",
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForTimeout(280);
  expect(await pippaEvents(page)).toEqual([]);
  await page
    .getByRole("button", { name: "Continue", exact: true })
    .press("Enter");
  await chooseVerdict(page, words, false);
  await expect.poll(async () => (await pippaEvents(page)).length).toBe(1);
  expect(
    await sprite.evaluate((el) =>
      getComputedStyle(el).getPropertyValue("--pippa-pixel").trim(),
    ),
  ).toBe("2px");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(sprite).not.toHaveClass(/pippa-answer-/);
  await expect(sprite).toHaveAttribute(
    "src",
    "/illustrations/pippa-pixel/plain.png",
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForTimeout(280);
  expect((await pippaEvents(page)).length).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page
    .getByRole("button", { name: "Continue", exact: true })
    .press("Enter");
  await expect(page.locator(".silver-options button").first()).toBeFocused();
});

test("two-choice mobile quiz keeps the same compact Pippa fully visible before Continue", async ({
  page,
  request,
}) => {
  await reactionFixture(request, "Ukrainian", "German");
  await recordPippa(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/practice", (route) =>
    route.fulfill({
      json: {
        id: "compact-mobile",
        kind: "quiz",
        items: [
          {
            id: "compact-one",
            term: "word-1",
            example: "",
            options: ["right", "wrong"],
          },
          {
            id: "compact-two",
            term: "word-2",
            example: "",
            options: ["right", "wrong"],
          },
        ],
      },
    }),
  );
  await page.route("**/api/answer", (route) =>
    route.fulfill({
      json: {
        correct: route.request().postDataJSON().answer === "right",
        expected: "right",
        rating: "Good",
        due: Date.now() + 86400000,
        xp: 10,
      },
    }),
  );
  await openQuiz(page);
  await page.locator(".pippa").evaluate((node) => {
    (window as unknown as { pippaNode: Element }).pippaNode = node;
  });
  const sprite = page.locator(".pippa-trigger img");
  const next = page.getByRole("button", { name: "Continue", exact: true });
  for (let i = 0; i < 2; i++) {
    await page
      .getByRole("button", { name: i === 0 ? "right" : "wrong", exact: true })
      .click();
    await expect.poll(async () => (await pippaEvents(page)).length).toBe(i + 1);
    for (let frame = 0; frame < 6; frame++) {
      const rect = (await sprite.boundingBox())!;
      const action = (await next.boundingBox())!;
      expect(rect.width).toBe(96);
      expect(rect.height).toBe(96);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.y + rect.height).toBeLessThanOrEqual(844);
      expect(rect.y + rect.height).toBeLessThanOrEqual(action.y);
      expect(action.y + action.height).toBeLessThanOrEqual(844);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(390);
      expect(
        await page
          .locator(".pippa")
          .evaluate(
            (node) =>
              node === (window as unknown as { pippaNode: Element }).pippaNode,
          ),
      ).toBe(true);
      await page.waitForTimeout(40);
    }
    if (i === 0) await next.click();
  }
  await page.getByRole("button", { name: "Pippa’s wardrobe" }).click();
  await expect(
    page.getByRole("dialog", { name: "Pippa’s wardrobe" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Pippa’s wardrobe" }),
  ).toBeFocused();
  expect((await pippaEvents(page)).length).toBe(2);
  await page.screenshot({
    path: "test-artifacts/pippa-mobile-inline.png",
    fullPage: true,
  });
});

test("all seven outfits render both complete reaction frames without plain flashes or fake learning unlocks", async ({
  page,
  request,
}) => {
  const words = await reactionFixture(request, "French", "English");
  const outfits = [
    ["plain", "Just Pippa"],
    ["bonnet", "Linen bonnet"],
    ["neckerchief", "Gingham scarf"],
    ["embroidery", "Embroidered scarf"],
    ["satchel", "Book satchel"],
    ["ribbon", "Ribbon bonnet"],
    ["flower", "Little daisy"],
  ] as const;
  let selected = "plain";
  // Only cosmetic availability/selection are mocked. Sessions, scoring and learning state are real.
  await page.route("**/api/state", async (route) => {
    const response = await route.fetch();
    const state = await response.json();
    state.companion.available = outfits.map(([id]) => id);
    state.companion.selected = selected;
    await route.fulfill({ response, json: state });
  });
  await page.route("**/api/outfit", (route) => {
    selected = route.request().postDataJSON().outfit;
    return route.fulfill({ json: { selected } });
  });
  await recordPippa(page);
  await page.addInitScript(() => {
    (window as unknown as { outfitSources: string[] }).outfitSources = [];
    new MutationObserver(() => {
      const src = document
        .querySelector(".pippa-trigger img")
        ?.getAttribute("src");
      if (src)
        (window as unknown as { outfitSources: string[] }).outfitSources.push(
          src,
        );
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["src", "class"],
    });
  });
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Practice mode" })
    .getByRole("button", { name: "Quiz", exact: true })
    .click();
  const sprite = page.locator(".pippa-trigger img");
  let starts = 0;
  for (const [outfit, label] of outfits) {
    await page.getByRole("button", { name: "Pippa’s wardrobe" }).click();
    await page
      .getByRole("dialog", { name: "Pippa’s wardrobe" })
      .getByRole("button", { name: new RegExp(`^${label}`) })
      .click();
    await page.keyboard.press("Escape");
    await expect(sprite).toHaveAttribute(
      "src",
      `/illustrations/pippa-pixel/${outfit}.png`,
    );
    await page.evaluate(() => {
      (window as unknown as { outfitSources: string[] }).outfitSources = [];
    });
    await page.getByRole("button", { name: "Start quiz", exact: true }).click();
    for (const correct of [true, false]) {
      await chooseVerdict(page, words, correct);
      await expect
        .poll(async () => (await pippaEvents(page)).length)
        .toBe(++starts);
      const url = `/illustrations/pippa-pixel/reactions-v1/${outfit}-${correct ? "correct" : "incorrect"}.png`;
      await expect(sprite).toHaveAttribute("src", url);
      expect((await request.get(url)).status()).toBe(200);
      const decoded = await sprite.evaluate(async (element) => {
        const image = element as HTMLImageElement;
        await image.decode();
        return {
          width: image.naturalWidth,
          height: image.naturalHeight,
          src: image.getAttribute("src"),
        };
      });
      expect(decoded).toEqual({ width: 48, height: 48, src: url });
      if (correct)
        await page
          .getByRole("button", { name: "Continue", exact: true })
          .click();
      else
        await page
          .getByRole("button", { name: "End session", exact: true })
          .click();
      await expect(sprite).toHaveAttribute(
        "src",
        `/illustrations/pippa-pixel/${outfit}.png`,
      );
    }
    const sources = await page.evaluate(
      () => (window as unknown as { outfitSources: string[] }).outfitSources,
    );
    expect(
      sources.every(
        (src) =>
          src === `/illustrations/pippa-pixel/${outfit}.png` ||
          src.startsWith(`/illustrations/pippa-pixel/reactions-v1/${outfit}-`),
      ),
      outfit,
    ).toBe(true);
  }
  expect(starts).toBe(14);
});
