import cv2
import numpy as np
from sklearn.mixture import GaussianMixture

from .common import MODELS, box_blur, drop_small, widen

FEATURES = ['std3', 'std7', 'std15', 'flat3', 'flat7', 'flat15', 'coh5', 'coh9', 'hline', 'vline', 'border', 'tophat',
            'line', 'mean7']
LOG_FEATURES = {'std3', 'std7', 'std15', 'hline', 'vline', 'tophat', 'line'}
K, REG, N_INIT, MAX_ITER, N_FIT = 32, 1e-4, 5, 300, 1_000_000
BUDGET = .05


def local_std(a, k):
    m = box_blur(a, k)
    return np.sqrt(np.clip(box_blur(a * a, k) - m * m, 0, None))


def flatness(rgb, tol=2.5 / 255):
    h, w = rgb.shape[:2]
    pad = np.pad(rgb, ((1, 1), (1, 1), (0, 0)), mode='edge')
    cnt = np.zeros((h, w), np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy or dx:
                cnt += np.abs(pad[1 + dy:1 + dy + h, 1 + dx:1 + dx + w] - rgb).max(2) <= tol
    return cnt / 8


def coherence(L, sigma):
    gx = cv2.Sobel(L, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(L, cv2.CV_32F, 0, 1, ksize=3)
    k = int(2 * round(3 * sigma) + 1)
    jxx = cv2.GaussianBlur(gx * gx, (k, k), sigma)
    jyy = cv2.GaussianBlur(gy * gy, (k, k), sigma)
    jxy = cv2.GaussianBlur(gx * gy, (k, k), sigma)
    return np.sqrt((jxx - jyy) ** 2 + 4 * jxy ** 2) / (jxx + jyy + 1e-6)


def strokes(L):
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    tophat = np.maximum(L - cv2.morphologyEx(L, cv2.MORPH_OPEN, k), cv2.morphologyEx(L, cv2.MORPH_CLOSE, k) - L)
    Ls = cv2.GaussianBlur(L, (0, 0), 1.0)
    lxx = cv2.Sobel(Ls, cv2.CV_32F, 2, 0, ksize=3)
    lyy = cv2.Sobel(Ls, cv2.CV_32F, 0, 2, ksize=3)
    lxy = cv2.Sobel(Ls, cv2.CV_32F, 1, 1, ksize=3)
    half = np.sqrt(((lxx - lyy) / 2) ** 2 + lxy ** 2)
    e1, e2 = (lxx + lyy) / 2 + half, (lxx + lyy) / 2 - half
    return tophat.astype(np.float32), np.abs(np.abs(e1) - np.abs(e2)).astype(np.float32)


def features(rgb):
    rgb = rgb.astype(np.float32)
    h, w = rgb.shape[:2]
    L = rgb.mean(2)
    gx = cv2.Sobel(L, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(L, cv2.CV_32F, 0, 1, ksize=3)
    flat = flatness(rgb)
    yy, xx = np.mgrid[0:h, 0:w]
    border = np.minimum(np.minimum(yy, h - 1 - yy), np.minimum(xx, w - 1 - xx)) / min(h, w)
    tophat, line = strokes(L)
    maps = [local_std(L, 3), local_std(L, 7), local_std(L, 15), flat, box_blur(flat, 7), box_blur(flat, 15),
            coherence(L, 1.), coherence(L, 2.), cv2.blur(np.abs(gy), (31, 1), borderType=cv2.BORDER_REFLECT),
            cv2.blur(np.abs(gx), (1, 31), borderType=cv2.BORDER_REFLECT), border, tophat, line, box_blur(L, 7)]
    return np.stack([m.astype(np.float32).ravel() for m in maps], 1)


def log_features(X):
    X = X.astype(np.float32).copy()
    for j, name in enumerate(FEATURES):
        if name in LOG_FEATURES:
            X[:, j] = np.log1p(50 * np.clip(X[:, j], 0, None))
    return X


def fit(X, seed=0):
    Z = log_features(X)
    mean, std = Z.mean(0), Z.std(0) + 1e-6
    Z = (Z - mean) / std
    Z = Z[np.random.default_rng(seed).choice(len(Z), min(len(Z), N_FIT), replace=False)]
    g = GaussianMixture(K, covariance_type='full', reg_covar=REG, n_init=N_INIT, random_state=seed, max_iter=MAX_ITER).fit(Z)
    return {'weights': g.weights_, 'means': g.means_, 'covariances': g.covariances_,
            'precisions_cholesky': g.precisions_cholesky_, 'stat_mean': mean, 'stat_std': std}


def calibrate(score_maps, budget=BUDGET):
    lo, hi = min(float(s.min()) for s in score_maps), max(float(s.max()) for s in score_maps)
    for _ in range(28):
        t = (lo + hi) / 2
        share = np.mean([widen(drop_small(s > t)).mean() for s in score_maps])
        lo, hi = (t, hi) if share > budget else (lo, t)
    return hi


class NormalModel:
    def __init__(self, path=MODELS / 'texture_gmm.npz'):
        z = np.load(path)
        g = GaussianMixture(len(z['weights']), covariance_type='full')
        g.weights_, g.means_, g.covariances_ = z['weights'], z['means'], z['covariances']
        g.precisions_cholesky_ = z['precisions_cholesky']
        g.precisions_ = np.einsum('kij,klj->kil', g.precisions_cholesky_, g.precisions_cholesky_)
        g.n_features_in_ = g.means_.shape[1]
        self.gmm, self.mean, self.std = g, z['stat_mean'], z['stat_std']
        self.T = float(z['threshold']) if 'threshold' in z else None

    def score(self, rgb):
        Z = (log_features(features(rgb)) - self.mean) / self.std
        s = (-self.gmm.score_samples(Z)).reshape(rgb.shape[:2]).astype(np.float32)
        return cv2.blur(s, (3, 3), borderType=cv2.BORDER_REFLECT)
