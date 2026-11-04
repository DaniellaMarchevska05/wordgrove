import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { mkdirSync } from "node:fs";
const origin = "http://127.0.0.1:3101";
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name, exact: true });
async function fixture(request: APIRequestContext) {
  await request.post("/api/preferences", {
    headers: { Origin: origin },
    data: { learning: "English", native: "Ukrainian" },
  });
  const state = await (await request.get("/api/state")).json();
  const headers = { Origin: origin, "X-Wordgrove-Profile": state.profile.id };
  const create = await request.post("/api/vocabulary-set-mutate", {
    headers,
    data: {
      requestId: crypto.randomUUID(),
      operation: "create",
      title: "Voice practice",
    },
  });
  const set = (await create.json()).current;
  const save = await request.post("/api/save", {
    headers,
    data: {
      requestId: crypto.randomUUID(),
      setId: set.id,
      setRevision: set.revision,
      preferences: state.preferences,
      source: "manual",
      words: [{ term: "nurture", translation: "плекати", example: "" }],
    },
  });
  expect(save.ok()).toBeTruthy();
  return {
    profile: state.profile.id,
    set: (await save.json()).current,
    headers,
  };
}
async function media(
  page: Page,
  {
    permissionHeld = false,
    channelHeld = false,
    permissionDenied = false,
  } = {},
) {
  await page.addInitScript(
    ({ permissionHeld, channelHeld, permissionDenied }) => {
      localStorage.setItem("wordgrove-interface-language-v1", "en");
      localStorage.setItem("wordgrove-automatic-meanings", "off");
      const fixture = {
        peers: [] as any[],
        mic: [] as MediaStreamTrack[],
        audios: [] as HTMLAudioElement[],
        playing: 0,
        errors: 0,
        permissionResolve: null as null | (() => void),
        contexts: [] as AudioContext[],
        micGain: null as GainNode | null,
        remoteGain: null as GainNode | null,
        channelHeld,
      };
      (window as any).__rtc = fixture;
      const audioContext = new AudioContext();
      const source = audioContext.createOscillator();
      source.frequency.value = 220;
      const destination = audioContext.createMediaStreamDestination();
      const micGain = audioContext.createGain();
      micGain.gain.value = 0.12;
      source.connect(micGain).connect(destination);
      const remoteDestination = audioContext.createMediaStreamDestination();
      const remoteGain = audioContext.createGain();
      remoteGain.gain.value = 0.12;
      source.connect(remoteGain).connect(remoteDestination);
      fixture.micGain = micGain;
      fixture.remoteGain = remoteGain;
      const NativeContext = window.AudioContext;
      window.AudioContext = class extends NativeContext {
        constructor(...args: ConstructorParameters<typeof AudioContext>) {
          super(...args);
          fixture.contexts.push(this);
        }
      };
      source.start();
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        value: async () => {
          if (permissionDenied)
            throw new DOMException("denied", "NotAllowedError");
          if (permissionHeld)
            await new Promise<void>(
              (resolve) => (fixture.permissionResolve = resolve),
            );
          const track = destination.stream.getAudioTracks()[0].clone();
          fixture.mic.push(track);
          return new MediaStream([track]);
        },
      });
      const RealAudio = window.Audio;
      (window as any).Audio = class extends RealAudio {
        constructor() {
          super();
          fixture.audios.push(this);
          this.addEventListener("playing", () => fixture.playing++);
          this.addEventListener("error", () => fixture.errors++);
        }
      };
      class FakePeer {
        localDescription: any = null;
        ontrack: any = null;
        onconnectionstatechange: any = null;
        connectionState = "new";
        dc: any;
        closed = false;
        constructor() {
          fixture.peers.push(this);
        }
        addTrack() {}
        createDataChannel() {
          this.dc = {
            readyState: "connecting",
            onmessage: null,
            onopen: null,
            onclose: null,
            onerror: null,
            close() {
              this.readyState = "closed";
            },
            send() {
              throw Error("browser must not send authority events");
            },
          };
          return this.dc;
        }
        async createOffer() {
          return { type: "offer", sdp: "v=0\r\nmock-offer" };
        }
        async setLocalDescription(value: any) {
          this.localDescription = value;
        }
        async setRemoteDescription() {
          this.ontrack?.({
            streams: [remoteDestination.stream],
            track: remoteDestination.stream.getAudioTracks()[0],
          });
          await audioContext.resume();
          if (!fixture.channelHeld) {
            this.dc.readyState = "open";
            this.dc.onopen?.();
          }
        }
        close() {
          this.closed = true;
          this.connectionState = "closed";
        }
      }
      (window as any).RTCPeerConnection = FakePeer;
    },
    { permissionHeld, channelHeld, permissionDenied },
  );
}
const emit = (page: Page, event: unknown) =>
  page.evaluate((event) => {
    const peer = (window as any).__rtc.peers.at(-1);
    peer.dc.onmessage?.({ data: JSON.stringify(event) });
  }, event);
