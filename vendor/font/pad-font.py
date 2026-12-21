import sys
from fontTools.ttLib import TTFont
src, dst = sys.argv[1], sys.argv[2]
f = TTFont(src)
loca = f['loca']
odd = sum(1 for i in range(len(loca) - 1) if (loca[i + 1] - loca[i]) % 2)
print('glyphs', len(loca) - 1, 'odd-length glyph records in source:', odd)
f['glyf'].padding = 4   # every glyph record padded to 4 bytes -> fontkit short-loca subsets stay correct
f.save(dst)
g = TTFont(dst); l = g['loca']
print('odd after:', sum(1 for i in range(len(l) - 1) if (l[i + 1] - l[i]) % 2))
