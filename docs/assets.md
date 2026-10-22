# Pippa artwork and font provenance

Pippa is the original pear-shaped chicken selected from the user’s A/B/C concept exploration. Final local assets are the nine transparent WebP files in `public/illustrations/pippa/`: plain, curious, hop, bonnet, neckerchief, embroidery, satchel, ribbon and flower. There is no runtime image generation or image CDN.

## Artwork

Created on 2026-10-22 with the built-in image generation tool, without a user API key or third-party generation script. The original concept used user-provided sticker references for broad simplicity/contour guidance; those reference images are retained only in ignored local concept files and are not distributed as product art. No reference-image license or ownership is claimed.

Exact production prompts are committed in [pippa-art-prompt.txt](pippa-art-prompt.txt) and [pippa-art-correction-prompt.txt](pippa-art-correction-prompt.txt). The correction restored two separate dot eyes while preserving the selected body/accessory identity. Some soft shading remains; these are generated raster illustrations, not a hand-drawn vector model.

Original corrected sheet retained locally:

`~/.codex/generated_images/01a15fcb-9b1d-7b10-b9e2-52e5c2af2990/exec-3809c0b3-f9bc-4726-a08d-a9d1f509ad6f.png`

Sharp extracted the nine cells, trimmed transparent margins and contained each in a 384×384 transparent WebP (quality 95). It did not repaint the artwork. Rejected fairy/map art is excluded from the delivered public assets. No separate third-party stock-art license is asserted for generated Pippa images.

## Font

`public/fonts/Manrope.ttf` is locally hosted Manrope, from the official `google/fonts` Manrope distribution, with Latin and Cyrillic coverage. Copyright 2018 The Manrope Project Authors. The complete SIL Open Font License 1.1 is included (trailing whitespace normalized) as [Manrope-OFL.txt](../public/fonts/Manrope-OFL.txt). The font is distributed under that license, independently of the application’s license. No runtime font CDN is used.
