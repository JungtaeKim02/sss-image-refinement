from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageFile

ImageFile.LOAD_TRUNCATED_IMAGES = True

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / 'models'
SIDE = 640
MIN_PIECE = 32
WIDEN = 2


def load_rgb(path, side=SIDE):
    im = Image.open(path).convert('RGB')
    W, H = im.size
    im.thumbnail((side, side), Image.LANCZOS)
    return np.asarray(im, np.float32) / 255, (W, H)


def save_rgb(img, path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.rint(np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)


def save_mask(mask, path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(mask.astype(np.uint8) * 255).save(path)


def snap(boxes, digits=2):
    return [tuple(round(float(v), digits) for v in b) for b in boxes]


def box_mask(shape, boxes):
    m = np.zeros(shape, bool)
    for x0, y0, x1, y1 in boxes:
        m[max(0, int(y0)):int(np.ceil(y1)), max(0, int(x0)):int(np.ceil(x1))] = True
    return m


def drop_small(m, min_area=MIN_PIECE):
    _, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
    keep = st[:, cv2.CC_STAT_AREA] >= min_area
    keep[0] = False
    return keep[lab]


def widen(m, r=WIDEN):
    return cv2.dilate(m.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1,) * 2)) > 0


def box_blur(a, k):
    return cv2.blur(a, (k, k), borderType=cv2.BORDER_REFLECT)


def yolo_lines(boxes, w, h):
    return [f'0 {(a + c) / 2 / w:.6f} {(b + d) / 2 / h:.6f} {(c - a) / w:.6f} {(d - b) / h:.6f}' for a, b, c, d in boxes]


def write_yolo(path, boxes, w, h):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    lines = yolo_lines(boxes, w, h)
    Path(path).write_text('\n'.join(lines) + ('\n' if lines else ''))


def read_yolo(path, w, h):
    out = []
    p = Path(path)
    for line in p.read_text().splitlines() if p.exists() else []:
        q = line.split()
        if len(q) == 5:
            xc, yc, bw, bh = (float(v) for v in q[1:])
            out.append(((xc - bw / 2) * w, (yc - bh / 2) * h, (xc + bw / 2) * w, (yc + bh / 2) * h))
    return out
