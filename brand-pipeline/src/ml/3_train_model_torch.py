#!/usr/bin/env python3
"""
3_train_model_torch.py — Train the brand classifier with PyTorch.

PyTorch counterpart of 3_train_model.py. Reads the same images.npy / labels.npy
produced by 2_download_images.py (float32 (N,224,224,3) in [0,1]; int32 (N,4)).

Two phases, as in the Keras version:
  1. frozen backbone, train the heads (lr 1e-3)
  2. unfreeze the top backbone blocks and fine-tune (lr 1e-5)

Usage:
    python3 3_train_model_torch.py --data-dir ../data/processed/ --output ../models/torch/
    python3 3_train_model_torch.py --demo     # quick run on synthetic data
"""

import argparse
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from sklearn.model_selection import train_test_split
from torch.utils.data import DataLoader, TensorDataset

sys.path.insert(0, str(Path(__file__).parent))
from taxonomy import DIMENSIONS
from torch_model import BrandClassifier

DIM_NAMES = list(DIMENSIONS)  # category, aesthetic, audience, tone — matches labels.npy columns


def augment(x: torch.Tensor) -> torch.Tensor:
    """Light augmentation: random horizontal flip + brightness shift."""
    flip = torch.rand(x.size(0), device=x.device) < 0.5
    x = torch.where(flip.view(-1, 1, 1, 1), x.flip(-1), x)
    shift = (torch.rand(x.size(0), 1, 1, 1, device=x.device) - 0.5) * 0.2
    return (x + shift).clamp(0, 1)


def run_epoch(model, loader, device, optimizer=None):
    training = optimizer is not None
    model.train(training)
    total_loss, n = 0.0, 0
    correct = {d: 0 for d in DIM_NAMES}
    with torch.set_grad_enabled(training):
        for xb, yb in loader:
            xb, yb = xb.to(device), yb.to(device)
            if training:
                xb = augment(xb)
            out = model(xb)
            loss = sum(F.cross_entropy(out[d], yb[:, i]) for i, d in enumerate(DIM_NAMES))
            if training:
                optimizer.zero_grad()
                loss.backward()
                optimizer.step()
            total_loss += loss.item() * xb.size(0)
            n += xb.size(0)
            for i, d in enumerate(DIM_NAMES):
                correct[d] += (out[d].argmax(1) == yb[:, i]).sum().item()
    return total_loss / n, {d: correct[d] / n for d in DIM_NAMES}


def fit(model, train_dl, val_dl, device, epochs, lr, label):
    params = [p for p in model.parameters() if p.requires_grad]
    print(f"\n{'=' * 60}\n{label}: {sum(p.numel() for p in params):,} trainable params\n{'=' * 60}")
    opt = torch.optim.Adam(params, lr=lr)
    best, best_state = float("inf"), None
    for epoch in range(1, epochs + 1):
        tr_loss, _ = run_epoch(model, train_dl, device, opt)
        va_loss, va_acc = run_epoch(model, val_dl, device)
        acc = " ".join(f"{d[:3]}={a:.0%}" for d, a in va_acc.items())
        print(f"  epoch {epoch:>2}/{epochs}  train_loss={tr_loss:.3f}  val_loss={va_loss:.3f}  val_acc: {acc}")
        if va_loss < best:
            best = va_loss
            best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
    if best_state:
        model.load_state_dict(best_state)  # keep best epoch


def main():
    ap = argparse.ArgumentParser(description="Train the brand classifier (PyTorch)")
    ap.add_argument("--data-dir", default="../data/processed/")
    ap.add_argument("--output", default="../models/torch/")
    ap.add_argument("--batch-size", type=int, default=32)
    ap.add_argument("--phase1-epochs", type=int, default=15)
    ap.add_argument("--phase2-epochs", type=int, default=10)
    ap.add_argument("--demo", action="store_true", help="short run on synthetic data")
    args = ap.parse_args()

    data_dir, out_dir = Path(args.data_dir), Path(args.output)
    if args.demo:
        print("Generating synthetic training data...")
        subprocess.run([sys.executable, str(Path(__file__).parent / "2_download_images.py"),
                        "--demo", "--output-dir", str(data_dir)], check=True)
        args.phase1_epochs, args.phase2_epochs = 3, 2

    images_p, labels_p = data_dir / "images.npy", data_dir / "labels.npy"
    if not images_p.exists() or not labels_p.exists():
        raise FileNotFoundError(f"Run 2_download_images.py first to generate {images_p}")
    images, labels = np.load(images_p), np.load(labels_p)
    print(f"images {images.shape} {images.dtype}, labels {labels.shape}")

    # Stratify on category only when every class has >= 2 samples.
    _, counts = np.unique(labels[:, 0], return_counts=True)
    strat = labels[:, 0] if counts.min() >= 2 else None
    X_tr, X_va, y_tr, y_va = train_test_split(images, labels, test_size=0.15,
                                              stratify=strat, random_state=42)
    to_t = lambda x: torch.from_numpy(x).permute(0, 3, 1, 2).contiguous()  # NHWC -> NCHW
    train_dl = DataLoader(TensorDataset(to_t(X_tr), torch.from_numpy(y_tr).long()),
                          batch_size=args.batch_size, shuffle=True)
    val_dl = DataLoader(TensorDataset(to_t(X_va), torch.from_numpy(y_va).long()),
                        batch_size=args.batch_size)
    print(f"train={len(X_tr)} val={len(X_va)}")

    torch.manual_seed(42)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"device: {device}")
    model = BrandClassifier().to(device)

    model.set_backbone_trainable(False)
    fit(model, train_dl, val_dl, device, args.phase1_epochs, 1e-3, "Phase 1 (frozen backbone)")
    model.set_backbone_trainable(True)
    fit(model, train_dl, val_dl, device, args.phase2_epochs, 1e-5, "Phase 2 (fine-tune top blocks)")

    _, final_acc = run_epoch(model, val_dl, device)
    out_dir.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), out_dir / "influencevest_classifier.pt")
    meta = {
        "framework": "pytorch",
        "architecture": "MobileNetV3Small + multi-task heads",
        "dimensions": {d: list(l) for d, l in DIMENSIONS.items()},
        "val_accuracy": {d: round(a, 4) for d, a in final_acc.items()},
    }
    (out_dir / "model_metadata.json").write_text(json.dumps(meta, indent=2))
    print(f"\nSaved {out_dir / 'influencevest_classifier.pt'}")
    print("Next: python3 6_predict_torch.py --image <path-or-url>")


if __name__ == "__main__":
    main()
