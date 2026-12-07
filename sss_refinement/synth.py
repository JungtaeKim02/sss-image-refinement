import cv2
import numpy as np
from sklearn.decomposition import PCA
from sklearn.neighbors import KDTree

TILE, KEEP, FMAX = 864, .4, 6
EPS, PB, STEP, KNN, NDIM, NDICT, N_WATERFALLS = .01, 8, 6, 32, 24, 150_000, 40
SEED, P_TRUNC, P_PAIR = 20261129, .15, .25


def sonar_area(t):
    med = cv2.medianBlur(np.rint(t * 255).astype(np.uint8), 31) / 255
    dark = cv2.blur((t < .04).astype(np.float32), (31, 31))
    v = (med >= .12) & (dark < .05)
    v[:3], v[-3:], v[:, :3], v[:, -3:] = False, False, False, False
    return v


def local_mean(a, k):
    return cv2.blur(a, (k, k), borderType=cv2.BORDER_REFLECT)


def speckle_var(a, mask):
    n = a[mask] / np.clip(local_mean(a, 15)[mask], 1e-3, None)
    return float(np.var(n))


def lee(a, cu2, k=7):
    m = local_mean(a, k)
    v = np.clip(local_mean(a * a, k) - m * m, 0, None)
    w = np.clip(v / (v + m * m * cu2 + 1e-9), 0, 1)
    return m + w * (a - m)


def structure(lr, cu2, shape):
    return cv2.resize(np.log(lee(lr, cu2) + EPS), (shape[1], shape[0]), interpolation=cv2.INTER_LANCZOS4)


def ctx_size(f):
    return PB + 4 * f


def block_features(U, ys, xs, f):
    c = ctx_size(f)
    o = (c - PB) // 2
    P = np.stack([U[y - o:y - o + c:2, x - o:x - o + c:2] for y, x in zip(ys, xs)])
    m = P.mean((1, 2))
    return np.concatenate([(P - m[:, None, None]).reshape(len(P), -1), 4 * m[:, None]], 1).astype(np.float32)


