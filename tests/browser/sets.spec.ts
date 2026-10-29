import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import type { readSet } from "../../lib/set-store";
type View = ReturnType<typeof readSet>;
const origin = "http://127.0.0.1:3101",
  headers = { Origin: origin };
const samples = [
  ["intention", "намір", "My intention is to learn today.", "noun"],
  ["nurture", "плекати", "We nurture our garden every day.", "verb"],
  [
    "resilient",
    "стійкий",
    "The resilient tree survived the storm.",
    "adjective",
  ],
  ["wander", "блукати", "We wander through the old town.", "verb"],
  ["glimpse", "короткий погляд", "I caught a glimpse of the garden.", "noun"],
  ["flourish", "процвітати", "These plants flourish in spring.", "verb"],
  ["inhale", "вдихати", "I inhale slowly before speaking.", "verb"],
  ["exhale", "видихати", "We exhale after a deep breath.", "verb"],
  ["gently", "ніжно", "She gently opens the little book.", "adverb"],
  [
    "awareness",
    "усвідомлення",
    "Practice builds awareness of new words.",
    "noun",
  ],
];
const definitions: Record<string, string> = {
  intention: "A plan or purpose that someone means to carry out.",
  nurture:
    "To care for and encourage someone or something so it can grow or develop.",
  resilient:
    "Able to recover or become strong again after difficulty or damage.",
  wander: "To move from place to place without a fixed route or purpose.",
  glimpse: "A quick, brief look at someone or something.",
  flourish: "To grow or develop well and successfully.",
  inhale: "To draw air into the lungs.",
  exhale: "To send air out of the lungs.",
  gently: "In a soft and careful way, without force.",
  awareness:
    "Knowledge or understanding that something exists or is happening.",
};
async function definitionInputs(
  request: APIRequestContext,
  words: { id: string; term: string }[],
) {
  const preview = (await (
    await request.post("/api/set-definitions", {
      headers,
      data: { wordIds: words.map((w) => w.id) },
    })
  ).json()) as {
    wordId: string;
    generation: number;
    revision: number;
    definition?: string;
  }[];
  return preview
    .filter((d) => !d.definition)
    .map((d) => ({
      wordId: d.wordId,
      generation: d.generation,
      revision: d.revision,
      definition: definitions[words.find((w) => w.id === d.wordId)!.term],
    }));
}
async function fresh(request: APIRequestContext) {
  await request.post("/api/preferences", {
    headers,
    data: { learning: "English", native: "Ukrainian" },
  });
  const active = await (await request.get("/api/set-lesson")).json();
  if (active)
    await request.post("/api/set-state", {
      headers,
      data: { lessonId: active.id, action: "abandon" },
    });
  const state = await (await request.get("/api/state")).json();
  for (const w of state.words.filter(
    (w: { learning: string; native: string }) =>
      w.learning === "English" && w.native === "Ukrainian",
  ))
    await request.post("/api/delete", { headers, data: { id: w.id } });
  await request.post("/api/save", {
    headers,
    data: {
      words: samples.map(([term, translation, example, part]) => ({
        term,
        translation,
        example,
        part,
      })),
      source: "manual",
      preferences: { learning: "English", native: "Ukrainian" },
    },
  });
  return (await (await request.get("/api/state")).json()).words.filter(
    (w: { learning: string; native: string }) =>
      w.learning === "English" && w.native === "Ukrainian",
  ) as {
    id: string;
    term: string;
    translation: string;
    example: string;
    part: string;
  }[];
}
const current = async (request: APIRequestContext) =>
  (await (await request.get("/api/set-lesson")).json()) as View;
