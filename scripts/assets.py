"""Rebuild the original illustrations and application icons with Python 3."""
from pathlib import Path
import math
import random
import struct
import zlib

ROOT = Path(__file__).resolve().parents[1] / "public" / "assets"
ROOT.mkdir(exist_ok=True)


def png(name, width, height, pixel, alpha=False):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    rows = b"".join(b"\0" + bytes(component for x in range(width) for component in pixel(x, y))
                    for y in range(height))
    header = struct.pack(">IIBBBBB", width, height, 8, 6 if alpha else 2, 0, 0, 0)
    (ROOT / name).write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
                             + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


def mark(x, y, size):
    x, y = x * 100 // size, y * 100 // size
    # A frame made of pixels with its lower-right corner released.
    if (25 <= x < 67 and 25 <= y < 34) or (25 <= x < 34 and 25 <= y < 67):
        return (143, 233, 172)
    if (42 <= x < 59 and 42 <= y < 59):
        return (143, 233, 172)
    if (58 <= x < 67 and 25 <= y < 42) or (25 <= x < 42 and 58 <= y < 67):
        return (143, 233, 172)
    if (62 <= x < 76 and 62 <= y < 76):
        return (106, 191, 137)
    return (22 + (100 - y) // 19, 37 + (100 - y) // 15, 29 + (100 - y) // 18)


for name, size in (("logo.png", 96), ("apple-touch-icon.png", 180), ("icon-192.png", 192),
                   ("icon-512.png", 512), ("icon-maskable.png", 512)):
    png(name, size, size, lambda x, y: mark(x, y, size))


PATHS = {
    "lock": [[(5, 10), (19, 10), (19, 21), (5, 21), (5, 10)], [(8, 10), (8, 6), (9, 4), (11, 3), (13, 3), (15, 4), (16, 6), (16, 10)], [(12, 14.5), (12, 17)]],
    "unlock": [[(5, 10), (19, 10), (19, 21), (5, 21), (5, 10)], [(8, 10), (8, 6), (9, 4), (11, 3), (13, 3), (15, 4), (16, 6)], [(12, 14.5), (12, 17)]],
    "arrow": [[(4, 12), (19, 12)], [(13, 6), (19, 12), (13, 18)]],
    "settings": [[(12 + 8.8 * math.sin(i * math.pi / 12) * (1 if i % 3 != 0 else .86),
                   12 + 8.8 * math.cos(i * math.pi / 12) * (1 if i % 3 != 0 else .86)) for i in range(25)]],
    "image": [[(3, 4), (21, 4), (21, 20), (3, 20), (3, 4)], [(3, 17), (9, 11), (13, 15), (16, 12), (21, 17)]],
    "eye": [[(2.5, 12), (6, 8), (9, 6), (15, 6), (18, 8), (21.5, 12),
             (18, 16), (15, 18), (9, 18), (6, 16), (2.5, 12)]],
    "copy": [[(8, 8), (20, 8), (20, 21), (8, 21), (8, 8)], [(4, 16), (4, 3), (16, 3)]],
    "download": [[(12, 3), (12, 15)], [(8, 11), (12, 15), (16, 11)], [(4, 16), (4, 21), (20, 21), (20, 16)]],
    "share": [[(12, 16), (12, 3)], [(8, 7), (12, 3), (16, 7)], [(7, 11), (4, 11), (4, 21), (20, 21), (20, 11), (17, 11)]],
    "info": [[(12, 11), (12, 16.5)], [(12, 7.5), (12, 7.6)]],
    "shield": [[(12, 3), (20, 6), (19, 14), (16, 18), (12, 21), (8, 18), (5, 14), (4, 6), (12, 3)],
               [(8.5, 11.5), (11, 14), (15.5, 9.5)]],
}
PATHS["eye-off"] = [[(2.5, 12), (6, 8), (9, 6)], [(14, 6), (18, 8), (21.5, 12), (18, 16)],
                    [(15, 18), (9, 18), (6, 16), (2.5, 12)], [(4, 3.5), (20, 20.5)]]


def circle(cx, cy, radius):
    return [(cx + radius * math.cos(i * math.tau / 24), cy + radius * math.sin(i * math.tau / 24))
            for i in range(25)]


PATHS["settings"].append(circle(12, 12, 3.2))
PATHS["eye"].append(circle(12, 12, 2.6))
PATHS["info"].append(circle(12, 12, 9))
PATHS["image"].append(circle(15.8, 8.3, 1))


def distance(x, y, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    factor = max(0, min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy or 1)))
    return (x - a[0] - dx * factor) ** 2 + (y - a[1] - dy * factor) ** 2


