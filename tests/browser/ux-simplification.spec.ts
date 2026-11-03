import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { openAddWords, setsNav } from "./set-paths";
const pair = { learning: "English", native: "Ukrainian" },
  origin = "http://127.0.0.1:3101";
async function fixture(request: APIRequestContext, n = 3) {
  await request.post("/api/preferences", {
    headers: { Origin: origin },
    data: pair,
  });
  const state = await (await request.get("/api/state")).json();
  const headers = { Origin: origin, "X-Wordgrove-Profile": state.profile.id };
  const title = "Audit " + crypto.randomUUID();
  const created = await request.post("/api/vocabulary-set-mutate", {
    headers,
    data: { requestId: crypto.randomUUID(), operation: "create", title },
  });
  expect(created.ok()).toBeTruthy();
  const { current: set } = await created.json();
  const result = await request.post("/api/save", {
    headers,
    data: {
      requestId: crypto.randomUUID(),
      setId: set.id,
      setRevision: set.revision,
      preferences: pair,
      source: "manual",
      words: Array.from({ length: n }, (_, i) => ({
        term: `word-${set.id.slice(0, 8)}-${i}`,
        translation: `значення ${i}`,
        example: "Synthetic audit example.",
      })),
    },
  });
  expect(result.ok()).toBeTruthy();
  return { set: (await result.json()).current, headers };
}
async function open(page: Page, title: string) {
  await page.goto("/");
  await setsNav(page).click();
  await page
    .getByRole("button", { name: `Open ${title}`, exact: true })
    .click();
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("wordgrove-automatic-meanings", "off"),
  );
});
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: "wait" }));

