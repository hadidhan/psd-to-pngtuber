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
| `part-cutter/` | Part Cutter: open, merge, select, cut parts with a marker, patch, save | `https://kusimi-lgtm.github.io/psd-to-pngtuber/part-cutter/` |

Both are single self-contained HTML pages built from `src/` files. Never edit an `index.html` by hand; edit `src/` and rebuild.

- Root tool: `python3 build.py` (sources in `src/`, tests in `tests/`).
- Magenta Patch: `python3 magenta-patch/build.py`, test with `node magenta-patch/tests/fill_test.js`.
- Part Cutter: `python3 part-cutter/build.py` (also pulls in `magenta-patch/src/core.js`, so rebuild it after changing core), test with `node part-cutter/tests/cut_test.js`, `keys_test.js`, `autocut_test.js` and `automarks_test.js` (Playwright, headless Chromium).

## Magenta Patch
Workflow: Hadi cuts parts manually in CSP, paints the area hidden behind other parts with a marker colour on each part layer, saves a PSD, opens it in the page, checks Before/After, and downloads the patched PSD. Everything runs in the browser; nothing is uploaded.

Files:
- `src/core.js`: PSD reader/writer (8-bit RGB, RLE/raw/ZIP, folders via `lsct`, unicode names via `luni`, clipping, opacity, blend), mask helpers, and the fill (`autofill`). It also still contains unused functions from earlier experiments (watershed, `refineRough`, `fillNearest`, `magicWand`); safe to keep, not wired to the UI.
- `src/app.js`: UI (open/patch/preview/layer list/export). `src/shell.html`: markup and CSS with `/*CORE*/` and `/*APP*/` placeholders.

How the fill works (`autofill`): marker pixels = within `tolerance` of the chosen colour (RGB distance), layers with fewer than 16 matches are ignored. Sources are the layer's own opaque pixels, trimmed a few px away from the mark. Colours are spread into the mark with a push-pull pyramid (smooth harmonic-like fill). Options:
- Fill style `stretch` (default since he asked: "pull the colours from each side straight in, meeting in the middle between the sides, not at the middle of the shape"): `stretchFill` gives every mark pixel the colour of its nearest clean edge pixel (exact Euclidean nearest via `nearestIndex`, on a crop around the mark), then blends a light blur near the edges with a wide blur deep inside by distance, so strands continue crisply and the seams where sides meet are soft. Old saved `blend` settings in Part Cutter are moved to `stretch` once (`fillV`).
- Fill style `blend`: all surrounding colours except high-gradient pixels (lines, hard edges), so shading continues and lineart does not smear. `main`: only the dominant colour family touching the mark (k-means in Lab), useful when a strap or trim beside the mark should not spread.
- Colour dots (off by default): islands of colour fully enclosed by the mark are used as strong sources, repainted, and the result is softened so a dot becomes a broad colour region. Lets him set the colour of big marked areas or fully hidden parts (teeth).
- `clean = 2`: source pixels within 2 px of the mark are repainted too (removes the antialiased fringe of the marker brush).
- A layer with nothing to sample (fully hidden, no dots) is reported as failed and keeps its marker.

UI decisions he asked for: marker colour is choosable (swatches, hex, colour picker, eyedropper from preview, tolerance slider; remembered in localStorage) because pink/purple hair was being caught by the old fixed magenta rule; a full layer panel with folders, eye toggles and a solo view; English UI; simple, few controls.

Tested on his model `Shade_1.psd` (5769x11523, 160 layers, not in the repo): 68 of 73 marked layers patched in about 20 s in Chrome; the failures were teeth/throat (fully hidden).

History, so it is not retried: automatic cutting (seeded watershed with Claude placing points, rough-selection refine, a Photoshop UXP plugin) worked technically but he found it too fiddly and the cuts did not match his own part choices. He settled on cutting manually and letting this tool do the patching. AI decomposition (See-through) needs an NVIDIA GPU with 8 GB+ VRAM; his laptop only has Intel UHD.

Stretch fill update: deep inside, the colour now comes from a push-pull (smooth) fill instead of a wide blur of nearest colours; plain surroundings (skin) get only a ~14 px crisp zone, striped ones (hair) keep the long stretch.

Possible next steps if he asks: per-layer re-patch with a different fill style; a brush to fix a patch inside the page.

## Part Cutter
His idea after Magenta Patch: a CSP-like page that only does cutting, so the marker is placed automatically. Flow: open PSD or PNG, merge layers that belong to one part, select a part, Cut (selected pixels go to a new layer just above; the hole in the original layer is painted with the marker colour via `source-atop`, alpha kept), repeat, then Patch (same `Core.autofill` as Magenta Patch) and download the PSD. Enter in the name box cuts. Option "Patch the layer below after each cut" (`T.autoPatch`, saved) runs `patchLayer(L)` on the source layer inside the same `edit()` as the cut, so one undo reverts both. Pastel UI (dark by default, light toggle), few controls, English. Layout he asked for: tool options in the top bar with a ⋯ popover (stabilizer, From layer, select all/deselect/invert, Apple Pencil only); marker colours under the tool strip on the left; right side Patch, then Cut with three tabs (Cut / Mark under parts / From marks), then Layers.

