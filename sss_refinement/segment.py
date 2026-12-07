import cv2
import numpy as np
from sklearn.mixture import GaussianMixture

from .common import box_mask
from .curves import echo_strength

MARGIN = .3
MIN_COVER, MAX_LEAK, MIN_LARGEST = .12, .35, .5
PAD = 12


def local_std(a, k):
    m = cv2.blur(a, (k, k))
    return np.sqrt(np.clip(cv2.blur(a * a, (k, k)) - m * m, 0, None))


def cut(echo, box, margin=MARGIN):
    h, w = echo.shape
    bx0, by0, bx1, by1 = box
    m = margin * max(bx1 - bx0, by1 - by0)
    x0, y0 = int(max(0, bx0 - m)), int(max(0, by0 - m))
    x1, y1 = int(min(w, np.ceil(bx1 + m))), int(min(h, np.ceil(by1 + m)))
    return echo[y0:y1, x0:x1], [bx0 - x0, by0 - y0, bx1 - x0, by1 - y0]


def seabed_matte(a, b):
    h, w = a.shape
    box = box_mask((h, w), [b])
    X = np.stack([cv2.GaussianBlur(a, (0, 0), 1.0), local_std(a, 5)], -1)
    ring = ~box
    gmm = GaussianMixture(2, covariance_type='full', reg_covar=1e-4, random_state=0).fit(X[ring][::3])
    ll = gmm.score_samples(X.reshape(-1, 2)).reshape(h, w)
    anom = ll < np.quantile(ll[ring], .02)
    smooth = cv2.GaussianBlur(a, (0, 0), 1.0)
    med = np.median(smooth[ring])
    anom = cv2.morphologyEx(anom.astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))) > 0
    n, lab = cv2.connectedComponents(anom.astype(np.uint8), connectivity=8)
    keep = np.zeros(n, bool)
    keep[np.unique(lab[box & anom])] = True
    keep[0] = False
    m = keep[lab]
    n2, lab2, st, _ = cv2.connectedComponentsWithStats((~m).astype(np.uint8), connectivity=4)
    for j in range(1, n2):
        x, y, ww, hh, _ = st[j]
        if x > 0 and y > 0 and x + ww < w and y + hh < h:
            m[lab2 == j] = True
    return m & (smooth >= med), m & (smooth < med), ring


def target_and_shadow(a, b, area_k=2., border_k=.15):
    hi, sh, ring = seabed_matte(a, b)
    m = hi | sh
    if m.any():
        med = np.median(cv2.GaussianBlur(a, (0, 0), 1.0)[ring])
        dark = (cv2.GaussianBlur(a, (0, 0), 2.0) < .45 * med).astype(np.uint8)
        _, lab = cv2.connectedComponents(dark, connectivity=8)
        near = cv2.dilate(m.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))) > 0
        border = np.zeros(a.shape, bool)
        border[:2], border[-2:], border[:, :2], border[:, -2:] = True, True, True, True
        for j in np.unique(lab[near & (dark > 0)]):
            c = lab == j
            if j and c.sum() <= area_k * m.sum() and (c & border).sum() < border_k * border.sum():
                sh = sh | (c & ~hi)
        m = hi | sh
    alpha = np.clip(cv2.GaussianBlur(m.astype(np.float32), (0, 0), 2.0), 0, 1)
    return hi, sh, alpha, ring


def shadow_side(hi, sh):
    if hi.sum() < 10 or sh.sum() < 10:
        return None
    (yh, xh), (ys, xs) = np.argwhere(hi).mean(0), np.argwhere(sh).mean(0)
    dx, dy = xs - xh, ys - yh
    if abs(dx) >= abs(dy):
        return 'right' if dx > 0 else 'left'
    return 'bottom' if dy > 0 else 'top'


def passes_gate(hi, sh, b):
    m, bm = hi | sh, box_mask(hi.shape, [b])
    if not m.any():
        return False
    cover, leak = (m & bm).sum() / bm.sum(), (m & ~bm).sum() / max(m.sum(), 1)
    n, _, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
    largest = st[1:, cv2.CC_STAT_AREA].max() / m.sum() if n > 1 else 0
    return cover >= MIN_COVER and leak <= MAX_LEAK and largest >= MIN_LARGEST


def cut_targets(rgb, boxes):
    echo = echo_strength(rgb)
    out = {}
    for j, box in enumerate(boxes):
        if min(box[2] - box[0], box[3] - box[1]) < 6:
            continue
        a, b = cut(echo, box)
        hi, sh, alpha, ring = target_and_shadow(a, b)
        if not passes_gate(hi, sh, b):
            continue
        ys, xs = np.nonzero((alpha > .01) | box_mask(a.shape, [b]))
        y0, y1 = max(0, ys.min() - PAD), min(a.shape[0], ys.max() + PAD + 1)
        x0, x1 = max(0, xs.min() - PAD), min(a.shape[1], xs.max() + PAD + 1)
        sea = ring & (alpha < .05)
        level = float(np.median(a[sea])) if sea.any() else float(np.median(a))
        patch = {'a': a[y0:y1, x0:x1], 'alpha': alpha[y0:y1, x0:x1], 'sea': sea[y0:y1, x0:x1],
                 'box': [b[0] - x0, b[1] - y0, b[2] - x0, b[3] - y0], 'level': level}
        v = np.log(np.clip(patch['a'][patch['alpha'] > .5], 1e-4, None) / max(level, 1e-3))
        out[j] = {'patch': patch, 'side': shadow_side(hi, sh), 'size': max(b[2] - b[0], b[3] - b[1]),
                  'L99': float(np.quantile(v, .99)) if v.size else 0.}
    return out
