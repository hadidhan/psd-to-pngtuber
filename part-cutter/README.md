# Part Cutter

Cut a drawing into parts and patch what is hidden behind them, in one page. Runs entirely in the browser; nothing is uploaded.

1. **Open** a PSD (8-bit RGB) or a single PNG/JPG. **Add image** puts more PNGs in as new layers.
2. Layers that belong to one part still separate? Select them in **Layers** (Ctrl+click / Shift+click) and click **Merge**. One layer selected: Merge joins it with the layer below. A selected folder is merged into one layer. Clipping, opacity and blend modes are baked in; hidden layers are left as they are.
3. Click the layer to cut from and select a part:
   - **Lasso** (L): drag around the part.
   - **Polygon** (P): click points; click the first point, double-click or press Enter to close.
   - **Rectangle** (M) and **Selection pen** (S, a round brush that paints a selection).
   - **Stabilizer** style **Weighted rubber band** (default, like Clip Studio: pulled fast the line is held back, then chases smoothly without the shaking and comes in to the pen when you stop; a higher level is heavier), **Light band (old)** or **Follow the path**. Strength 0–30:
   - Rubber band details (0–10, in the ⋯ menu next to the tool options in the top bar) works in three steps: a jitter filter (the 1€ filter: strong smoothing when the pen moves slowly, almost no lag when it moves fast), a rubber band (the line is pulled toward the pen like a spring; drawn fast it trails behind, up to 7 px per stabilizer step, held still it creeps in to the pen; the line ends where the pen is lifted), and a last smoothing of the finished line.
   - New / Add / Subtract (top bar), or hold Shift to add and Alt to subtract. Ctrl+A select all, Ctrl+D deselect, Ctrl+Shift+I invert.
