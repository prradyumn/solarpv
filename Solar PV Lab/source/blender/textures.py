"""Procedural texture generation (numpy + PIL). Writes PNGs into blender/tex/.
Run:  python blender/textures.py   (any python with numpy+pillow)

Cell texture follows the CELL UV CONTRACT (contracts/scene-manifest.md):
  image top row  = glTF v=0 = module BOTTOM (front/low) edge = cell row 0
  image left col = u=0 = cell column 0 (left/west, seen from the glass side)
  so each cell slot is exactly (1/6 of width) x (1/24 of height) of the image.
"""
import os, sys, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, 'tex')
os.makedirs(TEX, exist_ok=True)
RNG = np.random.default_rng(7)

# module cell-matrix geometry (mm) — must match module.py
COLS, ROWS = 6, 24
SLOT_W, SLOT_H = 182.0, 91.5
MAT_W, MAT_H = COLS * SLOT_W, ROWS * SLOT_H   # 1092 x 2196


def cover(d, w, p):
    """Box-filtered coverage of a line of width w at distance d for pixel size p."""
    return np.clip((w / 2 + p / 2 - np.abs(d)) / p, 0, np.minimum(w, p) / p)


def periodic_noise(n, beta=2.0, seed=0, shape=None):
    """Seamless (periodic) fractal noise via spectral synthesis. Returns array in ~[-1, 1]."""
    rng = np.random.default_rng(seed)
    h, w = shape or (n, n)
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.fftfreq(w)[None, :]
    f = np.sqrt(fx * fx + fy * fy)
    f[0, 0] = 1
    amp = 1.0 / f ** (beta / 2)
    amp[0, 0] = 0
    ph = rng.uniform(0, 2 * np.pi, (h, w))
    spec = amp * np.exp(1j * ph)
    img = np.real(np.fft.ifft2(spec))
    img -= img.mean()
    img /= (np.abs(img).max() + 1e-9)
    return img


def save(arr, name, mode='RGB', size=None):
    a = np.clip(arr, 0, 255).astype(np.uint8)
    im = Image.fromarray(a, mode)
    if size:
        im = im.resize(size, Image.LANCZOS)
    p = os.path.join(TEX, name)
    im.save(p, optimize=True)
    print('wrote', p, im.size)
    return p


