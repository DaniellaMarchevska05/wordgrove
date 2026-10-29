import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { createSetUI, setsNav } from "./set-paths";
const pair = { learning: "English", native: "Ukrainian" };
const headers = { Origin: "http://127.0.0.1:3101" };
async function mutate(
  request: APIRequestContext,
  body: Record<string, unknown>,
) {
  const r = await request.post("/api/vocabulary-set-mutate", {
    headers,
    data: { requestId: crypto.randomUUID(), ...body },
  });
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.json();
}
async function state(request: APIRequestContext) {
  return (await request.get("/api/state")).json();
}
async function newProfile(request: APIRequestContext) {
  await request.post("/api/preferences", { headers, data: pair });
}
async function openSet(page: Page, title: string) {
  await setsNav(page).click();
  await page
    .getByRole("button", { name: `Open ${title}`, exact: true })
    .click();
}
const row = (page: Page) => page.locator(".set-editor-row").first();
test.beforeEach(async ({ request }) => newProfile(request));
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});
for (const width of [320, 390])
  test(`sets-only ${width}: global creation focuses title, keeps Enter deliberate, saves only into named set`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route("**/api/state", async (r) => {
      const s = await (await r.fetch()).json();
      await r.fulfill({
        json: {
          ...s,
          words: [],
          progress: { ...s.progress, total: 0, due: 0 },
        },
      });
    });
    const saves: any[] = [];
    const paid: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST") {
        if (r.url().endsWith("/api/save")) saves.push(r.postDataJSON());
        if (/\/(extract|manual-meaning|tutor-turn|reply-voice)$/.test(r.url()))
          paid.push(r.url());
      }
    });
    await page.goto("/");
    const create = page.getByRole("button", {
      name: "Create set",
      exact: true,
    });
    await create.focus();
    await page.keyboard.down("Enter");
    const title = page.getByRole("textbox", { name: "Set title", exact: true });
    await expect(title).toBeFocused();
    await title.fill(`Mobile ${width} ${crypto.randomUUID()}`);
    await page.keyboard.down("Enter");
    await expect(page.locator(".set-detail")).toHaveCount(0);
    await page.keyboard.up("Enter");
    await expect(
      page.getByRole("button", { name: "All words", exact: true }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await row(page)
      .getByRole("textbox", { name: "Word", exact: true })
      .fill(`mobile-${width}-${crypto.randomUUID().slice(0, 6)}`);
    await row(page)
      .getByRole("textbox", { name: "Translation", exact: true })
      .fill("слово");
    await page.getByRole("button", { name: "Save words", exact: true }).click();
    await expect(page.locator(".set-member-list > li")).toHaveCount(1);
    expect(saves).toHaveLength(1);
    expect(saves[0].setId).toBeTruthy();
    expect(saves[0].setRevision).toBe(1);
    expect(saves[0].requestId).toBeTruthy();
    expect(paid).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    expect((await setsNav(page).boundingBox())!.height).toBeGreaterThanOrEqual(
      48,
    );
  });

test("saved words are explicitly linked and remain recoverable with original progress after unlink and set deletion", async ({
  page,
  request,
}) => {
  const term = `kept-${crypto.randomUUID().slice(0, 8)}`;
  await request.post("/api/save", {
    headers,
    data: {
      preferences: pair,
      source: "manual",
      words: [{ term, translation: "збережено", example: "", part: "word" }],
    },
  });
  const before = (await state(request)).words.find((w: any) => w.term === term);
  await page.goto("/");
  await setsNav(page).click();
  await expect(
    page.getByText(/saved words? (is|are) available to link/),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Link saved words", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Set title", exact: true })
    .fill(`Recovery ${term}`);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const links = page.locator(".set-existing");
  await expect(links).toHaveAttribute("open", "");
  await links
    .getByRole("checkbox", { name: `${term} — збережено`, exact: true })
    .check();
  await links
    .getByRole("button", { name: "Save membership (1)", exact: true })
    .click();
  await expect(page.locator(".set-member-list > li")).toHaveCount(1);
  let set = (await (await request.get("/api/vocabulary-sets")).json()).find(
    (s: any) => s.title === `Recovery ${term}`,
  );
  expect(
    (await (await request.get(`/api/vocabulary-set?id=${set.id}`)).json())
      .words[0].id,
  ).toBe(before.id);
  await page.locator(".set-member-list details summary").click();
  await page
    .getByRole("button", { name: `Remove ${term} from set`, exact: true })
    .click();
  await expect(page.locator(".set-member-list > li")).toHaveCount(0);
  expect(
    (await state(request)).words.find((w: any) => w.id === before.id),
  ).toEqual(before);
  await links
    .getByRole("checkbox", { name: `${term} — збережено`, exact: true })
    .check();
  await links
    .getByRole("button", { name: "Save membership (1)", exact: true })
    .click();
  await expect(page.locator(".set-member-list > li")).toHaveCount(1);
  await page.locator(".set-options summary").click();
  await page
    .getByRole("button", { name: "Delete set · keep words", exact: true })
    .click();
  await expect(page.locator(".set-detail")).toHaveCount(0);
  expect(
    (await state(request)).words.find((w: any) => w.id === before.id),
  ).toEqual(before);
  await expect(
    page.getByRole("button", { name: "Link saved words", exact: true }),
  ).toBeVisible();
});

