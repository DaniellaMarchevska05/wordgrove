/** Compose native reaction bases with explicit garment layers, never body diffs. */
import assert from "node:assert/strict";
import sharp from "sharp";
import { mkdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
const root = new URL("../public/illustrations/pippa-pixel/", import.meta.url);
const output = new URL("reactions-v1/", root);
const outfits = [
  "plain",
  "bonnet",
  "neckerchief",
  "embroidery",
  "satchel",
  "ribbon",
  "flower",
];
const write = process.argv.includes("--write");
assert(write || process.argv.includes("--check"), "Use --write or --check");
const palette = [
  "695567",
  "fff0af",
  "fff7db",
  "fa996b",
  "f7b2bb",
  "929e83",
  "737f68",
  "f5f1d4",
  "a8753f",
  "fbf7e8",
  "eaa78c",
];
const color = (buffer, x, y) =>
  buffer.subarray((y * 48 + x) * 4, (y * 48 + x) * 4 + 3).toString("hex");
const opaque = (buffer, x, y) =>
  x >= 0 && x < 48 && y >= 0 && y < 48 && buffer[(y * 48 + x) * 4 + 3] === 255;
const read = async (name) => {
  const { data, info } = await sharp(
    fileURLToPath(new URL(`${name}.png`, root)),
  )
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 48);
  assert.equal(info.height, 48);
  return data;
};
const sourceHashes = JSON.parse(
  await readFile(
    new URL("pippa-reaction-sources.json", import.meta.url),
    "utf8",
  ),
);
for (const name of [...outfits, "hop", "curious"])
  assert.equal(
    createHash("sha256")
      .update(await readFile(new URL(`${name}.png`, root)))
      .digest("hex"),
    sourceHashes[name],
    `${name}: approved source PNG changed`,
  );
const sources = Object.fromEntries(
  await Promise.all(
    [...outfits, "hop", "curious"].map(async (name) => [
      name,
      await read(name),
    ]),
  ),
);
const masks = {};
// Bounds name actual garment pieces; palette membership excludes yellow body/belly.
function piece(source, bounds, allowed, includeBorder = false) {
  const [left, top, right, bottom] = bounds;
  const pixels = new Map();
  const material = (x, y) =>
    opaque(source, x, y) && allowed.includes(color(source, x, y));
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++) {
      if (!opaque(source, x, y)) continue;
      const isBorder =
        includeBorder &&
        color(source, x, y) === "695567" &&
        [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ].some(
          ([nx, ny]) =>
            nx >= left &&
            nx <= right &&
            ny >= top &&
            ny <= bottom &&
            material(nx, ny),
        );
      if (material(x, y) || isBorder) pixels.set(`${x},${y}`, [x, y]);
    }
  return [...pixels.values()];
}
const cream = ["fff7db", "f5f1d4", "fbf7e8"],
  sage = ["929e83", "737f68"];
