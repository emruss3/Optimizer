#!/usr/bin/env python3
"""Generate an original staggered shake swatch for the photo-informed E2 study."""
from pathlib import Path
import numpy as np
from PIL import Image

n = 512
rng = np.random.default_rng(196)
y, x = np.mgrid[:n, :n]
shade = np.full((n, n), 102.0)
height = np.zeros((n, n))
for i in range(8):
    low, high = i * 64, (i + 1) * 64
    u = (x + i * 49 + 17) % n
    widths = rng.uniform(46, 94, size=8)
    ends = np.rint(np.r_[0, np.cumsum(widths)] * n / widths.sum()).astype(int)
    for a, b in zip(ends[:-1], ends[1:]):
        mask = (y >= low) & (y < high) & (u >= a) & (u < b)
        edge = np.minimum.reduce([u-a, b-1-u, y-low, high-1-y]).astype(float)
        lift = np.clip((edge - 0.3) / 2, 0, 1)
        glyph = rng.normal(0, 1.4, (n, n))
        face = rng.uniform(208, 243) + np.cos(u * 0.65) * 2.2 + glyph
        shade[mask] = (102 + (face - 102) * lift)[mask]
        height[mask] = (lift * (0.48 + (y-low) / 130 + glyph / 80))[mask]
dx = np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
dy = np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
normal = np.stack([-4 * dx, 4 * dy, np.ones_like(dx)], axis=-1)
normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
out = Path(__file__).resolve().parents[2] / 'public/textures/site'
Image.fromarray(np.uint8(shade)).convert('RGB').save(out/'shake-study.jpg', quality=93)
Image.fromarray(np.uint8((normal + 1) * 127.5)).save(out/'shake-study-normal.jpg', quality=95, subsampling=0)
