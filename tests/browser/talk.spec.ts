import { test, expect, type Page } from "@playwright/test";
const talk = (page: Page) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Talk", exact: true });
async function voices(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    w.voiceEvents = { spoken: [], canceled: 0, recognition: null };
    w.SpeechSynthesisUtterance = class {
      text: string;
      constructor(text: string) {
        this.text = text;
      }
    };
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [{ lang: "en-US", localService: true }],
        addEventListener() {},
        removeEventListener() {},
        cancel: () => w.voiceEvents.canceled++,
        speak: (message: unknown) => w.voiceEvents.spoken.push(message),
      },
      configurable: true,
    });
    w.SpeechRecognition = class {
      onresult: any;
      onend: any;
      start() {
        w.voiceEvents.recognition = this;
      }
      stop() {}
      abort() {}
    };
  });
}
async function fixture(page: Page) {
  await page.route("**/api/state", async (route) => {
    const state = await (await route.fetch()).json();
    await route.fulfill({
      json: {
        ...state,
        preferences: { learning: "English", native: "Ukrainian" },
        progress: { ...state.progress, total: 1 },
        companion: { ...state.companion, selected: "bonnet" },
      },
    });
  });
}
for (const width of [320, 390, 1440])
  test(`Talk purpose, voice and typing fit ${width}px`, async ({ page }) => {
    await voices(page);
    await fixture(page);
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await talk(page).click();
    await expect(
      page.getByRole("heading", { name: "Talk with Pippa", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: "Practise a set", exact: true }),
    ).toBeVisible();
    const chick = page.locator(".talk-pippa img");
    await expect(chick).toHaveAttribute(
      "src",
      "/illustrations/pippa-pixel/bonnet.png",
    );
    const voice = await page
      .getByRole("button", { name: "Dictate message", exact: true })
      .boundingBox();
    expect(voice!.y + voice!.height).toBeLessThanOrEqual(844);
    const composer = await page.locator(".tutor-composer").boundingBox();
    expect(composer!.y).toBeLessThan(844);
    if (width === 390) {
      const send = await page
        .getByRole("button", { name: "Send message", exact: true })
        .boundingBox();
      expect(send!.y + send!.height).toBeLessThanOrEqual(844);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });

test("voice stays explicit, finalization hands draft to typing; playback follows actual events and cancels without replay", async ({
  page,
}) => {
  await voices(page);
  await fixture(page);
  let posts = 0;
  await page.route("**/api/new-conversation", (route) =>
    route.fulfill({ json: { id: crypto.randomUUID(), mode: "demo" } }),
  );
  await page.route("**/api/tutor", (route) => {
    posts++;
    return route.fulfill({ json: { reply: `A useful reply ${posts}.` } });
  });
  await page.goto("/");
  await talk(page).click();
  await page
    .getByRole("button", { name: "Dictate message", exact: true })
    .click();
  await expect(page.locator(".talk-stage")).toHaveAttribute(
    "data-state",
    "listening",
  );
  await page
    .getByRole("button", { name: "Stop dictation", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeDisabled();
  await page.evaluate(() => {
    const w = window as unknown as Record<string, any>;
    w.voiceEvents.recognition.onresult({
      resultIndex: 0,
      results: [
        { isFinal: true, 0: { transcript: "Can we practise garden words?" } },
      ],
    });
    w.voiceEvents.recognition.onend();
  });
  await expect(page.getByLabel("Message tutor", { exact: true })).toHaveValue(
    "Can we practise garden words?",
  );
  await expect(page.getByLabel("Message tutor", { exact: true })).toBeFocused();
  expect(posts).toBe(0);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator(".talk-latest")).toContainText("A useful reply 1.");
  expect(
    await page.evaluate(
      () =>
        (window as unknown as Record<string, any>).voiceEvents.spoken.length,
    ),
  ).toBe(0);
  await page.getByLabel("Hear Pippa’s replies", { exact: true }).check();
  await page
    .getByLabel("Message tutor", { exact: true })
    .fill("Another question.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as Record<string, any>).voiceEvents.spoken.length,
      ),
    )
    .toBe(1);
  await expect(page.locator(".talk-stage")).toHaveAttribute(
    "data-state",
    "ready",
  );
  await page.evaluate(() =>
    (window as unknown as Record<string, any>).voiceEvents.spoken[0].onstart(),
  );
  await expect(page.locator(".talk-stage")).toHaveAttribute(
    "data-state",
    "speaking",
  );
  await page
    .getByRole("button", { name: "Dictate message", exact: true })
    .click();
  await expect(page.locator(".talk-stage")).toHaveAttribute(
    "data-state",
    "listening",
  );
  await page.evaluate(() =>
    (window as unknown as Record<string, any>).voiceEvents.spoken[0].onstart(),
  );
  await expect(page.locator(".talk-stage")).toHaveAttribute(
    "data-state",
    "listening",
  );
  expect(posts).toBe(2);
});

test("Words opens Talk with the exact named set; returning restores its checkpoint context and conversation", async ({
  page,
  request,
}) => {
  const headers = { Origin: "http://127.0.0.1:3101" };
  const pair = { learning: "English", native: "Ukrainian" };
  await request.post("/api/preferences", { headers, data: pair });
  const suffix = crypto.randomUUID().slice(0, 6);
  const terms = [`harvest${suffix}`, `orchard${suffix}`];
  await request.post("/api/save", {
    headers,
    data: {
      source: "manual",
      preferences: pair,
      words: terms.map((term) => ({
        term,
        translation: `Meaning ${term}`,
        example: `We use ${term} today.`,
        part: "noun",
      })),
    },
  });
  const state = await (await request.get("/api/state")).json();
  const ids = terms.map(
    (term) =>
      state.words.find((word: { term: string }) => word.term === term).id,
  );
  const created = await (
    await request.post("/api/vocabulary-set-mutate", {
      headers,
      data: {
        operation: "create",
        requestId: crypto.randomUUID(),
        title: `Talk garden ${suffix}`,
      },
    })
  ).json();
  const linked = await (
    await request.post("/api/vocabulary-set-mutate", {
      headers,
      data: {
        operation: "members",
        requestId: crypto.randomUUID(),
        setId: created.current.id,
        expectedRevision: created.current.revision,
        wordIds: ids,
      },
    })
  ).json();
  const turns: {
    id: string;
    vocabularySetId: string;
    expectedRevision: number;
    setId?: string;
  }[] = [];
  let legacyReads = 0;
  page.on("request", (req) => {
    if (req.url().endsWith("/api/tutor")) turns.push(req.postDataJSON());
    if (req.url().includes("/api/set-lesson?id=")) legacyReads++;
  });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Words", exact: true })
    .click();
  await page
    .getByRole("button", { name: `Open Talk garden ${suffix}`, exact: true })
    .click();
  await page.evaluate(
    (profile) =>
      sessionStorage.setItem(
        `wordgrove-set-focus:profile:${profile}`,
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      ),
    state.profile.id,
  );
  await page
    .getByRole("button", { name: "Talk with Pippa", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Practise a set", exact: true }),
  ).toHaveValue(created.current.id);
  await page
    .getByLabel("Message tutor", { exact: true })
    .fill("Let’s talk about our garden.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator(".talk-latest")).toContainText(terms[0]);
  expect(turns[0].vocabularySetId).toBe(created.current.id);
  expect(turns[0].expectedRevision).toBe(linked.current.revision);
  expect(turns[0].setId).toBeUndefined();
  expect(legacyReads).toBe(0);
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Words", exact: true })
    .click();
  await talk(page).click();
  await expect(page.locator(".talk-latest")).toContainText(terms[0]);
  await expect(
    page.getByRole("combobox", { name: "Practise a set", exact: true }),
  ).toHaveValue(created.current.id);
  await page
    .getByLabel("Message tutor", { exact: true })
    .fill("Another question, please.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator(".talk-latest")).toContainText(terms[1]);
  expect(turns[1].id).toBe(turns[0].id);
  expect(turns[1].vocabularySetId).toBe(created.current.id);
  const renamed = await (
    await request.post("/api/vocabulary-set-mutate", {
      headers,
      data: {
        operation: "rename",
        requestId: crypto.randomUUID(),
        setId: created.current.id,
        expectedRevision: linked.current.revision,
        title: `Updated garden ${suffix}`,
      },
    })
  ).json();
  await page
    .getByLabel("Message tutor", { exact: true })
    .fill("Keep this draft while the set changes.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Reload set", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Reload set", exact: true }).focus();
  await page.keyboard.down("Enter");
  await expect(page.getByLabel("Message tutor", { exact: true })).toBeFocused();
  await page.keyboard.down("Enter");
  expect(turns).toHaveLength(3);
  await page.keyboard.up("Enter");
  await expect(page.getByLabel("Message tutor", { exact: true })).toHaveValue(
    "Keep this draft while the set changes.",
  );
  await expect(page.locator(".talk-latest")).toContainText(terms[1]);
  expect(turns).toHaveLength(3);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect.poll(() => turns.length).toBe(4);
  expect(turns[3].id).toBe(turns[0].id);
  expect(turns[3].expectedRevision).toBe(renamed.current.revision);
});

test("set-list read failure has a free retry while general conversation stays available", async ({
  page,
}) => {
  await fixture(page);
  let reads = 0,
    posts = 0;
  await page.route("**/api/vocabulary-sets", (route) => {
    reads++;
    return route.fulfill(
      reads === 1
        ? { status: 503, json: { error: "Temporary list failure" } }
        : { json: [] },
    );
  });
  page.on("request", (request) => {
    if (request.url().endsWith("/api/tutor")) posts++;
  });
  await page.goto("/");
  await talk(page).click();
  await expect(
    page.getByText(
      "Your sets could not load. General conversation is still available.",
      { exact: true },
    ),
  ).toBeVisible();
  await page
    .getByLabel("Message tutor", { exact: true })
    .fill("A draft stays editable.");
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Retry sets", exact: true }).focus();
  await page.keyboard.down("Enter");
  await expect(
    page.getByRole("combobox", { name: "Practise a set", exact: true }),
  ).toBeFocused();
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(
    page.getByText(
      "Your sets could not load. General conversation is still available.",
      { exact: true },
    ),
  ).toHaveCount(0);
  await expect(page.getByLabel("Message tutor", { exact: true })).toHaveValue(
    "A draft stays editable.",
  );
  expect(reads).toBe(2);
  expect(posts).toBe(0);
});