function scarfFront(source) {
  const pixels = [];
  // Explicit triangular clothing envelope excludes stray donor wing/body pixels.
  const rows = [
    [30, 14, 34],
    [31, 14, 34],
    [32, 15, 34],
    [33, 16, 32],
    [34, 18, 30],
    [35, 19, 29],
    [36, 21, 27],
    [37, 23, 25],
  ];
  for (const [y, left, right] of rows)
    for (let x = left; x <= right; x++)
      if (opaque(source, x, y) && color(source, x, y) !== "fff0af")
        pixels.push([x, y]);
  return pixels;
}
function garmentPieces(name) {
  const source = sources[name];
  if (name === "plain") return [];
  if (name === "bonnet" || name === "ribbon") {
    const binding = name === "ribbon" ? ["fa996b", "eaa78c", "f7b2bb"] : [];
    return [
      {
        name: "cap-and-side-bow",
        pixels: piece(
          source,
          [8, 10, 39, 27],
          [...cream, ...sage, ...binding],
          true,
        ),
        correctY: -1,
      },
      // These are actual garment contour/interior pixels, not donor body fill.
      {
        name: "cap-edge-and-bow-interior",
        pixels:
          name === "ribbon"
            ? [
                [40, 19],
                [40, 20],
                [40, 21],
                [40, 24],
                [40, 25],
                [37, 22],
              ]
            : [
                [40, 21],
                [40, 22],
                [40, 23],
              ],
        correctY: -1,
      },
      {
        name: "left-ties",
        pixels: piece(
          source,
          [12, 30, 18, 34],
          name === "ribbon" ? binding : sage,
        ),
        correctY: -2,
      },
      {
        name: "right-ties",
        pixels: piece(
          source,
          [30, 30, 35, 35],
          name === "ribbon" ? binding : sage,
        ),
        correctY: -2,
      },
    ];
  }
  if (name === "neckerchief" || name === "embroidery")
    return [
      { name: "scarf-front", pixels: scarfFront(source), correctY: -2 },
      {
        name: "knot",
        pixels: piece(source, [35, 27, 41, 31], [...cream, ...sage], true),
        correctY: -2,
      },
      {
        name: "knot-tail",
        pixels: piece(source, [35, 32, 39, 33], sage),
        correctY: -2,
      },
    ];
  if (name === "satchel")
    return [
      {
        name: "strap",
        pixels: piece(source, [16, 29, 34, 34], ["a8753f"]),
        correctY: -2,
      },
      {
        name: "book-bag",
        pixels: piece(source, [11, 32, 23, 38], ["a8753f", "fa996b", ...cream]),
        correctY: -2,
      },
    ];
  return [
    {
      name: "daisy",
      pixels: piece(
        source,
        [27, 14, 37, 21],
        [...cream, "fa996b", "eaa78c"],
        true,
      ),
      correctY: -1,
    },
  ];
}
if (write) await mkdir(output, { recursive: true });
for (const outfit of outfits)
  for (const verdict of ["correct", "incorrect"]) {
    const base = sources[verdict === "correct" ? "hop" : "curious"];
    const composed = Buffer.from(base),
      mask = new Set();
    const top = verdict === "correct" ? 21 : 23;
    const strapException = (x, y) =>
      outfit === "satchel" && x >= 31 && x <= 33 && y === top + 6;
    const inFace = (x, y) => x >= 14 && x <= 34 && y >= top && y < top + 7;
    for (const layer of garmentPieces(outfit))
      for (const [x, y] of layer.pixels) {
        // Neutral face pixels are never part of a garment layer.
        if (
          x >= 14 &&
          x <= 34 &&
          y >= 23 &&
          y < 30 &&
          !(outfit === "satchel" && x >= 31 && x <= 33 && y === 29)
        )
          continue;
        const py = y + (verdict === "correct" ? layer.correctY : 0),
          px = x;
        if (inFace(px, py) && !strapException(px, py)) continue;
        assert(px > 0 && px < 47 && py > 0 && py < 47, "Garment clipped");
        const target = (py * 48 + px) * 4,
          from = (y * 48 + x) * 4;
        sources[outfit].copy(composed, target, from, from + 4);
        mask.add(target);
      }
    // Transparent pixels enclosed inside a garment are export defects.
    const exterior = new Set(),
      queue = [];
    for (let y = 0; y < 48; y++)
      for (let x = 0; x < 48; x++)
        if (
          (x === 0 || x === 47 || y === 0 || y === 47) &&
          !opaque(composed, x, y)
        ) {
          exterior.add(y * 48 + x);
          queue.push([x, y]);
        }
    for (let i = 0; i < queue.length; i++)
      for (const [nx, ny] of [
        [queue[i][0] - 1, queue[i][1]],
        [queue[i][0] + 1, queue[i][1]],
        [queue[i][0], queue[i][1] - 1],
        [queue[i][0], queue[i][1] + 1],
      ])
        if (
          nx >= 0 &&
          nx < 48 &&
          ny >= 0 &&
          ny < 48 &&
          !opaque(composed, nx, ny) &&
          !exterior.has(ny * 48 + nx)
        ) {
          exterior.add(ny * 48 + nx);
          queue.push([nx, ny]);
        }
    for (let y = 0; y < 48; y++)
      for (let x = 0; x < 48; x++)
        assert(
          opaque(composed, x, y) || exterior.has(y * 48 + x),
          `${outfit}-${verdict}: enclosed alpha hole at ${x},${y}`,
        );
    if (outfit === "ribbon" || outfit === "bonnet") {
      const points =
        outfit === "ribbon"
          ? [
              [40, 19],
              [40, 20],
              [40, 21],
              [40, 24],
              [40, 25],
              [37, 22],
            ]
          : [
              [40, 21],
              [40, 22],
              [40, 23],
            ];
      for (const [x, y] of points) {
        const py = y - (verdict === "correct" ? 1 : 0);
        assert(
          composed
            .subarray((py * 48 + x) * 4, (py * 48 + x) * 4 + 4)
            .equals(
              sources[outfit].subarray((y * 48 + x) * 4, (y * 48 + x) * 4 + 4),
            ),
          `${outfit}: clipped garment contour/interior`,
        );
      }
    }
    let foot = 0;
    for (let y = 0; y < 48; y++)
      for (let x = 0; x < 48; x++)
        if (opaque(composed, x, y)) foot = Math.max(foot, y);
    assert.equal(
      foot,
      verdict === "correct" ? 40 : 42,
      `${outfit}: pose baseline changed`,
    );
    const key = `${outfit}-${verdict}`;
    masks[key] = [...mask].map((i) => [(i / 4) % 48, Math.floor(i / 4 / 48)]);
    for (let y = 0; y < 48; y++)
      for (let x = 0; x < 48; x++) {
        const i = (y * 48 + x) * 4;
        assert([0, 255].includes(composed[i + 3]), `${key}: partial alpha`);
        if (composed[i + 3])
          assert(
            palette.includes(color(composed, x, y)),
            `${key}: unexpected color`,
          );
        if (!mask.has(i))
          assert(
            composed.subarray(i, i + 4).equals(base.subarray(i, i + 4)),
            `${key}: non-garment pose changed`,
          );
        if (inFace(x, y) && !strapException(x, y))
          assert(
            composed.subarray(i, i + 4).equals(base.subarray(i, i + 4)),
            `${key}: expression face changed`,
          );
      }
    const file = fileURLToPath(new URL(`${key}.png`, output));
    if (write)
      await sharp(composed, { raw: { width: 48, height: 48, channels: 4 } })
        .png()
        .toFile(file);
    else {
      const { data, info } = await sharp(file)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      assert.equal(info.width, 48);
      assert.equal(info.height, 48);
      assert(
        data.equals(composed),
        `${key}: differs from deterministic garment/pose composition`,
      );
    }
    console.log(
      `${key}: canonical pose/face/palette/mask verified (${mask.size} garment pixels)`,
    );
  }
