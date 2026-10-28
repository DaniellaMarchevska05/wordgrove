import { openSentencePractice } from "./helpers/navigation";
import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
const origin = "http://127.0.0.1:3101",
  headers = { Origin: origin };
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", {
      name: name === "Tutor" ? "Talk" : name,
      exact: true,
    });
const chip = (page: Page, learning: string, native: string) =>
  page
    .getByRole("group", { name: "Learning profiles", exact: true })
    .getByRole("button", {
      name: `${learning} · meanings in ${native}`,
      exact: true,
    });
async function state(request: APIRequestContext) {
  return (await request.get("/api/state")).json();
}
async function add(page: Page, learning: string, native: string) {
  await page
    .getByRole("button", { name: "Add learning profile", exact: true })
    .click();
  const modal = page.getByRole("dialog", {
    name: "Add learning profile",
    exact: true,
  });
  await expect(
    modal.getByRole("combobox", { name: "Learning language", exact: true }),
  ).toHaveValue("");
  await expect(
    modal.getByRole("combobox", { name: "Meanings in", exact: true }),
  ).toHaveValue("");
  await modal
    .getByRole("combobox", { name: "Learning language", exact: true })
    .selectOption(learning);
  await modal
    .getByRole("combobox", { name: "Meanings in", exact: true })
    .selectOption(native);
  await modal
    .getByRole("button", { name: "Add and open profile", exact: true })
    .click();
  await expect(modal).not.toBeVisible();
  await expect(chip(page, learning, native)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
}
async function outfit(page: Page, name: string) {
  await nav(page, "Practice").click();
  await page
    .getByRole("button", { name: "Pippa’s wardrobe", exact: true })
    .click();
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.keyboard.press("Escape");
}

test("real Czech and English-meaning journeys keep words, SRS, outfits, lessons, conversation and drafts separate through one-tap switches", async ({
  page,
  request,
}) => {
  await request.post("/api/preferences", {
    headers,
    data: { learning: "English", native: "Ukrainian" },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await add(page, "Czech", "English");
  const cz = (await state(request)).profile;
  await request.post("/api/save", {
    headers: { ...headers, "X-Wordgrove-Profile": cz.id },
    data: {
      words: [
        {
          term: "strom",
          translation: "tree",
          example: "Vidím velký strom.",
          part: "noun",
        },
        {
          term: "zahrada",
          translation: "garden",
          example: "To je krásná zahrada.",
          part: "noun",
        },
      ],
      source: "manual",
      preferences: { learning: "Czech", native: "English" },
    },
  });
  await page.reload();
  await outfit(page, "Gingham scarf");
  await nav(page, "Tutor").click();
  await page.getByLabel("Message tutor").fill("Remember the red tram.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator(".message.assistant")).toHaveCount(1);
  await page.getByLabel("Message tutor").fill("Půjdu do parku.");
  await add(page, "English", "English");
  const en = (await state(request)).profile;
  await request.post("/api/save", {
    headers: { ...headers, "X-Wordgrove-Profile": en.id },
    data: {
      words: [
        {
          term: "resilient",
          translation: "Able to recover after difficulty.",
          example: "A resilient plant grows again.",
          part: "adjective",
        },
        {
          term: "nurture",
          translation: "To care for something so it can develop.",
          example: "We nurture our garden.",
          part: "verb",
        },
      ],
      source: "manual",
      preferences: { learning: "English", native: "English" },
    },
  });
  await page.reload();
  await outfit(page, "Linen bonnet");
  await nav(page, "Words").click();
  await page.getByRole("button", { name: "All words", exact: true }).click();
  await expect(page.locator(".word-card")).toHaveCount(2);
  await expect(page.locator(".word-grid")).not.toContainText("strom");
  await nav(page, "Tutor").click();
  await expect(page.getByLabel("Message tutor")).toHaveValue("");
  await page.getByLabel("Message tutor").fill("Remember the blue mug.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator(".message.assistant")).toHaveCount(1);
  await page.getByLabel("Message tutor").fill("My English draft.");
  const before = await state(request);
  let switches = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/profile-switch")) switches++;
  });
  await chip(page, "Czech", "English").click();
  await expect(page.getByLabel("Message tutor")).toHaveValue("Půjdu do parku.");
  await expect(page.locator(".message.user")).toHaveText(/red tram/);
  const c = await state(request);
  expect(c.conversations).toHaveLength(1);
  expect(c.companion.selected).toBe("neckerchief");
  const words = c.words.filter(
      (w: { learning: string; native: string }) =>
        w.learning === "Czech" && w.native === "English",
    ),
    preview = await (
      await request.post("/api/set-definitions", {
        headers: { ...headers, "X-Wordgrove-Profile": cz.id },
        data: { wordIds: words.map((w: { id: string }) => w.id) },
      })
    ).json();
  const defs = preview
    .map((d: { wordId: string; generation: number; revision: number }) => ({
      ...d,
      definition:
        words.find((w: { id: string }) => w.id === d.wordId).term === "strom"
          ? "Velká rostlina s kmenem a větvemi."
          : "Místo, kde pěstujeme květiny a zeleninu.",
    }))
    .map(
      ({
        wordId,
        generation,
        revision,
        definition,
      }: {
        wordId: string;
        generation: number;
        revision: number;
        definition: string;
      }) => ({ wordId, generation, revision, definition }),
    );
  let lesson = await (
    await request.post("/api/set-start", {
      headers: { ...headers, "X-Wordgrove-Profile": cz.id },
      data: {
        requestId: crypto.randomUUID(),
        mode: "free",
        wordIds: words.map((w: { id: string }) => w.id),
        manualDefinitions: defs,
      },
    })
  ).json();
  lesson = await (
    await request.post("/api/set-next", {
      headers: { ...headers, "X-Wordgrove-Profile": cz.id },
      data: { lessonId: lesson.id, stageId: lesson.stage.id },
    })
  ).json();
  await nav(page, "Practice").click();
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await page
    .getByRole("button", { name: "Resume this set", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Match the definitions", exact: true }),
  ).toBeVisible();
  await chip(page, "English", "English").click();
  await expect(
    page.getByRole("button", { name: "Start 2-word lesson", exact: true }),
  ).toBeVisible();
  expect((await state(request)).companion.selected).toBe("bonnet");
  await nav(page, "Tutor").click();
  await expect(page.getByLabel("Message tutor")).toHaveValue(
    "My English draft.",
  );
  await expect(page.locator(".message.user")).toHaveText(/blue mug/);
  await chip(page, "Czech", "English").click();
  await expect(page.getByLabel("Message tutor")).toHaveValue("Půjdu do parku.");
  expect(switches).toBe(3);
  expect((await state(request)).words).toEqual(before.words);
  expect(
    (
      await (
        await request.get(`/api/set-lesson?id=${lesson.id}`, {
          headers: { "X-Wordgrove-Profile": cz.id },
        })
      ).json()
    ).cursor,
  ).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  expect(
    (await page.locator(".silver-header").boundingBox())!.height,
  ).toBeLessThanOrEqual(112);
});

test("failed profile intents report actual active journey; unknown keyboard switch recovers with GET-only retry and focus", async ({
  page,
  request,
}) => {
  const a = await (
    await request.post("/api/profile-create", {
      headers,
      data: { learning: "English", native: "Ukrainian", activate: true },
    })
  ).json();
  await request.post("/api/profile-create", {
    headers,
    data: { learning: "Czech", native: "English" },
  });
  await page.goto("/");
  let posts = 0,
    lost = false,
    readFail = false;
  await page.route("**/api/profile-switch", async (route) => {
    posts++;
    if (!lost)
      return route.fulfill({ status: 503, json: { error: "Unavailable" } });
    expect((await route.fetch()).status()).toBe(200);
    readFail = true;
    await route.abort("failed");
  });
  await page.route("**/api/state", (route) =>
    readFail
      ? route.fulfill({ status: 503, json: { error: "Readback unavailable" } })
      : route.continue(),
  );
  const target = chip(page, "Czech", "English");
  for (let i = 0; i < 40; i++) {
    if (await target.evaluate((el) => document.activeElement === el)) break;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".silver-notice")).toContainText("was not opened");
  await expect(target).toBeFocused();
  expect((await state(request)).profile.id).toBe(a.id);
  lost = true;
  await page.keyboard.press("Enter");
  const retry = page.getByRole("button", {
    name: "Retry synchronization",
    exact: true,
  });
  await expect(retry).toBeFocused();
  expect(posts).toBe(2);
  readFail = false;
  await page.keyboard.press("Enter");
  await expect(target).toHaveAttribute("aria-pressed", "true");
  await expect(target).toBeFocused();
  await page.keyboard.press("Enter");
  expect(posts).toBe(2);
  await page.route("**/api/profile-create", (route) =>
    route.fulfill({ status: 503, json: { error: "Create unavailable" } }),
  );
  await page
    .getByRole("button", { name: "Add learning profile", exact: true })
    .click();
  const modal = page.getByRole("dialog", {
    name: "Add learning profile",
    exact: true,
  });
  await modal
    .getByRole("combobox", { name: "Learning language", exact: true })
    .selectOption("Czech");
  await modal
    .getByRole("combobox", { name: "Meanings in", exact: true })
    .selectOption("French");
  await modal
    .getByRole("button", { name: "Add and open profile", exact: true })
    .click();
  await expect(modal.getByRole("alert")).toContainText("was not opened");
  await expect(
    modal.getByRole("combobox", { name: "Learning language", exact: true }),
  ).toHaveValue("Czech");
  await expect(
    modal.getByRole("combobox", { name: "Meanings in", exact: true }),
  ).toHaveValue("French");
});

test("legacy pointers migrate only to their owner; delayed conversation creation cannot send under a new profile or overwrite its draft", async ({
  page,
  request,
}) => {
  const base = await state(request),
    a = {
      id: crypto.randomUUID(),
      learning: "English",
      native: "English",
      created: 1,
    },
    b = {
      id: crypto.randomUUID(),
      learning: "Czech",
      native: "English",
      created: 2,
    },
    old = crypto.randomUUID(),
    set = crypto.randomUUID();
  let active = b,
    creations = 0,
    turns = 0,
    release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.addInitScript(
    ({ old, set, b }) => {
      localStorage.setItem("wordgrove-conversation", old);
      sessionStorage.setItem("wordgrove-set-focus", set);
      localStorage.setItem(
        `wordgrove-tutor-draft:profile:${b}`,
        "Czech draft kept.",
      );
    },
    { old, set, b: b.id },
  );
  await page.route("**/api/state", (route) =>
    route.fulfill({
      json: {
        ...base,
        profiles: [a, b],
        profile: active,
        preferences: { learning: active.learning, native: active.native },
        conversations:
          active.id === a.id ? [{ id: old, mode: "demo", created: 1 }] : [],
      },
    }),
  );
  await page.route("**/api/profile-switch", (route) => {
    active = route.request().postDataJSON().id === a.id ? a : b;
    return route.fulfill({ json: active });
  });
  await page.route("**/api/vocabulary-sets", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/conversation?*", (route) =>
    route.fulfill({
      json: {
        messages: [
          { role: "assistant", content: "Only the English conversation." },
        ],
      },
    }),
  );
  await page.route("**/api/set-lesson?id=*", (route) =>
    route.fulfill(
      active.id === a.id
        ? { json: { pair: a, targets: [{ term: "resilient" }] } }
        : { status: 404, json: { error: "Wrong profile" } },
    ),
  );
  await page.route("**/api/new-conversation", async (route) => {
    creations++;
    await gate;
    await route.fulfill({ json: { id: crypto.randomUUID(), mode: "demo" } });
  });
  await page.route("**/api/tutor", (route) => {
    turns++;
    return route.fulfill({ json: { reply: "Must not send" } });
  });
  await page.goto("/");
  await nav(page, "Tutor").click();
  await expect(page.getByLabel("Message tutor")).toHaveValue(
    "Czech draft kept.",
  );
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeEnabled();
  expect(
    await page.evaluate(() => localStorage.getItem("wordgrove-conversation")),
  ).toBe(old);
  expect(
    await page.evaluate(() => sessionStorage.getItem("wordgrove-set-focus")),
  ).toBe(set);
  await chip(page, "English", "English").click();
  await expect(page.locator(".message.assistant")).toContainText(
    "Only the English",
  );
  await expect(page.locator(".tutor-context summary")).toContainText(
    "Vocabulary set:",
  );
  expect(
    await page.evaluate(
      (id) => localStorage.getItem(`wordgrove-conversation:profile:${id}`),
      a.id,
    ),
  ).toBe(old);
  expect(
    await page.evaluate(() => localStorage.getItem("wordgrove-conversation")),
  ).toBeNull();
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  await page.getByLabel("Message tutor").fill("Old English draft.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect.poll(() => creations).toBe(1);
  await chip(page, "Czech", "English").click();
  await expect(page.getByLabel("Message tutor")).toHaveValue(
    "Czech draft kept.",
  );
  const completed = page.waitForResponse((r) =>
    r.url().endsWith("/api/new-conversation"),
  );
  release();
  await completed;
  await expect(page.getByLabel("Message tutor")).toHaveValue(
    "Czech draft kept.",
  );
  expect(turns).toBe(0);
  expect(
    await page.evaluate(
      (id) => localStorage.getItem(`wordgrove-conversation:profile:${id}`),
      b.id,
    ),
  ).toBeNull();
});

test("monolingual review uses saved meanings; Czech recognition/playback uses cs-CZ with no wrong-language voice fallback", async ({
  page,
  request,
}) => {
  await request.post("/api/profile-create", {
    headers,
    data: { learning: "English", native: "English", activate: true },
  });
  await page.addInitScript(() => {
    Object.assign(window, {
      voiceCalls: 0,
      heardLanguage: "",
      spokenLanguage: "",
      hasCzechVoice: false,
    });
    class U {
      lang = "";
      voice: unknown;
      text: string;
      constructor(t: string) {
        this.text = t;
      }
    }
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: U });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () =>
          (window as unknown as { hasCzechVoice: boolean }).hasCzechVoice
            ? [{ lang: "cs-CZ", localService: true }]
            : [{ lang: "en-US", localService: true }],
        cancel() {},
        addEventListener() {},
        removeEventListener() {},
        speak(u: U) {
          Object.assign(window, {
            spokenLanguage: u.lang,
            voiceCalls:
              (window as unknown as { voiceCalls: number }).voiceCalls + 1,
          });
        },
      },
    });
    class R {
      lang = "";
      onresult: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        Object.assign(window, { heardLanguage: this.lang });
        setTimeout(() => {
          this.onresult?.({
            results: [[{ transcript: "Vidím krásný strom." }]],
          });
          this.onend?.();
        }, 10);
      }
      stop() {}
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", { value: R });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Start practice", exact: true })
    .click();
  await expect(page.locator(".practice-cue")).toContainText(
    "Recall the saved meaning",
  );
  const before = await state(request),
    term = (await page.locator(".practice-cue h2").innerText()).trim(),
    expected = before.words.find(
      (w: { term: string; learning: string; native: string }) =>
        w.term === term && w.learning === "English" && w.native === "English",
    ).translation;
  await page.getByLabel("Your meaning", { exact: true }).fill(expected);
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await expect(
    page.getByText("Correct · saved", { exact: true }),
  ).toBeVisible();
  await chip(page, "Czech", "English").click();
  await openSentencePractice(page);
  await page
    .getByRole("button", { name: "Hear an example", exact: true })
    .click();
  expect(
    await page.evaluate(
      () => (window as unknown as { voiceCalls: number }).voiceCalls,
    ),
  ).toBe(0);
  await expect(
    page.getByText(
      "No browser voice is available for this language. Read the example instead.",
      { exact: true },
    ),
  ).toBeVisible();
  await page.evaluate(() => {
    Object.assign(window, { hasCzechVoice: true });
  });
  await page
    .getByRole("button", { name: "Hear an example", exact: true })
    .click();
  expect(
    await page.evaluate(
      () => (window as unknown as { spokenLanguage: string }).spokenLanguage,
    ),
  ).toBe("cs-CZ");
  await page
    .getByRole("button", { name: "Use microphone", exact: true })
    .click();
  await expect(
    page.getByText("Browser transcript", { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { heardLanguage: string }).heardLanguage,
    ),
  ).toBe("cs-CZ");
});
