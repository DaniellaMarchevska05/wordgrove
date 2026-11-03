import {
  createSetUI,
  openImport,
  openSavedWords,
  editSharedWord,
} from "./set-paths";
import { automaticMeaningId } from "../../lib/manual-meaning-key";
import {
  test,
  expect,
  type Page,
  type APIRequestContext,
  type Locator,
} from "@playwright/test";
let headers = { Origin: "http://127.0.0.1:3101" };
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", {
      name: name === "Tutor" ? "Talk" : name === "Words" ? "Sets" : name,
      exact: true,
    });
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
  await page.route("**/api/manual-meaning?*", (r) => r.fulfill({ json: null }));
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
    contract: "manual-meaning-v2",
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
  await nav(page, "Words").click();
  await openImport(page);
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

async function intent(form: any, quick = false) {
  await form
    .getByRole("textbox", {
      name: /^(Translation|Meaning)$/,
      exact: true,
    })
    .click();
}
test("Word pause is GET-only; empty Meaning focus makes one paid lookup and quiet choices require Use plus real manual Save", async ({
  page,
  request,
}) => {
  const s = await setup(page, request);
  await page.setViewportSize({ width: 390, height: 844 });
  const posts: any[] = [];
  let saves = 0;
  await page.route("**/api/manual-meaning", async (r) => {
    const b = r.request().postDataJSON();
    posts.push(b);
    await r.fulfill({ json: view(s, b) });
  });
  page.on("request", (r) => {
    if (r.url().endsWith("/api/save")) saves++;
  });
  const form = await open(page),
    word = form.getByRole("textbox", { name: "Word", exact: true }),
    meaning = form.getByRole("textbox", { name: "Translation", exact: true });
  await word.fill("cily");
  await page.waitForTimeout(1100); // Exercise the specified debounce boundary, not provider timing.
  expect(posts).toHaveLength(0);
  await expect(
    form.getByRole("button", { name: /Suggest|Read saved|Clear suggestions/ }),
  ).toHaveCount(0);
  await intent(form);
  await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(2);
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ term: "cily", consent: true });
  await expect(meaning).toBeFocused();
  await expect(meaning).toHaveValue("");
  await expect(word).toHaveValue("cily");
  await expect(
    form.getByText("Spelling: cily → čilý", { exact: true }),
  ).toHaveCount(1);
  await expect(form.locator(".meaning-choice").first()).toHaveText("lively");
  await expect(
    form.locator(".meaning-choice").first(),
  ).toHaveAccessibleDescription("lively");
  await expect(
    form.locator("p").filter({
      hasText:
        /full of energy|awake and attentive|API charges|Browser dictation may/,
    }),
  ).toHaveCount(0);
  await expect(
    form.getByRole("button", { name: "Dictate word", exact: true }),
  ).toHaveAccessibleDescription(/may send audio.*browser’s speech provider/);
  expect(saves).toBe(0);
  await form.getByRole("button", { name: /^Use / }).first().click();
  await expect(word).toHaveValue("čilý");
  await expect(meaning).toHaveValue("lively");
  await form.getByRole("button", { name: "Save word", exact: true }).click();
  await expect.poll(() => saves).toBe(1);
  const saved = (await (await request.get("/api/state")).json()).words.find(
    (w: any) =>
      w.term === "čilý" && w.learning === "Czech" && w.native === "English",
  );
  expect(saved.translation).toBe("lively");
  expect(saved.source).toBe("manual");
  if (!s.words.some((w: any) => w.id === saved.id))
    await request.post("/api/delete", { headers, data: { id: saved.id } });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