test("shared editing stays inside the set, preserves new row draft, identity and schedule", async ({
  page,
  request,
}) => {
  const term = `shared-${crypto.randomUUID().slice(0, 6)}`;
  const { current: s } = await mutate(request, {
    operation: "create",
    title: `Edit ${term}`,
  });
  await request.post("/api/save", {
    headers,
    data: {
      setId: s.id,
      setRevision: s.revision,
      requestId: crypto.randomUUID(),
      preferences: pair,
      source: "manual",
      words: [{ term, translation: "старе", example: "", part: "word" }],
    },
  });
  const before = (await state(request)).words.find((w: any) => w.term === term);
  await page.goto("/");
  await openSet(page, s.title);
  await page.locator(".set-add summary").click();
  await page
    .getByRole("button", { name: "Add another word", exact: true })
    .click();
  await row(page)
    .getByRole("textbox", { name: "Word", exact: true })
    .fill("unsaved-draft");
  const draftId = await row(page).getAttribute("data-row-id");
  await page.locator(".set-member-list details summary").click();
  const edit = page.getByRole("button", {
    name: `Edit shared word ${term}`,
    exact: true,
  });
  await edit.click();
  const dialog = page.getByRole("dialog", { name: "Edit word", exact: true });
  await dialog
    .getByRole("textbox", { name: "Translation", exact: true })
    .fill("нове");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: s.title, exact: true }),
  ).toBeVisible();
  await expect(page.locator(".set-member-list")).toContainText("нове");
  await expect(
    row(page).getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue("unsaved-draft");
  expect(await row(page).getAttribute("data-row-id")).toBe(draftId);
  const after = (await state(request)).words.find(
    (w: any) => w.id === before.id,
  );
  expect({ ...after, translation: before.translation }).toEqual(before);
  await expect(
    page.getByRole("button", { name: "All words", exact: true }),
  ).toHaveCount(0);
});

