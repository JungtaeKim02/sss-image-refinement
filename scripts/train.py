import argparse
from pathlib import Path

from ultralytics import YOLO

SETS = ('contaminated', 'cleaned', 'cleaned_synthesis')
SEEDS = (0, 1, 2, 3448, 3533)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--work', type=Path, default=Path('work'))
    ap.add_argument('--sets', nargs='+', default=list(SETS))
    a = ap.parse_args()
    for name in a.sets:
        for seed in SEEDS:
            YOLO('yolo11l.pt').train(data=str((a.work / 'sets' / name / 'data.yaml').resolve()), seed=seed, epochs=60, imgsz=640,
                                     batch=16, patience=60, workers=8, deterministic=True, plots=False,
                                     project=str((a.work / 'runs').resolve()), name=f'{name}_s{seed}', exist_ok=True)


if __name__ == '__main__':
    main()
