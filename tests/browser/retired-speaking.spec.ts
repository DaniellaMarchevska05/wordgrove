import { test, expect } from "@playwright/test";
const settings = async (page: import("@playwright/test").Page) => {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByText("Past recording feedback", { exact: true }).click();
};
for (const width of [320, 390])
  test(`retired drill is absent and history recovery is read-only at ${width}`, async ({
    page,
  }) => {
    const calls: string[] = [];
    await page.route("**/api/coaching", (route) =>
      route.fulfill({
        json: [{ id: "old", state: "unknown", result: null, created: 1 }],
      }),
    );
    let reads = 0;
    await page.route("**/api/coaching-status", (route) => {
      reads++;
      return route.fulfill(
        reads === 1
          ? { status: 503, json: { error: "Unavailable" } }
          : {
              json: [
                {
                  id: "old",
                  state: "succeeded",
                  created: 1,
                  result: { prompt: "Saved prompt", text: "Saved feedback" },
                },
              ],
            },
      );
    });
    page.on("request", (r) => {
      if (r.method() === "POST") calls.push(new URL(r.url()).pathname);
    });
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    for (const name of ["Practice", "Talk", "Progress"]) {
      await nav.getByRole("button", { name, exact: true }).click();
      if (name === "Talk")
        await page
          .getByRole("button", { name: "Chat options and history" })
          .click();
      await expect(
        page.getByRole("button", {
          name: /Speak|Sentence practice|Write a sentence|Practice a sentence/,
        }),
      ).toHaveCount(0);
    }
    await settings(page);
    await expect(
      page.getByText("Outcome unknown · not resent", { exact: false }),
    ).toBeVisible();
    await expect(page.locator("input[type=file]")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Prepare a recording|Send recording/ }),
    ).toHaveCount(0);
    const read = page.getByRole("button", {
      name: "Read saved feedback/status · no resend",
      exact: true,
    });
    await read.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".audio-coach").getByRole("alert")).toContainText(
      "No recording was resent",
    );
    await expect(read).toBeFocused();
    await page.keyboard.press("Space");
    await expect(
      page.getByText("Saved feedback", { exact: true }),
    ).toBeVisible();
    await expect(read).toBeFocused();
    const box = await read.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(48);
    expect(box!.width).toBeGreaterThanOrEqual(48);
    await page.route("**/api/coaching-status", (route) =>
      route.fulfill({ json: [] }),
    );
    await read.click();
    await expect(read).toBeEnabled();
    await expect(
      page.getByText("Saved feedback", { exact: true }),
    ).toBeVisible();
    await page.route("**/api/coaching-status", (route) =>
      route.fulfill({ status: 503, json: { error: "Unavailable" } }),
    );
    await read.click();
    await expect(page.locator(".audio-coach").getByRole("alert")).toContainText(
      "No recording was resent",
    );
    await expect(
      page.getByText("Saved feedback", { exact: true }),
    ).toBeVisible();
    expect(calls).toEqual([
      "/api/coaching-status",
      "/api/coaching-status",
      "/api/coaching-status",
      "/api/coaching-status",
    ]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test("unearned daisy is hidden while earned daisy stays selectable", async ({
  page,
}) => {
  let earned = false;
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
            ...(earned ? ["flower"] : []),
          ],
          expressionDays: 2,
        },
      },
    });
  });
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Progress", exact: true })
    .click();
  await expect(page.getByText("Little daisy", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/2 UTC days recorded/)).toBeVisible();
  await page
    .getByRole("button", { name: "Pippa’s wardrobe", exact: true })
    .click();
  await expect(page.getByRole("button", { name: /Little daisy/ })).toHaveCount(
    0,
  );
  earned = true;
  await page.reload();
  await page
    .getByRole("button", { name: "Pippa’s wardrobe", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: /Little daisy/ }),
  ).toBeEnabled();
});

test("late recording history after leaving Settings is ignored", async ({
  page,
}) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/coaching", async (route) => {
    await pending;
    await route.fulfill({
      json: [
        {
          id: "late",
          state: "succeeded",
          created: 1,
          result: { prompt: "old", text: "Late private feedback" },
        },
      ],
    });
  });
  await page.goto("/");
  await settings(page);
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Talk", exact: true })
    .click();
  const draft = page.getByRole("textbox", {
    name: "Message tutor",
    exact: true,
  });
  await draft.focus();
  release();
  await expect(
    page.getByText("Late private feedback", { exact: true }),
  ).toHaveCount(0);
  await expect(draft).toBeFocused();
});

test("status completion does not reclaim focus after outside pointer departure", async ({
  page,
}) => {
  await page.route("**/api/coaching", (route) =>
    route.fulfill({
      json: [
        { id: "pending-history", state: "unknown", result: null, created: 1 },
      ],
    }),
  );
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/coaching-status", async (route) => {
    await pending;
    await route.fulfill({
      json: [
        { id: "pending-history", state: "unknown", result: null, created: 1 },
      ],
    });
  });
  await page.goto("/");
  await settings(page);
  const read = page.getByRole("button", {
    name: "Read saved feedback/status · no resend",
    exact: true,
  });
  await read.click();
  await expect(read).toBeDisabled();
  await page
    .getByText(
      "Saved model advice from earlier recordings. No new recordings are sent here.",
      { exact: true },
    )
    .click();
  release();
  await expect(read).toBeEnabled();
  await expect(read).not.toBeFocused();
});

test("profile switch discards late private history and preserves current focus", async ({
  page,
  request,
}) => {
  const response = await request.post("/api/profile-create", {
    data: { learning: "Spanish", native: "English", activate: false },
    headers: { Origin: "http://127.0.0.1:3101" },
  });
  expect(response.ok()).toBe(true);
  const original = await (await request.get("/api/state")).json();
  const oldOwner = original.profile.id;
  let release!: () => void, entered!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  const oldEntered = new Promise<void>((resolve) => (entered = resolve));
  await page.route("**/api/coaching", async (route) => {
    const old = route.request().headers()["x-wordgrove-profile"] === oldOwner;
    if (old) {
      entered();
      await pending;
    }
    await route.fulfill({
      json: [
        {
          id: old ? "old-owner" : "new-owner",
          created: 1,
          state: "succeeded",
          result: {
            prompt: "Saved prompt",
            text: old ? "Other profile feedback" : "Current profile feedback",
          },
        },
      ],
    });
  });
  await page.goto("/");
  await settings(page);
  await oldEntered;
  await page
    .getByRole("group", { name: "Learning profiles", exact: true })
    .getByRole("button", { name: "Spanish · meanings in English", exact: true })
    .click();
  await expect(
    page
      .getByRole("group", { name: "Learning profiles", exact: true })
      .getByRole("button", {
        name: "Spanish · meanings in English",
        exact: true,
      }),
  ).toHaveAttribute("aria-pressed", "true");
  await settings(page);
  await expect(
    page.getByText("Current profile feedback", { exact: true }),
  ).toBeVisible();
  const oldFinished = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/coaching") &&
      response.request().headers()["x-wordgrove-profile"] === oldOwner,
  );
  release();
  await (await oldFinished).finished();
  await expect(
    page.getByText("Current profile feedback", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Other profile feedback", { exact: true }),
  ).toHaveCount(0);
});