test("deleted import destination stays blocked with preview retained; explicit new target is required, no loose save", async ({
  page,
  request,
}) => {
  const { current: s } = await mutate(request, {
    operation: "create",
    title: `Import ${crypto.randomUUID()}`,
  });
  const { current: other } = await mutate(request, {
    operation: "create",
    title: `Other ${crypto.randomUUID()}`,
  });
  const term = `import-${crypto.randomUUID().slice(0, 6)}`;
  await page.route("**/api/state", async (r) => {
    const value = await (await r.fetch()).json();
    await r.fulfill({ json: { ...value, liveConfigured: true } });
  });
  await page.route("**/api/extract", (r) =>
    r.fulfill({
      json: {
        source: "live",
        preferences: pair,
        words: [{ term, translation: "імпорт", example: "", part: "word" }],
      },
    }),
  );
  const saves: any[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/save"))
      saves.push(r.postDataJSON());
  });
  await page.goto("/");
  await openSet(page, s.title);
  await page
    .getByRole("button", { name: "Import image or PDF to set", exact: true })
    .click();
  const destination = page.getByRole("combobox", {
    name: "Destination set",
    exact: true,
  });
  await expect(destination).toHaveValue(s.id);
  await expect(destination.locator('option[value=""]')).toHaveAttribute(
    "disabled",
    "",
  );
  await page.getByRole("button", { name: "Image or PDF", exact: true }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/cz-source-words.jpg");
  await page
    .getByRole("button", { name: "Preview words", exact: true })
    .click();
  await expect(page.locator(".preview-row")).toHaveCount(1);
  await mutate(request, {
    operation: "delete",
    setId: s.id,
    expectedRevision: 1,
  });
  const save = page.getByRole("button", {
    name: "Save 1 selected word",
    exact: true,
  });
  await save.click();
  await expect(
    page.getByText(
      "This destination set was removed. Choose another set or create one.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(destination).toHaveValue(s.id);
  expect(saves).toHaveLength(1);
  expect(saves[0].setId).toBe(s.id);
  expect((await state(request)).words.some((w: any) => w.term === term)).toBe(
    false,
  );
  await expect(
    page
      .locator(".preview-row")
      .getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue(term);
  await destination.selectOption(other.id);
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.locator(".set-member-list")).toContainText(term);
  expect(saves).toHaveLength(2);
  expect(saves.every((v) => v.setId && v.setRevision && v.requestId)).toBe(
    true,
  );
  expect(saves[1].setId).toBe(other.id);
});

test("sample create readback seeds once; edited draft survives reload, no word save until explicit Save", async ({
  page,
  request,
}) => {
  await page.route("**/api/state", async (r) => {
    const s = await (await r.fetch()).json();
    await r.fulfill({
      json: { ...s, words: [], progress: { ...s.progress, total: 0, due: 0 } },
    });
  });
  const saves: any[] = [];
  let creates = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/save"))
      saves.push(r.postDataJSON());
  });
  await page.route("**/api/vocabulary-set-mutate", async (r) => {
    creates++;
    await r.fetch();
    await r.abort("failed");
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Create sample set", exact: true })
    .click();
  const title = `Samples ${crypto.randomUUID()}`;
  await page
    .getByRole("textbox", { name: "Set title", exact: true })
    .fill(title);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.locator(".set-editor-row")).toHaveCount(6);
  expect(creates).toBe(1);
  expect(saves).toEqual([]);
  await row(page)
    .getByRole("textbox", { name: "Translation", exact: true })
    .fill("відредаговано");
  const ids = await page
    .locator(".set-editor-row")
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-row-id")));
  await page.reload();
  await openSet(page, title);
  await expect(page.locator(".set-editor-row")).toHaveCount(6);
  await expect(
    row(page).getByRole("textbox", { name: "Translation", exact: true }),
  ).toHaveValue("відредаговано");
  expect(
    await page
      .locator(".set-editor-row")
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-row-id"))),
  ).toEqual(ids);
  expect(saves).toEqual([]);
  await page.getByRole("button", { name: "Save words", exact: true }).click();
  await expect(page.locator(".set-member-list > li")).toHaveCount(6);
  expect(saves).toHaveLength(1);
  expect(saves[0].source).toBe("demo");
  expect(saves[0].setId).toBeTruthy();
});

test("pending sample creation keeps its own intent across a newer blank handoff and recovery", async ({
  page,
}) => {
  await page.route("**/api/state", async (r) => {
    const s = await (await r.fetch()).json();
    await r.fulfill({
      json: { ...s, words: [], progress: { ...s.progress, total: 0, due: 0 } },
    });
  });
  let reads = 0,
    creates = 0,
    saves = 0;
  await page.route("**/api/vocabulary-set-mutate", async (r) => {
    creates++;
    await r.fetch();
    await r.abort("failed");
  });
  await page.route("**/api/vocabulary-mutation?*", async (r) => {
    reads++;
    if (reads === 1)
      await r.fulfill({ status: 503, json: { error: "Read unavailable" } });
    else await r.continue();
  });
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/save")) saves++;
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Create sample set", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Set title", exact: true })
    .fill(`Pending samples ${crypto.randomUUID()}`);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Read saved change", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Practice", exact: true })
    .click();
  await page.getByRole("button", { name: "Create set", exact: true }).click();
  await expect(page.locator(".set-editor-row")).toHaveCount(6);
  await expect(
    row(page).getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue("serendipity");
  expect(creates).toBe(1);
  expect(saves).toBe(0);
  expect(reads).toBeGreaterThan(1);
});

