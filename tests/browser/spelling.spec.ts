import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { czAssessment } from "../fixtures/cz-assessment";
const origin = "http://127.0.0.1:3101",
  headers = { Origin: origin };
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", {
      name: name === "Tutor" ? "Talk" : name,
      exact: true,
    });
async function prepare(page: Page, request: APIRequestContext) {
  await request.post("/api/profile-create", {
    headers,
    data: { learning: "Czech", native: "English", activate: true },
  });
  const s = await (await request.get("/api/state")).json();
  await page.route("**/api/state", async (r) => {
    const state = await (await r.fetch()).json();
    await r.fulfill({ json: { ...state, liveConfigured: true } });
  });
  return s;
}
async function upload(page: Page) {
  await page.goto("/");
  await nav(page, "Words").click();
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
    page.getByRole("heading", { name: "Review before saving", exact: true }),
  ).toBeFocused();
}
test.afterEach(async ({ request }) => {
  await request.post("/api/preferences", {
    headers,
    data: { learning: "English", native: "Ukrainian" },
  });
});
test("image preview retains source/correction and feminine forms; one Save sends only final WordInput and no uncertain guesses", async ({
  page,
  request,
}) => {
  const s = await prepare(page, request);
  await page.setViewportSize({ width: 390, height: 844 });
  let extracts = 0;
  const saves: unknown[] = [];
  await page.route("**/api/extract", async (r) => {
    extracts++;
    expect(r.request().headers()["content-type"]).toContain(
      "multipart/form-data",
    );
    await r.fulfill({
      json: { words: czAssessment, source: "live", preferences: s.preferences },
    });
  });
  await page.route("**/api/save", async (r) => {
    saves.push(r.request().postDataJSON());
    const result = await r.fetch();
    await r.fulfill({ response: result });
  });
  await upload(page);
  await expect(page.getByText("cílý → čilý", { exact: true })).toBeVisible();
  const rows = page.locator(".preview-row");
  await expect(rows).toHaveCount(5);
  await expect(
    rows.nth(2).getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue("laskavá");
  await expect(
    rows.nth(3).getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue("skvělá");
  await expect(rows.nth(4).getByRole("checkbox")).toBeDisabled();
  await expect(
    rows.nth(4).getByRole("textbox", { name: "Translation", exact: true }),
  ).toHaveValue("");
  await expect(
    rows.nth(4).getByRole("textbox", { name: "Example", exact: true }),
  ).toHaveValue("");
  await page
    .getByRole("button", { name: "Save 4 selected words", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Words", exact: true }),
  ).toBeVisible();
  expect(extracts).toBe(1);
  expect(saves).toHaveLength(1);
  const body = saves[0] as { words: Record<string, string>[] };
  expect(body.words.map((w) => w.term)).toEqual([
    "čilý",
    "uvolněný",
    "laskavá",
    "skvělá",
  ]);
  for (const w of body.words)
    expect(Object.keys(w).sort()).toEqual([
      "example",
      "part",
      "term",
      "translation",
    ]);
  const after = await (await request.get("/api/state")).json();
  expect(
    after.words.some(
      (w: { term: string; learning: string }) =>
        w.learning === "Czech" && w.term === "cílý",
    ),
  ).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
test("final edited term recomputes stored/preview duplicates, removes stale assurance/example and uncertain manual resolution needs selection", async ({
  page,
  request,
}) => {
  const s = await prepare(page, request);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/state", async (r) => {
    const current = await (await r.fetch()).json();
    await r.fulfill({
      json: {
        ...current,
        liveConfigured: true,
        words: current.words.filter(
          (w: { learning: string; term: string }) =>
            w.learning !== "Czech" || w.term === "skvělá",
        ),
      },
    });
  });
  const words = [
    ...czAssessment,
    {
      ...czAssessment[0],
      spelling: { ...czAssessment[0].spelling, originalTerm: "cily" },
    },
  ];
  await page.route("**/api/extract", async (r) =>
    r.fulfill({ json: { words, source: "live", preferences: s.preferences } }),
  );
  await upload(page);
  const rows = page.locator(".preview-row");
  await expect(rows.nth(5).getByRole("checkbox")).toBeDisabled();
  await expect(rows.nth(3).getByRole("checkbox")).toBeDisabled();
  await rows
    .nth(1)
    .getByRole("textbox", { name: "Word", exact: true })
    .fill("čilý");
  await expect(rows.nth(1).getByRole("checkbox")).not.toBeChecked();
  await expect(rows.nth(1).getByRole("checkbox")).toBeDisabled();
  await expect(
    rows.nth(1).getByRole("textbox", { name: "Example", exact: true }),
  ).toHaveValue("");
  await expect(
    rows.nth(1).getByText("Example cleared after editing.", { exact: true }),
  ).toBeVisible();
  await rows
    .nth(0)
    .getByRole("textbox", { name: "Word", exact: true })
    .fill("skvělá");
  await expect(rows.nth(0).getByRole("checkbox")).not.toBeChecked();
  await expect(rows.nth(0).getByRole("checkbox")).toBeDisabled();
  const uncertain = rows.nth(4);
  await uncertain
    .getByRole("textbox", { name: "Word", exact: true })
    .fill("radost");
  await expect(uncertain.getByRole("checkbox")).toBeDisabled();
  await uncertain
    .getByRole("textbox", { name: "Translation", exact: true })
    .fill("joy");
  await expect(uncertain.getByRole("checkbox")).toBeEnabled();
  await expect(uncertain.getByRole("checkbox")).not.toBeChecked();
  await uncertain.getByRole("checkbox").check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
test("saved spelling advisory is restored without resend or Apply; discard is explicit and preserves saved word", async ({
  page,
  request,
}) => {
  let s = await prepare(page, request);
  await request.post("/api/save", {
    headers: { ...headers, "X-Wordgrove-Profile": s.profile.id },
    data: {
      preferences: s.preferences,
      source: "manual",
      words: [
        {
          term: "čilý",
          translation: "lively",
          example: "Můj dědeček je stále čilý.",
          part: "adjective",
        },
      ],
    },
  });
  s = await (await request.get("/api/state")).json();
  const word = s.words.find(
    (w: { term: string; learning: string }) =>
      w.learning === "Czech" && w.term === "čilý",
  );
  expect(word).toBeTruthy();
  let generations = 0,
    applies = 0;
  const advisory = {
    id: crypto.randomUUID(),
    requestId: "",
    wordId: word.id,
    target: { ...word, term: "cílý" },
    levelContext: {
      profileId: s.profile.id,
      level: "A1",
      levelRevision: 1,
      contract: "level-examples-v1",
    },
    state: "succeeded",
    result: {
      status: "needs_review",
      example: "",
      targetForm: "",
      suggestedTerm: "čilý",
      reason: "Review the saved spelling and lively meaning.",
    },
    applied: false,
    currentWord: null,
  };
  await page.route("**/api/word-example", async (r) => {
    generations++;
    advisory.requestId = r.request().postDataJSON().requestId;
    await r.fulfill({ json: advisory });
  });
  await page.route("**/api/word-example?*", async (r) =>
    r.fulfill({ json: advisory }),
  );
  await page.route("**/api/word-example-apply", async (r) => {
    applies++;
    await r.fulfill({ status: 409, json: { error: "No example" } });
  });
  await page.goto("/");
  await nav(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Edit čilý", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Edit word", exact: true });
  await dialog.getByRole("checkbox").check();
  await dialog
    .getByRole("button", { name: "Generate example", exact: true })
    .click();
  await expect(
    dialog.getByText("Suggested spelling: cílý → čilý", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Apply example", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Read saved preview", exact: true }),
  ).toBeFocused();
  await page.reload();
  await nav(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Edit čilý", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Edit word", exact: true });
  await expect(
    dialog.getByText("Suggested spelling: cílý → čilý", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("textbox", { name: "Word", exact: true }),
  ).toBeFocused();
  await expect(
    dialog.getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue(word.term);
  await expect(
    dialog.getByRole("textbox", { name: "Example", exact: true }),
  ).toHaveValue(word.example);
  expect(generations).toBe(1);
  expect(applies).toBe(0);
  await dialog
    .getByRole("button", {
      name: "Discard preview",
      exact: true,
    })
    .click();
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  expect(generations).toBe(1);
});