# ----------------------------------------------------------------------------- cells
def cells(W=2048, H=4096, out=(1024, 2048)):
    p = MAT_W / W  # mm per px (x); y same aspect approx
    py = MAT_H / H
    X = (np.arange(W) + 0.5) * p
    Y = (np.arange(H) + 0.5) * py           # from module bottom (row 0) — image top row
    Xg, Yg = np.meshgrid(X, Y)
    c = np.minimum((Xg // SLOT_W).astype(int), COLS - 1)
    r = np.minimum((Yg // SLOT_H).astype(int), ROWS - 1)
    x = Xg - c * SLOT_W
    y = Yg - r * SLOT_H
    gl = gr = 1.0
    gb = np.where(r == ROWS // 2, 2.9, 1.0)          # mid split: wider gap above row 11 / below row 12
    gt = np.where(r == ROWS // 2 - 1, 2.9, 1.0)
    inside = (x > gl) & (x < SLOT_W - gr) & (y > gb) & (y < SLOT_H - gt)
    ch = 7.5  # chamfer leg, mm (original wafer corners only)
    even = (r % 2 == 0)
    xl, xr = x - gl, (SLOT_W - gr) - x
    yb, yt = y - gb, (SLOT_H - gt) - y
    cham = np.where(even, (xl + yb < ch) | (xr + yb < ch), (xl + yt < ch) | (xr + yt < ch))
    inside &= ~cham
    edge_d = np.minimum.reduce([xl, xr, yb, yt])

    # base colour per cell (sRGB 0..255), slight crystalline/tone variation
    cell_id = r * COLS + c
    tone = RNG.normal(0, 1, COLS * ROWS)[cell_id]
    hue = RNG.normal(0, 1, COLS * ROWS)[cell_id]
    lowf = periodic_noise(0, 2.6, seed=3, shape=(H // 8, W // 8))
    lowf = np.kron(lowf, np.ones((8, 8)))[:H, :W]
    grain = RNG.normal(0, 1, (H, W))
    R = 21 + 1.0 * tone + 1.6 * lowf + 1.0 * grain
    G = 22 + 1.0 * tone + 1.6 * lowf + 1.0 * grain + 0.4 * hue
    B = 33 + 1.3 * tone + 2.2 * lowf + 1.2 * grain + 0.9 * hue
    # edge isolation band — slightly greyer
    eb = np.clip(1 - edge_d / 0.9, 0, 1) * inside
    R += 22 * eb; G += 23 * eb; B += 26 * eb
    # fingers: horizontal thin lines (along u), pitch 1.6 mm
    fpitch = 1.6
    fd = ((y + 0.3) % fpitch) - fpitch / 2
    fing = cover(fd, 0.09, py) * inside
    R += 150 * fing; G += 150 * fing; B += 150 * fing

    # white backsheet everywhere outside cells
    white = np.array([232, 233, 229], float)
    col = np.stack([R, G, B], -1)
    col = np.where(inside[..., None], col, white + RNG.normal(0, 1.2, (H, W, 1)))

    # multi-busbar round wires: 16 per cell, vertical (along v); continue across row gaps but stop at the mid split
    nbb = 12
    pitch = (SLOT_W - 2 * 4.0) / nbb
    wx = (x - 4.0) % pitch - pitch / 2
    in_col = (x > 4.0) & (x < SLOT_W - 4.0)
    mid_gap = ((r == ROWS // 2) & (y < 2.9)) | ((r == ROWS // 2 - 1) & (y > SLOT_H - 2.9))
    in_gap = ~inside & in_col
    wire = cover(wx, np.where(in_gap, 0.7, 0.42), p) * in_col * (~mid_gap)
    wire_core = cover(wx, 0.14, p) * in_col * (~mid_gap)      # specular highlight on round wire
    wcol = np.array([150, 152, 156], float)
    col = col * (1 - wire[..., None]) + wcol * wire[..., None] + 60 * wire_core[..., None]
    # solder pads along each wire (~every 13 mm): small bright dots
    pd = ((y - 6.0) % 13.0) - 6.5
    pad = cover(wx, 1.1, p) * cover(pd, 1.5, py) * inside
    col = col * (1 - pad[..., None]) + np.array([200, 200, 204]) * pad[..., None]
    wire = np.maximum(wire, pad)

    # mid bus ribbon across the split line (horizontal)
    yb_mid = Yg - (ROWS // 2) * SLOT_H
    bus = cover(yb_mid, 1.4, py)
    col = col * (1 - bus[..., None]) + np.array([176, 178, 182]) * bus[..., None]

    rough = np.where(inside, 0.40, 0.62) * (1 - wire) + 0.28 * wire
    rough = rough * (1 - bus) + 0.3 * bus
    metal = np.clip(0.85 * wire + 0.9 * bus, 0, 1)
    orm = np.stack([np.full_like(rough, 255), rough * 255, metal * 255], -1)
    save(col, 'cells_color.png', size=out)
    save(orm, 'cells_orm.png', size=out)
    # height -> tangent-space normal (OpenGL / glTF convention, image-up = +Y)
    wr = np.sqrt(np.clip(1 - (wx / 0.22) ** 2, 0, 1)) * in_col * (~mid_gap)
    hgt = -0.35 * (~inside) + 0.25 * fing + 0.9 * wr + 0.7 * bus + 0.5 * pad + 0.02 * grain * inside
    hgt = np.array(Image.fromarray(hgt.astype(np.float32), 'F').resize(out, Image.BILINEAR))
    save(normal_from_height(hgt, 3.0), 'cells_normal.png')


def normal_from_height(h, strength=2.0, wrap=False):
    if wrap:
        gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2; gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / 2
    else:
        gx = np.gradient(h, axis=1); gy = -np.gradient(h, axis=0)     # gy: derivative toward image-up
    nx, ny, nz = -gx * strength, -gy * strength, np.ones_like(h)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (nz / l * 0.5 + 0.5) * 255], -1)


def scratches(n=512):
    """Anodised-frame micro scratches + slight brushing, seamless normal + roughness (G)."""
    rng = np.random.default_rng(71)
    h = 0.15 * periodic_noise(0, 3.5, 72, shape=(n, n))
    # brushing along u
    br = RNG.normal(0, 1, (n, 1)) * 0.25
    h = h + np.repeat(br, n, 1) * 0.3
    im = Image.new('F', (n, n), 0.0); d = ImageDraw.Draw(im)
    for i in range(160):
        x, y = rng.uniform(0, n), rng.uniform(0, n)
        a = rng.normal(0, 0.35) if rng.random() < 0.7 else rng.uniform(0, np.pi)
        L = rng.uniform(8, 60)
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                d.line([x + ox, y + oy, x + ox + L * np.cos(a), y + oy + L * np.sin(a)], fill=float(rng.uniform(0.4, 1.0)), width=1)
    sc = np.array(im)
    h = h - 0.8 * sc
    save(normal_from_height(h, 1.2, wrap=True), 'frame_scratch_normal.png')
    rough = 0.33 + 0.05 * periodic_noise(0, 2.0, 73, shape=(n, n)) + 0.18 * sc
    save(np.stack([np.full_like(rough, 255), rough * 255, np.full_like(rough, 255)], -1), 'frame_orm.png')


def spangle(n=512):
    """Hot-dip galvanised spangle: Voronoi crystals with per-cell tone & roughness, seamless."""
    rng = np.random.default_rng(81)
    k = 140
    pts = rng.uniform(0, n, (k, 2))
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    best = np.full((n, n), 1e9, np.float32); second = np.full((n, n), 1e9, np.float32); idx = np.zeros((n, n), int)
    for i, (px, py) in enumerate(pts):
        dx = np.abs(xx - px); dx = np.minimum(dx, n - dx)
        dy = np.abs(yy - py); dy = np.minimum(dy, n - dy)
        d = dx * dx + dy * dy
        m = d < best
        second = np.where(m, best, np.minimum(second, d)); idx = np.where(m, i, idx); best = np.where(m, d, best)
    edge = np.clip((np.sqrt(second) - np.sqrt(best)) / 2.0, 0, 1)
    tone = rng.normal(0, 1, k)[idx]
    a = periodic_noise(0, 2.4, 82, shape=(n, n))
    v = 166 + 9 * tone + 8 * a - 18 * (1 - edge)
    col = np.stack([v * 0.98, v * 1.0, v * 1.025], -1)
    rough = 0.38 + 0.10 * np.tanh(tone) + 0.06 * a + 0.12 * (1 - edge)
    orm = np.stack([np.full_like(v, 255), rough * 255, np.full_like(v, 255)], -1)
    save(col, 'galv_color.png'); save(orm, 'galv_orm.png')


def rgba_decals():
    """Alpha decals: rust streak (below bolts), tar patch, screed crack, pigeon net."""
    rng = np.random.default_rng(91)
    # rust streak 128x256: streak runs down from top
    W, H = 128, 256
    yy, xx = np.mgrid[0:H, 0:W] / np.array([H, W])[:, None, None]
    a = np.zeros((H, W))
    for i in range(6):
        x0 = 0.5 + rng.normal(0, 0.12); w = rng.uniform(0.04, 0.12); ln = rng.uniform(0.4, 1.0)
        a += np.exp(-((xx - x0) / w) ** 2) * np.clip(1 - yy / ln, 0, 1) ** 1.5 * rng.uniform(0.4, 0.9)
    a = np.clip(a * (0.85 + 0.3 * periodic_noise(0, 2.0, 92, shape=(H, W))), 0, 1)
    col = np.stack([np.full_like(a, 120), np.full_like(a, 62), np.full_like(a, 28)], -1)
    Image.fromarray(np.dstack([col, a * 255]).astype(np.uint8), 'RGBA').save(os.path.join(TEX, 'rust_streak.png'))
    # tar patch 256: irregular blob, glossy black
    n = 256
    yy, xx = np.mgrid[0:n, 0:n] / n - 0.5
    r = np.sqrt(xx ** 2 + yy ** 2)
    nz = periodic_noise(0, 2.2, 93, shape=(n, n))
    a = np.clip((0.36 + 0.12 * nz - r) / 0.03, 0, 1)
    col = np.stack([np.full_like(a, 20), np.full_like(a, 19), np.full_like(a, 18)], -1) + 6 * nz[..., None]
    Image.fromarray(np.dstack([np.clip(col, 0, 255), a * 255]).astype(np.uint8), 'RGBA').save(os.path.join(TEX, 'tar_patch.png'))
    # crack 512x128: branching dark line
    W, H = 512, 128
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
    x, y = 0.0, H / 2
    while x < W:
        nx, ny = x + rng.uniform(6, 16), np.clip(y + rng.normal(0, 4), 20, H - 20)
        d.line([x, y, nx, ny], fill=255, width=int(rng.integers(1, 3)))
        if rng.random() < 0.08:
            bx, by = nx, ny
            for k in range(int(rng.integers(3, 7))):
                ex, ey = bx + rng.uniform(4, 10), by + rng.normal(0, 6)
                d.line([bx, by, ex, ey], fill=200, width=1); bx, by = ex, ey
        x, y = nx, ny
    a = np.array(im.filter(ImageFilter.GaussianBlur(0.6))).astype(float)
    col = np.full((H, W, 3), 38.0)
    Image.fromarray(np.dstack([col, a]).astype(np.uint8), 'RGBA').save(os.path.join(TEX, 'screed_crack.png'))
    # pigeon net 256: diamond mesh, alpha-masked
    n = 256
    yy, xx = np.mgrid[0:n, 0:n] / n
    pitch = 1 / 8
    u = ((xx + yy) % pitch) / pitch; v = ((xx - yy) % pitch) / pitch
    line = (((u < 0.05) | (u > 0.95)) | ((v < 0.05) | (v > 0.95))).astype(float)
    col = np.full((n, n, 3), 40.0)
    Image.fromarray(np.dstack([col, line * 255]).astype(np.uint8), 'RGBA').save(os.path.join(TEX, 'pigeon_net.png'))
    print('wrote decals')


def dcdb_label():
    W, H = 512, 128
    im = Image.new('RGB', (W, H), (240, 240, 236)); d = ImageDraw.Draw(im)
    d.rectangle([3, 3, W - 4, H - 4], outline=(30, 30, 30), width=3)
    d.text((18, 10), 'DC DISTRIBUTION BOX', fill=(20, 20, 20), font=font(40, True))
    d.text((18, 70), '2 strings · fuse 15 A gPV · SPD II · 1000 V DC', fill=(40, 40, 40), font=font(24))
    p = os.path.join(TEX, 'dcdb_label.png'); im.save(p); print('wrote', p)


# ----------------------------------------------------------------------------- module back label
def font(sz, bold=False):
    cands = ['/usr/share/fonts/truetype/google-fonts/ofl/opensans/OpenSans[wdth,wght].ttf',
             '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']
    for c in cands:
        if os.path.exists(c):
            try:
                f = ImageFont.truetype(c, sz)
                if bold:
                    try:
                        f.set_variation_by_name('Bold')
                    except Exception:
                        pass
                return f
            except Exception:
                pass
    return ImageFont.load_default()


def label():
    W, H = 1024, 640
    im = Image.new('RGB', (W, H), (246, 246, 242))
    d = ImageDraw.Draw(im)
    d.rectangle([10, 10, W - 11, H - 11], outline=(40, 40, 40), width=4)
    d.text((40, 30), 'PHOTOVOLTAIC MODULE', fill=(25, 25, 25), font=font(54, True))
    d.text((40, 100), 'Mono PERC  ·  144 half-cut cells  ·  Generic 540 Wp', fill=(60, 60, 60), font=font(30))
    d.line([40, 150, W - 40, 150], fill=(40, 40, 40), width=3)
    rows = [('Max. power (Pmax)', '540 W'), ('Voltage at Pmax (Vmp)', '41.6 V'), ('Current at Pmax (Imp)', '12.99 A'),
            ('Open-circuit voltage (Voc)', '49.6 V'), ('Short-circuit current (Isc)', '13.86 A'),
            ('Max. system voltage', '1500 V DC'), ('Max. series fuse rating', '25 A'),
            ('Dimensions', '2278 × 1134 × 35 mm')]
    y = 168
    for k, v in rows:
        d.text((40, y), k, fill=(30, 30, 30), font=font(30))
        d.text((640, y), v, fill=(10, 10, 10), font=font(30, True))
        y += 44
    d.text((40, H - 72), 'STC: 1000 W/m², 25 °C, AM 1.5', fill=(70, 70, 70), font=font(26))
    # generic safety symbols: double insulation + warning triangle + barcode
    d.rectangle([W - 250, H - 100, W - 190, H - 40], outline=(20, 20, 20), width=4)
    d.rectangle([W - 237, H - 87, W - 203, H - 53], outline=(20, 20, 20), width=4)
    d.polygon([(W - 160, H - 40), (W - 120, H - 108), (W - 80, H - 40)], outline=(20, 20, 20), width=5)
    d.text((W - 126, H - 86), '!', fill=(20, 20, 20), font=font(36, True))
    x = 540
    rng = np.random.default_rng(11)
    for i in range(48):
        w = int(rng.integers(1, 4))
        if rng.random() > 0.4:
            d.rectangle([x, 520, x + w, 560], fill=(15, 15, 15))
        x += w + 1
    p = os.path.join(TEX, 'module_label.png')
    im.save(p)
    print('wrote', p)


# ----------------------------------------------------------------------------- site tiling materials
def concrete(n=1024):
    """Weathered grey cement screed: seamless."""
    a = periodic_noise(n, 2.2, 1)
    b = periodic_noise(n, 1.6, 2)
    c = periodic_noise(n, 3.0, 4)
    g = RNG.normal(0, 1, (n, n))
    # aggregate speckles
    sp = (RNG.random((n, n)) > 0.985).astype(float)
    sp = np.array(Image.fromarray((sp * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))) / 255.0
    base = 142 + 16 * a + 7 * b + 5 * g - 22 * np.clip(c, 0, 1) ** 1.5 * 1.6 - 18 * sp
    stain = np.clip(periodic_noise(n, 3.2, 9), 0, 1) ** 2 * 40
    v = base - stain
    col = np.stack([v * 1.0, v * 0.955, v * 0.88], -1)
    rough = 0.82 + 0.08 * b - 0.05 * np.clip(c, 0, 1)
    orm = np.stack([np.full_like(v, 255), rough * 255, np.zeros_like(v)], -1)
    save(col, 'concrete_color.png'); save(orm, 'concrete_orm.png')


def membrane(n=1024):
    """Off-white elastomeric waterproof coat, dusty and patchy: seamless."""
    a = periodic_noise(n, 2.4, 21)
    b = periodic_noise(n, 1.4, 22)
    dirt = np.clip(periodic_noise(n, 3.4, 23), 0, 1) ** 1.5
    g = RNG.normal(0, 1, (n, n))
    v = 182 + 8 * a + 4 * b + 2.5 * g - 60 * dirt
    col = np.stack([v * 1.0, v * 0.985, v * 0.955], -1)
    col[..., 0] += 6 * dirt; col[..., 2] -= 8 * dirt   # brownish dust
    rough = 0.72 + 0.1 * dirt + 0.04 * b
    orm = np.stack([np.full_like(v, 255), rough * 255, np.zeros_like(v)], -1)
    save(col, 'membrane_color.png'); save(orm, 'membrane_orm.png')


def plaster(n=1024, tint=(1.0, 0.955, 0.88), name='plaster'):
    """Painted cement plaster with vertical rain streaks: seamless."""
    a = periodic_noise(n, 2.0, 31)
    b = periodic_noise(n, 1.3, 32)
    g = RNG.normal(0, 1, (n, n))
    # vertical streaks: noise stretched vertically
    s = periodic_noise(0, 2.2, 33, shape=(64, n))
    s = np.array(Image.fromarray(((s + 1) * 127).astype(np.uint8)).resize((n, n), Image.BICUBIC)) / 127.0 - 1
    streak = np.clip(s, 0, 1) ** 1.8
    v = 172 + 9 * a + 5 * b + 3 * g - 50 * streak
    col = np.stack([v * tint[0], v * tint[1], v * tint[2]], -1)
    rough = 0.86 + 0.05 * b
    orm = np.stack([np.full_like(v, 255), rough * 255, np.zeros_like(v)], -1)
    save(col, f'{name}_color.png'); save(orm, f'{name}_orm.png')


def galv(n=512):
    """Hot-dip galvanised steel: soft spangle + mottling: seamless."""
    a = periodic_noise(n, 1.2, 41)
    b = periodic_noise(n, 2.6, 42)
    v = 168 + 10 * a + 12 * b
    col = np.stack([v * 0.98, v * 1.0, v * 1.02], -1)
    rough = 0.42 + 0.12 * a + 0.08 * b
    orm = np.stack([np.full_like(v, 255), rough * 255, np.full_like(v, 255)], -1)
    save(col, 'galv_color.png'); save(orm, 'galv_orm.png')


def backsheet(n=512):
    a = periodic_noise(n, 1.8, 51)
    g = RNG.normal(0, 1, (n, n))
    v = 238 + 3 * a + 1.5 * g
    col = np.stack([v, v * 0.998, v * 0.985], -1)
    save(col, 'backsheet_color.png')


def inverter_panel():
    """Front membrane overlay for the generic inverter (no brand): LED legends + keys, 1024x1024."""
    W = 1024
    im = Image.new('RGB', (W, W), (226, 228, 228))
    d = ImageDraw.Draw(im)
    # dark display surround (the app-driven display quad sits on top)
    d.rounded_rectangle([212, 230, 812, 600], radius=24, fill=(34, 37, 40))
    for i, (lab, colr) in enumerate([('POWER', (60, 180, 90)), ('GRID', (60, 180, 90)), ('FAULT', (200, 60, 50))]):
        x = 300 + i * 180
        d.ellipse([x, 660, x + 26, 686], fill=colr)
        d.text((x - 10, 700), lab, fill=(60, 60, 60), font=font(26))
    d.rounded_rectangle([430, 780, 594, 840], radius=30, outline=(90, 90, 90), width=4)
    d.text((468, 790), 'MENU', fill=(70, 70, 70), font=font(28))
    d.text((360, 140), 'STRING INVERTER  4 kW', fill=(80, 82, 84), font=font(34))
    p = os.path.join(TEX, 'inverter_front.png'); im.save(p); print('wrote', p)


def warn_label():
    """Generic DC warning sticker (yellow) for DCDB / inverter."""
    W, H = 512, 256
    im = Image.new('RGB', (W, H), (250, 204, 20))
    d = ImageDraw.Draw(im)
    d.rectangle([6, 6, W - 7, H - 7], outline=(20, 20, 20), width=6)
    d.polygon([(40, 200), (100, 60), (160, 200)], outline=(20, 20, 20), width=8)
    d.text((92, 105), '!', fill=(20, 20, 20), font=font(70, True))
    d.text((190, 60), 'DANGER', fill=(20, 20, 20), font=font(52, True))
    d.text((190, 130), 'DC VOLTAGE', fill=(20, 20, 20), font=font(34, True))
    d.text((190, 175), 'Isolate before work', fill=(20, 20, 20), font=font(26))
    p = os.path.join(TEX, 'warn_label.png'); im.save(p); print('wrote', p)


def meter_face():
    W, H = 512, 512
    im = Image.new('RGB', (W, H), (215, 218, 214))
    d = ImageDraw.Draw(im)
    d.rectangle([90, 110, 420, 210], fill=(120, 140, 110))
    d.text((112, 128), '0 4 7 2 1 . 8', fill=(30, 40, 30), font=font(54, True))
    d.text((150, 230), 'kWh  IMPORT / EXPORT', fill=(50, 50, 50), font=font(24))
    d.text((150, 270), 'BI-DIRECTIONAL METER', fill=(50, 50, 50), font=font(22))
    d.ellipse([230, 330, 260, 360], fill=(190, 40, 30))
    d.text((272, 330), 'imp/kWh', fill=(50, 50, 50), font=font(22))
    for i in range(3):
        d.rounded_rectangle([120 + i * 100, 400, 190 + i * 100, 440], radius=8, fill=(70, 75, 80))
    p = os.path.join(TEX, 'meter_face.png'); im.save(p); print('wrote', p)


def parapet(W=1024, H=512):
    """Painted parapet plaster, u tiles every 2 m, v = 0 (roof) .. 1 (under coping). Dirt streaks hang from the
    coping drip line, rain-splash band at the bottom. Seamless in u."""
    a = periodic_noise(0, 2.0, 61, shape=(H, W)); b = periodic_noise(0, 1.3, 62, shape=(H, W))
    g = RNG.normal(0, 1, (H, W))
    v = 176 + 8 * a + 5 * b + 3 * g
    yy = np.arange(H)[:, None] / H           # 0 = top of image = under coping
    xx = np.arange(W)[None, :] / W
    streak = np.zeros((H, W))
    rng = np.random.default_rng(63)
    for i in range(70):
        x0 = rng.random(); w = rng.uniform(0.002, 0.012); ln = rng.uniform(0.15, 0.95); st = rng.uniform(0.25, 1.0)
        dx = np.minimum(np.abs(xx - x0), 1 - np.abs(xx - x0))
        prof = np.exp(-(dx / w) ** 2)
        fade = np.clip(1 - yy / ln, 0, 1) ** 1.3
        streak += st * prof * fade
    top = np.exp(-yy / 0.06) * (0.6 + 0.4 * np.clip(a + 0.5, 0, 1))      # grime band under the drip
    splash = np.clip((yy - 0.86) / 0.14, 0, 1) ** 1.5 * (0.7 + 0.3 * b)    # rain splash at the foot
    v = v - 42 * np.clip(streak, 0, 1.2) - 34 * top - 45 * splash
    col = np.stack([v * 1.0, v * 0.955, v * 0.87], -1)
    col[..., 2] -= 6 * np.clip(streak, 0, 1)
    rough = 0.86 + 0.04 * b
    orm = np.stack([np.full_like(v, 255), rough * 255, np.zeros_like(v)], -1)
    save(col, 'parapet_color.png'); save(orm, 'parapet_orm.png')


def nb_facade(W=1024, H=2048):
    """Neighbour facade plaster: u tiles every 3 m, v = 0 (street) .. 1 (parapet top). Damp band + streaks under the
    parapet, AC drip lines, rain-splash grime at the foot, a few exposed-brick patches where plaster has spalled."""
    rng = np.random.default_rng(101)
    a = periodic_noise(0, 2.0, 102, shape=(H, W)); b = periodic_noise(0, 1.4, 103, shape=(H, W))
    g = RNG.normal(0, 1, (H, W))
    v = 224 + 8 * a + 6 * b + 3 * g
    yy = np.arange(H)[:, None] / H; xx = np.arange(W)[None, :] / W
    streak = np.zeros((H, W))
    for i in range(55):
        x0 = rng.random(); w = rng.uniform(0.003, 0.02); ln = rng.uniform(0.05, 0.45); st = rng.uniform(0.3, 1.0)
        z0 = 0.0 if rng.random() < 0.7 else rng.uniform(0.1, 0.7)       # most hang from the parapet, some from AC/chajja
        dx = np.minimum(np.abs(xx - x0), 1 - np.abs(xx - x0))
        streak += st * np.exp(-(dx / w) ** 2) * np.clip(1 - np.abs(yy - z0 - ln / 2) / (ln / 2), 0, 1) ** 1.2 * (yy >= z0)
    top = np.exp(-yy / 0.025) * (0.7 + 0.3 * np.clip(a + 0.5, 0, 1))
    splash = np.clip((yy - 0.93) / 0.07, 0, 1) ** 1.4
    v = v - 46 * np.clip(streak, 0, 1.2) - 38 * top - 40 * splash
    col = np.stack([v, v, v], -1)
    # exposed brick patches (irregular holes in the plaster showing brick courses)
    bw, bh = W / 6.0 * 0.23, H / 18.0 * 0.075        # brick 230 x 75 mm in texture px
    for i in range(4):
        cx, cy, rx, ry = rng.uniform(0.1, 0.9) * W, rng.uniform(0.3, 0.92) * H, rng.uniform(40, 90), rng.uniform(50, 110)
        x0, x1, y0, y1 = int(max(cx - rx * 1.6, 0)), int(min(cx + rx * 1.6, W)), int(max(cy - ry * 1.6, 0)), int(min(cy + ry * 1.6, H))
        X, Y = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
        r = ((X - cx) / rx) ** 2 + ((Y - cy) / ry) ** 2 + 0.9 * a[y0:y1, x0:x1] + 0.5 * b[y0:y1, x0:x1]
        m = r < 1.0
        row = (Y // bh).astype(int)
        mortar = ((Y % bh) < 1.3) | (((X + (row % 2) * bw / 2) % bw) < 1.3)
        brick = np.stack([112 + 14 * g[y0:y1, x0:x1], 70 + 8 * g[y0:y1, x0:x1], 56 + 6 * g[y0:y1, x0:x1]], -1)
        brick[mortar] = (150, 145, 135)
        edge = (r > 0.85) & m
        reg = col[y0:y1, x0:x1]
        reg[m] = brick[m]; reg[edge] = reg[edge] * 0.75
    rough = 0.88 + 0.04 * b
    save(col, 'nb_facade_color.png')
    save(np.stack([np.full_like(v, 255), rough * 255, np.zeros_like(v)], -1), 'nb_facade_orm.png')


def nb_window(n=256):
    """Steel-framed window with a security grille, dark glass with a faint sky gradient (whole texture = one window)."""
    yy, xx = np.mgrid[0:n, 0:n] / n
    glass = np.stack([28 + 40 * (1 - yy), 33 + 45 * (1 - yy), 40 + 55 * (1 - yy)], -1)
    glass += (np.abs(xx - yy * 0.6 - 0.2) < 0.04)[..., None] * 25          # streak reflection
    col = glass
    fr = (xx < 0.05) | (xx > 0.95) | (yy < 0.05) | (yy > 0.95) | (np.abs(xx - 0.5) < 0.02) | (np.abs(yy - 0.42) < 0.015)
    col[fr] = (58, 70, 66)
    gr = (np.abs(((xx - 0.05) * 9) % 1 - 0.5) > 0.44) & (xx > 0.05) & (xx < 0.95) & (yy > 0.05) & (yy < 0.95)
    gr |= (np.abs(yy - 0.25) < 0.008) | (np.abs(yy - 0.7) < 0.008)
    col[gr] = (40, 44, 42)
    save(col, 'nb_window.png')


def nb_railing(W=512, H=128):
    a = np.zeros((H, W)); yy, xx = np.mgrid[0:H, 0:W]
    a[(yy < 8) | (yy > H - 6)] = 1
    a[(xx % 32) < 3] = 1
    a[(np.abs(yy - H * 0.55) < 2)] = 1
    col = np.zeros((H, W, 3)); col[:] = (60, 62, 60)
    Image.fromarray(np.dstack([col, a * 255]).astype(np.uint8), 'RGBA').save(os.path.join(TEX, 'nb_railing.png'))
    print('wrote nb_railing')


if __name__ == '__main__':
    what = sys.argv[1:] or ['all']
    allf = dict(cells=cells, label=label, concrete=concrete, membrane=membrane, plaster=plaster, galv=galv,
                backsheet=backsheet, parapet=parapet, scratches=scratches, spangle=spangle, decals=rgba_decals, nbfacade=nb_facade, nbwindow=nb_window, nbrailing=nb_railing, dcdblabel=dcdb_label, inverter=inverter_panel, warn=warn_label, meter=meter_face)
    for k, f in allf.items():
        if 'all' in what or k in what:
            f()
    if 'all' in what or 'plaster' in what:
        plaster(tint=(0.93, 0.9, 0.84), name='plaster2')
