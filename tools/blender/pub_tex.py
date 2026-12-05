"""
Painted textures for the taproom as a modern pub (2026-12-04, the owner's decision: warm wood bar, back-lit bottle
shelves, beer taps, a menu board, string lights; cosy but clearly modern). Made the way kit_tex.py paints the town's:
the hero-shooter refs' technique only (MODEL_STUDY.md), a hand-painted colour layer with the light baked in (soft
blotches, a lit edge on every top, a dark painted line in every joint) and, where there is relief, a normal map.

Unlike the town's near-white families, these carry their own colours (one picture, one material), at 512 px (the
walls 1024). Named TP_<name> so the game draws them smooth, like the town's TK_ pictures (retro.ts).

    make_all(out_dir) -> {name: Tex(image, normal, emissive, scale)}

Run inside Blender (build_taproom.py calls it). Saved to art/textures/pub/TP_<name>[_N].png.
"""
import math
import os
from dataclasses import dataclass

import bpy
import numpy as np

N = 512
rng = np.random.default_rng(1204)


# ------------------------------------------------------------------ helpers
def noise(fx, fy, octaves=4, persistence=0.55, n=N):
    """tileable fractal value noise, 0..1 (fx, fy: cells across x and y at the first octave)"""
    out = np.zeros((n, n))
    amp = 1.0
    for _ in range(octaves):
        cx, cy = max(1, int(fx)), max(1, int(fy))
        g = rng.random((cy, cx))
        x, y = np.arange(n) * cx / n, np.arange(n) * cy / n
        xi, yi = x.astype(int), y.astype(int)
        xf, yf = x - xi, y - yi
        xf, yf = xf * xf * (3 - 2 * xf), yf * yf * (3 - 2 * yf)
        x0, x1, y0, y1 = xi % cx, (xi + 1) % cx, yi % cy, (yi + 1) % cy
        a, b = g[np.ix_(y0, x0)], g[np.ix_(y0, x1)]
        c, d = g[np.ix_(y1, x0)], g[np.ix_(y1, x1)]
        fxc, fyr = xf[None, :], yf[:, None]
        out += ((a * (1 - fxc) + b * fxc) * (1 - fyr) + (c * (1 - fxc) + d * fxc) * fyr) * amp
        amp *= persistence
        fx, fy = fx * 2, fy * 2
    lo, hi = np.percentile(out, 1), np.percentile(out, 99)
    return np.clip((out - lo) / max(hi - lo, 1e-6), 0, 1)


