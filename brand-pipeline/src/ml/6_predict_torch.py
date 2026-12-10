#!/usr/bin/env python3
"""
6_predict_torch.py — Analyse images with the trained PyTorch classifier.

Drop-in alternative to the Claude vision call: prints one JSON object per image
using the same field names as the PostAnalysis type (primary_category,
secondary_category, aesthetic, likely_audience, tone, confidence), so the output
can feed aggregateBrandProfile(). No API key and no network calls beyond fetching
the image itself.

Usage:
    python3 6_predict_torch.py --image photo.jpg [--image https://.../p.jpg ...]
    python3 6_predict_torch.py --image photo.jpg --model ../models/torch/influencevest_classifier.pt
"""

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).parent))
from taxonomy import DIMENSIONS, IMAGE_SIZE
from torch_model import BrandClassifier

_loader = __import__("importlib").import_module("2_download_images")


def load_model(path: Path) -> BrandClassifier:
    model = BrandClassifier(pretrained=False)
    model.load_state_dict(torch.load(path, map_location="cpu"))
    return model.eval()


@torch.no_grad()
def analyze(model: BrandClassifier, source: str) -> dict | None:
    # URLs are fetched by the shared loader; local files are passed as raw bytes.
    src = source if source.startswith(("http://", "https://")) else Path(source).read_bytes()
    arr = _loader.load_and_preprocess(src, IMAGE_SIZE)  # float32 (H,W,3) in [0,1]
    if arr is None:
        return None
    x = torch.from_numpy(np.asarray(arr)).permute(2, 0, 1).unsqueeze(0)
    probs = {d: torch.softmax(l, dim=1)[0] for d, l in model(x).items()}
    cat = probs["category"]
    top2 = torch.topk(cat, 2)
    labels = DIMENSIONS
    return {
        "primary_category": labels["category"][top2.indices[0]],
        "secondary_category": labels["category"][top2.indices[1]] if top2.values[1] > 0.15 else None,
        "aesthetic": labels["aesthetic"][int(probs["aesthetic"].argmax())],
        "likely_audience": labels["audience"][int(probs["audience"].argmax())],
        "tone": labels["tone"][int(probs["tone"].argmax())],
        # Mean top-1 probability across the four heads.
        "confidence": round(float(np.mean([p.max().item() for p in probs.values()])), 3),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--image", action="append", required=True, help="file path or URL (repeatable)")
    ap.add_argument("--model", default="../models/torch/influencevest_classifier.pt")
    args = ap.parse_args()
    if not Path(args.model).exists():
        sys.exit(f"Model not found: {args.model}. Train one with 3_train_model_torch.py")
    model = load_model(Path(args.model))
    for src in args.image:
        print(json.dumps({"image": src, "analysis": analyze(model, src)}))


if __name__ == "__main__":
    main()
