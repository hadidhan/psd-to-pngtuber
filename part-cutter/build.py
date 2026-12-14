# Rebuild part-cutter/index.html from part-cutter/src/ (run from the repo root or this folder: python3 build.py)
# The PSD reader/writer and the patch fill are shared with Magenta Patch (magenta-patch/src/core.js).
import os
here = os.path.dirname(os.path.abspath(__file__))
rd = lambda p: open(os.path.join(here, p), encoding='utf-8').read()
s = rd('src/shell.html').replace('/*CORE*/', rd('../magenta-patch/src/core.js')).replace('/*APP*/', rd('src/automarks.js') + '\n' + rd('src/app.js'))
# the Web Worker's source (heavy jobs) sits in the page as text, so the worker can be made offline from a Blob
s = s.replace('/*WORKER*/', rd('../magenta-patch/src/core.js') + '\n' + rd('src/automarks.js') + '\n' + rd('src/worker.js'))
open(os.path.join(here, 'index.html'), 'w', encoding='utf-8').write(s)
print('part-cutter/index.html rebuilt')
