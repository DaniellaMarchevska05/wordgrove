import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
let headers = { Origin: "http://127.0.0.1:3101" };
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name, exact: true });
async function setup(
  page: Page,
  request: APIRequestContext,
  configured = true,
) {
  const state = await (await request.get("/api/state")).json();
  await page.route("**/api/state", async (r) => {
    const s = await (await r.fetch()).json();
    await r.fulfill({
      json: {
        ...s,
        liveConfigured: configured,
        words: [],
        progress: { ...s.progress, total: 0, due: 0 },
      },
    });
  });
  return state;
}
function view(
  state: any,
  input: any,
  result = {
    suggestions: [
      { term: "čilý", meaning: "lively", hint: "full of energy" },
      { term: "čilý", meaning: "alert", hint: "awake and attentive" },
    ],
    note: "",
  },
) {
  return {
    requestId: input.requestId,
    term: input.term,
    profileId: state.profile.id,
    levelContext: {
      profileId: state.profile.id,
      level: state.profile.level,
      levelRevision: state.profile.level_revision,
      contract: "level-examples-v1",
    },
    state: "succeeded",
    result,
  };
}
async function open(page: Page, quick = false) {
  await page.goto("/");
  if (quick) {
    await page.getByRole("button", { name: "Add a word", exact: true }).click();
    return page.getByRole("dialog", { name: "Add a word", exact: true });
  }
  await nav(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Add words", exact: true }).click();
  return page.locator(".import-card");
}
test.beforeEach(async ({ request, baseURL }) => {
  headers = { Origin: baseURL! };
  await request.post("/api/preferences", {
    headers,
    data: { learning: "Czech", native: "English" },
  });
});
test.afterEach(async ({ page, request }) => {
  await page.unrouteAll({ behavior: "wait" });
  await request.post("/api/preferences", {
    headers,
    data: { learning: "English", native: "Ukrainian" },
  });
});

test("manual suggestion is one explicit paid request, shows full spelling/meaning choices, and only Use plus real manual Save adds the selected word", async ({
  page,
  request,
}) => {
  const s = await setup(page, request);
  await page.setViewportSize({ width: 390, height: 844 });
  const posts: any[] = [];
  let saves = 0;
  await page.route("**/api/manual-meaning", async (r) => {
    const body = r.request().postDataJSON();
    posts.push(body);
    await r.fulfill({ json: view(s, body) });
  });
  page.on("request", (r) => {
    if (r.url().endsWith("/api/save")) saves++;
  });
  const form = await open(page),
    word = form.getByRole("textbox", { name: "Word", exact: true }),
    meaning = form.getByRole("textbox", { name: "Translation", exact: true });
  await expect(form.locator(".manual-meaning")).toHaveCount(0);
  await word.fill("cily");
  await expect(form.locator(".manual-meaning")).toContainText(
    "API charges apply",
  );
  expect(posts).toHaveLength(0);
  await form
    .getByRole("button", { name: "Suggest translation", exact: true })
    .click();
  await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(2);
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ term: "cily", consent: true });
  await expect(word).toHaveValue("cily");
  await expect(meaning).toHaveValue("");
  expect(saves).toBe(0);
  await expect(form.locator(".meaning-choice").first()).toContainText(
    "čilý → lively",
  );
  await expect(
    form.getByRole("group", { name: "Meaning suggestions", exact: true }),
  ).toBeVisible();
  await expect(
    form.getByRole("button", { name: /^Use / }).first(),
  ).toHaveAccessibleDescription(/čilý.*lively.*full of energy/);

  await form.getByRole("button", { name: /^Use / }).first().click();
  await expect(word).toHaveValue("čilý");
  await expect(meaning).toHaveValue("lively");
  await expect(form.locator(".manual-meaning")).toHaveCount(0);
  expect(saves).toBe(0);
  await form.getByRole("button", { name: "Save word", exact: true }).click();
  await expect.poll(() => saves).toBe(1);
  const saved = (await (await request.get("/api/state")).json()).words.find(
    (w: any) =>
      w.term === "čilý" && w.learning === "Czech" && w.native === "English",
  );
  expect(saved.translation).toBe("lively");
  expect(saved.source).toBe("manual");
  // Only remove the new test-owned word; later spelling fixtures deliberately start without it.
  if (!s.words.some((w: any) => w.id === saved.id))
    await request.post("/api/delete", { headers, data: { id: saved.id } });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("typing a meaning while request is pending wins immediately with no per-key status fetch; exact saved result can be deliberately restored after clearing", async ({
  page,
  request,
}) => {
  const s = await setup(page, request);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let result: any = null,
    posts = 0,
    gets = 0;
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    const input = r.request().postDataJSON();
    result = { ...view(s, input), state: "dispatched", result: null };
    await gate;
    result = view(s, input);
    await r.fulfill({ json: result });
  });
  await page.route("**/api/manual-meaning?*", async (r) => {
    gets++;
    await r.fulfill({ json: result });
  });
  const form = await open(page, true),
    word = form.getByRole("textbox", { name: "Word in Czech", exact: true }),
    meaning = form.getByRole("textbox", {
      name: "Translation in English",
      exact: true,
    });
  await word.fill("cily");
  await form
    .getByRole("button", { name: "Suggest translation", exact: true })
    .click();
  await meaning.fill("my own meaning");
  await expect(form.locator(".manual-meaning")).toHaveCount(0);
  release();
  await expect(meaning).toHaveValue("my own meaning");
  expect(gets).toBe(0);
  expect(posts).toBe(1);
  await meaning.fill("");
  await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(2);
  expect(gets).toBe(1);
  expect(posts).toBe(1);
  await form.getByRole("button", { name: /^Use / }).first().click();
  await expect(word).toHaveValue("čilý");
  await expect(meaning).toHaveValue("lively");
  await page.keyboard.press("Escape");
});

