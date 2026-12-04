# Magenta Patch

Fill the hidden areas behind cut parts in a layered PSD. You cut the parts yourself; this page paints what is behind them.

1. Cut the parts in Clip Studio Paint (or any app that saves PSD).
2. On each part layer, paint the area that is covered by other parts with **#FF00FF** (R255 G0 B255), any brush, 100% opacity, on that same layer.
3. Save as an 8-bit RGB PSD and open it in `index.html` (or the GitHub Pages link).
4. Every magenta area is filled with colours continued from that layer. Check Before/After, click a layer to hide it and peek behind it, then download the patched PSD.

Layer names, order, folders, blend modes and clipping are kept. Runs entirely in the browser; nothing is uploaded.

Layers whose part is completely hidden (for example teeth behind lips) have no colour to sample; they are marked as failed and keep their magenta.

Avoid very bright pinks and purples in the artwork itself: colours close to #FF00FF are treated as marks.
