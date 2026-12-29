"""메이트 펫 전투 이펙트를 굽는 도구예요(여러 장짜리 그림).

- 먼저 명암(0 외곽선 → 1 가장 밝은 심지)만 그린 뒤, 속성별 색(RAMPS)으로 칠해서 저장해요.
- 실행: python3 tools/petfx/bake.py [이름,이름]   (이름을 안 적으면 모두)
- 결과: public/petfx/{이름}-{색}.webp (가로로 장을 이어 붙인 그림). 장 수·크기는 src/lib/petFx.js 의 FX_SHEETS 와 같아야 해요(테스트가 확인해요).
"""
import math, os, sys
import numpy as np, cv2
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'petfx')
SS = 2  # 두 배로 크게 그린 뒤 줄여서 가장자리를 매끈하게

rng = np.random.default_rng


def ss(x, a, b):
    t = np.clip((x - a) / (b - a + 1e-9), 0, 1)
    return t * t * (3 - 2 * t)


def ease_out(t, p=3):
    return 1 - (1 - np.clip(t, 0, 1)) ** p


def noise2(h, w, cell, seed, octaves=3, tile_y=False, tile_x=False):
    """부드러운 얼룩(0~1). tile 이면 그 방향으로 이어 붙여도 이음새가 없어요."""
    r = rng(seed); out = np.zeros((h, w), np.float32); amp = 1.0; tot = 0
    for o in range(octaves):
        gh, gw = max(2, round(h / (cell / 2 ** o))), max(2, round(w / (cell / 2 ** o)))
        g = r.random((gh, gw)).astype(np.float32)
        if tile_y: g = np.concatenate([g, g, g], 0)
        if tile_x: g = np.concatenate([g, g, g], 1)
        H, W = h * (3 if tile_y else 1), w * (3 if tile_x else 1)
        big = cv2.resize(g, (W, H), interpolation=cv2.INTER_CUBIC)
        if tile_y: big = big[h:2 * h]
        if tile_x: big = big[:, w:2 * w]
        out += big * amp; tot += amp; amp *= 0.5
    out /= tot
    lo, hi = np.percentile(out, 1), np.percentile(out, 99)
    return np.clip((out - lo) / (hi - lo), 0, 1)


def grid(h, w):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    return x, y


def outline(tone, alpha, px, dark=0.0):
    """모양 바깥에 짙은 외곽선을 둘러요(펫 그림과 같은 느낌)."""
    k = max(1, int(round(px * SS)))
    el = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1))
    big = cv2.dilate(alpha.astype(np.float32), el)
    big = cv2.GaussianBlur(big, (0, 0), 0.7 * SS)
    big = np.clip((big - 0.25) / 0.5, 0, 1)
    a = np.maximum(alpha, big)
    t = np.where(a > 1e-4, (tone * alpha + dark * (a - alpha)) / np.maximum(a, 1e-4), 0)
    return t, a


def bands(v, stops, soft=0.012):
    """매끈한 값 v 를 명암 단계로 나눠요. stops: [(문턱, 밝기)] 낮은 것부터"""
    t = np.full_like(v, stops[0][1], dtype=np.float32)
    for th, tone in stops[1:]:
        t = t + (tone - t) * ss(v, th - soft, th + soft)
    return t


def spheres(h, w, items, light=(-0.5, -0.72, 0.5), cel=None, seam=0.55):
    """공 여러 개를 겹친 만화 구름. items: (x, y, z, r, 열기). 돌려주는 값: 밝기, 투명도"""
    x, y = grid(h, w)
    top = np.full((h, w), -1e9, np.float32); shade = np.zeros((h, w), np.float32); heat = np.zeros((h, w), np.float32); alpha = np.zeros((h, w), np.float32)
    L = np.array(light, np.float32); L /= np.linalg.norm(L)
    who = np.full((h, w), -1, np.int32)
    for i, (cx, cy, cz, r, ht) in enumerate(items):
        if r < 1: continue
        x0, x1, y0, y1 = max(0, int(cx - r - 2)), min(w, int(cx + r + 3)), max(0, int(cy - r - 2)), min(h, int(cy + r + 3))
        if x0 >= x1 or y0 >= y1: continue
        dx, dy = (x[y0:y1, x0:x1] - cx) / r, (y[y0:y1, x0:x1] - cy) / r
        d2 = dx * dx + dy * dy
        nz = np.sqrt(np.clip(1 - d2, 0, 1)); z = cz + nz * r
        ins = d2 < 1
        s = dx * L[0] + dy * L[1] + nz * L[2]
        win = ins & (z > top[y0:y1, x0:x1])
        top[y0:y1, x0:x1][win] = z[win]; shade[y0:y1, x0:x1][win] = s[win]; heat[y0:y1, x0:x1][win] = ht; who[y0:y1, x0:x1][win] = i
        d = np.sqrt(d2) * r
        alpha[y0:y1, x0:x1] = np.maximum(alpha[y0:y1, x0:x1], np.clip(r - d + 0.5, 0, 1))
    v = np.clip(shade * 0.5 + 0.5, 0, 1)
    return v, heat, alpha, top, who


def inner_lines(top, who, alpha, px, depth):
    """덩어리와 덩어리 사이 경계에 가는 선"""
    gx = np.abs(cv2.Sobel(np.where(top > -1e8, top, 0).astype(np.float32), cv2.CV_32F, 1, 0, ksize=3)) + np.abs(cv2.Sobel(np.where(top > -1e8, top, 0).astype(np.float32), cv2.CV_32F, 0, 1, ksize=3))
    e = cv2.erode((alpha > 0.5).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=2 * SS)
    m = ((gx > depth) & (e > 0)).astype(np.float32)
    return cv2.GaussianBlur(m, (0, 0), 0.5 * px * SS)


def finish(frames, size):
    """줄이고 8비트로"""
    w, h = size; out = []
    for t, a in frames:
        a = np.clip(a, 0, 1).astype(np.float32); t = np.clip(t, 0, 1).astype(np.float32)
        pa = cv2.resize(a, (w, h), interpolation=cv2.INTER_AREA)
        pt = cv2.resize(t * a, (w, h), interpolation=cv2.INTER_AREA) / np.maximum(pa, 1e-4)
        out.append((np.clip(pt, 0, 1), pa))
    return out


# ---------------------------------------------------------------- 폭발: 불덩이가 부풀었다가 연기로 흩어져요
def warp(h, w, cell, amp, seed):
    """덩어리가 공처럼 보이지 않게 좌표를 살짝 일그러뜨려요."""
    return (noise2(h, w, cell, seed, 3) - 0.5) * amp, (noise2(h, w, cell, seed + 7, 3) - 0.5) * amp


def warp_img(fr, wx, wy):
    h, w = fr.shape; x, y = grid(h, w)
    return cv2.remap(fr.astype(np.float32), x + wx.astype(np.float32), y + wy.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)


