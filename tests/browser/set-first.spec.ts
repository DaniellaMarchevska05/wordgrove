import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { readFileSync } from "node:fs";
const origin = "http://127.0.0.1:3101";
async function fixture(request: APIRequestContext, n = 3) {
  await request.post("/api/preferences", {
    headers: { Origin: origin },
    data: { learning: "English", native: "Ukrainian" },
  });
  const state = await (await request.get("/api/state")).json();
  const headers = { Origin: origin, "X-Wordgrove-Profile": state.profile.id };
  const title = `Set ${crypto.randomUUID().slice(0, 8)}`;
  const created = await request.post("/api/vocabulary-set-mutate", {
    headers,
    data: { requestId: crypto.randomUUID(), operation: "create", title },
  });
  expect(created.ok()).toBeTruthy();
  const set = (await created.json()).current;
  const response = await request.post("/api/save", {
    headers,
    data: {
      requestId: crypto.randomUUID(),
      setId: set.id,
      setRevision: set.revision,
      preferences: state.preferences,
      source: "manual",
      words: Array.from({ length: n }, (_, i) => ({
        term: `term-${set.id.slice(0, 8)}-${i}`,
        translation: `значення ${i}`,
        example: "",
      })),
    },
  });
  expect(response.ok()).toBeTruthy();
  return {
    set: (await response.json()).current,
    headers,
    profile: state.profile.id,
  };
}
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name, exact: true });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("wordgrove-automatic-meanings", "off"),
  );
});
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: "wait" }));
for (const width of [320, 390])
  test(`set readiness, exact answer retry and no removed choices at ${width}`, async ({
    page,
    request,
  }) => {
    const { set } = await fixture(request, 2);
    await fixture(request, 4);
    await page.setViewportSize({ width, height: 844 });
    const starts: any[] = [],
      attempts: any[] = [];
    let drop = true;
    await page.route("**/api/practice", async (r) => {
      starts.push(r.request().postDataJSON());
      await r.continue();
    });
    await page.route("**/api/answer", async (r) => {
      attempts.push(r.request().postDataJSON());
      const response = await r.fetch();
      if (drop) {
        drop = false;
        await r.abort();
      } else await r.fulfill({ response });
    });
    await page.goto("/");
    await page
      .getByRole("combobox", { name: "Set", exact: true })
      .selectOption(set.id);
    await expect(
      page.getByRole("heading", {
        name: "Ready to review 2 words?",
        exact: true,
      }),
    ).toBeVisible();
    expect(starts).toHaveLength(0);
    await page
      .getByRole("button", { name: "Start practice", exact: true })
      .click();
    await page.getByLabel("Your translation", { exact: true }).fill("wrong");
    await page
      .getByRole("button", { name: "Check answer", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Retry answer", exact: true })
      .click();
    await expect(
      page.getByText("Not quite · saved", { exact: true }),
    ).toBeVisible();
    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toEqual(attempts[1]);
    expect(attempts[0].rating).toBe("Good");
    expect(starts[0]).toEqual({
      kind: "review",
      vocabularySetId: set.id,
      expectedRevision: set.revision,
    });
    await expect(page.locator("input[name=rating]")).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await nav(page, "Sets").click();
    await page
      .getByRole("button", { name: `Open ${set.title}`, exact: true })
      .click();
    await page.getByRole("button", { name: "Add words", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Saved words", exact: true }),
    ).toHaveCount(0);
    await expect(page.locator(".set-selection-details")).toHaveCount(0);
    await expect(page.getByText("Options", { exact: true })).toHaveCount(0);
  });

test("whole-set lesson payload, lost response readback, auto title and frozen context after deletion", async ({
  page,
  request,
}) => {
  const { set, headers } = await fixture(request, 2);
  const active = await (
    await request.get("/api/set-lesson", { headers })
  ).json();
  if (active)
    await request.post("/api/set-state", {
      headers,
      data: { lessonId: active.id, action: "abandon" },
    });
  let input: any,
    result: any,
    posts = 0;
  await page.route("**/api/set-start", async (r) => {
    posts++;
    input = r.request().postDataJSON();
    const response = await r.fetch();
    result = await response.json();
    await r.abort();
  });
  await page.goto("/");
  await page
    .getByRole("combobox", { name: "Set", exact: true })
    .selectOption(set.id);
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Set", exact: true }),
  ).toHaveValue(set.id);
  await expect(
    page.locator(".lesson-word-options,.lesson-name-options"),
  ).toHaveCount(0);
  await expect(page.getByText("Options", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Start lesson sends/)).toHaveCount(0);
  const fields = page.locator(".set-definitions input");
  await expect(fields).toHaveCount(2);
  for (const field of await fields.all())
    await field.fill("A useful thing for everyday situations.");
  await page
    .getByRole("button", { name: "Start 2-word lesson", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: set.title, exact: true }),
  ).toBeVisible();
  expect(posts).toBe(1);
  expect(input.contract).toBe("named-set-v1");
  expect(input.vocabularySetId).toBe(set.id);
  expect(input.wordIds).toBeUndefined();
  expect(input.name).toBeUndefined();
  expect(result.targets.map((w: any) => w.id)).toEqual(
    set.words.map((w: any) => w.id),
  );
  await request.post("/api/vocabulary-set-mutate", {
    headers,
    data: {
      requestId: crypto.randomUUID(),
      operation: "delete",
      setId: set.id,
      expectedRevision: set.revision,
    },
  });
  const saved = await (
    await request.get(`/api/set-lesson?id=${result.id}`, { headers })
  ).json();
  expect(saved.name).toBe(set.title);
  expect(saved.namedContext.vocabularySetId).toBe(set.id);
  expect(posts).toBe(1);
  await request.post("/api/set-state", {
    headers,
    data: { lessonId: result.id, action: "abandon" },
  });
});

test("confirmed creation/rename/deletion refresh readiness without choosing a replacement; stale remembered revision blocks", async ({
  page,
  request,
}) => {
  const { set, headers, profile } = await fixture(request);
  await page.addInitScript(
    ({ profile, set }) =>
      localStorage.setItem(
        `wordgrove-active-set:${profile}`,
        JSON.stringify({ id: set.id, revision: set.revision }),
      ),
    { profile, set },
  );
  await page.goto("/");
  await expect(
    page.getByRole("combobox", { name: "Set", exact: true }),
  ).toHaveValue(set.id);
  await nav(page, "Sets").click();
  await page
    .getByRole("button", { name: `Open ${set.title}`, exact: true })
    .click();
  await page.getByText("Edit set", { exact: true }).click();
  await page
    .getByRole("textbox", { name: "Set title", exact: true })
    .fill("Renamed readiness");
  await page.getByRole("button", { name: "Save title", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Renamed readiness" }),
  ).toBeVisible();
  await nav(page, "Practice").click();
  await expect(
    page.getByRole("combobox", { name: "Set", exact: true }),
  ).toHaveValue(set.id);
  await expect(
    page.getByRole("option", { name: "Renamed readiness", exact: true }),
  ).toHaveCount(1);
  await nav(page, "Sets").click();
  await page
    .getByRole("button", { name: "Open Renamed readiness", exact: true })
    .click();
  await page.getByText("Edit set", { exact: true }).click();
  await page
    .getByRole("button", { name: "Delete set · keep words", exact: true })
    .click();
  await nav(page, "Practice").click();
  await expect(
    page.getByRole("button", { name: "Start practice", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("combobox", { name: "Set", exact: true }),
  ).toHaveValue(set.id);
  const state = await (await request.get("/api/state")).json();
  expect(
    set.words.every((w: any) => state.words.some((v: any) => v.id === w.id)),
  ).toBe(true);
});

for (const locale of ["en", "uk", "es", "fr", "de", "pl", "cs"])
  test(`set-first chrome canonical selection and zero learning dispatch in ${locale}`, async ({
    page,
    request,
  }) => {
    const { set } = await fixture(request, 21);
    const t = JSON.parse(readFileSync(`lib/i18n/${locale}.json`, "utf8"));
    let starts = 0;
    page.on("request", (r) => {
      if (
        r.method() === "POST" &&
        /\/(practice|set-start|tutor|new-conversation|reply-voice|voice-call)$/.test(
          new URL(r.url()).pathname,
        )
      )
        starts++;
    });
    await page.addInitScript(
      (locale) =>
        localStorage.setItem("wordgrove-interface-language-v1", locale),
      locale,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page
      .getByRole("combobox", { name: t["setFirst.set"], exact: true })
      .selectOption(set.id);
    await page
      .getByRole("button", { name: t["legacyLesson.lesson"], exact: true })
      .click();
    await expect(
      page.getByText(t["setFirst.limit"], { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".set-select-list input")).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: t["lesson.startWordLesson"].replace("{length}", "21"),
        exact: true,
      }),
    ).toBeDisabled();
    await page
      .getByRole("navigation", { name: t["app.mainNavigation"], exact: true })
      .getByRole("button", { name: t["nav.talk"], exact: true })
      .click();
    await expect(
      page.getByRole("option", {
        name: t["talk.generalConversation"],
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByLabel(t["talk.focusWordOptional"], { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: t["talk.sendMessage"], exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: t["call.start"], exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: t["talk.dictateMessage"], exact: true }),
    ).toHaveCount(0);
    expect(starts).toBe(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test("unbound history keeps cached audio/status reads but never enables voice generation, including alternate missing and reserved", async ({
  page,
  request,
}) => {
  const state = await (await request.get("/api/state")).json(),
    id = crypto.randomUUID(),
    messageId = crypto.randomUUID();
  let status = "succeeded",
    posts = 0,
    audioGets = 0;
  await page.addInitScript(
    ({ profile, id }) => {
      localStorage.setItem(`wordgrove-conversation:profile:${profile}`, id);
      (window as any).plays = [];
      const nativePlay = HTMLMediaElement.prototype.play;
      (window as any).mediaEvents = { playing: 0, ended: 0, error: 0 };
      HTMLMediaElement.prototype.play = function () {
        (window as any).plays.push(this);
        for (const event of ["playing", "ended", "error"])
          this.addEventListener(
            event,
            () => (window as any).mediaEvents[event]++,
          );
        return nativePlay.call(this);
      };
    },
    { profile: state.profile.id, id },
  );
  await page.route("**/api/state", async (r) => {
    const data = await (await r.fetch()).json();
    await r.fulfill({
      json: {
        ...data,
        liveConfigured: true,
        conversations: [{ id, mode: "live", created: Date.now() }],
      },
    });
  });
  await page.route("**/api/conversation?*", (r) =>
    r.fulfill({
      json: {
        messages: [
          {
            id: messageId,
            role: "assistant",
            content: "Saved historical reply.",
          },
        ],
        vocabularyContext: null,
      },
    }),
  );
  await page.route("**/api/reply-voice?*", (r) =>
    r.fulfill({
      json: {
        state:
          new URL(r.request().url()).searchParams.get("voice") === "cedar"
            ? "missing"
            : status,
        available:
          status === "succeeded" &&
          new URL(r.request().url()).searchParams.get("voice") !== "cedar",
      },
    }),
  );
  await page.route("**/api/reply-voice", async (r) => {
    posts++;
    await r.abort();
  });
  const pcmBytes = 24000 * 2 * 2;
  const wav = Buffer.alloc(44 + pcmBytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + pcmBytes, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24000, 24);
  wav.writeUInt32LE(48000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(pcmBytes, 40);
  for (let sample = 0; sample < pcmBytes / 2; sample++)
    wav.writeInt16LE(
      Math.round(500 * Math.sin((sample * 2 * Math.PI * 220) / 24000)),
      44 + sample * 2,
    );
  await page.route("**/api/reply-voice-audio?*", async (r) => {
    audioGets++;
    await r.fulfill({ contentType: "audio/wav", body: wav });
  });
  await page.goto("/");
  await nav(page, "Talk").click();
  await expect(
    page
      .getByRole("article", { name: "Pippa’s latest reply", exact: true })
      .getByText("Saved historical reply.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(/This earlier conversation is read-only/),
  ).toBeVisible();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(
    page.getByLabel("Continue a conversation", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".talk-stage")).toHaveAttribute(
    "data-state",
    "speaking",
  );
  await expect
    .poll(() => page.evaluate(() => (window as any).mediaEvents.ended))
    .toBe(1);
  expect(await page.evaluate(() => (window as any).mediaEvents)).toEqual({
    playing: 1,
    ended: 1,
    error: 0,
  });
  await expect(page.locator(".talk-stage")).not.toHaveAttribute(
    "data-state",
    "speaking",
  );
  await page.locator(".talk-ai-voice details summary").click();
  const voice = page.getByLabel("AI voice", { exact: true });
  await voice.selectOption("cedar");
  await expect(
    page.getByRole("button", { name: "Create voice", exact: true }),
  ).toHaveCount(0);
  status = "reserved";
  await voice.selectOption("marin");
  await expect(
    page.getByRole("button", { name: "Continue voice creation", exact: true }),
  ).toHaveCount(0);
  status = "unknown";
  await page.getByRole("button", { name: "Check status", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Check status", exact: true }),
  ).toBeEnabled();
  expect(posts).toBe(0);
  expect(audioGets).toBe(1);
  await expect(page.getByText(/Create voice sends this reply/)).toHaveCount(0);
});

test("authoritative pre-owner lesson rejection unlocks correction; GET-null uncertainty never does", async ({
  page,
  request,
}) => {
  const { set, headers } = await fixture(request, 1);
  const active = await (
    await request.get("/api/set-lesson", { headers })
  ).json();
  if (active)
    await request.post("/api/set-state", {
      headers,
      data: { lessonId: active.id, action: "abandon" },
    });
  await page.goto("/");
  await page
    .getByRole("combobox", { name: "Set", exact: true })
    .selectOption(set.id);
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  const field = page.locator(".set-definitions input");
  await expect(field).toHaveCount(1);
  await field.fill("A simple thing used in everyday life.");
  await request.post("/api/vocabulary-set-mutate", {
    headers,
    data: {
      requestId: crypto.randomUUID(),
      operation: "rename",
      setId: set.id,
      expectedRevision: set.revision,
      title: "Changed before start",
    },
  });
  const rejection = page.waitForResponse((r) =>
    r.url().endsWith("/api/set-start"),
  );
  await page
    .getByRole("button", { name: "Start 1-word lesson", exact: true })
    .click();
  const response = await rejection;
  expect(response.status()).toBe(409);
  expect((await response.json()).code).toBe("NAMED_LESSON_NOT_RESERVED");
  await expect(
    page.getByRole("combobox", { name: "Set", exact: true }),
  ).toBeEnabled();
  await expect(field).toBeEnabled();
  await expect(page.getByText(/No lesson was started/)).toBeVisible();
  await page
    .getByRole("combobox", { name: "Set", exact: true })
    .selectOption(set.id);
  await expect(field).toBeEnabled();
  await field.fill(set.words[0].term);
  const invalid = page.waitForResponse((r) =>
    r.url().endsWith("/api/set-start"),
  );
  await page
    .getByRole("button", { name: "Start 1-word lesson", exact: true })
    .click();
  expect((await (await invalid).json()).code).toBe("NAMED_LESSON_NOT_RESERVED");
  await expect(field).toBeEnabled();
  await field.fill("A small thing found around the home.");
  await page
    .getByRole("button", { name: "Start 1-word lesson", exact: true })
    .click();
  await expect(page.locator(".lesson-status")).toBeVisible();
  const saved = await (
    await request.get("/api/set-lesson", { headers })
  ).json();
  await request.post("/api/set-state", {
    headers,
    data: { lessonId: saved.id, action: "abandon" },
  });
});

test("pending request restores by exact ID and never adopts unrelated active lesson", async ({
  page,
  request,
}) => {
  const { set, headers, profile } = await fixture(request, 1);
  const defs = await (
    await request.post("/api/set-definitions", {
      headers,
      data: { vocabularySetId: set.id, expectedRevision: set.revision },
    })
  ).json();
  const existing = await request.post("/api/set-start", {
    headers,
    data: {
      contract: "named-set-v1",
      requestId: crypto.randomUUID(),
      mode: "free",
      vocabularySetId: set.id,
      expectedRevision: set.revision,
      manualDefinitions: defs.map((d: any) => ({
        wordId: d.wordId,
        generation: d.generation,
        revision: d.revision,
        definition: "A small ordinary object for daily use.",
      })),
    },
  });
  expect(existing.ok()).toBeTruthy();
  const owner = await existing.json();
  const pendingId = crypto.randomUUID();
  let posts = 0;
  await page.addInitScript(
    ({ profile, set, pendingId }) => {
      localStorage.setItem(
        `wordgrove-named-lesson-request:${profile}`,
        JSON.stringify({
          contract: "named-set-v1",
          requestId: pendingId,
          mode: "live",
          vocabularySetId: set.id,
          expectedRevision: set.revision,
          manualDefinitions: [],
        }),
      );
    },
    { profile, set, pendingId },
  );
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/set-start")) posts++;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Check status", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: set.title, exact: true }),
  ).toHaveCount(0);
  const read = page.waitForResponse((r) =>
    r.url().includes(`/api/set-lesson?requestId=${pendingId}`),
  );
  await page.getByRole("button", { name: "Check status", exact: true }).click();
  await (await read).finished();
  await expect(
    page.getByRole("combobox", { name: "Set", exact: true }),
  ).toBeDisabled();
  expect(posts).toBe(0);
  await request.post("/api/set-state", {
    headers,
    data: { lessonId: owner.id, action: "abandon" },
  });
});

test("unrelated receipt cannot cancel a held selected-set read or overwrite confirmed picker entries", async ({
  page,
  request,
}) => {
  const a = await fixture(request, 1),
    b = await fixture(request, 1);
  const staleList = await (
    await request.get("/api/vocabulary-sets", { headers: a.headers })
  ).json();
  const body = {
    requestId: crypto.randomUUID(),
    operation: "rename",
    setId: b.set.id,
    expectedRevision: b.set.revision,
    title: "Receipt B",
  };
  const result = await request.post("/api/vocabulary-set-mutate", {
    headers: b.headers,
    data: body,
  });
  expect(result.ok()).toBeTruthy();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let entered = false;
  await page.addInitScript(
    ({ a, body }) => {
      localStorage.setItem(
        `wordgrove-active-set:${a.profile}`,
        JSON.stringify({ id: a.set.id, revision: a.set.revision }),
      );
      sessionStorage.setItem(
        `wordgrove-set-pending:${a.profile}`,
        JSON.stringify({ route: "vocabulary-set-mutate", scope: "sets", body }),
      );
    },
    { a, body },
  );
  await page.route("**/api/vocabulary-sets", (r) =>
    r.fulfill({ json: staleList }),
  );
  await page.route(`**/api/vocabulary-set?id=${a.set.id}`, async (r) => {
    entered = true;
    await gate;
    await r.continue();
  });
  await page.goto("/");
  await expect.poll(() => entered).toBe(true);
  const receipt = page.waitForResponse((r) =>
    r.url().includes(`/api/vocabulary-mutation?requestId=${body.requestId}`),
  );
  await nav(page, "Sets").click();
  await (await receipt).finished();
  await expect
    .poll(() =>
      page.evaluate(
        (profile) => sessionStorage.getItem(`wordgrove-set-pending:${profile}`),
        a.profile,
      ),
    )
    .toBeNull();
  const snapshot = page.waitForResponse((r) =>
    r.url().includes(`/api/vocabulary-set?id=${a.set.id}`),
  );
  release();
  await (await snapshot).finished();
  await nav(page, "Practice").click();
  await expect(
    page.getByRole("combobox", { name: "Set", exact: true }),
  ).toHaveValue(a.set.id);
  await expect(
    page.getByRole("button", { name: "Start practice", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("option", { name: "Receipt B", exact: true }),
  ).toHaveCount(1);
});

test("lesson Talk handoff keeps original revision despite a different remembered set", async ({
  page,
  request,
}) => {
  const a = await fixture(request, 1),
    b = await fixture(request, 1);
  await request.post("/api/vocabulary-set-mutate", {
    headers: a.headers,
    data: {
      requestId: crypto.randomUUID(),
      operation: "rename",
      setId: a.set.id,
      expectedRevision: a.set.revision,
      title: "Changed context",
    },
  });
  let posts = 0;
  await page.addInitScript(
    ({ a, b }) => {
      localStorage.setItem(
        `wordgrove-active-set:${a.profile}`,
        JSON.stringify({ id: b.set.id, revision: b.set.revision }),
      );
      sessionStorage.setItem(
        `wordgrove-talk-set:profile:${a.profile}`,
        JSON.stringify({ id: a.set.id, revision: a.set.revision }),
      );
    },
    { a, b },
  );
  page.on("request", (r) => {
    if (
      r.method() === "POST" &&
      /\/(tutor|new-conversation)$/.test(new URL(r.url()).pathname)
    )
      posts++;
  });
  await page.goto("/");
  await nav(page, "Talk").click();
  await expect(
    page.getByText(
      "This set changed or is unavailable. Select a set again before starting.",
      { exact: true },
    ),
  ).toBeVisible();
  await page.getByLabel("Message tutor", { exact: true }).fill("Hello");
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeDisabled();
  expect(posts).toBe(0);
});

test("exact recovered completed owner releases pending start marker for a fresh set", async ({
  page,
  request,
}) => {
  const { set, profile } = await fixture(request, 1),
    requestId = crypto.randomUUID(),
    ownerId = crypto.randomUUID();
  const pending = {
    contract: "named-set-v1",
    requestId,
    mode: "live",
    vocabularySetId: set.id,
    expectedRevision: set.revision,
    manualDefinitions: [],
  };
  let reads = 0,
    posts = 0;
  await page.addInitScript(
    ({ profile, pending, set }) => {
      localStorage.setItem(
        `wordgrove-named-lesson-request:${profile}`,
        JSON.stringify(pending),
      );
      localStorage.setItem(
        `wordgrove-active-set:${profile}`,
        JSON.stringify({ id: set.id, revision: set.revision }),
      );
    },
    { profile, pending, set },
  );
  await page.route(`**/api/set-lesson?requestId=${requestId}`, (r) => {
    reads++;
    return r.fulfill({
      json: {
        id: ownerId,
        requestId,
        name: set.title,
        status: "complete",
        mode: "live",
        matchingContract: "definitions-v1",
        targets: set.words,
        cursor: 6,
        total: 6,
        stage: null,
        receipts: [],
        stale: false,
        preparation: "readback",
        namedContext: {
          vocabularySetId: set.id,
          expectedRevision: set.revision,
          title: set.title,
        },
      },
    });
  });
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/set-start")) posts++;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: set.title, exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        (profile) =>
          localStorage.getItem(`wordgrove-named-lesson-request:${profile}`),
        profile,
      ),
    )
    .toBeNull();
  await page
    .getByRole("button", { name: "Resume this set", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Choose another set", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Set", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Check status", exact: true }),
  ).toHaveCount(0);
  expect(reads).toBe(1);
  expect(posts).toBe(0);
});
