from dataclasses import dataclass, field

import cv2
import numpy as np

from .common import box_mask, drop_small, snap, widen
from .detect import Detection, detect

PATCH, N_CAND, RANGE_PEN, LAM = 9, 18000, .02, 1e-3
CROP_SHARE, MIN_SIDE = .5, 64


def crop_box(mask, share=CROP_SHARE, min_side=MIN_SIDE):
    y0, y1, x0, x1 = 0, mask.shape[0], 0, mask.shape[1]
    while True:
        best = None
        for side in ('top', 'bottom', 'left', 'right'):
            if side in ('top', 'bottom'):
                lines = mask[y0:y1, x0:x1].mean(1)
                limit = (y1 - y0) - min_side
            else:
                lines = mask[y0:y1, x0:x1].mean(0)
                limit = (x1 - x0) - min_side
            lines = lines if side in ('top', 'left') else lines[::-1]
            if limit <= 0:
                continue
            gain = np.cumsum(lines[:limit] - share)
            k = int(np.argmax(gain))
            if gain[k] > 0 and (best is None or gain[k] > best[0]):
                best = (gain[k], side, k + 1)
        if best is None:
            return [y0, y1, x0, x1]
        _, side, k = best
        if side == 'top':
            y0 += k
        elif side == 'bottom':
            y1 -= k
        elif side == 'left':
            x0 += k
        else:
            x1 -= k


def crop_keep_boxes(mask, boxes):
    y0, y1, x0, x1 = crop_box(mask)
    for bx0, by0, bx1, by1 in boxes:
        y0, y1 = min(y0, max(0, int(by0))), max(y1, min(mask.shape[0], int(np.ceil(by1))))
        x0, x1 = min(x0, max(0, int(bx0))), max(x1, min(mask.shape[1], int(np.ceil(bx1))))
    return [y0, y1, x0, x1]


def exemplar_fill(img, hole, source_ok, pscore, seed=0):
    r = PATCH // 2
    h, w, _ = img.shape
    rng = np.random.default_rng(seed)
    ok = cv2.erode(source_ok.astype(np.uint8), np.ones((PATCH, PATCH), np.uint8), borderType=cv2.BORDER_CONSTANT,
                   borderValue=0).astype(bool)
    cy, cx = np.nonzero(ok)
    if len(cy) == 0:
        raise ValueError('no clean source patch')
    pick = rng.choice(len(cy), min(N_CAND, len(cy)), replace=False)
    cy, cx = cy[pick], cx[pick]
    off = np.arange(-r, r + 1)
    cand = img[cy[:, None, None] + off[None, :, None], cx[:, None, None] + off[None, None, :]].reshape(len(cy), -1, 3)
    cand_x = cx / w
    cand_pen = LAM * pscore[cy, cx] ** 2
    img_p = np.pad(img.astype(np.float32), ((r, r), (r, r), (0, 0)))
    inside = np.pad(np.ones((h, w), bool), r)
    known = np.pad(~hole, r) & inside
    conf = known.astype(np.float32)
    todo = np.pad(hole.copy(), r)
    kernel = np.ones((3, 3), np.uint8)
    while todo.any():
        front = todo & cv2.dilate(known.astype(np.uint8), kernel).astype(bool)
        if not front.any():
            front = todo
        prio = cv2.boxFilter(conf, -1, (PATCH, PATCH), normalize=True, borderType=cv2.BORDER_CONSTANT)
        fy, fx = np.nonzero(front)
        j = np.argmax(prio[fy, fx])
        y, x = fy[j], fx[j]
        win = (slice(y - r, y + r + 1), slice(x - r, x + r + 1))
        m = known[win].ravel()
        t = img_p[win].reshape(-1, 3)
        d = ((cand[:, m] - t[m]) ** 2).mean((1, 2)) if m.any() else np.zeros(len(cand))
        d = d + RANGE_PEN * (cand_x - (x - r) / w) ** 2 + cand_pen
        vals = cand[np.argmin(d)].reshape(PATCH, PATCH, 3)
        fill = ~known[win] & inside[win]
        ys, xs = np.nonzero(fill)
        img_p[y - r + ys, x - r + xs] = vals[ys, xs]
        conf[y - r + ys, x - r + xs] = prio[y, x]
        known[y - r + ys, x - r + xs] = True
        todo[y - r + ys, x - r + xs] = False
    return img_p[r:-r, r:-r]


@dataclass
class Restoration:
    image: np.ndarray
    detection: Detection
    crop: list
    info: dict = field(default_factory=dict)


def restore(rgb, boxes, model):
    rgb = rgb.astype(np.float32)
    boxes = snap(boxes)
    det = detect(rgb, boxes, model)
    y0, y1, x0, x1 = crop_keep_boxes(det.mask, boxes)
    img, hole = rgb[y0:y1, x0:x1], det.mask[y0:y1, x0:x1]
    src = ~hole & ~box_mask(det.mask.shape, boxes)[y0:y1, x0:x1] & ~det.unsafe[y0:y1, x0:x1]
    pscore = cv2.blur(det.score[y0:y1, x0:x1], (PATCH, PATCH), borderType=cv2.BORDER_REFLECT) / model.T
    info = {'filled': float(hole.mean()), 'refilled': 0., 'fallback': False}
    if not hole.any():
        out = img.copy()
    else:
        try:
            out = exemplar_fill(img, hole, src, pscore, seed=0)
            cb = [(a - x0, b - y0, c - x0, d - y0) for a, b, c, d in boxes]
            check = detect(out, cb, model)
            again = drop_small(check.mask & hole)
            s1 = float(check.score[hole].mean())
            if again.any():
                again = widen(again) & hole
                out2 = exemplar_fill(out, again, src, pscore, seed=1)
                if float(model.score(out2)[hole].mean()) < s1:
                    out = out2
                    info['refilled'] = float(again.sum() / max(hole.sum(), 1))
        except ValueError:
            info['fallback'] = True
            out = cv2.inpaint(np.rint(img * 255).astype(np.uint8), hole.astype(np.uint8), 5, cv2.INPAINT_TELEA) / 255.
    out = np.where(hole[..., None], out, img).astype(np.float32)
    return Restoration(out, det, [int(y0), int(y1), int(x0), int(x1)], info)