async function enter(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
}
async function start(page: Page) {
  await enter(page);
  await expect(page.locator(".set-definitions")).toBeVisible();
  await expect(
    page.getByText("Checking saved definitions…", { exact: true }),
  ).toBeHidden();
  for (const [term, definition] of Object.entries(definitions)) {
    const field = page.getByRole("textbox", {
      name: `${term} · English definition`,
      exact: true,
    });
    if (await field.count()) await field.fill(definition);
  }
  await page
    .getByRole("button", { name: "Start 10-word lesson", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your vocabulary set", exact: true }),
  ).toBeVisible();
}
const next = (page: Page) =>
  page.getByRole("button", { name: "Continue", exact: true });
async function pair(page: Page, view: View, index: number, wrong = false) {
  const item = view.stage!.items[index],
    target = view.targets.find((w) => w.id === item.wordId)!,
    meaning = view.stage!.choices.find((c) =>
      wrong
        ? c.label !== definitions[target.term]
        : c.label === definitions[target.term],
    )!;
  await page.locator(`.set-word[data-item-id="${item.id}"]`).click();
  await page.locator(`.set-meaning[data-choice-id="${meaning.id}"]`).click();
  await expect(
    page.locator(`.set-word[data-item-id="${item.id}"]`),
  ).toBeDisabled();
}
test("ten selected words stay together through overview/matching/gaps/classes/reading/discussion with partial reload and complete tutor handoff", async ({
  page,
  request,
}) => {
  const words = await fresh(request),
    before = await (await request.get("/api/state")).json(),
    errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await start(page);
  await expect(page.locator(".set-overview li")).toHaveCount(10);
  let view = await current(request);
  expect(view.targets.map((w) => w.id)).toEqual(words.map((w) => w.id));
  expect(view.cursor).toBe(0);
  await next(page).click();
  await expect(page.locator(".set-word")).toHaveCount(10);
  await expect(page.locator(".set-meaning")).toHaveCount(10);
  await expect(next(page)).toBeDisabled();
  view = await current(request);
  await pair(page, view, 8, true);
  await expect(page.locator(".set-match-message")).toContainText("Review");
  await pair(page, view, 2);
  await pair(page, view, 5);
  await expect(page.locator(".set-meaning.is-paired")).toHaveCount(3);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await page
    .getByRole("button", { name: "Resume this set", exact: true })
    .click();
  await expect(page.locator(".set-word:disabled")).toHaveCount(3);
  view = await current(request);
  for (let i = 0; i < 10; i++)
    if (![8, 2, 5].includes(i)) await pair(page, view, i);
  await expect(next(page)).toBeEnabled();
  await next(page).click();
  await expect(
    page.getByRole("heading", { name: "Complete the worksheet", exact: true }),
  ).toBeVisible();
  view = await current(request);
  expect(view.stage!.items.map((i) => i.wordId)).toEqual(
    words.map((w) => w.id),
  );
  await expect(page.locator(".set-worksheet>li")).toHaveCount(10);
  await expect(page.getByLabel("Word bank").locator("span")).toHaveCount(10);
  let checks = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/set-worksheet")) checks++;
  });
  for (const item of view.stage!.items) {
    const word = words.find((w) => w.id === item.wordId)!;
    await page
      .locator(`.set-worksheet>li[data-item-id="${item.id}"]`)
      .getByRole("textbox")
      .fill(word.term);
  }
  expect(checks).toBe(0);
  await page.reload();
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await page
    .getByRole("button", { name: "Resume this set", exact: true })
    .click();
  for (const item of view.stage!.items)
    await expect(page.locator(`#gap-${item.id}`)).toHaveValue(
      words.find((w) => w.id === item.wordId)!.term,
    );
  expect(checks).toBe(0);
  await page
    .getByRole("button", { name: "Check answers", exact: true })
    .click();
  await expect(
    page.getByText(
      "Worksheet checked. 10/10 correct. Your first answers are saved.",
    ),
  ).toBeVisible();
  expect(checks).toBe(1);
  await expect(page.locator(".set-worksheet input:disabled")).toHaveCount(10);
  await next(page).click();
  await expect(
    page.getByRole("heading", { name: "Sort the word classes", exact: true }),
  ).toBeVisible();
  view = await current(request);
  expect(view.stage!.items.map((i) => i.wordId)).toEqual(
    words.map((w) => w.id),
  );
  for (const item of view.stage!.items) {
    const word = words.find((w) => w.id === item.wordId)!,
      category =
        word.part === "adverb"
          ? "Adverb"
          : word.part === "adjective"
            ? "Adjective"
            : word.part === "verb"
              ? "Verb"
              : "Noun";
    const source = page
      .locator(".set-bank")
      .getByRole("button", { name: word.term, exact: true });
    await source.click();
    await page
      .locator(".set-class-board")
      .getByRole("button", { name: category, exact: true })
      .click();
    await expect(source).toBeDisabled();
  }
  await next(page).click();
  await expect(
    page.getByRole("heading", { name: "Read and listen", exact: true }),
  ).toBeVisible();
  for (const word of words)
    await expect(page.locator(".lesson-reading")).toContainText(word.term);
  await next(page).click();
  await expect(
    page.getByRole("heading", { name: "Make it a conversation", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".set-bank>span")).toHaveCount(10);
  await page
    .getByRole("textbox")
    .fill("I will use these words to describe my day.");
  await page.getByRole("button", { name: "Finish set", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Set complete", exact: true }),
  ).toBeVisible();
  const complete = (await (
    await request.get(`/api/set-lesson?id=${view.id}`)
  ).json()) as View;
  expect(complete.receipts.filter((r) => r.correct === false)).toHaveLength(1);
  expect(complete.receipts.filter((r) => r.wordId)).toHaveLength(30);
  const after = await (await request.get("/api/state")).json();
  expect(after.words).toEqual(before.words);
  expect(after.progress.xp).toBe(before.progress.xp);
  expect(after.usage).toEqual(before.usage);
  expect(after.companion.established).toBe(before.companion.established);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page
    .getByRole("button", { name: "Discuss this set with Tutor", exact: true })
    .click();
  await page.locator(".tutor-context summary").click();
  await expect(page.locator(".tutor-set-terms")).toBeVisible();
  for (const word of words)
    await expect(page.locator(".tutor-set-terms")).toContainText(word.term);
  await page.getByRole("textbox").fill("Help me discuss the whole set.");
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/tutor"));
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  expect((await sent).postDataJSON().setId).toBe(complete.id);
  await expect(page.locator(".message.assistant")).toContainText("Your set:");
  expect(errors).toEqual([]);
});
test("matching keyboard handoff completes two pairs via Tab/Enter, held Enter cannot submit another pair", async ({
  page,
  request,
}) => {
  await fresh(request);
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  await next(page).click();
  const view = await current(request);
  let posts = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/set-item")) posts++;
  });
  // The persistent header has a data-dependent number of journeys. Traverse one
  // measured tab cycle after the board settles; never jump focus programmatically.
  await expect(page.locator(".set-word").first()).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeEnabled();
  const tabbables = await page.evaluate(
    () =>
      [
        ...document.querySelectorAll<HTMLElement>(
          "button,a[href],input,select,textarea,[tabindex]",
        ),
      ].filter(
        (el) =>
          el.tabIndex >= 0 &&
          !el.matches(":disabled") &&
          el.getClientRects().length > 0,
      ).length,
  );
  const focusSequence: string[] = [];
  let reached = false;
  for (let i = 0; i < tabbables + 4; i++) {
    focusSequence.push(
      await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return el
          ? `${el.tagName}:${el.getAttribute("aria-label") || el.textContent?.trim().slice(0, 100) || el.id}`
          : "none";
      }),
    );
    if (
      await page
        .locator(".set-word")
        .first()
        .evaluate((el) => document.activeElement === el)
    ) {
      reached = true;
      break;
    }
    await page.keyboard.press("Tab");
  }
  await test.info().attach("matching-tab-sequence", {
    body: JSON.stringify(
      {
        profiles: await page.locator(".profile-button").count(),
        tabbables,
        focusSequence,
      },
      null,
      2,
    ),
    contentType: "application/json",
  });
  expect(reached, JSON.stringify(focusSequence)).toBe(true);
  await expect(page.locator(".set-word").first()).toBeFocused();
  for (let index = 0; index < 2; index++) {
    await page.keyboard.press("Enter");
    await expect(page.locator(".set-meaning").first()).toBeFocused();
    const expected =
        definitions[
          view.targets.find((w) => w.id === view.stage!.items[index].wordId)!
            .term
        ],
      choice = view.stage!.choices.findIndex((c) => c.label === expected);
    for (let tab = 0; tab < choice; tab++) await page.keyboard.press("Tab");
    await page.keyboard.down("Enter");
    await expect(page.locator(".set-word").nth(index + 1)).toBeFocused();
    await page.keyboard.down("Enter");
    expect(posts).toBe(index + 1);
    await expect(page.locator(".set-meaning").first()).toBeDisabled();
    await page.keyboard.up("Enter");
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
test("lost board receipt retries immutable pair once, restores Retry then unresolved-word keyboard focus", async ({
  page,
  request,
}) => {
  await fresh(request);
  await start(page);
  await next(page).click();
  const view = await current(request),
    payloads: unknown[] = [];
  let failRead = false;
  await page.route("**/api/set-item", async (route) => {
    payloads.push(route.request().postDataJSON());
    if (payloads.length === 1) {
      expect((await route.fetch()).status()).toBe(200);
      failRead = true;
      await route.abort("failed");
    } else await route.continue();
  });
  await page.route("**/api/set-lesson?*", async (route) => {
    if (failRead) {
      failRead = false;
      await route.fulfill({
        status: 503,
        json: { error: "Readback unavailable" },
      });
    } else await route.continue();
  });
  const item = view.stage!.items[0],
    choice = view.stage!.choices.find(
      (c) =>
        c.label ===
        definitions[view.targets.find((w) => w.id === item.wordId)!.term],
    )!;
  await page.locator(".set-word").first().click();
  await page.locator(`[data-choice-id="${choice.id}"]`).click();
  const retry = page.getByRole("button", {
    name: "Retry same answer",
    exact: true,
  });
  await expect(retry).toBeEnabled();
  await expect(retry).toBeFocused();
  await retry.press("Enter");
  await expect(page.locator(".set-word").nth(1)).toBeFocused();
  expect(payloads).toHaveLength(2);
  expect(payloads[0]).toEqual(payloads[1]);
  const saved = await current(request);
  expect(saved.receipts.filter((r) => r.itemId === item.id)).toHaveLength(1);
});
test("set API ordered fingerprint, concurrent receipts, strict authority and guarded stage advancement", async ({
  request,
}) => {
  const words = await fresh(request),
    ids = words.map((w) => w.id),
    requestId = crypto.randomUUID();
  const result = await request.post("/api/set-start", {
    headers,
    data: {
      requestId,
      mode: "free",
      wordIds: ids,
      manualDefinitions: await definitionInputs(request, words),
    },
  });
  expect(result.status()).toBe(200);
  let view = (await result.json()) as View;
  expect(
    (
      await request.post("/api/set-start", {
        headers,
        data: { requestId, mode: "free", wordIds: [...ids].reverse() },
      })
    ).status(),
  ).toBe(409);
  expect(
    (
      await request.post("/api/set-start", {
        headers,
        data: { requestId, mode: "free", wordIds: [ids[0], ids[0]] },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post("/api/set-start", {
        headers,
        data: { requestId: crypto.randomUUID(), mode: "free", wordIds: ids },
      })
    ).status(),
  ).toBe(409);
  view = await (
    await request.post("/api/set-next", {
      headers,
      data: { lessonId: view.id, stageId: view.stage!.id },
    })
  ).json();
  const stage = view.stage!,
    item = stage.items[0],
    choice = stage.choices.find(
      (c) =>
        c.label ===
        definitions[view.targets.find((w) => w.id === item.wordId)!.term],
    )!;
  const data = {
    lessonId: view.id,
    stageId: stage.id,
    itemId: item.id,
    answer: { kind: "choice", choiceId: choice.id },
  };
  expect(
    (
      await request.post("/api/set-next", {
        headers,
        data: { lessonId: view.id, stageId: stage.id },
      })
    ).status(),
  ).toBe(409);
  expect(
    (
      await request.post("/api/set-item", {
        headers,
        data: { ...data, correct: true },
      })
    ).status(),
  ).toBe(400);
  expect((await request.post("/api/set-item", { data })).status()).toBe(403);
  const replies = await Promise.all([
    request.post("/api/set-item", { headers, data }),
    request.post("/api/set-item", { headers, data }),
  ]);
  expect(replies.map((r) => r.status())).toEqual([200, 200]);
  const receipts = await Promise.all(replies.map((r) => r.json()));
  expect(receipts.filter((r) => r.duplicate)).toHaveLength(1);
  expect(
    (
      await request.post("/api/set-item", {
        headers,
        data: {
          ...data,
          answer: {
            kind: "choice",
            choiceId: stage.choices.find((c) => c.id !== choice.id)!.id,
          },
        },
      })
    ).status(),
  ).toBe(409);
  await request.post("/api/preferences", {
    headers,
    data: { learning: "Spanish", native: "French" },
  });
  expect(
    (await request.post("/api/set-item", { headers, data })).status(),
  ).toBe(404);
});

test("Tutor blocks paid setup while complete-set context is pending/failed; retry preserves draft and cleared context cannot reattach", async ({
  page,
  request,
}) => {
  await page.route("**/api/state", async (route) => {
    const state = await (await route.fetch()).json();
    await route.fulfill({ json: { ...state, liveConfigured: true } });
  });
  const words = await fresh(request),
    view = (await (
      await request.post("/api/set-start", {
        headers,
        data: {
          requestId: crypto.randomUUID(),
          mode: "free",
          wordIds: words.map((w) => w.id),
          manualDefinitions: await definitionInputs(request, words),
        },
      })
    ).json()) as View;
  await page.addInitScript(
    (id) => sessionStorage.setItem("wordgrove-set-focus", id),
    view.id,
  );
  let release!: () => void, lateRelease!: () => void;
  const initial = new Promise<void>((r) => {
      release = r;
    }),
    late = new Promise<void>((r) => {
      lateRelease = r;
    });
  let reads = 0,
    latePhase = false;
  await page.route("**/api/set-lesson?id=*", async (route) => {
    reads++;
    if (latePhase) {
      await late;
      await route.fulfill({ json: view });
    } else if (reads === 1) {
      await initial;
      await route.fulfill({
        status: 503,
        json: { error: "Temporary context error" },
      });
    } else await route.continue();
  });
  const creations: unknown[] = [],
    turns: Record<string, unknown>[] = [];
  await page.route("**/api/new-conversation", (route) => {
    creations.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: crypto.randomUUID(), mode: "live" } });
  });
  await page.route("**/api/tutor", (route) => {
    turns.push(route.request().postDataJSON());
    return route.fulfill({
      json: { reply: "Mocked reply with validated complete set." },
    });
  });
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Talk", exact: true })
    .click();
  await expect(
    page.getByText("Loading your complete vocabulary set…", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Chat options and history", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Mode", exact: true })
    .selectOption("live");
  const field = page.getByRole("textbox");
  await field.fill("Discuss every word in my set.");
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeDisabled();
  await field.press("Enter");
  expect(creations).toHaveLength(0);
  expect(turns).toHaveLength(0);
  release();
  await expect(
    page.getByRole("button", { name: "Retry context", exact: true }),
  ).toBeVisible();
  await expect(field).toHaveValue("Discuss every word in my set.");
  expect(
    await page.evaluate(() => sessionStorage.getItem("wordgrove-set-focus")),
  ).toBe(view.id);
  await field.press("Enter");
  expect(creations).toHaveLength(0);
  expect(turns).toHaveLength(0);
  await page
    .getByRole("button", { name: "Retry context", exact: true })
    .click();
  await expect(page.getByText(/Vocabulary set:/)).toBeVisible();
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator(".message.assistant")).toContainText(
    "Mocked reply with validated complete set.",
  );
  expect(creations).toHaveLength(1);
  expect(turns).toHaveLength(1);
  expect(turns[0].setId).toBe(view.id);
  expect(turns[0]).not.toHaveProperty("terms");
  latePhase = true;
  await page.reload();
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Talk", exact: true })
    .click();
  await expect(
    page.getByText("Loading your complete vocabulary set…", { exact: true }),
  ).toBeVisible();
  await page.getByRole("textbox").fill("Keep my general chat draft.");
  await page
    .getByRole("button", { name: "Use general chat instead", exact: true })
    .click();
  const returned = page.waitForResponse((r) =>
    r.url().includes("/api/set-lesson?id="),
  );
  lateRelease();
  await returned;
  await expect(page.getByText(/Vocabulary set:/)).toHaveCount(0);
  // Clearing an unvalidated legacy pointer dismisses it only for this profile;
  // it must remain available for its rightful owner until server validation.
  const profile = (await (await request.get("/api/state")).json()).profile;
  expect(
    await page.evaluate(
      (id) => sessionStorage.getItem(`wordgrove-set-focus:profile:${id}`),
      profile.id,
    ),
  ).toBeNull();
  expect(
    await page.evaluate(
      (id) => sessionStorage.getItem(`wordgrove-set-dismissed:profile:${id}`),
      profile.id,
    ),
  ).toBe(view.id);
  await expect(page.getByRole("textbox")).toHaveValue(
    "Keep my general chat draft.",
  );
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeEnabled();
});

