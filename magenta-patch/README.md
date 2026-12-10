# Magenta Patch

Fill the hidden areas behind cut parts in a layered PSD. You cut the parts yourself; this page paints what is behind them.

1. Cut the parts in Clip Studio Paint (or any app that saves PSD).
2. On each part layer, paint the area that is covered by other parts with one marker colour (default **#FF00FF**, R255 G0 B255), any brush, 100% opacity, on that same layer. If your art already uses that colour (pink or purple hair, for example), mark with another colour such as cyan or yellow and choose it in the **Patch colour** panel (swatches, hex, colour picker, or pick it straight from the preview).
3. Save as an 8-bit RGB PSD and open it in `index.html` (or the GitHub Pages link).
4. Every marked area is filled with colours continued from that layer. The **Layers** panel lists every layer with its folders: use the eye to show or hide a layer in the preview, click a name to view that layer on its own, and switch Before/After to compare. Then download the patched PSD.

**Fill style**: *Blend with surrounding colours* (default) continues the shading around the marked area and leaves out lines and hard edges; *One main colour* fills with the layer's most common nearby colour only (useful when a strap or trim beside the mark should not spread in).

Layer names, order, folders, blend modes and clipping are kept. Runs entirely in the browser; nothing is uploaded.

**Colour dots** (option): paint a small dot of the colour you want inside a marked area, in any colour except the marker. With *Use colour dots inside marked areas* on, the patch takes that colour around the dot and blends it out to the edges. Useful for big marked areas and for parts that are completely hidden.

Without dots, layers whose part is completely hidden (for example teeth behind lips) have no colour to sample; they are marked as failed and keep their marker.

Only colours within the chosen tolerance of the marker are treated as marks; layers with fewer than 16 matching pixels are ignored.

## Development
Edit the files in `src/`, then run `python3 magenta-patch/build.py` to rebuild `index.html`. Quick check without a browser: `node magenta-patch/tests/fill_test.js`.

**Fill styles**: *Stretch in from the edges* (default) pulls the colours on each side of a marked area straight in, so they meet in the middle between the sides and strands of hair keep their direction; *Blend with surrounding colours* gives a smoother, softer fill; *One main colour* uses only the most common nearby colour.