4. Click **Cut** (Ctrl+X, or type a name and press Enter). The selected pixels move to a new layer just above, named from the box (or "Body part"). The area they leave in the original layer is painted with the marker colour (default **#FF00FF**). Cut as many parts as you need; a part cut from an already marked area keeps that marker too.
   - Optional: **Patch the layer below after each cut** patches the hole right away (one undo step covers the cut and the patch). Leave it off to cut everything first and patch once at the end.
   - **Already cut in your art app?** Select the part layer(s) and click **Mark the layer below this part**: the area each part covers is painted with the marker on the next visible, non-clipped layer under it (one undo step). To mark a different layer: select the part's pixels (Ctrl+click its thumbnail, or **From layer** in the selection tools), click the layer to mark, then **Fill selection with marker**. The marker only goes where that layer has pixels.
5. Fix the marker by hand where needed: **Marker brush** (B) adds it, **Eraser** (E) removes it (for example where the marker sticks out past the silhouette of the layer behind).
6. Click **Patch marked areas**. Every marked area is filled with colours continued from its own layer (the same fill as Magenta Patch: *Blend* or *One main colour*, optional colour dots). Switch **Before / After** to compare; **Patch again** reruns it with new settings.
7. **Download PSD**.

**Cut everything at once from rough marks (tab "From marks")**: type a part name and press Enter (or **+ Part**): a mark layer is added to a MARKS folder (shown at 50%). On a mark layer the Lasso, Polygon, Rectangle and Selection pen paint the mark instead of selecting (Subtract or Alt erases); the brush paints in the mark's colour. Cover the *whole* part, including what is hidden (that shape becomes the patch), and keep the edge close where the part is visible. Layer order = front to back (a new mark goes behind the selected one). **+ Shadow** adds a mark for a cast shadow: it is patched away from the part it falls on and kept in a hidden "… shadow" layer. Click **Auto cut from MARKS**. **Edges → Snap to lines** (default): near the edge of each mark the cut moves to the nearest contrast line and keeps it as the outline; where there is no line the mark is only made a few px smaller (**Shrink**), its shape kept. **Exactly my marks**: cut and patch with the marks as painted, made **Shrink** px smaller all round (curves stay curved, sharp tips stay sharp). Each part's hidden bit (its mark where parts in front cover it) is patched. Art no mark covers goes to "Unmarked"; a flat background layer is left out. The old layers go into a hidden folder "Before auto cut"; one undo reverts everything. MARKS / SHADOW folders made in your art app work the same way.

Also: **Canvas size** with a 9-point anchor and **Keep ratio** (layers are moved, not cropped), folders, drag-to-reorder, rename (double-click), duplicate, delete, opacity, clipping, and undo/redo for everything (Ctrl+Z, Ctrl+Shift+Z). Scroll to zoom, hold Space (or the Hand tool) to move the view. Keyboard like Clip Studio Paint: **Shift+Space+drag** rotates the view, **Ctrl+Space+drag** zooms (click to zoom in, Alt+Ctrl+Space+click to zoom out), **Ctrl+Shift+click** makes the layer under the pointer the active layer. On a tablet (iPad), two fingers move, zoom and rotate the view (snaps to straight angles; the ⟲ button or Fit straightens it); Apple Pencil or one finger draws. To select several layers on a tablet, swipe a layer to the right (like Procreate) or turn on **Select several** and tap.

Pick a marker colour that does not appear in the art (pink hair: use cyan): the swatches, colour picker, hex box and eyedropper sit under the tools on the left. The colour is shared with Magenta Patch on the same site.

Layout: top bar has file, undo, canvas size and the active tool's options (⋯ holds stabilizer, From layer, Select all, Deselect, Invert and **Draw with Apple Pencil only**: fingers then only move, zoom and rotate the view and a resting palm is ignored). Right side: Patch, then Cut (tab 1: name + Cut; tab 2 "Mark under parts"; tab 3 "From marks"), then Layers. Dark mode by default; the ☀ button switches to light.

## Development
Edit `src/shell.html` (markup, CSS), `src/app.js` (UI) and `src/automarks.js` (auto cut from marks), then run `python3 part-cutter/build.py` to rebuild `index.html`. The PSD reader/writer and the fill come from `magenta-patch/src/core.js`, so rebuild this page after changing that file too.

Test in headless Chromium (Playwright): `node part-cutter/tests/cut_test.js` (also `keys_test.js`, `autocut_test.js`, `automarks_test.js`, `leftover_test.js`); `node part-cutter/tests/gap_test.js` runs without a browser.

**Stabilizer** (in ⋯ / tool options): 0 is off, 1–10 smooths the line, 11–30 is heavy: the line trails further behind the pen and is pulled in slowly, like dragging a weight on a rubber band.

**Fill styles**: *Stretch in from the edges* (default) pulls the colours on each side of a marked area straight in, so they meet in the middle between the sides and strands of hair keep their direction; *Blend with surrounding colours* gives a smoother, softer fill; *One main colour* uses only the most common nearby colour.

## More
- **Marks for one layer only**: inside MARKS, make a folder with the same name as a layer of the art (e.g. `Mask`). Its marks cut and patch only that layer; everything else is cut from the other layers. The result has one folder per layer.
- **Layer buttons** are icons: hover for the name, or long-press on iPad. Includes **Rename** and **Ungroup**.
- **iPad**: tap with two fingers to undo, three fingers to redo.
- **Offline and kept work**: after one visit online the page also opens offline (and can be added to the home screen). Your work is kept in this browser while you work; next time the start screen offers **Continue**.

- **Close gap** (From marks, Snap to lines): lineart breaks up to this many px are treated as closed, so a cut does not leak through a small opening, like "Close gap" in CSP.
- **Expand / shrink** (From marks, -64..64 px): makes every cut part a little bigger (to sit under the lineart) or smaller, after the snap.
- **Remove leftovers** (R): a background-eraser brush for stray bits on a part. Tolerance and hardness; **Contiguous** only erases what is connected to the brush centre (it never jumps across a line); sample the colour once or under every dab; **Protect** keeps one colour (e.g. the lineart).
- **Pen pressure changes brush size** (⋯ menu, on by default): brush, eraser and remove-leftovers follow pen pressure. A dropped reading keeps the last pressure and changes are smoothed, so there is no sudden full-size dab. Held still, the stabilized line comes in until it touches the pen.
- **Speed**: snapping, building parts and patching run in background workers (the page stays responsive); part masks are kept in 256 px tiles, so full or empty areas cost almost no memory (helps on iPad).
- **Outline of the active mark** (⋯ menu, on by default): with no selection, the active mark layer shows its whole outline, also where marks above it cover it. Marks are shown at 50% as one picture, so paint under another mark is otherwise invisible, yet it still cuts.
- **Only this** (eye button in the layer bar): shows only the active layer, or everything inside the active folder. Pick another layer and the view follows it. It only changes what you see: the eye toggles stay as they are, and cutting and saving work as usual. Several picked layers (Select several) are all shown. On a mark layer only the other marks are hidden and the art stays visible, so you can mark one part at a time. Click again to show all layers.
