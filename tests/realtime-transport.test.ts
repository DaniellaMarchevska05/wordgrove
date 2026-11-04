import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createServer as createTLS } from "node:https";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import OpenAI from "openai";
import { WebSocketServer } from "ws";
import type { RealtimeSessionCreateRequest } from "openai/resources/realtime/realtime";
import {
  realtimeTransport,
  CallTransportError,
} from "../lib/realtime-call-transport";
import { callCaps } from "../lib/realtime-call-store";
const validSdp =
  "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\na=group:BUNDLE 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nc=IN IP4 0.0.0.0\r\na=mid:0\r\na=rtpmap:111 opus/48000/2\r\n";
const config = {
  type: "realtime",
  model: "gpt-realtime-2.1",
  output_modalities: ["audio"],
  audio: { output: { voice: "marin" } },
  tools: [],
  tool_choice: "none",
  tracing: null,
} satisfies RealtimeSessionCreateRequest;
async function local(mode: string) {
  let cancellations = 0;
  let count = 0,
    body = "",
    sdkResolved!: () => void,
    errorText!: () => void;
  const bodyReady = new Promise<void>((r) => (sdkResolved = r)),
    errorReady = new Promise<void>((r) => (errorText = r));
  const server = createServer((req, res) => {
    count++;
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      if (mode === "disconnect") {
        req.socket.destroy();
        return;
      }
      if (["429", "500", "error-stall"].includes(mode)) {
        res.writeHead(mode === "429" ? 429 : 500, {
          "Content-Type": "application/json",
        });
        res.flushHeaders();
        if (mode !== "error-stall")
          res.end(
            JSON.stringify({
              error: {
                message: "private provider text",
                code:
                  mode === "429"
                    ? "rate_limit_exceeded"
                    : "private arbitrary code",
              },
            }),
          );
        return;
      }
      const mime =
        mode === "plain" || mode === "plain-html"
          ? "Text/Plain; charset=utf-8"
          : mode === "json"
            ? "application/json"
            : mode === "html"
              ? "text/html"
              : mode === "other-mime"
                ? "private/unrecognized"
                : "application/sdp";
      res.writeHead(mode === "no-content" ? 204 : 201, {
        ...(mode === "missing-location"
          ? {}
          : {
              Location:
                mode === "foreign-location"
                  ? "https://elsewhere.invalid/v1/realtime/calls/rtc_test"
                  : mode === "invalid-location"
                    ? "http://["
                    : "https://api.openai.com/v1/realtime/calls/rtc_test",
            }),
        ...(mode === "missing-mime" ? {} : { "Content-Type": mime }),
        ...(mode === "truncated" ? { "Content-Length": "1000" } : {}),
      });
      res.flushHeaders();
      if (mode === "stall") {
        res.write("v=0\r\n");
        return;
      }
      if (mode === "truncated") {
        res.write("v=0\r\n");
        res.socket?.end();
        return;
      }
      const bodies: Record<string, string | Buffer> = {
        empty: "",
        invalid: "not SDP",
        overflow: validSdp + "a=" + "x".repeat(callCaps.answerBytes),
        utf8: Buffer.concat([Buffer.from(validSdp), Buffer.from([0xc3, 0x28])]),
        nul: validSdp + "a=private\0value\r\n",
        version: validSdp.replace("v=0", "v=00"),
        bom: "\uFEFF" + validSdp,
        "missing-origin": validSdp.replace(/o=.*\r\n/, ""),
        "bad-envelope": validSdp.replace("s=-\r\nt=0 0", "t=0 0\r\ns=-"),
        "no-audio": validSdp.replace("m=audio", "m=video"),
        "bad-framing": validSdp + "not a field\r\n",
        "plain-html": "<html>private</html>",
      };
      res.end(bodies[mode] ?? validSdp);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const address = server.address();
  assert(address && typeof address !== "string");
  const client = new OpenAI({
    apiKey: "local-only",
    baseURL: `http://127.0.0.1:${address.port}/v1`,
    maxRetries: 6,
    logLevel: "off",
    fetch: async (...args) => {
      const networkResponse = await fetch(...args);
      // A raw Response can have a null body; retain real SDK parsing around this injected shape.
      if (mode === "body-missing") await networkResponse.body?.cancel();
      const response =
        mode === "body-missing"
          ? new Response(null, {
              status: 201,
              headers: networkResponse.headers,
            })
          : networkResponse;
      if (response.body) {
        const stream = response.body,
          cancel = stream.cancel.bind(stream),
          getReader = stream.getReader.bind(stream);
        stream.cancel = (...args) => {
          cancellations++;
          return cancel(...args);
        };
        stream.getReader = (() => {
          const reader = getReader(),
            cancelReader = reader.cancel.bind(reader);
          reader.cancel = (...args) => {
            cancellations++;
            return cancelReader(...args);
          };
          return reader;
        }) as typeof stream.getReader;
      }
      const original = response.text.bind(response);
      response.text = () => {
        errorText();
        return original();
      };
      return response;
    },
  });
  const original = client.realtime.calls.create.bind(client.realtime.calls);
  client.realtime.calls.create = (...args) => {
    const result = original(...args);
    result.then(
      () => sdkResolved(),
      () => {},
    );
    return result;
  };
  return {
    transport: realtimeTransport(client),
    bodyReady,
    errorReady,
    count: () => count,
    cancellations: () => cancellations,
    body: () => body,
    async close() {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}
test("actual SDK multipart uses frozen config and one HTTP attempt; rejects MIME, location, truncation and oversize", async () => {
  for (const mode of [
    "ok",
    "plain",
    "html",
    "other-mime",
    "missing-mime",
    "missing-location",
    "invalid-location",
    "body-missing",
    "no-content",
    "empty",
    "utf8",
    "nul",
    "version",
    "bom",
    "missing-origin",
    "bad-envelope",
    "no-audio",
    "bad-framing",
    "plain-html",
    "429",
    "500",
    "disconnect",
    "json",
    "foreign-location",
    "truncated",
    "overflow",
    "invalid",
  ]) {
    const server = await local(mode);
    const controller = new AbortController();
    let remote = "";
    try {
      const pending = server.transport.create(
        "v=0\r\n",
        config,
        controller.signal,
        (id) => (remote = id),
      );
      if (mode === "ok" || mode === "plain") {
        assert.equal(await pending, validSdp);
        assert.equal(remote, "rtc_test");
        assert(server.body().includes('name="sdp"'));
        assert(server.body().includes('name="session"'));
        assert(server.body().includes(JSON.stringify(config)));
      } else
        await assert.rejects(pending, (error) => {
          assert(error instanceof CallTransportError);
          assert(!JSON.stringify(error).includes("private"));
          if (mode === "429" || mode === "500")
            assert.deepEqual(error.diagnostic, {
              phase: "create",
              category: "provider",
              code: "create_failed",
              status: Number(mode),
              ...(mode === "429"
                ? { providerCode: "rate_limit_exceeded" }
                : {}),
            });
          const codes: Record<string, string> = {
            json: "sdp_mime",
            html: "sdp_mime",
            "other-mime": "sdp_mime",
            "missing-mime": "sdp_mime",
            "foreign-location": "sdp_location",
            "missing-location": "sdp_location",
            "invalid-location": "sdp_location",
            "body-missing": "sdp_body_missing",
            "no-content": "sdp_response_missing",
            empty: "sdp_empty",
            utf8: "sdp_utf8",
            nul: "sdp_nul",
            version: "sdp_version",
            bom: "sdp_version",
            invalid: "sdp_version",
            "plain-html": "sdp_version",
            "missing-origin": "sdp_structure",
            "bad-envelope": "sdp_structure",
            "no-audio": "sdp_structure",
            "bad-framing": "sdp_structure",
            overflow: "sdp_overflow",
            truncated: "sdp_transport",
            disconnect: "create_transport",
          };
          if (codes[mode])
            assert.equal(error.diagnostic.code, codes[mode], mode);
          if (mode === "overflow")
            assert.equal(error.diagnostic.bytesRead, callCaps.answerBytes + 1);
          if (mode === "other-mime")
            assert.equal(error.diagnostic.mime, "other");
          if (mode === "missing-mime")
            assert.equal(error.diagnostic.mime, "missing");
          if (mode === "nul") assert.equal(error.diagnostic.hasNul, true);
          if (
            ["empty", "utf8", "nul", "version", "bad-envelope"].includes(mode)
          )
            assert.equal(error.diagnostic.bodyComplete, true);
          if (["json", "overflow", "truncated"].includes(mode))
            assert.equal(error.diagnostic.bodyComplete, false);
          return true;
        });
      assert.equal(server.count(), 1);
      if (
        !["429", "500", "disconnect", "body-missing", "no-content"].includes(
          mode,
        )
      )
        assert.equal(server.cancellations(), 1, mode);
    } finally {
      controller.abort();
      await server.close();
    }
  }
});
test("outer abort remains effective after SDK create/header timeout cleanup and during stalled error body", async () => {
  for (const mode of ["stall", "error-stall"]) {
    const server = await local(mode),
      controller = new AbortController();
    try {
      const pending = assert.rejects(
        server.transport.create("v=0", config, controller.signal, () => {}),
        (error) =>
          error instanceof CallTransportError && error.category === "deadline",
      );
      await (mode === "stall" ? server.bodyReady : server.errorReady);
      controller.abort();
      await pending;
      assert.equal(server.count(), 1);
    } finally {
      await server.close();
    }
  }
});
test("actual SDK TLS sideband handles native clean close, malformed JSON and bounded frames without reconnect", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rtc-tls-")),
    key = join(dir, "key.pem"),
    cert = join(dir, "cert.pem");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      key,
      "-out",
      cert,
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=IP:127.0.0.1",
    ],
    { stdio: "ignore" },
  );
  for (const mode of ["clean", "malformed", "overflow"]) {
    const server = createTLS({
        key: readFileSync(key),
        cert: readFileSync(cert),
      }),
      wss = new WebSocketServer({ server });
    let connections = 0,
      errors = 0,
      received = 0,
      url = "";
    wss.on("connection", (socket, req) => {
      connections++;
      url = req.url!;
      socket.on("error", () => {});
      socket.on("message", () => {
        received++;
        if (mode === "clean") socket.close();
        else
          socket.send(
            mode === "malformed"
              ? "{malformed private text"
              : "x".repeat(callCaps.frameBytes + 1),
          );
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const address = server.address();
    assert(address && typeof address !== "string");
    const transport = realtimeTransport(
      new OpenAI({
        apiKey: "local-only",
        baseURL: `https://127.0.0.1:${address.port}/v1`,
        logLevel: "off",
      }),
      { ca: readFileSync(cert) },
    );
    let finish!: () => void;
    const closed = new Promise<void>((r) => (finish = r));
    const socket = transport.attach("rtc_local", {
      open() {
        socket.send({ type: "session.update", session: config });
      },
      event() {},
      error() {
        errors++;
        socket.close();
      },
      close() {
        finish();
      },
    });
    try {
      await closed;
      assert.equal(connections, 1);
      assert.equal(received, 1);
      assert.equal(url, "/v1/realtime?call_id=rtc_local");
      assert.equal(errors > 0, mode !== "clean");
    } finally {
      socket.close();
      for (const s of wss.clients) s.terminate();
      await new Promise<void>((r) => wss.close(() => r()));
      await new Promise<void>((r) => server.close(() => r()));
    }
  }
});