Files: `src/app.js` (everything else), `src/automarks.js` (auto cut from marks, no DOM), `src/shell.html`. Core is shared from `magenta-patch/src/core.js`.

From marks tab (his idea; `autoMarks()` / `addMark()` / `paintMark()` in app.js, `AutoMarks` in automarks.js):
- Marking in the page (he asked: reordering and colouring marks in CSP was too slow, and he wants it on iPad): "+ Part" (or Enter in the name box) adds a mark layer to a MARKS folder (made at the top, 50% opacity), placed behind the active mark; "+ Shadow" adds one to a SHADOW folder. On a mark layer the selection tools paint instead of selecting (`addSel` -> `paintMark`; Subtract/Alt erases), the brush paints in the mark's colour (`markColour`, `L.mc`, sampled from the pixels for marks loaded from a PSD). Order/names = the normal layer list. Marks made in CSP (MARKS / SHADOW folders) still work.
- Engine (Dec 2026, his idea after the colour-based engine made the chest strings ugly): the mark says what to cut; only near its edge does the cut move. `autoMarks()` renders the art at full size, then per part, front to back, on a crop around its mark: `AutoMarks.barriers()` finds contrast lines (L* darker than a grey closing by > max(7, 35% of the local L* range), so light or coloured lines count) and colour edges (Lab with L weighted 0.3, pixels 2 px apart, > 20: catches borders between colours of the same brightness, which grey alone misses); `snapShape()` floods from the mark's core (deeper than `reach`, 0.6% of the canvas, or 45% of the mark's thickness) and from outside the mark (beyond `reach`), both stopped by barriers. Only-inside -> part, only-outside -> not; both or neither (no line between) -> the mark shrunk by `shrink` px (default 3, setting), shape kept. Pockets closed by lines: by colour (part's flood vs outside's flood histograms; a tie, e.g. a cast shadow, = outside). Line strokes touching the inside are the part's outline (+ `edge` px past it, default 1). Thin marks (thickness <= max(3 line widths, 0.8 reach)): the part is the line strokes lying mostly inside the mark plus a closing between them (strings, brows, closed mouth). Pixels go to the frontmost part whose shape covers them; art left between shapes goes to the nearest part behind within a few px, else "Unmarked". No colour guessing and no automatic reordering anymore: his order is used as is. Old `analyze()` (colour histograms, order check) is still in automarks.js but not called.
- Option "Edges": Snap to lines (default) / Exactly my marks (`T.amEdge`, saved; shape = mark as painted). Shrink and Past-line px are settings (`T.amShrink`, `T.amEdgePx`).
- Per part (`buildPart`, shape passed as the mark): visible = own pixels; hidden = shape where a front part covers it (plus unmarked art deep inside), patched; parts behind are never painted over. Edge pixels against art behind get the line colour + alpha by darkness. Shadows as before (backmost part under the shadow mark).
- Tested on his `file_cut.psd` (31 marks): ~45 s snap / ~24 s exact in headless Chrome; back parts complete, chest strings clean, braid clean; the stacked parts differ from the art only along a few edges. Known: a mouth or eye mark drawn loosely on skin keeps that skin (no line there, so the mark decides); draw those tight.
- A flat background (bottom visible layer covering the canvas, one colour) is left out of the art (`findPaper`) and kept, as a copy, at the bottom of Parts.
- Tested on his `Cut.psd` (3800x5000, 10 marks + 1 shadow, white background): ~30 s in headless Chrome. Remaining weak spots: hidden areas take the mark's own shape (straight lasso edges show when parts move), loose marks still give big hidden blobs, small leftover slivers of cast shadow, unmarked art has no depth (tell him to mark everything, back hair too).
- Old engine (watershed + edge gate, IoU 0.940 on Shade with synthetic marks) was replaced because on his real marks the cut followed the marks, edges were jagged, and stray lines appeared.

Stabilizer style (`T.stabMode`, saved, `stabV: 2` migrates old saves): `spring` (default "Weighted rubber band", Dec 2026, after he explained his CSP video: pulled fast the line is held back first, then chases along a steady path ignoring shaking, and comes in until it touches the pen when still; higher = heavier). The pen goes through the 1€ filter, then the tip is a critically damped spring (second order, 2 ms steps): settling time 30 + 17 ms x level (level 10: 0.2 s, 30: 0.54 s), no overshoot; after the lift it keeps moving until it rests on the lift point. Tests: 16% of a sudden 300 px pull done after 35 ms at level 10, 0 px left when still, no overshoot, jitter 2.1 px -> 0.45 px. He disliked both earlier styles: `band` (old rubber band; "heavy" 11-30 too slow, 0-10 not comfortable) and `trail` ("Follow the path": felt like a plain delay); both are still in the Style menu.

