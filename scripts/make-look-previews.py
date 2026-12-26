"""The camera picker's pictures: one raw frame through every look's LUT, into assets/looks.

Run after make-luts.ts:  node scripts/make-luts.ts && python3 scripts/make-look-previews.py
Needs Pillow and numpy. The frame is the "before" from the Examples page, as the phone shot it.
"""
import glob
import os

import numpy as np
from PIL import Image

FRAME = 'assets/examples/rooftop_before.jpg'
CROP = (140, 50, 392, 365)
SIZE = (400, 500)


def cube(path):
    rows = [line.split() for line in open(path) if line[:1].isdigit()]
    n = round(len(rows) ** (1 / 3))
    return np.array(rows, dtype=np.float32).reshape(n, n, n, 3)  # blue, green, red


def through(table, rgb):
    n = table.shape[0]
    x = rgb[..., ::-1] * (n - 1)
    i = np.minimum(x.astype(int), n - 2)
    f = x - i
    out = 0
    for corner in range(8):
        step = np.array([corner >> 2 & 1, corner >> 1 & 1, corner & 1])
        weight = np.prod(np.where(step == 1, f, 1 - f), axis=-1, keepdims=True)
        at = i + step
        out = out + weight * table[at[..., 0], at[..., 1], at[..., 2]]
    return out


frame = Image.open(FRAME).convert('RGB').crop(CROP).resize(SIZE, Image.LANCZOS)
raw = np.asarray(frame, dtype=np.float32) / 255
frame.save('assets/looks/natural.jpg', quality=86)
for path in sorted(glob.glob('assets/luts/*.cube')):
    name = os.path.splitext(os.path.basename(path))[0]
    Image.fromarray((np.clip(through(cube(path), raw), 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'assets/looks/{name}.jpg', quality=86)
    print(f'assets/looks/{name}.jpg')