const baseStatus = (requestId: string, active = true) => ({
  requestId,
  state: active ? "active" : "closed",
  active,
  endRequested: !active,
  outcome: active ? "pending" : "unknown",
  deadline: Date.now() + 180000,
  responseCount: 0,
  responseUsageComplete: false,
  callBillingAvailable: false,
});
async function setup(
  page: Page,
  request: APIRequestContext,
  options: Parameters<typeof media>[1] = {},
) {
  const f = await fixture(request);
  await media(page, options);
  let active: any = null,
    firstUsage = false;
  const posts: any[] = [],
    ends: any[] = [],
    reads: string[] = [];
  await page.route("**/api/state", async (route) => {
    const response = await route.fetch();
    const state = await response.json();
    await route.fulfill({
      json: {
        ...state,
        liveConfigured: true,
        conversations: [],
        usage: firstUsage
          ? [
              {
                kind: "voice-call",
                id: "voice-call:local",
                operation: "voice-call",
                model: "gpt-realtime-2.1",
                created: Date.now(),
                transportState: "closed",
                responseCount: 1,
                input_tokens: null,
                output_tokens: null,
                responseUsageComplete: false,
                callBillingAvailable: false,
                latency: null,
              },
            ]
          : [],
      },
    });
  });
  await page.route("**/api/voice-call**", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (req.method() === "GET") {
      reads.push(url.search);
      await route.fulfill({ json: active });
      return;
    }
    const body = req.postDataJSON();
    if (url.pathname.endsWith("voice-call-end")) {
      ends.push(body);
      active = null;
      firstUsage = posts.length > 0;
      await route.fulfill({ json: baseStatus(body.requestId, false) });
      return;
    }
    posts.push(body);
    active = baseStatus(body.requestId);
    await route.fulfill({
      json: { status: active, sdp: "v=0\r\nmock-answer" },
    });
  });
  await page.goto("/");
  await nav(page, "Talk").click();
  await page
    .getByRole("combobox", { name: "Practise a set", exact: true })
    .selectOption(f.set.id);
  await expect(
    page.getByRole("button", { name: "Start call", exact: true }),
  ).toBeEnabled();
  return {
    ...f,
    posts,
    ends,
    reads,
    setActive(value: any) {
      active = value;
    },
  };
}
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: "wait" }));
test("real media callbacks, pending-response barge-in, mute, draft, first activity and 390 screenshots", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const f = await setup(page, request);
  const shots = "test-artifacts/realtime/screenshots";
  mkdirSync(shots, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page
    .getByRole("textbox", { name: "Message tutor", exact: true })
    .fill("Keep this typed draft");
  await page.screenshot({ path: `${shots}/idle-390.png`, fullPage: false });
  const start = page.getByRole("button", { name: "Start call", exact: true });
  await start.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Mute", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as any).__rtc.playing))
    .toBeGreaterThan(0);
  await expect(page.locator(".talk-state")).toHaveText("Listening to you");
  await page.screenshot({
    path: `${shots}/listening-390.png`,
    fullPage: false,
  });
  await emit(page, { type: "response.created", response: { id: "A" } });
  await expect(page.locator(".talk-stage")).toHaveAttribute(
    "data-state",
    "listening",
  );
  await emit(page, {
    type: "input_audio_buffer.speech_started",
    item_id: "B-input",
  });
  await emit(page, { type: "output_audio_buffer.started", response_id: "A" });
  expect(
    await page.evaluate(() => (window as any).__rtc.audios.at(-1).muted),
  ).toBe(true);
  await expect(page.locator(".talk-stage")).toHaveAttribute(
    "data-state",
    "listening",
  );
  await emit(page, {
    type: "input_audio_buffer.speech_stopped",
    item_id: "B-input",
  });
  await emit(page, { type: "response.created", response: { id: "B" } });
  await emit(page, { type: "output_audio_buffer.started", response_id: "B" });
  await expect(page.locator(".talk-stage")).toHaveAttribute(
    "data-state",
    "speaking",
  );
  expect(
    await page.evaluate(() => (window as any).__rtc.audios.at(-1).muted),
  ).toBe(false);
  await emit(page, { type: "output_audio_buffer.stopped", response_id: "A" });
  await expect(page.locator(".talk-stage")).toHaveAttribute(
    "data-state",
    "speaking",
  );
  await page.screenshot({ path: `${shots}/speaking-390.png`, fullPage: false });
  await page.getByRole("button", { name: "Mute", exact: true }).click();
  expect(await page.evaluate(() => (window as any).__rtc.mic[0].enabled)).toBe(
    false,
  );
  await page.screenshot({ path: `${shots}/muted-390.png`, fullPage: false });
  await expect(page.locator(".tutor-composer-area")).toBeHidden();
  await expect(page.locator("#tutor-message")).toHaveValue(
    "Keep this typed draft",
  );
  await page.getByRole("button", { name: "End call", exact: true }).click();
  await expect(start).toBeEnabled();
  await expect(start).toBeFocused();
  expect(
    await page.evaluate(() =>
      (window as any).__rtc.mic.every(
        (track: MediaStreamTrack) => track.readyState === "ended",
      ),
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() =>
      (window as any).__rtc.audios.every(
        (audio: HTMLAudioElement) => audio.srcObject === null && audio.paused,
      ),
    ),
  ).toBe(true);
  await expect(
    page.getByRole("textbox", { name: "Message tutor", exact: true }),
  ).toHaveValue("Keep this typed draft");
  expect(f.posts).toHaveLength(1);
  expect(f.posts[0]).toMatchObject({
    vocabularySetId: f.set.id,
    expectedRevision: f.set.revision,
    consent: true,
  });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(
    page.getByText("View recent activity", { exact: true }),
  ).toBeVisible();
  await page.getByText("View recent activity", { exact: true }).click();
  await expect(
    page.getByRole("cell", { name: "Ended", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell").filter({ hasText: "Partial or unavailable usage" }),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as any).__rtc.errors)).toBe(0);
  expect(errors).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("End fences held permission, Start hands focus to End, late track stops with zero generation", async ({
  page,
  request,
}) => {
  const f = await setup(page, request, { permissionHeld: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const start = page.getByRole("button", { name: "Start call", exact: true });
  await start.focus();
  await page.keyboard.down("Enter");
  const end = page.getByRole("button", { name: "End call", exact: true });
  await expect(end).toBeFocused();
  await page.keyboard.down("Enter");
  expect(f.ends).toHaveLength(0);
  await page.keyboard.up("Enter");
  await page.screenshot({
    path: "test-artifacts/realtime/screenshots/connecting-390.png",
    fullPage: false,
  });
  await end.click();
  await expect(start).toBeEnabled();
  await page.evaluate(() => (window as any).__rtc.permissionResolve());
  await expect
    .poll(() => page.evaluate(() => (window as any).__rtc.mic.length))
    .toBe(1);
  expect(
    await page.evaluate(() => (window as any).__rtc.mic[0].readyState),
  ).toBe("ended");
  expect(f.posts).toHaveLength(0);
  expect(f.ends).toHaveLength(1);
});
test("media before channel readiness cannot enable mic; setup deadline survives remote description", async ({
  page,
  request,
}) => {
  await setup(page, request, { channelHeld: true });
  await page.clock.install();
  await page.getByRole("button", { name: "Start call", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__rtc.playing))
    .toBeGreaterThan(0);
  await expect(page.locator(".talk-state")).toHaveText("Connecting…");
  await expect(
    page.getByRole("button", { name: "Mute", exact: true }),
  ).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__rtc.mic[0].enabled)).toBe(
    false,
  );
  await page.clock.runFor(30001);
  await expect(
    page.getByText(
      "The voice connection could not be established. Your microphone is stopped.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start call", exact: true }),
  ).toBeEnabled();
});
test("stale local marker discovers actual active owner; no permission/start; failed Check cannot overwrite newer call", async ({
  page,
  request,
}) => {
  const f = await setup(page, request);
  const old = crypto.randomUUID();
  f.setActive({ ...baseStatus(old), state: "uncertain", endRequested: true });
  await page.evaluate(
    ({ profile }) =>
      localStorage.setItem(
        `wordgrove-voice-call:profile:${profile}`,
        crypto.randomUUID(),
      ),
    { profile: f.profile },
  );
  await nav(page, "Practice").click();
  await nav(page, "Talk").click();
  await expect(
    page.getByRole("button", { name: "End call", exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "test-artifacts/realtime/screenshots/uncertain-390.png",
    fullPage: false,
  });
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const routeEntered = new Promise<void>((resolve) => (entered = resolve));
  await page.route(`**/api/voice-call?requestId=${old}`, async (route) => {
    entered();
    await gate;
    await route.abort();
  });
  await page.getByRole("button", { name: "Check status", exact: true }).click();
  await routeEntered;
  await page.getByRole("button", { name: "End call", exact: true }).click();
  const start = page.getByRole("button", { name: "Start call", exact: true });
  await expect(start).toBeEnabled();
  await start.click();
  await expect(
    page.getByRole("button", { name: "Mute", exact: true }),
  ).toBeVisible();
  const failed = page.waitForEvent("requestfailed", (request) =>
    request.url().endsWith(`voice-call?requestId=${old}`),
  );
  release();
  await failed;
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect(
    page.getByRole("button", { name: "Mute", exact: true }),
  ).toBeVisible();
  expect(f.posts).toHaveLength(1);
  await page.getByRole("button", { name: "End call", exact: true }).click();
});
test("permission cause remains visible with zero generation and geometry at 320/1440", async ({
  page,
  request,
}) => {
  const f = await setup(page, request, { permissionDenied: true });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.getByRole("button", { name: "Start call", exact: true }).click();
  await expect(
    page.getByText(
      "Microphone permission was not granted. Check your browser’s microphone settings.",
      { exact: true },
    ),
  ).toBeVisible();
  expect(f.posts).toHaveLength(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-artifacts/realtime/screenshots/permission-320.png",
    fullPage: false,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({
    path: "test-artifacts/realtime/screenshots/idle-1440.png",
    fullPage: false,
  });
});

test("channel loss tears down real media and restored Sample mode/draft survive call and outside End departure", async ({
  page,
  request,
}) => {
  const f = await setup(page, request);
  const response = await request.post("/api/new-conversation", {
    headers: f.headers,
    data: {
      mode: "demo",
      vocabularySetId: f.set.id,
      expectedRevision: f.set.revision,
    },
  });
  expect(response.ok()).toBeTruthy();
  const saved = await response.json();
  await page.route("**/api/state", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      json: { ...(await response.json()), liveConfigured: true },
    });
  });
  await page.evaluate(
    ({ profile, id }) => {
      localStorage.setItem(`wordgrove-conversation:profile:${profile}`, id);
      localStorage.setItem(
        `wordgrove-tutor-draft:profile:${profile}`,
        "Unchanged sample draft",
      );
    },
    { profile: f.profile, id: saved.id },
  );
  await page.reload();
  await nav(page, "Talk").click();
  const header = page.locator(".tutor-title");
  await expect(header).toContainText("Sample conversation");
  const start = page.getByRole("button", { name: "Start call", exact: true });
  await expect(start).toBeEnabled();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({
    path: "test-artifacts/realtime/screenshots/idle-1440.png",
    fullPage: false,
  });
  await start.click();
  await expect(
    page.getByRole("button", { name: "Mute", exact: true }),
  ).toBeVisible();
  await expect(header).toContainText("Voice call");
  await expect(header).not.toContainText("Sample conversation");
  await expect(page.locator(".tutor-composer-area")).toBeHidden();
  await page.screenshot({
    path: "test-artifacts/realtime/screenshots/active-1440.png",
    fullPage: false,
  });
  await page.evaluate(() => (window as any).__rtc.peers.at(-1).dc.onclose());
  await expect(start).toBeEnabled();
  await expect(
    page.getByText(
      "The voice connection was interrupted. Your microphone is stopped.",
      { exact: true },
    ),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as any).__rtc.peers.every((p: any) => p.closed) &&
        (window as any).__rtc.mic.every(
          (t: MediaStreamTrack) => t.readyState === "ended",
        ) &&
        (window as any).__rtc.audios.every(
          (a: HTMLAudioElement) => a.paused && a.srcObject === null,
        ),
    ),
  ).toBe(true);
  await expect(header).toContainText("Sample conversation");
  await expect(page.locator("#tutor-message")).toHaveValue(
    "Unchanged sample draft",
  );
  await start.click();
  await expect(
    page.getByRole("button", { name: "Mute", exact: true }),
  ).toBeVisible();
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    waiting = new Promise<void>((r) => (entered = r));
  await page.route("**/api/voice-call-end", async (route) => {
    entered();
    await gate;
    f.setActive(null);
    await route.fulfill({
      json: baseStatus(route.request().postDataJSON().requestId, false),
    });
  });
  await page.getByRole("button", { name: "End call", exact: true }).click();
  await waiting;
  await page.evaluate(() => {
    (document.activeElement as HTMLElement)?.blur();
  });
  await page.mouse.click(1, 450);
  expect(
    await page.evaluate(() => document.activeElement === document.body),
  ).toBe(true);
  const finished = page.waitForResponse((response) =>
    response.url().endsWith("/api/voice-call-end"),
  );
  release();
  await (await finished).finished();
  await expect(start).toBeEnabled();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  expect(
    await page.evaluate(() => document.activeElement === document.body),
  ).toBe(true);
  expect(
    await page.evaluate(
      (profile) =>
        localStorage.getItem(`wordgrove-conversation:profile:${profile}`),
      f.profile,
    ),
  ).toBe(saved.id);
  const conversations = (await (await request.get("/api/state")).json())
    .conversations;
  expect(conversations.find((c: any) => c.id === saved.id).mode).toBe("demo");
  expect(f.posts).toHaveLength(2);
});

test("cached voice and typed send remain compatible; call blocks cached play and late voice status without generating", async ({
  page,
  request,
}) => {
  const f = await setup(page, request, { permissionHeld: true });
  let turns = 0,
    generations = 0,
    blobs = 0;
  await page.route("**/api/new-conversation", (route) =>
    route.fulfill({ json: { id: crypto.randomUUID(), mode: "demo" } }),
  );
  await page.route("**/api/tutor", (route) => {
    turns++;
    return route.fulfill({
      json: { reply: "Saved local reply", messageId: crypto.randomUUID() },
    });
  });
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/api/reply-voice?*", async (route) => {
    await gate;
    await route.fulfill({ json: { state: "succeeded", available: true } });
  });
  await page.route("**/api/reply-voice", (route) => {
    generations++;
    return route.abort();
  });
  await page.route("**/api/reply-voice-audio?*", (route) => {
    blobs++;
    return route.abort();
  });
  await page
    .getByRole("textbox", { name: "Message tutor", exact: true })
    .fill("Typed request");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator(".talk-latest")).toContainText("Saved local reply");
  expect(turns).toBe(1);
  await page.getByRole("button", { name: "Start call", exact: true }).click();
  release();
  const play = page.getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeDisabled();
  await page.getByText("AI voice", { exact: true }).click();
  await expect(page.getByLabel("AI voice", { exact: true })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "New chat", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "End call", exact: true }).click();
  await expect(play).toBeEnabled();
  expect(f.posts).toHaveLength(0);
  expect(generations).toBe(0);
  expect(blobs).toBe(0);
  expect(turns).toBe(1);
});

