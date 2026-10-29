import { openSavedWords, editSharedWord } from "./set-paths";
import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
const origin = "http://127.0.0.1:3101",
  headers = { Origin: origin };
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", {
      name: name === "Tutor" ? "Talk" : name === "Words" ? "Sets" : name,
      exact: true,
    });
async function seed(request: APIRequestContext) {
  await request.post("/api/profile-create", {
    headers,
    data: { learning: "Czech", native: "German", activate: true },
  });
  const s = await (await request.get("/api/state")).json();
  await request.post("/api/save", {
    headers: { ...headers, "X-Wordgrove-Profile": s.profile.id },
    data: {
      preferences: s.preferences,
      source: "manual",
      words: [
        {
          term: "strom",
          translation: "Baum",
          example: "To je velký strom.",
          part: "noun",
        },
        {
          term: "dům",
          translation: "Haus",
          example: "To je náš dům.",
          part: "noun",
        },
      ],
    },
  });
  return await (await request.get("/api/state")).json();
}
async function settings(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
}
const edit = (page: Page, term = "strom") => ({
  click: () => editSharedWord(page, term),
});
const modal = (page: Page) =>
  page.getByRole("dialog", { name: "Edit word", exact: true });

test("profile level saves metadata only, exact retry and failed/unknown readback stay truthful and GET-only", async ({
  page,
  request,
}) => {
  const before = await seed(request);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await settings(page);
  await page
    .getByRole("combobox", { name: "Self-assessed level", exact: true })
    .selectOption("A1");
  await page.getByRole("button", { name: "Save level", exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Self-assessed level", exact: true }),
  ).toHaveValue("A1");
  const saved = await (await request.get("/api/state")).json();
  expect(saved.words).toEqual(before.words);
  expect(saved.progress).toEqual(before.progress);
  expect(saved.profile.level).toBe("A1");
  let posts = 0;
  await page.route("**/api/profile-level", async (r) => {
    posts++;
    await r.fulfill({ status: 503, json: { error: "Not committed" } });
  });
  await page
    .getByRole("combobox", { name: "Self-assessed level", exact: true })
    .selectOption("B2");
  await page.getByRole("button", { name: "Save level", exact: true }).click();
  await expect(page.getByText(/Level not saved for Czech/)).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Self-assessed level", exact: true }),
  ).toHaveValue("A1");
  await page.unroute("**/api/profile-level");
  let stateFails = true;
  await page.route("**/api/state", async (r) =>
    stateFails
      ? r.fulfill({ status: 503, json: { error: "Read failed" } })
      : r.continue(),
  );
  await page.route("**/api/profile-level", async (r) => {
    posts++;
    const real = await r.fetch();
    await r.fulfill({ response: real });
  });
  await page
    .getByRole("combobox", { name: "Self-assessed level", exact: true })
    .selectOption("A2");
  await page.getByRole("button", { name: "Save level", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Retry synchronization", exact: true }),
  ).toBeVisible();
  stateFails = false;
  await page
    .getByRole("button", { name: "Retry synchronization", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Self-assessed level", exact: true }),
  ).toHaveValue("A2");
  expect(posts).toBe(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("paid example needs a clean saved word, explicit consent, frozen preview and authoritative Apply receipt despite refresh failure", async ({
  page,
  request,
}) => {
  const state = await seed(request),
    word = state.words.find((w: { term: string }) => w.term === "strom");
  let failState = false,
    generated = 0,
    applied = 0;
  await page.route("**/api/state", async (r) => {
    if (failState)
      return r.fulfill({ status: 503, json: { error: "Refresh failed" } });
    const s = await (await r.fetch()).json();
    await r.fulfill({
      json: {
        ...s,
        words: s.words.map((w: any) =>
          applied && w.id === word.id ? current : w,
        ),
        liveConfigured: true,
      },
    });
  });
  const current = { ...word, example: "Za domem roste velký strom." };
  const preview = {
    id: crypto.randomUUID(),
    requestId: "",
    wordId: word.id,
    target: word,
    levelContext: {
      profileId: state.profile.id,
      level: "A1",
      levelRevision: 1,
      contract: "level-examples-v1",
    },
    state: "succeeded",
    result: { example: current.example },
    applied: false,
    currentWord: null,
  };
  await page.route("**/api/word-example", async (r) => {
    generated++;
    const b = r.request().postDataJSON();
    expect(b.wordId).toBe(word.id);
    expect(b.consent).toBe(true);
    preview.requestId = b.requestId;
    await r.fulfill({ json: preview });
  });
  await page.route("**/api/word-example-apply", async (r) => {
    applied++;
    expect(r.request().postDataJSON()).toEqual({ previewId: preview.id });
    failState = true;
    await r.fulfill({
      json: { applied: true, duplicate: false, word: current },
    });
  });
  await page.goto("/");
  await nav(page, "Words").click();
  await openSavedWords(page);
  await edit(page).click();
  const d = modal(page),
    generate = d.getByRole("button", { name: "Generate example", exact: true }),
    consent = d.getByRole("checkbox");
  await expect(d.getByText(/Current level:/)).toBeVisible();
  await expect(generate).toBeDisabled();
  await d.getByRole("textbox", { name: "Word", exact: true }).fill("stromek");
  await expect(consent).toBeDisabled();
  await d.getByRole("textbox", { name: "Word", exact: true }).fill("strom");
  await consent.check();
  await generate.click();
  await expect(d.getByText("Aimed at A1", { exact: false })).toBeVisible();
  await expect(d.getByText(current.example, { exact: true })).toBeVisible();
  expect(generated).toBe(1);
  await d.getByRole("button", { name: "Apply example", exact: true }).click();
  await expect(d).not.toBeVisible();
  // The receipt closes the editor even while secondary refresh is unavailable.
  expect(applied).toBe(1);
  await expect(page.locator(".set-detail")).toBeVisible();
  failState = false;
  await edit(page).click();
  await expect(
    modal(page).getByRole("textbox", { name: "Example", exact: true }),
  ).toHaveValue(current.example);
  expect(applied).toBe(1);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("lost Apply recovers current word after remount; stale preview can be explicitly discarded with fresh consent and ID", async ({
  page,
  request,
}) => {
  const s = await seed(request),
    word = s.words.find((w: { term: string }) => w.term === "strom"),
    current = { ...word, example: "Pod oknem je zelený strom." };
  let recovered = false;
  await page.route("**/api/state", async (r) => {
    if (recovered)
      return r.fulfill({
        status: 503,
        json: { error: "Secondary refresh failed" },
      });
    const s = await (await r.fetch()).json();
    await r.fulfill({
      json: {
        ...s,
        words: s.words.map((w: any) =>
          committed && w.id === word.id ? current : w,
        ),
        liveConfigured: true,
      },
    });
  });
  let committed = false;
  const ids: string[] = [];
  const preview = {
    id: crypto.randomUUID(),
    requestId: "",
    wordId: word.id,
    target: word,
    levelContext: {
      profileId: s.profile.id,
      level: "A1",
      levelRevision: 1,
      contract: "level-examples-v1",
    },
    state: "succeeded",
    result: { example: current.example },
    applied: false,
    currentWord: null,
  };
  await page.route("**/api/word-example", async (r) => {
    preview.requestId = r.request().postDataJSON().requestId;
    ids.push(preview.requestId);
    await r.fulfill({ json: preview });
  });
  await page.route("**/api/word-example?*", async (r) => {
    if (committed) recovered = true;
    return r.fulfill({
      json: {
        ...preview,
        applied: committed,
        currentWord: committed ? current : null,
      },
    });
  });
  await page.route("**/api/word-example-apply", async (r) => {
    committed = true;
    await r.abort("failed");
  });
  await page.goto("/");
  await nav(page, "Words").click();
  await openSavedWords(page);
  await edit(page).click();
  let d = modal(page);
  await d.getByRole("checkbox").check();
  await d
    .getByRole("button", { name: "Generate example", exact: true })
    .click();
  await d
    .getByRole("button", {
      name: "Discard preview",
      exact: true,
    })
    .click();
  await expect(d.getByRole("checkbox")).not.toBeChecked();
  expect(ids).toHaveLength(1);
  await d.getByRole("checkbox").check();
  await d
    .getByRole("button", { name: "Generate example", exact: true })
    .click();
  expect(ids).toHaveLength(2);
  expect(ids[0]).not.toBe(ids[1]);
  await d.getByRole("button", { name: "Apply example", exact: true }).click();
  await expect(
    d.getByRole("button", { name: "Save changes", exact: true }),
  ).toBeDisabled();
  await page.reload();
  await nav(page, "Words").click();
  await openSavedWords(page);
  const recoveredRead = page.waitForResponse((r) =>
    r.url().includes("/api/word-example?"),
  );
  await edit(page).click();
  await (await recoveredRead).finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect(modal(page)).not.toBeVisible();
  await expect(page.locator(".set-detail")).toBeVisible();
  expect(ids).toHaveLength(2);
  recovered = false;
  await edit(page).click();
  await expect(
    modal(page).getByRole("textbox", { name: "Example", exact: true }),
  ).toHaveValue(current.example);
});

test("definitive stale Apply unlocks editing/discard and initiated preview feedback hands off keyboard focus", async ({
  page,
  request,
}) => {
  const s = await seed(request),
    word = s.words.find((w: { term: string }) => w.term === "strom");
  await page.route("**/api/state", async (r) => {
    const s = await (await r.fetch()).json();
    await r.fulfill({ json: { ...s, liveConfigured: true } });
  });
  const preview = {
    id: crypto.randomUUID(),
    requestId: "",
    wordId: word.id,
    target: word,
    levelContext: {
      profileId: s.profile.id,
      level: "A1",
      levelRevision: 1,
      contract: "level-examples-v1",
    },
    state: "succeeded",
    result: { example: "U cesty stojí vysoký strom." },
    applied: false,
    currentWord: null,
  };
  await page.route("**/api/word-example", async (r) => {
    preview.requestId = r.request().postDataJSON().requestId;
    await r.fulfill({ json: preview });
  });
  let applyPosts = 0;
  await page.route("**/api/word-example-apply", async (r) => {
    applyPosts++;
    return r.fulfill({
      status: 409,
      json: { error: "The word was edited or removed. Start a new preview." },
    });
  });
  await page.goto("/");
  await nav(page, "Words").click();
  await openSavedWords(page);
  await edit(page).click();
  const d = modal(page);
  await d.getByRole("checkbox").check();
  await page.keyboard.press("Tab");
  await expect(
    d.getByRole("button", { name: "Generate example", exact: true }),
  ).toBeFocused();
  await page.keyboard.down("Enter");
  await expect(
    d.getByRole("button", { name: "Apply example", exact: true }),
  ).toBeFocused();
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  expect(applyPosts).toBe(0);
  await expect(d).toBeVisible();
  await page.keyboard.up("Enter");
  await page.keyboard.press("Enter");
  await expect(
    d.getByRole("button", { name: "Read saved preview", exact: true }),
  ).toBeFocused();
  await expect(
    d.getByRole("button", { name: "Save changes", exact: true }),
  ).toBeEnabled();
  await expect(
    d.getByRole("button", { name: "Close edit dialog", exact: true }),
  ).toBeEnabled();
  await d
    .getByRole("button", {
      name: "Discard preview",
      exact: true,
    })
    .click();
  await expect(d.getByRole("checkbox")).not.toBeChecked();
  await expect(
    d.getByRole("button", { name: "Generate example", exact: true }),
  ).toBeDisabled();
  const marked = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.endsWith(":applying"))
      .map((k) => localStorage.getItem(k)),
  );
  expect(marked).not.toContain("true");
});
