"""탐험 전투의 전장 배경을 굽는 도구예요(보스 속성마다 한 장).

- 위 37% 는 하늘과 먼 풍경, 아래는 원근이 있는 바닥이에요. 가로 화면은 가운데를, 세로 화면은 양옆을 잘라 써요.
- 펫이 잘 보이도록 배경은 어둡고 차분하게 칠해요.
- 실행: python3 tools/petfx/scene.py [속성,속성]   → public/petfx/bg-{속성}.webp
"""
import math, os, sys
import numpy as np, cv2
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake import OUT, noise2, ss, rng

W, H = 1440, 1080
HZ = int(H * 0.37)  # 지평선
Y, X = np.mgrid[0:H, 0:W].astype(np.float32)
hexc = lambda c: np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255


def ramp(v, stops):
    """0~1 값을 색으로. stops: [(자리, '#색')]"""
    v = np.clip(v, 0, 1)[..., None]; out = np.zeros(v.shape[:-1] + (3,), np.float32) + hexc(stops[0][1])
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        t = np.clip((v - a) / (b - a + 1e-6), 0, 1); out = np.where(v >= a, hexc(ca) + (hexc(cb) - hexc(ca)) * t, out)
    return out


def step_ramp(v, colors, soft=0.03):
    """만화 채색처럼 몇 단계 색으로 나눠요."""
    n = len(colors); out = np.zeros(v.shape + (3,), np.float32) + hexc(colors[0])
    for i in range(1, n):
        t = ss(v, i / n - soft, i / n + soft)[..., None]; out = out + (hexc(colors[i]) - out) * t
    return out


def mix(a, b, t):
    t = np.asarray(t, np.float32)
    return a + (b - a) * (t[..., None] if t.ndim == 2 else t)


def screen(a, c, t):
    return 1 - (1 - a) * (1 - c * np.clip(t, 0, 1)[..., None])


blur = lambda a, s: cv2.GaussianBlur(a.astype(np.float32), (0, 0), s)


def voronoi(size, n, seed, jitter=0.9):
    """이어 붙일 수 있는 돌판 무늬: (가장 가까운 점까지, 둘째까지, 칸 번호)"""
    r = rng(seed); g = int(math.sqrt(n)); c = size / g
    pts = [((i + 0.5 + (r.random() - 0.5) * jitter) * c, (j + 0.5 + (r.random() - 0.5) * jitter) * c) for j in range(g) for i in range(g)]
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    f1 = np.full((size, size), 1e9, np.float32); f2 = f1.copy(); idx = np.zeros((size, size), np.int32)
    for k, (px, py) in enumerate(pts):
        dx = np.abs(x - px); dy = np.abs(y - py); dx = np.minimum(dx, size - dx); dy = np.minimum(dy, size - dy)
        d = np.sqrt(dx * dx + dy * dy); near = d < f1
        f2 = np.where(near, f1, np.minimum(f2, d)); idx = np.where(near, k, idx); f1 = np.where(near, d, f1)
    return f1 / c, f2 / c, idx


def tile_noise(size, cell, seed, octaves=4):
    return noise2(size, size, cell, seed, octaves, tile_y=True, tile_x=True)


# 바닥의 원근: 화면 점 → 바닥 무늬 좌표
_t = np.clip((Y - HZ) / (H - HZ), 1e-3, 1)
DEPTH = 1 / (_t + 0.055)  # 1(가까움) ~ 18(멂)