async function worksheet(request: APIRequestContext) {
  const words = await fresh(request),
    input = await definitionInputs(request, words);
  let v = (await (
    await request.post("/api/set-start", {
      headers,
      data: {
        requestId: crypto.randomUUID(),
        mode: "free",
        wordIds: words.map((w) => w.id),
        manualDefinitions: input,
      },
    })
  ).json()) as View;
  v = await (
    await request.post("/api/set-next", {
      headers,
      data: { lessonId: v.id, stageId: v.stage!.id },
    })
  ).json();
  for (const i of v.stage!.items) {
    const target = v.targets.find((w) => w.id === i.wordId)!;
    const choice = v.stage!.choices.find(
      (c) => c.label === definitions[target.term],
    )!;
    expect(
      (
        await request.post("/api/set-item", {
          headers,
          data: {
            lessonId: v.id,
            stageId: v.stage!.id,
            itemId: i.id,
            answer: { kind: "choice", choiceId: choice.id },
          },
        })
      ).status(),
    ).toBe(200);
  }
  v = await (
    await request.post("/api/set-next", {
      headers,
      data: { lessonId: v.id, stageId: v.stage!.id },
    })
  ).json();
  const payload = {
    lessonId: v.id,
    stageId: v.stage!.id,
    rows: v.stage!.items.map((i) => ({
      itemId: i.id,
      answer: {
        kind: "text",
        text: words.find((w) => w.id === i.wordId)!.term,
      },
    })),
  };
  return { view: v, payload };
}
async function resumeWorksheet(page: Page) {
  await enter(page);
  await page
    .getByRole("button", { name: "Resume this set", exact: true })
    .click();
  await expect(page.locator(".set-worksheet input")).toHaveCount(10);
}

