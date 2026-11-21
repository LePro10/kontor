#!/usr/bin/env python3
"""Contact sheet: montage.py <out.png> <page1.png> [page2.png ...]  (max 1600 px wide)."""
import math
import os
import sys

from PIL import Image, ImageDraw

MAX_W = 1600
PAD = 12
MAX_PAGES = int(os.environ.get("PREVIEW_MAX_PAGES", "48"))  # keep the sheet readable for long documents
out, pages = sys.argv[1], sys.argv[2:]
if not pages:
    sys.exit("usage: montage.py <out.png> <page.png>...")
total = len(pages)
pages = pages[:MAX_PAGES]
imgs = [Image.open(p).convert("RGB") for p in pages]
cw, ch = max(i.width for i in imgs), max(i.height for i in imgs)
cols = max(1, min(len(imgs), (MAX_W - PAD) // (cw + PAD)))
rows = math.ceil(len(imgs) / cols)
sheet = Image.new("RGB", (cols * (cw + PAD) + PAD, rows * (ch + PAD) + PAD), (60, 60, 60))
d = ImageDraw.Draw(sheet)
for n, im in enumerate(imgs):
    x, y = PAD + (n % cols) * (cw + PAD), PAD + (n // cols) * (ch + PAD)
    sheet.paste(im, (x, y))
    d.rectangle([x, y, x + 26, y + 14], fill=(0, 0, 0))
    d.text((x + 3, y + 1), str(n + 1), fill=(255, 255, 255))
if sheet.width > MAX_W:
    sheet = sheet.resize((MAX_W, round(sheet.height * MAX_W / sheet.width)), Image.LANCZOS)
sheet.save(out)
print(f"{out}: {len(imgs)}/{total} page(s), {sheet.width}x{sheet.height}")
