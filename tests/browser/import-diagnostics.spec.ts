import { test, expect, type Page } from "@playwright/test";
import { prepareReviewedExtraction } from "../../lib/import-review";
import { ImportFailure } from "../../lib/import-errors";
import { czAssessment } from "../fixtures/cz-assessment";
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", {
      name: name === "Tutor" ? "Talk" : name,
      exact: true,
    });
test("unusable response keeps draft with no automatic retry; explicit import preserves valid rows and quarantines conflicting rows until manual selection", async ({
  page,
  request,
}) => {
  const origin = "http://127.0.0.1:3101",
    headers = { Origin: origin };
  await request.post("/api/profile-create", {
    headers,
    data: { learning: "Czech", native: "English", activate: true },
  });
  const state = await (await request.get("/api/state")).json();
  await page.route("**/api/state", async (r) => {
    const s = await (await r.fetch()).json();
    await r.fulfill({ json: { ...s, liveConfigured: true } });
  });
  const raw = [
    {
      ...czAssessment[2],
      spelling: { ...czAssessment[2].spelling, suggestedTerm: null },
    },
    { ...czAssessment[0], example: "On je cílý." },
  ];
  const prepared = prepareReviewedExtraction({ words: raw });
  let extracts = 0;
  const saves: { words: Record<string, string>[] }[] = [];
  await page.route("**/api/extract", async (r) => {
    extracts++;
    if (extracts === 1) {
      const e = new ImportFailure("IMPORT_RESPONSE_UNUSABLE", "response");
      return r.fulfill({
        status: e.status,
        json: { error: e.message, code: e.code, stage: e.stage },
      });
    }
    await r.fulfill({
      json: {
        words: prepared.words,
        preferences: state.preferences,
        source: "live",
      },
    });
  });
  await page.route("**/api/save", async (r) => {
    saves.push(r.request().postDataJSON());
    await r.fulfill({ json: { added: 1, duplicates: 0 } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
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
  await expect(page.locator('.error[role="alert"]')).toContainText(
    "no usable spelling-review result",
  );
  await expect(
    page.getByText("cz-source-words.jpg", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".preview-card")).toHaveCount(0);
  expect(extracts).toBe(1);
  expect(saves).toHaveLength(0);
  // A new paid attempt occurs only after this deliberate second click.
  await page
    .getByRole("button", { name: "Preview words", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review before saving", exact: true }),
  ).toBeFocused();
  const rows = page.locator(".preview-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).getByRole("checkbox")).toBeChecked();
  await expect(
    rows.nth(0).getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue("laskavá");
  const bad = rows.nth(1);
  await expect(bad.getByRole("checkbox")).not.toBeChecked();
  await expect(bad.getByRole("checkbox")).toBeDisabled();
  await expect(
    bad.getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue("cílý");
  await expect(
    bad.getByRole("textbox", { name: "Translation", exact: true }),
  ).toHaveValue("");
  await expect(
    bad.getByRole("textbox", { name: "Example", exact: true }),
  ).toHaveValue("");
  await expect(bad.getByText("Not included", { exact: true })).toBeVisible();
  await expect(
    bad.getByText(
      "The example didn’t match this word, so the meaning and example are blank for you to check.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(bad.locator("details")).toHaveCount(0);
  await expect(bad.getByText(/proposed example was removed/)).toHaveCount(0);
  expect(extracts).toBe(2);
  expect(saves).toHaveLength(0);
  await page
    .getByRole("button", { name: "Save 1 selected word", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Words", exact: true }),
  ).toBeVisible();
  expect(saves).toHaveLength(1);
  expect(saves[0].words).toEqual([
    {
      term: "laskavá",
      translation: "kind",
      example: "Moje sestra je laskavá.",
      part: "adjective",
    },
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await request.post("/api/preferences", {
    headers,
    data: { learning: "English", native: "Ukrainian" },
  });
});