test("worksheet unknown save locks all answers; exact keyboard retry recovers once without held-key continuation", async ({
  page,
  request,
}) => {
  const { view, payload } = await worksheet(request);
  await resumeWorksheet(page);
  const sent: unknown[] = [];
  let failRead = false;
  await page.route("**/api/set-worksheet", async (route) => {
    sent.push(route.request().postDataJSON());
    if (sent.length === 1) {
      expect((await route.fetch()).status()).toBe(200);
      failRead = true;
      await route.abort("failed");
    } else await route.continue();
  });
  await page.route("**/api/set-lesson?*", async (route) => {
    if (failRead) {
      failRead = false;
      await route.fulfill({
        status: 503,
        json: { error: "Readback unavailable" },
      });
    } else await route.continue();
  });
  for (const row of payload.rows)
    await page.locator(`#gap-${row.itemId}`).fill(row.answer.text);
  await page
    .getByRole("button", { name: "Check answers", exact: true })
    .press("Enter");
  const retry = page.getByRole("button", {
    name: "Retry same answers",
    exact: true,
  });
  await expect(retry).toBeFocused();
  await expect(page.locator(".set-worksheet input:disabled")).toHaveCount(10);
  await page.keyboard.down("Enter");
  await expect(next(page)).toBeFocused();
  await page.keyboard.down("Enter");
  expect((await current(request)).cursor).toBe(2);
  await page.keyboard.up("Enter");
  expect(sent).toHaveLength(2);
  expect(sent[0]).toEqual(sent[1]);
  expect(
    (await current(request)).receipts.filter((r) =>
      payload.rows.some((x) => x.itemId === r.itemId),
    ),
  ).toHaveLength(10);
  await next(page).click();
  expect((await current(request)).cursor).toBe(3);
  expect(view.stage!.kind).toBe("gap");
});

