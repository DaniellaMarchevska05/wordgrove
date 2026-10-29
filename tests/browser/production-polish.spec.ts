import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
const base = "http://127.0.0.1:3101",
  headers = { Origin: base };
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name, exact: true });
async function setup(
  page: Page,
  request: APIRequestContext,
  configured: boolean,
  conversations: any[] = [],
) {
  await request.post("/api/demo", { headers, data: {} });
  const state = await (await request.get("/api/state")).json();
  await page.route("**/api/state", (route) =>
    route.fulfill({
      json: { ...state, liveConfigured: configured, conversations },
    }),
  );
  return state;
}
for (const configured of [true, false])
  test(`production polish fresh defaults configured=${configured} never dispatch on navigation or selection`, async ({
    page,
    request,
  }) => {
    await setup(page, request, configured);
    const paid: string[] = [];
    page.on("request", (r) => {
      if (
        r.method() === "POST" &&
        /\/(tutor|reply-voice|set-start|set-prepare|lesson-start|lesson-prepare|extract|manual-meaning)$/.test(
          new URL(r.url()).pathname,
        )
      )
        paid.push(r.url());
    });
    await page.route("**/api/set-lesson", (route) =>
      route.fulfill({ json: null }),
    );
    await page.goto("/");
    await nav(page, "Talk").click();
    await page
      .getByRole("button", { name: "Chat options and history" })
      .click();
    const mode = page.getByRole("combobox", { name: "Mode", exact: true });
    await expect(mode).toHaveValue(configured ? "live" : "demo");
    await expect(
      page.getByRole("option", { name: "Sample conversation", exact: true }),
    ).toHaveCount(1);
    if (configured) {
      await expect(page.locator(".tutor-paid-note")).toContainText(
        "OpenAI. API charges apply.",
      );
      await mode.selectOption("demo");
      await expect(page.locator(".tutor-paid-note")).toHaveCount(0);
    } else
      await expect(
        page.getByText(/AI conversation is unavailable/),
      ).toBeVisible();
    await nav(page, "Practice").click();
    await page
      .getByRole("navigation", { name: "Practice mode" })
      .getByRole("button", { name: "Lesson", exact: true })
      .click();
    await page.getByText("Options", { exact: true }).click();
    const content = page.getByRole("combobox", {
      name: "Content",
      exact: true,
    });
    await expect(content).toHaveValue(configured ? "live" : "free");
    if (configured) await content.selectOption("free");
    expect(paid).toEqual([]);
  });

