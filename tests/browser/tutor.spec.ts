import { test, expect, type Page } from "@playwright/test";
const nav = (page: Page) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Talk", exact: true });
const options = (page: Page) =>
  page.getByRole("button", { name: "Chat options and history", exact: true });
async function stateWithHistory(page: Page) {
  await page.route("**/api/state", async (route) => {
    const result = await (await route.fetch()).json();
    await route.fulfill({
      json: {
        ...result,
        conversations: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            mode: "demo",
            created: 1000,
          },
          {
            id: "22222222-2222-4222-8222-222222222222",
            mode: "demo",
            created: 2000,
          },
        ],
        companion: { ...result.companion, selected: "bonnet" },
      },
    });
  });
}

test("compact mobile Tutor has draft-only prompts, explicit paid mode, multiline/IME-safe Enter and saved reply after refresh failure", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/state", async (route) => {
    const state = await (await route.fetch()).json();
    await route.fulfill({ json: { ...state, liveConfigured: true } });
  });
  let creations = 0;
  const turns: { text: string }[] = [];
  await page.route("**/api/new-conversation", async (route) => {
    creations++;
    await route.fulfill({
      json: {
        id: crypto.randomUUID(),
        mode: route.request().postDataJSON().mode,
      },
    });
  });
  await page.route("**/api/tutor", async (route) => {
    turns.push(route.request().postDataJSON());
    await route.fulfill(
      turns.length === 1
        ? { status: 503, json: { error: "Reply unavailable; draft retained." } }
        : {
            json: {
              reply:
                "A clear reply.\nA second line. " + "довгепояснення".repeat(20),
            },
          },
    );
  });
  await page.goto("/");
  await nav(page).click();
  const field = page.getByRole("textbox", {
      name: "Message tutor",
      exact: true,
    }),
    send = page.getByRole("button", { name: "Send message", exact: true });
  const box = await page.locator(".tutor-composer").boundingBox();
  expect(box!.y).toBeGreaterThan(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.getByText("Try a prompt", { exact: true }).click();
  await page
    .getByRole("button", { name: "Ask me about my day.", exact: true })
    .click();
  await expect(field).toHaveValue("Ask me about my day.");
  await expect(field).toBeFocused();
  expect(creations).toBe(0);
  expect(turns).toHaveLength(0);
  await options(page).click();
  await page
    .getByRole("combobox", { name: "Mode", exact: true })
    .selectOption("live");
  await options(page).click();
  await expect(page.locator(".tutor-title p")).toBeVisible();
  await expect(page.locator(".tutor-paid-note")).toContainText(
    "OpenAI. API charges apply.",
  );
  expect(creations).toBe(0);
  expect(turns).toHaveLength(0);
  await field.fill("First line");
  await field.press("Shift+Enter");
  await field.press("End");
  await field.type("Second line");
  await expect(field).toHaveValue("First line\nSecond line");
  await field.dispatchEvent("keydown", {
    key: "Enter",
    code: "Enter",
    isComposing: true,
    bubbles: true,
  });
  expect(turns).toHaveLength(0);
  await field.press("Enter");
  await expect(page.locator(".tutor-error")).toContainText("draft retained");
  await expect(field).toHaveValue("First line\nSecond line");
  await expect(field).toBeFocused();
  await page.keyboard.type("!");
  await expect(field).toHaveValue("First line\nSecond line!");
  await page.keyboard.press("Backspace");
  await page.route("**/api/state", (route) =>
    route.fulfill({ status: 503, json: { error: "Counts unavailable" } }),
  );
  await expect(field).toBeFocused();
  await page.keyboard.down("Enter");
  await expect(page.locator(".message.assistant")).toHaveCount(1);
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  expect(turns).toHaveLength(2);
  expect(turns[0].text).toBe("First line\nSecond line");
  expect(turns[1].text).toBe(turns[0].text);
  expect(creations).toBe(1);
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  await expect(page.locator(".tutor-error")).toContainText(
    "Your reply is saved",
  );
  await expect(page.locator(".tutor-page [aria-live=polite]")).toContainText(
    "Pippa replied:",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("saved history opens at newest message; reading older messages is not scrolled by options/context and drafts survive history errors", async ({
  page,
}) => {
  await stateWithHistory(page);
  let fail = false;
  const messages = Array.from({ length: 40 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    content: `Saved message ${i + 1}\n` + "A readable sentence. ".repeat(20),
  }));
  await page.route("**/api/conversation?*", (route) =>
    route.fulfill(
      fail
        ? { status: 503, json: { error: "History unavailable" } }
        : { json: { messages } },
    ),
  );
  await page.goto("/");
  await nav(page).click();
  await options(page).click();
  await page
    .getByRole("combobox", { name: "Continue a conversation", exact: true })
    .selectOption("11111111-1111-4111-8111-111111111111");
  await expect(page.locator(".message")).toHaveCount(40);
  await expect(page.locator(".talk-latest")).toContainText("Saved message 40");
  await expect(page.locator(".talk-transcript")).not.toHaveAttribute("open");
  await page.getByText("Conversation transcript (40)", { exact: true }).click();
  await page.locator(".message").last().scrollIntoViewIfNeeded();
  expect(
    await page
      .locator(".tutor-transcript")
      .evaluate((el) => getComputedStyle(el).overflowY),
  ).not.toBe("auto");
  await expect(page.locator(".tutor-page [aria-live=polite]")).toBeEmpty();
  await page.evaluate(() => window.scrollTo(0, 0));
  await options(page).click();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page
    .getByRole("textbox", { name: "Message tutor", exact: true })
    .fill("Keep this draft.");
  await page.evaluate(() => window.scrollTo(0, 0));
  await options(page).click();
  fail = true;
  await page
    .getByRole("combobox", { name: "Continue a conversation", exact: true })
    .selectOption("22222222-2222-4222-8222-222222222222");
  await expect(page.locator(".tutor-error")).toContainText(
    "History unavailable",
  );
  await expect(page.getByLabel("Message tutor")).toHaveValue(
    "Keep this draft.",
  );
});

test("dictation finalization locks chat/mode/focus/history until delayed non-iterable final result settles", async ({
  page,
}) => {
  await stateWithHistory(page);
  let loads = 0,
    turns = 0;
  await page.route("**/api/conversation?*", (route) => {
    loads++;
    return route.fulfill({ json: { messages: [] } });
  });
  await page.route("**/api/tutor", (route) => {
    turns++;
    return route.fulfill({ json: { reply: "Mocked reply" } });
  });
  await page.addInitScript(() => {
    class Recognition {
      onresult: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      onerror: null = null;
      lang = "";
      start() {}
      stop() {
        setTimeout(() => {
          this.onresult?.({
            resultIndex: 0,
            results: {
              0: {
                isFinal: true,
                0: { transcript: "a delayed final sentence" },
              },
              length: 1,
            },
          });
          this.onend?.();
        }, 300);
      }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: Recognition,
      configurable: true,
    });
  });
  await page.goto("/");
  await nav(page).click();
  await options(page).click();
  await page.getByLabel("Message tutor").fill("My draft");
  await page
    .getByRole("button", { name: "Dictate message", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "New chat", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("combobox", { name: "Mode", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("combobox", {
      name: "Continue a conversation",
      exact: true,
    }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Stop dictation", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Finishing dictation…", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "New chat", exact: true }),
  ).toBeDisabled();
  expect(loads).toBe(0);
  expect(turns).toBe(0);
  await expect(page.getByLabel("Message tutor")).toHaveValue(
    "My draft a delayed final sentence",
  );
  await expect(
    page.getByRole("button", { name: "New chat", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeEnabled();
  expect(loads).toBe(0);
  expect(turns).toBe(0);
});
