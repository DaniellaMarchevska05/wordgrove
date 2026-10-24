import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import type { readLesson } from "../../lib/lesson-store";
import type { Word } from "../../lib/db";
type Lesson = ReturnType<typeof readLesson>;
const origin = "http://127.0.0.1:3101";
const headers = { Origin: origin };
async function fresh(request: APIRequestContext) {
  await request.post("/api/preferences", {
    headers,
    data: { learning: "English", native: "Ukrainian" },
  });
  const active = await (await request.get("/api/lesson")).json();
  if (active)
    await request.post("/api/lesson-state", {
      headers,
      data: { lessonId: active.id, action: "abandon" },
    });
  const state = await (await request.get("/api/state")).json();
  for (const w of state.words.filter(
    (w: Word) => w.learning === "English" && w.native === "Ukrainian",
  ))
    await request.post("/api/delete", { headers, data: { id: w.id } });
  await request.post("/api/demo", { headers, data: {} });
  return (
    (await (await request.get("/api/state")).json()).words as Word[]
  ).filter((w) => w.learning === "English" && w.native === "Ukrainian");
}
async function open(page: Page) {
  await page.request.post("/api/lesson-start", {
    headers,
    data: { requestId: crypto.randomUUID(), mode: "free" },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await page
    .getByRole("button", { name: "Resume earlier saved lesson", exact: true })
    .click();
  await expect(page.locator(".lesson-step-title")).toBeVisible();
}
async function current(request: APIRequestContext) {
  return (await (await request.get("/api/lesson")).json()) as Lesson;
}
function answerFor(lesson: Lesson, words: Word[]) {
  const s = lesson.step!,
    w = words.find((w) => w.id === s.wordId);
  if (s.kind === "match") return w!.translation;
  if (s.kind === "grammar") return "Small daily habits nurture confidence.";
  if (s.kind === "use") return `I really like ${w!.term} today`;
  return w!.term;
}
test("free lesson covers every stage, one-tap reading, reload/pause/resume, local dialogue playback and final history without SRS or paid calls", async ({
  page,
  request,
}) => {
  const words = await fresh(request),
    before = await (await request.get("/api/state")).json(),
    errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const calls: { text: string; voice: string }[] = [];
    (window as unknown as { voiceCalls: typeof calls }).voiceCalls = calls;
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [
          { name: "remote", lang: "en-US", localService: false },
          { name: "local", lang: "en-GB", localService: true },
          { name: "French", lang: "fr-FR", localService: true },
        ],
        addEventListener() {},
        removeEventListener() {},
        cancel() {},
        speak(v: { text: string; voice: { name: string } }) {
          calls.push({ text: v.text, voice: v.voice.name });
        },
      },
      configurable: true,
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        constructor(public text: string) {}
      },
      configurable: true,
    });
  });
  await open(page);
  let lesson = await current(request),
    kinds = new Set<string>(),
    reloaded = false;
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your place is saved" }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await page
    .getByRole("button", { name: "Resume earlier saved lesson", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Resume lesson", exact: true })
    .click();
  for (let i = 0; i < 40; i++) {
    const step = lesson.step!;
    kinds.add(step.kind);
    await expect(
      page.getByRole("heading", { name: step.title, exact: true }),
    ).toBeVisible();
    if (step.kind === "flashcard")
      await page
        .getByRole("button", { name: "Reveal translation", exact: true })
        .click();
    if (step.kind === "listen") {
      await page
        .getByRole("button", { name: "Play sentence", exact: true })
        .click();
      const calls = await page.evaluate(
        () =>
          (
            window as unknown as {
              voiceCalls: { text: string; voice: string }[];
            }
          ).voiceCalls,
      );
      expect(calls.at(-1)?.voice).toBe("local");
      expect(calls.at(-1)?.text).toContain("Mira:");
    }
    if (step.options)
      await page
        .getByRole("button", { name: answerFor(lesson, words), exact: true })
        .click();
    else {
      if (step.kind === "order") {
        const w = words.find((w) => w.id === step.wordId)!;
        for (const token of w.example.split(/\s+/))
          await page
            .locator(".lesson-tokens button:not(:disabled)")
            .filter({
              hasText: new RegExp(
                "^" + token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
              ),
            })
            .first()
            .click();
      } else if (["translation", "cloze", "use", "shadow"].includes(step.kind))
        await page
          .getByRole("textbox")
          .fill(step.kind === "shadow" ? step.text! : answerFor(lesson, words));
      await page
        .getByRole("button", {
          name: ["translation", "cloze", "use", "order"].includes(step.kind)
            ? "Check answer"
            : "Continue",
          exact: true,
        })
        .click();
    }
    const graded = [
      "match",
      "translation",
      "cloze",
      "use",
      "order",
      "grammar",
    ].includes(step.kind);
    if (graded) {
      await expect(page.locator(".practice-response")).toBeVisible();
      await page.getByRole("button", { name: "Continue", exact: true }).click();
    }
    // Ungraded Continue has already advanced; no second save acknowledgment.
    await expect(page.locator(".lesson-work")).not.toHaveAttribute(
      "data-step-id",
      step.id,
    );
    if (
      await page
        .getByRole("heading", { name: "Lesson complete", exact: true })
        .isVisible()
    )
      break;
    lesson = await current(request);
    if (!reloaded && i > 3) {
      reloaded = true;
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload();
      await page.getByRole("button", { name: "Lesson", exact: true }).click();
      await page
        .getByRole("button", {
          name: "Resume earlier saved lesson",
          exact: true,
        })
        .click();
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  expect([...kinds]).toEqual(
    expect.arrayContaining([
      "context",
      "learn",
      "match",
      "flashcard",
      "cloze",
      "order",
      "grammar",
      "listen",
      "shadow",
      "story",
      "use",
    ]),
  );
  await expect(
    page.getByRole("heading", { name: "Lesson complete", exact: true }),
  ).toBeVisible();
  const after = await (await request.get("/api/state")).json();
  expect(after.words).toEqual(before.words);
  expect(after.progress.xp).toBe(before.progress.xp);
  expect(after.usage).toEqual(before.usage);
  expect(after.companion.established).toBe(before.companion.established);
  const skills = await (await request.get("/api/skills")).json();
  expect(skills.every((s: { skill: string }) => s.skill === "use")).toBe(true);
  await page
    .getByRole("button", { name: "Continue with the tutor", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Tutor", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
test("lesson routes reject forged authority and wrong pair; concurrent exact first receipt counts once with conflicting replay rejected", async ({
  request,
}) => {
  const words = await fresh(request);
  let lesson = (await (
    await request.post("/api/lesson-start", {
      headers,
      data: { requestId: crypto.randomUUID(), mode: "free" },
    })
  ).json()) as Lesson;
  // Resolve teaching without claim of correctness; first receipt is a reading step.
  const payload = { lessonId: lesson.id, stepId: lesson.step!.id, answer: "" };
  expect(
    (
      await request.post("/api/lesson-answer", {
        headers,
        data: { ...payload, correct: true },
      })
    ).status(),
  ).toBe(400);
  expect(
    (await request.post("/api/lesson-answer", { data: payload })).status(),
  ).toBe(403);
  const replies = await Promise.all([
    request.post("/api/lesson-answer", { headers, data: payload }),
    request.post("/api/lesson-answer", { headers, data: payload }),
  ]);
  expect(replies.map((r) => r.status())).toEqual([200, 200]);
  const receipts = await Promise.all(replies.map((r) => r.json()));
  expect(receipts.filter((r) => r.duplicate).length).toBe(1);
  expect(
    (
      await request.post("/api/lesson-answer", {
        headers,
        data: { ...payload, answer: "changed" },
      })
    ).status(),
  ).toBe(409);
  lesson = await (await request.get(`/api/lesson?id=${lesson.id}`)).json();
  expect(lesson.history).toHaveLength(1);
  expect(lesson.cursor).toBe(1);
  await request.post("/api/preferences", {
    headers,
    data: { learning: "Spanish", native: "French" },
  });
  expect(
    (
      await request.post("/api/lesson-answer", { headers, data: payload })
    ).status(),
  ).toBe(404);
  await request.post("/api/preferences", {
    headers,
    data: { learning: "English", native: "Ukrainian" },
  });
  expect(words.length).toBe(6);
});
test("ungraded saved receipt survives failed readback; Continue retries navigation without another POST", async ({
  page,
  request,
}) => {
  await fresh(request);
  await open(page);
  let posts = 0,
    failRead = false;
  await page.route("**/api/lesson-answer", async (route) => {
    posts++;
    const response = await route.fetch();
    failRead = true;
    await route.fulfill({ response });
  });
  await page.route("**/api/lesson?*", async (route) => {
    if (failRead) {
      failRead = false;
      await route.fulfill({
        status: 503,
        json: { error: "Readback unavailable" },
      });
    } else await route.continue();
  });
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText("Practice saved", { exact: true })).toBeVisible();
  await expect(page.locator(".lesson-work [role=alert]")).toContainText(
    "Practice saved",
  );
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.locator(".lesson-step-title")).not.toHaveText(
    "Read the context",
  );
  expect(posts).toBe(1);
});
test("known failed preparation has fresh-request recovery while never-dispatched preparation offers POST resume and cancel", async ({
  page,
  request,
}) => {
  await fresh(request);
  let starts: string[] = [],
    saved: unknown = null;
  const originalLegacy = await (
    await request.post("/api/lesson-start", {
      headers,
      data: { requestId: crypto.randomUUID(), mode: "free" },
    })
  ).json();
  let firstRead = true;
  await page.route("**/api/lesson", (r) => {
    if (firstRead) {
      firstRead = false;
      return r.fulfill({ json: originalLegacy });
    }
    return r.fulfill({ json: saved });
  });
  await page.route("**/api/lesson-start", async (route) => {
    const v = route.request().postDataJSON();
    starts.push(v.requestId);
    if (starts.length === 1)
      await route.fulfill({
        status: 400,
        json: { error: "Source could not form a supported exercise" },
      });
    else {
      saved = {
        id: crypto.randomUUID(),
        mode: "free",
        status: "failed",
        pair: { learning: "English", native: "Ukrainian" },
        targets: [],
        content: null,
        cursor: 0,
        total: 0,
        step: null,
        history: [],
        stale: false,
        preparation: "none",
      };
      await route.fulfill({ json: saved });
    }
  });
  await openFailed();
  await page.getByRole("button", { name: "Start lesson", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "New lesson", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "New lesson", exact: true }).click();
  await page.getByRole("button", { name: "Start lesson", exact: true }).click();
  expect(starts[0]).toBe(starts[1]);
  expect(starts[2]).not.toBe(starts[0]);
  const preparing = {
    id: crypto.randomUUID(),
    mode: "free",
    status: "generating",
    pair: { learning: "English", native: "Ukrainian" },
    targets: [],
    content: null,
    cursor: 0,
    total: 0,
    step: null,
    history: [],
    stale: false,
    preparation: "resume",
  };
  let resumed = 0,
    cancelled = 0;
  saved = preparing;
  await page.route("**/api/lesson-prepare", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ lessonId: preparing.id });
    resumed++;
    saved = {
      ...preparing,
      status: "active",
      total: 1,
      step: {
        id: crypto.randomUUID(),
        position: 0,
        kind: "context",
        title: "Resumed context",
        prompt: "Read your saved words.",
        hinted: false,
        revealed: false,
      },
    };
    await route.fulfill({ json: saved });
  });
  await page.reload();
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await page
    .getByRole("button", { name: "Resume earlier saved lesson", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Resume preparation", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Resumed context", exact: true }),
  ).toBeVisible();
  expect(resumed).toBe(1);
  saved = { ...preparing, id: crypto.randomUUID() };
  await page.route("**/api/lesson-state", async (route) => {
    expect(route.request().postDataJSON().action).toBe("abandon");
    cancelled++;
    await route.fulfill({ json: { ...preparing, status: "abandoned" } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await page
    .getByRole("button", { name: "Resume earlier saved lesson", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Cancel preparation", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Start lesson", exact: true }),
  ).toBeVisible();
  expect(cancelled).toBe(1);
  async function openFailed() {
    await page.goto("/");
    await page.getByRole("button", { name: "Lesson", exact: true }).click();
    await page
      .getByRole("button", { name: "Resume earlier saved lesson", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Start lesson", exact: true })
      .click();
    await expect(page.locator(".lesson-work [role=alert]")).toContainText(
      "Source could not",
    );
  }
});
test("tutor browser dictation is editable, permission fallback is honest, and no turn is sent before explicit Send", async ({
  page,
  request,
}) => {
  await fresh(request);
  let turns = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/tutor")) turns++;
  });
  await page.addInitScript(() => {
    let denied = true;
    class Recognition {
      lang = "";
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        setTimeout(() => {
          if (denied) {
            denied = false;
            this.onerror?.({ error: "not-allowed" });
          } else
            this.onresult?.({
              results: [
                Object.assign([{ transcript: "I nurture my garden." }], {
                  isFinal: true,
                }),
              ],
            });
          this.onend?.();
        }, 20);
      }
      stop() {
        this.onend?.();
      }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: Recognition,
      configurable: true,
    });
  });
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Tutor", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Dictate message", exact: true })
    .click();
  await expect(
    page.getByText(
      "Microphone permission was denied. Type your message instead.",
      { exact: true },
    ),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Dictate message", exact: true })
    .click();
  await expect(
    page.getByText("Browser transcript · editable", { exact: true }),
  ).toBeVisible();
  expect(turns).toBe(0);
  const field = page.getByRole("textbox");
  await expect(field).toHaveValue("I nurture my garden.");
  await field.fill("I nurture my small garden.");
  await expect(
    page.getByText("Browser transcript · editable", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator(".message.assistant")).toContainText("scripted");
  expect(turns).toBe(1);
});

test("lesson cloze Enter checks once, held Enter cannot Continue, and explicit next needs only navigation", async ({
  page,
  request,
}) => {
  const words = await fresh(request);
  let lesson = (await (
    await request.post("/api/lesson-start", {
      headers,
      data: { requestId: crypto.randomUUID(), mode: "free" },
    })
  ).json()) as Lesson;
  for (let i = 0; i < 12 && lesson.step?.kind !== "cloze"; i++) {
    const step = lesson.step!;
    if (step.kind === "flashcard")
      await request.post("/api/lesson-expose", {
        headers,
        data: { lessonId: lesson.id, stepId: step.id, kind: "reveal" },
      });
    await request.post("/api/lesson-answer", {
      headers,
      data: {
        lessonId: lesson.id,
        stepId: step.id,
        answer: step.options ? answerFor(lesson, words) : "",
      },
    });
    lesson = await (await request.get(`/api/lesson?id=${lesson.id}`)).json();
  }
  expect(lesson.step?.kind).toBe("cloze");
  const id = lesson.step!.id;
  let posts = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/lesson-answer")) posts++;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await page
    .getByRole("button", { name: "Resume earlier saved lesson", exact: true })
    .click();
  const field = page.getByRole("textbox");
  await expect(field).toHaveJSProperty("tagName", "INPUT");
  await field.fill(answerFor(lesson, words));
  await page.keyboard.down("Enter");
  await expect(page.locator(".practice-response")).toContainText("Correct");
  await page.keyboard.down("Enter");
  await page.waitForTimeout(200);
  await expect(page.locator(".lesson-work")).toHaveAttribute(
    "data-step-id",
    id,
  );
  expect(posts).toBe(1);
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toBeFocused();
  await page.keyboard.up("Enter");
  await page.keyboard.press("Enter");
  await expect(page.locator(".lesson-work")).not.toHaveAttribute(
    "data-step-id",
    id,
  );
  expect(posts).toBe(1);
});

test("tutor Stop waits for delayed final indexed results; cumulative non-iterable transcripts append once before explicit Send", async ({
  page,
  request,
}) => {
  await fresh(request);
  const payloads: { text: string }[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/tutor")) payloads.push(r.postDataJSON());
  });
  await page.addInitScript(() => {
    const final = (text: string) => ({
      0: { transcript: text },
      length: 1,
      isFinal: true,
    });
    class Recognition {
      lang = "";
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        setTimeout(
          () =>
            this.onresult?.({
              resultIndex: 0,
              results: { 0: final("I nurture"), length: 1 },
            }),
          10,
        );
      }
      stop() {
        setTimeout(() => {
          const event = {
            resultIndex: 1,
            results: {
              0: final("I nurture"),
              1: final("my garden."),
              length: 2,
            },
          };
          this.onresult?.(event);
          this.onresult?.(event);
        }, 100);
        setTimeout(() => this.onend?.(), 200);
      }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: Recognition,
      configurable: true,
    });
  });
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Tutor", exact: true })
    .click();
  const field = page.getByRole("textbox");
  await field.fill("Today");
  await page
    .getByRole("button", { name: "Dictate message", exact: true })
    .click();
  await expect(field).toHaveValue("Today I nurture");
  await page
    .getByRole("button", { name: "Stop dictation", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Finishing dictation…", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeDisabled();
  await field.press("Enter");
  expect(payloads).toHaveLength(0);
  await expect(field).toHaveValue("Today I nurture my garden.");
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator(".message.assistant")).toContainText("scripted");
  expect(payloads.map((p) => p.text)).toEqual(["Today I nurture my garden."]);
});

