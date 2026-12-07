from dataclasses import dataclass

import numpy as np
from sklearn.cluster import DBSCAN

from .common import box_mask, drop_small, widen

EPS, MIN_SHARE = 10., 1e-3
BOX_LIMIT = .2


def colour_mask(rgb, texture_mask, eps=EPS, min_share=MIN_SHARE):
    h, w = rgb.shape[:2]
    q = np.rint(np.clip(rgb, 0, 1) * 255).astype(np.int32).reshape(-1, 3)
    left = ~texture_mask.ravel()
    key = (q[:, 0] << 16) | (q[:, 1] << 8) | q[:, 2]
    colours, inv, count = np.unique(key[left], return_inverse=True, return_counts=True)
    P = np.c_[colours >> 16, (colours >> 8) & 255, colours & 255].astype(np.float64)
    min_samples = max(2, int(round(min_share * left.sum())))
    lab = DBSCAN(eps=eps, min_samples=min_samples, algorithm='kd_tree').fit(P, sample_weight=count).labels_
    sonar = set()
    if (lab >= 0).any():
        sonar.add(int(np.argmax(np.bincount(lab[lab >= 0], weights=count[lab >= 0]))))
        darkest = int(np.argmin(P.sum(1)))
        if lab[darkest] >= 0:
            sonar.add(int(lab[darkest]))
    is_sonar = np.isin(lab, list(sonar))
    off = np.zeros(h * w, bool)
    off[np.flatnonzero(left)] = ~is_sonar[inv]
    return widen(drop_small(off.reshape(h, w))) & ~texture_mask


@dataclass
class Detection:
    mask: np.ndarray
    texture: np.ndarray
    colour: np.ndarray
    score: np.ndarray
    unsafe: np.ndarray
    box_share: float
    box_check: bool


def detect(rgb, boxes, model):
    rgb = rgb.astype(np.float32)
    score = model.score(rgb)
    box = box_mask(rgb.shape[:2], boxes)
    above = drop_small(score > model.T)
    texture = widen(above & ~box)
    colour = colour_mask(rgb, texture)
    mask = texture | colour
    share = float(mask[box].mean()) if box.any() else 0.
    check = share >= BOX_LIMIT
    if check:
        colour = colour & ~box
        mask = texture | colour
    return Detection(mask, texture, colour, score, widen(above) | mask, share, check)
