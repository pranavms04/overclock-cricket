"""Crops and compresses the source photos listed in public/photos/CREDITS.md.

Usage: python3 scripts/prepare-photos.py <folder with originals>
Needs Pillow. The originals are not kept in the repository because of their size.
"""

import sys
from pathlib import Path

from PIL import Image, ImageEnhance, ImageFilter

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[1] / "public" / "photos"


def soften(im: Image.Image, boxes: list[tuple[int, int, int, int]]) -> None:
    """Blur and darken sponsor boards until they are unreadable. People are left alone."""
    for box in boxes:
        blurred = im.crop(box).filter(ImageFilter.GaussianBlur(26))
        im.paste(ImageEnhance.Brightness(blurred).enhance(0.38), box)


def stands() -> None:
    im = Image.open(SRC / "eden.jpg").convert("RGB")
    boards = [(440, 505, 4260, 548), (780, 728, 4260, 782), (4120, 812, 5840, 905), (4060, 905, 5840, 950)]
    soften(im, boards)
    im = im.crop((440, 0, 5600, 945)).resize((4096, 750), Image.Resampling.LANCZOS)
    # Fade the top edge into the 3D sky.
    alpha = Image.new("L", im.size, 255)
    for y in range(90):
        alpha.paste(int(255 * (y / 90) ** 1.5), (0, y, im.width, y + 1))
    im.putalpha(alpha)
    im.save(OUT / "stands.webp", quality=80, method=6)
    im.resize((2048, 375), Image.Resampling.LANCZOS).save(OUT / "stands-small.webp", quality=76, method=6)


def banner(name: str, out: str, box: tuple[int, int, int, int], boards: list) -> None:
    im = Image.open(SRC / name).convert("RGB")
    soften(im, boards)
    im.crop(box).resize((1800, round(1800 * (box[3] - box[1]) / (box[2] - box[0]))), Image.Resampling.LANCZOS).save(
        OUT / out, quality=76, method=6
    )


def textures() -> None:
    for src, out in [("leafy_grass", "grass"), ("dry_mud_field_001", "pitch")]:
        for kind, size, q in [("diff", 1024, 76), ("nor_gl", 512, 84)]:
            im = Image.open(SRC / f"{src}_{kind}_1k.jpg").convert("RGB")
            im.resize((size, size), Image.Resampling.LANCZOS).save(OUT / f"{out}-{kind}.webp", quality=q, method=6)


OUT.mkdir(parents=True, exist_ok=True)
stands()
banner("mcg.jpg", "ground-dusk.webp", (0, 0, 4000, 1480), [(0, 1130, 4000, 1262), (0, 1290, 4000, 1395)])
banner("trent.jpg", "ground-night.webp", (0, 0, 3264, 1290), [])
textures()