test("rating-free answer uses Good, wrong answer remains Again, lost response reuses exact frozen attempt", async ({
  page,
  request,
}) => {
  const { set, headers } = await fixture(request);
  const sessions: any[] = [];
  const attempts: any[] = [];
  let first = true;
  const results: any[] = [];
  await page.route("**/api/practice", async (r) => {
    const response = await r.fetch();
    const s = await response.json();
    sessions.push(s);
    await r.fulfill({ json: s });
  });
  await page.route("**/api/answer", async (r) => {
    attempts.push(r.request().postDataJSON());
    const response = await r.fetch();
    results.push(await response.json());
    if (first) {
      first = false;
      await r.abort();
    } else await r.fulfill({ response });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Start practice", exact: true })
    .click();
  await expect(
    page.getByLabel("Your translation", { exact: true }),
  ).toBeVisible();
  const snapshot = await (await request.get("/api/state", { headers })).json();
  const current = snapshot.words.find(
    (w: any) => w.term === sessions[0].items[0].term,
  );
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(
    page.getByText("How did recall feel?", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByLabel("Your translation", { exact: true })
    .fill(current.translation);
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await page.getByRole("button", { name: "Retry answer", exact: true }).click();
  await expect(
    page.getByText("Correct · saved", { exact: true }),
  ).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[0].rating).toBe("Good");
  expect(attempts[1]).toEqual(attempts[0]);
  expect(results[1]).toMatchObject({
    correct: true,
    rating: "Good",
    duplicate: true,
  });
  const after = await (await request.get("/api/state", { headers })).json();
  expect(after.words.find((w: any) => w.id === current.id).reviews).toBe(
    current.reviews + 1,
  );
  await expect(page.locator(".recall-result")).not.toContainText("Next review");
  await page.getByRole("button", { name: "Next word", exact: true }).click();
  await page
    .getByLabel("Your translation", { exact: true })
    .fill("deliberately incorrect");
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await expect(
    page.getByText("Not quite · saved", { exact: true }),
  ).toBeVisible();
  expect(attempts[2].rating).toBe("Good");
  expect(results[2]).toMatchObject({
    correct: false,
    rating: "Again",
    earned: [],
  });
});

for (const width of [320, 390])
  test(`Add words is reachable on long set, Saved words adds only and preserves drafts/selections at ${width}`, async ({
    page,
    request,
  }) => {
    const { set, headers } = await fixture(request, 24),
      other = await fixture(request, 2);
    await page.setViewportSize({ width, height: 844 });
    await open(page, set.title);
    await page.getByRole("button", { name: "Add words", exact: true }).focus();
    await page.keyboard.press("Enter");
    const row = page.locator(".set-editor-row").first(),
      word = row.getByRole("textbox", { name: "Word", exact: true });
    await expect(word).toBeFocused();
    await expect(word).toBeInViewport();
    await word.fill("unsaved draft");
    const rowId = await row.getAttribute("data-row-id");
    const saved = page.getByRole("button", {
      name: "Saved words",
      exact: true,
    });
    await saved.click();
    await expect(
      page.getByLabel("Search saved words", { exact: true }),
    ).toBeFocused();
    const picker = page.locator(".set-existing");
    await expect(
      picker.getByRole("checkbox", {
        name: `${set.words[0].term} — ${set.words[0].translation}`,
        exact: true,
      }),
    ).toHaveCount(0);
    const candidate = other.set.words[0];
    await picker
      .getByRole("checkbox", {
        name: `${candidate.term} — ${candidate.translation}`,
        exact: true,
      })
      .check();
    await page
      .getByLabel("Search saved words", { exact: true })
      .fill("no-match");
    await expect(picker.getByRole("checkbox")).toHaveCount(0);
    await page.getByLabel("Search saved words", { exact: true }).fill("");
    const second = page.locator(".set-member-list > li").nth(1);
    await second.locator("summary").click();
    await second
      .getByRole("button", {
        name: `Move ${set.words[1].term} up`,
        exact: true,
      })
      .click();
    await expect(page.locator(".set-member-list > li").first()).toContainText(
      set.words[1].term,
    );
    await expect(
      picker.getByRole("checkbox", {
        name: `${candidate.term} — ${candidate.translation}`,
        exact: true,
      }),
    ).toBeChecked();
    const add = picker.getByRole("button", { name: "Add 1 word", exact: true });
    await add.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".set-member-list > li")).toHaveCount(25);
    await expect(
      page.getByRole("button", { name: "Add words", exact: true }),
    ).toBeFocused();
    await expect(word).toHaveValue("unsaved draft");
    await expect(row).toHaveAttribute("data-row-id", rowId!);
    const current = await (
      await request.get(`/api/vocabulary-set?id=${set.id}`, { headers })
    ).json();
    expect(current.words.map((w: any) => w.id)).toEqual([
      set.words[1].id,
      set.words[0].id,
      ...set.words.slice(2).map((w: any) => w.id),
      candidate.id,
    ]);
    expect(current.words.at(-1)).toEqual(candidate);
    const originSet = await (
      await request.get(`/api/vocabulary-set?id=${other.set.id}`, { headers })
    ).json();
    expect(originSet.words).toEqual(other.set.words);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    expect((await saved.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  });

test("Saved words success never steals focus after pointer departure; stale membership cannot overwrite", async ({
  page,
  request,
}) => {
  const { set, headers } = await fixture(request, 2),
    other = await fixture(request, 1);
  await open(page, set.title);
  await openAddWords(page);
  await page.getByRole("button", { name: "Saved words", exact: true }).click();
  const candidate = other.set.words[0];
  const picker = page.locator(".set-existing");
  await picker
    .getByRole("checkbox", {
      name: `${candidate.term} — ${candidate.translation}`,
      exact: true,
    })
    .check();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let started!: () => void;
  const sent = new Promise<void>((r) => (started = r));
  await page.route("**/api/vocabulary-set-mutate", async (r) => {
    if (r.request().postDataJSON().operation === "members") {
      const response = await r.fetch();
      started();
      await gate;
      await r.fulfill({ response });
    } else await r.continue();
  });
  await picker.getByRole("button", { name: "Add 1 word", exact: true }).click();
  await sent;
  const responseDone = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/vocabulary-set-mutate") &&
      r.request().postDataJSON().operation === "members",
  );
  // Exercise explicit pointer departure on BODY, distinct from disable-to-BODY focus.
  await page
    .locator("body")
    .dispatchEvent("pointerdown", { pointerType: "mouse", bubbles: true });
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  expect(
    await page.evaluate(() => document.activeElement === document.body),
  ).toBe(true);
  release();
  await (await responseDone).finished();
  await expect(page.locator(".set-member-list > li")).toHaveCount(3);
  await expect(
    page.getByRole("button", { name: "Add words", exact: true }),
  ).toBeEnabled();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  expect(
    await page.evaluate(() => document.activeElement === document.body),
  ).toBe(true);
  await page.unroute("**/api/vocabulary-set-mutate");
  await page.getByRole("button", { name: "Saved words", exact: true }).click();
  const next = await fixture(request, 1); // external saved word arrives only after state refresh
  await page.getByRole("button", { name: "Back to sets", exact: true }).click();
  await page.reload();
  await setsNav(page).click();
  await page
    .getByRole("button", { name: `Open ${set.title}`, exact: true })
    .click();
  await openAddWords(page);
  await page.getByRole("button", { name: "Saved words", exact: true }).click();
  await page
    .locator(".set-existing")
    .getByRole("checkbox", {
      name: `${next.set.words[0].term} — ${next.set.words[0].translation}`,
      exact: true,
    })
    .check();
  const previous = await (
    await request.get(`/api/vocabulary-set?id=${set.id}`, { headers })
  ).json();
  const changed = await request.post("/api/vocabulary-set-mutate", {
    headers,
    data: {
      operation: "rename",
      requestId: crypto.randomUUID(),
      setId: set.id,
      expectedRevision: previous.revision,
      title: set.title + " renamed",
    },
  });
  expect(changed.ok()).toBeTruthy();
  await page
    .locator(".set-existing")
    .getByRole("button", { name: "Add 1 word", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: set.title + " renamed", exact: true }),
  ).toBeVisible();
  const final = await (
    await request.get(`/api/vocabulary-set?id=${set.id}`, { headers })
  ).json();
  expect(final.words).toEqual(previous.words);
});

test("confirmed empty histories stay absent while failed reads remain actionable", async ({
  page,
}) => {
  await page.route("**/api/coaching", (r) => r.fulfill({ json: [] }));
  await page.route("**/api/skills", (r) => r.fulfill({ json: [] }));
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Progress", exact: true })
    .click();
  await expect(
    page.getByText("Loading lesson skills…", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Lesson skills", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".milestone-list")).toHaveCount(0);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(
    page.getByText("Reading saved feedback…", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Past recording feedback", { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText(/^Current language:/)).toHaveCount(0);
  await page.route("**/api/coaching", (r) =>
    r.fulfill({ status: 503, json: { error: "Unavailable" } }),
  );
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Practice", exact: true })
    .click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByText("Past recording feedback", { exact: true }).click();
  await expect(page.locator('.audio-coach [role="alert"]')).toBeVisible();
  await expect(page.locator(".audio-coach button")).toBeEnabled();
});
