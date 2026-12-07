# Cleaning Side-Scan Sonar

**Unsupervised Contamination Detection and Restoration for Side-Scan Sonar**

김정태 · 송준한 · 이도연 (Team Cleaner) · Machine Learning 2026 Fall, term project

Project page: https://jungtaekim02.github.io/sss-image-refinement/ (interactive walk-through of every step, source in `docs/`)

![overview](docs/figures/system.png)

Public side-scan sonar (SSS) images often carry overlays burnt into the pixels: captions, arrows, UI panels, scale
bars. Of 7,742 images collected from 9 public SSS datasets, 1,552 (20 %) are contaminated. Without a single
contamination label, this system

1. **detects** the contamination: texture anomalies against a clean-sonar GMM, and colours off the image's own sonar
   colour trail (DBSCAN in RGB);
2. **restores** the sonar underneath: border crop, exemplar inpainting from the image's own clean patches, and a
   re-fill of what the detector still flags;
3. **segments** target and shadow inside each cleaned box with a per-box seabed GMM, for synthesis on new seabed.

## Results

**Detection** on 14 images with hand-labelled contamination masks:

|                       | recall | false alarm | sonar in boxes flagged |
|-----------------------|:------:|:-----------:|:----------------------:|
| 1-1 texture only      | 0.646  | 0.030       | 0.005                  |
| + 1-2 colour          | 0.896  | 0.046       | 0.086                  |
| + box check (final)   | 0.896  | 0.045       | 0.040                  |

**Downstream ship detection**: YOLO11l trained on each set, tested on 123 real AI4Shipwrecks survey images
(137 wrecks), mAP50:

| seed       | Contaminated  | Cleaned       | Cleaned + Synthesis |
|------------|:-------------:|:-------------:|:-------------------:|
| 0          | 0.174         | 0.348         | 0.319               |
| 1          | 0.176         | 0.223         | 0.337               |
| 2          | 0.241         | 0.267         | 0.366               |
| 3448       | 0.220         | 0.347         | 0.404               |
| 3533       | 0.280         | 0.307         | 0.487               |
| mean ± std | 0.218 ± 0.045 | 0.298 ± 0.054 | 0.383 ± 0.067       |

## Repository

```
sss_refinement/     the method
  texture.py          1-1 texture features, clean-sonar GMM, score
  detect.py           1-1 + 1-2 colour DBSCAN + box check
  restore.py          border crop, exemplar inpainting, critic re-fill
  curves.py           echo strength from the image's colour curve
  segment.py          per-box seabed GMM, target + shadow matte
  synth.py            synthesis on AI4Shipwrecks seabed tiles
  ai4s.py             AI4Shipwrecks boxes and splits
models/
  texture_gmm.npz     clean-sonar normal model (K = 32) and threshold T = 14.14
  colour_curves.json  26 sonar colour curves for the echo strength
scripts/
  clean_images.py           detection + restoration of a folder of images
  build_training_sets.py    Contaminated / Cleaned / Cleaned + Synthesis sets and the AI4Shipwrecks val/test sets
  train.py                  YOLO11l, 60 epochs, seeds 0, 1, 2, 3448, 3533
  evaluate.py               mAP50 on the AI4Shipwrecks test images
data/                the released dataset (below)
docs/                project page
```

## Installation

```bash
pip install -r requirements.txt
```

Tested with Python 3.10; numpy 1.21, opencv-python 4.5, Pillow 9.0, SciPy 1.8, scikit-learn 1.3 for cleaning, and
ultralytics 8.4 with PyTorch 2.11 for training.

## Usage

**1. Clean images** (detection + restoration). Images are resized to a long side of 640 px; labels are YOLO txt files
with the same stem.

```bash
python scripts/clean_images.py --images data/contaminated/images --labels data/contaminated/labels --out out --workers 4
```

Writes `out/detection/<id>.png` (mask), `out/cleaned/images/<id>.png`, `out/cleaned/labels/<id>.txt` (boxes shifted
by the crop) and `out/meta.json` (crop box, flagged share, box check, filled share, re-fill, fallback).

