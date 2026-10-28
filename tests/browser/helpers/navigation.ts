import type { Page } from "@playwright/test";
export async function openSentencePractice(page: Page) {
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Talk", exact: true })
    .click();
  const options = page.getByRole("button", {
    name: "Chat options and history",
    exact: true,
  });
  if ((await options.getAttribute("aria-expanded")) !== "true")
    await options.click();
  await page
    .getByRole("button", { name: "Sentence practice", exact: true })
    .click();
}
