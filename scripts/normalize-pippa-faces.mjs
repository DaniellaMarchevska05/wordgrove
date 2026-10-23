/**
 * Deterministic native-pixel correction, sampled from the approved Gingham face.
 * Run with --write after exporting artwork; --check validates shipped assets.
 * No generation, rescaling, silhouette changes or outfit painting occurs here.
 */
import assert from "node:assert/strict";
import sharp from "sharp";
import { fileURLToPath } from "node:url";

const names = [
  "plain",
  "curious",
  "hop",
  "bonnet",
  "neckerchief",
  "embroidery",
  "satchel",
  "ribbon",
  "flower",
];
const folder = new URL("../public/illustrations/pippa-pixel/", import.meta.url);
const colors = {
  ".": [255, 240, 175, 255],
  D: [105, 85, 103, 255],
  O: [250, 153, 107, 255],
  P: [247, 178, 187, 255],
  C: [245, 241, 212, 255],
};
// Exact 21×7 native patch from neckerchief.png at (14,23), before correction.
// The cream pixel beside the orange beak and asymmetric blush match that source.
export const openFace = [
  ".....................",
  ".....DD........DD....",
  ".....DD........DD....",
  ".....DD..COO...DD....",
  ".PPP......OO......PP.",
  ".PP...............PP.",
  ".....................",
];
const closedFace = openFace.map((row) => row.replaceAll("D", ".").split(""));
for (const [x, y] of [
  [5, 1],
  [6, 1],
  [4, 2],
  [7, 2],
  [15, 1],
  [16, 1],
  [14, 2],
  [17, 2],
])
  closedFace[y][x] = "D";
const write = process.argv.includes("--write");
assert(process.argv.includes("--check") || write, "Use --write or --check");
let total = 0;
for (const name of names) {
  const path = fileURLToPath(new URL(`${name}.png`, folder));
  const { data, info } = await sharp(path)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 48);
  assert.equal(info.height, 48);
  const expected = Buffer.from(data);
  const face = name === "hop" ? closedFace : openFace;
  const top = name === "hop" ? 21 : 23;
  const mask = new Set();
  for (let y = 0; y < 7; y++)
    for (let x = 0; x < 21; x++) {
      const px = x + 14,
        py = y + top;
      // The satchel strap touches the bottom-right corner; it is NOT face data.
      if (name === "satchel" && py === 29 && px >= 31 && px <= 33) continue;
      const offset = (py * 48 + px) * 4;
      assert.equal(
        data[offset + 3],
        255,
        `${name}: face mask would change silhouette`,
      );
      mask.add(offset);
      expected.set(colors[face[y][x]], offset);
    }
  let changed = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (!data.subarray(i, i + 4).equals(expected.subarray(i, i + 4))) {
      assert(mask.has(i), `${name}: non-face pixel changed`);
      changed++;
    }
    assert.equal(expected[i + 3], data[i + 3], `${name}: alpha changed`);
    assert([0, 255].includes(expected[i + 3]), `${name}: partial alpha`);
  }
  if (write && changed)
    await sharp(expected, { raw: { width: 48, height: 48, channels: 4 } })
      .png()
      .toFile(path);
  else
    assert.equal(
      changed,
      0,
      `${name}: ${changed} inconsistent face pixels; run --write`,
    );
  total += changed;
  console.log(
    `${name}: ${write ? `${changed} corrected pixels` : "canonical face matches"}`,
  );
}
console.log(
  `${names.length} faces verified; ${total} ${write ? "corrected" : "inconsistent"} pixels; silhouette/alpha/outfits preserved.`,
);
