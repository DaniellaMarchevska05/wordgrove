import sharp from "sharp";
import { parseBuffer, TrackType } from "music-metadata";
import { HttpError } from "./security";

export async function validateMedia(
  file: File,
  limits: {
    maxBytes?: number;
    maxDuration?: number;
    wavMp3Only?: boolean;
    imageOnly?: boolean;
  } = {},
) {
  if (!file.size || file.size > (limits.maxBytes || 5 * 1024 * 1024))
    throw new HttpError(
      400,
      limits.maxBytes
        ? "Choose one nonempty recording up to 2 MB."
        : "Choose one nonempty file up to 5 MB.",
    );
  const buffer = Buffer.from(await file.arrayBuffer());
  const png = buffer
    .subarray(0, 8)
    .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  const webp =
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP";
  if ((png || jpeg || webp) && !limits.wavMp3Only) {
    const mime = png ? "image/png" : jpeg ? "image/jpeg" : "image/webp";
    if (file.type !== mime)
      throw new HttpError(400, "Image type does not match file contents.");
    const image = sharp(buffer, {
      limitInputPixels: 16_000_000,
      animated: true,
    });
    const meta = await image.metadata();
    if (
      !meta.width ||
      !meta.height ||
      meta.width > 6000 ||
      meta.height > 6000 ||
      (meta.pages || 1) > 1
    )
      throw new HttpError(
        400,
        "Use a static image up to 6000 pixels per side and 16 megapixels.",
      );
    // Decode to verify integrity and strip metadata before sending to the provider.
    const clean = await image.rotate().png().toBuffer();
    if (clean.length > 12 * 1024 * 1024)
      throw new HttpError(
        400,
        "Decoded image is too large. Try a smaller crop.",
      );
    return { kind: "image" as const, buffer: clean, mime: "image/png" };
  }
  if (limits.imageOnly)
    throw new HttpError(
      400,
      "Choose a PNG, JPEG or WebP image, or a PDF, with matching file contents.",
    );
  const wav =
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WAVE";
  const mp3 =
    buffer.toString("ascii", 0, 3) === "ID3" ||
    (buffer[0] === 255 && (buffer[1] & 224) === 224);
  const mp4 = buffer.toString("ascii", 4, 8) === "ftyp";
  const webm = buffer.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]));
  const allowed = wav
    ? ["audio/wav", "audio/x-wav"]
    : mp3
      ? ["audio/mpeg", "audio/mp3"]
      : mp4
        ? ["audio/mp4", "audio/x-m4a"]
        : webm
          ? ["audio/webm"]
          : [];
  if (!allowed.includes(file.type) || (limits.wavMp3Only && !wav && !mp3))
    throw new HttpError(
      400,
      "Use PNG, JPEG, WebP, WAV, MP3, M4A or WebM with matching file contents.",
    );
  const metadata = await parseBuffer(
    buffer,
    { mimeType: file.type },
    { duration: true },
  );
  if (
    !metadata.format.numberOfChannels ||
    metadata.format.trackInfo.some((track) => track.type === TrackType.video)
  )
    throw new HttpError(400, "Choose an audio-only recording.");
  if (
    !metadata.format.duration ||
    !Number.isFinite(metadata.format.duration) ||
    metadata.format.duration > (limits.maxDuration || 120)
  )
    throw new HttpError(
      400,
      limits.maxDuration
        ? "Audio must have a readable duration of 30 seconds or less."
        : "Audio must have a readable duration of 2 minutes or less.",
    );
  return { kind: "audio" as const, buffer, mime: file.type };
}
