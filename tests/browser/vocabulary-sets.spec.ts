import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
let headers = { Origin: "http://127.0.0.1:3101" };
const p = { learning: "English", native: "Ukrainian" };
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", {
      name: name === "Tutor" ? "Talk" : name,
      exact: true,
    });
async function mutation(request: APIRequestContext, body: any) {
  const r = await request.post("/api/vocabulary-set-mutate", {
    headers,
    data: { requestId: crypto.randomUUID(), ...body },
  });
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}
async function create(
  request: APIRequestContext,
  title = `Browser set ${crypto.randomUUID()}`,
) {
  return (await mutation(request, { operation: "create", title })).current;
}
async function save(request: APIRequestContext, set: any, terms: string[]) {
  const r = await request.post("/api/save", {
    headers,
    data: {
      setId: set.id,
      setRevision: set.revision,
      requestId: crypto.randomUUID(),
      preferences: p,
      source: "manual",
      words: terms.map((term) => ({
        term,
        translation: `значення ${term}`,
        example: "",
        part: "word",
      })),
    },
  });
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()).current;
}
async function enter(page: Page, title?: string) {
  await page.goto("/");
  await nav(page, "Words").click();
  await page.getByRole("button", { name: "Sets", exact: true }).click();
  if (title)
    await page
      .getByRole("button", { name: `Open ${title}`, exact: true })
      .click();
}
async function addRow(page: Page) {
  const details = page.locator(".set-add");
  if ((await details.getAttribute("open")) === null)
    await details.locator("summary").click();
  await details
    .getByRole("button", { name: "Add another word", exact: true })
    .click();
  return page.locator(".set-editor-row").last();
}
test.beforeEach(async ({ request, baseURL }) => {
  headers = { Origin: baseURL! };
  await request.post("/api/preferences", { headers, data: p });
});
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

