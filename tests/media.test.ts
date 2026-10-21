import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { validateMedia } from "../lib/media";
test("validated image decode, matching magic, pixel and file size bounds", async () => {
  const png = await sharp({
    create: { width: 10, height: 10, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  assert.equal(
    (
      await validateMedia(
        new File([new Uint8Array(png)], "small.png", { type: "image/png" }),
      )
    ).kind,
    "image",
  );
  await assert.rejects(
    () =>
      validateMedia(
        new File([new Uint8Array(png)], "wrong.jpg", { type: "image/jpeg" }),
      ),
    /does not match/,
  );
  await assert.rejects(
    () =>
      validateMedia(
        new File(["not an image"], "fake.png", { type: "image/png" }),
      ),
    /matching file/,
  );
  await assert.rejects(
    () =>
      validateMedia(
        new File([new Uint8Array(5 * 1024 * 1024 + 1)], "huge.png", {
          type: "image/png",
        }),
      ),
    /5 MB/,
  );
  const wide = await sharp({
    create: { width: 6001, height: 1, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  await assert.rejects(
    () =>
      validateMedia(
        new File([new Uint8Array(wide)], "wide.png", { type: "image/png" }),
      ),
    /6000/,
  );
});
function wav(seconds: number) {
  const size = seconds * 8000 * 2,
    buffer = Buffer.alloc(44 + size);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + size, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(8000, 24);
  buffer.writeUInt32LE(16000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(size, 40);
  return new Uint8Array(buffer);
}
test("audio duration, header and MIME checks", async () => {
  assert.equal(
    (
      await validateMedia(
        new File([wav(1)], "sound.wav", { type: "audio/wav" }),
      )
    ).kind,
    "audio",
  );
  await assert.rejects(
    () =>
      validateMedia(new File([wav(121)], "long.wav", { type: "audio/wav" })),
    /2 minutes/,
  );
  await assert.rejects(
    () =>
      validateMedia(new File([wav(1)], "wrong.mp3", { type: "audio/mpeg" })),
    /matching file/,
  );
});
