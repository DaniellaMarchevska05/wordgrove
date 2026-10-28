import type { Page } from "@playwright/test";
export async function openSentencePractice(page: Page) {
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Practice", exact: true })
    .click();
  await page.getByText("More practice", { exact: true }).click();
  await page
    .getByRole("button", { name: "Write a sentence", exact: true })
    .click();
}