test("Word away/back and dialog epochs reject old adoption; remount reads original owner with GET and never resends", async ({
  page,
  request,
}) => {
  const s = await setup(page, request);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let result: any = null,
    posts = 0,
    gets = 0;
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    const input = r.request().postDataJSON();
    result = { ...view(s, input), state: "dispatched", result: null };
    await gate;
    result = view(s, input);
    await r.fulfill({ json: result });
  });
  await page.route("**/api/manual-meaning?*", async (r) => {
    gets++;
    await r.fulfill({ json: result });
  });
  const form = await open(page, true),
    word = form.getByRole("textbox", { name: "Word in Czech", exact: true });
  await word.fill("cily");
  await form
    .getByRole("button", { name: "Suggest translation", exact: true })
    .click();
  await word.fill("other");
  await word.fill("cily");
  await expect(form.getByRole("status")).toContainText("unconfirmed");
  release();
  await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add a word", exact: true }).click();
  await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(2);
  expect(posts).toBe(1);
  expect(gets).toBeGreaterThanOrEqual(2);
  await form
    .getByRole("button", { name: "Clear suggestions", exact: true })
    .click();
  await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(0);
  expect(posts).toBe(1);
  await page.keyboard.press("Escape");
});

test("held Enter and coordinate doubleclick cannot auto-Use or Save; current choices require a fresh action and pending speech blocks suggestion", async ({
  page,
  request,
}) => {
  await page.addInitScript(() => {
    class R {
      lang = "";
      onresult: any;
      onend: any;
      onerror: any;
      start() {
        (window as any).meaningSpeech = this;
      }
      stop() {}
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: R,
      configurable: true,
    });
  });
  const s = await setup(page, request);
  let posts = 0,
    saves = 0;
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    await r.fulfill({ json: view(s, r.request().postDataJSON()) });
  });
  await page.route("**/api/save", async (r) => {
    saves++;
    await r.fulfill({ json: { added: 1 } });
  });
  const form = await open(page, true),
    word = form.getByRole("textbox", { name: "Word in Czech", exact: true }),
    meaning = form.getByRole("textbox", {
      name: "Translation in English",
      exact: true,
    });
  await word.fill("cily");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const suggest = form.getByRole("button", {
    name: "Suggest translation",
    exact: true,
  });
  await expect(suggest).toBeFocused();
  await page.keyboard.down("Enter");
  const use = form.getByRole("button", { name: /^Use / }).first();
  await expect(use).toBeFocused();
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await expect(meaning).toHaveValue("");
  expect(saves).toBe(0);
  await page.keyboard.up("Enter");
  await page.keyboard.down("Enter");
  await expect(meaning).toHaveValue("lively");
  await page.keyboard.down("Enter");
  expect(saves).toBe(0);
  await page.keyboard.up("Enter");
  await meaning.fill("");
  await word.fill("cily2");
  const box = await form
    .getByRole("button", { name: "Suggest translation", exact: true })
    .boundingBox();
  await page.mouse.dblclick(box!.x + box!.width / 2, box!.y + box!.height / 2, {
    delay: 60,
  });
  await expect(meaning).toHaveValue("");
  expect(posts).toBe(2);
  expect(saves).toBe(0);
  await form
    .getByRole("button", { name: "Clear suggestions", exact: true })
    .click();
  await form.getByRole("button", { name: "Dictate word", exact: true }).click();
  await expect(
    form.getByRole("button", { name: "Suggest translation", exact: true }),
  ).toBeDisabled();
  await form.evaluate((el) =>
    el.querySelector<HTMLButtonElement>(".manual-meaning button")!.click(),
  );
  expect(posts).toBe(2);
  await form
    .getByRole("button", { name: "Import an image or PDF", exact: true })
    .click();
});