test("shared editor reads authoritative word then delayed close refresh cannot reopen an abandoned set", async ({
  page,
  request,
}) => {
  const term = `fresh-${crypto.randomUUID().slice(0, 6)}`;
  const { current: s } = await mutate(request, {
    operation: "create",
    title: `Fresh ${term}`,
  });
  await request.post("/api/save", {
    headers,
    data: {
      setId: s.id,
      setRevision: 1,
      requestId: crypto.randomUUID(),
      preferences: pair,
      source: "manual",
      words: [{ term, translation: "old", example: "", part: "word" }],
    },
  });
  const before = (await state(request)).words.find((w: any) => w.term === term);
  await page.goto("/");
  await request.post("/api/edit", {
    headers,
    data: {
      id: before.id,
      term,
      translation: "authoritative",
      example: "",
      part: "word",
    },
  });
  await openSet(page, s.title);
  await page.locator(".set-add summary").click();
  await page
    .getByRole("button", { name: "Add another word", exact: true })
    .click();
  await row(page)
    .getByRole("textbox", { name: "Word", exact: true })
    .fill("keep draft");
  await page.locator(".set-member-list details summary").click();
  await page
    .getByRole("button", { name: `Edit shared word ${term}`, exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Edit word", exact: true });
  await expect(
    dialog.getByRole("textbox", { name: "Translation", exact: true }),
  ).toHaveValue("authoritative");
  let release!: () => void, completed!: () => void, entered!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    done = new Promise<void>((r) => (completed = r)),
    started = new Promise<void>((r) => (entered = r));
  await page.route(`**/api/vocabulary-set?id=${s.id}`, async (r) => {
    const response = await r.fetch();
    entered();
    await gate;
    await r.fulfill({ response });
    completed();
  });
  await dialog
    .getByRole("button", { name: "Close edit dialog", exact: true })
    .click();
  await started;
  await page.getByRole("button", { name: "Back to sets", exact: true }).click();
  const response = page.waitForResponse((r) =>
    r.url().endsWith(`/api/vocabulary-set?id=${s.id}`),
  );
  release();
  await done;
  await (await response).finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect(page.locator(".set-detail")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Sets", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: `Open ${s.title}`, exact: true })
    .click();
  await expect(
    row(page).getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue("keep draft");
});
for (const sidecar of ["missing", "mismatched"])
  test(`legacy pending create ${sidecar} sidecar stays non-sample despite new sample handoff`, async ({
    page,
  }) => {
    await page.route("**/api/state", async (r) => {
      const s = await (await r.fetch()).json();
      await r.fulfill({
        json: {
          ...s,
          words: [],
          progress: { ...s.progress, total: 0, due: 0 },
        },
      });
    });
    let reads = 0,
      creates = 0,
      saves = 0;
    await page.route("**/api/vocabulary-set-mutate", async (r) => {
      creates++;
      await r.fetch();
      await r.abort("failed");
    });
    await page.route("**/api/vocabulary-mutation?*", async (r) => {
      reads++;
      if (reads === 1)
        await r.fulfill({ status: 503, json: { error: "Read unavailable" } });
      else await r.continue();
    });
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/save")) saves++;
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Create set", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Set title", exact: true })
      .fill(`Legacy ${sidecar} ${crypto.randomUUID()}`);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Read saved change", exact: true }),
    ).toBeEnabled();
    await page.evaluate((kind) => {
      const ownerKey = Object.keys(sessionStorage).find((k) =>
        k.startsWith("wordgrove-set-create-owner:"),
      )!;
      if (kind === "missing") sessionStorage.removeItem(ownerKey);
      else
        sessionStorage.setItem(
          ownerKey,
          JSON.stringify({ requestId: crypto.randomUUID(), kind: "sample" }),
        );
    }, sidecar);
    await page
      .getByRole("navigation", { name: "Main navigation", exact: true })
      .getByRole("button", { name: "Practice", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Create sample set", exact: true })
      .click();
    await expect(page.locator(".set-editor-row")).toHaveCount(1);
    await expect(
      row(page).getByRole("textbox", { name: "Word", exact: true }),
    ).toHaveValue("");
    expect(creates).toBe(1);
    expect(saves).toBe(0);
    expect(reads).toBeGreaterThan(1);
  });