for (const bound of [true, false])
  test(`idle chooser detaches ${bound ? "bound" : "unbound"} restored history only on explicit selection after held discovery`, async ({
    page,
    request,
  }) => {
    const a = await fixture(request),
      b = await fixture(request);
    const created = await request.post("/api/new-conversation", {
      headers: a.headers,
      data: {
        mode: "demo",
        vocabularySetId: a.set.id,
        expectedRevision: a.set.revision,
      },
    });
    const saved = await created.json();
    const id = saved.id;
    expect(created.ok()).toBeTruthy();
    await request.post("/api/tutor", {
      headers: a.headers,
      data: {
        id,
        text: "Practise nurture",
        vocabularySetId: a.set.id,
        expectedRevision: a.set.revision,
      },
    });
    const before = await (
      await request.get(`/api/conversation?id=${id}`, { headers: a.headers })
    ).json();
    await page.addInitScript(
      ({ profile, id }) => {
        localStorage.setItem(`wordgrove-conversation:profile:${profile}`, id);
        localStorage.setItem(
          `wordgrove-tutor-draft:profile:${profile}`,
          "Do not lose my draft",
        );
        localStorage.setItem("wordgrove-automatic-meanings", "off");
      },
      { profile: a.profile, id },
    );
    let entered = false,
      release!: () => void,
      posts = 0;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/voice-call", async (r) => {
      entered = true;
      await gate;
      await r.fulfill({ json: null });
    });
    await page.route("**/api/state", async (r) => {
      const response = await r.fetch();
      await r.fulfill({
        response,
        json: { ...(await response.json()), liveConfigured: true },
      });
    });
    if (!bound)
      await page.route("**/api/conversation?*", async (r) => {
        const response = await r.fetch();
        await r.fulfill({
          response,
          json: { ...(await response.json()), vocabularyContext: null },
        });
      });
    page.on("request", (r) => {
      if (r.method() === "POST") posts++;
    });
    await page.goto("/");
    await nav(page, "Talk").click();
    const picker = page.getByRole("combobox", {
      name: "Practise a set",
      exact: true,
    });
    await expect(page.locator(".talk-latest")).toBeVisible();
    await expect.poll(() => entered).toBe(true);
    await expect(picker).toBeDisabled();
    const response = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/voice-call",
    );
    release();
    await (await response).finished();
    await expect(picker).toBeEnabled();
    await page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        ),
    );
    await expect(page.locator(".talk-latest")).toBeVisible();
    await expect(page.locator(".tutor-title")).toContainText(
      "Sample conversation",
    );
    expect(
      await page.evaluate(
        (profile) =>
          localStorage.getItem(`wordgrove-conversation:profile:${profile}`),
        a.profile,
      ),
    ).toBe(id);
    await picker.selectOption(b.set.id);
    await expect(
      page.getByRole("button", { name: "Start call", exact: true }),
    ).toBeEnabled();
    await expect(page.locator(".talk-latest")).toHaveCount(0);
    await expect(page.getByLabel("Message tutor", { exact: true })).toHaveValue(
      "Do not lose my draft",
    );
    expect(
      await page.evaluate(
        (profile) =>
          localStorage.getItem(`wordgrove-conversation:profile:${profile}`),
        a.profile,
      ),
    ).toBeNull();
    expect(
      await (
        await request.get(`/api/conversation?id=${id}`, { headers: a.headers })
      ).json(),
    ).toEqual(before);
    expect(posts).toBe(0);
  });

