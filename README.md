# PSD to PNGTuber+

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

Not supported: layer effects (e.g. border), 16-bit files, CMYK.

## Develop
Source lives in `src/`. After editing, run `python3 build.py` to regenerate `index.html`.
Test: `python3 tests/make_test_psd.py test.psd && node tests/parse_test.js test.psd`
