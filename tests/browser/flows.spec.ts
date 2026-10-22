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
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", {
      name,
      exact: true,
    })
    .click();
}
test("real text import → select/save/dedupe → edit → review → quiz → tutor → persistence", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Practice", exact: true }),
  ).toBeVisible();
  await go(page, "Words");
  await page.getByRole("button", { name: "Add words", exact: true }).click();
  await page.getByRole("button", { name: "Use sample text" }).click();
  await page
    .getByRole("button", { name: "Preview words", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review before saving" }),
  ).toBeVisible();
  await expect(
    page.getByText("Free demo fixture", { exact: true }),
  ).toBeVisible();
  await page.getByRole("checkbox").first().uncheck();
  await expect(
    page.getByRole("button", { name: "Save 5 selected words" }),
  ).toBeEnabled();
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "Save 6 selected words" }).click();
  await expect(page.locator(".word-card")).toHaveCount(6);
  await go(page, "Words");
  await page.getByRole("button", { name: "Add words", exact: true }).click();
  await page.getByRole("button", { name: "Use sample text" }).click();
  await page
    .getByRole("button", { name: "Preview words", exact: true })
    .click();
  await expect(page.getByText("0 selected", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save 0 selected words" }),
  ).toBeDisabled();
  await go(page, "Words");
  await page.getByRole("button", { name: "Edit nurture", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit word" });
  await expect(edit).toBeVisible();
  await edit.getByLabel("Example").fill("Nurture your new language habit.");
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
    await page.getByRole("radio").first().check();
    await page
      .getByRole("button", { name: "Check answer", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: i === 5 ? "Finish practice" : "Next word",
        exact: true,
      })
      .click();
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
  expect(live.status()).toBe(400);
  expect((await live.json()).error).toContain("OPENAI_API_KEY");
  expect((await post("new-conversation", { mode: "live" })).status()).toBe(400);
  await post("preferences", { learning: "Spanish", native: "French" });
  const state = await (await request.get("/api/state")).json();
  expect(state.progress.due).toBe(0);
  expect(state.progress.reviews).toBe(0);
  expect(
    (await post("extract", { mode: "demo", text: "nurture" })).status(),
  ).toBe(400);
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
  await page.getByRole("button", { name: "Add words", exact: true }).click();
  await page.getByRole("button", { name: "Add manually" }).click();
  await page.getByLabel("Word", { exact: true }).fill("art");
  await page.getByLabel("Translation", { exact: true }).fill("мистецтво");
  await page
    .getByRole("button", { name: "Preview words", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save 1 selected word", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "art", exact: true }),
  ).toBeVisible();
  await go(page, "Speak");
  await expect(
    page.getByText("Speech recognition is unavailable in this browser.", {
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
  await go(page, "Speak");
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
  const first = page.locator(".silver-options input").first();
  await expect(first).toBeFocused();
  await first.check();
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await page.getByRole("button", { name: "Next word", exact: true }).click();
  await expect(page.locator(".silver-options input").first()).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await trigger.click();
  await wardrobe.getByRole("button", { name: /Just Pippa/ }).click();
  await page.keyboard.press("Escape");
  let hopRequests = 0;
  await page.route("**/illustrations/pippa-pixel/hop.png", async (route) => {
    hopRequests++;
    await route.continue();
  });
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
  for (const tab of ["Words", "Speak", "Tutor", "Progress", "Practice"]) {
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
  await go(page, "Speak");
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
  await go(page, "Speak");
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
