# Pippa artwork and font provenance

Pippa is the user-approved yellow pixel baby chick. The nine shipped transparent **48×48 PNGs** live in `public/illustrations/pippa-pixel/`: plain, curious, hop, bonnet, neckerchief, embroidery, satchel, ribbon and flower. Existing outfit IDs and rewards are unchanged. There is no runtime image generation or image CDN.

## Artwork

Created on 2026-10-22 with the built-in image generation tool, without a user API key or third-party generation script. The original baby-chick study used the user-selected [pixel-cat reference](https://i.pinimg.com/736x/2e/19/5f/2e195f07157cf8d1de1b606eaf927b9b.jpg) as an actual style input, changing the subject to an original chick. Reference ownership/license is not claimed; reference files remain ignored local studies, not shipped assets.

Exact prompts: [approved base study](pippa-pixel-base-prompt.txt) and [wardrobe edit](pippa-pixel-wardrobe-prompt.txt). The wardrobe edit used the inspected, approved chick sheet as its image target with transparent background requested. Both original sheets remain locally under `~/.codex/generated_images/01a15fcb-9b1d-7b10-b9e2-52e5c2af2990/`:

- Approved base: `exec-2a6350a2-bcec-4e6d-b3cb-5cbcb0b2e7e9.png`
- Wardrobe source: `exec-f33f8f67-420c-4baf-8183-b1290dc750b9.png`

Sharp cropped the generated sprites, used one common source-to-native scale (0.10), placed them on 48×48 canvases with a shared foot baseline (row 42; pleased hop row 40), removed partial-alpha fringe and quantized to eleven flat colors. Costumes were not independently stretched to fill their boxes. Final pixels have only alpha 0/255. Rendering uses nearest-neighbor/pixelated scaling at 192 px desktop, 144 px on standard mobile screens, and 96 px in active mobile quizzes and the wardrobe. These are normalized generated raster sprites, not a claim of hand-drawn pixel authorship. Previous rejected artwork is excluded from the shipped public bundle and retained only in local ignored archives. No separate third-party stock-art license is asserted for generated Pippa images.

## Canonical face correction — 2026-10-23

The native Gingham scarf (`neckerchief`) face is the authoritative source. [normalize-pippa-faces.mjs](../scripts/normalize-pippa-faces.mjs) records its exact 21×7 pixel patch at (14,23): solid 2×3 dark eyes, shared spacing and the same beak/blush pixels. Plain, curious and all neutral outfits use that identical patch. Hop keeps clean closed-eye arches while shifting the same beak/cheeks up two pixels with its existing pose. Three satchel strap pixels touching the patch are explicitly excluded.

This was a deterministic native-pixel correction, without another generation call: 180 face pixels changed, Gingham itself remained unchanged, and alpha/silhouette/outfit pixels were preserved. `npm run check:assets` checks every shipped face, dimensions and binary alpha. Run `node scripts/normalize-pippa-faces.mjs --write` after any future artwork export, then check again. The local original export pipeline now invokes that correction before producing its contact sheet. No scaling, blur or new palette colors are introduced by the face correction.

## Font

`public/fonts/Manrope.ttf` is locally hosted Manrope from the official `google/fonts` distribution, with Latin and Cyrillic coverage. Copyright 2018 The Manrope Project Authors. The complete SIL Open Font License 1.1 is included (trailing whitespace normalized) as [Manrope-OFL.txt](../public/fonts/Manrope-OFL.txt). The font is distributed under that license, independently of the application’s license. No runtime font CDN is used.
