import argparse
import json
from pathlib import Path

import numpy as np
from ultralytics import YOLO

from train import SEEDS, SETS


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--work', type=Path, default=Path('work'))
    a = ap.parse_args()
    test = (a.work / 'ai4s' / 'test.yaml').resolve()
    results = {}
    for name in SETS:
        for seed in SEEDS:
            run = a.work / 'runs' / f'{name}_s{seed}'
            if not (run / 'weights' / 'best.pt').exists():
                continue
            m = YOLO(str(run / 'weights' / 'best.pt')).val(data=str(test), split='val', imgsz=640, batch=8, plots=False,
                                                          verbose=False, project=str((a.work / 'eval').resolve()),
                                                          name=f'{name}_s{seed}', exist_ok=True)
            results.setdefault(name, {})[seed] = round(float(m.box.map50), 3)
    (a.work / 'results.json').write_text(json.dumps(results, indent=1))
    print(f"{'seed':>6} " + ' '.join(f'{n:>18}' for n in SETS))
    for seed in SEEDS:
        print(f'{seed:>6} ' + ' '.join(f"{results.get(n, {}).get(seed, float('nan')):>18.3f}" for n in SETS))
    cells = []
    for n in SETS:
        v = np.array(list(results.get(n, {}).values()))
        cells.append(f'{v.mean():.3f} ± {v.std(ddof=1):.3f}' if len(v) > 1 else '-')
    print(f"{'mean':>6} " + ' '.join(f'{c:>18}' for c in cells))


if __name__ == '__main__':
    main()
