import { test, expect, type Page } from "@playwright/test";
let headers = { Origin: "http://127.0.0.1:3101" };
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", {
      name: name === "Tutor" ? "Talk" : name,
      exact: true,
    });
async function setup(page: Page) {
  await page.addInitScript(() => {
    const sessions: any[] = [];
    const control = { sessions, throws: false, languageThrows: false };
    (window as any).wordSpeech = control;
    class Recognition {
      onresult: any;
      onend: any;
      onerror: any;
      retained: any;
      started = 0;
      stopped = 0;
      aborted = 0;
      locale = "";
      constructor() {
        if (control.throws) throw new Error("unsupported constructor");
        sessions.push(this);
      }
      set lang(value: string) {
        if (control.languageThrows)
          throw new Error("unsupported locale setter");
        this.locale = value;
      }
      start() {
        this.started++;
        this.retained = this.onresult;
      }
      stop() {
        this.stopped++;
      }
      abort() {
        this.aborted++;
      }
      emit(values: string[], retained = false) {
        const results: any = { length: values.length };
        values.forEach(
          (transcript, i) =>
            (results[i] = { isFinal: true, 0: { transcript } }),
        );
        (retained ? this.retained : this.onresult)?.({
          resultIndex: 0,
          results,
        });
      }
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: Recognition,
      configurable: true,
    });
    Object.defineProperty(window, "webkitSpeechRecognition", {
      value: undefined,
      configurable: true,
    });
  });
  await page.route("**/api/state", async (r) => {
    const s = await (await r.fetch()).json();
    await r.fulfill({
      json: {
        ...s,
        liveConfigured: false,
        words: [],
        progress: { ...s.progress, total: 0, due: 0 },
      },
    });
  });
}
async function session(page: Page, code: string) {
  await page.evaluate(code);
}
async function importer(page: Page) {
  await page.goto("/");
  await nav(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Add words", exact: true }).click();
  return page.locator(".import-card");
}
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});
test.beforeEach(async ({ request, baseURL }) => {
  headers = { Origin: baseURL! };
  await request.post("/api/preferences", {
    headers,
    data: { learning: "Czech", native: "English" },
  });
});

