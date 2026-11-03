import { test, expect, type Page } from "@playwright/test";
import { locales, preferenceKey } from "../../lib/i18n/locale";
import fs from "node:fs";
const translate = (locale: string, key: string): string =>
  JSON.parse(
    fs.readFileSync(
      new URL(`../../lib/i18n/${locale}.json`, import.meta.url),
      "utf8",
    ),
  )[key];
const origin = "http://127.0.0.1:3101";
async function change(page: Page, value: string | null) {
  await page.evaluate(
    ({ key, value }) => {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      window.dispatchEvent(
        new StorageEvent("storage", { key, newValue: value }),
      );
    },
    { key: preferenceKey, value },
  );
}
for (const locale of locales)
  test(`localized shell and routes ${locale}`, async ({ page }) => {
    await page.addInitScript(
      ({ key, locale }) => localStorage.setItem(key, locale),
      { key: preferenceKey, locale },
    );
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    for (const key of [
      "nav.sets",
      "nav.talk",
      "nav.progress",
      "nav.practice",
    ] as const) {
      await page
        .getByRole("navigation", {
          name: translate(locale, "app.mainNavigation"),
          exact: true,
        })
        .getByRole("button", { name: translate(locale, key), exact: true })
        .click();
      await expect(page.locator("main")).toBeVisible();
    }
    await page
      .getByRole("button", {
        name: translate(locale, "settings.settings"),
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("combobox", {
        name: translate(locale, "interface.title"),
        exact: true,
      }),
    ).toHaveValue(locale);
    const privacy = page.locator(".privacy-card > details");
    const summary = privacy.locator(":scope > summary");
    await expect(summary).toHaveText(
      translate(locale, "settings.aiUsageAndPrivacy"),
    );
    await expect(privacy).not.toHaveAttribute("open");
    await expect(
      page.getByRole("checkbox", {
        name: translate(locale, "meaningSettings.automatic"),
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText(translate(locale, "meaningSettings.shortNotice"), {
        exact: true,
      }),
    ).toBeVisible();
    await summary.click();
    await expect(privacy).toHaveAttribute("open", "");
    await expect(
      page.getByText(
        translate(
          locale,
          "settings.conversationsVoiceCreationFileImportGeneratedLessons",
        ),
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page.locator("body")).not.toContainText("diagnostic.");
  });
test("Auto follows confirmed native only; canonical preference payload and explicit override survive reload", async ({
  page,
  request,
}) => {
  await request.post("/api/preferences", {
    headers: { Origin: origin },
    data: { learning: "English", native: "Ukrainian" },
  });
  await page.addInitScript(
    (key) => localStorage.removeItem(key),
    preferenceKey,
  );
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  await page
    .getByRole("button", {
      name: translate("uk", "settings.settings"),
      exact: true,
    })
    .click();
  const native = page.getByRole("combobox", {
    name: translate("uk", "profiles.meaningsIn_000fa"),
    exact: true,
  });
  await native.selectOption("German");
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  const sent = page.waitForRequest(
    (r) => r.url().endsWith("/api/preferences") && r.method() === "POST",
  );
  await page
    .getByRole("button", {
      name: translate("uk", "settings.savePreferences"),
      exact: true,
    })
    .click();
  expect((await sent).postDataJSON()).toEqual({
    learning: "English",
    native: "German",
  });
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await page
    .getByRole("button", {
      name: translate("de", "settings.settings"),
      exact: true,
    })
    .click();
  await page
    .getByRole("combobox", {
      name: translate("de", "interface.title"),
      exact: true,
    })
    .selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  // A new page shares device storage, without the initial Auto script.
  const other = await page.context().newPage();
  await other.goto("/");
  await expect(other.locator("html")).toHaveAttribute("lang", "en");
  await other.reload();
  await expect(other.locator("html")).toHaveAttribute("lang", "en");
  await other.close();
});
test("cross-tab locale change retains Tutor draft, focus and selection without any API refetch or POST", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Talk", exact: true })
    .click();
  const input = page.locator("#tutor-message");
  await input.fill("My unchanged saved text");
  await input.focus();
  await input.evaluate((e: HTMLTextAreaElement) => e.setSelectionRange(3, 7));
  const other = await context.newPage();
  await other.goto("/");
  await expect(
    other.getByRole("button", { name: "Settings", exact: true }),
  ).toBeVisible();
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) calls.push(r.method() + " " + r.url());
  });
  await other.evaluate((key) => localStorage.setItem(key, "pl"), preferenceKey);
  await expect(page.locator("html")).toHaveAttribute("lang", "pl");
  await expect(input).toHaveValue("My unchanged saved text");
  await expect(input).toBeFocused();
  expect(
    await input.evaluate((e: HTMLTextAreaElement) => [
      e.selectionStart,
      e.selectionEnd,
    ]),
  ).toEqual([3, 7]);
  expect(calls).toEqual([]);
  await other.close();
});
test("transient storage denial reconciles with later cross-tab override and Auto removal", async ({
  page,
  context,
  request,
}) => {
  await request.post("/api/preferences", {
    headers: { Origin: origin },
    data: { learning: "English", native: "Ukrainian" },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    (window as any).restoreStorage = () =>
      (Storage.prototype.setItem = original);
    Storage.prototype.setItem = function () {
      throw new DOMException("Denied", "SecurityError");
    };
  });
  await page
    .getByRole("combobox", { name: "App language", exact: true })
    .selectOption("uk");
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  await page.evaluate(() => (window as any).restoreStorage());
  const other = await context.newPage();
  await other.goto("/");
  await other.evaluate((key) => localStorage.setItem(key, "de"), preferenceKey);
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await other.evaluate((key) => localStorage.removeItem(key), preferenceKey);
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  await other.close();
});
for (const width of [320, 390])
  test(`expanded locale Settings stays usable at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    for (const locale of ["uk", "de", "pl", "cs"] as const) {
      await change(page, locale);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      const select = page.getByRole("combobox", {
        name: translate(locale, "interface.title"),
        exact: true,
      });
      await select.focus();
      await expect(select).toBeFocused();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      expect((await select.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    }
  });

test("locale switches during explicit delayed Tutor turn preserve payload, saved content and unknown voice readback", async ({
  page,
}) => {
  await page.route("**/api/state", async (r) => {
    const s = await (await r.fetch()).json();
    await r.fulfill({ json: { ...s, liveConfigured: true } });
  });
  await page.route("**/api/new-conversation", (r) =>
    r.fulfill({
      json: { id: "11111111-1111-4111-8111-111111111111", mode: "live" },
    }),
  );
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const turns: any[] = [];
  await page.route("**/api/tutor", async (r) => {
    turns.push(r.request().postDataJSON());
    await gate;
    await r.fulfill({
      json: {
        reply: "Saved reply stays English.",
        messageId: "22222222-2222-4222-8222-222222222222",
      },
    });
  });
  let voiceReads = 0,
    voicePosts = 0;
  await page.route("**/api/reply-voice?*", (r) => {
    voiceReads++;
    return r.fulfill({ json: { state: "unknown", available: false } });
  });
  await page.route("**/api/reply-voice", (r) => {
    voicePosts++;
    return r.abort();
  });
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Talk", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Message tutor", exact: true })
    .fill("My exact saved draft");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect.poll(() => turns.length).toBe(1);
  const frozen = JSON.stringify(turns[0]);
  await change(page, "uk");
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  release();
  await expect(page.locator(".talk-latest")).toContainText(
    "Saved reply stays English.",
  );
  await expect.poll(() => voiceReads).toBe(1);
  await change(page, "de");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  expect(JSON.stringify(turns[0])).toBe(frozen);
  expect(turns).toHaveLength(1);
  expect(voiceReads).toBe(1);
  await expect(
    page.getByRole("button", {
      name: translate("de", "replyVoice.createVoice"),
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", {
      name: translate("de", "replyVoice.checkStatus").trim(),
      exact: true,
    })
    .click();
  await expect.poll(() => voiceReads).toBe(2);
  expect(voicePosts).toBe(0);
  await expect(page.locator(".talk-latest")).toContainText(
    "Saved reply stays English.",
  );
});

test("corrupt device preference falls back to confirmed profile, explicit override survives profile adoption", async ({
  page,
  request,
}) => {
  await request.post("/api/preferences", {
    headers: { Origin: origin },
    data: { learning: "English", native: "Ukrainian" },
  });
  await page.addInitScript((key) => {
    if (!sessionStorage.getItem("corrupt-seeded")) {
      localStorage.setItem(key, "constructor");
      sessionStorage.setItem("corrupt-seeded", "1");
    }
  }, preferenceKey);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  await page
    .getByRole("button", {
      name: translate("uk", "settings.settings"),
      exact: true,
    })
    .click();
  await page
    .getByRole("combobox", {
      name: translate("uk", "interface.title"),
      exact: true,
    })
    .selectOption("en");
  await page
    .getByRole("combobox", { name: "Meanings in", exact: true })
    .selectOption("Czech");
  await page
    .getByRole("button", { name: "Save preferences", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "English · meanings in Czech",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("combobox", { name: "App language", exact: true })
    .selectOption("auto");
  await expect(page.locator("html")).toHaveAttribute("lang", "cs");
});
test("unknown profile switch retains last confirmed Auto locale while synchronization is blocked", async ({
  page,
  request,
}) => {
  await request.post("/api/preferences", {
    headers: { Origin: origin },
    data: { learning: "English", native: "Ukrainian" },
  });
  await page.addInitScript(
    (key) => localStorage.removeItem(key),
    preferenceKey,
  );
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  await page
    .getByRole("button", {
      name: translate("uk", "settings.settings"),
      exact: true,
    })
    .click();
  await page.route("**/api/preferences", (r) => r.abort());
  await page.route("**/api/state", (r) => r.abort());
  await page
    .getByRole("combobox", {
      name: translate("uk", "profiles.meaningsIn_000fa"),
      exact: true,
    })
    .selectOption("German");
  await page
    .getByRole("button", {
      name: translate("uk", "settings.savePreferences"),
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", {
      name: translate("uk", "app.retrySynchronization"),
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  await expect(
    page
      .getByRole("navigation", {
        name: translate("uk", "app.mainNavigation"),
        exact: true,
      })
      .getByRole("button")
      .first(),
  ).toBeDisabled();
});