test("a competing complete worksheet wins authoritatively; loser clears pending lock through readback and reload", async ({
  page,
  request,
}) => {
  const { payload } = await worksheet(request);
  await resumeWorksheet(page);
  for (const row of payload.rows)
    await page.locator(`#gap-${row.itemId}`).fill(row.answer.text);
  await page.route("**/api/set-worksheet", async (route) => {
    const winner = structuredClone(payload);
    winner.rows[0].answer.text = "a saved mistake";
    expect(
      (
        await request.post("/api/set-worksheet", { headers, data: winner })
      ).status(),
    ).toBe(200);
    await route.continue();
  });
  await page
    .getByRole("button", { name: "Check answers", exact: true })
    .click();
  await expect(
    page.locator(".set-lesson-page .error-text[role=alert]"),
  ).toHaveText(
    "Another submission was already saved; your changes were not submitted.",
  );
  await expect(page.locator(`#gap-${payload.rows[0].itemId}`)).toHaveValue(
    "a saved mistake",
  );
  await expect(next(page)).toBeEnabled();
  await page.reload();
  await resumeWorksheet(page);
  await expect(next(page)).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Retry same answers", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(`#gap-${payload.rows[0].itemId}`)).toHaveValue(
    "a saved mistake",
  );
  await next(page).click();
  expect((await current(request)).cursor).toBe(3);
});