for name, paths in PATHS.items():
    segments = [(a, b) for path in paths for a, b in zip(path, path[1:])]

    def icon(x, y):
        hits = sum(any(distance((x + sx) / 2, (y + sy) / 2, a, b) < .95 ** 2 for a, b in segments)
                   for sx, sy in ((.25, .25), (.75, .25), (.25, .75), (.75, .75)))
        return (255, 255, 255, hits * 255 // 4)

    png(name + ".png", 48, 48, icon, alpha=True)


rng = random.Random(714)
W, H = 144, 85


def profile(x, peaks):
    for (x0, y0), (x1, y1) in zip(peaks, peaks[1:]):
        if x0 <= x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return H


rear = [(0, 53), (13, 47), (22, 50), (34, 37), (49, 47), (72, 23), (82, 17),
        (91, 27), (96, 31), (102, 26), (113, 37), (125, 41), (134, 36), (143, 43)]
front = [(0, 65), (15, 57), (29, 58), (42, 48), (54, 57), (66, 61), (78, 55),
         (91, 61), (104, 59), (119, 48), (131, 51), (143, 58)]
lake = [(0, 75), (18, 70), (32, 72), (53, 68), (66, 71), (77, 73), (91, 67),
        (107, 65), (123, 69), (143, 70)]
stars = {(rng.randrange(W), rng.randrange(3, 41)) for _ in range(105)}
atoms = {(x, y) for y in (32, 34, 36, 38, 40, 42, 44, 46) for x in range(17, 47, 2)
         if rng.random() < .2 and ((x - 35) / 19) ** 2 + ((y - 41) / 10) ** 2 < 1}


def terrain(x, y):
    grain = rng.randrange(-2, 3)
    ridge = profile(x, rear) + math.sin(x * .75) * 1.35 + math.sin(x * .21) * 2
    near = profile(x, front) + math.sin(x * .4) * 1.65
    water = profile(x, lake) + math.sin(x * .24) * .9
    if y < ridge:
        glow = max(0, 1 - math.hypot((x - 91) / 2.5, y - 25) / 40)
        shade = (11 + int(glow * 11), 19 + int(glow * 21), 16 + int(glow * 15))
        if (x, y) in stars:
            shade = (35, 56, 45)
        if (x - 114) ** 2 + (y - 19) ** 2 < 6 ** 2:
            shade = (55, 82, 64) if rng.random() < .22 else (43, 64, 51)
    elif y < near:
        depth = y - ridge
        lit = math.sin(x * .24 - y * .41) > -.1
        ref = max(0, 1 - depth / 14)
        shade = (22 + int(ref * (44 if lit else 22)), 42 + int(ref * (67 if lit else 36)),
                 33 + int(ref * (48 if lit else 23)))
        if depth < 1.4 and 56 < x < 122 and rng.random() < .7:
            shade = (102, 164, 116)
    elif y < water:
        depth = y - near
        ridge_detail = max(0, 1 - depth / 13)
        shade = (13 + int(ridge_detail * 17), 26 + int(ridge_detail * 30),
                 20 + int(ridge_detail * 22))
    else:
        d = y - water
        reflection = max(0, 1 - abs(x - 86) / 51) * max(0, 1 - d / 18)
        shimmer = (math.sin(x * .22 - y * 2.11) + 1) ** 2 * reflection
        shade = (12 + int(shimmer * 8), 24 + int(shimmer * 14), 18 + int(shimmer * 9))
    if (x, y) in atoms:
        shade = (82, 148, 104) if rng.random() < .8 else (148, 221, 168)
    if (x % 4 == 0 or y % 4 == 0) and y % 2 == 0:
        grain -= 2
    return tuple(max(0, min(255, color + grain)) for color in shade)


png("pixels.png", W, H, terrain)
