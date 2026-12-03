"""Genera los iconos: cuadrícula 3x3 de verdes (como la de GitHub) sobre fondo oscuro."""
from PIL import Image, ImageDraw
import os
OUT = os.path.join(os.path.dirname(__file__), '..', 'public')
BG = (13, 17, 23, 255)
G = [(29, 35, 43), (14, 68, 41), (0, 109, 50), (38, 166, 65), (57, 211, 83)]
PAT = [[1, 3, 4], [2, 0, 3], [4, 2, 1]]

def grid(size, area, color=None, bg=None, radius=0):
    S = size * 4
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if bg:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=radius * 4, fill=bg)
    a = area * S
    off = (S - a) / 2
    gap = a * 0.08
    c = (a - 2 * gap) / 3
    for r in range(3):
        for k in range(3):
            x = off + k * (c + gap); y = off + r * (c + gap)
            fill = color if color else G[PAT[r][k]] + (255,)
            if color and PAT[r][k] == 0:
                continue
            d.rounded_rectangle([x, y, x + c, y + c], radius=c * 0.18, fill=fill)
    return im.resize((size, size), Image.LANCZOS)

grid(512, 0.70, bg=BG, radius=112).save(f'{OUT}/icon-512.png')
grid(192, 0.70, bg=BG, radius=42).save(f'{OUT}/icon-192.png')
grid(512, 0.56, bg=BG, radius=0).save(f'{OUT}/icon-maskable-512.png')
grid(96, 0.84, color=(255, 255, 255, 255)).save(f'{OUT}/icon-badge.png')
