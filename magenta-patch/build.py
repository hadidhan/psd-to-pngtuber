# Rebuild magenta-patch/index.html from magenta-patch/src/ (run from the repo root or this folder: python3 build.py)
import os
here = os.path.dirname(os.path.abspath(__file__))
rd = lambda p: open(os.path.join(here, p), encoding='utf-8').read()
s = rd('src/shell.html').replace('/*CORE*/', rd('src/core.js')).replace('/*APP*/', rd('src/app.js'))
open(os.path.join(here, 'index.html'), 'w', encoding='utf-8').write(s)
print('magenta-patch/index.html rebuilt')