// Sources are read-only. Existing neutral/base checks remain authoritative.
for (const name of Object.keys(sources))
  assert((await read(name)).equals(sources[name]), `${name}: source changed`);
if (write) {
  const { writeFile } = await import("node:fs/promises");
  const proof = new URL(
    "../test-artifacts/pippa-outfit-reactions/",
    import.meta.url,
  );
  await mkdir(proof, { recursive: true });
  await writeFile(
    new URL("garment-masks.json", proof),
    JSON.stringify(masks, null, 2) + "\n",
  );
  for (const verdict of ["correct", "incorrect"]) {
    const layers = [];
    for (let i = 0; i < outfits.length; i++) {
      const file = fileURLToPath(
        new URL(`${outfits[i]}-${verdict}.png`, output),
      );
      const x = (i % 4) * 240,
        y = Math.floor(i / 4) * 280;
      layers.push({
        input: await sharp(file)
          .resize(192, 192, { kernel: "nearest" })
          .png()
          .toBuffer(),
        left: x + 24,
        top: y,
      });
      layers.push({
        input: await sharp(file).png().toBuffer(),
        left: x + 96,
        top: y + 194,
      });
      layers.push({
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="36"><text x="120" y="26" text-anchor="middle" font-family="Arial,sans-serif" font-size="16" fill="#342f34">${outfits[i]} · ${verdict}</text></svg>`,
        ),
        left: x,
        top: y + 242,
      });
    }
    await sharp({
      create: { width: 960, height: 560, channels: 3, background: "#fafbf9" },
    })
      .composite(layers)
      .png()
      .toFile(fileURLToPath(new URL(`${verdict}-native-192.png`, proof)));
  }
}
console.log("14 reaction frames verified; all 9 source PNGs remain unchanged.");
