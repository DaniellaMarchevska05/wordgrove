// Run against an explicitly fresh, isolated preview on port 3102.
// This script refuses a populated database; it never clears application data.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const origin = "http://127.0.0.1:3102";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
const state = async () =>
  (await page.request.get(`${origin}/api/state`)).json();
const post = async (path, data) =>
  page.request.post(`${origin}/api/${path}`, {
    data,
    headers: { Origin: origin },
  });
let passed = 0;
async function scenario(name, run) {
  await run();
  passed++;
  console.log(`PASS ${name}`);
}
function heldRefresh() {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const handler = async (route) => {
    await gate;
    await route.fulfill({
      status: 503,
      contentType: "text/html",
      body: "Temporarily unavailable",
    });
  };
  return { release, handler };
}
try {
  const initial = await state();
  assert.equal(
    initial.words.length,
    0,
    "Use a fresh isolated database, never clear an existing one.",
  );
  assert.equal(initial.liveConfigured, false);
  await page.goto(origin);
  await scenario(
    "empty state + manual save releases before a slow/failing count refresh",
    async () => {
      await expect(
        page.getByRole("heading", { name: "Add a word to begin" }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Add a word", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Add a word",
        exact: true,
      });
      await expect(dialog.getByLabel("Word in English")).toBeFocused();
      await dialog.getByLabel("Word in English").fill("serene");
      await dialog.getByLabel("Translation in Ukrainian").fill("спокійний");
      await dialog
        .getByLabel("Example sentence", { exact: false })
        .fill("The lake was serene.");
      const deferred = heldRefresh();
      await page.route("**/api/state", deferred.handler);
      await dialog
        .getByRole("button", { name: "Save word", exact: true })
        .click();
      await expect(dialog).not.toBeVisible();
      await expect(
        page.getByText("Word saved.", { exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Add a word", exact: true })
        .click();
      await dialog.getByLabel("Word in English").fill("calm");
      await dialog.getByLabel("Translation in Ukrainian").fill("тихий");
      await expect(
        dialog.getByRole("button", { name: "Save word", exact: true }),
      ).toBeEnabled();
      await dialog.getByRole("button", { name: "Close add word" }).click();
      deferred.release();
      await expect(
        page.getByText("Word saved. Reload to update your word count."),
      ).toBeVisible();
      await page.unroute("**/api/state", deferred.handler);
      assert.equal((await state()).words.length, 1);
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "1 word ready to review" }),
      ).toBeVisible();
    },
  );
  await scenario(
    "typed review + ratings + held Enter + saved result independent of count refresh",
    async () => {
      await page
        .getByRole("button", { name: "Start practice", exact: true })
        .click();
      const input = page.getByLabel("Your translation", { exact: true });
      await expect(input).toBeFocused();
      await input.fill("спокійний");
      await page.getByRole("radio", { name: "Hard", exact: true }).check();
      await input.focus();
      const deferred = heldRefresh();
      await page.route("**/api/state", deferred.handler);
      await page.keyboard.down("Enter");
      await expect(
        page.getByText("Correct · saved", { exact: true }),
      ).toBeVisible();
      const next = page.getByRole("button", {
        name: "Finish practice",
        exact: true,
      });
      await expect(next).toBeEnabled();
      await expect(next).toBeFocused();
      await expect(page.locator(".recall-result")).toContainText("спокійний");
      await expect(page.locator(".recall-result")).toContainText("Hard");
      await page.keyboard.down("Enter");
      await page.keyboard.down("Enter");
      await page.keyboard.up("Enter");
      await expect(
        page.getByText("Word 1 of 1", { exact: true }),
      ).toBeVisible();
      deferred.release();
      await expect(
        page.getByText("Your answer is saved. Counts could not refresh yet.", {
          exact: false,
        }),
      ).toBeVisible();
      await expect(next).toBeEnabled();
      await page.unroute("**/api/state", deferred.handler);
      await next.press("Enter");
      await expect(
        page.getByRole("heading", { name: "1 of 1 correct" }),
      ).toBeVisible();
      const result = await state();
      assert.equal(result.progress.reviews, 1);
      assert.equal(result.words[0].reviews, 1);
    },
  );
  await scenario(
    "lost response after real commit retries identical payload and counts only once",
    async () => {
      assert.equal((await post("demo", {})).status(), 200);
      await page.reload();
      await page
        .getByRole("button", { name: "Start practice", exact: true })
        .click();
      const term = await page.locator(".practice-cue h2").innerText();
      const before = await state();
      const expected = before.words.find(
        (word) => word.term === term,
      ).translation;
      const payloads = [];
      let first = true;
      const handler = async (route) => {
        payloads.push(route.request().postDataJSON());
        if (first) {
          first = false;
          const response = await route.fetch();
          assert.equal(response.status(), 200);
          await route.abort("failed");
        } else await route.continue();
      };
      await page.route("**/api/answer", handler);
      await page.getByLabel("Your translation", { exact: true }).fill(expected);
      await page
        .getByRole("button", { name: "Check answer", exact: true })
        .click();
      await expect(page.locator(".silver-error[role=alert]")).toContainText(
        "kept for retry",
      );
      await expect(
        page.getByLabel("Your translation", { exact: true }),
      ).toHaveValue(expected);
      await expect(
        page.getByLabel("Your translation", { exact: true }),
      ).toHaveAttribute("readonly", "");
      await page
        .getByRole("button", { name: "Retry answer", exact: true })
        .click();
      await expect(
        page.getByText("Correct · saved", { exact: true }),
      ).toBeVisible();
      assert.equal(payloads.length, 2);
      assert.deepEqual(payloads[0], payloads[1]);
      assert.equal(
        (await state()).progress.reviews,
        before.progress.reviews + 1,
      );
      await page.unroute("**/api/answer", handler);
      await page
        .getByRole("button", { name: "Next word", exact: true })
        .dblclick();
      await expect(
        page.getByText("Word 2 of 6", { exact: true }),
      ).toBeVisible();
      assert.equal(
        (await state()).progress.reviews,
        before.progress.reviews + 1,
      );
      await page
        .getByRole("button", { name: "End session", exact: true })
        .click();
    },
  );
  await scenario(
    "quiz focuses the first native radio on start and after each item",
    async () => {
      await page
        .getByRole("navigation", { name: "Practice mode" })
        .getByRole("button", { name: "Quiz", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Start quiz", exact: true })
        .click();
      const first = page.locator(".silver-options input").first();
      await expect(first).toBeFocused();
      await first.press("Space");
      await first.press("Enter");
      await expect(page.locator(".recall-result")).toBeVisible();
      await page
        .getByRole("button", { name: "Next word", exact: true })
        .press("Enter");
      await expect(page.locator(".silver-options input").first()).toBeFocused();
      await expect(
        page.getByText("Word 2 of 7", { exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "End session", exact: true })
        .click();
    },
  );
  await scenario(
    "390px mobile and compact viewport keep task controls reachable with reduced motion",
    async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page
        .getByRole("navigation", { name: "Practice mode" })
        .getByRole("button", { name: "Review", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Start practice", exact: true })
        .click();
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await expect(
        page
          .getByRole("navigation", { name: "Main navigation" })
          .getByRole("button"),
      ).toHaveCount(5);
      await page.setViewportSize({ width: 390, height: 500 });
      const check = page.getByRole("button", {
        name: "Check answer",
        exact: true,
      });
      await check.scrollIntoViewIfNeeded();
      const bounds = await check.boundingBox();
      assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 500);
      assert.equal(
        await page
          .locator(".pippa-trigger")
          .evaluate((e) => getComputedStyle(e).animationName),
        "none",
      );
      await page.setViewportSize({ width: 390, height: 844 });
    },
  );
  await scenario(
    "named companion dialog restores keyboard focus; local font and image load without page errors",
    async () => {
      const trigger = page.getByRole("button", {
        name: "Pippa’s wardrobe",
        exact: true,
      });
      await trigger.press("Enter");
      const dialog = page.getByRole("dialog", {
        name: "Pippa’s wardrobe",
        exact: true,
      });
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
      await expect(trigger).toBeFocused();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(
        await page
          .locator(".practice-cue h2")
          .evaluate((e) => getComputedStyle(e).fontFamily),
        "Manrope, sans-serif",
      );
      assert.equal(
        await page
          .locator(".pippa-trigger img")
          .evaluate((img) => img.complete && img.naturalWidth > 0),
        true,
      );
      assert.deepEqual(pageErrors, []);
    },
  );
  console.log(
    `${passed}/6 Pippa interaction scenarios passed; no paid calls. Compact viewport is not a physical keyboard test.`,
  );
} finally {
  await browser.close();
}