def fx_boom(n=14, S=256, seed=5):
    H = W = S * SS; r = rng(seed); fr = []
    parts = []
    for ring, (cnt, d0, rad) in enumerate([(1, 0, 0.24), (7, 0.14, 0.16), (12, 0.215, 0.118), (16, 0.272, 0.076)]):
        for k in range(cnt):
            a = 2 * math.pi * (k + r.random() * 0.55) / cnt + ring * 0.6
            parts.append((a, d0 * (0.85 + r.random() * 0.35), rad * (0.75 + r.random() * 0.5), ring, r.random()))
    ero = noise2(H, W, W * 0.16, seed + 40, 4)
    for i in range(n):
        t = i / (n - 1); items = []; grow = ease_out(t / 0.40, 3)
        for a, d, rad, ring, u in parts:
            dist = d * (0.35 + 0.85 * grow + 0.20 * t) * 0.90
            size = rad * (0.42 + 0.72 * grow) * (1 - 0.35 * ss(np.float32(t), 0.55, 1.0)) * 0.93
            if ring == 0: size *= 1 - 0.8 * ss(np.float32(t), 0.25, 0.6)
            items.append(((0.5 + math.cos(a) * dist) * W, (0.52 + math.sin(a) * dist * 0.94 - 0.09 * t * t) * H, (3 - ring) * 0.05 * W + u * 6, size * W, 1.06 - ring * 0.12 - t * 1.15 + u * 0.12))
        v, heat, al, top, who = spheres(H, W, items)
        wx, wy = warp(H, W, W * 0.11, W * (0.035 + 0.05 * t), seed + 11 + i // 3)
        ln = inner_lines(top, who, al, 1.0, 30)
        v, heat, al, ln = (warp_img(q, wx, wy) for q in (v, heat, al, ln))
        # 끝으로 갈수록 가운데부터 구멍이 나며 흩어져요
        x, y = grid(H, W); rd = np.sqrt((x / W - 0.5) ** 2 + (y / H - 0.5) ** 2) / 0.5
        cut = ss(np.float32(t), 0.36, 1.02) * 1.35 - 0.12 + (0.45 - rd) * 0.42 * ss(np.float32(t), 0.3, 0.7)
        al = al * ss(ero - cut, 0.0, 0.05)
        val = v * 0.52 + np.clip(heat, 0, 1) * 0.62
        tone = bands(val, [(0, 0.17), (0.24, 0.33), (0.42, 0.55), (0.64, 0.78), (0.88, 1.0)], 0.02)
        tone = tone * (1 - 0.45 * np.clip(ln, 0, 1) * (1 - np.clip(heat, 0, 1)))
        tone, al = outline(tone, al, 2.0)
        if i == 0: tone = np.where(al > 0.5, 1.0, tone)
        fr.append((tone, al))
    return finish(fr, (S, S))


# ---------------------------------------------------------------- 먼지: 발밑에서 옆으로 퍼지는 뭉게구름
def fx_dust(n=10, S=(192, 112), seed=9):
    W, H = S[0] * SS, S[1] * SS; r = rng(seed); fr = []; ero = noise2(H, W, W * 0.12, seed + 40, 4)
    parts = [(s, 0.06 + 0.24 * r.random(), 0.060 + 0.050 * r.random(), r.random()) for s in (-1, 1) for _ in range(8)] + [(0, 0, 0.10, 0.5), (0.3, 0.06, 0.085, 0.4), (-0.3, 0.06, 0.085, 0.6)]
    for i in range(n):
        t = i / (n - 1); e = ease_out((t + 0.12) / 1.0, 2.6); items = []
        for s, d, rad, u in parts:
            size = rad * (0.7 + 0.8 * e) * (1 - ss(np.float32(t), 0.35 + 0.3 * u, 0.85 + 0.15 * u))
            far = abs(s) * d / 0.30; size *= 1 - 0.42 * far; items.append(((0.5 + s * d * (0.55 + 0.75 * e)) * W, min(0.955 * H - size * W, (0.80 - (0.10 + 0.3 * u) * e * 0.8) * H), u * 20, size * W, 0.7))
        v, heat, al, top, who = spheres(H, W, items); ln = inner_lines(top, who, al, 0.9, 30)
        wx, wy = warp(H, W, W * 0.1, W * 0.05, seed + 3 + i // 3); v, al, ln = (warp_img(q, wx, wy) for q in (v, al, ln))
        al = al * ss(ero - ss(np.float32(t), 0.4, 1.0) * 1.1 + 0.08, 0, 0.06)
        tone = bands(v, [(0, 0.42), (0.36, 0.64), (0.60, 0.86), (0.84, 0.98)], 0.02)
        tone = tone * (1 - 0.35 * np.clip(ln, 0, 1))
        tone, al = outline(tone, al, 1.4, 0.10)
        fr.append((tone, al * (1 - 0.3 * t)))
    return finish(fr, S)


# ---------------------------------------------------------------- 불꽃: 위로 일렁이는 불(되풀이)
def fx_fire(n=12, S=(160, 208), seed=3):
    W, H = S[0] * SS, S[1] * SS; x, y = grid(H, W); u = x / W * 2 - 1; v = (1 - y / H) * 1.09  # v: 아래 0 → 위 1(끝이 잘리지 않게 조금 낮춰요)
    P = H
    n1 = noise2(P, W, W * 0.34, seed, 3, tile_y=True); n2 = noise2(P, W, W * 0.2, seed + 1, 2, tile_y=True)
    fr = []
    for i in range(n):
        sh = int(round(P * i / n))
        a = np.roll(n1, -sh, 0); b = np.roll(n2, -(2 * sh) % P, 0)
        wob = (a - 0.5) * 0.75 * v ** 0.8
        uu = u + wob
        width = 0.80 * np.sqrt(np.clip(1 - v * 0.98, 0.0004, 1)) * (0.55 + 0.45 * ss(v, -0.02, 0.2))
        f = 1 - (np.abs(uu) / np.maximum(width, 1e-3)) ** 1.6
        f = f - (b - 0.42) * (0.55 + 1.5 * v) - 0.55 * v ** 2.2 - 3.0 * (1 - ss(v, 0.03, 0.17)) * (0.42 + np.abs(uu))
        al = ss(f, 0.02, 0.06)
        tone = bands(f, [(-9, 0.27), (0.20, 0.46), (0.46, 0.68), (0.84, 0.94)], 0.02)
        tone, al = outline(tone, al, 2.0, 0.06)
        fr.append((tone, al))
    return finish(fr, S)


# ---------------------------------------------------------------- 물보라: 왕관처럼 솟았다가 방울로 흩어져요
def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def cap(x, y, ax, ay, bx, by, ra, rb):
    """끝으로 갈수록 가늘어지는 막대까지의 거리"""
    dx, dy = bx - ax, by - ay; L = dx * dx + dy * dy + 1e-6
    q = np.clip(((x - ax) * dx + (y - ay) * dy) / L, 0, 1)
    return np.sqrt((x - ax - dx * q) ** 2 + (y - ay - dy * q) ** 2) - (ra + (rb - ra) * q)


def liquid(d, soft=1.0, seed=0, hi=(0.32, 0.70, 0.90)):
    """거리장(안쪽이 음수)을 물처럼 칠해요."""
    h, w = d.shape; al = np.clip(0.5 - d / soft, 0, 1)
    dep = np.clip(-d / (0.03 * w), 0, 1); hgt = np.sqrt(np.clip(1 - (1 - dep) ** 2, 0, 1)); hg = cv2.GaussianBlur(hgt.astype(np.float32), (0, 0), 1.2 * SS)
    gx = cv2.Sobel(hg, cv2.CV_32F, 1, 0, ksize=5); gy = cv2.Sobel(hg, cv2.CV_32F, 0, 1, ksize=5); m = np.sqrt(gx * gx + gy * gy + 0.6)
    val = 0.52 + 0.5 * (gx * 0.45 + gy * 0.85) / m
    tone = bands(val, [(0, 0.36), (hi[0], 0.60), (hi[1], 0.84), (hi[2], 1.0)], 0.03)
    return tone, al


def fx_splash(n=12, S=256, seed=21):
    W = H = S * SS; r = rng(seed); x, y = grid(H, W); fr = []
    jets = []
    for k in range(11):
        a = math.radians(-168 + 156 * (k + 0.5 + (r.random() - 0.5) * 0.7) / 11); jets.append((a, 1.02 + 0.45 * r.random() + 0.55 * math.sin(math.pi * k / 10), 0.050 + 0.030 * r.random(), r.random()))
    drops = [(math.radians(-165 + 150 * r.random()), 1.1 + 0.95 * r.random(), 0.013 + 0.024 * r.random(), r.random()) for _ in range(24)]
    G = 1.55; cx, cy = 0.5, 0.86
    at = lambda a, sp, tt: (cx + math.cos(a) * sp * 0.36 * tt, cy + math.sin(a) * sp * 1.04 * tt + G * tt * tt)
    for i in range(n):
        t = (i + 0.6) / (n - 0.2); d = np.full((H, W), 1e6, np.float32)
        for a, sp, rad, u in jets:
            tip = at(a, sp, t); lag = max(0.0, t - (0.36 + 0.12 * u) * (1 - t) ** 1.15 - 0.02); base = at(a, sp, lag)
            fat = (1 - ss(np.float32(t), 0.5, 1.05) * 0.8)
            d = smin(d, cap(x, y, base[0] * W, base[1] * H, tip[0] * W, tip[1] * H, rad * W * fat * (1.25 - 0.5 * t), rad * W * fat * 0.45), 0.030 * W)
            if t > 0.25: d = smin(d, np.sqrt((x - tip[0] * W) ** 2 + (y - tip[1] * H) ** 2) - rad * W * 0.72 * (1 - 0.5 * t), 0.012 * W)
        for a, sp, rad, u in drops:
            c = at(a, sp * 1.12, t * (0.8 + 0.35 * u)); d = np.minimum(d, np.sqrt((x - c[0] * W) ** 2 + ((y - c[1] * H) * 0.86) ** 2) - rad * W * (1 - 0.55 * t))
        # 바닥에 퍼지는 물결
        R = 0.12 + 0.30 * ease_out(t, 2.2); th = 0.034 * (1 - t) ** 1.0 * W * (t < 0.8)
        q = np.sqrt((x - cx * W) ** 2 + ((y - (cy + 0.03) * H) / 0.30) ** 2)
        if th > 1: d = smin(d, np.abs(q - R * W) * 0.55 - th, 0.02 * W)
        pud = q - 0.20 * W * (1 - ss(np.float32(t), 0.35, 0.8)); d = smin(d, pud * 0.6, 0.03 * W)
        tone, al = liquid(d, 1.4); tone, al = outline(tone, al, 1.6, 0.06)
        fr.append((tone, al))
    return finish(fr, (S, S))


# ---------------------------------------------------------------- 베기: 초승달 자국
def arc_field(x, y, cx, cy, R, a0, a1):
    dx, dy = x - cx, y - cy; rad = np.sqrt(dx * dx + dy * dy); a = np.arctan2(dy, dx)
    u = ((a - a0) % (2 * math.pi)) / ((a1 - a0) % (2 * math.pi) or 2 * math.pi)
    return u, (rad - R)


def fx_slash(n=8, S=256, seed=31):
    W = H = S * SS; x, y = grid(H, W); fr = []
    streak = noise2(256, 1024, 60, seed, 3)
    a0, a1 = math.radians(-215), math.radians(28); R = 0.40 * W
    u, d = arc_field(x, y, W * 0.5, H * 0.56, R, a0, a1)
    inside = u <= 1.0
    for i in range(n):
        t = i / (n - 1)
        head = ease_out(t / 0.42, 2.5) * 1.02; tail = ss(np.float32(t), 0.32, 1.0) * 1.02
        uu = np.clip((u - tail) / max(1e-3, head - tail), 0, 1)
        prof = np.clip(np.sin(math.pi * uu ** 1.35), 0, 1) ** 0.8
        w_out = 0.036 * W * prof; w_in = 0.215 * W * prof * (1 - 0.35 * t)
        v = np.where(d > 0, d / np.maximum(w_out, 1e-3), -d / np.maximum(w_in, 1e-3))
        f = 1 - v
        sn = streak[np.clip((np.abs(d) / (0.17 * W) * 255), 0, 255).astype(int), np.clip(u * 1023, 0, 1023).astype(int)]
        f = np.nan_to_num(f - (sn * 0.9) * (0.25 + 0.9 * t) * ss(-d, 0, 0.05 * W), nan=-1, neginf=-1)
        al = ss(f, 0.02, 0.10) * inside * (u >= tail) * (u <= head)
        tone = bands(f, [(-9, 0.46), (0.22, 0.72), (0.46, 1.0)], 0.04)
        tone, al = outline(tone, al, 1.2, 0.12)
        fr.append((tone, al))
    return finish(fr, (S, S))


def fx_claw(n=8, S=256, seed=33):
    W = H = S * SS; x, y = grid(H, W); fr = []
    for i in range(n):
        t = i / (n - 1); T = np.zeros((H, W), np.float32); A = np.zeros((H, W), np.float32)
        for k in range(4):
            off = (k - 1.5) * 0.17; cx, cy = W * (0.5 + off), H * 0.5
            ang = math.radians(118); ca, sa = math.cos(ang), math.sin(ang)
            px, py = (x - cx), (y - cy); s = (px * ca + py * sa) / (W * (0.44 - 0.05 * abs(k - 1.5))); c = (-px * sa + py * ca) / W
            c = c - 0.075 * (1 - s * s)  # 살짝 휘게
            tt = np.clip(t * 1.25 - k * 0.05, 0, 1)
            head = -1 + 2 * ease_out(tt / 0.4, 2.6); tail = -1 + 2.02 * ss(np.float32(tt), 0.35, 1.0)
            uu = np.clip((s - tail) / max(1e-3, head - tail), 0, 1); prof = np.clip(np.sin(math.pi * uu ** 1.2), 0, 1) ** 0.75
            f = 1 - np.abs(c) / np.maximum(0.052 * prof * (1 - 0.4 * tt), 1e-4)
            al = ss(f, 0.0, 0.16) * (s >= tail) * (s <= head)
            tone = bands(f, [(-9, 0.42), (0.28, 0.72), (0.52, 1.0)], 0.05)
            T = np.where(al > A, tone, T); A = np.maximum(A, al)
        T, A = outline(T, A, 1.4, 0.08)
        fr.append((T, A))
    return finish(fr, (S, S))


# ---------------------------------------------------------------- 딱! 하고 터지는 만화 충격(뾰족한 별)
def spiky(x, y, cx, cy, spikes, base):
    dx, dy = x - cx, y - cy; rad = np.sqrt(dx * dx + dy * dy); a = np.arctan2(dy, dx); R = np.full_like(rad, base)
    for th, half, ln in spikes:
        q = np.abs((a - th + math.pi) % (2 * math.pi) - math.pi) / half
        R = np.maximum(R, base + ln * np.clip(1 - q, 0, 1) ** 1.35)
    return rad, R


def fx_hit(n=7, S=256, seed=41):
    W = H = S * SS; x, y = grid(H, W); r = rng(seed); fr = []; K = 13
    x, y = (x - W / 2) * 1.14 + W / 2, (y - H / 2) * 1.14 + H / 2
    sp = [(2 * math.pi * (k + (r.random() - 0.5) * 0.6) / K, 0.20 + 0.16 * r.random(), (0.16 + 0.17 * r.random()) * (1.45 if k % 3 == 0 else 1)) for k in range(K)]
    for i in range(n):
        t = i / (n - 1); g = [0.55, 1.0, 1.08, 1.12, 1.15, 1.18, 1.2][i]; hole = [0, 0, 0.10, 0.34, 0.60, 0.80, 0.93][i]; thin = [1, 1, 0.86, 0.62, 0.42, 0.28, 0.16][i]
        rad, R = spiky(x, y, W / 2, H / 2, [(a, w * thin, l * g * W) for a, w, l in sp], 0.15 * W * g * (1 - hole))
        f = 1 - rad / np.maximum(R, 1)
        al = ss(f, 0.0, 0.03)
        if hole > 0: al = al * ss(rad / (0.47 * W * g) - hole * 0.86, 0.0, 0.05)
        tone = bands(f, [(-9, 0.42), (0.16, 0.70), (0.36, 1.0)], 0.02) if i < 3 else bands(f, [(-9, 0.62), (0.10, 0.95)], 0.03)
        if i == 0: tone = np.ones_like(tone)
        tone, al = outline(tone, al, 1.8, 0.05); fr.append((tone, al))
    return finish(fr, (S, S))


# ---------------------------------------------------------------- 번개: 하늘에서 땅으로(가운데 아래가 닿는 곳)
def bolt(r, x0, y0, x1, y1, rough, depth=6):
    pts = [(x0, y0), (x1, y1)]
    for _ in range(depth):
        out = []
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            L = math.hypot(bx - ax, by - ay); k = (r.random() - 0.5) * rough * L; mx, my = (ax + bx) / 2, (ay + by) / 2
            out += [(ax, ay), (mx - (by - ay) / (L + 1e-6) * k, my + (bx - ax) / (L + 1e-6) * k)]
        pts = out + [pts[-1]]
    return pts


def draw_path(img, pts, w0, w1, val=1.0):
    n = len(pts)
    for i in range(n - 1):
        w = w0 + (w1 - w0) * i / max(1, n - 1)
        cv2.line(img, (int(pts[i][0] * 16), int(pts[i][1] * 16)), (int(pts[i + 1][0] * 16), int(pts[i + 1][1] * 16)), val, max(1, int(round(w))), cv2.LINE_AA, 4)


def electric(H, W, paths, px):
    a = np.zeros((H, W), np.float32); b = np.zeros((H, W), np.float32); c = np.zeros((H, W), np.float32)
    for pts, w0, w1 in paths:
        draw_path(a, pts, w0 * 2.6 * px, w1 * 2.6 * px); draw_path(b, pts, w0 * 1.6 * px, w1 * 1.6 * px); draw_path(c, pts, w0 * 0.8 * px, w1 * 0.8 * px)
    tone = 0.40 + 0.32 * np.clip(b, 0, 1) + 0.28 * np.clip(c, 0, 1)
    return outline(tone, np.clip(a, 0, 1), 1.3, 0.08)


def fx_zap(n=7, S=(176, 384), seed=52):
    W, H = S[0] * SS, S[1] * SS; fr = []; cx, by = W * 0.5, H * 0.94
    for i in range(n):
        r = rng(seed + (0 if i < 3 else i)); px = SS * [0.9, 3.4, 4.2, 3.0, 2.0, 1.2, 0.7][i]
        main = bolt(r, W * (0.40 + 0.25 * r.random()), -10, cx, by, 0.34); paths = [(main, 1.15, 0.9)]
        for k in range([1, 4, 4, 3, 3, 2, 1][i]):
            j = int(len(main) * (0.12 + 0.66 * r.random())); p = main[j]; sgn = 1 if (k + i) % 2 else -1
            paths.append((bolt(r, p[0], p[1], p[0] + sgn * W * (0.18 + 0.22 * r.random()), p[1] + H * (0.10 + 0.14 * r.random()), 0.4, 5), 0.62, 0.12))
        if 1 <= i <= 4:
            for k in range(5):
                a = math.radians(-170 + 160 * r.random()); L = W * (0.18 + 0.22 * r.random()); paths.append((bolt(r, cx, by, cx + math.cos(a) * L, by + math.sin(a) * L * 0.6, 0.5, 4), 0.55, 0.1))
        tone, al = electric(H, W, paths, px)
        if i >= 5: al = al * ss(noise2(H, W, W * 0.2, seed + 90 + i, 3), 0.35 + 0.2 * (i - 5), 0.5 + 0.2 * (i - 5))
        fr.append((tone, al))
    return finish(fr, S)


def fx_spark(n=8, S=224, seed=63):
    W = H = S * SS; fr = []
    for i in range(n):
        r = rng(seed + i); t = i / (n - 1); paths = []; g = 0.35 + 0.65 * ease_out(t / 0.5, 2)
        for k in range(9 if i < 6 else 6):
            a = 2 * math.pi * (k + r.random() * 0.8) / 9; r0 = W * 0.055 * (1 + 3.8 * t); L = min(W * (0.22 + 0.24 * r.random()) * g, W * 0.44 - r0)
            paths.append((bolt(r, W / 2 + math.cos(a) * r0, H / 2 + math.sin(a) * r0, W / 2 + math.cos(a) * (r0 + L), H / 2 + math.sin(a) * (r0 + L), 0.55, 5), 1.0 * (1 - 0.45 * t), 0.14))
        tone, al = electric(H, W, paths, SS * 3.0 * (1 - 0.5 * t))
        if i < 4:
            x, y = grid(H, W); rad, R = spiky(x, y, W / 2, H / 2, [(6.28 * (k + r.random()) / 8, 0.30, 0.16 * W * (1 - 0.18 * i)) for k in range(8)], 0.085 * W * (1 - 0.24 * i)); f = 1 - rad / R; m = ss(f, 0, 0.06); tn = bands(f, [(-9, 0.55), (0.2, 0.8), (0.4, 1.0)], 0.03); tn, m = outline(tn, m, 1.4, 0.08); tone = tone * (1 - m) + tn * m; al = np.maximum(al, m)
        fr.append((tone, al))
    return finish(fr, (S, S))


# ---------------------------------------------------------------- 얼음: 수정이 쑥 솟았다가 깨져요
def poly(img, pts, val):
    cv2.fillPoly(img, [np.round(np.array(pts) * 16).astype(np.int32)], val, cv2.LINE_AA, 4)


def crystal(T, A, bx, by, ang, L, w, tilt=0.35):
    """육각 수정 한 개: 왼쪽 밝은 면, 오른쪽 어두운 면, 가운데 면"""
    ca, sa = math.cos(ang), math.sin(ang); P = lambda u, v: (bx + ca * u - sa * v, by + sa * u + ca * v)
    sh = L * 0.74
    out = [P(0, -w), P(sh, -w), P(L, -w * 0.05), P(sh * 0.94, w), P(0, w)]
    m = np.zeros_like(A); poly(m, out, 1.0)
    lum = np.zeros_like(A)
    poly(lum, out, 0.60); poly(lum, [P(0, -w), P(sh, -w), P(L, -w * 0.05), P(sh * 0.80, -w * 0.25), P(0, -w * 0.25)], 0.90)
    poly(lum, [P(0, w * 0.42), P(sh * 0.82, w * 0.42), P(L, -w * 0.05), P(sh * 0.94, w), P(0, w)], 0.40)
    poly(lum, [P(sh * 0.15, -w * 0.72), P(sh * 0.80, -w * 0.72), P(sh * 0.86, -w * 0.50), P(sh * 0.15, -w * 0.50)], 1.0)
    e = np.clip(cv2.dilate(m, np.ones((3, 3)), iterations=2 * SS) - m, 0, 1)
    T[:] = np.where(m > 0.02, lum * m + T * (1 - m), T); T[:] = np.where((e > 0.3) & (A > 0.2), 0.10, T); A[:] = np.maximum(A, m)


def fx_ice(n=14, S=256, seed=71):
    W = H = S * SS; r = rng(seed); fr = []
    cr = []
    for k, a in enumerate([-28, 24, -52, 50, -10, 8, -72, 70, 0]):
        ln = [0.46, 0.50, 0.36, 0.38, 0.62, 0.55, 0.24, 0.26, 0.74][k]; cr.append((math.radians(-90 + a), ln * (0.92 + 0.16 * r.random()), 0.040 + 0.030 * ln + 0.012 * r.random(), (a / 72) * 0.20, k))
    shards = [(math.radians(-175 + 170 * r.random()), 0.35 + 0.55 * r.random(), r.random() * 6.28, 0.022 + 0.034 * r.random(), r.random()) for _ in range(30)]
    for i in range(n):
        T = np.zeros((H, W), np.float32); A = np.zeros((H, W), np.float32)
        if i < 8:
            t = i / 4.0
            for a, L, w, ox, k in cr:
                g = np.clip(t * 1.35 - 0.05 * (8 - k), 0, 1); g = 1 + 0.12 * math.sin(math.pi * min(1, max(0, (t - 0.55) / 0.6))) if g >= 1 else ease_out(g, 2.4)
                if g > 0.03: crystal(T, A, (0.5 + ox) * W, 0.97 * H, a, L * W * g, w * W * (0.6 + 0.4 * min(1, g)))
            if 5 <= i: # 반짝임이 쓸고 지나가요
                x, y = grid(H, W); q = (x + y * 0.6) / W - (0.35 + 0.35 * (i - 5)); T = np.where((np.abs(q) < 0.05) & (A > 0.5) & (T > 0.3), 1.0, T)
        else:
            t = (i - 7) / (n - 8)
            for a, sp, rot, sz, u in shards:
                cx = 0.5 + math.cos(a) * (0.10 + sp * 0.62 * ease_out(t, 1.8)); cy = 0.72 + math.sin(a) * (0.10 + sp * 0.62 * ease_out(t, 1.8)) + 0.42 * t * t
                z = sz * (1 - 0.75 * t) * W; q = rot + t * 5 * (u - 0.5); pts = [(cx * W + math.cos(q + o) * z * k, cy * H + math.sin(q + o) * z * k) for o, k in ((0, 1.7), (1.9, 0.8), (3.3, 1.2), (4.7, 0.7))]
                m = np.zeros_like(A); poly(m, pts, 1.0); lum = np.zeros_like(A); poly(lum, pts, 0.58); poly(lum, [pts[0], pts[1], (cx * W, cy * H)], 0.95); poly(lum, [pts[2], pts[3], (cx * W, cy * H)], 0.40)
                T = np.where(m > 0.02, lum * m + T * (1 - m), T); A = np.maximum(A, m)
        T, A = outline(T, A, 1.7, 0.06); fr.append((T, A))
    return finish(fr, (S, S))


# ---------------------------------------------------------------- 바위: 땅에서 솟는 돌기둥과 튀는 돌
def fx_rock(n=13, S=(272, 224), seed=81):
    W, H = S[0] * SS, S[1] * SS; r = rng(seed); fr = []; col = []
    for k, (ox, a, L, w) in enumerate([(-0.30, -34, 0.40, 0.075), (0.31, 33, 0.42, 0.078), (-0.17, -17, 0.62, 0.085), (0.18, 16, 0.60, 0.082), (0.0, 0, 0.84, 0.095)]):
        n1 = [(r.random() - 0.5) * 0.35 for _ in range(6)]; col.append((ox, math.radians(-90 + a), L, w, n1, k))
    deb = [(math.radians(-165 + 150 * r.random()), 0.5 + 0.6 * r.random(), 0.016 + 0.026 * r.random(), r.random() * 6, r.random()) for _ in range(22)]
    ero = noise2(H, W, W * 0.10, seed + 5, 3)
    for i in range(n):
        T = np.zeros((H, W), np.float32); A = np.zeros((H, W), np.float32); t = i / (n - 1)
        for ox, a, L, w, jj, k in col:
            g = np.clip(i / 3.2 - 0.10 * (4 - k), 0, 1); g = ease_out(g, 2.6); sink = ss(np.float32(t), 0.58, 1.0) * 1.05; g = g * (1 - sink)
            if g < 0.04: continue
            ca, sa = math.cos(a), math.sin(a); bx, by = (0.5 + ox) * W, 0.97 * H; P = lambda u, v: (bx + ca * u * H * L * g - sa * v * W * w, by + sa * u * H * L * g + ca * v * W * w)
            o = [P(-0.05, -1.05), P(0.42, -0.86 + jj[0] * 0.4), P(0.80, -0.62 + jj[1] * 0.5), P(1.0, -0.10 + jj[2] * 0.3), P(0.90, 0.40 + jj[3] * 0.3), P(0.48, 0.90 + jj[4] * 0.4), P(-0.05, 1.05)]
            m = np.zeros_like(A); poly(m, o, 1.0); lum = np.zeros_like(A); poly(lum, o, 0.52); poly(lum, [o[0], o[1], o[2], o[3], P(0.72, -0.12), P(0.36, -0.22), P(-0.05, -0.30)], 0.80); poly(lum, [P(-0.05, 0.42), P(0.44, 0.40), P(0.78, 0.20), o[4], o[5], o[6]], 0.33)
            cv2.polylines(lum, [np.round(np.array([P(0.30, -0.9), P(0.34, -0.25), P(0.26, 0.35)]) * 16).astype(np.int32)], False, 0.22, 2 * SS, cv2.LINE_AA, 4); cv2.polylines(lum, [np.round(np.array([P(0.62, -0.1), P(0.56, 0.45), P(0.60, 0.8)]) * 16).astype(np.int32)], False, 0.18, 2 * SS, cv2.LINE_AA, 4)
            e = np.clip(cv2.dilate(m, np.ones((3, 3)), iterations=2 * SS) - m, 0, 1)
            T = np.where(m > 0.02, lum * m + T * (1 - m), T); T = np.where((e > 0.3) & (A > 0.2), 0.06, T); A = np.maximum(A, m)
        for a, sp, sz, q0, u in deb:
            tt = max(0, t * 1.35 - 0.06); cx = 0.5 + math.cos(a) * sp * tt * 0.72; cy = 0.86 + math.sin(a) * sp * tt * 1.35 + 1.25 * tt * tt
            if cy > 0.98 or tt <= 0: continue
            z = sz * W; q = q0 + t * 7 * (u - 0.5); pts = [(cx * W + math.cos(q + o) * z * k, cy * H + math.sin(q + o) * z * k) for o, k in ((0, 1.1), (1.1, 0.95), (2.3, 1.15), (3.5, 0.9), (4.8, 1.1))]
            m = np.zeros_like(A); poly(m, pts, 1.0); lum = np.zeros_like(A); poly(lum, pts, 0.48); poly(lum, [pts[0], pts[1], pts[2], (cx * W, cy * H)], 0.78); T = np.where(m > 0.02, lum * m + T * (1 - m), T); A = np.maximum(A, m)
        T, A = outline(T, A, 1.8, 0.04); fr.append((T, A))
    return finish(fr, S)


# ---------------------------------------------------------------- 충격파 고리(납작하게 눌러서 바닥에도 써요)
def fx_ring(n=9, S=224, seed=91):
    W = H = S * SS; x, y = grid(H, W); fr = []; dx, dy = x - W / 2, y - H / 2; rad = np.sqrt(dx * dx + dy * dy) / (W / 2); a = (np.arctan2(dy, dx) / (2 * math.pi)) % 1
    st = noise2(64, 1024, 40, seed, 3, tile_x=True)
    for i in range(n):
        t = i / (n - 1); R = 0.20 + 0.74 * ease_out(t, 2.2); th = 0.20 * (1 - t) ** 1.1 + 0.012
        s = st[np.clip((np.abs(rad - R) / 0.24 * 63), 0, 63).astype(int), np.clip(a * 1023, 0, 1023).astype(int)]
        f = 1 - np.where(rad > R, (rad - R) / (th * 0.28), (R - rad) / th) - s * (0.35 + 0.95 * t)
        al = ss(f, 0.0, 0.10) * (rad < 0.99); tone = bands(f, [(-9, 0.50), (0.25, 0.76), (0.5, 1.0)], 0.04); tone, al = outline(tone, al, 0.9, 0.18); fr.append((tone, al * (1 - 0.25 * t)))
    return finish(fr, (S, S))


# ---------------------------------------------------------------- 회오리(되풀이)
def fx_swirl(n=12, S=(208, 256), seed=101):
    W, H = S[0] * SS, S[1] * SS; x, y = grid(H, W); v = 1 - y / H; fr = []
    pat = noise2(256, 512, 46, seed, 2, tile_x=True); hw = (0.10 + 0.36 * np.clip(v, 0, 1) ** 1.15) * W; edge = noise2(H, W, W * 0.12, seed + 4, 3)
    for i in range(n):
        ph = i / n; cx = W * (0.5 + 0.045 * np.sin(v * 5.2 + ph * 2 * math.pi)); q = (x - cx) / hw; ins = np.abs(q) < 1
        phi = np.arcsin(np.clip(q, -1, 1)) / (2 * math.pi)  # 앞면 각도(바퀴)
        T = np.zeros((H, W), np.float32); A = np.zeros((H, W), np.float32)
        for back in (True, False):
            u = ((0.5 - phi) if back else phi) + v * 1.35 + ph
            p = pat[np.clip(v * 255, 0, 255).astype(int), np.clip((u % 1) * 511, 0, 511).astype(int)]
            f = (p - (0.58 if back else 0.50)) * 3.0 - 0.55 * np.abs(q) ** 6 - 3.4 * ss(v, 0.80, 0.985) - 2.6 * (1 - ss(v, 0.015, 0.11)) - (edge - 0.5) * 0.5
            al = ss(f, 0.0, 0.10) * ins; tone = bands(f, [(-9, 0.30 if back else 0.52), (0.28, 0.42 if back else 0.76), (0.62, 0.50 if back else 1.0)], 0.04)
            T = np.where(al > 0.02, tone * al + T * (1 - al), T); A = np.maximum(A, al)
        T, A = outline(T, A, 1.2, 0.14); fr.append((T, A))
    return finish(fr, S)


# ---------------------------------------------------------------- 빛줄기(가로로 이어 붙여요, 되풀이)
def fx_beam(n=8, S=(192, 112), seed=111):
    W, H = S[0] * SS, S[1] * SS; x, y = grid(H, W); v = np.abs(y / H * 2 - 1); fr = []
    a = noise2(H, W, W * 0.24, seed, 3, tile_x=True); b = noise2(H, W, W * 0.12, seed + 1, 2, tile_x=True)
    for i in range(n):
        sh = int(round(W * i / n)); p = np.roll(a, -sh, 1); q = np.roll(b, -(2 * sh) % W, 1)
        f = 0.80 - v * 1.02 - (p - 0.5) * 0.34 - (q - 0.5) * 0.24 * ss(v, 0.15, 0.6)
        al = ss(f, 0.0, 0.035); tone = bands(f, [(-9, 0.36), (0.13, 0.58), (0.29, 0.82), (0.44, 1.0)], 0.02); tone, al = outline(tone, al, 1.6, 0.10); fr.append((tone, al))
    return finish(fr, S)


# ---------------------------------------------------------------- 큰 파도(왼쪽으로 덮쳐요, 되풀이)
def bez(p0, p1, p2, p3, k=40):
    t = np.linspace(0, 1, k)[:, None]; p0, p1, p2, p3 = map(np.array, (p0, p1, p2, p3))
    return ((1 - t) ** 3) * p0 + 3 * ((1 - t) ** 2) * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3


def fx_wave(n=8, S=(384, 272), seed=121):
    W, H = S[0] * SS, S[1] * SS; r = rng(seed); fr = []; sc = np.array([W * 0.93, H * 0.90], np.float32); of = np.array([W * 0.035, H * 0.095], np.float32)
    foam = [(k / 27, r.random(), r.random(), r.random()) for k in range(28)]
    for i in range(n):
        ph = 2 * math.pi * i / n; wob = lambda a, b=0: a * math.sin(ph + b)
        back = bez((1.02, 0.98), (0.86, 0.80), (0.74 + wob(0.006), 0.26), (0.42, 0.10 + wob(0.012))); crest = bez((0.42, 0.10 + wob(0.012)), (0.27, 0.04), (0.10, 0.14 + wob(0.010, 1)), (0.085, 0.44 + wob(0.014, 1)))
        face = bez((0.085, 0.44 + wob(0.014, 1)), (0.17, 0.27), (0.36, 0.30), (0.33, 0.62)); foot = bez((0.33, 0.62), (0.30, 0.84), (0.16, 0.95), (0.0, 0.98))
        P = np.concatenate([back, crest, face, foot]) * sc + of; T = np.zeros((H, W), np.float32); A = np.zeros((H, W), np.float32); poly(A, P, 1.0); poly(T, P, 0.40)
        # 안쪽 물결무늬(뒤 → 앞으로 밝아져요)
        for k in range(6):
            q = (k + (i / n)) / 6; c = bez((1.02 - 0.62 * q, 0.99), (0.86 - 0.44 * q, 0.80), (0.74 - 0.34 * q, 0.30 + 0.12 * q), (0.42 - 0.20 * q, 0.14 + 0.13 * q)) * sc + of
            for j in range(len(c) - 1): cv2.line(T, tuple(int(z * 16) for z in c[j]), tuple(int(z * 16) for z in c[j + 1]), 0.62 if k % 2 else 0.78, int((3 + 9 * math.sin(math.pi * j / len(c))) * SS * 0.7), cv2.LINE_AA, 4)
        inner = np.concatenate([face, bez((0.33, 0.62), (0.45, 0.50), (0.42, 0.22), (0.24, 0.20)), bez((0.24, 0.20), (0.14, 0.20), (0.10, 0.30), (0.085, 0.44 + wob(0.014, 1)))]) * sc + of; poly(T, inner, 0.26)
        # 거품
        items = []
        for u, a, b, c in foam:
            path = np.concatenate([back[24:], crest]); p = path[min(len(path) - 1, int(u * (len(path) - 1)))]; rad = (0.030 + 0.026 * a) * (1 + 0.16 * math.sin(ph * (1 if b > 0.5 else 2) + 6 * c)); items.append(((p[0] + (a - 0.5) * 0.03) * sc[0] + of[0], (p[1] + (b - 0.35) * 0.06) * sc[1] + of[1], a * 20, rad * W * 0.93, 1))
        for k in range(13): items.append(((0.02 + 0.33 * k / 12 + 0.02 * math.sin(ph + k)) * sc[0] + of[0], (0.955 - 0.05 * abs(math.sin(k * 1.7 + ph))) * sc[1] + of[1], k % 3 * 9, (0.030 + 0.016 * ((k * 7) % 5) / 5) * W, 1))
        v, ht, al, top, who = spheres(H, W, items); ln = inner_lines(top, who, al, 0.9, 26); tn = bands(v, [(0, 0.62), (0.30, 0.86), (0.52, 1.0)], 0.03) * (1 - 0.25 * np.clip(ln, 0, 1))
        T = T * (1 - al) + tn * al; A = np.maximum(A, al); T, A = outline(T, A, 2.0, 0.05); fr.append((T, A))
    return finish(fr, S)


# ---------------------------------------------------------------- 먹구름(두 장: 보통, 속에서 번쩍)
def fx_cloud(n=2, S=(304, 168), seed=131):
    W, H = S[0] * SS, S[1] * SS; r = rng(seed); fr = []; items = []
    for k in range(9): u = (k + 0.5) / 9; items.append(((0.12 + 0.76 * u) * W, 0.66 * H, 0, 0.082 * W, 1))
    for k in range(30):
        u = r.random(); top = 0.60 - 0.34 * math.sin(math.pi * u) ** 0.8; items.append(((0.12 + 0.76 * u) * W, (top + (0.66 - top) * r.random() ** 1.6) * H, 14 + 50 * r.random(), (0.050 + 0.050 * r.random()) * W, 1))
    v, ht, al, top, who = spheres(H, W, items); ln = inner_lines(top, who, al, 1.0, 40); wx, wy = warp(H, W, W * 0.07, W * 0.026, seed); v, al, ln = (warp_img(q, wx, wy) for q in (v, al, ln))
    x, y = grid(H, W); low = ss(y / H, 0.45, 0.82)
    for i in range(n):
        val = v - 0.30 * low + (0.62 * np.exp(-(((x / W - 0.46) / 0.24) ** 2 + ((y / H - 0.66) / 0.30) ** 2)) if i else 0)
        tone = bands(val, [(-9, 0.16), (0.34, 0.30), (0.58, 0.46), (0.80, 0.66), (0.98, 0.95)], 0.02) * (1 - 0.35 * np.clip(ln, 0, 1)); fr.append(outline(tone, al, 1.8, 0.03))
    return finish(fr, S)


# ---------------------------------------------------------------- 보호막 방울
def fx_shield(n=10, S=224, seed=141):
    W = H = S * SS; x, y = grid(H, W); fr = []; ero = noise2(H, W, W * 0.13, seed, 3)
    for i in range(n):
        t = i / (n - 1); R = 0.445 * W * (0.62 + 0.38 * min(1.06, ease_out(t / 0.24, 2) * 1.06) - 0.022 * ss(np.float32(t), 0.24, 0.36)); dx, dy = (x - W / 2) / R, (y - H / 2) / R; rd = np.sqrt(dx * dx + dy * dy)
        ins = np.clip((1 - rd) * R + 0.5, 0, 1); fres = rd ** 5
        # 육각 무늬
        q = (dx * 2 / 3) * 5.2; rr = (-dx / 3 + math.sqrt(3) / 3 * dy) * 5.2; s = -q - rr; rq, rs, rt = np.round(q), np.round(rr), np.round(s); e = np.maximum(np.maximum(np.abs(q - rq), np.abs(rr - rs)), np.abs(s - rt)); hexl = ss(e, 0.40, 0.47) * ss(rd, 0.35, 0.95)
        f = fres * 1.05 + hexl * 0.34
        shine = np.exp(-(((dx + dy * 0.7) - (-1.6 + 3.4 * t)) / 0.16) ** 2) * 0.75
        hl = np.exp(-((rd - 0.80) / 0.055) ** 2) * ss(-(dx * 0.6 + dy * 0.8) / np.maximum(rd, 1e-3), 0.80, 0.93)
        val = np.clip(f + shine + hl, 0, 1.2); tone = bands(val, [(0, 0.52), (0.35, 0.72), (0.62, 0.9), (0.86, 1.0)], 0.05); al = ins * np.clip(0.16 + val * 0.95, 0, 1)
        if t > 0.62: al = al * ss(ero - ss(np.float32(t), 0.62, 1.05) * 1.1, 0, 0.12)
        fr.append((tone, al))
    return finish(fr, (S, S))


# ---------------------------------------------------------------- 숲의 분노: 덩굴이 솟아 휘감아요
def fx_root(n=13, S=(288, 272), seed=151):
    W, H = S[0] * SS, S[1] * SS; r = rng(seed); fr = []; vines = []
    for k, (ox, lean, L) in enumerate([(-0.33, -0.14, 0.50), (0.33, 0.15, 0.52), (-0.20, 0.12, 0.70), (0.21, -0.13, 0.72), (-0.07, -0.16, 0.86), (0.09, 0.15, 0.88)]):
        vines.append((ox, lean, L, 1 if lean > 0 else -1, 0.046 + 0.034 * L, r.random()))
    def path(ox, lean, L, curl, g):
        pts = []
        for q in np.linspace(0, 1, 46) * g:
            a = -math.pi / 2 + lean * 2.4 * q + curl * 3.4 * max(0, q - 0.62) ** 1.35 * 2.3; pts.append(a)
        x0, y0 = (0.5 + ox) * W, 0.99 * H; out = [(x0, y0)]; st = L * H * g / 46
        for a in pts: x0 += math.cos(a) * st; y0 += math.sin(a) * st; out.append((x0, y0))
        return out
    for i in range(n):
        t = i / (n - 1); T = np.zeros((H, W), np.float32); A = np.zeros((H, W), np.float32)
        for k, (ox, lean, L, curl, w, u) in enumerate(vines):
            g = ease_out(np.clip(i / 4.2 - 0.09 * k, 0, 1), 2.2) * (1 - ss(np.float32(t), 0.66, 1.0) * 0.98)
            if g < 0.05: continue
            sway = 0.05 * math.sin(i * 1.1 + k); P = path(ox, lean + sway, L, curl, g); N = len(P)
            m = np.zeros_like(A); lm = np.zeros_like(A)
            for j in range(N - 1):
                ww = w * W * (1 - 0.82 * (j / N) ** 1.2) * min(1, 0.4 + g); p, q = P[j], P[j + 1]; cv2.line(m, (int(p[0] * 16), int(p[1] * 16)), (int(q[0] * 16), int(q[1] * 16)), 1.0, max(2, int(ww)), cv2.LINE_AA, 4); cv2.line(lm, (int((p[0] - ww * 0.18) * 16), int((p[1] - ww * 0.1) * 16)), (int((q[0] - ww * 0.18) * 16), int((q[1] - ww * 0.1) * 16)), 1.0, max(1, int(ww * 0.34)), cv2.LINE_AA, 4)
            e = np.clip(cv2.dilate(m, np.ones((3, 3)), iterations=2 * SS) - m, 0, 1); body = 0.40 + 0.30 * np.clip(lm, 0, 1); T = np.where(m > 0.02, body * m + T * (1 - m), T); T = np.where((e > 0.3) & (A > 0.2), 0.05, T); A = np.maximum(A, m)
            for j in range(7, N - 4, 6):  # 잎
                sz = 0.060 * W * min(1, max(0, (g * N - j) / 9)) * (0.8 + 0.5 * ((j * 7 + k) % 5) / 5)
                if sz < 3: continue
                p, q = P[j], P[min(N - 1, j + 1)]; an = math.atan2(q[1] - p[1], q[0] - p[0]) + (1.0 if (j // 6) % 2 else -1.0); c, s_ = math.cos(an), math.sin(an); lf = [(p[0] + c * u_ * sz * 2 - s_ * v_ * sz, p[1] + s_ * u_ * sz * 2 + c * v_ * sz) for u_, v_ in ((0, 0), (0.3, 0.46), (0.65, 0.40), (1, 0), (0.65, -0.40), (0.3, -0.46))]
                m = np.zeros_like(A); poly(m, lf, 1.0); lum = np.zeros_like(A); poly(lum, lf, 0.62); poly(lum, [lf[0], lf[5], lf[4], lf[3]], 0.86); cv2.line(lum, (int(lf[0][0] * 16), int(lf[0][1] * 16)), (int(lf[3][0] * 16), int(lf[3][1] * 16)), 0.34, SS, cv2.LINE_AA, 4)
                e = np.clip(cv2.dilate(m, np.ones((3, 3)), iterations=SS + 1) - m, 0, 1); T = np.where((e > 0.3), np.where(A > 0.2, 0.06, T), T); T = np.where(m > 0.02, lum * m + T * (1 - m), T); A = np.maximum(A, m)
        T, A = outline(T, A, 1.7, 0.04); fr.append((T, A))
    return finish(fr, S)


RAMPS = {
    'fire': ['#5a1405', '#c2310a', '#f26a12', '#ffb52e', '#fff3b0', '#ffffff'],
    'water': ['#0b3a6b', '#1d74c9', '#3fa9f5', '#8fd8ff', '#dff6ff', '#ffffff'],
    'grass': ['#17421a', '#2f7d2a', '#63b93a', '#a9e35e', '#eaffb5', '#ffffff'],
    'electric': ['#6b3a00', '#e08a00', '#ffc91f', '#ffe96b', '#fffbd0', '#ffffff'],
    'ice': ['#1d3f7a', '#4a8fd6', '#86c9f7', '#c4ecff', '#f0fbff', '#ffffff'],
    'rock': ['#3b2a1a', '#7a5a3a', '#ab8a5e', '#d3b98c', '#f3e6c8', '#ffffff'],
    'star': ['#2b1158', '#5b2bb5', '#9257ef', '#c9a2ff', '#f3e3ff', '#ffffff'],
    'fight': ['#5a0d0d', '#c81e1e', '#f4511e', '#ffb703', '#fff1a8', '#ffffff'],
    'heal': ['#7a1f4d', '#d9488b', '#ff86b8', '#ffc0da', '#fff0f7', '#ffffff'],
    'steel': ['#1f2a3d', '#51658a', '#8aa1c4', '#c3d2ea', '#f1f6ff', '#ffffff'],
    'wind': ['#0d4a45', '#1f9a8d', '#4fd3bf', '#a6f3e2', '#e9fffa', '#ffffff'],
    'storm': ['#14122e', '#2c2a5c', '#4a4a8c', '#7f82c4', '#ffe96b', '#ffffff'],
    'dirt': ['#4a3a2c', '#8f7a62', '#b9a68c', '#ded0ba', '#f7f0e2', '#ffffff'],
}
# 어떤 이펙트를 어떤 색으로 구울지(src/lib/petFx.js 의 FX_FILES 와 같아야 해요)
COLORS = {
    'hit': 'fire water grass electric ice rock star fight heal steel wind', 'dust': 'dirt ice heal', 'ring': 'steel star wind rock fight heal', 'fire': 'fire', 'boom': 'fire star ice dirt heal', 'claw': 'fire steel',
    'splash': 'water', 'beam': 'water star heal fire', 'wave': 'water', 'swirl': 'water wind ice', 'slash': 'grass star fight', 'root': 'grass', 'spark': 'electric steel', 'zap': 'electric', 'cloud': 'storm',
    'ice': 'ice', 'rock': 'rock', 'shield': 'water star steel heal rock',
}


def ramp(name):
    c = np.array([[int(h[i:i + 2], 16) for i in (1, 3, 5)] for h in RAMPS[name]], float)
    return np.stack([np.interp(np.linspace(0, 1, 256), np.linspace(0, 1, len(c)), c[:, k]) for k in range(3)], 1)


if __name__ == '__main__':
    pick = sys.argv[1].split(',') if len(sys.argv) > 1 else list(COLORS)
    os.makedirs(OUT, exist_ok=True); total = 0
    for nm in pick:
        fr = globals()['fx_' + nm](); h, w = fr[0][0].shape
        for col in COLORS[nm].split():
            L = ramp(col); im = np.zeros((h, w * len(fr), 4), np.uint8)
            for i, (t, a) in enumerate(fr):
                g = np.clip(t * 255, 0, 255); lo = np.floor(g).astype(int); hi = np.minimum(255, lo + 1); k = (g - lo)[..., None]
                rgb = L[lo] * (1 - k) + L[hi] * k
                im[:, i * w:(i + 1) * w] = np.dstack([rgb, a * 255]).astype(np.uint8)
            p = os.path.join(OUT, f'{nm}-{col}.webp'); Image.fromarray(im, 'RGBA').save(p, 'WEBP', quality=84, alpha_quality=88, method=6, use_sharp_yuv=True); total += os.path.getsize(p)
        print(nm, len(fr), f'{w}x{h}', COLORS[nm], f'{os.path.getsize(p) // 1024}KB')
    print('모두', total // 1024, 'KB')