test("remembered set waits for discovery, stale target blocks actions, and uncertain owner locks chooser", async ({
  page,
  request,
}) => {
  const f = await fixture(request),
    other = await fixture(request);
  await page.addInitScript(
    ({ profile, set }) => {
      localStorage.setItem(
        `wordgrove-active-set:${profile}`,
        JSON.stringify({ id: set.id, revision: set.revision }),
      );
      localStorage.setItem("wordgrove-automatic-meanings", "off");
    },
    { profile: f.profile, set: f.set },
  );
  await page.route("**/api/state", async (r) => {
    const response = await r.fetch();
    await r.fulfill({
      response,
      json: { ...(await response.json()), liveConfigured: true },
    });
  });
  let entered = false,
    release!: () => void,
    uncertain = false,
    posts = 0;
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/api/voice-call", async (r) => {
    entered = true;
    await gate;
    await r.fulfill({ json: uncertain ? baseStatus("pending-owner") : null });
  });
  page.on("request", (r) => {
    if (r.method() === "POST") posts++;
  });
  await page.goto("/");
  await nav(page, "Talk").click();
  const picker = page.getByRole("combobox", {
    name: "Practise a set",
    exact: true,
  });
  await expect.poll(() => entered).toBe(true);
  await expect(picker).toBeDisabled();
  release();
  await expect(picker).toBeEnabled();
  await expect(picker).toHaveValue(f.set.id);
  const start = page.getByRole("button", { name: "Start call", exact: true });
  await expect(start).toBeEnabled();
  await page.route(`**/api/vocabulary-set?id=${other.set.id}`, (r) =>
    r.fulfill({ json: null }),
  );
  await picker.selectOption(other.set.id);
  await expect(page.locator(".tutor-context").getByRole("alert")).toBeVisible();
  await expect(start).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeDisabled();
  await expect(picker).toBeEnabled();
  await picker.selectOption(f.set.id);
  await expect(start).toBeEnabled();
  expect(posts).toBe(0);
  uncertain = true;
  await page.reload();
  await nav(page, "Talk").click();
  await expect(
    page.getByRole("button", { name: "Check status", exact: true }),
  ).toBeVisible();
  await expect(picker).toBeDisabled();
  expect(posts).toBe(0);
  // Remove mocked active owner before leaving so test cleanup cannot issue a real End.
  await page.route("**/api/voice-call-end", (r) =>
    r.fulfill({ json: baseStatus("pending-owner", false) }),
  );
});

