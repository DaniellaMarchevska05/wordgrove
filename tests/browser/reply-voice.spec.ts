import { test, expect, type Page } from "@playwright/test";
async function setup(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("wordgrove-automatic-meanings", "off");
    const w = window as any;
    w.SpeechRecognition = class {
      lang = "en-US";
      onresult: any;
      onend: any;
      onerror: any;
      start() {
        w.recognition = this;
      }
      stop() {}
      abort() {}
    };
    w.media = [];
    HTMLMediaElement.prototype.play = function () {
      w.media.push(this);
      w.stalePlaying = this.onplaying;
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function () {};
    HTMLMediaElement.prototype.load = function () {};
  });
  await page.route("**/api/state", async (route) => {
    const state = await (await route.fetch()).json();
    await route.fulfill({
      json: {
        ...state,
        progress: { ...state.progress, total: 1 },
        liveConfigured: true,
      },
    });
  });
  const setId = "22222222-2222-4222-8222-222222222222";
  await page.route("**/api/vocabulary-sets", (r) =>
    r.fulfill({
      json: [{ id: setId, title: "Voice fixture", revision: 1, wordCount: 1 }],
    }),
  );
  await page.route(`**/api/vocabulary-set?id=${setId}`, (r) =>
    r.fulfill({
      json: {
        id: setId,
        title: "Voice fixture",
        revision: 1,
        words: [
          {
            id: "33333333-3333-4333-8333-333333333333",
            term: "hello",
            translation: "привіт",
          },
        ],
      },
    }),
  );
  await page.route("**/api/new-conversation", (route) =>
    route.fulfill({ json: { id: crypto.randomUUID(), mode: "demo" } }),
  );
  await page.route("**/api/tutor", (route) =>
    route.fulfill({
      json: {
        reply: "Hello there.",
        messageId: "11111111-1111-4111-8111-111111111111",
      },
    }),
  );
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Talk", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "History", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("combobox", { name: "Practise a set", exact: true })
    .selectOption(setId);
  await expect(page.locator(".tutor-context details")).toHaveCount(0);
  await page.getByLabel("Message tutor", { exact: true }).fill("Hello");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator(".talk-latest")).toContainText("Hello there.");
  await expect(page.locator(".tutor-context details")).toContainText(
    "Voice fixture",
  );
}
for (const width of [320, 390, 1440])
  test(`explicit paid voice and free media callbacks fit ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    let paid = 0,
      reads = 0,
      release!: () => void;
    const pending = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/reply-voice?*", (route) => {
      reads++;
      return route.fulfill({ json: { state: "missing" } });
    });
    await page.route("**/api/reply-voice", async (route) => {
      paid++;
      await pending;
      await route.fulfill({ json: { state: "succeeded", available: true } });
    });
    await page.route("**/api/reply-voice-audio?*", (route) =>
      route.fulfill({ contentType: "audio/wav", body: Buffer.alloc(48) }),
    );
    await setup(page);
    const generate = page.getByRole("button", {
      name: "Create voice",
      exact: true,
    });
    await expect(generate).toBeVisible();
    expect(paid).toBe(0);
    await expect(
      page.getByRole("button", { name: "Check status" }),
    ).toHaveCount(0);
    await generate.focus();
    await page.keyboard.down("Enter");
    await expect(
      page.getByText("Generating voice…", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Stop playback", exact: true }),
    ).toHaveCount(0);
    release();
    const play = page.getByRole("button", {
      name: "Play",
      exact: true,
    });
    await expect(play).toBeFocused();
    await page.keyboard.down("Enter");
    expect(await page.evaluate(() => (window as any).media.length)).toBe(0);
    await page.keyboard.up("Enter");
    expect(paid).toBe(1);
    await play.click();
    await expect
      .poll(() => page.evaluate(() => (window as any).media.length))
      .toBe(1);
    await expect(page.locator(".talk-stage")).toHaveAttribute(
      "data-state",
      "ready",
    );
    await page.evaluate(() =>
      (window as any).media[0].dispatchEvent(new Event("playing")),
    );
    await expect(page.locator(".talk-stage")).toHaveAttribute(
      "data-state",
      "speaking",
    );
    await page.getByLabel("Message tutor", { exact: true }).fill("Next");
    await page
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    await page.evaluate(() => (window as any).stalePlaying?.());
    await expect(page.locator(".talk-stage")).not.toHaveAttribute(
      "data-state",
      "speaking",
    );
    expect(paid).toBe(1);
    expect(reads).toBeGreaterThan(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test("unknown readback restores cached play and unsent owner resumes explicitly", async ({
  page,
}) => {
  let state = "unknown",
    paid = 0;
  await page.route("**/api/reply-voice?*", (route) =>
    route.fulfill({ json: { state, available: state === "succeeded" } }),
  );
  await page.route("**/api/reply-voice", (route) => {
    paid++;
    return route.fulfill({ json: { state: "succeeded", available: true } });
  });
  await setup(page);
  const read = page.getByRole("button", {
    name: "Check status",
    exact: true,
  });
  await expect(read).toBeVisible();
  await expect(page.getByRole("button", { name: "Create voice" })).toHaveCount(
    0,
  );
  state = "succeeded";
  await read.focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Play" })).toBeFocused();
  expect(paid).toBe(0);
  state = "reserved";
  await page.locator(".voice-options > summary").click();
  await page.getByLabel("AI voice", { exact: true }).selectOption("cedar");
  const resume = page.getByRole("button", {
    name: "Continue voice creation",
    exact: true,
  });
  await expect(resume).toBeVisible();
  expect(paid).toBe(0);
  await resume.click();
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  expect(paid).toBe(1);
});

test("delayed initial status remains actionable after microphone cancellation without POST", async ({
  page,
}) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  let paid = 0;
  await page.route("**/api/reply-voice?*", async (route) => {
    await pending;
    await route.fulfill({ json: { state: "missing" } });
  });
  await page.route("**/api/reply-voice", (route) => {
    paid++;
    return route.fulfill({ json: { state: "unknown" } });
  });
  await setup(page);
  await page
    .getByRole("button", { name: /Type to Pippa|Dictate message/, exact: true })
    .click();
  release();
  await expect(
    page.getByRole("button", { name: "Create voice", exact: true }),
  ).toBeVisible();
  expect(paid).toBe(0);
});

test("microphone excludes cached playback and generation until finalization ends", async ({
  page,
}) => {
  await page.route("**/api/reply-voice?*", (route) =>
    route.fulfill({ json: { state: "succeeded", available: true } }),
  );
  await setup(page);
  const play = page.getByRole("button", {
    name: "Play",
    exact: true,
  });
  await expect(play).toBeEnabled();
  await page
    .getByRole("button", { name: "Dictate message", exact: true })
    .click();
  await expect(play).toBeDisabled();
  await expect(page.getByLabel("AI voice", { exact: true })).toBeDisabled();
  await page
    .getByRole("button", { name: "Stop dictation", exact: true })
    .click();
  await expect(play).toBeDisabled();
  await page.evaluate(() => (window as any).recognition.onend());
  await expect(play).toBeEnabled();
  expect(await page.evaluate(() => (window as any).media.length)).toBe(0);
});

test("overlong reply offers reading without paid or recovery loop", async ({
  page,
}) => {
  let paid = 0;
  await page.route("**/api/reply-voice?*", (route) =>
    route.fulfill({
      json: {
        state: "ineligible",
        reason: "This reply is too long for AI voice. Read it instead.",
      },
    }),
  );
  await page.route("**/api/reply-voice", (route) => {
    paid++;
    return route.fulfill({ json: { state: "unknown" } });
  });
  await setup(page);
  await expect(page.getByRole("button", { name: "Create voice" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("button", { name: "Check status" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Read reply", exact: true }).click();
  await expect(page.locator("#pippa-latest-reply")).toBeFocused();
  expect(paid).toBe(0);
});

test("unsupported reserved voice stays read-only without resume or status loop", async ({
  page,
}) => {
  let paid = 0;
  await page.route("**/api/reply-voice?*", (route) =>
    route.fulfill({
      json: {
        state: "reserved",
        resumable: false,
        reason: "Saved voice request unavailable. No new charge will be made.",
      },
    }),
  );
  await page.route("**/api/reply-voice", (route) => {
    paid++;
    return route.fulfill({ json: { state: "unknown" } });
  });
  await setup(page);
  await expect(
    page.getByText(
      "Saved voice request unavailable. No new charge will be made.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: /Create voice|Continue voice creation|Check status/,
    }),
  ).toHaveCount(0);
  expect(paid).toBe(0);
});

for (const state of ["ineligible", "reserved"] as const)
  test(`Ukrainian ${state} voice reason is local chrome with no paid action`, async ({
    page,
  }) => {
    let posts = 0,
      reads = 0;
    await page.route("**/api/reply-voice?*", (r) => {
      reads++;
      return r.fulfill({
        json: {
          state,
          ...(state === "reserved" ? { resumable: false } : {}),
          reason: "SERVER ENGLISH MUST NOT RENDER",
        },
      });
    });
    await page.route("**/api/reply-voice", (r) => {
      posts++;
      return r.abort();
    });
    await setup(page);
    await expect.poll(() => reads).toBe(1);
    await page.evaluate(() => {
      localStorage.setItem("wordgrove-interface-language-v1", "uk");
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "wordgrove-interface-language-v1",
          newValue: "uk",
        }),
      );
    });
    await expect(page.locator("html")).toHaveAttribute("lang", "uk");
    await expect(
      page.getByText(
        state === "ineligible"
          ? "Ця відповідь задовга або порожня для голосу ШІ. Прочитайте її натомість."
          : "Збережений голосовий запит недоступний. Нової плати не буде.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page.getByText("SERVER ENGLISH MUST NOT RENDER")).toHaveCount(
      0,
    );
    expect(posts).toBe(0);
    expect(reads).toBe(1);
    if (state === "ineligible") {
      await page
        .getByRole("button", { name: "Прочитати відповідь", exact: true })
        .click();
      await expect(page.locator("#pippa-latest-reply")).toBeFocused();
    }
  });
