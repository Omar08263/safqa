#!/usr/bin/env python3
"""Rebuilds the launcher + splash art for the app and the Hub app from ONE source: assets/splash-icon.png
(the phoenix & price-tag mark, transparent, centred on a 1024 canvas — same file as the web's brand mark).

- adaptive-foreground.png / adaptive-monochrome.png: the mark rescaled so its farthest pixel sits inside the
  Android adaptive-icon safe circle (66dp of 108dp => radius 0.305 of the canvas), centred -> no clipped wing tips
  on round / squircle / teardrop launchers.
- intro-glow.png: soft gold radial glow used behind the logo by the in-app intro (components/intro.tsx).
Run: python3 apps/mobile/scripts/make-brand-icons.py   (copies the results to apps/hub/assets too)
"""
import os, shutil
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
A = os.path.join(HERE, '..', 'assets')
HUB = os.path.join(HERE, '..', '..', 'hub', 'assets')
N = 1024
SAFE_R = 0.29 * N  # a little inside the 0.305 safe radius


def fit(src: Image.Image, r_target: float) -> Image.Image:
    a = np.array(src.convert('RGBA'))
    ys, xs = np.where(a[:, :, 3] > 24)
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    crop = src.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    r = np.sqrt((xs - cx) ** 2 + (ys - cy) ** 2).max()
    k = r_target / r
    crop = crop.resize((max(1, round(crop.width * k)), max(1, round(crop.height * k))), Image.LANCZOS)
    out = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    out.alpha_composite(crop, ((N - crop.width) // 2, (N - crop.height) // 2))
    return out


mark = Image.open(os.path.join(A, 'splash-icon.png'))
fit(mark, SAFE_R).save(os.path.join(A, 'adaptive-foreground.png'), optimize=True)
mono_src = os.path.join(A, 'adaptive-monochrome.png')
fit(Image.open(mono_src), SAFE_R).save(mono_src, optimize=True)

# gold glow (premultiplied-friendly: colour constant, alpha = smooth falloff)
g = 512
y, x = np.mgrid[0:g, 0:g]
d = np.sqrt((x - g / 2 + 0.5) ** 2 + (y - g / 2 + 0.5) ** 2) / (g / 2)
alpha = np.clip(np.exp(-(d ** 2) * 3.2) - 0.04, 0, 1) / 0.96
img = np.zeros((g, g, 4), np.uint8)
img[..., 0], img[..., 1], img[..., 2] = 0xF5, 0xB0, 0x2E
img[..., 3] = (alpha * 255).astype(np.uint8)
Image.fromarray(img, 'RGBA').save(os.path.join(A, 'intro-glow.png'), optimize=True)

for f in ['adaptive-foreground.png', 'adaptive-monochrome.png', 'intro-glow.png', 'splash-icon.png', 'adaptive-background.png', 'icon.png']:
    if os.path.isdir(HUB):
        shutil.copyfile(os.path.join(A, f), os.path.join(HUB, f))
print('ok')