test("same-language offers meaning, empty/unknown results remain terminal without automatic retry, and missing key keeps manual input free", async ({
  page,
  request,
}) => {
  await request.post("/api/preferences", {
    headers,
    data: { learning: "English", native: "English" },
  });
  const s = await setup(page, request);
  let posts = 0,
    result: any = null;
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    result = view(s, r.request().postDataJSON(), {
      suggestions: [],
      note: "Add context or enter the meaning yourself.",
    });
    await r.fulfill({ json: result });
  });
  await page.route("**/api/manual-meaning?*", async (r) =>
    r.fulfill({ json: result }),
  );
  const form = await open(page),
    word = form.getByRole("textbox", { name: "Word", exact: true });
  await word.fill("bank");
  await form
    .getByRole("button", { name: "Suggest meaning", exact: true })
    .click();
  await expect(form.getByRole("status")).toContainText("No suggestions");
  await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(0);
  expect(posts).toBe(1);
  await page.reload();
  await nav(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Add words", exact: true }).click();
  await word.fill("bank");
  await expect(form.getByRole("status")).toContainText("No suggestions");
  expect(posts).toBe(1);
  await form
    .getByRole("button", { name: "Clear suggestions", exact: true })
    .click();
  await word.fill("unknown");
  await page.unroute("**/api/manual-meaning");
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    const input = r.request().postDataJSON();
    result = { ...view(s, input), state: "unknown", result: null };
    await r.abort();
  });
  await form
    .getByRole("button", { name: "Suggest meaning", exact: true })
    .click();
  await expect(form.getByRole("status")).toContainText("may have been charged");
  await expect(
    form.getByRole("button", { name: "Suggest meaning", exact: true }),
  ).toHaveCount(0);
  await form
    .getByRole("button", { name: "Read saved suggestions", exact: true })
    .click();
  expect(posts).toBe(2);
  await page.unroute("**/api/state");
  await setup(page, request, false);
  await page.reload();
  await nav(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await page.getByRole("button", { name: "Add words", exact: true }).click();
  await word.fill("free typing");
  await expect(
    form.getByRole("button", { name: "Suggest meaning", exact: true }),
  ).toBeDisabled();
  await form
    .getByRole("textbox", { name: "Meaning", exact: true })
    .fill("My own definition.");
  await expect(
    form.getByRole("button", { name: "Save word", exact: true }),
  ).toBeEnabled();
  expect(posts).toBe(2);
});

