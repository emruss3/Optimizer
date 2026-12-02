#!/usr/bin/env python3
"""Generate the E2 buff-stone study swatch. No third-party photos are embedded."""
from pathlib import Path
import numpy as np
from PIL import Image

rng = np.random.default_rng(214)
n = 512
y, x = np.mgrid[:n, :n]
color = np.full((n, n, 3), [161, 149, 130], dtype=float)
height = np.zeros((n, n))
for i, (low, high) in enumerate(zip([0, 78, 179, 265, 367, 432], [78, 179, 265, 367, 432, 512])):
    widths = rng.uniform(52, 113, size=6)
    ends = np.rint(np.r_[0, np.cumsum(widths)] * n / widths.sum()).astype(int)
    u = (x + i * 53 + 20) % n
    for j, (a, b) in enumerate(zip(ends[:-1], ends[1:])):
        joints = np.minimum.reduce([u-a, b-1-u, y-low, high-1-y]).astype(float)
        lip = np.clip((joints - 2) / 3, 0, 1)
        tone = float(rng.uniform(-25, 21))
        broad = 2.0 * np.sin((x + i * 7) * np.pi * 8 / n) + 4.5 * np.cos((y - j * 17) * np.pi * 14 / n)
        pits = rng.normal(0, 3.0, (n, n))
        stone = np.array([218, 202, 178]) + (tone + broad + pits)[..., None]
        faces = (u >= a) & (u < b) & (y >= low) & (y < high)
        color[faces] += ((stone - color) * lip[..., None])[faces]
        height[faces] = (lip * (0.54 + broad / 75 + pits / 140))[faces]
dy = np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
dx = np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
normal = np.stack([-4 * dx, 4 * dy, np.ones_like(dx)], axis=-1)
normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
out = Path(__file__).resolve().parents[2] / 'public' / 'textures' / 'site'
Image.fromarray(np.uint8(np.clip(color, 0, 255))).save(out/'ashlar-study.jpg', quality=92, subsampling=0)
Image.fromarray(np.uint8((normal + 1) * 127.5)).save(out/'ashlar-study-normal.jpg', quality=95, subsampling=0)