def project(tex, scale=1.0, drift=0.0):
    """바닥 무늬(정사각 텍스처)를 원근에 맞춰 깔아요. 멀수록 흐린 무늬를 써서 자글거리지 않게 해요."""
    size = tex.shape[0]; u = ((X - W / 2) / W * DEPTH * 0.62 * scale + 0.5 + drift) * size; v = (DEPTH * 0.55 * scale) * size
    out = None
    for i in range(5):
        k = 2 ** i; t = tex if i == 0 else cv2.resize(cv2.resize(tex, (size // k, size // k), interpolation=cv2.INTER_AREA), (size, size), interpolation=cv2.INTER_LINEAR)
        s = cv2.remap(t, np.mod(u, size).astype(np.float32), np.mod(v, size).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
        if out is None: out = s; continue
        w = np.clip(np.log2(np.maximum(DEPTH * scale * 1.15, 1e-3)) - (i - 1), 0, 1); out = out + (s - out) * (w if s.ndim == 2 else w[..., None])
    return out


def ridge(base, amp, cell, seed, sharp=1.0, step=0):
    """먼 산 능선의 높이(화면 y)"""
    n = noise2(4, W + 64, cell, seed, 5)[1, 32:32 + W]; n = np.abs(n * 2 - 1) if sharp < 0 else n
    h = n ** abs(sharp)
    if step: h = np.floor(h * step) / step * 0.8 + h * 0.2
    return base - amp * h


def layer(img, top, color, seed=0, tex=0.12, light=None, soft=1.2):
    """능선 아래를 칠해요. light: 위쪽 가장자리에 닿는 빛 색"""
    m = ss(Y - top[None, :], -soft, soft); shade = noise2(H, W, 90, seed + 50, 4)
    c = hexc(color) * (1 + (shade[..., None] - 0.5) * 2 * tex)
    if light:
        e = np.exp(-np.maximum(Y - top[None, :], 0) / 9) * (0.4 + 0.6 * shade); c = mix(c, hexc(light), e * 0.75)
    return mix(img, c, m)


def clouds(img, seed, y0, y1, dark, lit, cover=0.5, cell=260, squash=2.6, under=False, alpha=0.95):
    """덩어리진 구름. under 면 아래쪽이 밝아요."""
    big = noise2(int(H * squash), W, cell, seed, 6); n = cv2.resize(big, (W, H), interpolation=cv2.INTER_AREA)
    warp = noise2(H, W, 60, seed + 3, 3); n = n * 0.8 + warp * 0.2
    band = ss(Y, y0 - 60, y0 + 40) * (1 - ss(Y, y1 - 70, y1 + 20)); v = n - (1 - cover) - (1 - band) * 0.6
    a = ss(v, 0.0, 0.03) * alpha
    s = 14; pad = cv2.copyMakeBorder(n, s, s, 0, 0, cv2.BORDER_REPLICATE); g = (pad[:-2 * s] if under else pad[2 * s:]) - n  # 빛 쪽 기울기
    t = ss(g, -0.10, 0.10); t = np.floor(t * 4) / 3.2
    return mix(img, mix(hexc(dark)[None, None], hexc(lit)[None, None], np.clip(t, 0, 1) * np.clip(1.15 - v * 2.2, 0.2, 1)), a)


def finish(img, name, vignette=0.55, ground_dark=0.25):
    r = np.sqrt(((X - W / 2) / (W * 0.62)) ** 2 + ((Y - H * 0.52) / (H * 0.66)) ** 2)
    img = img * (1 - vignette * ss(r, 0.55, 1.25))[..., None]
    img = img * (1 - ground_dark * ss(Y, H * 0.72, H * 1.02))[..., None]
    img = np.clip(img + (rng(5).random((H, W, 1)) - 0.5) * 0.012, 0, 1)
    im = Image.fromarray((img * 255 + 0.5).astype(np.uint8)); f = os.path.join(OUT, f'bg-{name}.webp')
    im.save(f, quality=80, method=6); print(name, os.path.getsize(f) // 1024, 'KB'); return im


def sky(stops):
    return ramp(Y / HZ, stops)


def fog(img, color, strength=0.9, up=46, down=150):
    d = np.where(Y < HZ, np.exp(-(HZ - Y) / up), np.exp(-(Y - HZ) / down)); return mix(img, hexc(color)[None, None], d * strength)


def ground(img, col):
    return mix(img, col, ss(Y, HZ - 1, HZ + 1))


def dots(img, n, seed, color, y0, y1, smin, smax, glow=0.0):
    """반짝이는 점(별·불티·빛 방울)"""
    r = rng(seed); m = np.zeros((H, W), np.float32)
    for _ in range(n):
        x, y, s, a = r.random() * W, y0 + r.random() * (y1 - y0), smin + (smax - smin) * r.random() ** 3, 0.35 + 0.65 * r.random()
        cv2.circle(m, (int(x * 8), int(y * 8)), max(1, int(s * 8)), float(a), -1, cv2.LINE_AA, 3)
    out = screen(img, hexc(color), blur(m, 0.7))
    return screen(out, hexc(color), blur(m, 7) * glow) if glow else out


def fire():
    r = rng(1); img = sky([(0, '#12030c'), (0.45, '#45101a'), (0.8, '#a33413'), (1, '#ff9a3a')])
    img = clouds(img, 11, -40, int(HZ * 0.86), '#1d0711', '#a8401f', 0.56, 300, 2.4, True)
    # 큰 화산
    cx = W * 0.70; top = HZ - 250; prof = np.abs(np.arange(W) - cx); cone = top + np.maximum(0, prof - 62) * 0.66 + noise2(4, W, 60, 21, 4)[1] * 26 - 10; crater = prof < 62
    cone = np.where(crater, top + 8 + (62 - prof) * 0.05, cone)
    img = screen(img, hexc('#ff6a1a'), np.exp(-(((X - cx) / 230) ** 2 + ((Y - top) / 170) ** 2)) * 0.95)
    img = layer(img, cone, '#24101a', 23, 0.35, '#ff7a2a')
    lava = np.zeros((H, W), np.float32)

    def flow(x, y, dirx, wide, end):
        while y < end:
            nx, ny = x + dirx * 7 + (r.random() - 0.5) * 11, y + 6; cv2.line(lava, (int(x * 8), int(y * 8)), (int(nx * 8), int(ny * 8)), 1.0, max(1, int(round(wide))), cv2.LINE_AA, 3); x, y = nx, ny; wide *= 0.985
            if r.random() < 0.035 and wide > 2: flow(x, y, dirx + (r.random() - 0.5) * 1.1, wide * 0.6, y + 70 + 60 * r.random())
    for dx, wd, ln in ((-34, 6, 1.0), (10, 9, 0.8), (44, 4, 0.55)): flow(cx + dx, top + 8, dx * 0.012, wd, top + (HZ - top) * ln)
    img = screen(img, hexc('#ff5a12'), blur(lava, 9) * 1.2); img = mix(img, hexc('#ffb859')[None, None], blur(lava, 0.8) * 0.9)
    img = layer(img, ridge(HZ + 4, 92, 330, 31, -1.0), '#1a0b14', 33, 0.3, '#c2481c')
    f1, f2, idx = voronoi(1024, 49, 41); e = f2 - f1 + (tile_noise(1024, 60, 42) - 0.5) * 0.10; tone = rng(43).random(49)[idx]
    plate = project(np.clip(tone * 0.45 + tile_noise(1024, 150, 44) * 0.55, 0, 1).astype(np.float32), 0.62); edge = project(e.astype(np.float32), 0.62)
    g = step_ramp(plate, ['#1b0d14', '#27131a', '#341a1e', '#432322'], 0.02)
    g = mix(g, hexc('#5a3029')[None, None], ss(edge, 0.10, 0.13) * (1 - ss(edge, 0.13, 0.20)) * 0.7)
    live = project(ss(tile_noise(1024, 260, 45), 0.34, 0.62).astype(np.float32), 0.62)  # 군데군데 식은 곳
    hot = (1 - ss(edge, 0.028, 0.07)) * (0.25 + 0.75 * live); g = screen(g, hexc('#ff4d0d'), blur(hot, 15) * 0.7); g = mix(g, step_ramp(np.clip(1 - edge / 0.06, 0, 1) * (0.55 + 0.45 * live), ['#7a1c0a', '#c43c0c', '#f0701c', '#ffb14a'], 0.06), hot)
    img = ground(img, g); img = fog(img, '#ff8a35', 0.62, 40, 74)
    return dots(img, 130, 7, '#ffb55c', 40, H * 0.9, 0.7, 3.4, 1.1)


def tree(img, x, w, color, seed, top=0, bottom=HZ + 40, light=None):
    """나무줄기 하나"""
    r = rng(seed); wob = noise2(H, 4, 170, seed, 3)[:, 1]; wid = noise2(H, 4, 80, seed + 1, 3)[:, 1]
    cx = x + (wob - 0.5) * w * 0.9; flare = np.clip((np.arange(H) - (bottom - w * 1.2)) / (w * 1.2), 0, 1) ** 2.2; half = w * (0.42 + 0.12 * wid + flare * 0.85)
    d = np.abs(X - cx[:, None]) - half[:, None]; m = (1 - ss(d, -1.2, 1.2)) * (1 - ss(Y, bottom - 2, bottom + 2)) * ss(Y, top - 2, top + 2)
    bark = cv2.resize(noise2(H // 7, W, 13, seed + 2, 3), (W, H), interpolation=cv2.INTER_CUBIC); side = (X - cx[:, None]) / np.maximum(half[:, None], 1)
    c = hexc(color)[None, None] * (0.78 + 0.5 * np.floor(bark * 4)[..., None] / 4)
    if light: c = mix(c, hexc(light)[None, None], ss(side, 0.25, 0.85) * 0.55 * (0.4 + 0.6 * bark))
    return mix(img, c, m)


def leaves(img, seed, colors, y1, cover=0.5, cell=150, size=1.0):
    """위에서 드리운 잎 덩어리"""
    n = noise2(H, W, cell, seed, 6); fine = noise2(H, W, 26 * size, seed + 1, 3); v = n * 0.72 + fine * 0.28 - (1 - cover) - ss(Y, y1 * 0.35, y1) * 0.75
    a = ss(v, 0, 0.018); t = np.clip(v * 2.0 + (cv2.copyMakeBorder(fine, 6, 0, 0, 0, cv2.BORDER_REPLICATE)[:-6] - fine) * 1.2 + 0.25, 0, 1)
    return mix(img, step_ramp(t, colors, 0.03), a)


def grass_blades(img, seed, n, colors, hmin=8, hmax=46):
    """바닥의 풀잎: 멀리는 작게, 가까이는 크게"""
    r = rng(seed); lay = (img * 255).astype(np.uint8).copy(); ys = np.sort(HZ + 14 + (H - HZ - 10) * r.random(n) ** 0.8)
    for y in ys:
        t = (y - HZ) / (H - HZ); x = r.random() * W; h = (hmin + (hmax - hmin) * t) * (0.6 + 0.8 * r.random()); c = (hexc(colors[int(r.integers(len(colors)))]) * (0.75 + 0.35 * r.random()) * 255).tolist()
        for k in range(int(r.integers(2, 5))):
            lean = (r.random() - 0.5) * h * 0.9; bx = x + (k - 1.5) * h * 0.13; w = max(1.0, h * 0.075)
            pts = np.array([[bx - w, y], [bx + lean * 0.4 - w * 0.6, y - h * 0.55], [bx + lean, y - h], [bx + lean * 0.4 + w * 0.6, y - h * 0.55], [bx + w, y]]) * 8
            cv2.fillPoly(lay, [pts.astype(np.int32)], c, cv2.LINE_AA, 3)
    return lay.astype(np.float32) / 255


def tufts(img, seed, spots, colors, h):
    """정해진 자리에 풀포기"""
    r = rng(seed); lay = (np.clip(img, 0, 1) * 255).astype(np.uint8).copy()
    for x, y in spots:
        for k in range(5):
            hh = h * (0.55 + 0.7 * r.random()); lean = (r.random() - 0.5) * hh * 0.9; bx = x + (k - 2) * h * 0.13; w = h * 0.07; c = (hexc(colors[int(r.integers(len(colors)))]) * (0.8 + 0.3 * r.random()) * 255).tolist()
            pts = np.array([[bx - w, y + 6], [bx + lean * 0.4 - w * 0.6, y - hh * 0.55], [bx + lean, y - hh], [bx + lean * 0.4 + w * 0.6, y - hh * 0.55], [bx + w, y + 6]]) * 8
            cv2.fillPoly(lay, [pts.astype(np.int32)], c, cv2.LINE_AA, 3)
    return lay.astype(np.float32) / 255


def shafts(img, color, seed, strength=0.4, x0=0.62, spread=0.5):
    """비스듬한 햇살"""
    r = rng(seed); m = np.zeros((H, W), np.float32); a = 0.42; u = X + (Y + 80) * a
    for _ in range(9):
        c = W * (x0 + (r.random() - 0.5) * spread * 2); w = 14 + 62 * r.random(); m += np.exp(-((u - c) / w) ** 2) * (0.35 + 0.65 * r.random())
    m *= (1 - ss(Y, H * 0.35, H * 0.86)) * (0.75 + 0.25 * noise2(H, W, 200, seed + 1, 2)); return screen(img, hexc(color), m * strength)


def grass():
    img = sky([(0, '#0a2a22'), (0.55, '#1f6647'), (1, '#a9d977')]); r = rng(3)
    img = screen(img, hexc('#e9f7a0'), np.exp(-(((X - W * 0.6) / 420) ** 2 + ((Y - HZ) / 260) ** 2)) * 0.75)
    for i in range(16): img = tree(img, r.random() * W, 18 + 16 * r.random(), '#4c9a63', 100 + i, 0, HZ + 6)
    img = mix(img, hexc('#8fcf7a')[None, None], np.exp(-np.abs(Y - HZ) / 90) * 0.35)
    for i in range(9): img = tree(img, (i + 0.2 + 0.6 * r.random()) * W / 9, 40 + 26 * r.random(), '#24634a', 140 + i, 0, HZ + 18, '#7cc46a')
    img = leaves(img, 61, ['#123f33', '#1b5a41', '#2a7a4c', '#4d9f55'], int(HZ * 0.95), 0.52, 190)
    a = tile_noise(1024, 210, 71); b = tile_noise(1024, 46, 72); g = project((a * 0.6 + b * 0.4).astype(np.float32), 0.8)
    gr = step_ramp(np.clip((g - 0.15) / 0.7, 0, 1), ['#12402b', '#1a5433', '#25693a', '#368144'], 0.025)
    sun = project((ss(tile_noise(1024, 120, 73), 0.62, 0.72)).astype(np.float32), 0.7); gr = mix(gr, hexc('#8fc850')[None, None], sun * 0.42)
    img = ground(img, gr); img = fog(img, '#c9e88a', 0.6, 60, 80)
    img = grass_blades(img, 81, 1500, ['#1d5a34', '#2c7a40', '#4a9a48', '#7fbf55'], 6, 42)
    for i, x in enumerate((-0.01, 0.99)): img = tree(img, x * W, 118, '#0f332b', 170 + i, 0, int(H * 0.60), '#3f8f55')
    q = rng(84); spots = sorted([(side + (q.random() ** 1.3) * 250 * sgn, H * (0.572 + 0.085 * q.random())) for side, sgn in ((-30, 1), (W + 30, -1)) for _ in range(120)], key=lambda t: t[1])
    img = tufts(img, 83, spots, ['#14452f', '#1d5a34', '#2c7a40', '#38884a'], 44)
    img = leaves(img, 62, ['#0a2a24', '#0f3a2c', '#185238', '#256b41'], int(HZ * 0.52), 0.5, 230)
    img = shafts(img, '#f4ffb0', 92, 0.17)
    return dots(img, 90, 9, '#f2ffb8', 60, H * 0.85, 0.8, 3.0, 0.9)


def star():
    img = sky([(0, '#070419'), (0.5, '#1c0f45'), (0.85, '#4a2a8c'), (1, '#a678ee')])
    for sd, c, k in ((101, '#7a3fe0', 0.75), (102, '#e05ac0', 0.42), (103, '#3f8cf0', 0.45)):
        n = noise2(H, W, 420, sd, 6); img = screen(img, hexc(c), ss(n, 0.52, 0.95) * k * (1 - ss(Y, HZ * 0.9, HZ * 1.05)))
    img = dots(img, 420, 12, '#ffffff', 0, HZ, 0.35, 1.5); img = dots(img, 34, 13, '#fff3c0', 0, HZ * 0.9, 1.2, 2.6, 1.4)
    # 고리 행성
    px, py, pr = W * 0.76, HZ * 0.40, 92; d = np.sqrt((X - px) ** 2 + (Y - py) ** 2); body = 1 - ss(d, pr - 1.2, pr + 1.2)
    lat = (Y - py) * 0.94 + (X - px) * 0.34; bands_ = noise2(H, 8, 26, 104, 3)[:, 1]; tone = np.interp(lat + py, np.arange(H), bands_)
    lit = np.clip(((px - X) * 0.62 + (py - Y) * 0.7) / pr * 0.5 + 0.52, 0, 1); pc = step_ramp(np.clip(tone * 0.35 + lit * 0.75 - 0.05, 0, 1), ['#241052', '#4a2596', '#8653d6', '#d8a6f4', '#ffe6c8'], 0.02)
    ru = (X - px) * math.cos(0.36) + (Y - py) * -math.sin(0.36); rv = (X - px) * math.sin(0.36) + (Y - py) * math.cos(0.36); q = np.sqrt((ru / 1.0) ** 2 + (rv / 0.23) ** 2); ring = ss(q, 122, 126) * (1 - ss(q, 176, 180)); gaps = 0.55 + 0.45 * np.sin(q * 0.42); front = ss(rv, -1, 1)
    img = mix(img, hexc('#e9c8ff')[None, None] * 0.8, ring * gaps * (1 - front) * 0.85); img = screen(img, hexc('#9d6cff'), np.exp(-np.maximum(d - pr, 0) / 26) * 0.4); img = mix(img, pc, body); img = mix(img, hexc('#ffe6ff')[None, None], ring * gaps * front * 0.85)
    img = layer(img, ridge(HZ + 4, 120, 260, 105, -1.2), '#1a0f3d', 106, 0.3, '#a37bff')
    f1, f2, idx = voronoi(1024, 36, 111, 0.95); e = f2 - f1 + (tile_noise(1024, 70, 116) - 0.5) * 0.09; tone = rng(112).random(36)[idx]
    plate = project(np.clip(tone * 0.55 + tile_noise(1024, 200, 113) * 0.45, 0, 1).astype(np.float32), 0.52); edge = project(e.astype(np.float32), 0.52)
    g = step_ramp(plate, ['#150b36', '#1d1046', '#281858', '#36216c'], 0.02); sheen = project(ss(tile_noise(1024, 330, 114), 0.5, 0.9).astype(np.float32), 0.5); g = mix(g, hexc('#6a4fc8')[None, None], sheen * 0.30)
    g = mix(g, hexc('#4a35a0')[None, None], ss(edge, 0.06, 0.075) * (1 - ss(edge, 0.075, 0.12)) * 0.8); live = project(ss(tile_noise(1024, 230, 115), 0.36, 0.66).astype(np.float32), 0.52); hot = (1 - ss(edge, 0.012, 0.036)) * (0.18 + 0.72 * live)
    g = screen(g, hexc('#7a5cff'), blur(hot, 14) * 0.8); g = mix(g, step_ramp(np.clip(1 - edge / 0.036, 0, 1), ['#4b32b8', '#7257e0', '#a894ff'], 0.08), hot)
    img = ground(img, g); img = fog(img, '#b48cff', 0.6, 44, 80); img = dots(img, 130, 14, '#ffffff', HZ + 30, H, 0.4, 1.6, 0.6)
    return dots(img, 46, 15, '#ffe9a0', HZ * 0.6, H * 0.95, 1.0, 2.8, 1.4)


def water():
    img = sky([(0, '#072a5c'), (0.5, '#1766a6'), (0.85, '#5cc0dc'), (1, '#c8f4ee')])
    img = clouds(img, 201, int(HZ * 0.30), int(HZ * 0.98), '#6fb4d4', '#f2fdff', 0.50, 330, 2.2, False, 0.95)
    img = screen(img, hexc('#fff3c4'), np.exp(-(((X - W * 0.30) / 300) ** 2 + ((Y - HZ * 0.86) / 150) ** 2)) * 0.45)
    img = layer(img, ridge(HZ + 3, 96, 420, 203, -1.4), '#1b5a80', 204, 0.25, '#7fd0dc')
    warp = tile_noise(1024, 120, 211); f1, f2, idx = voronoi(1024, 64, 212); wx = np.arange(1024)[None, :] + (warp - 0.5) * 90; wy = np.arange(1024)[:, None] + (tile_noise(1024, 120, 213) - 0.5) * 90
    e = cv2.remap((f2 - f1).astype(np.float32), np.mod(wx, 1024).astype(np.float32), np.mod(np.broadcast_to(wy, (1024, 1024)), 1024).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
    base = project(tile_noise(1024, 260, 214), 0.55); a = project(e, 0.62); b = project(np.roll(np.fliplr(e), 311, 0).copy(), 1.0, 0.13)
    g = step_ramp(np.clip(base, 0, 1), ['#0a4a78', '#0d5b8a', '#12709c', '#1c88ad'], 0.05); near = ss(Y, HZ, H)
    g = mix(g, hexc('#0a3f6c')[None, None], (1 - near) * 0.35)
    ca = (1 - ss(a, 0.02, 0.16)) * 0.5 + (1 - ss(b, 0.02, 0.13)) * 0.32; g = screen(g, hexc('#5fe0f0'), ca * 0.62)
    # 잔잔한 물결 줄
    w = project(tile_noise(1024, 34, 215), 1.6); lines = ss(w, 0.74, 0.80) * (1 - near * 0.75); g = mix(g, hexc('#b9f3f6')[None, None], lines * 0.34)
    img = ground(img, g); img = fog(img, '#c5f3ee', 0.62, 34, 60)
    glint = noise2(H * 3, W, 26, 216, 2); glint = cv2.resize(glint, (W, H), interpolation=cv2.INTER_AREA); img = screen(img, hexc('#fff7d2'), ss(glint, 0.72, 0.84) * np.exp(-(((X - W * 0.30) / np.maximum(60, 90 + (Y - HZ) * 0.9)) ** 2)) * ss(Y, HZ + 2, HZ + 14) * (1 - ss(Y, HZ + 60, H * 0.86)) * 0.75)
    return dots(img, 70, 217, '#e8ffff', HZ, H * 0.95, 0.8, 2.8, 1.0)


def bolt_line(m, r, x, y, y1, wide, sway=26):
    while y < y1:
        nx, ny = x + (r.random() - 0.5) * sway * 2, y + 14 + 22 * r.random(); cv2.line(m, (int(x * 8), int(y * 8)), (int(nx * 8), int(ny * 8)), 1.0, max(1, int(round(wide))), cv2.LINE_AA, 3)
        if r.random() < 0.22 and wide > 1.4: bolt_line(m, r, nx, ny, min(y1, ny + 90 * r.random() + 30), wide * 0.55, sway)
        x, y = nx, ny; wide *= 0.97


def electric():
    img = sky([(0, '#0b0a24'), (0.5, '#27204f'), (0.85, '#5a4a96'), (1, '#b9a2e6')])
    m = np.zeros((H, W), np.float32); r = rng(301)
    for x, w0 in ((W * 0.27, 4.0), (W * 0.63, 3.0), (W * 0.86, 2.4)): bolt_line(m, r, x, HZ * 0.30, HZ + 2, w0)
    img = screen(img, hexc('#c7a6ff'), blur(m, 34) * 5.0); img = screen(img, hexc('#ffe45c'), blur(m, 7) * 1.5); img = mix(img, hexc('#fffbe0')[None, None], blur(m, 0.7))
    img = clouds(img, 302, -40, int(HZ * 0.62), '#1a1638', '#6a5aa6', 0.72, 340, 2.0, True); img = clouds(img, 303, -60, int(HZ * 0.34), '#100e28', '#3f3674', 0.70, 260, 2.0, True)
    img = layer(img, ridge(HZ + 3, 170, 130, 304, -0.8), '#2b2454', 305, 0.3, '#8f7ad0'); img = layer(img, ridge(HZ + 6, 96, 90, 306, -0.9), '#191538', 307, 0.3, '#5d4c98')
    f1, f2, idx = voronoi(1024, 81, 311); e = f2 - f1 + (tile_noise(1024, 40, 312) - 0.5) * 0.14; tone = rng(313).random(81)[idx]
    plate = project(np.clip(tone * 0.4 + tile_noise(1024, 130, 314) * 0.6, 0, 1).astype(np.float32), 0.62); edge = project(e.astype(np.float32), 0.62)
    g = step_ramp(plate, ['#1e1a3a', '#282349', '#342d5a', '#433b6e'], 0.025); g = mix(g, hexc('#110e26')[None, None], (1 - ss(edge, 0.03, 0.08)) * 0.75); g = mix(g, hexc('#5d5292')[None, None], ss(edge, 0.09, 0.11) * (1 - ss(edge, 0.11, 0.18)) * 0.55)
    pud = ss(project(tile_noise(1024, 210, 315), 0.6), 0.64, 0.665); rip = project(tile_noise(1024, 24, 316), 1.7); pc = mix(hexc('#5b4ea0')[None, None], hexc('#cdbcf5')[None, None], ss(rip, 0.40, 0.95) * 0.26); pc = screen(pc, hexc('#ffe45c'), np.exp(-((X - W * 0.27) / 120) ** 2) * 0.35); rim = ss(project(tile_noise(1024, 210, 315), 0.6), 0.625, 0.645) * (1 - pud); g = mix(g, hexc('#15112c')[None, None], rim * 0.6); g = mix(g, pc, pud * 0.72)
    img = ground(img, g); img = fog(img, '#a48fe0', 0.6, 44, 80)
    return dots(img, 80, 317, '#ffe96b', HZ * 0.4, H * 0.95, 0.8, 2.6, 1.5)


def ice():
    img = sky([(0, '#050d2a'), (0.5, '#123a6e'), (0.85, '#3f86b8'), (1, '#a6dcec')]); img = dots(img, 260, 401, '#ffffff', 0, HZ * 0.8, 0.35, 1.3)
    for sd, c, y0, amp, k in ((402, '#4dffc3', 0.62, 150, 0.62), (403, '#5ad1ff', 0.46, 120, 0.42), (404, '#b98cff', 0.36, 110, 0.36)):
        b = HZ * y0 + (noise2(4, W, 380, sd, 3)[1] - 0.5) * amp; st = noise2(4, W, 26, sd + 10, 3)[1]; lng = 60 + 150 * noise2(4, W, 120, sd + 20, 2)[1]
        d = b[None, :] - Y; a = np.where(d > 0, np.exp(-d / lng[None, :]), np.exp(d / 9)) * (0.35 + 0.65 * st[None, :]); img = screen(img, hexc(c), a * k)
    for base, amp, cell, sd, c, li in ((HZ + 2, 200, 300, 411, '#2f6496', '#d6f2ff'), (HZ + 6, 118, 190, 412, '#1c4672', '#a9dcf2')):
        t = ridge(base, amp, cell, sd, -0.85); img = layer(img, t, c, sd + 5, 0.22)
        sl = np.gradient(cv2.GaussianBlur(t[None, :].astype(np.float32), (0, 0), 3)[0]); n = noise2(H, W, 40, sd + 6, 4); snow = ss(1 - (Y - t[None, :]) / (amp * 0.52) + (n - 0.5) * 0.62, 0.40, 0.45) * ss(Y - t[None, :], -1, 1); sm = cv2.GaussianBlur(sl[None, :].astype(np.float32), (0, 0), 9)[0]; lit = np.floor(np.clip(ss(np.broadcast_to(sm[None, :], (H, W)) + (n - 0.5) * 0.7, -0.4, 0.4), 0, 0.99) * 4) / 3
        img = mix(img, mix(hexc('#6fa6cc')[None, None], hexc(li)[None, None], lit), snow * 0.9 * (Y < HZ + 2))
    a = tile_noise(1024, 240, 421); b = tile_noise(1024, 60, 422); g = project((a * 0.78 + b * 0.22).astype(np.float32), 0.7)
    gr = step_ramp(np.clip((g - 0.12) / 0.76, 0, 1), ['#1d4272', '#285486', '#386a9c', '#4d82b2', '#6b9cc6'], 0.045); crest = project(ss(np.roll(a, 10, 0) - a, 0.015, 0.045).astype(np.float32), 0.7); gr = mix(gr, hexc('#a9d2ea')[None, None], crest * 0.30)
    img = ground(img, gr); img = fog(img, '#b8e6f2', 0.6, 40, 70); img = dots(img, 200, 423, '#ffffff', HZ + 20, H, 0.5, 1.8, 0.6)
    return dots(img, 60, 424, '#ffffff', 0, H * 0.9, 1.2, 3.2, 0.7)


def rock():
    img = sky([(0, '#2a1a38'), (0.45, '#7a3a3c'), (0.8, '#d9803f'), (1, '#ffd891')]); img = clouds(img, 501, 20, int(HZ * 0.72), '#8a4540', '#f5a865', 0.44, 380, 3.4, True, 0.8)
    img = screen(img, hexc('#ffe2a0'), np.exp(-(((X - W * 0.36) / 260) ** 2 + ((Y - HZ * 0.92) / 130) ** 2)) * 0.7)
    strat = np.interp(np.arange(H), np.arange(H), noise2(H, 4, 15, 502, 2)[:, 1])
    for base, amp, cell, sd, c, li, tx in ((HZ + 2, 215, 240, 511, '#a8623e', '#e0935a', 0.18), (HZ + 6, 160, 170, 512, '#74402e', '#b86a42', 0.2)):
        n = noise2(4, W, cell, sd, 3)[1]; t = base - amp * (ss(n, 0.50, 0.55) * 0.62 + ss(n, 0.66, 0.70) * 0.38) - noise2(4, W, 22, sd + 1, 3)[1] * 9
        m = ss(Y - t[None, :], -1.2, 1.2) * (Y < base + 3); wob = noise2(H, W, 150, sd + 2, 2) * 16; band = np.interp((Y + wob).ravel(), np.arange(H), strat).reshape(H, W); vert = cv2.resize(noise2(H // 8, W, 14, sd + 3, 3), (W, H), interpolation=cv2.INTER_CUBIC)
        k = np.floor(np.clip(band * 0.6 + vert * 0.4, 0, 0.999) * 4) / 3; col = mix(hexc(c)[None, None] * 0.82, hexc(li)[None, None], k * 0.75); img = mix(img, col, m)
    f1, f2, idx = voronoi(1024, 144, 521); e = f2 - f1 + (tile_noise(1024, 36, 522) - 0.5) * 0.12; tone = rng(523).random(144)[idx]
    plate = project(np.clip(tone * 0.4 + tile_noise(1024, 170, 524) * 0.6, 0, 1).astype(np.float32), 0.78); edge = project(e.astype(np.float32), 0.78)
    g = step_ramp(plate, ['#5a3324', '#6e402b', '#824d32', '#97603d'], 0.03); g = mix(g, hexc('#2f1815')[None, None], (1 - ss(edge, 0.025, 0.075)) * 0.8); g = mix(g, hexc('#c08a56')[None, None], ss(edge, 0.085, 0.10) * (1 - ss(edge, 0.10, 0.17)) * 0.5)
    img = ground(img, g); img = fog(img, '#ffcf8a', 0.62, 40, 82); return dots(img, 70, 525, '#ffe2a8', HZ * 0.7, H * 0.95, 0.8, 2.4, 0.6)


def fight():
    img = ramp(Y / HZ, [(0, '#0d0713'), (0.6, '#2a0f1c'), (1, '#54201f')]); r = rng(601)
    # 관중석: 어둠 속 사람 머리와 불빛
    lay = (img * 255).astype(np.uint8).copy()
    for row in range(7):
        y = HZ * (0.40 + row * 0.095); s = 11 + row * 2.6; c0 = hexc('#2b1220') * (0.7 + row * 0.09)
        for i in range(int(W / (s * 1.75)) + 2):
            x = (i + (row % 2) * 0.5 + (r.random() - 0.5) * 0.3) * s * 1.75; yy = y + (r.random() - 0.5) * s * 0.5; c = (np.clip(c0 * (0.75 + 0.5 * r.random()), 0, 1) * 255).tolist()
            cv2.circle(lay, (int(x * 8), int(yy * 8)), int(s * 0.56 * 8), c, -1, cv2.LINE_AA, 3); cv2.ellipse(lay, (int(x * 8), int((yy + s * 1.25) * 8)), (int(s * 0.95 * 8), int(s * 0.85 * 8)), 0, 180, 360, c, -1, cv2.LINE_AA, 3)
    img = blur(lay.astype(np.float32) / 255, 0.9); img = dots(img, 90, 602, '#ffd9a0', HZ * 0.36, HZ * 0.96, 1.0, 3.6, 1.0)
    # 천장 조명
    beam = np.zeros((H, W), np.float32)
    for x0, x1 in ((0.10, 0.34), (0.36, 0.44), (0.64, 0.56), (0.90, 0.66)):
        k = Y / (H * 0.62); cx = W * (x0 + (x1 - x0) * k); wd = 10 + 150 * k; beam += np.exp(-((X - cx) / wd) ** 2) * (1 - ss(Y, H * 0.36, H * 0.70)) * (0.95 - 0.45 * np.clip(k, 0, 1)); img = screen(img, hexc('#fff2d0'), np.exp(-(((X - W * x0) / 26) ** 2 + ((Y - 6) / 18) ** 2)))
    img = screen(img, hexc('#ffcf9a'), beam * 0.30)
    # 링 울타리
    fence = ss(Y, HZ - 34, HZ - 32) * (1 - ss(Y, HZ + 1, HZ + 3)); img = mix(img, hexc('#3a1216')[None, None], fence); img = mix(img, hexc('#c43d32')[None, None], ss(Y, HZ - 34, HZ - 32) * (1 - ss(Y, HZ - 27, HZ - 25)))
    # 나무 바닥: 소실점으로 모이는 널빤지
    u = (X - W / 2) / W * DEPTH * 0.62; v = DEPTH; pl = np.floor(u * 9.0); fr = u * 9.0 - pl; tone = np.mod(np.sin(pl * 12.9898) * 43758.5453, 1); seg = np.floor(v * 0.55 + tone * 7); tone2 = np.mod(np.sin(pl * 78.233 + seg * 37.7) * 43758.5453, 1)
    grain = project(cv2.resize(tile_noise(1024, 90, 611)[:, :], (1024, 1024)), 1.0); fine = np.clip(tone2 * 0.55 + grain * 0.45, 0, 1); g = step_ramp(fine.astype(np.float32), ['#5c2f1f', '#6d3a25', '#7e472c', '#8f5535'], 0.04)
    gap = 1 - ss(np.minimum(fr, 1 - fr), 0.0, 0.035 * np.clip(DEPTH / 4, 0.35, 1.6)); g = mix(g, hexc('#2e140f')[None, None], gap * 0.7 * np.clip(2.4 - DEPTH / 6, 0, 1))
    # 바닥에 그린 큰 원
    vz = DEPTH; rr = np.sqrt((u / 0.62) ** 2 + ((np.log(vz) - 0.95) / 0.80) ** 2); line = ss(rr, 0.90, 0.915) * (1 - ss(rr, 0.965, 0.98)); wear = project(tile_noise(1024, 30, 612), 1.2); g = mix(g, hexc('#f0dcc0')[None, None], line * (0.35 + 0.35 * ss(wear, 0.3, 0.6))); g = mix(g, hexc('#a83028')[None, None], (1 - ss(rr, 0.88, 0.90)) * 0.26)
    pool = np.exp(-(((X - W * 0.5) / 560) ** 2 + ((Y - H * 0.62) / 260) ** 2)); g = screen(g, hexc('#ffb87a'), pool * 0.26)
    img = ground(img, g); return dots(img, 60, 613, '#ffe0b0', HZ * 0.5, H * 0.9, 0.8, 2.4, 0.9)


def puffs(img, seed, n, y, amp, r0, r1, colors):
    """몽실몽실한 솜 덩어리(솜사탕 나무): 높낮이를 만든 다음 빛을 비춰 몇 단계로 칠해요."""
    r = rng(seed); hgt = np.full((H, W), -1e3, np.float32); lump = noise2(H, W, 30, seed + 1, 3)
    for _ in range(n):
        x, yy, rad = r.random() * (W + 200) - 100, y - amp * r.random(), r0 + (r1 - r0) * r.random(); d2 = ((X - x) ** 2 + ((Y - yy) * 1.08) ** 2) / (rad * rad) + (lump - 0.5) * 0.62
        hgt = np.maximum(hgt, np.where(d2 < 1, np.sqrt(np.clip(1 - d2, 0, 1)) * rad + (y - yy) * 0.25, -1e3))
    m = hgt > -900; m = blur(m.astype(np.float32), 0.8); f = blur(np.maximum(hgt, 0), 2.2); gy, gx = np.gradient(f); nz = 1 / np.sqrt(gx * gx + gy * gy + 1); li = np.clip((gx * 0.45 + gy * 0.75 + 0.55) * nz, 0, 1)
    li = li * (0.72 + 0.28 * ss(-(Y - y) / (amp + r1), 0, 1)); return mix(img, step_ramp(np.clip(li, 0, 1), colors, 0.03), np.clip(m, 0, 1))


def heal():
    img = sky([(0, '#4a2a6e'), (0.5, '#a8568f'), (0.85, '#f39ab4'), (1, '#ffe3d0')]); img = screen(img, hexc('#fff2d8'), np.exp(-(((X - W * 0.62) / 330) ** 2 + ((Y - HZ * 0.9) / 170) ** 2)) * 0.5)
    img = clouds(img, 701, 10, int(HZ * 0.62), '#c874a8', '#ffd3e2', 0.44, 330, 2.4, False, 0.85)
    img = puffs(img, 702, 40, HZ - 10, 96, 46, 92, ['#b0639f', '#d583b0', '#f0a5c4', '#ffc9da', '#ffe6ea']); img = puffs(img, 703, 44, HZ + 4, 34, 26, 56, ['#7d4585', '#a55a98', '#cf79aa', '#f09fbf'])
    a = tile_noise(1024, 210, 711); b = tile_noise(1024, 46, 712); g = project((a * 0.62 + b * 0.38).astype(np.float32), 0.8); gr = step_ramp(np.clip((g - 0.15) / 0.7, 0, 1), ['#3d4a6a', '#4a6a74', '#5b8a7c', '#78a886'], 0.03)
    pk = project(ss(tile_noise(1024, 150, 713), 0.60, 0.68).astype(np.float32), 0.7); gr = mix(gr, hexc('#c77fa4')[None, None], pk * 0.5); img = ground(img, gr); img = fog(img, '#ffd6dc', 0.62, 44, 84)
    img = grass_blades(img, 714, 1250, ['#4f7f78', '#6fa388', '#94c79a', '#d98fb2'], 6, 36); r = rng(715); lay = (np.clip(img, 0, 1) * 255).astype(np.uint8).copy()
    for y in np.sort(HZ + 30 + (H - HZ - 30) * r.random(150) ** 0.85):
        t = (y - HZ) / (H - HZ); x = r.random() * W; s = (2 + 9 * t) * (0.8 + 0.4 * r.random()); c = (hexc(['#ffd9e6', '#ff9cc0', '#fff3c8'][int(r.integers(3))]) * 235).tolist()
        for k in range(5): an = k * 1.2566 + 0.3; cv2.ellipse(lay, (int((x + math.cos(an) * s * 0.75) * 8), int((y + math.sin(an) * s * 0.5) * 8)), (int(s * 0.62 * 8), int(s * 0.42 * 8)), math.degrees(an), 0, 360, c, -1, cv2.LINE_AA, 3)
        cv2.ellipse(lay, (int(x * 8), int(y * 8)), (int(s * 0.36 * 8), int(s * 0.26 * 8)), 0, 0, 360, (255, 214, 102), -1, cv2.LINE_AA, 3)
    return dots(lay.astype(np.float32) / 255, 80, 716, '#fff0f6', 40, H * 0.9, 1.0, 3.2, 1.1)


def steel():
    img = sky([(0, '#0a1024'), (0.55, '#24345c'), (1, '#8fa8cf')]); img = dots(img, 200, 801, '#ffffff', 0, HZ * 0.7, 0.35, 1.3); mx, my, mr = W * 0.24, HZ * 0.34, 52; d = np.sqrt((X - mx) ** 2 + (Y - my) ** 2)
    img = screen(img, hexc('#b8cdf5'), np.exp(-np.maximum(d - mr, 0) / 60) * 0.55); img = mix(img, mix(hexc('#cfdcf4')[None, None], hexc('#fdfcf0')[None, None], noise2(H, W, 40, 802, 3)), 1 - ss(d, mr - 1.2, mr + 1.2)); img = clouds(img, 803, 30, int(HZ * 0.8), '#1c2848', '#6b80ac', 0.42, 360, 3.2, False, 0.8)
    r = rng(804); brick = cv2.resize(noise2(H // 5, W // 9, 2, 805, 1), (W, H), interpolation=cv2.INTER_NEAREST)

    def wall(img, x0, x1, top, col, tooth, seed, windows=0):
        t = np.where(np.mod(np.arange(W) - x0, tooth * 2) < tooth, top, top + tooth * 0.8); m = ss(Y - t[None, :], -1, 1) * ((X >= x0) & (X <= x1)) * (Y < HZ + 5)
        side = np.clip((X - x0) / max(1, x1 - x0), 0, 1); c = hexc(col)[None, None] * (0.86 + 0.22 * np.floor(brick * 3)[..., None] / 2) * (1.16 - 0.42 * side[..., None]); img = mix(img, c, m); img = mix(img, hexc('#a9bee4')[None, None], np.exp(-np.maximum(Y - t[None, :], 0) / 3) * m * 0.55)
        for i in range(windows): wx = x0 + (x1 - x0) * (0.5 if windows == 1 else 0.2 + 0.6 * i / (windows - 1)); wy = top + 52; w = 7; q = ((np.abs(X - wx) < w) & (Y > wy) & (Y < wy + 26)) | ((X - wx) ** 2 + (Y - wy) ** 2 < w * w); img = screen(img, hexc('#ffb84d'), blur(q.astype(np.float32), 12) * 0.8); img = mix(img, hexc('#ffd98a')[None, None], q.astype(np.float32))
        return img
    img = wall(img, W * 0.40, W * 0.62, HZ - 168, '#2f4067', 16, 1, 3); img = wall(img, W * 0.455, W * 0.565, HZ - 250, '#364a76', 13, 2, 1); img = wall(img, 0, W, HZ - 92, '#273659', 18, 3)
    for x, w0, h in ((0.13, 92, 205), (0.33, 74, 170), (0.70, 74, 176), (0.90, 96, 214)): img = wall(img, W * x - w0 / 2, W * x + w0 / 2, HZ - h, '#33466f', 14, 4, 1)
    f1, f2, idx = voronoi(1024, 256, 811, 0.55); e = f2 - f1; tone = rng(812).random(256)[idx]; plate = project(np.clip(tone * 0.6 + tile_noise(1024, 90, 813) * 0.4, 0, 1).astype(np.float32), 0.85); edge = project(e.astype(np.float32), 0.85)
    g = step_ramp(plate, ['#2f3b58', '#3a4869', '#48587c', '#586a90'], 0.03); g = mix(g, hexc('#161d33')[None, None], (1 - ss(edge, 0.08, 0.17)) * 0.85); g = mix(g, hexc('#8ea4cc')[None, None], ss(edge, 0.18, 0.21) * (1 - ss(edge, 0.21, 0.32)) * 0.4)
    img = ground(img, g); img = fog(img, '#9db4da', 0.55, 36, 76); return dots(img, 60, 814, '#dbe7ff', HZ * 0.5, H * 0.95, 0.8, 2.4, 0.8)


def wind():
    img = sky([(0, '#0d4a6e'), (0.5, '#2a94a8'), (0.85, '#93dccd'), (1, '#f0fbe2')]); img = clouds(img, 901, 10, int(HZ * 0.98), '#7cc6cc', '#fbffff', 0.50, 330, 2.6, False, 0.92)
    for ix, iy, iw, ih, sd in ((0.20, 0.52, 150, 118, 911), (0.80, 0.36, 118, 92, 912), (0.58, 0.72, 84, 62, 913)):
        cx, cy = W * ix, HZ * iy; n = noise2(4, W, 46, sd, 4)[1]; u = np.clip(1 - ((np.arange(W) - cx) / iw) ** 2, 0, 1); topy = cy - 13 * np.sqrt(u) * (0.6 + 0.8 * n); bot = cy + ih * u ** 0.62 * (0.55 + 0.65 * n); m = ss(Y - topy[None, :], -1, 1) * (1 - ss(Y - bot[None, :], -1, 1)) * (u > 0.004)[None, :]
        k = np.floor(np.clip(cv2.resize(noise2(H // 5, W, 13, sd + 1, 3), (W, H), interpolation=cv2.INTER_CUBIC) * 0.7 + (1 - (Y - cy) / ih) * 0.35, 0, 0.99) * 4) / 3; col = mix(hexc('#3a6474')[None, None], hexc('#a9c4a8')[None, None], k); grass_ = 1 - ss(Y - (cy + 7 + 12 * n)[None, :], -1, 1); col = mix(col, mix(hexc('#3f9a6a')[None, None], hexc('#a6e07a')[None, None], np.clip(1 - (Y - topy[None, :]) / 16, 0, 1)), grass_); img = mix(img, col, m)
        fall = np.exp(-((X - (cx + iw * 0.35)) / 5) ** 2) * ss(Y, cy, cy + 4) * np.exp(-np.maximum(Y - cy, 0) / 70); img = mix(img, hexc('#f4ffff')[None, None], fall * 0.85)
    a = tile_noise(1024, 230, 921); b = tile_noise(1024, 46, 922); g = project((a * 0.62 + b * 0.38).astype(np.float32), 0.8); gr = step_ramp(np.clip((g - 0.15) / 0.7, 0, 1), ['#1c5f5a', '#267566', '#338c70', '#4aa77c'], 0.03); streak = project(cv2.resize(tile_noise(1024, 70, 923), (1024, 1024)), 0.9); gr = mix(gr, hexc('#a5e0a0')[None, None], ss(streak, 0.72, 0.80) * 0.35)
    img = ground(img, gr); img = fog(img, '#dff7e2', 0.62, 44, 80); img = grass_blades(img, 924, 1500, ['#22705c', '#349070', '#5cb884', '#a6e07a'], 6, 40)
    lay = np.zeros((H, W), np.float32); r = rng(925)
    for _ in range(9):
        x, y, L = r.random() * W, HZ * 0.25 + r.random() * H * 0.62, 160 + 240 * r.random(); pts = np.array([[x + L * t, y + math.sin(t * 5 + x) * 9] for t in np.linspace(0, 1, 26)]) * 8; cv2.polylines(lay, [pts.astype(np.int32)], False, 0.5, 2, cv2.LINE_AA, 3)
    img = screen(img, hexc('#ffffff'), blur(lay, 0.9) * 0.55); return dots(img, 60, 926, '#f6ffe0', 60, H * 0.9, 0.9, 2.8, 0.9)


SCENES = {k: v for k, v in globals().items() if k in ('fire', 'water', 'grass', 'electric', 'ice', 'rock', 'star', 'fight', 'heal', 'steel', 'wind')}
if __name__ == '__main__':
    names = sys.argv[1].split(',') if len(sys.argv) > 1 else list(SCENES)
    for n in names: finish(SCENES[n](), n)