test("worksheet API rejects partial/foreign/per-row submissions; concurrent conflicting full batches commit exactly one winner", async ({
  request,
}) => {
  const { view, payload } = await worksheet(request);
  expect(
    (
      await request.post("/api/set-item", {
        headers,
        data: {
          lessonId: view.id,
          stageId: view.stage!.id,
          itemId: payload.rows[0].itemId,
          answer: payload.rows[0].answer,
        },
      })
    ).status(),
  ).toBe(409);
  for (const rows of [
    payload.rows.slice(1),
    [...payload.rows].reverse(),
    [...payload.rows.slice(0, -1), payload.rows[0]],
  ])
    expect(
      (
        await request.post("/api/set-worksheet", {
          headers,
          data: { ...payload, rows },
        })
      ).status(),
    ).toBe(400);
  const different = structuredClone(payload);
  different.rows[0].answer.text = "a competing answer";
  const results = await Promise.all([
    request.post("/api/set-worksheet", { headers, data: payload }),
    request.post("/api/set-worksheet", { headers, data: different }),
  ]);
  expect(results.map((r) => r.status()).sort()).toEqual([200, 409]);
  const state = await current(request);
  expect(state.cursor).toBe(2);
  expect(
    state.receipts.filter((r) =>
      payload.rows.some((row) => row.itemId === r.itemId),
    ),
  ).toHaveLength(10);
  const winner = results[0].status() === 200 ? payload : different;
  expect(
    (
      await request.post("/api/set-worksheet", { headers, data: winner })
    ).status(),
  ).toBe(200);
  await request.post("/api/set-next", {
    headers,
    data: { lessonId: view.id, stageId: view.stage!.id },
  });
  expect(
    (
      await request.post("/api/set-worksheet", { headers, data: winner })
    ).status(),
  ).toBe(200);
});