iPad: a long press on the canvas selected the whole page as text (cut/copy menu). Fixed with `user-select:none` + `-webkit-touch-callout:none` on body (text boxes excepted), `selectstart`/`contextmenu` prevented outside text boxes, and any selection cleared on pointerdown in the stage.

Design notes:
- Document is a tree (`D.root`, top -> bottom, folders have `kids`). Layer pixels live in CPU canvases (`willReadFrequently`) with x/y offsets, not full-canvas.
- Preview: a composite of per-layer thumbnails (scale `TS`, longest side 2800) redrawn on change; when zoomed in, a sharp render of only the visible area from full-size layers after the view settles (`schedDet`). Clipping runs render in a temp the size of the base layer.
- Selection is a list of vector ops (`poly`, `line` with radius, `inv`; mode add/sub), rasterised only when cutting. Overlay: tint plus an outline made from the mask.
- Stabilizer (he asked for a "rubber band", the best known method): 1€ filter per axis (Casiez et al. CHI 2012; minCutoff = max(0.8, 8 - 0.7 x stab) Hz, beta 0.004) for jitter, then a spring toward the filtered point (tau = 14 ms x stab up to 10, then 140 + 35 ms per step) clamped to a band length of 7 px x stab up to 10, then 70 + 12 px per step, from the raw pen position (slider 0-30; 11-30 is the "heavy" range he asked for), stepped on a rAF tick so it keeps creeping in while the pen is still (the tick feeds the filter the current pen position), catch-up to the lift point on release, Chaikin at the end. Tests check: max stretch = band length, still -> within 0.2 px, jitter 2.2 px -> 0.4 px. CSP's and Procreate's exact algorithms are not public; their docs only describe behaviour (CSP stabilization + adjust by speed + post correction; Procreate StreamLine / Stabilization / Motion filtering).
- Undo: every change goes through `edit()` / `begin()+commit()`, except showing/hiding a layer (he asked: eye toggles are not undo steps, and `hidden` is not in `PROPS`, so undo/redo never changes visibility); an entry stores structure snapshots (node props incl. canvas refs, doc size, selection) and the pixel regions painted over. Capped at 60 entries / ~900 MB. Before/After after a patch is just undo/redo of the patch entry.
- Merge renders the chosen nodes with clipping/opacity/blend into one layer; hidden ones are left alone.
- Canvas size moves layers by the anchor (Keep ratio on by default); nothing is cropped.
- For parts he already cut in CSP: selection op `img` (a copy of a layer's alpha; Ctrl+click thumbnail or "From layer"), "Fill selection with marker" (`markIn`, only where the target has pixels), and "Mark the layer below this part" (each picked part marks the next visible, non-clipped layer below it in stack order).
- Drawing is split over three stacked canvases: `cvb` (art: checker + composite or sharp detail), `cvs` (selection tint/outline, built only when the selection changes and moved as a picture while the view moves, rebuilt 160 ms after it settles), `cv` (tool line, brush cursor; on top, gets the pointer events, only its last drawn area is cleared). `requestDraw('tool'|'sel'|'base')` marks one layer; no argument = all. Before this split every pointer move redrew everything, which made selecting lag badly on his iPad (measured: 17.5 s of script for 120 lasso moves before, 0.02 s after).
- View has rotation (`view.r`): `mat(k)` gives the canvas transform, `toDoc` / `setO` convert. The sharp detail render covers the doc-aligned box of the visible area and is drawn rotated.
- Keyboard like CSP (he asked for these): Space+drag pan, Shift+Space+drag rotate around the view centre (snaps near 0/90/180), Ctrl+Space+drag zoom (right/up = in; a click zooms 1.25x, Alt+click out), Ctrl+Shift+click makes the top visible layer with a pixel there the active layer (opens its folders). Held modifiers are tracked in `modShift`/`modCtrl` for the cursor. A bare Alt keydown/keyup is `preventDefault`-ed (capture on window) because on Windows releasing Alt alone sends focus to the browser menu.
- Touch: two-finger pan/pinch zoom/rotate (capture-phase pointer handlers, snaps within 4° of 0/90/180), a stroke in progress is dropped when the second finger lands. "Draw with Apple Pencil only" (`T.penOnly`, saved): a touch pointer pans instead of drawing, touches are ignored while a pen stroke is active (palm), and each interaction only follows the pointer id that started it. Layer list: swipe a row right (touch/pen) or the "Select several" toggle to multi-select, since iPad has no Ctrl/Shift. On iPad Safari, canvas memory is much tighter than desktop Chrome, so very big PSDs may fail there.

Tested with a synthetic 5769x11523 PSD (61 layers): open ~3 s, cut ~0.2 s, patch of a 5000x10500 layer ~18 s (headless Chromium).