test("orb measures real input and output energy, silence and barge gates, reduced motion and cleanup", async ({
  page,
  request,
}) => {
  const f = await setup(page, request);
  const shots = "test-artifacts/call-orb-qa";
  mkdirSync(shots, { recursive: true });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `${shots}/idle-${width}.png` });
  }
  const opacity = (which: string) =>
    page
      .locator(`.call-orb-${which}`)
      .evaluate((el) => Number(getComputedStyle(el).opacity));
  await page.evaluate(() => {
    (window as any).__rtc.micGain.gain.value = 0;
    (window as any).__rtc.remoteGain.gain.value = 0;
  });
  await page.getByRole("button", { name: "Start call", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Mute", exact: true }),
  ).toBeVisible();
  const picker = page.getByRole("combobox", {
    name: "Practise a set",
    exact: true,
  });
  await expect(picker).toBeDisabled();
  await emit(page, {
    type: "input_audio_buffer.speech_started",
    item_id: "input",
  });
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  expect(await opacity("input")).toBe(0); // VAD alone is not measured speech.
  await page.evaluate(() => ((window as any).__rtc.micGain.gain.value = 0.12));
  await expect.poll(() => opacity("input")).toBeGreaterThan(0.15);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `${shots}/input-${width}.png` });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByRole("button", { name: "Mute", exact: true }).click();
  await expect.poll(() => opacity("input")).toBe(0);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `${shots}/muted-${width}.png` });
  }
  await page.getByRole("button", { name: "Unmute", exact: true }).click();
  await expect.poll(() => opacity("input")).toBeGreaterThan(0.15);
  await page.evaluate(() => ((window as any).__rtc.micGain.gain.value = 0));
  await expect.poll(() => opacity("input")).toBeLessThan(0.001);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.screenshot({ path: `${shots}/quiet-after-input-390.png` });
  await emit(page, {
    type: "input_audio_buffer.speech_stopped",
    item_id: "input",
  });
  await emit(page, { type: "response.created", response: { id: "A" } });
  await emit(page, { type: "output_audio_buffer.started", response_id: "A" });
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  expect(await opacity("output")).toBe(0);
  await page.evaluate(
    () => ((window as any).__rtc.remoteGain.gain.value = 0.12),
  );
  await expect.poll(() => opacity("output")).toBeGreaterThan(0.15);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `${shots}/output-${width}.png` });
  }
  await emit(page, {
    type: "input_audio_buffer.speech_started",
    item_id: "barge",
  });
  await expect.poll(() => opacity("output")).toBe(0);
  await emit(page, { type: "output_audio_buffer.started", response_id: "A" });
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  expect(await opacity("output")).toBe(0);
  await emit(page, {
    type: "input_audio_buffer.speech_stopped",
    item_id: "barge",
  });
  await emit(page, { type: "response.created", response: { id: "B" } });
  await emit(page, { type: "output_audio_buffer.started", response_id: "B" });
  await expect.poll(() => opacity("output")).toBeGreaterThan(0.15);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => opacity("output")).toBe(0);
  expect(
    await page
      .locator(".call-orb-output")
      .evaluate((el) => getComputedStyle(el).transform),
  ).toBe("none");
  await page.getByRole("button", { name: "End call", exact: true }).click();
  await expect(picker).toBeEnabled();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__rtc.contexts.map((c: AudioContext) => c.state),
      ),
    )
    .toEqual(["closed"]);
  expect(await opacity("input")).toBe(0);
  expect(await opacity("output")).toBe(0);
  expect(f.posts).toHaveLength(1);
  expect(f.ends).toHaveLength(1);
});