def hexc(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def tint(v, colour, warm=0.04):
    """a value picture (1 = the colour itself) coloured, lights a touch warmer and shadows a touch cooler"""
    v = np.clip(v, 0, 1.6)
    rgb = v[..., None] * colour
    shift = (v - 1.0)[..., None] * np.array((warm, 0.0, -warm))
    return np.clip(rgb + shift * colour.mean(), 0, 1)


def normal_from(h, strength):
    n = h.shape[0]
    gx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5
    gy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
    nx, ny, nz = -gx * strength * n / 64, gy * strength * n / 64, np.ones_like(h)
    length = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.dstack([nx / length, ny / length, nz / length]) * 0.5 + 0.5


def save(name, rgb, out_dir, colour=True):
    """rgb: rows from the TOP of the picture down"""
    h, w = rgb.shape[:2]
    rgba = np.dstack([np.clip(np.flipud(rgb), 0, 1), np.ones((h, w))]).astype(np.float32)
    old = bpy.data.images.get(name)
    if old:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(name, w, h, alpha=False, float_buffer=False, is_data=not colour)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = os.path.join(out_dir, name + ".png")
    img.file_format = "PNG"
    img.save()
    if not colour:
        img.colorspace_settings.name = "Non-Color"
    return img


def grid(n=N):
    yy, xx = np.mgrid[0:n, 0:n] / n
    return xx, yy


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def grain_wood(colour, fx=2, fy=40, dark=0.2, n=N):
    """long grain running across the picture (along u)"""
    grain = noise(fx, fy, 4, n=n)
    blotch = noise(3, 3, 3, n=n)
    figure = noise(1, 6, 3, n=n)
    v = 1.0 + 0.1 * (blotch - 0.5) + 0.14 * (grain - 0.5) + 0.06 * (figure - 0.5)
    v -= dark * np.clip((grain - 0.8) * 5, 0, 1)
    return v, grain


# ------------------------------------------------------------------ the pictures
def wall(green="#2e4a3c", rail="#8c5c35", cream="#e9dcc2"):
    """
    The pub wall, floor to ceiling in one picture 3.2 m square (houseview.ts maps it so): a skirting board, painted
    shaker panelling in deep green up to a waxed oak chair rail at a metre, warm cream plaster above. Row 0 is the
    floor (the game's walls run their v up from the floor at the picture's top).
    """
    n = 1024
    xx, yy = grid(n)
    h, s = yy * 3.2, xx * 3.2  # metres up the wall, metres along it
    green, rail, cream = hexc(green), hexc(rail), hexc(cream)
    brush = noise(3, 40, 3, n=n)
    blotch = noise(3, 3, 3, n=n)
    v = np.ones((n, n))
    rgb = np.zeros((n, n, 3))
    # Plaster.
    plaster = 1.0 + 0.05 * (blotch - 0.5) + 0.03 * (noise(8, 8, 3, n=n) - 0.5) + 0.015 * (noise(64, 64, 2, n=n) - 0.5)
    plaster -= 0.08 * np.exp(-((h - 1.0) / 0.03) ** 2) * (h > 1.0)  # soft shadow under the rail's lip
    rgb[:] = tint(plaster, cream)
    # Panelling below the rail.
    low = h < 0.92
    sl = s % 0.8
    stile = (sl < 0.09) | (sl > 0.71)
    rails = (h < 0.24) | (h > 0.8)
    inner = ~stile & ~rails & (h >= 0.12)
    p = 1.0 + 0.06 * (brush - 0.5) + 0.04 * (blotch - 0.5)
    # The recessed panel: its bevel lit along the bottom (facing up), shaded under the rail above it.
    di = np.minimum(np.minimum(sl - 0.09, 0.71 - sl), np.minimum(h - 0.24, 0.8 - h))
    bevel = inner & (di < 0.025)
    p = np.where(inner, p - 0.05, p)
    p = np.where(bevel & (h < 0.3), p + 0.16, p)
    p = np.where(bevel & (h > 0.74), p - 0.2, p)
    p = np.where(bevel & (h >= 0.3) & (h <= 0.74) & (sl < 0.4), p + 0.06, p)
    p = np.where(bevel & (h >= 0.3) & (h <= 0.74) & (sl >= 0.4), p - 0.08, p)
    # Joints between stiles and rails, and a lit top edge on the lower rail.
    p = np.where(~inner & (np.abs(h - 0.24) < 0.004), p - 0.25, p)
    p = np.where(np.abs(sl - 0.4) < 0.0025, p, p)
    # The skirting: a darker band with a lit rounded top.
    skirt = h < 0.12
    p = np.where(skirt, 0.82 + 0.04 * (brush - 0.5), p)
    p = np.where((h > 0.1) & (h < 0.12), p + 0.22 * np.sin(np.clip((h - 0.1) / 0.02, 0, 1) * math.pi), p)
    p = np.where(np.abs(h - 0.12) < 0.003, 0.55, p)
    rgb = np.where(low[..., None], tint(p, green), rgb)
    # The oak chair rail, rounded: lit on its top, falling into shade below.
    r = (h >= 0.92) & (h < 1.0)
    t = np.clip((h - 0.92) / 0.08, 0, 1)
    grain = noise(1, 60, 3, n=n)
    rv = 0.82 + 0.3 * np.sin(t * math.pi) ** 0.7 + 0.1 * (t > 0.7) + 0.08 * (grain - 0.5)
    rv = np.where(t < 0.08, 0.5, rv)
    rgb = np.where(r[..., None], tint(rv, rail), rgb)
    return rgb


def herringbone():
    """
    Sealed oak in herringbone, 2 m to a picture: blocks a twelfth of a metre wide and four times that long, each its
    own tone with the grain along it, a dark line round each and a soft lit edge. Tiles: the pattern's lattice,
    (1, 1) and (4, -4) blocks, fits 24 blocks to the picture.
    """
    T, k_len = 24, 4
    px = N / T
    tone = np.zeros((N, N))
    along = np.zeros((N, N))
    across = np.zeros((N, N))
    upright = np.zeros((N, N), bool)
    seen = set()
    tones = {}
    for m in range(-T, T):
        for k in range(-2 * T, 2 * T):
            for vertical in (False, True):
                if vertical:
                    x0, y0, w, hgt = k + k_len + m * k_len, k + 1 - k_len - m * k_len, 1, k_len
                else:
                    x0, y0, w, hgt = k + m * k_len, k - m * k_len, k_len, 1
                key = (x0 % T, y0 % T, vertical)
                if key in seen:
                    continue
                seen.add(key)
                tones[key] = rng.uniform(-0.07, 0.07)
                c0, c1 = int(round(x0 * px)), int(round((x0 + w) * px))
                r0, r1 = int(round(y0 * px)), int(round((y0 + hgt) * px))
                cols = np.arange(c0, c1)
                rows = np.arange(r0, r1)
                fc = (cols - c0 + 0.5) / max(1, c1 - c0)
                fr = (rows - r0 + 0.5) / max(1, r1 - r0)
                ix = np.ix_(rows % N, cols % N)
                tone[ix] = tones[key]
                upright[ix] = vertical
                if vertical:
                    along[ix] = fr[:, None] + 0 * fc[None, :]
                    across[ix] = fc[None, :] + 0 * fr[:, None]
                else:
                    along[ix] = fc[None, :] + 0 * fr[:, None]
                    across[ix] = fr[:, None] + 0 * fc[None, :]
    grain_h = noise(3, 48, 4)
    grain_v = noise(48, 3, 4)
    grain = np.where(upright, grain_v, grain_h)
    blotch = noise(3, 3, 3)
    v = 1.0 + tone + 0.12 * (grain - 0.5) + 0.06 * (blotch - 0.5)
    v -= 0.14 * np.clip((grain - 0.8) * 5, 0, 1)
    edge_a = np.minimum(along, 1 - along) * k_len
    edge_c = np.minimum(across, 1 - across)
    edge = np.minimum(edge_a, edge_c)
    v = np.where((across < 0.18) & (edge > 0.05), v + 0.06, v)
    v = np.where((across > 0.82) & (edge > 0.05), v - 0.06, v)
    line = edge < 0.05
    v = np.where(line, 0.45, v)
    h = np.clip(edge / 0.12, 0, 1) ** 0.5 * 0.9 + 0.1 * grain
    return tint(v, hexc("#a8784c")), h


def oak(colour="#b98a5a", fy=40):
    v, g = grain_wood(hexc(colour), fy=fy)
    return tint(v, hexc(colour)), 0.5 + 0.4 * g


def fluted():
    """the bar's front: walnut reeds standing upright, each rounded (lit down its left, shaded down its right)"""
    xx, yy = grid()
    reeds = 20
    t = (xx * reeds) % 1.0
    grain = noise(30, 2, 4)
    v = 0.92 + 0.12 * (grain - 0.5) + 0.07 * (noise(3, 3, 3) - 0.5)
    v += 0.22 * np.cos((t - 0.35) * math.pi) - 0.1
    v = np.where((t < 0.05) | (t > 0.95), 0.45, v)
    h = np.sin(t * math.pi) ** 0.5
    return tint(v, hexc("#5b3a25")), h


def brick():
    """exposed brick, warm red, each brick its own tone, light lime mortar"""
    xx, yy = grid()
    rows, cols = 16, 5
    fine = noise(16, 16, 3); blotch = noise(3, 3, 3); chips = noise(12, 12, 2)
    row = np.floor(yy * rows).astype(int)
    xs = (xx * cols + (row % 2) * 0.5) % cols
    col = np.floor(xs).astype(int)
    fx, fy = xs - col, yy * rows - row
    gx, gy = 0.04, 0.13
    e = np.minimum(np.minimum(fx, 1 - fx) / gx, np.minimum(fy, 1 - fy) / gy)
    joint = e < 1
    tone = rng.uniform(-0.12, 0.1, (rows, cols))[row % rows, col % cols]
    v = 1.0 + tone + 0.1 * (blotch - 0.5) + 0.08 * (fine - 0.5)
    v = np.where((fy < gy * 2.2) & ~joint, v + 0.1, v)
    v = np.where((fy > 1 - gy * 2.2) & ~joint, v - 0.1, v)
    v = np.where((chips > 0.88) & ~joint, v - 0.08, v)
    rgb = tint(v, hexc("#9a4b34"))
    mortar = tint(0.95 + 0.08 * (fine - 0.5), hexc("#cfc4b2"))
    rgb = np.where(joint[..., None], mortar, rgb)
    h = np.clip(e - 1, 0, 1) ** 0.5 * (0.9 + 0.1 * fine)
    return rgb, h


def metal(colour, streak_dir="h", shine=0.22, band_dir=None):
    """brushed metal: fine streaks one way, a soft painted highlight band across it (band_dir "u": the band runs up
    the picture, for turned shapes whose u goes round them)"""
    xx, yy = grid()
    streak = noise(1, 60, 3) if streak_dir == "h" else noise(60, 1, 3)
    blotch = noise(2, 2, 3)
    v = 0.92 + 0.08 * (streak - 0.5) + 0.06 * (blotch - 0.5)
    band = yy if streak_dir == "v" else xx
    if band_dir == "u":
        band = xx
        v -= 0.14 * (0.5 + 0.5 * np.cos(2 * np.pi * (xx - 0.82)))  # the side turned from the light, darker
    v += shine * np.exp(-((band - 0.32) / 0.07) ** 2) + 0.5 * shine * np.exp(-((band - 0.7) / 0.04) ** 2)
    return tint(v, hexc(colour), warm=0.02), 0.5 + 0.1 * streak


def leather():
    blotch = noise(3, 3, 4); fine = noise(48, 48, 2); creases = noise(6, 10, 3)
    v = 1.0 + 0.12 * (blotch - 0.5) + 0.05 * (fine - 0.5)
    v -= 0.12 * np.clip(1 - np.abs(creases - 0.5) * 30, 0, 1)
    v += 0.18 * np.clip(blotch - 0.75, 0, 1) * 4  # the worn, shiny high spots
    return tint(v, hexc("#7a2e24")), 0.5 + 0.3 * blotch + 0.1 * fine


def flat_paint(colour, amount=0.06, n=N):
    blotch = noise(2, 2, 4, n=n); fine = noise(32, 32, 2, n=n)
    v = 1.0 + amount * (blotch - 0.5) + amount * 0.4 * (fine - 0.5)
    return tint(v, hexc(colour))


def slate():
    xx, yy = grid()
    layers = noise(2, 30, 4); blotch = noise(3, 3, 3)
    v = 1.0 + 0.1 * (layers - 0.5) + 0.06 * (blotch - 0.5)
    v -= 0.12 * np.clip((layers - 0.85) * 6, 0, 1)
    return tint(v, hexc("#3c4044"), warm=0.0), 0.5 + 0.3 * layers


def mosaic():
    """little square tiles in copper, terracotta and black, light grout: the pizza oven's dome"""
    xx, yy = grid()
    cells = 40
    cx, cy = (xx * cells) % 1.0, (yy * cells) % 1.0
    ix, iy = (xx * cells).astype(int), (yy * cells).astype(int)
    palette = np.array([hexc("#b5643a"), hexc("#c9793f"), hexc("#8e4a2c"), hexc("#2a2422"), hexc("#d79a5c")])
    pick = rng.choice(len(palette), size=(cells, cells), p=[0.3, 0.25, 0.2, 0.1, 0.15])
    base = palette[pick[iy % cells, ix % cells]]
    shade = 1.0 + 0.1 * (rng.random((cells, cells))[iy % cells, ix % cells] - 0.5)
    shade = np.where(cy < 0.25, shade + 0.12, shade)
    rgb = np.clip(base * shade[..., None], 0, 1)
    grout = (cx < 0.1) | (cy < 0.1)
    rgb = np.where(grout[..., None], hexc("#d8d0c2"), rgb)
    h = np.where(grout, 0.0, 1.0)
    return rgb, h


def rug():
    """a modern flat-weave rug: a cream border, a terracotta field with a navy and cream lattice of diamonds"""
    xx, yy = grid()
    fibre = noise(120, 120, 2); blotch = noise(3, 3, 3)
    edge = np.minimum(np.minimum(xx, 1 - xx), np.minimum(yy, 1 - yy))
    rgb = np.zeros((N, N, 3)) + hexc("#b4583b")
    lat = (np.abs(((xx * 4 + yy * 3) % 1.0) - 0.5) < 0.06) | (np.abs(((xx * 4 - yy * 3) % 1.0) - 0.5) < 0.06)
    rgb[lat] = hexc("#2d3a55")
    dots = (np.abs(((xx * 4 + yy * 3) % 1.0) - 0.5) < 0.03) & (np.abs(((xx * 4 - yy * 3) % 1.0) - 0.5) < 0.03)
    rgb[dots] = hexc("#e8dcc0")
    rgb[edge < 0.09] = hexc("#e3d6bb")
    rgb[(edge >= 0.06) & (edge < 0.075)] = hexc("#2d3a55")
    rgb *= (0.9 + 0.12 * fibre + 0.06 * (blotch - 0.5))[..., None]
    return np.clip(rgb, 0, 1)


def chalk():
    blotch = noise(3, 3, 4); smudge = noise(8, 3, 3)
    v = 1.0 + 0.18 * (blotch - 0.5) + 0.15 * np.clip(smudge - 0.6, 0, 1) * 3
    return tint(v, hexc("#26302b"), warm=0.0)


def backlight():
    """a shelf bay's glow: brightest along the bottom where the strip light is, fading up, warm amber"""
    xx, yy = grid()
    up = 1 - yy  # 1 at the top of the picture
    glow = 0.35 + 0.75 * np.exp(-(1 - up) * 0) * np.exp(-up * 2.6)
    glow *= 0.85 + 0.15 * np.sin(xx * math.pi) ** 0.5
    rgb = glow[..., None] * hexc("#ffb862")
    return np.clip(rgb, 0, 1)


def fridge():
    """a bottle fridge's lit inside seen through its glass door: cool white, two wire shelves, rows of bottles"""
    xx, yy = grid()
    rgb = np.zeros((N, N, 3)) + hexc("#dfe9ee") * (0.8 + 0.2 * (1 - yy))[..., None]
    colours = [hexc("#2f6b3a"), hexc("#7a4a1c"), hexc("#c8d2c6"), hexc("#a03a2a"), hexc("#3a5a8a")]
    for shelf_top, shelf_bottom in ((0.06, 0.47), (0.53, 0.94)):
        rgb[(yy > shelf_bottom) & (yy < shelf_bottom + 0.025)] = hexc("#8a9296")
        for i in range(9):
            cx = (i + 0.5) / 9 + rng.uniform(-0.01, 0.01)
            c = colours[int(rng.integers(len(colours)))]
            neck_top = shelf_top + 0.08
            body_top = shelf_top + 0.2
            body = (np.abs(xx - cx) < 0.04) & (yy > body_top) & (yy < shelf_bottom)
            shoulder = (np.abs(xx - cx) < 0.04 - 0.025 * (body_top - yy) / 0.12) & (yy > neck_top) & (yy <= body_top)
            neck = (np.abs(xx - cx) < 0.013) & (yy > neck_top - 0.04) & (yy <= neck_top)
            label = (np.abs(xx - cx) < 0.04) & (yy > body_top + 0.06) & (yy < body_top + 0.15)
            m = body | shoulder | neck
            rgb[m] = c * 0.85
            rgb[m & (np.abs(xx - cx + 0.02) < 0.006)] = np.clip(c + 0.35, 0, 1)
            rgb[label] = hexc("#f0e6cc")
    return rgb


def poster(kind):
    """framed posters: graphic, no lettering"""
    xx, yy = grid()
    up = 1 - yy
    if kind == "pint":
        rgb = np.zeros((N, N, 3)) + hexc("#e2a93c")
        r = np.hypot(xx - 0.5, yy - 0.45)
        rgb[r < 0.34] = hexc("#f4e6c4")
        glass = (np.abs(xx - 0.5) < 0.1 + 0.05 * (yy - 0.25) / 0.45) & (yy > 0.25) & (yy < 0.7)
        rgb[glass] = hexc("#c6782a")
        rgb[glass & (np.abs(xx - 0.44) < 0.015)] = hexc("#e7a650")
        foam = (np.abs(xx - 0.5) < 0.11) & (yy > 0.18) & (yy <= 0.27)
        rgb[foam] = hexc("#fff8ea")
        for k in range(3):
            rgb[(yy > 0.83 + k * 0.045) & (yy < 0.855 + k * 0.045)] = hexc("#2e4a3c")
    elif kind == "castle":
        sky = smoothstep(0.0, 0.75, yy)
        rgb = (1 - sky)[..., None] * hexc("#3f7f86") + sky[..., None] * hexc("#f0b46a")
        sun = np.hypot(xx - 0.62, yy - 0.5) < 0.13
        rgb[sun] = hexc("#fde3a7")
        hill1 = yy > 0.66 + 0.06 * np.sin(xx * 5.5 + 1)
        rgb[hill1] = hexc("#2f5d5a")
        keep = ((np.abs(xx - 0.3) < 0.07) & (yy > 0.44)) | ((np.abs(xx - 0.3) < 0.025) & (yy > 0.38))
        battlements = (np.abs(xx - 0.3) < 0.07) & (yy > 0.42) & (yy <= 0.44) & ((xx * 60) % 2 < 1)
        rgb[(keep | battlements) & (yy < 0.7)] = hexc("#23393a")
        hill2 = yy > 0.8 + 0.05 * np.sin(xx * 3.2 + 3)
        rgb[hill2] = hexc("#1e3a36")
    else:  # hops
        rgb = np.zeros((N, N, 3)) + hexc("#efe4cc")
        rgb[np.hypot(xx - 0.5, yy - 0.5) < 0.36] = hexc("#c4643f")
        cone = ((xx - 0.5) / 0.14) ** 2 + ((yy - 0.52) / 0.24) ** 2 < 1
        scales = ((yy * 22 + np.abs(xx - 0.5) * 14) % 1.0) < 0.82
        rgb[cone] = hexc("#5f8a3c")
        rgb[cone & ~scales] = hexc("#3e6330")
        stem = (np.abs(xx - 0.5) < 0.008) & (yy > 0.2) & (yy < 0.3)
        rgb[stem] = hexc("#3e6330")
        leaf = ((xx - 0.6) / 0.09) ** 2 + ((yy - 0.24) / 0.04) ** 2 < 1
        rgb[leaf] = hexc("#5f8a3c")
    grainy = noise(90, 90, 2)
    return np.clip(rgb * (0.95 + 0.08 * grainy)[..., None], 0, 1)


# ------------------------------------------------------------------ the rest of her building (2026-12-04, later)
# Her bedroom and bathroom, the stair hall and the floor upstairs, made modern to match the pub: the same painted
# technique, the same family of colours (deep paint, warm cream, oak, brass, black steel).

def tile_wall():
    """
    The bathroom wall, floor to ceiling in one picture 3.2 m square like the pub wall: white metro tiles, bevelled
    and laid in a running bond, up to 1.35 m, a slim black trim, then soft sage plaster. Row 0 is the floor.
    """
    n = 1024
    xx, yy = grid(n)
    h, s = yy * 3.2, xx * 3.2
    blotch = noise(3, 3, 3, n=n)
    plaster = 1.0 + 0.05 * (blotch - 0.5) + 0.025 * (noise(10, 10, 3, n=n) - 0.5)
    plaster -= 0.07 * np.exp(-((h - 1.37) / 0.025) ** 2) * (h > 1.37)
    rgb = tint(plaster, hexc("#a9b9a2"))
    # Tiles 0.2 m long and 0.1 m high (a whole number to the picture, so it tiles), every other row shifted half.
    th, tw = 0.1, 0.2
    row = np.floor(h / th)
    fy = h / th - row
    fx = ((s + (row % 2) * tw / 2) / tw) % 1.0
    edge = np.minimum(np.minimum(fx, 1 - fx) * tw, np.minimum(fy, 1 - fy) * th)
    tone = rng.uniform(-0.03, 0.03, (40, 20))[row.astype(int) % 40, (np.floor((s + (row % 2) * tw / 2) / tw)).astype(int) % 20]
    v = 1.0 + tone + 0.02 * (blotch - 0.5)
    v = np.where(edge < 0.012, v - 0.08 + 0.06 * (fy > 0.5), v)  # the bevel, lit on its top edge
    v = np.where((fy > 0.55) & (fy < 0.75) & (fx > 0.1) & (fx < 0.5), v + 0.05, v)  # the glaze's soft shine
    v = np.where(edge < 0.004, 0.72, v)  # the grout
    tiles = tint(v, hexc("#f1efe9"), warm=0.0)
    low = h < 1.35
    rgb = np.where(low[..., None], tiles, rgb)
    trim = (h >= 1.35) & (h < 1.38)
    rgb = np.where(trim[..., None], tint(0.9 + 0.25 * (h - 1.35) / 0.03, hexc("#2b2b2e"), warm=0.0), rgb)
    return rgb


def tile_floor():
    """black and white checkerboard tiles, 0.3 m, with pale grout and a soft glaze: 1.2 m to the picture"""
    xx, yy = grid()
    cells = 4
    cx, cy = (xx * cells) % 1.0, (yy * cells) % 1.0
    ix, iy = (xx * cells).astype(int), (yy * cells).astype(int)
    dark = (ix + iy) % 2 == 1
    blotch = noise(4, 4, 3)
    fine = noise(40, 40, 2)
    v = 1.0 + 0.05 * (blotch - 0.5) + 0.03 * (fine - 0.5)
    edge = np.minimum(np.minimum(cx, 1 - cx), np.minimum(cy, 1 - cy))
    v = np.where(edge < 0.04, v + 0.05 * (cy < 0.5), v)
    rgb = np.where(dark[..., None], tint(v, hexc("#2c2c30"), warm=0.0), tint(v, hexc("#ece8e0"), warm=0.0))
    rgb = np.where((edge < 0.012)[..., None], hexc("#b9b4aa"), rgb)
    h = np.clip(edge / 0.03, 0, 1)
    return rgb, h


def duvet():
    """a white linen duvet: soft blotches, long gentle creases, the linen's slub: one picture a metre"""
    blotch = noise(3, 3, 4)
    creases = noise(5, 2, 4)
    slub = noise(4, 120, 2)
    v = 1.0 + 0.06 * (blotch - 0.5) + 0.03 * (slub - 0.5)
    v -= 0.09 * np.clip(1 - np.abs(creases - 0.5) * 14, 0, 1)
    v += 0.05 * np.clip(1 - np.abs(creases - 0.62) * 14, 0, 1)
    return tint(v, hexc("#efeae2"), warm=0.03), 0.5 + 0.3 * creases


def knit():
    """a chunky knitted throw in mustard: columns of V stitches, each lit on its upper edge"""
    xx, yy = grid()
    cols, rows = 10, 16
    u, w = (xx * cols) % 1.0, (yy * rows) % 1.0
    half = np.where(u < 0.5, u * 2, (1 - u) * 2)  # 0 at the stitch's middle, 1 at its sides
    leg = (w - half * 0.5) % 1.0
    v = 0.78 + 0.32 * np.sin(np.clip(leg, 0, 1) * math.pi) ** 0.7
    v = np.where(np.abs(u - 0.5) < 0.04, 0.6, v)
    v += 0.06 * (noise(3, 3, 3) - 0.5)
    return tint(v, hexc("#c48a2e")), v


def velvet():
    """channel-tufted velvet for headboards and the ottoman: upright channels, each round, the pile's sheen soft"""
    xx, yy = grid()
    channels = 6
    t = (xx * channels) % 1.0
    v = 0.86 + 0.24 * np.sin(t * math.pi) ** 0.6 + 0.06 * np.cos((t - 0.3) * math.pi)
    v = np.where((t < 0.03) | (t > 0.97), 0.45, v)
    v += 0.07 * (noise(3, 6, 3) - 0.5) + 0.03 * (noise(40, 40, 2) - 0.5)
    return tint(v, hexc("#2f5b57"), warm=0.02), np.sin(t * math.pi) ** 0.5


def sheer():
    """sheer linen curtains drawn over a window by day: off-white voile in soft upright folds, the light behind it"""
    xx, yy = grid()
    folds = 9
    f = np.sin(xx * folds * 2 * math.pi + 0.6 * np.sin(xx * 7)) * 0.5 + 0.5
    glow = 0.72 + 0.22 * np.sin(xx * math.pi) ** 0.8 + 0.06 * (1 - yy)
    v = glow * (0.86 + 0.14 * f) + 0.03 * (noise(4, 60, 2) - 0.5)
    rgb = np.clip(v[..., None] * hexc("#fbf6ec"), 0, 1)
    # the hem's doubled cloth at the foot, a touch denser
    rgb = np.where((yy > 0.93)[..., None], rgb * 0.92, rgb)
    return rgb


def frosted():
    """frosted bathroom glass with daylight behind it: pale and cool, brighter up high, finely grained"""
    xx, yy = grid()
    v = 0.78 + 0.18 * (1 - yy) + 0.04 * (noise(3, 3, 3) - 0.5) + 0.05 * (noise(90, 90, 2) - 0.5)
    v *= 0.9 + 0.1 * np.sin(xx * math.pi) ** 0.5
    return np.clip(v[..., None] * hexc("#e6f0f2"), 0, 1)


def runner():
    """a wool runner for the stairs and the corridor: navy, with cream and rust stripes near each edge (rows run across
    it, so it reads the same however long it is stretched)"""
    xx, yy = grid()
    rgb = np.zeros((N, N, 3)) + hexc("#28344a")
    edge = np.minimum(yy, 1 - yy)
    rgb[edge < 0.05] = hexc("#b4583b")
    rgb[(edge >= 0.09) & (edge < 0.12)] = hexc("#e3d6bb")
    rgb[(edge >= 0.15) & (edge < 0.16)] = hexc("#b4583b")
    fibre = noise(120, 6, 2)
    rgb *= (0.9 + 0.14 * fibre + 0.04 * (noise(3, 3, 3) - 0.5))[..., None]
    return np.clip(rgb, 0, 1)


def rug_soft():
    """a bedroom rug: cream berber wool with a charcoal trellis and a plain border"""
    xx, yy = grid()
    fibre = noise(140, 140, 2)
    rgb = np.zeros((N, N, 3)) + hexc("#e4d9c4")
    a, b = (xx * 5 + yy * 4) % 1.0, (xx * 5 - yy * 4) % 1.0
    lat = (np.abs(a - 0.5) < 0.025) | (np.abs(b - 0.5) < 0.025)
    edge = np.minimum(np.minimum(xx, 1 - xx), np.minimum(yy, 1 - yy))
    rgb[lat & (edge > 0.1)] = hexc("#4a4744")
    rgb[(edge >= 0.05) & (edge < 0.07)] = hexc("#4a4744")
    rgb *= (0.88 + 0.16 * fibre)[..., None]
    return np.clip(rgb, 0, 1)


# ------------------------------------------------------------------ all of them
@dataclass
class Tex:
    image: "bpy.types.Image"
    normal: "bpy.types.Image | None"
    emissive: bool
    scale: float  # metres one picture covers (0: fitted to its face)


def make_all(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    out = {}

    def add(name, rgb, h=None, strength=1.0, emissive=False, scale=1.0):
        img = save(f"TP_{name}", rgb, out_dir)
        nrm = save(f"TP_{name}_N", normal_from(h, strength), out_dir, colour=False) if h is not None else None
        out[name] = Tex(img, nrm, emissive, scale)

    add("wall", wall(), scale=3.2)
    rgb, h = herringbone(); add("floor", rgb, h, 1.2, scale=2.0)
    rgb, h = oak(); add("oak", rgb, h, 0.6, scale=1.2)
    rgb, h = oak("#5e3d28", 30); add("walnut", rgb, h, 0.6, scale=1.0)
    rgb, h = oak("#4b3223", 24); add("beam", rgb, h, 0.8, scale=2.0)
    rgb, h = fluted(); add("fluted", rgb, h, 1.6, scale=0.5)
    rgb, h = brick(); add("brick", rgb, h, 1.8, scale=1.2)
    rgb, h = metal("#b8bec3"); add("steel", rgb, h, 0.2, scale=0.6)
    rgb, h = metal("#9fa6ab", "v", 0.3, "u"); add("kegsteel", rgb, h, 0.2, scale=0)
    rgb, h = metal("#2b2b2e", shine=0.35); add("black", rgb, h, 0.2, scale=0.6)
    rgb, h = metal("#c79a4c", "v", 0.3); add("brass", rgb, h, 0.2, scale=0.3)
    rgb, h = leather(); add("leather", rgb, h, 0.6, scale=0.5)
    rgb, h = slate(); add("slate", rgb, h, 0.6, scale=1.0)
    rgb, h = mosaic(); add("mosaic", rgb, h, 0.8, scale=0.6)
    add("ceiling", flat_paint("#eee6d6", 0.05), scale=2.0)
    add("rug", rug(), scale=0)
    add("chalk", chalk(), scale=0)
    add("backlight", backlight(), emissive=True, scale=0)
    add("fridge", fridge(), emissive=True, scale=0)
    for kind in ("pint", "castle", "hops"):
        add(f"poster_{kind}", poster(kind), scale=0)
    # The rest of her building (made after the pub's own, so those come out exactly as before).
    add("wall_bed", wall("#34465c", "#5e3d28", "#ecdccb"), scale=3.2)
    add("tile_wall", tile_wall(), scale=3.2)
    rgb, h = tile_floor(); add("tile_floor", rgb, h, 0.8, scale=1.2)
    rgb, h = duvet(); add("duvet", rgb, h, 0.5, scale=1.0)
    rgb, h = knit(); add("knit", rgb, h, 0.8, scale=0.5)
    rgb, h = velvet(); add("velvet", rgb, h, 0.8, scale=0.6)
    add("sheer", sheer(), emissive=True, scale=0)
    add("frosted", frosted(), emissive=True, scale=0)
    add("runner", runner(), scale=0)
    add("rug_soft", rug_soft(), scale=0)
    add("paint_green", flat_paint("#2e4a3c", 0.07), scale=1.0)
    add("paint_white", flat_paint("#ece6da", 0.05), scale=1.0)
    for name, rgb in out.items():
        print(f"pub_tex: TP_{name}")
    return out
