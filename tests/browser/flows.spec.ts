import { test, expect, type Page } from "@playwright/test";
const origin = "http://127.0.0.1:3101";
async function go(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", {
      name: name === "Daily review" ? /^Daily review(?: \d+)?$/ : name,
      exact: true,
    })
    .click();
}
test("real text import → select/save/dedupe → edit → review → quiz → tutor → persistence", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /Good things/ }),
  ).toBeVisible();
  await go(page, "Plant words");
  await page.getByRole("button", { name: "Use sample text" }).click();
  await page
    .getByRole("button", { name: "Preview words", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review before planting" }),
  ).toBeVisible();
  await expect(
    page.getByText("Free demo fixture", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save 6 selected words" }).click();
  await expect(page.locator(".word-card")).toHaveCount(6);
  await go(page, "Plant words");
  await page.getByRole("button", { name: "Use sample text" }).click();
  await page
    .getByRole("button", { name: "Preview words", exact: true })
    .click();
  await expect(page.getByText("0 selected", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save 0 selected words" }),
  ).toBeDisabled();
  await go(page, "Library");
  await page.getByRole("button", { name: "Edit nurture", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Tend to your word" });
  await expect(edit).toBeVisible();
  await edit.getByLabel("Example").fill("Nurture your new language habit.");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).not.toBeVisible();
  await expect(
    page
      .locator(".word-card .example")
      .filter({ hasText: "Nurture your new language habit." }),
  ).toBeVisible();
  await go(page, "Daily review");
  await page.getByRole("button", { name: "Start review", exact: true }).click();
  for (let i = 0; i < 6; i++) {
    await page.getByLabel("Your translation").fill("deliberately wrong");
    await page
      .getByRole("button", { name: "Check answer", exact: true })
      .click();
    await expect(
      page.getByText("A chance to grow.", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", {
        name: i === 5 ? "Finish practice" : "Next word",
        exact: true,
      })
      .click();
  }
  await expect(
    page.getByRole("heading", { name: "0 / 6 correct" }),
  ).toBeVisible();
  await go(page, "Quiz");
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
    page.getByRole("heading", { name: /\/ 6 correct/ }),
  ).toBeVisible();
  await go(page, "AI tutor");
  await page.getByLabel("Message Sprout").fill("I love peaceful gardens.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".message.assistant")).toHaveCount(1);
  await expect(page.locator(".message.assistant")).toContainText("Free demo");
  await page.reload();
  await go(page, "AI tutor");
  await expect(page.locator(".message.assistant")).toHaveCount(1);
  await page.getByLabel("Message Sprout").fill("Do you remember me?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".message.assistant").last()).toContainText(
    "I love peaceful gardens.",
  );
  await go(page, "Library");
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
  await expect(
    page.getByRole("navigation", { name: "Mobile navigation" }),
  ).toBeVisible();
  const mobile = page.getByRole("navigation", { name: "Mobile navigation" });
  await mobile.getByRole("button", { name: "Plant", exact: true }).click();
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
  await mobile.getByRole("button", { name: "Speaking", exact: true }).click();
  await expect(
    page.getByText("Speech recognition unavailable · typing works here"),
  ).toBeVisible();
  await page.getByLabel("Practice word").selectOption({ label: "art" });
  await page.getByLabel("Your sentence · speak or type").fill("A party.");
  await page.getByRole("button", { name: "Check word use" }).click();
  await expect(page.locator(".answer-result[role=status]")).toContainText(
    "Try including",
  );
  await page.getByLabel("Your sentence · speak or type").fill("I enjoy art.");
  await page.getByRole("button", { name: "Check word use" }).click();
  await expect(page.locator(".answer-result[role=status]")).toContainText(
    "includes the saved word",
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
  await go(page, "Speaking");
  await page.getByRole("button", { name: "Use microphone" }).click();
  await expect(page.locator(".error[role=alert]")).toContainText(
    "Microphone permission was declined",
  );
  await page
    .getByLabel("Your sentence · speak or type")
    .fill("I can still type a sentence.");
  await expect(
    page.getByRole("button", { name: "Check word use" }),
  ).toBeEnabled();
});