def build_dictionary(f, waterfalls, rng):
    chosen = [waterfalls[j] for j in rng.permutation(len(waterfalls))[:N_WATERFALLS]]
    o = (ctx_size(f) - PB) // 2
    X, Y = [], []
    for load in chosen:
        x = load()
        h, w = (x.shape[0] // f) * f, (x.shape[1] // f) * f
        x = x[:h, :w]
        lr = cv2.resize(x, (w // f, h // f), interpolation=cv2.INTER_AREA)
        vf = sonar_area(x)
        v = cv2.resize(vf.astype(np.uint8), (w // f, h // f), interpolation=cv2.INTER_NEAREST) > 0
        if v.sum() < 2000:
            continue
        U = structure(lr, speckle_var(lr, v), x.shape)
        D = np.log(x + EPS) - U
        valid = cv2.erode(vf.astype(np.uint8), np.ones((ctx_size(f), ctx_size(f)), np.uint8)) > 0
        ys, xs = np.nonzero(valid[o:h - o - PB, o:w - o - PB])
        if len(ys) < 100:
            continue
        clip = cv2.blur(((x >= .985) | (x <= .004)).astype(np.float32), (PB, PB), anchor=(0, 0), borderType=cv2.BORDER_CONSTANT)
        ok = clip[ys + o, xs + o] == 0
        ys, xs = ys[ok], xs[ok]
        j = rng.choice(len(ys), min(len(ys), NDICT // len(chosen)), replace=False)
        ys, xs = ys[j] + o, xs[j] + o
        X.append(block_features(U, ys, xs, f))
        Y.append(np.stack([D[y:y + PB, xx:xx + PB] for y, xx in zip(ys, xs)]))
    X, Y = np.concatenate(X), np.concatenate(Y).astype(np.float32)
    pca = PCA(NDIM, random_state=0).fit(X[::5])
    return pca, KDTree(pca.transform(X).astype(np.float32)), Y


def build_dictionaries(waterfalls):
    rng = np.random.default_rng(0)
    return {f: build_dictionary(f, waterfalls, rng) for f in range(1, FMAX + 1)}


def synthesize(U, f, dictionary, lam=3.):
    pca, tree, Y = dictionary
    o = (ctx_size(f) - PB) // 2
    pad = o + PB
    Up = np.pad(U, pad, mode='reflect')
    H, W = U.shape
    gy, gx = list(range(0, H, STEP)), list(range(0, W, STEP))
    ys = np.array([y + pad for y in gy for _ in gx])
    xs = np.array([x + pad for _ in gy for x in gx])
    dist, idx = tree.query(pca.transform(block_features(Up, ys, xs, f)), k=KNN)
    Dh = np.zeros_like(Up)
    filled = np.zeros(Up.shape, bool)
    for n, (y, x) in enumerate(zip(ys, xs)):
        cand = Y[idx[n]]
        fm = filled[y:y + PB, x:x + PB]
        ov = ((cand - Dh[y:y + PB, x:x + PB]) ** 2 * fm).sum((1, 2)) / fm.sum() if fm.any() else 0
        Dh[y:y + PB, x:x + PB] = cand[int(np.argmin(dist[n] ** 2 / NDIM + lam * ov))]
        filled[y:y + PB, x:x + PB] = True
    return Dh[pad:pad + H, pad:pad + W]


def orient(a, b, side, want):
    def rot_cw(a, b):
        h, _ = a.shape
        return np.rot90(a, -1).copy(), [h - b[3], b[0], h - b[1], b[2]]

    def rot_ccw(a, b):
        _, w = a.shape
        return np.rot90(a, 1).copy(), [b[1], w - b[2], b[3], w - b[0]]

    def mirror(a, b):
        _, w = a.shape
        return a[:, ::-1].copy(), [w - b[2], b[1], w - b[0], b[3]]

    if side is None or side == want:
        return a, b
    if side in ('left', 'right'):
        return mirror(a, b)
    if side == 'top':
        return rot_cw(a, b) if want == 'right' else rot_ccw(a, b)
    return rot_ccw(a, b) if want == 'right' else rot_cw(a, b)


def oriented(patch, side, want):
    a, b = orient(patch['a'], list(patch['box']), side, want)
    al, _ = orient(patch['alpha'], list(patch['box']), side, want)
    se, _ = orient(patch['sea'].astype(np.float32), list(patch['box']), side, want)
    return a, al, se > .5, b


def geometry(patch, side, want, T):
    a, al, se, b = oriented(patch, side, want)
    s = max(b[2] - b[0], b[3] - b[1])
    f = int(np.clip(round(T / s), 1, FMAX))
    g = T / (f * s)
    hl, wl = max(4, round(a.shape[0] * g)), max(4, round(a.shape[1] * g))
    sy, sx = hl * f / a.shape[0], wl * f / a.shape[1]
    return a, al, se, f, (hl, wl), [b[0] * sx, b[1] * sy, b[2] * sx, b[3] * sy]


def footprint(patch, side, want, T):
    _, _, _, f, (hl, wl), bh = geometry(patch, side, want, T)
    return hl * f, wl * f, bh


def render(tile, patch, side, want, T, cy, cx, lvl, dicts, gamma=1.):
    a, al, se, f, (hl, wl), bh = geometry(patch, side, want, T)
    H, W = hl * f, wl * f
    y, x = int(round(cy - (bh[1] + bh[3]) / 2)), int(round(cx - (bh[0] + bh[2]) / 2))
    ty0, tx0, ty1, tx1 = max(0, y), max(0, x), min(tile.shape[0], y + H), min(tile.shape[1], x + W)
    if ty1 <= ty0 or tx1 <= tx0:
        return None
    interp = cv2.INTER_AREA if hl < a.shape[0] else cv2.INTER_LANCZOS4
    a_lr = np.clip(cv2.resize(a, (wl, hl), interpolation=interp), 0, None)
    se_lr = cv2.resize(se.astype(np.uint8), (wl, hl), interpolation=cv2.INTER_NEAREST) > 0
    if se_lr.sum() < 20:
        se_lr[:] = True
    a_h = lvl * np.power(np.clip(a_lr, 1e-4, None) / max(patch['level'], 1e-3), gamma)
    cu2 = speckle_var(np.clip(a_h, 1e-4, None), se_lr)
    if f >= 3:
        a_h = cv2.GaussianBlur(a_h, (0, 0), .25 * f)
    U = structure(np.clip(a_h, 0, None), cu2, (H, W))
    m = 2 * ctx_size(f)
    vy0, vy1, vx0, vx1 = max(0, ty0 - y - m), min(H, ty1 - y + m), max(0, tx0 - x - m), min(W, tx1 - x + m)
    Uv = U[vy0:vy1, vx0:vx1]
    out = np.clip(np.exp(Uv + synthesize(Uv, f, dicts[f])) - EPS, 0, 1)
    alpha = np.clip(cv2.resize(al, (W, H), interpolation=cv2.INTER_LINEAR), 0, 1)[vy0:vy1, vx0:vx1]
    sy0, sx0 = ty0 - y - vy0, tx0 - x - vx0
    o = out[sy0:sy0 + ty1 - ty0, sx0:sx0 + tx1 - tx0]
    al2 = alpha[sy0:sy0 + ty1 - ty0, sx0:sx0 + tx1 - tx0]
    tile[ty0:ty1, tx0:tx1] = al2 * o + (1 - al2) * tile[ty0:ty1, tx0:tx1]
    box = [bh[0] + x, bh[1] + y, bh[2] + x, bh[3] + y]
    cb = [max(0, box[0]), max(0, box[1]), min(tile.shape[1], box[2]), min(tile.shape[0], box[3])]
    if cb[2] <= cb[0] or cb[3] <= cb[1]:
        return None
    return cb, box


class Seabed:
    def __init__(self, waterfalls):
        self.rows = [w for w in waterfalls if w['height'] >= TILE]
        h = np.array([w['height'] for w in self.rows], float)
        self.p = h / h.sum()

    def random_tile(self, rng):
        w = self.rows[rng.choice(len(self.rows), p=self.p)]
        y0, x0 = int(rng.integers(0, w['height'] - TILE + 1)), int(rng.choice([0, TILE]))
        return (w['name'], y0, x0), w['load']()[y0:y0 + TILE, x0:x0 + TILE]


def level(tile, box):
    w, h = box[2] - box[0], box[3] - box[1]
    y0, y1 = int(max(0, box[1] - .3 * h)), int(min(tile.shape[0], box[3] + .3 * h))
    x0, x1 = int(max(0, box[0] - .3 * w)), int(min(tile.shape[1], box[2] + .3 * w))
    v = tile[max(0, y0):max(y0 + 1, y1), max(0, x0):max(x0 + 1, x1)]
    v = v[v > .02] if (v > .02).sum() > 50 else v.ravel()
    return float(np.median(v)) if v.size else .3


def gamma_of(target, lvl, rng):
    H = float(np.clip(max(rng.uniform(.75, .92), 1.2 * lvl), 0, .97))
    g = np.log(H / max(lvl, 1e-3)) / target['L99'] if target['L99'] > 1e-3 else 1.
    return float(np.clip(g, .3, 1.) * rng.uniform(.8, 1.))


def plan(k, keys, targets, seabed):
    rng = np.random.default_rng(SEED + k)
    for _ in range(40):
        tkey, tile = seabed.random_tile(rng)
        th, tw = tile.shape
        valid = sonar_area(tile)
        if valid.mean() < .3:
            continue
        want = 'left' if tkey[2] == 0 else 'right'
        objs, taken = [], np.zeros(tile.shape, bool)
        trunc_first = rng.random() < P_TRUNC
        for n, key in enumerate(keys):
            t = targets[key]
            for _ in range(60):
                T = float(t['size'] * rng.uniform(.75, 1.25))
                H, W, bh = footprint(t['patch'], t['side'], want, T)
                if H > th - 6 or W > tw - 6:
                    T *= .8 * min((th - 6) / H, (tw - 6) / W)
                    H, W, bh = footprint(t['patch'], t['side'], want, T)
                if n == 0 and trunc_first:
                    v = float(rng.uniform(.5, .85))
                    edge = ['top', 'bottom', 'outer'][rng.integers(3)]
                    bw, bhh = bh[2] - bh[0], bh[3] - bh[1]
                    if edge == 'outer':
                        cx = bw * (v - .5) if tkey[2] == 0 else tw - bw * (v - .5)
                        cy = float(rng.uniform(min(bhh / 2, th / 2), max(th - bhh / 2, th / 2)))
                    else:
                        cy = bhh * (v - .5) if edge == 'top' else th - bhh * (v - .5)
                        cx = float(rng.uniform(min(bw / 2, tw / 2), max(tw - bw / 2, tw / 2)))
                    objs.append({'key': key, 'T': T, 'cy': float(cy), 'cx': float(cx)})
                    taken[:] = True
                    break
                ys, xs = np.nonzero(valid)
                j = rng.integers(len(ys))
                y, x = int(ys[j] - H // 2), int(xs[j] - W // 2)
                if y < 3 or x < 3 or y + H > th - 3 or x + W > tw - 3:
                    continue
                if valid[y:y + H, x:x + W].mean() < .85 or taken[y:y + H, x:x + W].any():
                    continue
                taken[y:y + H, x:x + W] = True
                objs.append({'key': key, 'T': T, 'cy': y + (bh[1] + bh[3]) / 2, 'cx': x + (bh[0] + bh[2]) / 2})
                break
        if objs:
            break
    for o in objs:
        t = targets[o['key']]
        _, _, bh = footprint(t['patch'], t['side'], want, o['T'])
        w, h = bh[2] - bh[0], bh[3] - bh[1]
        o['lvl'] = level(tile, [o['cx'] - w / 2, o['cy'] - h / 2, o['cx'] + w / 2, o['cy'] + h / 2])
        o['gamma'] = gamma_of(t, o['lvl'], rng)
    return {'k': k, 'tile': tkey, 'want': want, 'objs': objs}, tile


def compose(spec, tile, targets, dicts):
    out, boxes = tile.copy(), []
    for o in spec['objs']:
        t = targets[o['key']]
        res = render(out, t['patch'], t['side'], spec['want'], o['T'], o['cy'], o['cx'], o['lvl'], dicts, gamma=o['gamma'])
        if res is None:
            continue
        cb, full = res
        if (cb[2] - cb[0]) * (cb[3] - cb[1]) >= KEEP * (full[2] - full[0]) * (full[3] - full[1]):
            boxes.append(cb)
    return out, boxes


def schedule(keys, n_tiles):
    rng = np.random.default_rng(SEED)
    order = [keys[i] for i in rng.permutation(len(keys))]
    jobs, pos = [], 0
    for k in range(n_tiles):
        n = 2 if rng.random() < P_PAIR else 1
        jobs.append((k, [order[(pos + t) % len(order)] for t in range(n)]))
        pos += n
    return jobs


def empty_tile(j, seabed):
    rng = np.random.default_rng(SEED + 5_000_000 + j)
    for _ in range(40):
        _, tile = seabed.random_tile(rng)
        if sonar_area(tile).mean() >= .3:
            break
    return tile
