import { expect, type Page } from "@playwright/test";
export const setsNav = (page: Page) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Sets", exact: true });
export async function createSetUI(
  page: Page,
  title = `Words ${crypto.randomUUID()}`,
) {
  await setsNav(page).click();
  const back = page.getByRole("button", { name: "Back to sets", exact: true });
  if (await back.isVisible()) await back.click();
  await page.getByRole("button", { name: "Create set", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Set title", exact: true })
    .fill(title);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  return title;
}
export async function openAddWords(page: Page) {
  const trigger = page.getByRole("button", { name: "Add words", exact: true });
  if ((await trigger.getAttribute("aria-expanded")) !== "true")
    await trigger.click();
  await expect(page.locator(".set-add")).toBeVisible();
}
export async function openSetImport(page: Page) {
  await openAddWords(page);
  await page.getByRole("button", { name: "Import", exact: true }).click();
}
export async function openImport(page: Page) {
  const title = await createSetUI(page);
  await openSetImport(page);
  await expect(
    page.getByRole("combobox", { name: "Destination set", exact: true }),
  ).not.toHaveValue("");
  await expect(page.getByText("Reading destination set…")).toHaveCount(0);
  return title;
}
// Focused UI suites can supply synthetic state words. Their set read is a mock,
// while the set itself uses the normal owner-scoped creation API.
export async function openSavedWords(page: Page) {
  const state = await page.evaluate(async () =>
    (await fetch("/api/state")).json(),
  );
  const origin = new URL(page.url()).origin;
  const result = await page.request.post("/api/vocabulary-set-mutate", {
    headers: { Origin: origin, "X-Wordgrove-Profile": state.profile.id },
    data: {
      requestId: crypto.randomUUID(),
      operation: "create",
      title: `Saved fixture ${crypto.randomUUID()}`,
    },
  });
  expect(result.ok(), await result.text()).toBeTruthy();
  const { current: set } = await result.json();
  await page.route(`**/api/vocabulary-set?id=${set.id}`, async (r) => {
    const result = await page.evaluate(async () =>
      (await fetch("/api/state")).json(),
    );
    const latest = Array.isArray(result.words) ? result : state;
    await r.fulfill({
      json: {
        ...set,
        words: latest.words.filter(
          (w: any) =>
            w.learning === latest.preferences.learning &&
            w.native === latest.preferences.native,
        ),
      },
    });
  });
  await page.evaluate(
    (id) => sessionStorage.removeItem(`wordgrove-open-set:${id}`),
    state.profile.id,
  );
  await page.reload();
  await setsNav(page).click();
  await page
    .getByRole("button", { name: `Open ${set.title}`, exact: true })
    .click();
  return set;
}
export async function editSharedWord(page: Page, term: string) {
  const member = page.locator(".set-member-list > li").filter({
    has: page.getByRole("button", {
      name: `Edit shared word ${term}`,
      exact: true,
      includeHidden: true,
    }),
  });
  const details = member.locator("details");
  if ((await details.getAttribute("open")) === null)
    await member.locator("summary").click();
  await page
    .getByRole("button", { name: `Edit shared word ${term}`, exact: true })
    .click();
}
