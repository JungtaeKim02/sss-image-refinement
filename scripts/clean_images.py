import argparse
import json
import sys
from multiprocessing import Pool
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sss_refinement.common import load_rgb, read_yolo, save_mask, save_rgb, write_yolo
from sss_refinement.restore import restore
from sss_refinement.texture import NormalModel

MODEL = None


def init():
    global MODEL
    MODEL = NormalModel()


def job(args):
    image, labels, out = args
    rgb, _ = load_rgb(image)
    h, w = rgb.shape[:2]
    boxes = read_yolo(labels / f'{image.stem}.txt', w, h)
    res = restore(rgb, boxes, MODEL)
    y0, y1, x0, x1 = res.crop
    save_mask(res.detection.mask, out / 'detection' / f'{image.stem}.png')
    save_rgb(res.image, out / 'cleaned' / 'images' / f'{image.stem}.png')
    cw, ch = x1 - x0, y1 - y0
    shifted = [(max(0, a - x0), max(0, b - y0), min(cw, c - x0), min(ch, d - y0)) for a, b, c, d in boxes]
    shifted = [q for q in shifted if q[2] - q[0] > 1 and q[3] - q[1] > 1]
    write_yolo(out / 'cleaned' / 'labels' / f'{image.stem}.txt', shifted, cw, ch)
    return image.stem, {'crop': res.crop, 'flagged': float(res.detection.mask.mean()), 'box_check': res.detection.box_check,
                        **res.info}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--images', type=Path, required=True)
    ap.add_argument('--labels', type=Path, required=True)
    ap.add_argument('--out', type=Path, required=True)
    ap.add_argument('--workers', type=int, default=4)
    a = ap.parse_args()
    images = sorted(p for p in a.images.iterdir() if p.suffix.lower() in ('.png', '.jpg', '.jpeg', '.bmp', '.tif'))
    with Pool(a.workers, initializer=init) as pool:
        meta = dict(pool.imap_unordered(job, [(p, a.labels, a.out) for p in images]))
    (a.out / 'meta.json').write_text(json.dumps(dict(sorted(meta.items())), indent=1))
    print(f'{len(meta)} images cleaned -> {a.out}')


if __name__ == '__main__':
    main()