test("production polish saved Sample survives configured default and history checks restore keyboard focus without sending", async ({
  page,
  request,
}) => {
  const id = "11111111-1111-4111-8111-111111111111",
    state = await setup(page, request, true, [
      { id, mode: "demo", created: 1 },
    ]);
  await page.addInitScript(
    ({ profile, id }) => {
      localStorage.setItem(`wordgrove-conversation:profile:${profile}`, id);
      localStorage.setItem(
        `wordgrove-tutor-draft:profile:${profile}`,
        "Keep my draft",
      );
    },
    { profile: state.profile.id, id },
  );
  let reads = 0,
    posts = 0;
  await page.route("**/api/conversation?*", (route) => {
    reads++;
    return route.fulfill(
      reads === 1
        ? { status: 503, json: { error: "Saved conversation unavailable" } }
        : {
            json: {
              messages: [
                { role: "assistant", content: "A saved sample reply." },
              ],
            },
          },
    );
  });
  await page.route("**/api/tutor", (route) => {
    posts++;
    return route.fulfill({ json: { reply: "A new sample reply." } });
  });
  await page.goto("/");
  await nav(page, "Talk").click();
  const field = page.getByLabel("Message tutor", { exact: true }),
    send = page.getByRole("button", { name: "Send message", exact: true });
  await expect(send).toBeDisabled();
  const check = page.getByRole("button", {
    name: "Check conversation",
    exact: true,
  });
  await expect(check).toBeVisible();
  await check.focus();
  await page.keyboard.down("Enter");
  await expect(field).toBeFocused();
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  expect(posts).toBe(0);
  await expect(field).toHaveValue("Keep my draft");
  await expect(
    page.getByText("English · Sample conversation", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Chat options and history" }).click();
  await expect(page.getByRole("option", { name: /Sample$/ })).toHaveCount(1);
  await expect(page.locator(".tutor-paid-note")).toHaveCount(0);
});

test("production polish failed history can deliberately choose named then General with no stale barrier", async ({
  page,
  request,
}) => {
  const id = "22222222-2222-4222-8222-222222222222",
    state = await setup(page, request, true, [
      { id, mode: "demo", created: 1 },
    ]),
    setId = "33333333-3333-4333-8333-333333333333";
  await page.addInitScript(
    ({ profile, id }) =>
      localStorage.setItem(`wordgrove-conversation:profile:${profile}`, id),
    { profile: state.profile.id, id },
  );
  await page.route("**/api/conversation?*", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Saved conversation unavailable" },
    }),
  );
  await page.route("**/api/vocabulary-sets", (route) =>
    route.fulfill({
      json: [{ id: setId, title: "My words", revision: 1, wordCount: 1 }],
    }),
  );
  await page.route("**/api/vocabulary-set?*", (route) =>
    route.fulfill({
      json: {
        id: setId,
        title: "My words",
        revision: 1,
        words: state.words.slice(0, 1),
      },
    }),
  );
  const creations: any[] = [],
    turns: any[] = [];
  await page.route("**/api/new-conversation", (route) => {
    creations.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: crypto.randomUUID(), mode: "live" } });
  });
  await page.route("**/api/tutor", (route) => {
    turns.push(route.request().postDataJSON());
    return route.fulfill({ json: { reply: "A new reply." } });
  });
  await page.goto("/");
  await nav(page, "Talk").click();
  await expect(
    page.getByRole("button", { name: "Check conversation", exact: true }),
  ).toBeVisible();
  const chooser = page.getByRole("combobox", {
    name: "Practise a set",
    exact: true,
  });
  await chooser.selectOption(setId);
  await expect(
    page.getByRole("button", { name: "Check conversation", exact: true }),
  ).toHaveCount(0);
  const field = page.getByLabel("Message tutor", { exact: true });
  await field.fill("Keep this new question.");
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeEnabled();
  await chooser.selectOption("");
  await expect(field).toHaveValue("Keep this new question.");
  expect(turns).toHaveLength(0);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  expect(creations).toEqual([{ mode: "live" }]);
  await expect.poll(() => turns.length).toBe(1);
  expect(turns[0].vocabularySetId).toBeUndefined();
});

test("production polish restored AI with no key stays AI and cached Play remains usable", async ({
  page,
  request,
}) => {
  const id = "44444444-4444-4444-8444-444444444444",
    message = "55555555-5555-4555-8555-555555555555",
    state = await setup(page, request, false, [
      { id, mode: "live", created: 1 },
    ]);
  await page.addInitScript(
    ({ profile, id }) =>
      localStorage.setItem(`wordgrove-conversation:profile:${profile}`, id),
    { profile: state.profile.id, id },
  );
  await page.route("**/api/conversation?*", (route) =>
    route.fulfill({
      json: {
        messages: [
          { id: message, role: "assistant", content: "A saved AI reply." },
        ],
      },
    }),
  );
  await page.route("**/api/reply-voice?*", (route) =>
    route.fulfill({ json: { state: "succeeded", available: true } }),
  );
  await page.goto("/");
  await nav(page, "Talk").click();
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Message tutor", { exact: true }).fill("Unsent draft");
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeDisabled();
  await expect(page.getByText(/AI conversation is unavailable/)).toBeVisible();
  await page.getByRole("button", { name: "Chat options and history" }).click();
  await expect(page.getByRole("option", { name: /AI$/ })).toHaveCount(1);
});

test("production polish explicit history check never reclaims focus after departure", async ({
  page,
  request,
}) => {
  const id = "66666666-6666-4666-8666-666666666666",
    state = await setup(page, request, true, [
      { id, mode: "demo", created: 1 },
    ]);
  await page.addInitScript(
    ({ profile, id }) =>
      localStorage.setItem(`wordgrove-conversation:profile:${profile}`, id),
    { profile: state.profile.id, id },
  );
  let reads = 0,
    release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/conversation?*", async (route) => {
    if (++reads === 1)
      return route.fulfill({ status: 503, json: { error: "Unavailable" } });
    await pending;
    return route.fulfill({ json: { messages: [] } });
  });
  await page.goto("/");
  await nav(page, "Talk").click();
  await page
    .getByRole("button", { name: "Check conversation", exact: true })
    .click();
  const field = page.getByLabel("Message tutor", { exact: true });
  const other = nav(page, "Practice");
  await other.focus();
  release();
  await expect(field).toBeEditable();
  await expect(other).toBeFocused();
  expect(reads).toBe(2);
});
