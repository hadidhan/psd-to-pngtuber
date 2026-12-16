# PSD to PNGTuber+ / PNGTube Remix

Turn a layered Clip Studio Paint PSD into full-canvas PNG parts and a ready-to-load PNGTuber Plus `.save` avatar, in one step. Runs entirely in the browser; nothing is uploaded.

## Use it
Open `index.html` (or the GitHub Pages link) in Chrome or Edge.

1. In Clip Studio Paint, make every layer you want to use visible (including closed eyes and open mouth). Hidden layers and folders are skipped.
2. Save with **File › Save duplicate › .psd**.
3. Drop the PSD onto the page, review the parts and their mouth/eye settings, then download the ZIP.
4. In PNGTuber Plus edit mode, press **Esc**, open the `Model` folder, extract the ZIP there, then **Load** the `.save` file.

## What it handles
- 8-bit RGB PSD and PSB, RLE and ZIP compression
- Folders, clipping layers, layer masks, opacity and common blend modes
- Part grouping: top-level folders/layers, innermost folders, or every layer
- Auto-detects open/closed eyes and mouth from layer names (English, Indonesian, Japanese)
- Translates Indonesian (and default Japanese CSP) layer names to English offline, part first ("Rambut depan" → "Hair Front", "Bayangan rambut" → "Hair Shadow"); names stay editable and the toggle can be turned off
- Files are numbered in layer order (`01_Body.png`, `02_Eyes Closed.png`) so they are easy to recognise in PNGTuber+; in "Each layer" mode the parent folder is added (`Hair Front - Lineart`)

Not supported: layer effects (e.g. border), 16-bit files, CMYK.

## Auto-rig
With **Auto-rig** on, the `.save` is pre-rigged from layer names and shapes:
- **Parents**: face parts, hair, ears, horns and headwear hang from the head; head, arms, legs, tail, wings and clothing from the body; hands from the arm on the same side; held props from the nearest hand.
- **Anchors**: each joint is placed where the part meets its parent (neck, shoulders, wrists, tail base, ear base); hair and dangling items pivot from their top edge.
- **Motion**: body breathes (squash + slow bob), head and limbs get a light sway, hair/tail/wings sway, left and right sway in opposite directions.
Every parent and motion can be changed in the table before downloading.