test("starting dictation or changing profile invalidates an in-flight suggestion without spending again or populating the new journey", async ({
  page,
  request,
}) => {
  await page.addInitScript(() => {
    class R {
      lang = "";
      onresult: any;
      onend: any;
      onerror: any;
      start() {
        (window as any).pendingMeaningSpeech = this;
      }
      stop() {}
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: R,
      configurable: true,
    });
  });
  await request.post("/api/profile-create", {
    headers,
    data: { learning: "Czech", native: "German", activate: false },
  });
  const s = await setup(page, request),
    releases: (() => void)[] = [],
    gates = Array.from(
      { length: 2 },
      () => new Promise<void>((r) => releases.push(r)),
    );
  let posts = 0,
    result: any = null;
  await page.route("**/api/manual-meaning", async (r) => {
    const index = posts++,
      input = r.request().postDataJSON();
    result = { ...view(s, input), state: "dispatched", result: null };
    await gates[index];
    result = view(s, input);
    await r.fulfill({ json: result });
  });
  await page.route("**/api/manual-meaning?*", async (r) =>
    r.fulfill({ json: result }),
  );
  const form = await open(page),
    word = form.getByRole("textbox", { name: "Word", exact: true });
  await word.fill("cily");
  await form
    .getByRole("button", { name: "Suggest translation", exact: true })
    .click();
  await form.getByRole("button", { name: "Dictate word", exact: true }).click();
  releases[0]();
  await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(0);
  await page.evaluate(() => {
    const r = (window as any).pendingMeaningSpeech;
    r.onresult({
      results: { length: 1, 0: { isFinal: true, 0: { transcript: "new" } } },
    });
    r.onend();
  });
  await expect(word).toHaveValue("cily new");
  await word.fill("cily2");
  await form
    .getByRole("button", { name: "Suggest translation", exact: true })
    .click();
  await page
    .getByRole("group", { name: "Learning profiles", exact: true })
    .getByRole("button", { name: "Czech · meanings in German", exact: true })
    .click();
  releases[1]();
  await expect(
    form.getByRole("textbox", { name: "Word", exact: true }),
  ).toHaveValue("");
  await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(0);
  expect(posts).toBe(2);
});

test("Use and an immediate same-turn manual Save read the selected Word and meaning atomically, with no old draft fields", async ({
  page,
  request,
}, testInfo) => {
  const s = await setup(page, request);
  let saved: any = null;
  await page.route("**/api/manual-meaning", async (r) =>
    r.fulfill({ json: view(s, r.request().postDataJSON()) }),
  );
  await page.route("**/api/save", async (r) => {
    saved = r.request().postDataJSON();
    await r.fulfill({ json: { added: 1 } });
  });
  const form = await open(page, true);
  await form
    .getByRole("textbox", { name: "Word in Czech", exact: true })
    .fill("cily");
  await form
    .getByRole("button", { name: "Suggest translation", exact: true })
    .click();
  await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(2);
  const native = await form.evaluate((el) => {
    const node = el.querySelector<HTMLFormElement>("form")!;
    const invalid: string[] = [];
    node.addEventListener(
      "invalid",
      (event) =>
        invalid.push(
          (event.target as HTMLInputElement).labels?.[0]?.textContent?.trim() ??
            "input",
        ),
      true,
    );
    el.querySelector<HTMLButtonElement>("button.meaning-choice")!.click();
    const valid = node.checkValidity();
    node.requestSubmit();
    // Exercise the synchronous submit handler before React commits field DOM values;
    // requestSubmit would stop at native required-field validation of that old DOM.
    el.querySelector<HTMLFormElement>("form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    return { valid, invalid };
  });
  await testInfo.attach("same-turn-native-validity.json", {
    body: JSON.stringify(native),
    contentType: "application/json",
  });
  await expect.poll(() => saved).not.toBeNull();
  expect(saved.source).toBe("manual");
  expect(saved.words).toEqual([
    { term: "čilý", translation: "lively", example: "", part: "word" },
  ]);
});