test("typing a meaning during lookup wins with no per-key reads; clearing can read the durable result without another paid call", async ({
  page,
  request,
}) => {
  const s = await setup(page, request);
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  let result: any = null,
    posts = 0,
    gets = 0;
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    const b = r.request().postDataJSON();
    result = { ...view(s, b), state: "dispatched", result: null };
    await gate;
    result = view(s, b);
    await r.fulfill({ json: result });
  });
  await page.route("**/api/manual-meaning?*", async (r) => {
    gets++;
    await r.fulfill({ json: result });
  });
  const form = await open(page, true),
    word = form.getByRole("textbox", { name: "Word", exact: true }),
    meaning = form.getByRole("textbox", {
      name: "Translation",
      exact: true,
    });
  try {
    await word.fill("cily");
    await intent(form, true);
    await expect.poll(() => posts).toBe(1);
    const count = gets;
    await meaning.fill("my own meaning");
    await meaning.pressSequentially(" retained");
    release();
    await expect(meaning).toHaveValue("my own meaning retained");
    await expect(form.locator(".manual-meaning")).toHaveCount(0);
    expect(gets).toBe(count);
    expect(posts).toBe(1);
    await meaning.fill("");
    await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(2);
    expect(gets).toBe(count + 1);
    expect(posts).toBe(1);
    await form.getByRole("button", { name: /^Use / }).first().click();
    await expect(word).toHaveValue("čilý");
    await expect(meaning).toHaveValue("lively");
  } finally {
    release();
  }
  await page.keyboard.press("Escape");
});
test("Word away/back and close/reopen reject old response adoption; fresh focus rebinds the cached owner with GET only", async ({
  page,
  request,
}) => {
  const s = await setup(page, request);
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  let result: any = null,
    posts = 0,
    gets = 0;
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    const b = r.request().postDataJSON();
    result = { ...view(s, b), state: "dispatched", result: null };
    await gate;
    result = view(s, b);
    await r.fulfill({ json: result });
  });
  await page.route("**/api/manual-meaning?*", async (r) => {
    gets++;
    await r.fulfill({ json: result });
  });
  const form = await open(page, true),
    word = form.getByRole("textbox", { name: "Word", exact: true });
  try {
    await word.fill("cily");
    await intent(form, true);
    await expect.poll(() => posts).toBe(1);
    await word.fill("other");
    await word.fill("cily");
    release();
    await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(0);
    await page
      .getByRole("button", { name: "Image or PDF", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Add manually", exact: true })
      .click();
    await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(0);
    await intent(form, true);
    await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(2);
    expect(posts).toBe(1);
    expect(gets).toBeGreaterThanOrEqual(2);
  } finally {
    release();
  }
  await page.keyboard.press("Escape");
});
test("held Enter never auto-Uses arriving choices; a fresh choice press and coordinate doubleclick keep Save deliberate", async ({
  page,
  request,
}) => {
  const s = await setup(page, request);
  let posts = 0,
    saves = 0;
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    await r.fulfill({ json: view(s, r.request().postDataJSON()) });
  });
  await page.route("**/api/save", async (r) => {
    saves++;
    await r.continue();
  });
  const form = await open(page, true),
    word = form.getByRole("textbox", { name: "Word", exact: true }),
    meaning = form.getByRole("textbox", {
      name: "Translation",
      exact: true,
    });
  await word.fill("cily");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(meaning).toBeFocused();
  await page.keyboard.down("Enter");
  await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(2);
  await expect(meaning).toBeFocused();
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await expect(meaning).toHaveValue("");
  expect(saves).toBe(0);
  await page.keyboard.up("Enter");
  await page.keyboard.press("Tab");
  await expect(
    form.getByRole("button", { name: /^Use / }).first(),
  ).toBeFocused();
  await page.keyboard.down("Enter");
  await expect(meaning).toHaveValue("lively");
  await page.keyboard.down("Enter");
  expect(saves).toBe(0);
  await page.keyboard.up("Enter");
  await meaning.fill("");
  await word.fill("cily2");
  await intent(form, true);
  const choice = form.getByRole("button", { name: /^Use / }).first();
  await expect(choice).toBeVisible();
  const box = (await choice.boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2, {
    delay: 60,
  });
  await expect(meaning).toHaveValue("lively");
  expect(posts).toBe(2);
  expect(saves).toBe(0);
  await page.keyboard.press("Escape");
});
test("same-language empty results are terminal, unknown lookup never auto-resends and missing key leaves ordinary manual Save usable", async ({
  page,
  request,
}) => {
  await request.post("/api/preferences", {
    headers,
    data: { learning: "English", native: "English" },
  });
  const s = await setup(page, request);
  let posts = 0;
  const results = new Map<string, any>();
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    const b = r.request().postDataJSON();
    const value =
      b.term === "unknown"
        ? { ...view(s, b), state: "unknown", result: null }
        : view(s, b, { suggestions: [], note: "hidden note" });
    results.set(b.requestId, value);
    if (b.term === "unknown") await r.abort();
    else await r.fulfill({ json: value });
  });
  await page.route("**/api/manual-meaning?*", (r) =>
    r.fulfill({
      json:
        results.get(
          new URL(r.request().url()).searchParams.get("requestId")!,
        ) ?? null,
    }),
  );
  const form = await open(page),
    word = form.getByRole("textbox", { name: "Word", exact: true });
  await word.fill("bank");
  await intent(form);
  await expect(
    form.getByText("No suggestions. Enter the meaning yourself.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(posts).toBe(1);
  await expect(form.getByText("hidden note")).toHaveCount(0);
  await expect(
    form.getByRole("button", { name: /Read|Clear|Suggest/ }),
  ).toHaveCount(0);
  await page.reload();
  await nav(page, "Words").click();
  await openImport(page);
  await word.fill("bank");
  await intent(form);
  await expect(
    form.getByText("No suggestions. Enter the meaning yourself.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(posts).toBe(1);
  await word.fill("unknown");
  await intent(form);
  await expect(form.locator(".manual-meaning .error")).toBeVisible();
  await form
    .getByRole("button", { name: "Read saved suggestions", exact: true })
    .click();
  await expect(
    form.getByText("Lookup unconfirmed; no automatic resend.", { exact: true }),
  ).toBeVisible();
  await word.click();
  await intent(form);
  await page.waitForTimeout(1100);
  expect(posts).toBe(2);
  await expect(
    form.getByRole("button", { name: "Retry same lookup", exact: true }),
  ).toHaveCount(0);
  await page.unroute("**/api/state");
  await setup(page, request, false);
  await page.reload();
  await nav(page, "Words").click();
  await openImport(page);
  await word.fill("free typing");
  await intent(form);
  await page.waitForTimeout(1100);
  expect(posts).toBe(2);
  await form
    .getByRole("textbox", { name: "Meaning", exact: true })
    .fill("My own definition.");
  await expect(
    form.getByRole("button", { name: "Save word", exact: true }),
  ).toBeEnabled();
});
function speechMock() {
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
}
test("dictation/finish alone is free; fresh Meaning focus allows lookup, while speech/profile changes reject late result adoption", async ({
  page,
  request,
}) => {
  await page.addInitScript(speechMock);
  await request.post("/api/profile-create", {
    headers,
    data: { learning: "Czech", native: "German", activate: false },
  });
  const s = await setup(page, request);
  let posts = 0;
  const releases: (() => void)[] = [],
    gates = Array.from(
      { length: 2 },
      () => new Promise<void>((r) => releases.push(r)),
    );
  const results = new Map<string, any>();
  await page.route("**/api/manual-meaning", async (r) => {
    const index = posts++,
      b = r.request().postDataJSON();
    results.set(b.requestId, {
      ...view(s, b),
      state: "dispatched",
      result: null,
    });
    await gates[index];
    results.set(b.requestId, view(s, b));
    await r.fulfill({ json: results.get(b.requestId) });
  });
  await page.route("**/api/manual-meaning?*", (r) =>
    r.fulfill({
      json:
        results.get(
          new URL(r.request().url()).searchParams.get("requestId")!,
        ) ?? null,
    }),
  );
  const form = await open(page),
    word = form.getByRole("textbox", { name: "Word", exact: true });
  try {
    await form
      .getByRole("button", { name: "Dictate word", exact: true })
      .click();
    // Focusing while speech is active must not create intent that resurfaces on end.
    await intent(form);
    await page.evaluate(() => {
      const r = (window as any).pendingMeaningSpeech;
      r.onresult({
        results: { length: 1, 0: { isFinal: true, 0: { transcript: "cily" } } },
      });
      r.onend();
    });
    await expect(word).toHaveValue("cily");
    await page.waitForTimeout(1100);
    expect(posts).toBe(0);
    await word.click();
    await intent(form);
    await expect.poll(() => posts).toBe(1);
    await form
      .getByRole("button", { name: "Dictate word", exact: true })
      .click();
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
    await page.waitForTimeout(1100);
    expect(posts).toBe(1);
    await word.click();
    await intent(form);
    await expect.poll(() => posts).toBe(2);
    await page
      .getByRole("button", { name: "Czech · meanings in German", exact: true })
      .click();
    releases[1]();
    await expect(word).toHaveValue("");
    await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(0);
    expect(posts).toBe(2);
  } finally {
    releases.forEach((r) => r());
  }
});
test("Use plus same-turn explicit submit reads current candidate atomically; real fresh Save remains validated by the separate flow", async ({
  page,
  request,
}, testInfo) => {
  const s = await setup(page, request);
  let saved: any = null;
  await page.route("**/api/manual-meaning", (r) =>
    r.fulfill({ json: view(s, r.request().postDataJSON()) }),
  );
  await page.route("**/api/save", async (r) => {
    saved = r.request().postDataJSON();
    await r.continue();
  });
  const form = await open(page, true);
  await form.getByRole("textbox", { name: "Word", exact: true }).fill("cily");
  await intent(form, true);
  await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(2);
  const native = await form.evaluate((el) => {
    const node = el.querySelector<HTMLFormElement>("form")!,
      invalid: string[] = [];
    node.addEventListener(
      "invalid",
      (e) =>
        invalid.push(
          (e.target as HTMLInputElement).labels?.[0]?.textContent?.trim() ??
            "input",
        ),
      true,
    );
    el.querySelector<HTMLButtonElement>("button.meaning-choice")!.click();
    const valid = node.checkValidity();
    node.requestSubmit();
    node.dispatchEvent(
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

test("explicit Read/Retry recover focus only after commit, preserve exact payload and never turn failed automatic lookup into a hidden resend", async ({
  page,
  request,
}) => {
  const s = await setup(page, request);
  let gets = 0,
    readOK = false,
    release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  let holdNavigation = false,
    releaseNavigation!: () => void;
  const navigationGate = new Promise<void>((r) => {
    releaseNavigation = r;
  });
  const bodies: string[] = [];
  await page.route("**/api/manual-meaning?*", async (r) => {
    gets++;
    if (holdNavigation) await navigationGate;
    if (gets === 1 || readOK) await r.fulfill({ json: null });
    else {
      await gate;
      await r.fulfill({ status: 503, json: { error: "unavailable" } });
    }
  });
  await page.route("**/api/manual-meaning", async (r) => {
    bodies.push(r.request().postData()!);
    await r.fulfill({ status: 503, json: { error: "unavailable" } });
  });
  const form = await open(page, true),
    word = form.getByRole("textbox", { name: "Word", exact: true }),
    meaning = form.getByRole("textbox", {
      name: "Translation",
      exact: true,
    });
  try {
    await word.fill("recovery");
    await intent(form, true);
    await expect.poll(() => bodies.length).toBe(1);
    await expect(form.locator(".manual-meaning .error")).toBeVisible();
    await page.keyboard.press("Tab");
    const read = form.getByRole("button", {
      name: "Read saved suggestions",
      exact: true,
    });
    await expect(read).toBeFocused();
    await page.keyboard.down("Enter");
    await expect(read).toBeDisabled();
    release();
    await expect(read).toBeFocused();
    await expect(read).toBeEnabled();
    const count = gets;
    await page.keyboard.down("Enter");
    expect(gets).toBe(count);
    expect(bodies).toHaveLength(1);
    await page.keyboard.up("Enter");
    readOK = true;
    await page.keyboard.down("Enter");
    const retry = form.getByRole("button", {
      name: "Retry same lookup",
      exact: true,
    });
    await expect(retry).toBeFocused();
    await page.keyboard.up("Enter");
    await page.keyboard.down("Enter");
    await expect(read).toBeFocused();
    await page.keyboard.down("Enter");
    expect(bodies).toHaveLength(2);
    await page.keyboard.up("Enter");
    expect(bodies[1]).toBe(bodies[0]);
    await meaning.click();
    await page.waitForTimeout(1100);
    expect(bodies).toHaveLength(2);
    // An initiated read that finishes after navigation must not steal the new page's focus.
    holdNavigation = true;
    await read.click();
    await expect(read).toBeDisabled();
    await page.keyboard.press("Escape");
    await nav(page, "Words").click();
    const search = page.getByRole("button", {
      name: "Create set",
      exact: true,
    });
    await search.focus();
    const finished = page.waitForResponse((r) =>
      r.url().includes("/api/manual-meaning?"),
    );
    releaseNavigation();
    await (await finished).finished();
    await expect(search).toBeFocused();
  } finally {
    release();
    releaseNavigation();
  }
});
test("observed unknown/succeeded owners remain durably read-only after GET-null, fresh focus and reopen; no-pointer errors show no dead recovery actions", async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const s = await setup(page, request);
  const successId = await automaticMeaningId(s.profile.id, "observed-success");
  let successSeen = false;
  let posts = 0,
    reads = 0;
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    await r.fulfill({ json: view(s, r.request().postDataJSON()) });
  });
  await page.route("**/api/manual-meaning?*", async (r) => {
    reads++;
    const id = new URL(r.request().url()).searchParams.get("requestId");
    if (id === successId && !successSeen) {
      successSeen = true;
      await r.fulfill({
        json: view(
          s,
          { requestId: id, term: "observed-success" },
          { suggestions: [], note: "" },
        ),
      });
      return;
    }
    await r.fulfill({
      json:
        reads === 1
          ? {
              ...view(s, { requestId: id, term: "observed" }),
              state: "unknown",
              result: null,
            }
          : null,
    });
  });
  const form = await open(page, true),
    word = form.getByRole("textbox", { name: "Word", exact: true });
  await word.fill("observed");
  await expect(
    form.getByText("Lookup unconfirmed; no automatic resend.", { exact: true }),
  ).toBeVisible();
  const flag = await page.evaluate(() =>
    JSON.parse(
      localStorage.getItem(
        Object.keys(localStorage).find((k) => k.includes("manual-meaning:v2"))!,
      )!,
    ),
  );
  expect(flag).toMatchObject({
    attempted: true,
    blocked: true,
    readOnly: true,
  });
  await intent(form, true);
  await expect.poll(() => reads).toBe(2);
  expect(posts).toBe(0);
  await expect(
    form.getByRole("button", { name: "Retry same lookup", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Image or PDF", exact: true }).click();
  await page.getByRole("button", { name: "Add manually", exact: true }).click();
  await intent(form, true);
  await expect.poll(() => reads).toBe(3);
  expect(posts).toBe(0);
  await word.fill("observed-success");
  await expect(
    form.getByText("No suggestions. Enter the meaning yourself.", {
      exact: true,
    }),
  ).toBeVisible();
  await intent(form, true);
  await expect(
    form.getByRole("button", { name: "Read saved suggestions", exact: true }),
  ).toBeVisible();
  await expect(
    form.getByRole("button", { name: "Retry same lookup", exact: true }),
  ).toHaveCount(0);
  expect(posts).toBe(0);
  for (const failure of ["crypto", "legacy", "storage"]) {
    const context = await browser.newContext({ baseURL });
    const isolated = await context.newPage();
    let calls = 0;
    try {
      await setup(isolated, request);
      await isolated.addInitScript(
        ({ failure, profile }) => {
          if (failure === "crypto")
            Object.defineProperty(crypto, "subtle", { value: undefined });
          if (failure === "legacy")
            localStorage.setItem(
              `wordgrove-manual-meaning:profile:${profile}:term:broken`,
              "{",
            );
          if (failure === "storage") {
            const original = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
              if (k.includes("wordgrove-manual-meaning"))
                throw new Error("denied");
              original.call(this, k, v);
            };
          }
        },
        { failure, profile: s.profile.id },
      );
      await isolated.route("**/api/manual-meaning**", async (r) => {
        calls++;
        await r.fulfill({ json: null });
      });
      const f = await open(isolated, true);
      await f
        .getByRole("textbox", { name: "Word", exact: true })
        .fill("broken");
      await intent(f, true);
      await expect(f.locator(".manual-meaning .error")).toBeVisible();
      await expect(
        f.getByRole("button", {
          name: /Read saved suggestions|Retry same lookup/,
        }),
      ).toHaveCount(0);
      expect(calls).toBe(0);
      await f
        .getByRole("textbox", { name: "Translation", exact: true })
        .fill("typed fallback");
      await expect(
        f.getByRole("button", { name: "Save word", exact: true }),
      ).toBeEnabled();
    } finally {
      await context.close();
    }
  }
});
test("restoring a hundred rows, IME and setting changes never arm paid lookup; fresh restored Meaning focus does and off cancels pending intent", async ({
  page,
  request,
}) => {
  const s = await setup(page, request);
  const created = await request.post("/api/vocabulary-set-mutate", {
    headers,
    data: {
      operation: "create",
      title: `Restored ${crypto.randomUUID()}`,
      requestId: crypto.randomUUID(),
    },
  });
  const set = (await created.json()).current;
  await page.addInitScript(
    ({ profile, setId }) => {
      sessionStorage.setItem(
        `wordgrove-set-draft:${profile}:${setId}`,
        JSON.stringify(
          Array.from({ length: 100 }, (_, i) => ({
            rowId: crypto.randomUUID(),
            term: `restored${i}`,
            translation: "",
            example: "",
            part: "word",
          })),
        ),
      );
    },
    { profile: s.profile.id, setId: set.id },
  );
  let posts = 0,
    gets = 0;
  await page.route("**/api/manual-meaning?*", async (r) => {
    gets++;
    await r.fulfill({ json: null });
  });
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    await r.fulfill({ json: view(s, r.request().postDataJSON()) });
  });
  await page.goto("/");
  await nav(page, "Words").click();
  await page
    .getByRole("button", { name: `Open ${set.title}`, exact: true })
    .click();
  await expect(page.locator(".set-editor-row")).toHaveCount(100);
  await page.waitForTimeout(1100);
  expect(posts).toBe(0);
  expect(gets).toBe(0);
  const first = page.locator(".set-editor-row").first(),
    m = first.getByRole("textbox", { name: "Translation", exact: true });
  await m.click();
  await m.dispatchEvent("compositionstart");
  await page.waitForTimeout(1100);
  expect(posts).toBe(0);
  await m.dispatchEvent("compositionend");
  await page.waitForTimeout(1100);
  expect(posts).toBe(0);
  await first.getByRole("textbox", { name: "Word", exact: true }).click();
  await m.click();
  await page.evaluate(() => {
    localStorage.setItem("wordgrove-automatic-meanings", "off");
    window.dispatchEvent(new Event("wordgrove-automatic-meanings-changed"));
  });
  await page.waitForTimeout(1100);
  expect(posts).toBe(0);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const toggle = page.getByRole("checkbox", {
    name: "Suggest meanings automatically",
    exact: true,
  });
  await expect(toggle).not.toBeChecked();
  await expect(
    page.getByText(
      /Focusing an empty field can send its word to OpenAI. New lookups incur API charges./,
    ),
  ).toHaveCount(1);
  await toggle.check();
  await page.waitForTimeout(1100);
  expect(posts).toBe(0);
  await nav(page, "Words").click();
  await page
    .getByRole("button", { name: `Open ${set.title}`, exact: true })
    .click();
  await expect(page.locator(".set-editor-row")).toHaveCount(100);
  await page.waitForTimeout(1100);
  expect(posts).toBe(0);
  await page
    .locator(".set-editor-row")
    .first()
    .getByRole("textbox", { name: "Translation", exact: true })
    .click();
  await expect.poll(() => posts).toBe(1);
});

test("two tabs reuse one deterministic request and observed in-flight owner; GET-only revisit shares choices with no additional paid attempt", async ({
  page,
  context,
  request,
}) => {
  const s = await setup(page, request);
  let posts = 0,
    result: any = null,
    release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const attach = async (target: Page) => {
    await setup(target, request);
    await target.route("**/api/manual-meaning?*", (r) =>
      r.fulfill({ json: result }),
    );
    await target.route("**/api/manual-meaning", async (r) => {
      posts++;
      const b = r.request().postDataJSON();
      expect(b.requestId).toBe(await automaticMeaningId(s.profile.id, b.term));
      result = { ...view(s, b), state: "dispatched", result: null };
      await gate;
      result = view(s, b);
      await r.fulfill({ json: result });
    });
  };
  await attach(page);
  const first = await open(page, true);
  await first
    .getByRole("textbox", { name: "Word", exact: true })
    .fill("shared");
  await intent(first, true);
  await expect.poll(() => posts).toBe(1);
  const other = await context.newPage();
  try {
    await attach(other);
    const second = await open(other, true);
    await second
      .getByRole("textbox", { name: "Word", exact: true })
      .fill("shared");
    await intent(second, true);
    await expect(
      second.getByText("Lookup unconfirmed; no automatic resend.", {
        exact: true,
      }),
    ).toBeVisible();
    expect(posts).toBe(1);
    release();
    await expect(first.getByRole("button", { name: /^Use / })).toHaveCount(2);
    await second.getByRole("textbox", { name: "Word", exact: true }).click();
    await intent(second, true);
    await expect(second.getByRole("button", { name: /^Use / })).toHaveCount(2);
    expect(posts).toBe(1);
    await expect(
      second.getByRole("textbox", {
        name: "Translation",
        exact: true,
      }),
    ).toHaveValue("");
  } finally {
    release();
    await other.close();
  }
});

const verboseLegacyMeaning = "hello (informal greeting used among friends)";
async function seedLegacyPointer(
  page: Page,
  profile: string,
  term: string,
  requestId: string,
  cachedV2?: string,
) {
  await page.addInitScript(
    ({ profile, term, requestId, cachedV2, verbose }) => {
      localStorage.setItem(
        `wordgrove-manual-meaning:profile:${profile}:term:${encodeURIComponent(term)}`,
        JSON.stringify({ profileId: profile, term, requestId }),
      );
      if (cachedV2)
        localStorage.setItem(
          `wordgrove-manual-meaning:v2:profile:${profile}:term:${encodeURIComponent(term)}`,
          JSON.stringify({
            profileId: profile,
            term,
            requestId: cachedV2,
            attempted: true,
            blocked: true,
            readOnly: true,
          }),
        );
      (window as any).legacyTextSeen = [];
      const observe = () =>
        new MutationObserver(() => {
          if (document.body?.textContent?.includes(verbose))
            (window as any).legacyTextSeen.push(true);
        }).observe(document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      if (document.readyState === "loading")
        document.addEventListener("DOMContentLoaded", observe);
      else observe();
    },
    { profile, term, requestId, cachedV2, verbose: verboseLegacyMeaning },
  );
}
function legacyValue(
  s: any,
  requestId: string,
  term: string,
  state = "succeeded",
) {
  return {
    ...view(
      s,
      { requestId, term },
      {
        suggestions: [
          { term, meaning: verboseLegacyMeaning, hint: "old explanation" },
        ],
        note: "old paragraph",
      },
    ),
    contract: "manual-meaning-v1",
    state,
    ...(state !== "succeeded" ? { result: null } : {}),
  };
}
const shortV2 = {
  suggestions: [
    { term: "ahoj", meaning: "hello", hint: "" },
    { term: "ahoj", meaning: "hi", hint: "" },
    { term: "ahoj", meaning: "bye", hint: "" },
  ],
  note: "",
};
test("legacy successful pointer remains historical while Word pause reads the short v2 cache, with no verbose flash during a held read", async ({
  page,
  request,
}) => {
  const s = await setup(page, request),
    oldId = crypto.randomUUID(),
    v2 = await automaticMeaningId(s.profile.id, "ahoy");
  await seedLegacyPointer(page, s.profile.id, "ahoy", oldId, v2);
  const reads: string[] = [];
  let posts = 0,
    release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    await r.abort();
  });
  await page.route("**/api/manual-meaning?*", async (r) => {
    const id = new URL(r.request().url()).searchParams.get("requestId")!;
    reads.push(id);
    if (id === oldId) await r.fulfill({ json: legacyValue(s, oldId, "ahoy") });
    else {
      expect(id).toBe(v2);
      await gate;
      await r.fulfill({
        json: view(s, { requestId: v2, term: "ahoy" }, shortV2),
      });
    }
  });
  const form = await open(page),
    word = form.getByRole("textbox", { name: "Word", exact: true });
  try {
    await word.fill("ahoy");
    await expect.poll(() => reads).toEqual([oldId, v2]);
    await expect(form.locator(".meaning-choice")).toHaveCount(0);
    await expect(
      form.getByText(verboseLegacyMeaning, { exact: true }),
    ).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).legacyTextSeen)).toEqual(
      [],
    );
    expect(posts).toBe(0);
    const old = await page.evaluate(
      ({ profile, term }) =>
        JSON.parse(
          localStorage.getItem(
            `wordgrove-manual-meaning:profile:${profile}:term:${term}`,
          )!,
        ),
      { profile: s.profile.id, term: "ahoy" },
    );
    expect(old).toMatchObject({
      requestId: oldId,
      attempted: true,
      blocked: true,
      readOnly: true,
    });
    release();
    await expect(form.locator(".meaning-choice")).toHaveText([
      "hello",
      "hi",
      "bye",
    ]);
    await expect(word).toBeFocused();
    await expect(
      form.getByRole("textbox", { name: "Translation", exact: true }),
    ).toHaveValue("");
    expect(await page.evaluate(() => (window as any).legacyTextSeen)).toEqual(
      [],
    );
    expect(posts).toBe(0);
  } finally {
    release();
  }
});
test("legacy success with no v2 cache stays quiet on Word pause; only fresh Meaning intent can create its one new v2 request", async ({
  page,
  request,
}) => {
  const s = await setup(page, request),
    oldId = crypto.randomUUID(),
    v2 = await automaticMeaningId(s.profile.id, "ahoy");
  await seedLegacyPointer(page, s.profile.id, "ahoy", oldId);
  const reads: string[] = [],
    posts: any[] = [];
  await page.route("**/api/manual-meaning?*", (r) => {
    const id = new URL(r.request().url()).searchParams.get("requestId")!;
    reads.push(id);
    return r.fulfill({
      json: id === oldId ? legacyValue(s, oldId, "ahoy") : null,
    });
  });
  await page.route("**/api/manual-meaning", (r) => {
    const b = r.request().postDataJSON();
    posts.push(b);
    return r.fulfill({ json: view(s, b, shortV2) });
  });
  const form = await open(page, true);
  await form.getByRole("textbox", { name: "Word", exact: true }).fill("ahoy");
  await expect.poll(() => reads).toEqual([oldId, v2]);
  await expect(form.getByText("Looking up…", { exact: true })).toHaveCount(0);
  await expect(form.locator(".meaning-choice")).toHaveCount(0);
  expect(posts).toHaveLength(0);
  await expect(
    form.getByText("No saved suggestions. Enter the meaning yourself.", {
      exact: true,
    }),
  ).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).legacyTextSeen)).toEqual([]);
  await intent(form, true);
  await expect(form.locator(".meaning-choice")).toHaveText([
    "hello",
    "hi",
    "bye",
  ]);
  expect(posts).toEqual([{ requestId: v2, term: "ahoy", consent: true }]);
  await expect(
    form.getByRole("textbox", { name: "Translation", exact: true }),
  ).toHaveValue("");
});
test("explicit Read of resolved legacy uncertainty chains only the free v2 cache; unresolved/null/reserved/failed/error legacy reads still block", async ({
  page,
  request,
}) => {
  const s = await setup(page, request),
    oldId = crypto.randomUUID(),
    v2 = await automaticMeaningId(s.profile.id, "ahoy");
  await seedLegacyPointer(page, s.profile.id, "ahoy", oldId, v2);
  let state = "unknown",
    posts = 0,
    release!: () => void;
  const reads: string[] = [],
    blocked = new Map<string, any>();
  const missingTerm = "legacy-no-cache",
    missingOldId = crypto.randomUUID(),
    missingV2 = await automaticMeaningId(s.profile.id, missingTerm);
  const gate = new Promise<void>((r) => {
    release = r;
  });
  await page.route("**/api/manual-meaning", async (r) => {
    posts++;
    await r.abort();
  });
  await page.route("**/api/manual-meaning?*", async (r) => {
    const id = new URL(r.request().url()).searchParams.get("requestId")!;
    reads.push(id);
    if (id === missingV2) {
      await r.fulfill({ json: null });
      return;
    }
    if (id === oldId)
      await r.fulfill({ json: legacyValue(s, oldId, "ahoy", state) });
    else if (blocked.has(id)) {
      const value = blocked.get(id);
      if (value === "error")
        await r.fulfill({ status: 503, json: { error: "unavailable" } });
      else await r.fulfill({ json: value });
    } else {
      expect(id).toBe(v2);
      await gate;
      await r.fulfill({
        json: view(s, { requestId: v2, term: "ahoy" }, shortV2),
      });
    }
  });
  const form = await open(page, true),
    word = form.getByRole("textbox", { name: "Word", exact: true });
  try {
    await word.fill("ahoy");
    const read = form.getByRole("button", {
      name: "Read saved suggestions",
      exact: true,
    });
    await expect(read).toBeEnabled();
    expect(reads).toEqual([oldId]);
    expect(posts).toBe(0);
    state = "succeeded";
    await read.click();
    await expect.poll(() => reads).toEqual([oldId, oldId, v2]);
    await expect(form.locator(".meaning-choice")).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).legacyTextSeen)).toEqual(
      [],
    );
    release();
    await expect(form.locator(".meaning-choice")).toHaveText([
      "hello",
      "hi",
      "bye",
    ]);
    expect(posts).toBe(0);
    expect(await page.evaluate(() => (window as any).legacyTextSeen)).toEqual(
      [],
    );
    for (const kind of ["null", "reserved", "unknown", "failed", "error"]) {
      const term = `blocked-${kind}`,
        id = crypto.randomUUID();
      blocked.set(
        id,
        kind === "error"
          ? "error"
          : kind === "null"
            ? null
            : legacyValue(s, id, term, kind),
      );
      await page.evaluate(
        ({ profile, term, id }) =>
          localStorage.setItem(
            `wordgrove-manual-meaning:profile:${profile}:term:${term}`,
            JSON.stringify({ requestId: id, term, profileId: profile }),
          ),
        { profile: s.profile.id, term, id },
      );
      const before = reads.length;
      await word.fill(term);
      await intent(form, true);
      await expect.poll(() => reads.slice(before)).toEqual([id]);
      await expect(read).toBeEnabled();
      expect(reads.slice(before)).toEqual([id]);
      expect(posts).toBe(0);
      await expect(form.locator(".meaning-choice")).toHaveCount(0);
    }
    blocked.set(
      missingOldId,
      legacyValue(s, missingOldId, missingTerm, "unknown"),
    );
    await page.evaluate(
      ({ profile, term, id }) =>
        localStorage.setItem(
          `wordgrove-manual-meaning:profile:${profile}:term:${term}`,
          JSON.stringify({ requestId: id, term, profileId: profile }),
        ),
      { profile: s.profile.id, term: missingTerm, id: missingOldId },
    );
    await word.fill(missingTerm);
    await expect.poll(() => reads.includes(missingOldId)).toBe(true);
    await expect(read).toBeEnabled();
    blocked.set(missingOldId, legacyValue(s, missingOldId, missingTerm));
    await read.click();
    const status = form.getByText(
      "No saved suggestions. Enter the meaning yourself.",
      { exact: true },
    );
    await expect(status).toBeFocused();
    await expect(
      form.getByRole("textbox", {
        name: "Translation",
        exact: true,
      }),
    ).toHaveValue("");
    await page.waitForTimeout(1100); // Status focus must not arm the empty Meaning field's 900ms lookup.
    expect(posts).toBe(0);
    expect(await page.evaluate(() => (window as any).legacyTextSeen)).toEqual(
      [],
    );
  } finally {
    release();
  }
});

