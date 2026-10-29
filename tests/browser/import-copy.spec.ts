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
async function fixture(page: Page, request: APIRequestContext, live = true) {
  await request.post("/api/profile-create", {
    headers,
    data: { learning: "Czech", native: "English", activate: true },
  });
  const state = await (await request.get("/api/state")).json();
  const word = {
    id: crypto.randomUUID(),
    term: "cílý",
    normalized: "cílý",
    translation: "lively",
    example: "",
    part: "adjective",
    learning: "Czech",
    native: "English",
    source: "manual",
    created: 1,
    due: 0,
    interval: 0,
    ease: 2.5,
    reviews: 0,
  };
  await page.route("**/api/state", async (r) =>
    r.fulfill({
      json: {
        ...state,
        profile: { ...state.profile, level: "C1", level_revision: 2 },
        words: [word],
        liveConfigured: live,
      },
    }),
  );
  return { state, word };
}
async function add(page: Page) {
  await page.goto("/");
  await nav(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Add words", exact: true }).click();
}
test.afterEach(async ({ request }) => {
  await request.post("/api/preferences", {
    headers,
    data: { learning: "English", native: "Ukrainian" },
  });
});

test("quiet preview shows fields only for unchanged rows and actionable exceptions; native reasons and stable Example description remain accessible", async ({
  page,
  request,
}) => {
  const { state } = await fixture(page, request);
  await page.setViewportSize({ width: 390, height: 844 });
  const words = [
    {
      ...czAssessment[2],
      spelling: {
        ...czAssessment[2].spelling,
        reason: "AI source status: keep this spelling.",
      },
    },
    {
      ...czAssessment[0],
      spelling: {
        ...czAssessment[0].spelling,
        reason: "A proposed correction. <b>This remains plain text.</b>",
      },
    },
    czAssessment[4],
    {
      ...czAssessment[0],
      term: "b".repeat(100),
      example: "b".repeat(100) + " je uvedeno v textu.",
      spelling: {
        ...czAssessment[0].spelling,
        originalTerm: "a".repeat(100),
        suggestedTerm: "b".repeat(100),
      },
    },
    ...(
      [
        "SPELLING_CONFLICT",
        "MISSING_MEANING",
        "MISSING_CONTEXT",
        "UNCERTAIN_CONTENT",
      ] as const
    ).map((reviewCode) => ({
      ...czAssessment[4],
      reviewCode,
      spelling: {
        ...czAssessment[4].spelling,
        reason:
          "The AI supplied guesses. Internal diagnostic wording must not be displayed.",
      },
    })),
  ];
  let extracts = 0;
  const saved: Record<string, unknown>[] = [];
  await page.route("**/api/extract", async (r) => {
    extracts++;
    await r.fulfill({
      json: { words, source: "live", preferences: state.preferences },
    });
  });
  await page.route("**/api/save", async (r) => {
    saved.push(r.request().postDataJSON());
    await r.fulfill({ json: { added: 1, duplicates: 0 } });
  });
  await add(page);
  await page.getByRole("button", { name: "Image or PDF", exact: true }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/cz-source-words.jpg");
  await expect(page.locator(".import-card").getByText(/OpenAI/)).toHaveCount(1);
  await expect(page.getByText(/key.*configured/i)).toHaveCount(0);
  await page
    .getByRole("button", { name: "Preview words", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review before saving", exact: true }),
  ).toBeFocused();
  const rows = page.locator(".preview-row"),
    normal = rows.nth(0),
    corrected = rows.nth(1),
    uncertain = rows.nth(2);
  await expect(normal).toHaveText(/^\s*Word\s*Translation\s*Example\s*$/);
  await expect(normal.locator("details,p")).toHaveCount(0);
  await expect(page.locator(".preview-card").getByText(/AI/)).toHaveCount(0);
  await expect(
    corrected.getByText("Suggested spelling: cílý → čilý", { exact: true }),
  ).toBeVisible();
  await expect(corrected.locator("details")).not.toHaveAttribute("open");
  await expect(
    corrected.getByText(words[1].spelling.reason, { exact: true }),
  ).not.toBeVisible();
  const summary = corrected.locator("summary");
  for (
    let i = 0;
    i < 12 && !(await summary.evaluate((el) => el === document.activeElement));
    i++
  )
    await page.keyboard.press("Tab");
  await expect(summary).toBeFocused();
  expect(
    await summary.evaluate((el) => getComputedStyle(el).outlineStyle),
  ).not.toBe("none");
  await page.keyboard.press("Enter");
  await expect(
    corrected.getByText(words[1].spelling.reason, { exact: true }),
  ).toBeVisible();
  await expect(corrected.locator("b")).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(
    corrected.getByText(words[1].spelling.reason, { exact: true }),
  ).not.toBeVisible();
  await expect(
    uncertain.getByText("Not included", { exact: true }),
  ).toBeVisible();
  await expect(
    uncertain.getByText(
      "Correct the word and meaning, then select it—or leave it out.",
      {
        exact: true,
      },
    ),
  ).toBeVisible();
  await expect(uncertain.getByRole("checkbox")).toBeDisabled();
  await expect(
    uncertain.getByText(
      "We couldn’t identify the spelling and meaning confidently. The meaning and example are blank.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(uncertain.locator("details")).toHaveCount(0);
  await expect(uncertain.getByRole("checkbox")).not.toBeChecked();

  const causes = [
    "We couldn’t confirm the spelling. The meaning and example are blank.",
    "No meaning was found. The meaning and example are blank.",
    "The example didn’t match this word, so the meaning and example are blank for you to check.",
    "We couldn’t identify the spelling and meaning confidently. The meaning and example are blank.",
  ];
  for (let i = 0; i < causes.length; i++) {
    const row = rows.nth(4 + i);
    await expect(row.getByText(causes[i], { exact: true })).toBeVisible();
    await expect(row.getByRole("checkbox")).toBeDisabled();
    await expect(row.getByRole("checkbox")).not.toBeChecked();
    await expect(row.locator("details")).toHaveCount(0);
    await expect(
      row.getByText(/AI supplied guesses|diagnostic wording/),
    ).toHaveCount(0);
  }
  await corrected
    .getByRole("textbox", { name: "Word", exact: true })
    .fill("čilá");
  const example = corrected.getByRole("textbox", {
    name: "Example",
    exact: true,
  });
  await expect(example).toHaveAccessibleName("Example");
  await expect(example).toHaveAccessibleDescription(
    "Example cleared after editing.",
  );
  await expect(example).toHaveValue("");
  await expect(corrected.locator("details,.import-row-note")).toHaveCount(0);
  await example.fill("Moje sestra je čilá.");
  await expect(example).toHaveAccessibleDescription("");
  await uncertain
    .getByRole("textbox", { name: "Word", exact: true })
    .fill("radost");
  await expect(
    uncertain.getByText("Add a meaning, then select it—or leave it out.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(uncertain.getByText(/couldn’t identify/)).toHaveCount(0);
  await expect(
    uncertain.getByText("Not included", { exact: true }),
  ).toHaveCount(0);
  await uncertain
    .getByRole("textbox", { name: "Translation", exact: true })
    .fill("joy");
  await expect(uncertain.getByRole("checkbox")).toBeEnabled();
  await expect(uncertain.getByRole("checkbox")).not.toBeChecked();
  await expect(uncertain.locator("details,.import-row-note")).toHaveCount(0);
  expect(extracts).toBe(1);
  expect(saved).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    1440,
  );
});

test("file limits/privacy stay in native details; provider cost is visible once and key warning only when absent", async ({
  page,
  request,
}) => {
  await fixture(page, request, false);
  await page.setViewportSize({ width: 390, height: 844 });
  let extracts = 0;
  await page.route("**/api/extract", async (r) => {
    extracts++;
    await r.fulfill({ status: 400, json: { error: "No key" } });
  });
  await add(page);
  await page.getByRole("button", { name: "Image or PDF", exact: true }).click();
  const details = page.locator(".import-card details");
  await expect(details).not.toHaveAttribute("open");
  await expect(
    page.getByText("One file · up to 5 MB", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".import-card").getByText(/OpenAI/)).toHaveCount(1);
  await expect(page.getByText(/File import is unavailable/)).toBeVisible();
  await expect(details.getByText(/12,000 text characters/)).not.toBeVisible();
  await details.locator("summary").press("Enter");
  await expect(details.getByText(/12,000 text characters/)).toBeVisible();
  await expect(
    details.getByText(/Originals are not saved locally/),
  ).toBeVisible();
  await expect(details.getByText(/Static images up to 16 MP/)).toBeVisible();
  expect(extracts).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("saved example has one explicit paid consent and compact frozen/current levels; advisory reason is optional without Apply or resend", async ({
  page,
  request,
}) => {
  const { state, word } = await fixture(page, request);
  let generations = 0,
    applies = 0;
  let outcome = "needs_review";
  let preview: Record<string, unknown>;
  await page.route("**/api/word-example", async (r) => {
    generations++;
    preview = {
      id: crypto.randomUUID(),
      requestId: r.request().postDataJSON().requestId,
      wordId: word.id,
      target: word,
      levelContext: {
        profileId: state.profile.id,
        level: "A1",
        levelRevision: 1,
        contract: "level-examples-v1",
      },
      state: outcome === "unknown" ? "unknown" : "succeeded",
      result:
        outcome === "unknown"
          ? null
          : {
              status: "needs_review",
              example: "",
              targetForm: "",
              suggestedTerm: "čilý",
              reason:
                "Review the source spelling for the intended lively meaning.",
            },
      applied: false,
      currentWord: null,
    };
    await r.fulfill({ json: preview });
  });
  await page.route("**/api/word-example?*", async (r) =>
    r.fulfill({ json: preview }),
  );
  await page.route("**/api/word-example-apply", async (r) => {
    applies++;
    await r.fulfill({ status: 409, json: { error: "No example" } });
  });
  await page.goto("/");
  await nav(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Edit cílý", exact: true }).click();
  const d = page.getByRole("dialog", { name: "Edit word", exact: true });
  await expect(d.getByText("Current level: C1", { exact: true })).toBeVisible();
  await expect(d.getByText(/OpenAI/)).toHaveCount(1);
  await expect(d.getByRole("checkbox")).not.toBeChecked();
  await expect(
    d.getByRole("button", { name: "Generate example", exact: true }),
  ).toBeDisabled();
  await d.getByRole("checkbox").check();
  await d
    .getByRole("button", { name: "Generate example", exact: true })
    .click();
  await expect(
    d.getByText("Aimed at A1 · current C1", { exact: true }),
  ).toBeVisible();
  await expect(
    d.getByText("Suggested spelling: cílý → čilý", { exact: true }),
  ).toBeVisible();
  await expect(
    d.getByText("Check the saved word and meaning.", { exact: true }),
  ).toHaveCount(0);
  await expect(
    d.getByRole("button", { name: "Apply example", exact: true }),
  ).toHaveCount(0);
  await expect(d.locator("details p")).not.toBeVisible();
  await d.locator("summary").press("Enter");
  await expect(
    d.getByText("Review the source spelling for the intended lively meaning.", {
      exact: true,
    }),
  ).toBeVisible();
  await d
    .getByRole("button", { name: "Read saved preview", exact: true })
    .click();
  expect(generations).toBe(1);
  expect(applies).toBe(0);
  await d.getByRole("button", { name: "Discard preview", exact: true }).click();
  await expect(d.getByRole("checkbox")).not.toBeChecked();
  outcome = "unknown";
  await d.getByRole("checkbox").check();
  await d
    .getByRole("button", { name: "Generate example", exact: true })
    .click();
  await expect(d.getByText(/Outcome unconfirmed/)).toBeVisible();
  await expect(
    d.getByText(/Discarding does not cancel or refund/),
  ).toBeVisible();
  await expect(
    d.getByRole("button", { name: "Generate example", exact: true }),
  ).toHaveCount(0);
  await d
    .getByRole("button", { name: "Read saved preview", exact: true })
    .click();
  expect(generations).toBe(2);
  expect(applies).toBe(0);
});

test("saved cards omit live/manual source badges and label only sample words without mutations", async ({
  page,
  request,
}) => {
  const { state, word } = await fixture(page, request);
  const words = [
    { ...word, source: "live", term: "čilý" },
    { ...word, id: crypto.randomUUID(), source: "manual", term: "laskavá" },
    { ...word, id: crypto.randomUUID(), source: "demo", term: "skvělá" },
  ];
  await page.route("**/api/state", async (r) =>
    r.fulfill({ json: { ...state, words, liveConfigured: true } }),
  );
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") posts.push(r.url());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await nav(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  const cards = page.locator(".word-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0).locator(".word-footer")).toHaveText(
    /^\s*0 reviews\s*$/,
  );
  await expect(cards.nth(1).locator(".word-footer")).toHaveText(
    /^\s*0 reviews\s*$/,
  );
  await expect(cards.nth(2).locator(".word-footer")).toHaveText(
    /^\s*0 reviews\s*Sample word\s*$/,
  );
  await expect(
    cards.getByText(/AI assisted|Your word|Demo fixture/),
  ).toHaveCount(0);
  expect(posts).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