test("graded lesson lost response locks exact answer retry, restores keyboard focus and records a single receipt", async ({
  page,
  request,
}) => {
  const words = await fresh(request);
  let lesson = (await (
    await request.post("/api/lesson-start", {
      headers,
      data: { requestId: crypto.randomUUID(), mode: "free" },
    })
  ).json()) as Lesson;
  for (let i = 0; i < 12 && lesson.step?.kind !== "cloze"; i++) {
    const step = lesson.step!;
    if (step.kind === "flashcard")
      await request.post("/api/lesson-expose", {
        headers,
        data: { lessonId: lesson.id, stepId: step.id, kind: "reveal" },
      });
    await request.post("/api/lesson-answer", {
      headers,
      data: {
        lessonId: lesson.id,
        stepId: step.id,
        answer: step.options ? answerFor(lesson, words) : "",
      },
    });
    lesson = await (await request.get(`/api/lesson?id=${lesson.id}`)).json();
  }
  const stepId = lesson.step!.id,
    payloads: unknown[] = [];
  let failRead = false;
  await page.goto("/");
  await page.getByRole("button", { name: "Lesson", exact: true }).click();
  await page
    .getByRole("button", { name: "Resume earlier saved lesson", exact: true })
    .click();
  await page.route("**/api/lesson-answer", async (route) => {
    payloads.push(route.request().postDataJSON());
    if (payloads.length === 1) {
      expect((await route.fetch()).status()).toBe(200);
      failRead = true;
      await route.abort("failed");
    } else await route.continue();
  });
  await page.route("**/api/lesson?*", async (route) => {
    if (failRead) {
      failRead = false;
      await route.fulfill({
        status: 503,
        json: { error: "Readback unavailable" },
      });
    } else await route.continue();
  });
  const field = page.getByRole("textbox");
  await field.fill(answerFor(lesson, words));
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  const retry = page.getByRole("button", {
    name: "Retry same answer",
    exact: true,
  });
  await expect(retry).toBeFocused();
  await expect(field).toBeDisabled();
  await expect(retry).toBeEnabled();
  await retry.press("Enter");
  await expect(page.locator(".practice-response")).toContainText("Correct");
  expect(payloads).toHaveLength(2);
  expect(payloads[0]).toEqual(payloads[1]);
  const saved = (await (
    await request.get(`/api/lesson?id=${lesson.id}`)
  ).json()) as Lesson;
  expect(saved.history.filter((r) => r.stepId === stepId)).toHaveLength(1);
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toBeEnabled();
});
