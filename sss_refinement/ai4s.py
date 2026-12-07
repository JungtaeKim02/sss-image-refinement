import re
from collections import Counter
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from .synth import KEEP, TILE

SUBSETS = ('train', 'test', 'extras/terrain')
HULL = 157.6
VAL_SHARE, VAL_SEED = .2, 11


def mask_boxes(mask):
    m = ((mask == 1) | (mask > 127)).astype(np.uint8)
    H, W = m.shape
    it = int(round(.009 * min(W, H)))
    d = cv2.dilate(m, np.ones((3, 3), np.uint8), iterations=it) if it else m
    n, lab = cv2.connectedComponents(d, connectivity=8)
    out = []
    for j in range(1, n):
        ys, xs = np.nonzero((lab == j) & (m > 0))
        x0, x1, y0, y1 = int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1
        if (x1 - x0) * (y1 - y0) >= 1.3e-4 * W * H and min(x1 - x0, y1 - y0) >= 4:
            out.append((x0, y0, x1, y1))
    return out


def load_gray(path):
    return np.asarray(Image.open(path).convert('L'), np.float32) / 255


def waterfalls(root):
    root = Path(root)
    rows = []
    for sub in SUBSETS:
        for p in sorted((root / sub / 'images').glob('*.png')):
            W, H = Image.open(p).size
            lab = root / sub / 'labels' / p.name
            boxes = mask_boxes(np.asarray(Image.open(lab))) if lab.exists() else []
            rows.append({'name': p.stem, 'path': p, 'width': W, 'height': H, 'boxes': boxes,
                         'wreck': re.sub(r'_[0-9]+$', '', p.stem), 'load': _Loader(p)})
    labelled = [r for r in rows if r['boxes']]
    count = Counter(r['wreck'] for r in labelled)
    val, n = set(), 0
    for w in np.random.default_rng(VAL_SEED).permutation(sorted(count)):
        if n >= VAL_SHARE * len(labelled):
            break
        val.add(str(w))
        n += count[w]
    for r in rows:
        r['role'] = 'seabed' if not r['boxes'] else ('val' if r['wreck'] in val else 'test')
    return rows


class _Loader:
    def __init__(self, path):
        self.path = path

    def __call__(self):
        return load_gray(self.path)


def tiles_of(h):
    ys = list(range(0, max(1, h - TILE + 1), TILE))
    if h > TILE and ys[-1] + TILE < h:
        ys.append(h - TILE)
    return [(y, x) for y in ys for x in (0, TILE)]


def clip_boxes(boxes, y0, x0, th):
    out = []
    for bx0, by0, bx1, by1 in boxes:
        cx0, cy0, cx1, cy1 = max(bx0, x0), max(by0, y0), min(bx1, x0 + TILE), min(by1, y0 + th)
        if cx1 > cx0 and cy1 > cy0 and (cx1 - cx0) * (cy1 - cy0) >= KEEP * (bx1 - bx0) * (by1 - by0):
            out.append((cx0 - x0, cy0 - y0, cx1 - x0, cy1 - y0))
    return out


def hull_boxes(boxes):
    return [b for b in boxes if ((b[2] - b[0]) * (b[3] - b[1])) ** .5 >= HULL]
