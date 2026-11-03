import { test, expect, type Page } from "@playwright/test";
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", {
      name: name === "Tutor" ? "Talk" : name,
      exact: true,
    });

for (const width of [320, 390, 1440]) {
  test(`learning shell and reward recovery fit ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const state = await (await request.get("/api/state")).json();
    await page.route("**/api/state", (route) =>
      route.fulfill({
        json: {
          ...state,
          companion: {
            ...state.companion,
            established: 0,
            expressionDays: 1,
            available: ["plain", "bonnet", "neckerchief", "embroidery"],
            selected: "bonnet",
          },
        },
      }),
    );
    await page.goto("/");
    await nav(page, "Progress").click();
    await expect(
      page.getByRole("heading", { name: "Book satchel", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".milestone-list")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Pippa’s wardrobe", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: /Embroidered scarf/ }),
    ).toBeEnabled();
    await page
      .getByRole("button", { name: "Close wardrobe", exact: true })
      .click();
    await expect(
      page.getByRole("progressbar", { name: "Progress toward Book satchel" }),
    ).toHaveAttribute("value", "0");
    await page
      .getByRole("button", { name: "Review due words", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Practice", exact: true }),
    ).toBeVisible();
    for (const name of ["Sets", "Talk", "Progress"]) {
      await nav(page, name).click();
      await expect(
        page
          .getByRole("heading", {
            name: name === "Talk" ? "Talk with Pippa" : name,
            exact: true,
          })
          .first(),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(
      page.getByText("AI not configured", { exact: true }),
    ).toBeVisible();
    await page.getByText("AI usage and privacy", { exact: true }).click();
    await expect(
      page.getByText("Server setup and data storage", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/Set OPENAI_API_KEY/)).not.toBeVisible();
    await page
      .getByText("Server setup and data storage", { exact: true })
      .click();
    await expect(page.getByText(/Set OPENAI_API_KEY/)).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    if (width < 640) {
      for (const button of await page
        .getByRole("navigation", { name: "Main navigation", exact: true })
        .getByRole("button")
        .all()) {
        const box = await button.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(48);
        expect(box!.height).toBeGreaterThanOrEqual(48);
      }
    }
  });
}

test("typed review reacts only to confirmed results and totals confirmed XP through exact retry", async ({
  page,
  request,
}) => {
  const state = await (await request.get("/api/state")).json();
  await page.route("**/api/state", (route) =>
    route.fulfill({
      json: {
        ...state,
        progress: { ...state.progress, total: 1, due: 1 },
        companion: { ...state.companion, selected: "bonnet" },
      },
    }),
  );
  await page.route("**/api/practice", (route) =>
    route.fulfill({
      json: {
        id: "ux-session",
        kind: "review",
        items: [{ id: "ux-item", term: "garden", example: "", options: [] }],
      },
    }),
  );
  let calls = 0;
  const payloads: unknown[] = [];
  await page.route("**/api/answer", async (route) => {
    payloads.push(route.request().postDataJSON());
    calls++;
    if (calls === 1)
      return route.fulfill({ status: 503, json: { error: "Connection lost" } });
    return route.fulfill({
      json: {
        correct: true,
        expected: "сад",
        rating: "Good",
        due: Date.now(),
        xp: 12,
        earned: ["embroidery"],
      },
    });
  });
  await page.addInitScript(() => {
    localStorage.setItem("wordgrove-pippa-welcome", "seen");
    (window as unknown as { seen: string[] }).seen = [];
    new MutationObserver(() => {
      const img = document.querySelector(".pippa-trigger img");
      if (img?.className.includes("pippa-answer-"))
        (window as unknown as { seen: string[] }).seen.push(img.className);
    }).observe(document, { subtree: true, attributes: true, childList: true });
  });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Start practice", exact: true })
    .click();
  await expect(page.locator(".recall-rating")).toHaveCount(0);
  await page.getByRole("textbox").fill("сад");
  const fieldBox = await page.getByRole("textbox").boundingBox();
  const actionBox = await page
    .getByRole("button", { name: "Check answer", exact: true })
    .boundingBox();
  expect(actionBox!.y - (fieldBox!.y + fieldBox!.height)).toBeLessThan(64);
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  expect(
    await page.evaluate(() => (window as unknown as { seen: string[] }).seen),
  ).toEqual([]);
  await page.getByRole("button", { name: "Retry answer", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Finish practice", exact: true }),
  ).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { seen: string[] }).seen.length,
      ),
    )
    .toBeGreaterThan(0);
  expect(payloads[1]).toEqual(payloads[0]);
  await page
    .getByRole("button", { name: "Finish practice", exact: true })
    .click();
  await expect(page.getByText("12 XP earned", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Unlocked: Embroidered scarf. Yours to keep.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(calls).toBe(2);
});
