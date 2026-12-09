# CLAUDE.md

Notes for Claude Code working in this repo.

## Who and how
- Owner: Hadi, an illustrator who makes PNGtuber / VTuber models (Clip Studio Paint EX, PNGTuber Plus, PNGTube Remix). Talk to him in Indonesian; keep all UI text, READMEs and code comments in English.
- He is not a programmer. Explain changes in plain words, and test before saying something works.
- GitHub Pages serves this repo from `main`, so pushing to `main` publishes. Small, additive changes have gone straight to `main`; ask first before anything that changes how an existing tool behaves.

## Tools in this repo
| Folder | What it is | Live page |
|---|---|---|
| `/` (root) | PSD to PNGTuber+ / PNGTube Remix exporter | `https://kusimi-lgtm.github.io/psd-to-pngtuber/` |
| `magenta-patch/` | Magenta Patch: fills the hidden areas behind cut parts | `https://kusimi-lgtm.github.io/psd-to-pngtuber/magenta-patch/` |

Both are single self-contained HTML pages built from `src/` files. Never edit an `index.html` by hand; edit `src/` and rebuild.

- Root tool: `python3 build.py` (sources in `src/`, tests in `tests/`).
- Magenta Patch: `python3 magenta-patch/build.py`, test with `node magenta-patch/tests/fill_test.js`.

## Magenta Patch
Workflow: Hadi cuts parts manually in CSP, paints the area hidden behind other parts with a marker colour on each part layer, saves a PSD, opens it in the page, checks Before/After, and downloads the patched PSD. Everything runs in the browser; nothing is uploaded.

Files:
- `src/core.js`: PSD reader/writer (8-bit RGB, RLE/raw/ZIP, folders via `lsct`, unicode names via `luni`, clipping, opacity, blend), mask helpers, and the fill (`autofill`). It also still contains unused functions from earlier experiments (watershed, `refineRough`, `fillNearest`, `magicWand`); safe to keep, not wired to the UI.
- `src/app.js`: UI (open/patch/preview/layer list/export). `src/shell.html`: markup and CSS with `/*CORE*/` and `/*APP*/` placeholders.

How the fill works (`autofill`): marker pixels = within `tolerance` of the chosen colour (RGB distance), layers with fewer than 16 matches are ignored. Sources are the layer's own opaque pixels, trimmed a few px away from the mark. Colours are spread into the mark with a push-pull pyramid (smooth harmonic-like fill). Options:
- Fill style `blend` (default): all surrounding colours except high-gradient pixels (lines, hard edges), so shading continues and lineart does not smear. `main`: only the dominant colour family touching the mark (k-means in Lab), useful when a strap or trim beside the mark should not spread.
- Colour dots (off by default): islands of colour fully enclosed by the mark are used as strong sources, repainted, and the result is softened so a dot becomes a broad colour region. Lets him set the colour of big marked areas or fully hidden parts (teeth).
- `clean = 2`: source pixels within 2 px of the mark are repainted too (removes the antialiased fringe of the marker brush).
- A layer with nothing to sample (fully hidden, no dots) is reported as failed and keeps its marker.

UI decisions he asked for: marker colour is choosable (swatches, hex, colour picker, eyedropper from preview, tolerance slider; remembered in localStorage) because pink/purple hair was being caught by the old fixed magenta rule; a full layer panel with folders, eye toggles and a solo view; English UI; simple, few controls.

Tested on his model `Shade_1.psd` (5769x11523, 160 layers, not in the repo): 68 of 73 marked layers patched in about 20 s in Chrome; the failures were teeth/throat (fully hidden).

History, so it is not retried: automatic cutting (seeded watershed with Claude placing points, rough-selection refine, a Photoshop UXP plugin) worked technically but he found it too fiddly and the cuts did not match his own part choices. He settled on cutting manually and letting this tool do the patching. AI decomposition (See-through) needs an NVIDIA GPU with 8 GB+ VRAM; his laptop only has Intel UHD.

Possible next steps if he asks: per-layer re-patch with a different fill style; a brush to fix a patch inside the page; outline continuation along the hidden silhouette.