for (const consumer of ["importer", "set row"] as const)
  test(`clearing chosen meaning in focused ${consumer} reopens cache without paid lookup`, async ({
    page,
    request,
  }) => {
    const s = await setup(page, request);
    let posts = 0,
      reads = 0,
      cached: any = null;
    const readIds: string[] = [];
    let readGate: Promise<void> | null = null;
    await page.route("**/api/manual-meaning?*", async (r) => {
      reads++;
      readIds.push(new URL(r.request().url()).searchParams.get("requestId")!);
      if (readGate) await readGate;
      return r.fulfill({ json: cached });
    });
    await page.route("**/api/manual-meaning", (r) => {
      posts++;
      const b = r.request().postDataJSON();
      cached = view(s, b, {
        suggestions: [
          { term: b.term, meaning: "lively", hint: "" },
          { term: b.term, meaning: "alert", hint: "" },
        ],
        note: "",
      });
      return r.fulfill({ json: cached });
    });
    let form: Locator;
    if (consumer === "importer") form = await open(page);
    else {
      await page.goto("/");
      await createSetUI(page);
      form = page.locator(".set-editor-row").first();
    }
    const word = form.getByRole("textbox", { name: "Word", exact: true });
    const meaning = form.getByRole("textbox", {
      name: "Translation",
      exact: true,
    });
    await word.fill("čilý");
    await meaning.focus();
    const choice = form.getByRole("button", {
      name: "Use čilý: lively",
      exact: true,
    });
    await choice.click();
    await expect(meaning).toBeFocused();
    await expect(meaning).toHaveValue("lively");
    expect(posts).toBe(1);
    const owner = cached.requestId;
    const before = reads;
    await meaning.fill("");
    await expect(meaning).toBeFocused();
    await expect(choice).toBeVisible();
    expect(reads).toBeGreaterThan(before);
    expect(posts).toBe(1);
    expect(readIds.every((id) => id === owner)).toBe(true);
    // An observed owner remains read-only even if a later cache read is missing.
    await choice.click();
    cached = null;
    async function clearAndFinishRead(requestId: string) {
      let release!: () => void;
      readGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const response = page.waitForResponse(
        (r) =>
          r.request().method() === "GET" &&
          r.url().includes("/api/manual-meaning?") &&
          new URL(r.url()).searchParams.get("requestId") === requestId,
      );
      await meaning.fill("");
      await expect(
        form.getByText("Looking up…", { exact: true }),
      ).toBeVisible();
      release();
      await (await response).finished();
      await expect(form.getByText("Looking up…", { exact: true })).toHaveCount(
        0,
      );
      readGate = null;
    }
    await clearAndFinishRead(owner);
    await expect(form.getByRole("button", { name: /^Use / })).toHaveCount(0);
    expect(posts).toBe(1);
    // Clearing a manually entered value on an unattempted word is also GET-only.
    await word.fill("new-cache-miss");
    await meaning.fill("manual");
    await expect(meaning).toBeFocused();
    await clearAndFinishRead(
      await automaticMeaningId(s.profile.id, "new-cache-miss"),
    );
    expect(posts).toBe(1);
  });