**2. Build the training and evaluation sets.** Needs the AI4Shipwrecks dataset in its original layout
(`train/`, `test/`, `extras/terrain/`, each with `images/*.png` and `labels/*.png` masks):

```bash
python scripts/build_training_sets.py --ai4s /path/to/AI4Shipwrecks --out work --workers 4
```

This cuts target + shadow mattes from `data/cleaned` (boxes = original labels shifted by the crop in `images.json`), builds the texture dictionaries, renders 864 px seabed tiles
(367 empty, 367 synthetic and the 367 synthesis backgrounds without targets), and writes
`work/sets/{contaminated,cleaned,cleaned_synthesis}/data.yaml`, the validation tiles and `work/ai4s/test.yaml`.
AI4Shipwrecks boxes are derived from its segmentation masks (`sss_refinement/ai4s.py`).

**3. Train** the three sets with the five seeds, then **evaluate**:

```bash
python scripts/train.py --work work
```

```bash
python scripts/evaluate.py --work work
```

| set                 | ship images                         | seabed tiles                    |
|---------------------|-------------------------------------|---------------------------------|
| Contaminated        | 367 contaminated                    | 367 empty + 367 backgrounds     |
| Cleaned             | 349 cleaned                         | 367 empty + 367 backgrounds     |
| Cleaned + Synthesis | 349 cleaned                         | 367 empty + 367 synthetic       |

YOLO11l (COCO-pretrained), image size 640, batch 16, 60 epochs, patience 60, deterministic, seeds 0, 1, 2, 3448 and
3533. The checkpoint is chosen on 370 validation tiles of held-out AI4Shipwrecks wrecks; the test set is 123 whole
AI4Shipwrecks images with 137 wreck boxes. Re-training on other hardware or library versions can change mAP50
slightly.

## Dataset

Of the 1,552 contaminated images we collected, only the **367 contaminated images with shipwreck labels**, the ones
used for detector training, are included here, as original / detection / cleaned comparisons. The other 1,185
contaminated images, the synthetic tiles, the seabed tiles and the AI4Shipwrecks test data are not included.

```
data/
  contaminated/images/<id>.png   367 images as published, long side 640 px
  contaminated/labels/<id>.txt   YOLO boxes, class 0 = shipwreck
  detection/<id>.png             contamination mask (white = contamination)
  cleaned/images/<id>.png        349 restored images
  cleaned/labels/<id>.txt        boxes shifted by the border crop
  images.json                    id, source dataset, source file, source size, size, crop [y0, y1, x0, x1], cleaned
```

18 images that the system does not clean well are left out of `cleaned/` (`"cleaned": false` in `images.json`):
1112, 1145, 1208, 1210, 1258, 1266, 1267, 1280, 1282, 1347, 1386, 1407, 1461, 1474, 1485, 1498, 1522, 1545.

| source dataset       | images |
|----------------------|:------:|
| SeabedObjects-KLSG   | 229    |
| sssimages_targetreal | 87     |
| SCTD                 | 51     |

The images remain under the terms of their original datasets; please check each dataset's licence before reuse.

## Data sources

- SeabedObjects-KLSG: G. Huo, Z. Wu, J. Li, "Underwater Object Classification in Sidescan Sonar Images Using Deep
  Transfer Learning and Semisynthetic Training Data," *IEEE Access*, 2020.
- SCTD, sssimages_targetreal: public SSS target datasets.
- AI4Shipwrecks: A. V. Sethuraman et al., "Machine learning for shipwreck segmentation from side scan sonar imagery:
  Dataset and benchmark," *The International Journal of Robotics Research*, 2025.
  https://journals.sagepub.com/doi/10.1177/02783649241266853

## Citation

```bibtex
@misc{cleaningsss2026,
  title  = {Cleaning Side-Scan Sonar: Unsupervised Contamination Detection and Restoration for Side-Scan Sonar},
  author = {김정태 and 송준한 and 이도연},
  year   = {2026},
  note   = {Machine Learning 2026 Fall, term project},
  url    = {https://github.com/JungtaeKim02/sss-image-refinement}
}
```
