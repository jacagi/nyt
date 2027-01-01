#!/usr/bin/env python3
"""Rasterize the NYT mark into the PNG sizes a PWA and iPhone need."""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
ICONS = ROOT / "icons"

BG = (13, 17, 23, 255)
CELLS = [
    ((8, 10), (33, 38, 45, 255)),
    ((20, 10), (14, 68, 41, 255)),
    ((32, 10), (0, 109, 50, 255)),
    ((44, 10), (38, 166, 65, 255)),
    ((8, 22), (14, 68, 41, 255)),
    ((20, 22), (38, 166, 65, 255)),
    ((32, 22), (57, 211, 83, 255)),
    ((44, 22), (0, 109, 50, 255)),
    ((8, 34), (0, 109, 50, 255)),
    ((20, 34), (57, 211, 83, 255)),
    ((32, 34), (38, 166, 65, 255)),
    ((44, 34), (14, 68, 41, 255)),
]


def draw_mark(size: int) -> Image.Image:
    scale = size / 64
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    radius = max(1, round(14 * scale))
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=BG)
    cell = 10 * scale
    corner = max(1, round(2 * scale))
    for (x, y), color in CELLS:
        x0, y0 = x * scale, y * scale
        draw.rounded_rectangle((x0, y0, x0 + cell, y0 + cell), radius=corner, fill=color)
    width = max(2, round(5 * scale))
    check = [
        (22 * scale, 50.5 * scale),
        (29 * scale, 57.5 * scale),
        (46 * scale, 40.5 * scale),
    ]
    draw.line(check, fill=(57, 211, 83, 255), width=width, joint="curve")
    return img


def main() -> None:
    ICONS.mkdir(exist_ok=True)
    for name, size in (
        ("favicon-32.png", 32),
        ("apple-touch-icon.png", 180),
        ("icon-192.png", 192),
        ("icon-512.png", 512),
    ):
        draw_mark(size).save(ICONS / name, format="PNG")
        print(f"wrote icons/{name}")


if __name__ == "__main__":
    main()
