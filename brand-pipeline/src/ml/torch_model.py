"""
torch_model.py — PyTorch multi-task brand classifier.

Same idea as the Keras model in 3_train_model.py: one shared MobileNetV3-Small
backbone and four classification heads (category, aesthetic, audience, tone),
all driven by taxonomy.py so labels stay identical to the Claude and TF paths.
"""

import sys
from pathlib import Path

import torch
import torch.nn as nn
from torchvision import models

sys.path.insert(0, str(Path(__file__).parent))
from taxonomy import DIMENSIONS

# ImageNet normalisation expected by torchvision backbones.
IMAGENET_MEAN = (0.485, 0.456, 0.406)
IMAGENET_STD = (0.229, 0.224, 0.225)


class BrandClassifier(nn.Module):
    def __init__(self, pretrained: bool = True, dropout: float = 0.3):
        super().__init__()
        weights = None
        if pretrained:
            try:
                weights = models.MobileNet_V3_Small_Weights.IMAGENET1K_V1
                backbone = models.mobilenet_v3_small(weights=weights)
            except Exception as e:  # offline: fall back to random init
                print(f"  Warning: could not load ImageNet weights ({e}); using random init")
                backbone = models.mobilenet_v3_small(weights=None)
        else:
            backbone = models.mobilenet_v3_small(weights=None)

        self.features = backbone.features          # (B, 576, 7, 7)
        self.pool = nn.AdaptiveAvgPool2d(1)
        self.shared = nn.Sequential(
            nn.Linear(576, 256), nn.ReLU(), nn.BatchNorm1d(256), nn.Dropout(dropout)
        )
        self.heads = nn.ModuleDict({
            dim: nn.Sequential(
                nn.Linear(256, 128), nn.ReLU(), nn.Dropout(dropout * 0.5),
                nn.Linear(128, len(labels)),
            )
            for dim, labels in DIMENSIONS.items()
        })
        self.register_buffer("mean", torch.tensor(IMAGENET_MEAN).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor(IMAGENET_STD).view(1, 3, 1, 1))

    def forward(self, x: torch.Tensor) -> dict:
        """x: float32 (B, 3, H, W) in [0, 1]. Returns raw logits per dimension."""
        x = (x - self.mean) / self.std
        x = self.pool(self.features(x)).flatten(1)
        x = self.shared(x)
        return {dim: head(x) for dim, head in self.heads.items()}

    def set_backbone_trainable(self, trainable: bool, top_blocks: int = 4) -> None:
        """Freeze the backbone, or unfreeze only its last `top_blocks` blocks."""
        for p in self.features.parameters():
            p.requires_grad = False
        if trainable:
            for block in list(self.features)[-top_blocks:]:
                for p in block.parameters():
                    p.requires_grad = True
