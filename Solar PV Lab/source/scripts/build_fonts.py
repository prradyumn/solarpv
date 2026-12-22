#!/usr/bin/env python3
"""Build a bundled script font (assets/fonts/noto-*.woff2) from the full Noto variable font. Keep the WHOLE script block: a font cut
down to the letters used at one time breaks words later (noto-devanagari had no U+091E, so ज्ञ in जिज्ञासा fell apart).

  pip install fonttools brotli
  Download the full font from https://github.com/google/fonts/tree/main/ofl (e.g. notosansdevanagari/NotoSansDevanagari[wdth,wght].ttf), then
  python scripts/build_fonts.py NotoSansDevanagari[wdth,wght].ttf assets/fonts/noto-devanagari.woff2 0900-097F,1CD0-1CF9,200C-200D,20A8,20B9,20F0,25CC,A830-A839,A8E0-A8FF
  python scripts/build_fonts.py NotoSansGujarati[wdth,wght].ttf   assets/fonts/noto-gujarati.woff2   0A80-0AFF,0964-0965,200C-200D,25CC
  Then update the font's size in assets/asset-sizes.json.
Width is pinned to 100 and weight kept variable from 400 to 700 (the weights the app uses); all layout features (conjuncts) are kept.
"""
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset
src, out, spec = sys.argv[1:4]
uni = set()
for part in spec.split(','):
    a, _, b = part.partition('-'); uni.update(range(int(a, 16), int(b or a, 16) + 1))
import io
f = instancer.instantiateVariableFont(TTFont(src, lazy=False), {'wdth': 100, 'wght': (400, 700)})
buf = io.BytesIO(); f.save(buf); buf.seek(0); f = TTFont(buf, lazy=False)   # reload: the subsetter needs fully loaded tables
o = subset.Options(); o.layout_features = ['*']; o.name_IDs = ['*']; o.name_languages = ['*']; o.notdef_outline = True; o.hinting = False; o.flavor = 'woff2'
s = subset.Subsetter(o); s.populate(unicodes=uni); s.subset(f)
f.flavor = 'woff2'; f.save(out)
print(out, 'glyphs', len(f.getGlyphOrder()), 'cmap', len(f.getBestCmap()))
