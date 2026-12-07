import json

import cv2
import numpy as np
from scipy.spatial import cKDTree

from .common import MODELS

NDENSE, WORK_SIDE = 2048, 384
_CURVES = []


def curves():
    if not _CURVES:
        _CURVES.extend(json.loads((MODELS / 'colour_curves.json').read_text()))
    return _CURVES


def resample(P, n):
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
    s = np.r_[0, np.cumsum(seg)]
    u = np.linspace(0, s[-1], n)
    return np.stack([np.interp(u, s, P[:, c]) for c in range(3)], 1)


def project(P, x):
    d, j = cKDTree(resample(P, NDENSE)).query(x)
    return j / (NDENSE - 1), d


def loglik(P, sigma, x):
    s, d = project(P, x)
    sg = np.interp(s, (np.arange(len(sigma)) + .5) / len(sigma), sigma)
    z = d / sg
    return float(np.mean(np.maximum(-np.log(2 * np.pi * sg ** 2) - z ** 2 / 2, 0)))


def to_work(rgb):
    h, w = rgb.shape[:2]
    f = WORK_SIDE / max(h, w)
    if f >= 1:
        return rgb.astype(np.float32)
    return cv2.resize(rgb.astype(np.float32), (round(w * f), round(h * f)), interpolation=cv2.INTER_AREA)


def pick_curve(pixels):
    rng = np.random.default_rng(0)
    samp = pixels[rng.choice(len(pixels), min(len(pixels), 20000), replace=False)].astype(np.float64)
    chromatic = float(np.mean(np.abs(samp - samp.mean(1, keepdims=True)).mean(1) > .02))
    lib = curves()
    cand = [k for k, c in enumerate(lib) if not (c['gray'] and chromatic >= .2)]
    ll = {k: loglik(np.asarray(lib[k]['P']), np.asarray(lib[k]['sigma']), samp) for k in cand}
    return max(ll, key=ll.get)


def echo_strength(rgb):
    k = pick_curve(to_work(rgb).reshape(-1, 3).astype(np.float64))
    s, _ = project(np.asarray(curves()[k]['P']), rgb.reshape(-1, 3).astype(np.float64))
    return s.reshape(rgb.shape[:2]).astype(np.float32)
