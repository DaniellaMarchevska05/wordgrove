import { test, expect } from "@playwright/test";
const origin = "http://127.0.0.1:3101";
test("Ukrainian Practice uses instrumental instructions while selectors and saved words retain canonical identities", async ({
  page,
  request,
}) => {
  const preferences = { learning: "English", native: "Ukrainian" };
  await request.post("/api/preferences", {
    headers: { Origin: origin },
    data: preferences,
  });
  const before = await (await request.get("/api/state")).json();
  const saved = await request.post("/api/save", {
    headers: { Origin: origin, "X-Wordgrove-Profile": before.profile.id },
    data: {
      preferences,
      source: "manual",
      words: [
        {
          term: "glimpse",
          translation: "проблиск",
          example: "A glimpse of the garden.",
          part: "noun",
        },
      ],
    },
  });
  expect(saved.ok()).toBe(true);
  await page.addInitScript(() => {
    localStorage.setItem("wordgrove-interface-language-v1", "uk");
    localStorage.setItem("wordgrove-automatic-meanings", "off");
  });
  await page.goto("/");
  await expect(
    page.getByText("Пригадайте переклад українською, по одному слову за раз.", {
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Почати практику", exact: true })
    .click();
  await expect(
    page.getByText("Перекладіть українською", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByPlaceholder("Введіть українською", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "glimpse", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Налаштування", exact: true }).click();
  const native = page
    .getByRole("combobox")
    .filter({ has: page.locator('option[value="Ukrainian"]') })
    .nth(1);
  await expect(native).toHaveValue("Ukrainian");
  await expect(native.locator("option:checked")).toHaveText("Українська");
  const learning = page
    .getByRole("combobox")
    .filter({ has: page.locator('option[value="English"]') })
    .first();
  await expect(learning).toHaveValue("English");
  await expect(learning.locator("option:checked")).toHaveText("Англійська");
  const pending = page.waitForRequest(
    (r) => r.url().endsWith("/api/preferences") && r.method() === "POST",
  );
  await page
    .getByRole("button", { name: "Зберегти налаштування", exact: true })
    .click();
  expect((await pending).postDataJSON()).toEqual(preferences);
  const after = await (await request.get("/api/state")).json();
  const word = after.words.find((w: any) => w.term === "glimpse");
  expect(word.translation).toBe("проблиск");
  expect(word.example).toBe("A glimpse of the garden.");
});