### Rig: Eyes and mouth only (default)
Only the eyes and mouth are rigged; parents, motion and layering are left to you.
- **Iris / Pupil** (also `Irish`): clipped in CSP to the sclera / eye white, or not, it becomes a child of the sclera it overlaps, the sclera clips it (PNGTuber+ `clipped`, Remix `clip`), and in Remix it follows the mouse (about 6% of the sclera's width, 9% of its height).
- Closed eyes, open/closed mouth from the names (Mouth / Eyes columns). Parts of an eye folder blink (Remix: the folder; PNGTuber+: each part).
- **PSD folders are kept**: every visible folder becomes a folder in the app (Remix folder sprites; in PNGTuber+ an empty sprite), in the same order, and each part hangs from its folder. A folder's anchor is the centre of its parts.
- Every part's anchor sits on its own pixels. Choose **Full auto-rig** for parents and motion as described below.

PNGs are made when you download, so changing the output size or the export target is instant. Layer depth (z) is not set (0 everywhere): the PSD order is kept in the tree and the rest is up to you.

### Add new layers to an existing .pngRemix
Load the PSD, then pick your edited `.pngRemix` under **Add new layers to an existing PNGTube Remix model**. Parts already in the file (matched by name, PSD or translated, and folder; duplicates by position) are unticked; the new ones are ticked. **Download updated .pngRemix** adds only those:
- Position: the PSD-to-Remix scale and shift are measured on the shared layers (median), so a model moved or exported at another size still lines up.
- Parent: the parent of a part in the same PSD folder that is already in the file, else a Remix folder with the PSD folder's name, else the top level. An iris/pupil goes under its sclera and follows the mouse.
- Order: right after its nearest PSD neighbour below (and that neighbour's children), else before the one above; depth (z) copied from that neighbour.
- Nothing already in the file changes: existing sprites, images, settings and hotkeys are written back byte for byte (the reader/writer round-trips his files exactly). Rotation and scale of a parent are not taken into account (a note lists parts placed under one).

### Animated mouth
A folder named **Animated Mouth** (also `Mouth Animation`, `Mulut Animasi`) holds one mouth shape per layer or folder (layers clipped onto a shape stay with it; hidden shapes count). Shapes are numbered by a leading number in their names (`1_closed` … `5_wide`), otherwise top to bottom. They become one sprite-sheet strip, frames side by side, all cropped to the same box (+ padding), in the order set under **Mouth order** (default `2,1,3,1,4,1,5,2,5,5,3,1,4,4`, as in the PSD to Mouth Strip page) at **Mouth fps** (default 8): PNGTuber+ `frames` / `animSpeed`, Remix `hframes` / `animation_speed` with **Advanced Lip Sync** on (`advanced_lipsync`): Remix picks one of the 14 frames from the voice instead of looping, so the order is a frame-per-sound map and should stay 14 long. It shows while talking (Mouth column).

### Auto parents, no merge
- **Nothing is merged**: every visible layer is its own part. Merge in Clip Studio Paint what should be one part.
- **Clipping layers** are drawn into the layer they clip (the table says "includes N clipped layers"). Tick **Keep clipping layers separate** to make each one its own part, a child of the layer it clips, which clips it in PNGTuber+ (`clipped`) and Remix (`clip`). That layer then clips all of its children.
- **Parents, strongest first**:
  1. A layer named `base`, named like its folder, or `<folder> base` is the parent of everything in that folder (and hangs from the base above).
  2. The layer name: eyes, mouth, hair, ears, horns, headwear go to the head; hands to the arm on the same side; props to the nearest hand. A head part kept in an outer folder for layering (Hair Back inside Body, outside Head) still goes to the head.
  3. The folder names: a layer with no clue in its own name inside a *Head* / *Kepala* folder is a head part, inside *Arm L* an arm part, and so on.
  4. The bigger part that covers most of it.
- Every parent can be changed in the table.

Anchors always sit on the part's own opaque pixels, also after resizing.

## PNGTube Remix
Pick **Export for: PNGTube Remix** to get a `.pngRemix` (Remix 1.4.5 format, images embedded and trimmed) with the same parenting and anchors, plus:
- **Eye folders**: a folder holding `Sclera`, `Pupil` or `Iris` (clipped onto the sclera in CSP or not) and `Eyelash` becomes a Remix folder that blinks; the sclera clips its children and the pupil/iris follows the mouse within the sclera.
- **Closed eyes / mouth**: from the Eyes and Mouth columns (blink, talk, open mouth).
- **Look at the mouse (front-facing model)**, scaled to the head size: the head shifts ±3% of its width (±2% of its height) and tilts ±0.05 rad toward the cursor; face parts and eye folders shift an extra ±2% for a parallax turn; front hair ±1%, back hair ±1% the opposite way. Hair, tail and accessories get rotational drag.
Folders that contain an eye folder are always opened so the eye parts stay separate.

## Output size
Use **Output size** to export smaller PNGs (75%, 50%, 37.5%, 25% of the canvas) when the files are too heavy. Downscaling is done in steps for clean edges, and the total PNG size is shown next to the part count.

## One drop zone
Drop a `.psd/.psb` or a `.pngRemix`. A PSD asks first: **PNGTuber+** or **PNGTube Remix** (it is read and its parts are built while you choose, and switching later is instant). For Remix pick **New model**, **Update art in a rigged model** or **Add new layers to a model**. A `.pngRemix` offers **Merge with another model** or **Update art from a PSD**. Dark / Light / Auto theme (shared with the other Hadi Works tools, `hw-theme`).

### Update art in a rigged model
Swaps the pictures inside your `.pngRemix` for the PSD's art, keeping the rig: only the picture bytes change, and every new picture has exactly the size of the old one, so nothing moves in Remix.
- Each picture is matched to a PSD layer by name (folder names in front are fine); when the name gives no good fit, every layer is tried by shape. You can pick another layer per row.
- The import scale is found from the matches (e.g. a model exported at 50%), then each picture is placed by comparing shapes; layers with clipping layers are tried with and without them.
- Rows are ticked when the fit is 90%+ (good) or 75-90% (check it); otherwise the old picture is kept. Shape-only matches are ticked only from 90%. Old / New / Difference previews.
- Animated mouth strips: each frame cell gets the mouth shape that fits it. Appendages: the new art is turned like the old picture. Animated GIF/APNG pictures are kept.

### Merge two models
Adds the ticked parts of a second `.pngRemix` into the first, inside one new folder (default: the second file's name), with fresh ids (parents, pictures, normal maps and IK targets remapped). The first model's settings, hotkeys and states are kept; extra states of the second model are cut. The result is checked (unique ids, every parent and picture present) before download.

## Wiggly tails and hair (Remix appendages)
Add `(Appendage)` to a layer name in Clip Studio Paint (`Tail (Appendage)`, `Hair strand (Appendage)`). In the PNGTube Remix export that part becomes an appendage (Remix's Wiggle Appendage), which swings with the model's movement:
- The base is the end nearest the rest of the character, the tip the point farthest from the base. The picture is turned so it lies flat (base left, tip right, as Remix needs) and **Angle** is set so it points the way it was drawn. Width and Length come from the picture.
- The movement comes from the length: a short appendage (about 10% of the canvas height) is quick and springy (4 segments, Stiffness 28, Momentum 20), a long one (45% or more) slow and graceful (8 segments, Stiffness 10, Momentum 9), blended in between.
- PNGTuber+ has no appendages, so there it stays a normal part. The page has a guide to every Wiggle setting for fine-tuning in Remix.

## Big files
- The PSD is read in a background worker, piece by piece: the layer list first, then only the pixels of the visible layers (the merged preview image and the thumbnail inside the PSD are never read). The page stays responsive while it reads.
- Each layer is kept only inside its own box of non-transparent pixels, cut to the canvas; each part is drawn on a canvas the size of its own box, not the whole canvas.
- PNGs are encoded in parallel by several background workers (one per CPU core, minus one) with the browser's own PNG encoder; without `OffscreenCanvas` the workers fall back to their own encoder (pako deflate). The pixels are the same either way.
- Before decoding, the page estimates the memory the file needs. A canvas larger than browsers allow (16384 × 16384 px in area, 32767 px per side) or a file needing more than about 4 GB (or half the device's memory) stops with a message saying what to change, instead of crashing the tab.

## Develop
Source lives in `src/`. After editing, run `python3 build.py` to regenerate `index.html`.
`src/worker_parse.js` (with `src/parser.js`) and `src/worker_png.js` (with `src/vendor/pako_deflate.min.js`, MIT/zlib licence in `src/vendor/PAKO_LICENSE.txt`) are embedded in the page as text and started as Web Workers, so the page stays one file that also works offline.
Test: `python3 tests/make_test_psd.py test.psd && node tests/parse_test.js test.psd`

## Also in this repo
- **[Part Cutter](part-cutter/)**: open a PSD, select a part, cut it to its own layer and patch what was behind it, then save the PSD. See `part-cutter/README.md`.
- **[Magenta Patch](magenta-patch/)**: paint the hidden area behind each cut part with #FF00FF, open the PSD, and the patches are filled for you. See `magenta-patch/README.md`.


### Fill gaps under soft edges
Tick **Fill gaps under soft edges** (in the export bar, or in Update art) when thin light lines show between parts in PNGTuber+ or Remix. Each part gets its colours pulled a few pixels under the soft edges of the parts in front of it, so nothing shows through the gaps. Off by default.


## Rig editor (new model)
After you open a PSD and choose PNGTuber+ or PNGTube Remix, the page becomes an editor: the rig tree on the left, the preview on the right.
- The tool sorts every layer into a rig tree from its name (template: Torso > Arms, Legs, Neck > Head Base > Ears, Face, Hair, Hoodie, Horns). Layers it cannot place wait in "Not recognised".
- Drag rows (edge = before/after, middle = inside), Ctrl/Shift+click or swipe right to pick several, Ctrl+G to group, right-click for all settings.
- Per part or folder: when it shows (eyes open/closed, silent/talking), Z (like Remix: +/- from its parent), motion role.
- Anchors: drag the dots in the preview; Ctrl+click sets the anchor of every picked row.
- Model check: lines drawn twice in two layers, loose specks.
- Test: follow the mouse, bounce, wiggle, blink, a sample sentence or your microphone.