test("Sets-first create/edit batch preserves stable numbered drafts on reload, focuses new/adjacent rows, and saves with one request", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page);
  await expect(
    page.getByRole("button", { name: "Sets", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const title = `New rows ${crypto.randomUUID()}`;
  await page.getByRole("button", { name: "Create set", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Set title", exact: true })
    .fill(title);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Learn 0 words", exact: true }),
  ).toHaveCount(0);
  let rows = page.locator(".set-editor-row");
  await expect(rows).toHaveCount(1);
  await expect(
    rows.first().getByRole("textbox", { name: "Word", exact: true }),
  ).toBeFocused();
  const termA = `batch-a-${crypto.randomUUID().slice(0, 8)}`,
    termB = `batch-b-${crypto.randomUUID().slice(0, 8)}`;
  await rows
    .first()
    .getByRole("textbox", { name: "Word", exact: true })
    .fill(termA);
  await rows
    .first()
    .getByRole("textbox", { name: "Translation", exact: true })
    .fill("перший");
  await page
    .getByRole("button", { name: "Add another word", exact: true })
    .click();
  await expect(
    rows.nth(1).getByRole("textbox", { name: "Word", exact: true }),
  ).toBeFocused();
  await rows
    .nth(1)
    .getByRole("textbox", { name: "Word", exact: true })
    .fill(termB);
  await rows
    .nth(1)
    .getByRole("textbox", { name: "Translation", exact: true })
    .fill("другий");
  const ids = await rows.evaluateAll((nodes) =>
    nodes.map((n) => n.getAttribute("data-row-id")),
  );
  await page.reload();
  await nav(page, "Words").click();
  await page
    .getByRole("button", { name: `Open ${title}`, exact: true })
    .click();
  rows = page.locator(".set-editor-row");
  await expect(rows).toHaveCount(2);
  expect(
    await rows.evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute("data-row-id")),
    ),
  ).toEqual(ids);
  await expect(
    rows.first().getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue(termA);
  await expect(
    rows.nth(1).getByRole("textbox", { name: "Translation", exact: true }),
  ).toHaveValue("другий");
  await page
    .getByRole("button", { name: "Add another word", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Remove new word 3", exact: true })
    .click();
  await expect(
    rows.nth(1).getByRole("textbox", { name: "Word", exact: true }),
  ).toBeFocused();
  const bodies: any[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/save")) bodies.push(r.postDataJSON());
  });
  await page.getByRole("button", { name: "Save words", exact: true }).click();
  await expect(page.locator(".set-member-list > li")).toHaveCount(2);
  await expect(
    page.getByRole("button", { name: "Learn 2 words", exact: true }),
  ).toBeEnabled();
  expect(bodies).toHaveLength(1);
  expect(bodies[0].words.map((w: any) => w.term)).toEqual([termA, termB]);
  expect(new Set(bodies[0].words.map((w: any) => w.term)).size).toBe(2);
  const result = await (
    await request.get(`/api/vocabulary-set?id=${bodies[0].setId}`)
  ).json();
  expect(result.words.map((w: any) => w.term)).toEqual([termA, termB]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("named-set Learn defaults visibly to ten, blocks twenty-one, and hands off exactly chosen ordered IDs and title", async ({
  page,
  request,
}) => {
  const title = `Selection ${crypto.randomUUID()}`,
    set = await save(
      request,
      await create(request, title),
      Array.from(
        { length: 21 },
        (_, i) => `choose-${i}-${crypto.randomUUID().slice(0, 5)}`,
      ),
    );
  await page.route("**/api/set-lesson", (r) => r.fulfill({ json: null }));
  await enter(page, title);
  await expect(
    page.getByRole("button", { name: "Learn 10 words", exact: true }),
  ).toBeEnabled();
  const details = page.locator(".set-selection-details");
  await details.locator("summary").click();
  const boxes = details.getByRole("checkbox");
  await expect(boxes).toHaveCount(21);
  expect(
    await boxes.evaluateAll(
      (nodes) => nodes.filter((n) => (n as HTMLInputElement).checked).length,
    ),
  ).toBe(10);
  for (const box of await boxes.all()) await box.check();
  await expect(
    page.getByRole("button", { name: "Learn 21 words", exact: true }),
  ).toBeDisabled();
  await expect(details.getByRole("alert")).toContainText(
    "none will be dropped",
  );
  await boxes.first().uncheck();
  const expected = set.words.slice(1).map((w: any) => w.id);
  await page
    .getByRole("button", { name: "Learn 20 words", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Learn a vocabulary set", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Lesson name (optional)", exact: true }),
  ).toHaveValue(title);
  const selection = page.locator(".set-select-list input[type=checkbox]");
  expect(
    await selection.evaluateAll(
      (nodes) => nodes.filter((n) => (n as HTMLInputElement).checked).length,
    ),
  ).toBe(20);
  let body: any = null;
  await page.route("**/api/set-start", async (r) => {
    body = r.request().postDataJSON();
    await r.fulfill({
      status: 400,
      json: { error: "Selection captured without starting a lesson." },
    });
  });
  for (const input of await page.locator(".set-definitions input").all())
    await input.fill("A small item used for a clear practice activity.");
  await page
    .getByRole("button", { name: "Start 20-word lesson", exact: true })
    .click();
  await expect.poll(() => body).not.toBeNull();
  expect(body.wordIds).toEqual(expected);
  expect(body.name).toBe(title);
});

test("lost committed Save retries exact immutable payload after later unlink and adopts current empty membership without resurrection", async ({
  page,
  request,
}) => {
  const s = await create(request),
    term = `lost-${crypto.randomUUID().slice(0, 8)}`;
  await enter(page, s.title);
  const row = await addRow(page);
  await row.getByRole("textbox", { name: "Word", exact: true }).fill(term);
  await row
    .getByRole("textbox", { name: "Translation", exact: true })
    .fill("збережено");
  const attempts: string[] = [];
  let first = true;
  await page.route("**/api/save", async (r) => {
    attempts.push(r.request().postData()!);
    const response = await r.fetch();
    if (first) {
      first = false;
      await r.abort();
    } else await r.fulfill({ response });
  });
  await page.route("**/api/vocabulary-mutation?*", (r) =>
    r.fulfill({ status: 503, json: { error: "Read unavailable." } }),
  );
  await page.getByRole("button", { name: "Save words", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Read saved change", exact: true }),
  ).toBeEnabled();
  await expect(
    row.getByRole("textbox", { name: "Word", exact: true }),
  ).toBeDisabled();
  const committed = await (
    await request.get(`/api/vocabulary-set?id=${s.id}`)
  ).json();
  expect(committed.words).toHaveLength(1);
  await mutation(request, {
    operation: "members",
    setId: s.id,
    expectedRevision: committed.revision,
    wordIds: [],
  });
  await page
    .getByRole("button", { name: "Retry same change", exact: true })
    .click();
  await expect(page.locator(".set-member-list > li")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Read saved change", exact: true }),
  ).toHaveCount(0);
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toBe(attempts[1]);
  const current = await (
    await request.get(`/api/vocabulary-set?id=${s.id}`)
  ).json();
  expect(current.words).toHaveLength(0);
  expect(
    (await (await request.get("/api/state")).json()).words.some(
      (w: any) => w.id === committed.words[0].id,
    ),
  ).toBe(true);
});

test("restored large valid pending body survives StrictMode GET failure with no mutation resend or focus stealing", async ({
  page,
  request,
  baseURL,
}) => {
  const s = await create(request),
    state = await (await request.get("/api/state")).json(),
    requestId = crypto.randomUUID();
  const pending = {
    route: "save",
    scope: "sets",
    body: {
      requestId,
      setId: s.id,
      setRevision: s.revision,
      source: "manual",
      preferences: p,
      words: Array.from({ length: 100 }, (_, i) => ({
        term: `row-${i}`.padEnd(100, "t"),
        translation: "m".repeat(200),
        example: "e".repeat(285),
        part: "word",
      })),
    },
  };
  const raw = JSON.stringify(pending);
  expect(Buffer.byteLength(JSON.stringify(pending.body))).toBeLessThanOrEqual(
    65536,
  );
  expect(raw.length).toBeGreaterThan(64000);
  await page.addInitScript(({ key, raw }) => sessionStorage.setItem(key, raw), {
    key: `wordgrove-set-pending:${state.profile.id}`,
    raw,
  });
  let gets = 0,
    posts = 0;
  await page.route("**/api/vocabulary-mutation?*", async (r) => {
    gets++;
    await r.fulfill({
      status: 503,
      json: { error: "Saved result unavailable." },
    });
  });
  page.on("request", (r) => {
    if (
      r.method() === "POST" &&
      ["/api/save", "/api/vocabulary-set-mutate"].some((path) =>
        r.url().endsWith(path),
      )
    )
      posts++;
  });
  await enter(page);
  await expect(
    page.getByRole("button", { name: "Read saved change", exact: true }),
  ).toBeEnabled();
  expect(gets).toBeGreaterThanOrEqual(baseURL?.endsWith(":4700") ? 2 : 1);
  expect(posts).toBe(0);
  expect(
    await page.evaluate(
      (key) => sessionStorage.getItem(key),
      `wordgrove-set-pending:${state.profile.id}`,
    ),
  ).toBe(raw);
  await page.getByRole("button", { name: "All words", exact: true }).click();
  const search = page.getByRole("textbox", {
    name: "Search words",
    exact: true,
  });
  await search.fill("reading");
  await expect(search).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Create set", exact: true }),
  ).toHaveCount(0);
  expect(posts).toBe(0);
});

test("stable row UUIDs isolate late meaning suggestions after removal; quiet whole choices and mic privacy stay accessible", async ({
  page,
  request,
}) => {
  const s = await create(request);
  await page.route("**/api/state", async (r) => {
    const value = await (await r.fetch()).json();
    await r.fulfill({ json: { ...value, liveConfigured: true } });
  });
  await enter(page, s.title);
  const first = await addRow(page);
  await first
    .getByRole("textbox", { name: "Word", exact: true })
    .fill("resiliant");
  const second = await addRow(page);
  await second
    .getByRole("textbox", { name: "Word", exact: true })
    .fill("survivor");
  const id = await second.getAttribute("data-row-id");
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let calls = 0;
  const profile = (await (await request.get("/api/state")).json()).profile;
  await page.route("**/api/manual-meaning", async (r) => {
    const input = r.request().postDataJSON(),
      first = calls++ === 0;
    if (first) await gate;
    await r.fulfill({
      json: {
        requestId: input.requestId,
        term: input.term,
        profileId: profile.id,
        levelContext: {
          profileId: profile.id,
          level: null,
          levelRevision: 0,
          contract: "level-examples-v1",
        },
        state: "succeeded",
        result: {
          suggestions: [
            {
              term: first ? "resilient" : "survivor",
              meaning: first ? "стійкий" : "той, хто вижив",
              hint: "",
            },
          ],
          note: "",
        },
      },
    });
  });
  await page
    .locator(".set-editor-row")
    .first()
    .getByRole("textbox", { name: "Translation", exact: true })
    .click();
  await expect.poll(() => calls).toBe(1);
  await page
    .getByRole("button", { name: "Remove new word 1", exact: true })
    .click();
  release();
  const remaining = page.locator(".set-editor-row");
  await expect(remaining).toHaveCount(1);
  expect(await remaining.getAttribute("data-row-id")).toBe(id);
  await expect(
    remaining.getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue("survivor");
  await expect(
    page.getByRole("button", { name: /^Use resilient/ }),
  ).toHaveCount(0);
  await expect(
    page.locator(".set-add").getByText(/API charges apply/),
  ).toHaveCount(0);
  await remaining
    .getByRole("textbox", { name: "Translation", exact: true })
    .click();
  await remaining
    .getByRole("button", { name: "Use survivor: той, хто вижив", exact: true })
    .click();
  await expect(
    remaining.getByRole("textbox", { name: "Translation", exact: true }),
  ).toHaveValue("той, хто вижив");
  expect(calls).toBe(2);
});

test("destination import links saved nonmembers, disables members, keeps canonical meaning/SRS and leaves no-set duplicate UX unchanged", async ({
  page,
  request,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8),
    s = await save(request, await create(request), [`member-${suffix}`]);
  const existingTerm = `existing-${suffix}`,
    newTerm = `new-${suffix}`;
  await request.post("/api/save", {
    headers,
    data: {
      source: "manual",
      preferences: p,
      words: [
        {
          term: existingTerm,
          translation: "existing saved meaning",
          example: "Saved example.",
          part: "noun",
        },
      ],
    },
  });
  const existing = (await (await request.get("/api/state")).json()).words.find(
    (w: any) => w.term === existingTerm,
  );
  await enter(page, s.title);
  await page
    .getByRole("button", { name: "Import image or PDF to set", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Destination set", exact: true }),
  ).toHaveValue(s.id);
  await expect(page.getByText("Reading destination set…")).toHaveCount(0);
  await page.getByRole("button", { name: "Image or PDF", exact: true }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/cz-source-words.jpg");
  await page.route("**/api/extract", (r) =>
    r.fulfill({
      json: {
        preferences: p,
        source: "live",
        words: [
          {
            term: existingTerm,
            translation: "incoming wrong meaning",
            example: "",
            part: "word",
          },
          {
            term: s.words[0].term,
            translation: "member",
            example: "",
            part: "word",
          },
          { term: newTerm, translation: "нове", example: "", part: "word" },
        ],
      },
    }),
  );
  await page
    .getByRole("button", { name: "Preview words", exact: true })
    .click();
  const rows = page.locator(".preview-row");
  await expect(rows.nth(0).getByRole("checkbox")).toBeEnabled();
  await expect(rows.nth(0).getByRole("checkbox")).toBeChecked();
  await expect(
    rows.nth(0).getByRole("textbox", { name: "Translation", exact: true }),
  ).toHaveValue("existing saved meaning");
  await expect(
    rows.nth(0).getByRole("textbox", { name: "Translation", exact: true }),
  ).toHaveAttribute("readonly", "");
  await expect(rows.nth(1).getByRole("checkbox")).toBeDisabled();
  await expect(rows.nth(1)).toContainText("Already in this set");
  await page
    .getByRole("combobox", { name: "Destination set", exact: true })
    .selectOption("");
  await expect(rows.nth(0).getByRole("checkbox")).toBeDisabled();
  await expect(rows.nth(0)).toContainText("Already saved");
  await page
    .getByRole("combobox", { name: "Destination set", exact: true })
    .selectOption(s.id);
  await expect(page.getByText("Reading destination set…")).toHaveCount(0);
  await rows.nth(0).getByRole("checkbox").check();
  const bodies: any[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/save")) bodies.push(r.postDataJSON());
  });
  await page
    .getByRole("button", { name: "Save 2 selected words", exact: true })
    .click();
  await expect(page.locator(".set-member-list > li")).toHaveCount(3);
  expect(bodies).toHaveLength(1);
  expect(bodies[0].setId).toBe(s.id);
  expect(bodies[0].words.map((w: any) => w.term)).toEqual([
    existingTerm,
    newTerm,
  ]);
  const after = await (await request.get("/api/state")).json();
  expect(after.words.find((w: any) => w.id === existing.id)).toEqual(existing);
});

test("native keyboard Save failure focuses recovery after busy, held keys do not repeat, null Read focuses Retry and retry keeps exact payload", async ({
  page,
  request,
}) => {
  const s = await create(request);
  await enter(page, s.title);
  const row = await addRow(page);
  await row
    .getByRole("textbox", { name: "Word", exact: true })
    .fill("keyboard-draft");
  await row
    .getByRole("textbox", { name: "Translation", exact: true })
    .fill("значення");
  let gets = 0;
  const bodies: string[] = [];
  let releaseRetry!: () => void;
  const retryResponse = new Promise<void>((resolve) => {
    releaseRetry = resolve;
  });
  await page.route("**/api/save", async (r) => {
    bodies.push(r.request().postData()!);
    if (bodies.length === 2) await retryResponse;
    await r.fulfill({ status: 503, json: { error: "Save unavailable." } });
  });
  await page.route("**/api/vocabulary-mutation?*", async (r) => {
    gets++;
    await r.fulfill({ json: null });
  });
  await page.keyboard.press("Tab");
  await expect(
    row.getByRole("button", { name: "Remove new word 1", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Save words", exact: true }),
  ).toBeFocused();
  await page.keyboard.down("Enter");
  const read = page.getByRole("button", {
    name: "Read saved change",
    exact: true,
  });
  await expect(read).toBeFocused();
  const count = gets;
  await page.keyboard.down("Enter");
  expect(gets).toBe(count);
  expect(bodies).toHaveLength(1);
  await page.keyboard.up("Enter");
  await page.keyboard.down("Enter");
  await expect(
    page.getByRole("button", { name: "Retry same change", exact: true }),
  ).toBeFocused();
  await page.keyboard.down("Enter");
  expect(bodies).toHaveLength(1);
  await page.keyboard.up("Enter");
  await page.keyboard.down("Enter");
  await expect.poll(() => bodies.length).toBe(2);
  await expect(read).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Retry same change", exact: true }),
  ).toHaveCount(0);
  releaseRetry();
  await expect(read).toBeFocused();
  await page.keyboard.up("Enter");
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toBe(bodies[0]);
});

test("confirmed save remains saved when secondary list/state refresh fails; set deletion leaves the words visible in All words", async ({
  page,
  request,
}) => {
  const s = await create(request),
    term = `confirmed-${crypto.randomUUID().slice(0, 8)}`;
  await enter(page, s.title);
  const row = await addRow(page);
  await row.getByRole("textbox", { name: "Word", exact: true }).fill(term);
  await row
    .getByRole("textbox", { name: "Translation", exact: true })
    .fill("збережено");
  await page.route("**/api/vocabulary-sets", (r) =>
    r.fulfill({ status: 503, json: { error: "List unavailable." } }),
  );
  await page.route("**/api/state", (r) =>
    r.fulfill({ status: 503, json: { error: "State unavailable." } }),
  );
  await page.getByRole("button", { name: "Save words", exact: true }).click();
  await expect(page.locator(".set-member-list > li")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Read saved change", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Learn 1 words", exact: true }),
  ).toBeEnabled();
  await page.unroute("**/api/state");
  await page.unroute("**/api/vocabulary-sets");
  await page.locator(".set-options summary").click();
  await page
    .getByRole("button", { name: "Delete set · keep words", exact: true })
    .click();
  await expect(page.locator(".set-detail")).toHaveCount(0);
  expect(
    await (await request.get(`/api/vocabulary-set?id=${s.id}`)).json(),
  ).toBeNull();
  expect(
    (await (await request.get("/api/state")).json()).words.some(
      (w: any) => w.term === term,
    ),
  ).toBe(true);
});

test("a ten-word named handoff stays compact inside a hundred-word journey, retains original options and never drops a missing ID", async ({
  page,
  request,
}) => {
  const set = await save(
      request,
      await create(request),
      Array.from(
        { length: 10 },
        (_, i) => `handoff-${i}-${crypto.randomUUID().slice(0, 6)}`,
      ),
    ),
    original = set.words.map((w: any) => w.id);
  const state = await (await request.get("/api/state")).json();
  let missing = false;
  const outside = Array.from({ length: 90 }, (_, i) => ({
    ...set.words[0],
    id: crypto.randomUUID(),
    term: `Outside bank ${i}`,
    translation: `outside meaning ${i}`,
  }));
  await page.route("**/api/state", (r) =>
    r.fulfill({
      json: {
        ...state,
        liveConfigured: true,
        words: [
          ...set.words.filter((w: any) => !missing || w.id !== original[0]),
          ...outside,
        ],
      },
    }),
  );
  await page.route("**/api/set-lesson", (r) => r.fulfill({ json: null }));
  await enter(page, set.title);
  await page
    .getByRole("button", { name: "Learn 10 words", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Learn a vocabulary set", exact: true }),
  ).toBeVisible();
  const details = page.locator(".lesson-word-options"),
    options = details.locator("input[type=checkbox]");
  await expect(details).not.toHaveAttribute("open");
  await expect(options).toHaveCount(10);
  expect(
    await options.evaluateAll((nodes) =>
      nodes.map((n) => (n as HTMLInputElement).value),
    ),
  ).toEqual(original);
  await expect(
    page.locator(".set-select-list").getByText(/Outside bank/),
  ).toHaveCount(0);
  await expect(
    page.getByRole("textbox", { name: "Lesson name (optional)", exact: true }),
  ).toHaveValue(set.title);
  await page.getByText("Options", { exact: true }).click();
  await page
    .getByRole("combobox", { name: "Content", exact: true })
    .selectOption("free");
  const definitions = page.locator(".set-definitions input");
  await expect(definitions).toHaveCount(10);
  await definitions
    .first()
    .fill("A useful object in a clear everyday situation.");
  await page
    .getByRole("combobox", { name: "Content", exact: true })
    .selectOption("live");
  await expect(definitions).toHaveCount(1);
  await expect(definitions.first()).toHaveValue(
    "A useful object in a clear everyday situation.",
  );
  let payload: any = null;
  await page.route("**/api/set-start", async (r) => {
    payload = r.request().postDataJSON();
    await r.fulfill({
      status: 400,
      json: { error: "Captured explicit selection; no paid call." },
    });
  });
  await page
    .getByRole("button", { name: "Start 10-word lesson", exact: true })
    .click();
  await expect.poll(() => payload).not.toBeNull();
  expect(payload.wordIds).toEqual(original);
  expect(payload.name).toBe(set.title);
  expect(payload.manualDefinitions).toHaveLength(1);
  await details.locator("summary").click();
  await options.first().uncheck();
  await expect(options).toHaveCount(10);
  await options.first().check();
  await expect(options).toHaveCount(10);
  await page.evaluate(
    ({ key, value }) => sessionStorage.setItem(key, JSON.stringify(value)),
    {
      key: `wordgrove-lesson-selection:${state.profile.id}`,
      value: {
        profileId: state.profile.id,
        wordIds: original,
        name: set.title,
      },
    },
  );
  missing = true;
  await page.reload();
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await expect(
    page.locator(".lesson-word-options input[type=checkbox]"),
  ).toHaveCount(10);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "selection has not been reduced" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start 10-word lesson", exact: true }),
  ).toBeDisabled();
  expect(
    await page
      .locator(".lesson-word-options input[type=checkbox]")
      .evaluateAll(
        (nodes) => nodes.filter((n) => (n as HTMLInputElement).checked).length,
      ),
  ).toBe(10);
});

test("numbered editor aligns Word and Meaning in desktop columns, keeps choices under Meaning and preserves the stacked mobile layout", async ({
  page,
  request,
}) => {
  const set = await create(request);
  const state = await (await request.get("/api/state")).json();
  await page.route("**/api/state", (r) =>
    r.fulfill({ json: { ...state, liveConfigured: true } }),
  );
  let calls = 0;
  await page.route("**/api/manual-meaning", async (r) => {
    calls++;
    const input = r.request().postDataJSON();
    await r.fulfill({
      json: {
        requestId: input.requestId,
        profileId: state.profile.id,
        term: input.term,
        levelContext: {
          profileId: state.profile.id,
          level: null,
          levelRevision: 0,
          contract: "level-examples-v1",
        },
        state: "succeeded",
        result: {
          suggestions: [
            { term: "unusual", meaning: "незвичайний", hint: "not common" },
          ],
          note: "",
        },
      },
    });
  });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await enter(page, set.title);
  await expect(
    page
      .locator(".set-detail .page-heading")
      .getByText(
        `${state.preferences.learning} → ${state.preferences.native} · Add your first words below.`,
        { exact: true },
      ),
  ).toBeVisible();
  const row = await addRow(page),
    word = row.getByRole("textbox", { name: "Word", exact: true }),
    meaning = row.getByRole("textbox", { name: "Translation", exact: true });
  await word.fill("unusal");
  await row.getByRole("textbox", { name: "Translation", exact: true }).click();
  const choice = row.getByRole("button", {
    name: "Use unusual: незвичайний",
    exact: true,
  });
  await expect(choice).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1100 });
    const w = (await word.boundingBox())!,
      m = (await meaning.boundingBox())!,
      c = (await choice.boundingBox())!;
    if (width === 1440) {
      expect(Math.abs(w.y - m.y)).toBeLessThanOrEqual(2);
      expect(m.x).toBeGreaterThan(w.x + w.width);
      expect(c.x).toBeGreaterThanOrEqual(m.x - 1);
      expect(c.x + c.width).toBeLessThanOrEqual(m.x + m.width + 1);
    } else {
      expect(m.y).toBeGreaterThanOrEqual(w.y + w.height);
      expect(Math.abs(m.x - w.x)).toBeLessThanOrEqual(1);
    }
    expect(c.y).toBeGreaterThanOrEqual(m.y + m.height);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await expect(
    page.locator(".set-add").getByText(/API charges apply/),
  ).toHaveCount(0);
  await expect(
    row.getByRole("button", { name: "Dictate word", exact: true }),
  ).toHaveAccessibleDescription(/may send audio/);
  expect(calls).toBe(1);
});

test("cold open-set handoff retains its one-shot pointer until a current read commits, including StrictMode replay", async ({
  page,
  request,
}, testInfo) => {
  const set = await save(request, await create(request), [
    "handoff-one",
    "handoff-two",
    "handoff-three",
  ]);
  const profile = (await (await request.get("/api/state")).json()).profile.id;
  await page.addInitScript(
    ({ profile, id }) =>
      sessionStorage.setItem(`wordgrove-open-set:${profile}`, id),
    { profile, id: set.id },
  );
  let release!: () => void,
    reads = 0,
    writes = 0;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  await page.route(`**/api/vocabulary-set?id=${set.id}`, async (r) => {
    reads++;
    await gate;
    await r.continue();
  });
  page.on("request", (r) => {
    if (r.method() === "POST") writes++;
  });
  try {
    await page.goto("/");
    await nav(page, "Words").click();
    await expect.poll(() => reads).toBeGreaterThanOrEqual(1);
    expect(
      await page.evaluate(
        (profile) => sessionStorage.getItem(`wordgrove-open-set:${profile}`),
        profile,
      ),
    ).toBe(set.id);
    release();
    await expect(
      page.getByRole("heading", { name: set.title, exact: true }),
    ).toBeVisible();
    await expect(page.locator(".set-member-list > li")).toHaveCount(3);
    await expect
      .poll(() =>
        page.evaluate(
          (profile) => sessionStorage.getItem(`wordgrove-open-set:${profile}`),
          profile,
        ),
      )
      .toBeNull();
    expect(writes).toBe(0);
    await testInfo.attach("cold-handoff-read-count.json", {
      body: JSON.stringify({ reads }),
      contentType: "application/json",
    });
  } finally {
    release();
  }
});
