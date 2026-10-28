import { test, expect } from "@playwright/test";

for (const width of [320, 390]) {
  test(`sentence exercise is secondary Practice with keyboard recovery at ${width}px`, async ({
    page,
    request,
  }) => {
    const origin = "http://127.0.0.1:3101";
    await request.post("/api/demo", { data: {}, headers: { Origin: origin } });
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    const nav = page.getByRole("navigation", {
      name: "Main navigation",
      exact: true,
    });
    const more = page.getByText("More practice", { exact: true });
    const write = page.getByRole("button", {
      name: "Write a sentence",
      exact: true,
    });
    await expect(write).toBeHidden();
    await more.focus();
    await expect(more).toBeFocused();
    expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(write).toBeFocused();
    expect((await write.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Write a sentence", exact: true }),
    ).toBeVisible();
    await expect(page.locator("#main")).toBeFocused();
    await expect(
      nav.getByRole("button", { name: "Practice", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(
      nav.getByRole("button", { name: "Talk", exact: true }),
    ).not.toHaveAttribute("aria-current", "page");
    await expect(
      page.getByText("One saved word in your own sentence.", { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page
      .getByRole("button", { name: "Back to Practice", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Practice", exact: true }),
    ).toBeVisible();
    await expect(page.locator("#main")).toBeFocused();
    await more.click();
    await expect(write).toBeVisible();
    await more.click();
    await expect(write).toBeHidden();
    await page
      .getByRole("button", { name: "Start practice", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Check answer", exact: true }),
    ).toBeVisible();
    await expect(more).toHaveCount(0);
    await nav.getByRole("button", { name: "Talk", exact: true }).click();
    await page
      .getByRole("button", { name: "Chat options and history", exact: true })
      .click();
    await expect(write).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Sentence practice", exact: true }),
    ).toHaveCount(0);
  });
}

test("flower reward links to Write a sentence under Practice", async ({
  page,
}) => {
  await page.route("**/api/state", async (route) => {
    const state = await (await route.fetch()).json();
    await route.fulfill({
      json: {
        ...state,
        companion: {
          ...state.companion,
          available: [
            "plain",
            "bonnet",
            "neckerchief",
            "embroidery",
            "satchel",
            "ribbon",
          ],
          expressionDays: 1,
        },
      },
    });
  });
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Progress", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Write a sentence", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Write a sentence", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("button", { name: "Practice", exact: true }),
  ).toHaveAttribute("aria-current", "page");
});
