import argparse
import json
import os
import pickle
import shutil
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sss_refinement import ai4s, synth
from sss_refinement.common import load_rgb, read_yolo, save_rgb, write_yolo
from sss_refinement.segment import cut_targets

N_TILES = 367
STATE = {}


def evaluation_sets(rows, out):
    for split in ('val', 'test'):
        for kind in ('images', 'labels'):
            (out / split / kind).mkdir(parents=True, exist_ok=True)
    for r in rows:
        if r['role'] == 'val':
            full = np.asarray(Image.open(r['path']).convert('L'))
            for y0, x0 in ai4s.tiles_of(r['height']):
                t = full[y0:y0 + synth.TILE, x0:x0 + synth.TILE]
                name = f"{r['name']}_{y0}_{x0}"
                Image.fromarray(t).save(out / 'val' / 'images' / f'{name}.png')
                write_yolo(out / 'val' / 'labels' / f'{name}.txt', ai4s.clip_boxes(r['boxes'], y0, x0, t.shape[0]), t.shape[1], t.shape[0])
        elif r['role'] == 'test':
            link(r['path'], out / 'test' / 'images' / r['path'].name)
            write_yolo(out / 'test' / 'labels' / f"{r['name']}.txt", ai4s.hull_boxes(r['boxes']), r['width'], r['height'])
    yaml(out / 'test.yaml', out / 'test' / 'images', out / 'test' / 'images')


def targets_job(args):
    image, labels, (w, h), (y0, y1, x0, x1) = args
    rgb, _ = load_rgb(image)
    boxes = [(a - x0, b - y0, c - x0, d - y0) for a, b, c, d in read_yolo(labels / f'{image.stem}.txt', w, h)]
    return {f'{image.stem}_{j}': t for j, t in cut_targets(rgb, boxes).items()}


def init(dicts_path, targets_path, rows):
    STATE['dicts'] = pickle.load(open(dicts_path, 'rb'))
    STATE['targets'] = pickle.load(open(targets_path, 'rb'))
    STATE['seabed'] = synth.Seabed(rows)


def tile_job(args):
    kind, k, keys, out = args
    if kind == 'empty':
        save_rgb(synth.empty_tile(k, STATE['seabed']), out / 'empty' / 'images' / f'bg_{k:04d}.png')
        write_yolo(out / 'empty' / 'labels' / f'bg_{k:04d}.txt', [], synth.TILE, synth.TILE)
        return None
    spec, tile = synth.plan(k, keys, STATE['targets'], STATE['seabed'])
    composite, boxes = synth.compose(spec, tile, STATE['targets'], STATE['dicts'])
    save_rgb(tile, out / 'plain' / 'images' / f'tile_{k:04d}.png')
    write_yolo(out / 'plain' / 'labels' / f'tile_{k:04d}.txt', [], tile.shape[1], tile.shape[0])
    save_rgb(composite, out / 'synthetic' / 'images' / f'tile_{k:04d}.png')
    write_yolo(out / 'synthetic' / 'labels' / f'tile_{k:04d}.txt', boxes, tile.shape[1], tile.shape[0])
    return spec


def link(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    if not dst.exists():
        os.symlink(Path(src).resolve(), dst)


def yaml(path, train, val):
    path.write_text(f'path: {path.parent}\ntrain: {train}\nval: {val}\nnames:\n  0: ship\n')


def training_set(name, parts, out, val):
    d = out / name
    if d.exists():
        shutil.rmtree(d)
    for images, labels, keep in parts:
        for p in sorted(images.iterdir()):
            if keep is None or p.stem in keep:
                link(p, d / 'images' / p.name)
                link(labels / f'{p.stem}.txt', d / 'labels' / f'{p.stem}.txt')
    yaml(d / 'data.yaml', d / 'images', val)
    print(name, len(list((d / 'images').iterdir())), 'images')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', type=Path, default=Path(__file__).resolve().parents[1] / 'data')
    ap.add_argument('--ai4s', type=Path, required=True)
    ap.add_argument('--out', type=Path, default=Path('work'))
    ap.add_argument('--workers', type=int, default=4)
    a = ap.parse_args()
    out = a.out
    out.mkdir(parents=True, exist_ok=True)
    rows = ai4s.waterfalls(a.ai4s)
    evaluation_sets(rows, out / 'ai4s')
    seabed_rows = [r for r in rows if r['role'] == 'seabed']
    print('AI4Shipwrecks:', {role: sum(r['role'] == role for r in rows) for role in ('seabed', 'val', 'test')})

    info = [m for m in json.loads((a.data / 'images.json').read_text()) if m['cleaned']]
    cleaned = [m['id'] for m in info]
    images = [a.data / 'cleaned' / 'images' / f'{i}.png' for i in cleaned]
    targets_path = out / 'cache' / 'targets.pkl'
    targets_path.parent.mkdir(parents=True, exist_ok=True)
    with Pool(a.workers) as pool:
        parts = pool.map(targets_job, [(p, a.data / 'contaminated' / 'labels', m['size'], m['crop']) for p, m in zip(images, info)])
    targets = {k: v for d in parts for k, v in d.items()}
    pickle.dump(targets, open(targets_path, 'wb'))
    print('targets passing the quality gate:', len(targets), 'from', len(images), 'cleaned images')

    dicts_path = out / 'cache' / 'dictionaries.pkl'
    if not dicts_path.exists():
        pickle.dump(synth.build_dictionaries([r['load'] for r in seabed_rows]), open(dicts_path, 'wb'))

    tiles = out / 'tiles'
    jobs = [('empty', j, None, tiles) for j in range(N_TILES)]
    jobs += [('synthetic', k, keys, tiles) for k, keys in synth.schedule(sorted(targets), N_TILES)]
    with Pool(a.workers, initializer=init, initargs=(dicts_path, targets_path, seabed_rows)) as pool:
        specs = [s for s in pool.imap(tile_job, jobs, chunksize=2) if s]
    (out / 'cache' / 'synthesis_specs.json').write_text(json.dumps(specs))

    val = out / 'ai4s' / 'val' / 'images'
    keep = {str(i) for i in cleaned}
    sets = out / 'sets'
    training_set('contaminated', [(a.data / 'contaminated' / 'images', a.data / 'contaminated' / 'labels', None),
                                  (tiles / 'empty' / 'images', tiles / 'empty' / 'labels', None),
                                  (tiles / 'plain' / 'images', tiles / 'plain' / 'labels', None)], sets, val)
    training_set('cleaned', [(a.data / 'cleaned' / 'images', a.data / 'cleaned' / 'labels', keep),
                             (tiles / 'empty' / 'images', tiles / 'empty' / 'labels', None),
                             (tiles / 'plain' / 'images', tiles / 'plain' / 'labels', None)], sets, val)
    training_set('cleaned_synthesis', [(a.data / 'cleaned' / 'images', a.data / 'cleaned' / 'labels', keep),
                                       (tiles / 'empty' / 'images', tiles / 'empty' / 'labels', None),
                                       (tiles / 'synthetic' / 'images', tiles / 'synthetic' / 'labels', None)], sets, val)


if __name__ == '__main__':
    main()
