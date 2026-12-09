"""Rebuild the calibrated GLB-ready material maps from project-owned scans.

This step never copies pixels from the Warwick reference photo. The profile
only records the color targets. Run with Pillow and NumPy if retuning maps.
"""
import json
from pathlib import Path
import numpy as np
from PIL import Image

BASE = Path(__file__).resolve().parent
P = BASE/'textures'
profile = json.loads((BASE/'warwick-source-annotations.json').read_text())
targets = profile['facadeProfile']['presentation']['materialTargets']
for key, cfg in targets.items():
    im = np.asarray(Image.open(P/f'warwick-{key}-natural.jpg').convert('RGB'), dtype=float)
    luma = im @ np.array([.2126,.7152,.0722])
    grit = np.random.default_rng(19).normal(0, cfg['grain'], luma.shape)
    calibrated = cfg['median'] + (luma-np.median(luma))*cfg['contrast'] + grit
    out = np.stack([calibrated+off+(im[:,:,i]-luma)*factor
                    for i,(off,factor) in enumerate(zip(cfg['rgbOffsets'],cfg['scanTint']))],axis=-1)
    Image.fromarray(np.uint8(np.clip(out,0,255))).save(P/f'warwick-{key}-match.jpg', quality=95)
