#!/usr/bin/env python3
"""Icônes Windows : public/icon.ico (toutes les tailles) et public/icon-petit.png (zone de notification).

Jusqu'à 24 px, dessin simplifié (traits plus épais, sans chevron) : réduit tel quel, le logo devient illisible.
Usage : python3 scripts/build-icon.py   (demande Pillow)
"""
import io
import struct
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
FOND, CORAIL, SABLE = '#1f1b18', '#d97757', '#e8c3a6'
SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]


def petit(n):
    """Logo simplifié sur une grille de 16, aligné sur les pixels à 16 px."""
    k = 16
    img = Image.new('RGBA', (16 * k, 16 * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    box = lambda x0, y0, x1, y1: [x0 * k, y0 * k, x1 * k - 1, y1 * k - 1]
    d.rounded_rectangle(box(0, 0, 16, 16), 3 * k, fill=FOND)
    d.rounded_rectangle(box(2, 3, 11, 10), 1.5 * k, outline=CORAIL, width=2 * k)
    d.rounded_rectangle(box(5, 6, 14, 13), 1.5 * k, fill=SABLE)
    d.rectangle(box(7, 8, 12, 11), fill=FOND)
    return img.resize((n, n), Image.LANCZOS)


def main():
    grand = Image.open(ROOT / 'build' / 'icon.png').convert('RGBA')
    blobs = []
    for n in SIZES:
        buf = io.BytesIO()
        (petit(n) if n <= 24 else grand.resize((n, n), Image.LANCZOS)).save(buf, 'PNG', optimize=True)
        blobs.append(buf.getvalue())
    head, off = struct.pack('<HHH', 0, 1, len(SIZES)), 6 + 16 * len(SIZES)
    for n, b in zip(SIZES, blobs):
        head += struct.pack('<BBBBHHII', n % 256, n % 256, 0, 0, 1, 32, len(b), off)
        off += len(b)
    (ROOT / 'public' / 'icon.ico').write_bytes(head + b''.join(blobs))
    petit(64).save(ROOT / 'public' / 'icon-petit.png', optimize=True)


if __name__ == '__main__':
    main()
