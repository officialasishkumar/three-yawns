"""Draws the app icon and the tray icons. Run: python3 tools/make-icons.py"""
from PIL import Image, ImageDraw, ImageFilter
import math, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NIGHT0, NIGHT1, NIGHT2, NIGHT3 = (14, 19, 38), (27, 36, 64), (44, 58, 94), (64, 80, 122)
MOON, AMBER = (243, 227, 184), (242, 185, 92)


def star(d, cx, cy, r, fill):
    pts = []
    for i in range(8):
        a = math.pi / 4 * i - math.pi / 2
        rr = r if i % 2 == 0 else r * 0.26
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    d.polygon(pts, fill=fill)


def crescent(size, lit=0.62, colour=(0, 0, 0, 255), pad=0.14, with_star=True):
    """A moon with a dark disc slid part of the way off it, on a clear background."""
    S = size * 8
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    r = S * (0.5 - pad)
    cx, cy = S * 0.48, S * 0.54
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=colour)
    off = lit * 2 * r
    ox, oy = cx - 0.94 * off, cy - 0.34 * off
    hole = Image.new('L', (S, S), 0)
    ImageDraw.Draw(hole).ellipse((ox - r * 1.02, oy - r * 1.02, ox + r * 1.02, oy + r * 1.02), fill=255)
    clear = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    im = Image.composite(clear, im, hole)
    if with_star:
        star(ImageDraw.Draw(im), S * 0.2, S * 0.24, S * 0.15, colour)
    return im.resize((size, size), Image.LANCZOS)


def app_icon(size=1024):
    S = size * 2
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    # night sky, top to bottom
    sky = Image.new('RGB', (S, S))
    px = sky.load()
    for y in range(S):
        k = y / S
        c = tuple(round(NIGHT0[i] + (NIGHT2[i] - NIGHT0[i]) * k ** 1.4) for i in range(3))
        for x in range(S):
            px[x, y] = c
    d = ImageDraw.Draw(sky)
    for (x, y, r, c) in [(0.2, 0.22, 0.03, MOON), (0.8, 0.2, 0.022, AMBER), (0.86, 0.5, 0.016, MOON), (0.14, 0.52, 0.014, MOON), (0.66, 0.1, 0.012, MOON)]:
        star(d, S * x, S * y, S * r, c)
    # glow
    glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    g = ImageDraw.Draw(glow)
    cx, cy, r = S * 0.5, S * 0.43, S * 0.245
    g.ellipse((cx - r * 1.16, cy - r * 1.16, cx + r * 1.16, cy + r * 1.16), fill=(243, 214, 150, 60))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.03))
    sky = Image.alpha_composite(sky.convert('RGBA'), glow)
    d = ImageDraw.Draw(sky)
    # thread and moon
    d.line((cx, 0, cx, cy - r), fill=(233, 220, 195, 255), width=max(2, S // 260))
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=MOON)
    for (dx, dy, rr) in [(-0.45, -0.5, 0.16), (0.55, -0.3, 0.09), (0.42, 0.55, 0.13)]:
        d.ellipse((cx + dx * r - rr * r, cy + dy * r - rr * r, cx + dx * r + rr * r, cy + dy * r + rr * r), fill=(226, 207, 157))
    # the dark disc, slid a third of the way off
    shade = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shade)
    off = (2 / 3) * 2 * r
    ox, oy = cx - 0.94 * off, cy - 0.34 * off
    sd.ellipse((ox - r, oy - r, ox + r, oy + r), fill=NIGHT1 + (255,))
    disc = Image.new('L', (S, S), 0)
    ImageDraw.Draw(disc).ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    sky.paste(shade, (0, 0), Image.composite(shade.split()[3], Image.new('L', (S, S), 0), disc))
    d = ImageDraw.Draw(sky)
    # a sleepy face: two lids and a small open mouth
    ink = (42, 34, 51)
    w = max(3, S // 110)
    for ex in (-0.02, 0.44):
        d.arc((cx + (ex - 0.13) * r, cy - 0.2 * r, cx + (ex + 0.13) * r, cy + 0.02 * r), 20, 160, fill=ink, width=w)
    d.ellipse((cx + 0.12 * r, cy + 0.26 * r, cx + 0.3 * r, cy + 0.56 * r), fill=ink)
    # hills
    def hill(y0, amp, phase, colour):
        pts = [(0, S)]
        for x in range(0, S + 1, 8):
            pts.append((x, S * y0 + S * amp * math.sin(x / S * math.pi * 1.6 + phase)))
        pts.append((S, S))
        d.polygon(pts, fill=colour)
    hill(0.76, 0.035, 0.4, NIGHT3)
    hill(0.83, 0.03, 2.2, NIGHT2)
    hill(0.9, 0.025, 4.0, NIGHT1)
    # macOS-style rounded square with a margin
    mask = Image.new('L', (S, S), 0)
    m = S * 0.098
    ImageDraw.Draw(mask).rounded_rectangle((m, m, S - m, S - m), radius=S * 0.185, fill=255)
    im.paste(sky, (0, 0), mask)
    return im.resize((size, size), Image.LANCZOS)


app_icon().save(os.path.join(ROOT, 'build', 'icon.png'))
crescent(22).save(os.path.join(ROOT, 'assets', 'trayTemplate.png'))
crescent(44).save(os.path.join(ROOT, 'assets', 'trayTemplate@2x.png'))
crescent(32, colour=MOON + (255,)).save(os.path.join(ROOT, 'assets', 'tray.png'))
crescent(64, colour=MOON + (255,)).save(os.path.join(ROOT, 'assets', 'tray@2x.png'))
print('icons written')