test("keyless manual dictation inserts into selected text, dedupes ArrayLike finals, waits for Stop finalization and saves once with a fresh action", async ({
  page,
}) => {
  await setup(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const writes: any[] = [];
  await page.route("**/api/save", async (r) => {
    writes.push(r.request().postDataJSON());
    await r.fulfill({ json: { added: 1 } });
  });
  let extracts = 0;
  await page.route("**/api/extract", async (r) => {
    extracts++;
    await r.abort();
  });
  const form = await importer(page),
    word = form.getByRole("textbox", { name: "Word", exact: true });
  await expect(
    page.getByRole("button", { name: "Paste text", exact: true }),
  ).toHaveCount(0);
  await word.fill("velký malý strom");
  await form
    .getByRole("textbox", { name: "Translation", exact: true })
    .fill("tree");
  await word.evaluate((el: HTMLInputElement) => el.setSelectionRange(6, 10));
  const mic = form.getByRole("button", { name: "Dictate word", exact: true });
  expect((await mic.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  // Native clicks in the same task challenge the synchronous start/Save boundary.
  await form.evaluate((el) => {
    el.querySelector<HTMLButtonElement>(".word-mic")!.click();
    el.querySelector<HTMLButtonElement>(".primary")!.click();
  });
  await expect(word).toHaveAttribute("readonly", "");
  await session(page, "window.wordSpeech.sessions[0].emit(['zelený'])");
  await session(page, "window.wordSpeech.sessions[0].emit(['zelený'])");
  await expect(word).toHaveValue("velký zelený strom");
  expect(
    await page.evaluate(() => (window as any).wordSpeech.sessions[0].locale),
  ).toBe("cs-CZ");
  expect(writes).toHaveLength(0);
  expect(extracts).toBe(0);
  await form
    .getByRole("button", { name: "Stop listening", exact: true })
    .click();
  await expect(
    form.getByRole("button", { name: "Save word", exact: true }),
  ).toBeDisabled();
  await session(page, "window.wordSpeech.sessions[0].emit(['zelený','dub'])");
  await expect(word).toHaveValue("velký zelený dub strom");
  await session(page, "window.wordSpeech.sessions[0].onend()");
  await expect(
    form.getByRole("button", { name: "Save word", exact: true }),
  ).toBeEnabled();
  expect(writes).toHaveLength(0);
  await word.fill("look");
  await form.getByRole("button", { name: "Dictate word", exact: true }).click();
  await session(page, "window.wordSpeech.sessions[1].emit(['after'])");
  await session(page, "window.wordSpeech.sessions[1].onend()");
  await expect(word).toHaveValue("look after");
  await word.fill("velký zelený dub strom");
  await form.getByRole("button", { name: "Save word", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].source).toBe("manual");
  expect(writes[0].words[0].term).toBe("velký zelený dub strom");
  expect(extracts).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("QuickAdd preserves long/error drafts, cancels Escape/reopen callbacks, and locks microphone during a pending manual Save", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Add a word", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add a word", exact: true }),
    word = dialog.getByRole("textbox", { name: "Word in Czech", exact: true }),
    mic = dialog.getByRole("button", { name: "Dictate word", exact: true });
  await word.fill("typed ");
  await dialog
    .getByRole("textbox", { name: "Translation in English", exact: true })
    .fill("meaning");
  await mic.click();
  await session(page, "window.wordSpeech.sessions[0].emit(['x'.repeat(110)])");
  await session(page, "window.wordSpeech.sessions[0].onend()");
  await expect(word).toHaveValue("typed " + "x".repeat(110));
  await expect(dialog.getByRole("alert")).toContainText("100 characters");
  await expect(
    dialog.getByRole("button", { name: "Save word", exact: true }),
  ).toBeDisabled();
  await word.fill("typed");
  await mic.click();
  await session(
    page,
    "window.wordSpeech.sessions[1].onerror({error:'not-allowed'})",
  );
  await expect(word).toHaveValue("typed");
  await expect(dialog.getByRole("status")).toContainText("denied");
  await mic.click();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button", { name: "Add a word", exact: true }).click();
  await word.fill("fresh");
  await session(page, "window.wordSpeech.sessions[2].emit(['stale'],true)");
  await expect(word).toHaveValue("fresh");
  await session(page, "window.wordSpeech.throws=true");
  await mic.click();
  await expect(dialog.getByRole("status")).toContainText("could not start");
  await expect(word).toHaveValue("fresh");
  await session(
    page,
    "window.wordSpeech.throws=false;window.wordSpeech.languageThrows=true",
  );
  await mic.click();
  await expect(word).toHaveValue("fresh");
  await expect(
    dialog.getByRole("button", { name: "Save word", exact: true }),
  ).toBeEnabled();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let saves = 0;
  await page.route("**/api/save", async (r) => {
    saves++;
    await gate;
    await r.fulfill({ json: { added: 1 } });
  });
  await dialog.getByRole("button", { name: "Save word", exact: true }).click();
  await expect(mic).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  expect(saves).toBe(1);
  release();
  await expect(dialog).not.toBeVisible();
});

test("manual microphone rejects held Enter/Space and real doubleclick clusters; cancel on method or journey change prevents late draft writes", async ({
  page,
  request,
}) => {
  await setup(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const form = await importer(page),
    word = form.getByRole("textbox", { name: "Word", exact: true });
  await word.fill("keep");
  await form
    .getByRole("textbox", { name: "Translation", exact: true })
    .fill("meaning");
  let saves = 0;
  await page.route("**/api/save", async (r) => {
    saves++;
    await r.fulfill({ json: { added: 1 } });
  });
  const mic = form.getByRole("button", { name: "Dictate word", exact: true });
  await mic.dblclick({ delay: 60 });
  expect(
    await page.evaluate(() => (window as any).wordSpeech.sessions[0].stopped),
  ).toBe(0);
  await form
    .getByRole("button", { name: "Stop listening", exact: true })
    .press("Tab");
  // A fresh keyboard activation stops; held repeats cannot start a new session or submit.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.down("Enter");
  await session(page, "window.wordSpeech.sessions[0].onend()");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  expect(
    await page.evaluate(() => (window as any).wordSpeech.sessions.length),
  ).toBe(1);
  expect(saves).toBe(0);
  // Mock onend precedes React's ready render; a fresh activation starts only
  // once the focused microphone has actually left finalization.
  await expect(mic).toHaveAttribute("aria-disabled", "false");
  await expect(mic).toBeFocused();
  await page.keyboard.down(" ");
  await page.keyboard.up(" ");
  await form
    .getByRole("button", { name: "Stop listening", exact: true })
    .click();
  await session(page, "window.wordSpeech.sessions[1].onend()");
  expect(saves).toBe(0);
  await mic.click();
  await form.getByRole("button", { name: "Image or PDF", exact: true }).click();
  await session(
    page,
    "window.wordSpeech.sessions[2].emit(['old method'],true)",
  );
  await form.getByRole("button", { name: "Add manually", exact: true }).click();
  await expect(word).toHaveValue("keep");
  await mic.click();
  const s = await (await request.get("/api/state")).json();
  await request.post("/api/profile-create", {
    headers,
    data: { learning: "Czech", native: "Ukrainian", activate: false },
  });
  await page.reload(); // unmount cancellation; retained callback remains test-addressable only before reload, so repeat via switch below.
  await nav(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Add words", exact: true }).click();
  await page
    .locator(".import-card")
    .getByRole("textbox", { name: "Word", exact: true })
    .fill("new journey");
  await page
    .locator(".import-card")
    .getByRole("button", { name: "Dictate word", exact: true })
    .click();
  await page
    .getByRole("group", { name: "Learning profiles", exact: true })
    .getByRole("button", { name: "Czech · meanings in Ukrainian", exact: true })
    .click();
  await session(
    page,
    "window.wordSpeech.sessions[0].emit(['wrong profile'],true)",
  );
  await expect(
    page
      .locator(".import-card")
      .getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue("");
  expect(saves).toBe(0);
  expect(errors).toEqual([]);
  await request.post("/api/preferences", { headers, data: s.preferences });
});

test("QuickAdd held input Enter cannot retry a failed Save without release; ordinary spaces and fresh retry remain available", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Add a word", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add a word", exact: true }),
    word = dialog.getByRole("textbox", { name: "Word in Czech", exact: true });
  await dialog
    .getByRole("textbox", { name: "Translation in English", exact: true })
    .fill("lively");
  await word.fill("čilý");
  let saves = 0;
  await page.route("**/api/save", async (r) => {
    saves++;
    await r.fulfill({
      status: 503,
      json: { error: "Save unavailable; draft retained." },
    });
  });
  await page.keyboard.down("Enter");
  await expect(dialog.getByRole("alert")).toContainText("Save unavailable");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  expect(saves).toBe(1);
  await page.keyboard.up("Enter");
  await expect(word).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type(" word");
  await expect(word).toHaveValue("čilý word");
  await page.keyboard.down("Enter");
  await expect.poll(() => saves).toBe(2);
  await page.keyboard.up("Enter");
});
