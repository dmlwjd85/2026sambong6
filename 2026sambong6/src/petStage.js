/**
 * 탐험 전투 무대(캔버스).
 *
 * - 펫 그림 한 장을 잘게 나눠 부드럽게 휘어 그려요(관절과 동작표는 src/lib/petMotion.js).
 * - 이펙트는 구워 둔 여러 장짜리 그림(public/petfx)과 낱개 그림을 써요. 기술마다 어떤 이펙트가 터지는지는 src/petSkillFx.js 에 있어요.
 * - 무대 시계(time)로만 움직여요. 멈칫(hold)·느린 화면(slow)이 걸려도 숫자·체력이 그림과 어긋나지 않게, 전투 화면도 이 시계를 기다려요(wait).
 * - 기기가 느리면 해상도와 입자 수를 스스로 줄여요. 화면이 가려져도 시계는 계속 가요(퀴즈 마감에 늦지 않게).
 */
import { ART_BOX, CAST_CLIPS, ENTER_CLIP, FAINT_CLIP, GUARD_CLIPS, HURT_BIG_CLIP, HURT_CLIP, REST, SHINY_BOX, STAGE_CLIPS, WIN_CLIPS, attackClip, bossClip, fieldLayout, idlePose, mixIdle, petRig, posePins, samplePose, teamGap, teamPhaseMs, warpPoint, BOSS_AFTER_MS } from './lib/petMotion.js';
import { FX_BITS, FX_PROPS, FX_SCENES, FX_SHEETS, TYPE_BITS, TYPE_GLOW, fxNeeds } from './lib/petFx.js';
import { petFxUrl, petImageUrl, petSvg } from './lib/petArt.js';
import { SKILL_FX, defaultImpact } from './petSkillFx.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const TAU = Math.PI * 2;

/* ---------- 그림 불러오기 ---------- */

const images = new Map();
function loadImage(url, fallback = '') {
    if (!images.has(url)) {
        images.set(url, new Promise((resolve) => {
            const im = new Image();
            im.decoding = 'async';
            im.onload = () => { (im.decode ? im.decode().catch(() => {}) : Promise.resolve()).then(() => resolve(im)); };
            im.onerror = () => {
                if (!fallback) { resolve(null); return; }
                const f = new Image();
                f.onload = () => resolve(f);
                f.onerror = () => resolve(null);
                f.src = fallback;
            };
            im.src = url;
        }));
    }
    return images.get(url);
}
const svgUrl = (o) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(petSvg(o).replace('<svg ', '<svg width="512" height="512" '))}`;
const artOf = (species, stage, shiny) => loadImage(petImageUrl(species, stage, shiny), svgUrl({ species, stage, shiny }));

/** 방에 모여 있을 때 미리 내려받아요(전투가 시작되면 바로 보이게). */
const sheetsFor = (members, b, bossType) => [...new Set([...fxNeeds([...members.map((m) => m.species), b.species]), ...[bossType, ...members.map((m) => m.type)].filter((t) => TYPE_GLOW[t]).map((t) => `hit-${t}`)])];
export function preloadStage(members, boss) {
    const b = bossOfArt(boss.art);
    members.forEach((m) => { artOf(m.species, m.stage, !!m.shiny && m.normalLook !== true); });
    artOf(b.species, b.stage, b.shiny);
    ['bits', 'props', ...(FX_SCENES[boss.type] ? [`bg-${boss.type}`] : []), ...sheetsFor(members, b, boss.type)].forEach((n) => loadImage(petFxUrl(n)));
}
/** 보스 그림 이름(종_단계_s)을 풀어요. */
export function bossOfArt(art) {
    const [sp, st, sh] = String(art || 'sproutdeer_1').split('_');
    return { species: sp, stage: Number(st) || 1, shiny: sh === 's' };
}

/** 지난 전투에서 맞춰 둔 그림 품질(느린 기기는 다음 전투도 가볍게 시작해요) */
let lastQuality = 0;
/** 이펙트 하나가 잘못돼도 전투(와 보상)가 멈추지 않게 감싸요. */
let warned = 0;
const safely = (fn, ...args) => { try { return fn(...args); } catch (e) { if (warned < 5) { warned += 1; console.warn('petStage', e); } return undefined; } };

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
/**
 * 색다른 펫 그림에서 빛 테두리를 떼어 내요. 반투명한 빛은 휘는 칸이 겹친 자리가 격자로 비쳐 보여서, 통째로 따로 그려요.
 * 몸 안쪽 자리도 빛 색으로 채워 둬서, 팔을 뻗어 자리가 비어도 구멍이 나지 않아요.
 */
function splitAura(base, res) {
    const g = base.getContext('2d');
    const im = g.getImageData(0, 0, res, res);
    const body = im.data;
    const glow = new Uint8ClampedArray(body);
    let r = 0; let gr = 0; let b = 0; let n = 0;
    for (let i = 0; i < body.length; i += 4) if (body[i + 3] > 14 && body[i + 3] < 90) { r += body[i]; gr += body[i + 1]; b += body[i + 2]; n += 1; }
    if (!n) return null;
    r /= n; gr /= n; b /= n;
    for (let i = 0; i < body.length; i += 4) {
        const a = body[i + 3];
        const k = a >= 250 ? 1 : a <= 234 ? 0 : (a - 234) / 16;
        if (k > 0) { glow[i] = lerp(glow[i], r, k); glow[i + 1] = lerp(glow[i + 1], gr, k); glow[i + 2] = lerp(glow[i + 2], b, k); glow[i + 3] = lerp(a, 120, k); }
        body[i + 3] = a * k;
    }
    g.putImageData(im, 0, 0);
    const full = canvasOf(res, res);
    full.getContext('2d').putImageData(new ImageData(glow, res, res), 0, 0);
    const aura = canvasOf(res / 2, res / 2);
    const c = aura.getContext('2d');
    c.imageSmoothingQuality = 'high';
    c.drawImage(full, 0, 0, aura.width, aura.height);
    return aura;
}
/** 그림 한 장을 무대에 쓸 크기로 줄이고, 하얀 번쩍임용 그림과 빈 칸 표를 만들어요. */
function makeSprite(img, px, shiny = false) {
    const res = clamp(Math.ceil(px), 96, 512);
    const base = canvasOf(res, res);
    const g = base.getContext('2d', shiny ? { willReadFrequently: true } : undefined);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    if (img) g.drawImage(img, 0, 0, res, res);
    let aura = null;
    if (shiny && img) { try { aura = splitAura(base, res); } catch (_) { /* 픽셀을 못 읽으면 그대로 그려요 */ } }
    const white = canvasOf(res, res);
    const w = white.getContext('2d');
    w.drawImage(base, 0, 0);
    w.globalCompositeOperation = 'source-in';
    w.fillStyle = '#fff';
    w.fillRect(0, 0, res, res);
    let alpha = null;
    try {
        // 살짝 걸친 칸도 놓치지 않게, 절반씩 줄여 가며 봐요.
        let from = base;
        for (let side = 256; side >= 128; side /= 2) { const c = canvasOf(side, side); const s = c.getContext('2d', side === 128 ? { willReadFrequently: true } : undefined); s.drawImage(from, 0, 0, side, side); from = c; }
        alpha = from.getContext('2d').getImageData(0, 0, 128, 128).data;
    } catch (_) { /* 읽을 수 없으면 모든 칸을 그려요 */ }
    const grids = {};
    const filled = (n) => {
        if (!grids[n]) {
            const out = new Uint8Array(n * n).fill(alpha ? 0 : 1);
            const at = (v) => clamp(Math.floor((v * n) / 128), 0, n - 1);
            if (alpha) for (let y = 0; y < 128; y += 1) for (let x = 0; x < 128; x += 1) if (alpha[(y * 128 + x) * 4 + 3] > 2) for (let v = -1; v <= 1; v += 1) for (let u = -1; u <= 1; u += 1) out[at(y + v) * n + at(x + u)] = 1;
            grids[n] = out;
        }
        return grids[n];
    };
    let gray = null;
    return {
        res, base, white, filled, img, aura,
        gray() {
            if (!gray) {
                gray = canvasOf(res, res);
                const c = gray.getContext('2d');
                c.drawImage(base, 0, 0);
                c.globalCompositeOperation = 'source-atop';
                c.fillStyle = 'rgba(71, 85, 105, 0.62)';
                c.fillRect(0, 0, res, res);
            }
            return gray;
        },
    };
}

/* ---------- 무대 ---------- */

/**
 * @param {{ root: HTMLElement, field: HTMLElement, members: object[], boss: object, mine: (m: object) => boolean, manual?: boolean, calm?: boolean }} o
 *   root 전투 화면(캔버스가 이 위를 덮어요), field 보스와 펫이 설 자리, backdrop 배경 그림(카메라를 따라 조금 움직여요), calm 흔들림·번쩍임 줄이기, layoutOf 자리 배치(기본은 fieldLayout)
 *   crowd 여럿이 보스를 둘러싸고 한꺼번에 싸우는 무대(다 같이 보스전). 자리를 옮길 때 걸어가고, 체력 막대·말풍선이 있어요. onStep(dt, time) 은 매 순간 불려요.
 */
export function createPetStage({ root, field, members, boss, mine = () => false, manual = false, calm = false, backdrop = null, layoutOf = fieldLayout, crowd = false, onStep = null }) {
    const canvas = document.createElement('canvas');
    canvas.className = 'raid-fx-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    let ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('캔버스를 쓸 수 없는 기기예요.');
    root.appendChild(canvas);
    let scratch = null;
    let sctx = null;
    const font = getComputedStyle(root).fontFamily || 'sans-serif';
    let W = 1;
    let H = 1;
    let dpr = 1;
    let quality = lastQuality; // 0 좋음 · 1 보통 · 2 가볍게
    let bits = null;
    let props = null;
    const sheets = {};
    // zoom 지금 배율 → tz 갈 배율, tx·ty 확대 중심, pan 중심을 화면 가운데로 끌어오는 정도
    const cam = { zoom: 1, tz: 1, tx: 0, ty: 0, pan: 0, tpan: 0, shake: 0, shakeMs: 1 };
    const view = { s: 1, ox: 0, oy: 0 };
    let alive = true;
    let time = 0;
    let slowK = 1;
    let slowLeft = 0;
    let skipping = false;
    let flashAt = -1e4;
    let timers = [];
    const fxUnder = [];
    const fxBack = [];
    const fxFront = [];
    let parts = [];
    let ghosts = [];
    const over = { dim: 0, dimTo: 0, flash: null, cut: null };

    const bossInfo = bossOfArt(boss.art);
    const makeEnt = (id, kind, species, stageNo, shiny, type, o = {}) => {
        const rigOf = petRig(species, stageNo);
        return {
            id, kind, species, stageNo, shiny, type, rig: rigOf, fly: !!rigOf.fly, box: shiny ? SHINY_BOX : ART_BOX, sprite: null, glow: TYPE_GLOW[type] || '#fff',
            home: { x: 0, y: 0, s: 100 }, strike: { x: 0, y: 0, s: 100 }, face: 1, clip: null, clipT: 0, iFx: 0, iHit: 0, hold: 0, on: null, ctx: null, done: null,
            pose: { ...REST }, idle: { ...REST }, pins: [], idleK: 1, phase: Math.random() * 9, rate: 1, sx: 0, sy: 0, vx: 0, vy: 0, sq: 0, vsq: 0, rot: 0, vrot: 0, jz: 0, vz: 0, white: 0, whiteAt: -1e4, red: 0, aura: 0,
            no: 0, still: null, rest: null, restCtx: null, faint: false, hidden: false, win: false, label: null, tag: null, mine: false, m: null,
            goal: null, fk: 1, bob: 0, hop: 0, lean: 0, walk: 0, hp: 1, hpShow: 1, mark: null, say: null, aim: null, look: 0, ...o,
        };
    };
    const bossEnt = makeEnt('boss', 'boss', bossInfo.species, bossInfo.stage, bossInfo.shiny, boss.type);
    const petEnt = (m) => makeEnt(m.id, 'pet', m.species, m.stage, !!m.shiny && m.normalLook !== true, m.type, { mine: mine(m), m, name: m.name, extra: !!m.owner });
    const pets = members.map(petEnt);
    pets.forEach((e, i) => { e.no = i + 1; });
    const byId = Object.fromEntries(pets.map((e) => [e.id, e]));

    /* ----- 크기와 자리 ----- */
    const lookAt = (e) => { const t = (e.aim || bossEnt).home; return e.home.x < t.x - t.s * 0.12 ? -1 : 1; };
    const layout = (snap = false) => {
        const r = root.getBoundingClientRect();
        const f = field.getBoundingClientRect();
        W = Math.max(1, r.width);
        H = Math.max(1, r.height);
        const cap = [1.5, 1, 0.75][quality];
        dpr = Math.min(window.devicePixelRatio || 1, cap, Math.sqrt(2600000 / (W * H)));
        const cw = Math.round(W * dpr);
        const ch = Math.round(H * dpr);
        if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
        const left = f.left - r.left;
        const top = f.top - r.top;
        const front = pets.map((e, i) => (e.mine && !e.extra ? i : -1)).filter((i) => i >= 0).concat(pets.map((e, i) => (e.mine && e.extra ? i : -1)).filter((i) => i >= 0));
        const L = layoutOf({ w: Math.max(160, f.width), h: Math.max(120, f.height), n: pets.length, front, pets });
        Object.assign(bossEnt.home, { x: left + L.boss.x, y: top + L.boss.y, s: L.boss.s });
        // 보스 그림은 뒤집어서 우리 팀(오른쪽)을 봐요.
        if (!crowd) bossEnt.face = -1;
        S.side = L.side;
        pets.forEach((e, i) => {
            const p = L.pets[i] || L.pets[L.pets.length - 1];
            const spot = { x: left + p.x, y: top + p.y, s: p.s };
            if (crowd && e.goal && !snap) { e.goal = spot; return; }
            e.goal = crowd ? spot : null;
            Object.assign(e.home, spot);
            e.face = lookAt(e);
            e.fk = e.face;
            strikeSpot(e, i);
        });
        S.field = { x: left, y: top, w: f.width, h: f.height };
    };
    /** 보스에게 달려들 자리: 보스 앞쪽에 부챗살처럼 나눠 서요. */
    function strikeSpot(e, i) {
        const b = (e.aim || bossEnt).home;
        const k = ((i * 0.618) % 1) - 0.5;
        if (crowd) {
            // 둘러싼 자리에서 곧장 달려들어요: 옆이면 옆구리, 앞이면 앞발 쪽
            const an = Math.atan2((e.home.y - b.y + b.s * 0.08) / 0.62, e.home.x - b.x);
            const big = e.aim ? e.home.s : Math.max(e.home.s * 1.04, Math.min(b.s * 0.5, e.home.s * 1.26));
            const side = Math.cos(an);
            Object.assign(e.strike, { x: b.x + side * b.s * (e.aim ? 0.62 : 0.37) + (1 - Math.abs(side)) * e.face * b.s * 0.2 + k * b.s * 0.07, y: b.y + Math.max(-0.35, Math.sin(an)) * b.s * 0.16 + b.s * 0.02, s: big });
            return;
        }
        const s = Math.max(e.home.s * 1.12, Math.min(b.s * 0.46, e.home.s * 1.45));
        const far = Math.max(0, s - b.s * 0.5) * 0.42; // 펫이 크면 그만큼 떨어져서
        if (S.side) Object.assign(e.strike, { x: b.x + b.s * (0.40 + 0.05 * k) + far, y: b.y + b.s * (0.015 + 0.05 * k), s });
        else Object.assign(e.strike, { x: b.x + e.face * (b.s * (0.36 + 0.10 * k) + far), y: b.y + b.s * (0.05 + 0.05 * k), s });
    }

    /* ----- 몸의 한 점 → 화면 자리 ----- */
    const M = new Float64Array(6);
    const tmp = [0, 0];
    /** 펫 칸(발끝이 0,0 이고 키가 1)을 무대로 옮기는 행렬 */
    function matrix(e, P, out) {
        const p = P.p;
        const gx = lerp(e.home.x, e.strike.x, p);
        const gy = lerp(e.home.y, e.strike.y, p);
        const size = lerp(e.home.s, e.strike.s, clamp(p, 0, 1.1)) * P.s;
        const f = e.face;
        const fallX = e.sx * size;
        const X = gx - f * P.fx * size + fallX;
        // 높이 뛰어도 화면 위로 사라지지 않게, 천장 가까이에서는 덜 올라가요.
        const room = Math.max(0.14, (gy - S.field.y * 0.35) / size - 0.98) * 0.86;
        const Y = gy - ((P.z > room ? room + (P.z - room) * 0.2 : P.z) + e.jz + e.bob) * size;
        const q = clamp(P.q + e.sq, -0.45, 0.55);
        // 바깥 → 안: 옮기기 · 크기 · 뒤집기/팽이 · 구르기 · 기울기 · 납작
        const tw = Math.cos(TAU * P.tw);
        const turn = crowd ? (Math.abs(e.fk) < 0.08 ? 0.08 * f : e.fk) : f;
        let a = size * turn * (Math.abs(tw) < 0.06 ? 0.06 * Math.sign(tw || 1) : tw);
        let b = 0;
        let c = 0;
        let d = size;
        let tx = X;
        let ty = Y;
        const mul = (a2, b2, c2, d2, x2, y2) => { const na = a * a2 + c * b2; const nb = b * a2 + d * b2; const nc = a * c2 + c * d2; const nd = b * c2 + d * d2; tx += a * x2 + c * y2; ty += b * x2 + d * y2; a = na; b = nb; c = nc; d = nd; };
        if (P.sp) { const an = -P.sp * TAU; const co = Math.cos(an); const si = Math.sin(an); const cy = -0.42; mul(co, si, -si, co, si * cy, cy - co * cy); }
        const lean = P.r + e.rot + e.lean;
        if (lean) { const an = (-lean * Math.PI) / 180; const co = Math.cos(an); const si = Math.sin(an); const px = Number.isNaN(P.pv) ? 0 : (P.pv - e.rig.foot[0]) / 100; mul(co, si, -si, co, px - co * px, -si * px); }
        mul(1 + q * 0.7, 0, 0, 1 - q, 0, 0);
        out[0] = a; out[1] = b; out[2] = c; out[3] = d; out[4] = tx; out[5] = ty;
        out.ground = gy;
        out.groundX = X;
        out.size = size;
        return out;
    }
    const entPoint = (e, u, v) => {
        matrix(e, e.pose, M);
        warpPoint(e.pins, e.pose.bend, e.rig.foot, u, v, tmp);
        const x = (tmp[0] - e.rig.foot[0]) / 100;
        const y = (tmp[1] - e.rig.foot[1]) / 100;
        return { x: M[0] * x + M[2] * y + M[4], y: M[1] * x + M[3] * y + M[5], s: M.size };
    };

    /* ----- 그리기 ----- */
    const setT = (a, b, c, d, x, y) => ctx.setTransform(a * view.s, b * view.s, c * view.s, d * view.s, x * view.s + view.ox, y * view.s + view.oy);
    const GX = new Float64Array(196 + 36);
    const GY = new Float64Array(196 + 36);
    const QUADS = new Float64Array(9 * 1800);
    function drawBody(e, P, alpha, { white = 0, tint = null } = {}) {
        const sp = e.sprite;
        if (!sp || alpha <= 0.01) return;
        matrix(e, P, M);
        const box = e.box;
        const fx = e.rig.foot[0];
        const fy = e.rig.foot[1];
        posePins(e.rig, P, e.pins);
        const src = tint || sp.base;
        const wh = clamp(white, 0, 1);
        const bx = (box.x - fx) / 100; const by = (box.y - fy) / 100; const bw = box.w / 100; const bh = box.h / 100;
        if (sp.aura && !tint) { setT(M[0], M[1], M[2], M[3], M[4], M[5]); ctx.globalAlpha = alpha * (0.88 + 0.12 * Math.sin(time / 260 + e.phase)); ctx.drawImage(sp.aura, bx, by, bw, bh); }
        if (!e.pins.length && Math.abs(P.bend) < 0.004) {
            setT(M[0], M[1], M[2], M[3], M[4], M[5]);
            ctx.globalAlpha = alpha;
            ctx.drawImage(src, bx, by, bw, bh);
            if (wh > 0.02) { ctx.globalAlpha = alpha * wh; ctx.drawImage(sp.white, bx, by, bw, bh); }
            return;
        }
        const px = M.size * view.s;
        const n = quality === 2 ? 6 : px < 95 ? 7 : px < 170 ? 9 : px < 300 ? 11 : 13;
        const cell = sp.filled(n);
        const m = n + 1;
        const spot = (u, v, k) => {
            warpPoint(e.pins, P.bend, e.rig.foot, box.x + box.w * u, box.y + box.h * v, tmp);
            const x = (tmp[0] - fx) / 100;
            const y = (tmp[1] - fy) / 100;
            GX[k] = M[0] * x + M[2] * y + M[4];
            GY[k] = M[1] * x + M[3] * y + M[5];
        };
        for (let j = 0; j < m; j += 1) for (let i = 0; i < m; i += 1) spot(i / n, j / n, j * m + i);
        // 칸마다 평행사변형으로 그려요. 관절에서 많이 휘는 칸은 이웃과 어긋나니 더 잘게 나눠요.
        let q = 0;
        const quad = (su, sv, w, k0, k1, k2, k3) => {
            if (q + 10 > QUADS.length) return;
            const ax = (GX[k1] - GX[k0] + GX[k3] - GX[k2]) / 2; const ay = (GY[k1] - GY[k0] + GY[k3] - GY[k2]) / 2;
            const cx = (GX[k2] - GX[k0] + GX[k3] - GX[k1]) / 2; const cy = (GY[k2] - GY[k0] + GY[k3] - GY[k1]) / 2;
            const mx = (GX[k0] + GX[k1] + GX[k2] + GX[k3]) / 4; const my = (GY[k0] + GY[k1] + GY[k2] + GY[k3]) / 4;
            QUADS[q] = su; QUADS[q + 1] = sv; QUADS[q + 2] = w; QUADS[q + 3] = ax; QUADS[q + 4] = ay; QUADS[q + 5] = cx; QUADS[q + 6] = cy; QUADS[q + 7] = mx - (ax + cx) / 2; QUADS[q + 8] = my - (ay + cy) / 2;
            q += 9;
        };
        const fine = m * m;
        const tol = (quality ? 1.1 : px < 130 ? 0.7 : 0.45) / view.s;
        for (let j = 0; j < n; j += 1) {
            for (let i = 0; i < n; i += 1) {
                if (!cell[j * n + i]) continue;
                const k = j * m + i;
                const off = Math.max(Math.abs(GX[k] + GX[k + m + 1] - GX[k + 1] - GX[k + m]), Math.abs(GY[k] + GY[k + m + 1] - GY[k + 1] - GY[k + m])) / 4;
                const cut = off <= tol ? 1 : Math.min(quality ? 2 : 5, Math.ceil(Math.sqrt(off / tol) + 0.3));
                if (cut === 1) { quad(i / n, j / n, 1 / n, k, k + 1, k + m, k + m + 1); continue; }
                const c = cut + 1;
                for (let y = 0; y < c; y += 1) for (let x = 0; x < c; x += 1) spot((i + x / cut) / n, (j + y / cut) / n, fine + y * c + x);
                for (let y = 0; y < cut; y += 1) for (let x = 0; x < cut; x += 1) { const f = fine + y * c + x; quad((i + x / cut) / n, (j + y / cut) / n, 1 / (n * cut), f, f + 1, f + c, f + c + 1); }
            }
        }
        const res = sp.res;
        const main = ctx;
        for (let pass = 0; pass < (wh > 0.02 ? 2 : 1); pass += 1) {
            const a = pass ? alpha * wh : alpha;
            const im = pass ? sp.white : src;
            // 비치게 그릴 때는 칸이 겹친 자리가 줄무늬로 보여요. 따로 그린 다음 통째로 겹쳐요.
            const soft = a < 0.97;
            let bx0 = 0; let by0 = 0; let sw = 0; let sh = 0;
            if (soft) {
                let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
                for (let k = 0; k < m * m; k += 1) { if (GX[k] < x0) x0 = GX[k]; if (GX[k] > x1) x1 = GX[k]; if (GY[k] < y0) y0 = GY[k]; if (GY[k] > y1) y1 = GY[k]; }
                bx0 = Math.floor(clamp(x0 * view.s + view.ox - 2, 0, canvas.width)); by0 = Math.floor(clamp(y0 * view.s + view.oy - 2, 0, canvas.height));
                sw = Math.ceil(clamp(x1 * view.s + view.ox + 2, 0, canvas.width)) - bx0; sh = Math.ceil(clamp(y1 * view.s + view.oy + 2, 0, canvas.height)) - by0;
                if (sw < 1 || sh < 1) continue;
                if (!scratch) { scratch = canvasOf(sw, sh); sctx = scratch.getContext('2d'); }
                if (scratch.width < sw || scratch.height < sh) { scratch.width = Math.max(scratch.width, sw); scratch.height = Math.max(scratch.height, sh); }
                sctx.setTransform(1, 0, 0, 1, 0, 0);
                sctx.clearRect(0, 0, sw + 2, sh + 2);
                ctx = sctx;
                view.ox -= bx0; view.oy -= by0;
            }
            ctx.globalAlpha = 1;
            for (let k = 0; k < q; k += 9) {
                const su = QUADS[k] * res; const sv = QUADS[k + 1] * res; const w = QUADS[k + 2] * res;
                setT(QUADS[k + 3], QUADS[k + 4], QUADS[k + 5], QUADS[k + 6], QUADS[k + 7], QUADS[k + 8]);
                // 틈이 보이지 않게 옆 칸과 0.75px 씩 겹쳐요.
                const l = su > 0.5 ? 0.75 : 0; const t = sv > 0.5 ? 0.75 : 0; const r = su + w < res - 0.5 ? 0.75 : 0; const b = sv + w < res - 0.5 ? 0.75 : 0;
                ctx.drawImage(im, su - l, sv - t, w + l + r, w + t + b, -l / w, -t / w, 1 + (l + r) / w, 1 + (t + b) / w);
            }
            if (soft) {
                ctx = main;
                view.ox += bx0; view.oy += by0;
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.globalAlpha = a;
                ctx.drawImage(scratch, 0, 0, sw, sh, bx0, by0, sw, sh);
            }
        }
    }

    /** 느린 기기: 가만히 쉬는 펫은 몇 장에 한 번만 휘어 그리고, 그 사이에는 그려 둔 그림을 붙여요. */
    let tickNo = 0;
    function drawResting(e, draw) {
        const still = quality > 0 && !e.clip && !cam.tpan && e.white < 0.05 && e.jz <= 0 && Math.abs(e.sx) + Math.abs(e.sq) + Math.abs(e.rot) * 0.02 < 0.02 && cam.zoom < 1.01;
        if (!still || !e.sprite) { e.still = null; draw(); return; }
        const every = quality === 2 ? 6 : 3;
        const half = Math.ceil(e.home.s * dpr * (e.box === SHINY_BOX ? 0.82 : 0.78));
        if (!e.still || e.still.s !== half || (tickNo + e.no) % every === 0) {
            if (!e.rest || e.rest.width !== half * 2) { e.rest = canvasOf(half * 2, half * 2); e.restCtx = e.rest.getContext('2d'); }
            const keep = [ctx, view.s, view.ox, view.oy];
            ctx = e.restCtx;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, half * 2, half * 2);
            view.s = dpr; view.ox = half - e.home.x * dpr; view.oy = half * 1.32 - e.home.y * dpr;
            draw();
            [ctx, view.s, view.ox, view.oy] = keep;
            e.still = { s: half };
        }
        ctx.setTransform(view.s / dpr, 0, 0, view.s / dpr, e.home.x * view.s + view.ox - half * (view.s / dpr), e.home.y * view.s + view.oy - half * 1.32 * (view.s / dpr));
        ctx.globalAlpha = 1;
        ctx.drawImage(e.rest, 0, 0);
    }

    const glows = {};
    /** 색 있는 둥근 빛 */
    const glowOf = (color) => {
        if (!glows[color]) {
            const c = canvasOf(96, 96);
            const g = c.getContext('2d');
            const r = g.createRadialGradient(48, 48, 0, 48, 48, 48);
            r.addColorStop(0, `${color}ff`); r.addColorStop(0.3, `${color}a0`); r.addColorStop(0.65, `${color}38`); r.addColorStop(1, `${color}00`);
            g.fillStyle = r;
            g.fillRect(0, 0, 96, 96);
            glows[color] = c;
        }
        return glows[color];
    };
    const drawGlow = (color, x, y, r, alpha) => {
        if (alpha <= 0.01) return;
        setT(1, 0, 0, 1, x, y);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.drawImage(glowOf(color), -r, -r, r * 2, r * 2);
        ctx.globalCompositeOperation = 'source-over';
    };
    const bitIndex = Object.fromEntries(FX_BITS.map((n, i) => [n, i]));
    const propIndex = Object.fromEntries(FX_PROPS.map((n, i) => [n, i]));
    /** 낱개 그림(또는 큰 소품) 그리기. size 는 화면 크기(px) */
    const drawBit = (name, x, y, size, rot = 0, alpha = 1, { flip = 1, sy = 1, add = false } = {}) => {
        const big = name in propIndex;
        const im = big ? props : bits;
        if (!im || alpha <= 0.01 || size < 0.5) return;
        const co = Math.cos(rot) * size; const si = Math.sin(rot) * size;
        setT(co * flip, si * flip, -si * sy, co * sy, x, y);
        ctx.globalAlpha = Math.min(1, alpha);
        if (add) ctx.globalCompositeOperation = 'lighter';
        if (big) ctx.drawImage(im, propIndex[name] * 256, 0, 256, 256, -0.5, -0.5, 1, 1);
        else { const i = bitIndex[name] || 0; ctx.drawImage(im, (i % 8) * 128, Math.floor(i / 8) * 128, 128, 128, -0.5, -0.5, 1, 1); }
        if (add) ctx.globalCompositeOperation = 'source-over';
    };
    const drawSheet = (file, frame, x, y, w, { rot = 0, flip = 1, sy = 1, alpha = 1, add = false } = {}) => {
        const im = sheets[file];
        if (!im || alpha <= 0.01) return;
        const m = FX_SHEETS[file.split('-')[0]];
        const h = (w * m.h) / m.w;
        const co = Math.cos(rot); const si = Math.sin(rot);
        setT(co * flip, si * flip, -si * sy, co * sy, x, y);
        ctx.globalAlpha = Math.min(1, alpha);
        if (add) ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(im, clamp(frame, 0, m.n - 1) * m.w, 0, m.w, m.h, -m.ax * w, -m.ay * h, w, h);
        if (add) ctx.globalCompositeOperation = 'source-over';
    };

    /* ----- 이름표 ----- */
    const textCanvas = (text, { size = 11, color = '#fff', bg = 'rgba(2,6,23,0.72)', border = '', weight = 800, padX = 6, padY = 2 } = {}) => {
        const k = Math.min(2, (window.devicePixelRatio || 1) * 1.25);
        const c = canvasOf(8, 8);
        const g = c.getContext('2d');
        const f = `${weight} ${size}px ${font}`;
        g.font = f;
        const w = Math.ceil(g.measureText(text).width) + padX * 2;
        const h = Math.ceil(size * 1.35) + padY * 2;
        c.width = Math.ceil(w * k); c.height = Math.ceil(h * k);
        g.scale(k, k);
        if (bg) { const r = h / 2; g.beginPath(); g.moveTo(r, 0.5); g.arcTo(w - 0.5, 0.5, w - 0.5, h - 0.5, r); g.arcTo(w - 0.5, h - 0.5, 0.5, h - 0.5, r); g.arcTo(0.5, h - 0.5, 0.5, 0.5, r); g.arcTo(0.5, 0.5, w - 0.5, 0.5, r); g.closePath(); g.fillStyle = bg; g.fill(); if (border) { g.strokeStyle = border; g.lineWidth = 1.2; g.stroke(); } }
        g.font = f;
        g.textBaseline = 'middle';
        g.textAlign = 'center';
        g.lineJoin = 'round';
        if (!bg) { g.strokeStyle = 'rgba(2,6,23,0.92)'; g.lineWidth = Math.max(2.4, size * 0.24); g.strokeText(text, w / 2, h / 2 + 0.5); }
        g.fillStyle = color;
        g.fillText(text, w / 2, h / 2 + 0.5);
        return { c, w, h };
    };
    const refreshLabel = (e) => {
        const s = clamp(e.home.s * 0.115, 9.5, 20);
        e.label = { name: textCanvas(`${e.roleIcon || ''}${e.extra ? '＋' : ''}${e.name}`, { size: s, color: e.mine ? '#fde68a' : '#f1f5f9', bg: '' }), dmg: e.dmgText ? textCanvas(e.dmgText, { size: s, color: '#fde047', bg: '', weight: 900 }) : null, s: e.home.s };
    };

    /* ----- 이펙트 도구(기술 이펙트가 불러 써요) ----- */
    const listOf = (layer) => (layer === 'under' ? fxUnder : layer === 'back' ? fxBack : fxFront);
    const S = {
        side: true, field: { x: 0, y: 0, w: 1, h: 1 }, boss: bossEnt, pets, rand, pick, lerp, clamp, calm,
        get q() { return quality; },
        get W() { return W; },
        get H() { return H; },
        at(ms, fn) { if (skipping) return; timers.push({ at: time + ms, fn }); },
        /** 여러 장짜리 그림을 한 번(또는 dur 동안 되풀이) 보여 줘요. w 는 화면 너비(px) */
        sheet(file, x, y, { w = 120, rot = 0, flip = 1, sy = 1, alpha = 1, layer = 'front', delay = 0, rate = 1, dur = 0, follow = null, add = false, grow = 0, fade = 0.25, hold = 0 } = {}) {
            const m = FX_SHEETS[file.split('-')[0]];
            const len = dur || (m.n / m.fps) * 1000 / rate + hold;
            listOf(layer).push({ t: -delay, len, draw(t) { const p = follow ? follow() : null; const k = t / len; const f = m.loop ? Math.floor((t / 1000) * m.fps * rate) % m.n : Math.min(m.n - 1, Math.floor((Math.max(0, t - (t > hold && hold ? hold : 0)) / 1000) * m.fps * rate)); const a = m.loop || dur ? alpha * Math.min(1, t / 60) * (k > 1 - fade ? (1 - k) / fade : 1) : alpha; drawSheet(file, f, p ? p.x + x : x, p ? p.y + y : y, w * (1 + grow * k), { rot, flip, sy, alpha: a, add }); } });
        },
        /** 낱개 그림 입자 하나 */
        bit(name, x, y, { vx = 0, vy = 0, g = 0, drag = 0, s = 24, s1 = null, rot = null, vr = 0, life = 600, alpha = 1, fade = 0.35, layer = 'front', delay = 0, add = false, flip = 1, sway = 0 } = {}) {
            if (parts.length > [300, 170, 90][quality]) return;
            parts.push({ name, x, y, vx, vy, g, drag, s, s1: s1 === null ? s * 0.5 : s1, rot: rot === null ? rand(0, TAU) : rot, vr, life, t: -delay, alpha, fade, layer, add, flip, sway, ph: rand(0, 6) });
        },
        /** 한곳에서 여러 개가 튀어요. dir 방향(라디안), spread 벌어짐 */
        burst(names, x, y, n, { speed = 260, vary = 0.6, dir = -Math.PI / 2, spread = TAU, g = 500, s = 22, life = 620, drag = 1.2, vr = 6, layer = 'front', add = false, r = 0, alpha = 1, delay = 0 } = {}) {
            const count = Math.max(1, Math.round(n * [1, 0.6, 0.35][quality]));
            for (let i = 0; i < count; i += 1) {
                const a = dir + rand(-spread / 2, spread / 2);
                const v = speed * rand(1 - vary, 1 + vary * 0.5);
                S.bit(Array.isArray(names) ? pick(names) : names, x + Math.cos(a) * r, y + Math.sin(a) * r, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, g, drag, s: s * rand(0.65, 1.3), vr: rand(-vr, vr), life: life * rand(0.7, 1.2), layer, add, alpha, delay });
            }
        },
        /** 날아가는 것. from·to 는 자리 또는 자리를 돌려주는 함수, arc 는 솟는 높이(px) */
        proj({ from, to, ms = 200, arc = 0, name = '', sheet = '', w = 60, w1 = null, vr = 0, rot = 0, face = false, trail = null, trailMs = 26, sway = 0, layer = 'front', delay = 0, glow = '', add = false, flip = 1, ease = null, onDone = null, curve = 0 }) {
            const P = (q) => (typeof q === 'function' ? q() : q);
            let a = null;
            let last = null;
            let nextTrail = 0;
            const item = {
                t: -delay, len: ms,
                draw(t) {
                    if (!a) { a = P(from); last = { x: a.x, y: a.y }; }
                    const b = P(to);
                    const k0 = clamp(t / ms, 0, 1);
                    const k = ease ? ease(k0) : k0;
                    const nx = -(b.y - a.y); const ny = b.x - a.x;
                    const x = lerp(a.x, b.x, k) + nx * curve * Math.sin(Math.PI * k);
                    const y = lerp(a.y, b.y, k) - arc * 4 * k * (1 - k) + ny * curve * Math.sin(Math.PI * k) + (sway ? Math.sin(k * 9) * sway : 0);
                    const ang = face ? Math.atan2(y - last.y, x - last.x) + rot : rot + (vr * t) / 1000;
                    if (glow) drawGlow(glow, x, y, lerp(w, w1 === null ? w : w1, k) * 0.95, 0.75);
                    const size = lerp(w, w1 === null ? w : w1, k);
                    if (sheet) drawSheet(sheet, Math.floor((t / 1000) * 24) % FX_SHEETS[sheet.split('-')[0]].n, x, y, size, { rot: ang, add, flip });
                    else if (name) drawBit(name, x, y, size, ang, 1, { add, flip });
                    if (trail && t >= nextTrail) { nextTrail = t + trailMs * [1, 1.6, 2.6][quality]; trail(x, y, k); }
                    last = { x, y };
                },
                end() { if (onDone) onDone(P(to)); },
            };
            listOf(layer).push(item);
        },
        /** 시간에 따라 직접 그리는 이펙트. fn(t, k) */
        draw(ms, fn, { layer = 'front', delay = 0, end = null } = {}) { listOf(layer).push({ t: -delay, len: ms, draw: (t) => fn(t, clamp(t / ms, 0, 1)), end }); },
        drawBit, drawSheet, drawGlow,
        /** 빛줄기: from → to */
        beam({ from, to, file, ms = 300, w = 60, layer = 'front', delay = 0, open = 70, glow = '', reach = 60 }) {
            S.draw(ms, (t) => {
                const im = sheets[file];
                const a = from(); const b = to();
                const L = Math.hypot(b.x - a.x, b.y - a.y) * clamp(t / reach, 0, 1);
                const an = Math.atan2(b.y - a.y, b.x - a.x);
                const wide = w * Math.min(1, t / open) * (t > ms - 90 ? Math.max(0, (ms - t) / 90) : 1) * (1 + 0.07 * Math.sin(t * 0.09));
                if (!im || wide < 1) return;
                const m = FX_SHEETS.beam;
                const tile = (wide * m.w) / m.h;
                const f = Math.floor((t / 1000) * m.fps * 1.4) % m.n;
                const co = Math.cos(an); const si = Math.sin(an);
                if (glow) for (let i = 0; i <= 3; i += 1) drawGlow(glow, a.x + co * L * (i / 3), a.y + si * L * (i / 3), wide * 1.5, 0.35);
                setT(co, si, -si, co, a.x, a.y);
                ctx.globalAlpha = 1;
                for (let x = 0; x < L; x += tile) { const part = Math.min(1, (L - x) / tile); ctx.drawImage(im, f * m.w, 0, m.w * part, m.h, x, -wide / 2, tile * part + 0.6, wide); }
                drawGlow('#ffffff', a.x, a.y, wide * 0.85, 0.8);
                // 끝은 둥근 빛 덩어리로 맺혀요.
                const ex = a.x + co * L; const ey = a.y + si * L;
                if (glow) drawGlow(glow, ex, ey, wide * 1.25, 0.95);
                drawGlow('#ffffff', ex, ey, wide * 0.95, 1);
                drawGlow('#ffffff', ex, ey, wide * 0.6, 1);
            }, { layer, delay });
        },
        /** 끝으로 갈수록 가는 덩굴·채찍. pts(k) → 점 목록 */
        whip(ms, path, { w = 16, colors = ['#17421a', '#3f8f2f', '#a9e35e'], leaf = true, layer = 'front', delay = 0 } = {}) {
            S.draw(ms, (t, k) => {
                const pts = path(k, t);
                if (!pts || pts.length < 3) return;
                setT(1, 0, 0, 1, 0, 0);
                ctx.globalAlpha = k > 0.86 ? (1 - k) / 0.14 : 1;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                [[1.45, colors[0], 0], [1, colors[1], 0], [0.36, colors[2], -0.22]].forEach(([mul, col, off]) => {
                    ctx.strokeStyle = col;
                    for (let i = 0; i < pts.length - 1; i += 1) {
                        const ww = w * (1 - 0.86 * (i / (pts.length - 1)));
                        ctx.lineWidth = Math.max(0.8, ww * mul + (mul > 1.2 ? 1.6 : 0));
                        ctx.beginPath();
                        ctx.moveTo(pts[i].x + off * ww, pts[i].y + off * ww);
                        ctx.lineTo(pts[i + 1].x + off * ww, pts[i + 1].y + off * ww);
                        ctx.stroke();
                    }
                });
                if (leaf) for (let i = 2; i < pts.length - 1; i += 3) { const a = Math.atan2(pts[i + 1].y - pts[i].y, pts[i + 1].x - pts[i].x) + (i % 2 ? 1 : -1) * 0.9; drawBit(i % 2 ? 'leaf' : 'leaf2', pts[i].x + Math.cos(a) * w * 0.8, pts[i].y + Math.sin(a) * w * 0.8, w * 1.9, a + Math.PI / 4); }
            }, { layer, delay });
        },
        glow(x, y, color, r, ms = 260, alpha = 0.95, layer = 'front') { S.draw(ms, (t, k) => drawGlow(color, x, y, r * (0.6 + 0.5 * k), alpha * (1 - k) ** 1.4), { layer }); },
        /** 바닥에 퍼지는 고리 */
        ring(file, x, y, w, { flat = 0.34, layer = 'under', delay = 0, rate = 1, alpha = 1 } = {}) { S.sheet(file, x, y, { w, sy: flat, layer, delay, rate, alpha }); },
        dust(x, y, w, o = {}) { S.sheet('dust-dirt', x, y, { w, layer: 'under', ...o }); },
        shakeK: 1,
        shake(px, ms = 260) { if (calm) return; px *= S.shakeK; if (px >= cam.shake * 0.8) { cam.shake = Math.min(20, px); cam.shakeMs = ms; } },
        zoom(k, ms, p = null) { if (calm) return; cam.tz = k; if (p) { cam.tx = p.x; cam.ty = p.y; } S.at(ms, () => { cam.tz = 1; }); },
        /** 화면 번쩍임. 빛에 예민한 아이를 위해 1초에 두세 번을 넘지 않게 해요(필살기·마지막 한 방처럼 큰 것만 늘 보여요). */
        flash(color, alpha = 0.5, ms = 160) {
            if (crowd && S.shakeK < 1) return;
            if (alpha < 0.6 && time - flashAt < 420) return;
            flashAt = time;
            over.flash = { color, alpha: calm ? alpha * 0.4 : alpha, ms, t: 0 };
        },
        slow(k, ms) { slowK = Math.min(slowK, k); slowLeft = Math.max(slowLeft, ms); },
        dim(a, force = false) { if (crowd && !force && S.shakeK < 1) return; over.dimTo = a; },
        ghost(e, { alpha = 0.42, ms = 240, white = 0 } = {}) { if (quality === 2 || ghosts.length > 26) return; ghosts.push({ e, pose: { ...e.pose }, t: 0, ms, alpha, white, ground: lerp(e.home.y, e.strike.y, e.pose.p), rot: e.rot, jz: e.jz, sx: e.sx, sq: e.sq }); },
        /** 맞은 쪽이 밀리고 출렁여요. x: 밀리는 방향(-1~1) */
        react(e, { x = 0, power = 1, up = 0, white = 0.9 } = {}) {
            e.vx += x * power * 1.5;
            e.vsq += 2.6 * power;
            e.vrot += -x * e.face * power * 95;
            if (up) { e.vz = Math.max(e.vz, up); }
            // 하얗게 번쩍이는 것도 잇달아 맞을 때는 옅게(1초에 세 번까지만 진하게)
            const soft = calm || time - e.whiteAt < 340 ? 0.38 : 1;
            if (soft === 1 && white > 0.5) e.whiteAt = time;
            e.white = Math.max(e.white, white * soft);
        },
        hold(e, ms) { e.hold = Math.max(e.hold, crowd && S.shakeK < 1 ? ms * 0.35 : ms); },
        point: entPoint,
        mouth: (e) => entPoint(e, e.rig.mouth[0], e.rig.mouth[1]),
        center: (e) => entPoint(e, e.rig.foot[0], 55),
        top: (e) => entPoint(e, e.rig.foot[0], 6),
        feet: (e) => { matrix(e, e.pose, M); return { x: M.groundX, y: M.ground, s: M.size }; },
        /** 상대 몸 가운데쯤의 아무 곳 */
        body: (e, k = 0.16) => { const c = entPoint(e, 50, 55); return { x: c.x + rand(-k, k) * e.home.s, y: c.y + rand(-k, k) * e.home.s, s: e.home.s }; },
        bars: false, bitsOf: (type) => TYPE_BITS[type] || ['sparkle'],
        say(e, text, ms = 1300) { e.say = { t: textCanvas(text, { size: clamp(e.home.s * 0.13, 12, 20), color: '#3a1206', bg: '#fffaf0', border: 'rgba(58,18,6,0.5)', weight: 800, padX: 10, padY: 4 }), at: time, until: time + ms }; },
        mark(e, bit, ms = 0) { e.mark = bit ? { bit, at: time, until: ms ? time + ms : 0 } : null; },
        textCanvas,
        drawText(t, x, y, alpha = 1, scale = 1) { setT(scale, 0, 0, scale, x, y); ctx.globalAlpha = Math.min(1, alpha); ctx.drawImage(t.c, -t.w / 2, -t.h / 2, t.w, t.h); },
        drawBody,
        get ctx() { return ctx; }, setT,
    };

    /* ----- 동작 재생 ----- */
    /** 동작을 틀어요. on.hit(i, last) 는 맞는 순간, 끝나면 약속이 풀려요. */
    const play = (e, clip, { rate = 1, on = null, ctx: c = null } = {}) => {
        if (e.done) { const d = e.done; e.done = null; d(); }
        Object.assign(e, { clip, clipT: 0, iFx: 0, iHit: 0, hold: 0, rate, on, ctx: c });
        if (skipping) { e.clip = null; return Promise.resolve(); }
        return new Promise((resolve) => { e.done = resolve; });
    };
    const endClip = (e) => { const d = e.done; if (!(e.clip && e.clip.stay)) e.clip = null; e.done = null; e.tag = null; if (d) d(); };
    const runFx = (e, name, arg) => { const f = SKILL_FX[name]; if (f) safely(f, S, e, arg, e.ctx || { target: bossEnt, targets: [bossEnt] }); };

    const stepEnt = (e, dt) => {
        const sec = dt / 1000;
        if (e.hold > 0) e.hold -= dt;
        else if (e.clip) {
            e.clipT += dt * e.rate;
            const c = e.clip;
            while (c && e.clip === c && e.iFx < c.fx.length && c.fx[e.iFx][0] <= e.clipT) { const [, name, arg] = c.fx[e.iFx]; e.iFx += 1; samplePose(c, e.clipT, e.pose); posePins(e.rig, e.pose, e.pins); runFx(e, name, arg); }
            while (e.clip === c && e.iHit < c.hits.length && c.hits[e.iHit] <= e.clipT) { const i = e.iHit; e.iHit += 1; if (e.on && e.on.hit) safely(e.on.hit, i, i === c.hits.length - 1, e); }
            if (e.clip === c && !c.loop && !c.stay && e.clipT >= c.dur) endClip(e);
            else if (e.clip === c && c.stay && e.clipT >= c.dur && e.done) { const d = e.done; e.done = null; d(); }
        }
        if (crowd) {
            e.fk += (e.face - e.fk) * Math.min(1, sec * 17);
            e.hpShow += (e.hp - e.hpShow) * Math.min(1, sec * 7);
            if (e.kind === 'pet' && e.goal) {
                const dx = e.goal.x - e.home.x; const dy = e.goal.y - e.home.y; const d = Math.hypot(dx, dy);
                const stuck = e.clip && e.pose.p > 0.02;
                if (d > 1.5 && !stuck) {
                    const v = Math.min(d, clamp(d * 5.5, e.home.s * 1.6, e.home.s * 7.5) * sec);
                    e.home.x += (dx / d) * v; e.home.y += (dy / d) * v;
                    e.walk = Math.min(1, e.walk + sec * 9);
                    if (Math.abs(dx) > e.home.s * 0.12 && !e.float) e.face = dx < 0 ? 1 : -1;
                    e.hop += sec * 3.6;
                } else { e.walk = Math.max(0, e.walk - sec * 7); if (!stuck) e.face = lookAt(e); }
                e.home.s += (e.goal.s - e.home.s) * Math.min(1, sec * 6);
                e.bob = e.float ? 0.2 + 0.035 * Math.sin(time / 260 + e.phase) : Math.abs(Math.sin(e.hop * Math.PI)) * 0.15 * e.walk;
                e.lean = e.float ? 0 : -9 * e.walk;
                strikeSpot(e, e.no - 1);
            }
        }
        // 숨쉬기·버릇은 늘 조금씩 섞여요(쓰러지면 멈춰요).
        const k = e.faint ? 0 : e.clip ? 0.3 : 1;
        e.idleK += (k - e.idleK) * Math.min(1, sec * 9);
        idlePose(e.species, time / 1000, { phase: e.phase, fly: e.fly, out: e.idle });
        samplePose(e.clip, e.clipT, e.pose);
        mixIdle(e.pose, e.idle, e.idleK);
        // 맞은 뒤 출렁임(용수철)
        if (e.hold <= 0) {
            e.vx += (-300 * e.sx - 20 * e.vx) * sec; e.sx += e.vx * sec;
            e.vsq += (-420 * e.sq - 17 * e.vsq) * sec; e.sq += e.vsq * sec;
            e.vrot += (-320 * e.rot - 19 * e.vrot) * sec; e.rot += e.vrot * sec;
            if (e.jz > 0 || e.vz > 0) { e.vz -= 7.2 * sec; e.jz += e.vz * sec; if (e.jz <= 0) { e.jz = 0; if (e.vz < -0.6) { e.vsq += 5; S.dust(e.home.x, e.home.y, e.home.s * 0.8); } e.vz = 0; } }
        }
        e.white = Math.max(0, e.white - dt / 95);
        e.red = Math.max(0, e.red - dt / 300);
    };

    const stepList = (list, dt) => { for (let i = list.length - 1; i >= 0; i -= 1) { const f = list[i]; f.t += dt; if (f.t >= f.len) { list.splice(i, 1); if (f.end) safely(f.end); } } };
    const step = (dtReal) => {
        let dt = dtReal;
        if (slowLeft > 0) { slowLeft -= dtReal; dt *= slowK; if (slowLeft <= 0) slowK = 1; }
        time += dt;
        if (timers.length) { const due = timers.filter((t) => t.at <= time); if (due.length) { timers = timers.filter((t) => t.at > time); due.sort((a, b) => a.at - b.at).forEach((t) => safely(t.fn)); } }
        stepEnt(bossEnt, dt);
        for (let i = 0; i < pets.length; i += 1) stepEnt(pets[i], dt);
        if (onStep) safely(onStep, dt, time);
        stepList(fxUnder, dt); stepList(fxBack, dt); stepList(fxFront, dt);
        const sec = dt / 1000;
        for (let i = parts.length - 1; i >= 0; i -= 1) { const p = parts[i]; p.t += dt; if (p.t < 0) continue; if (p.t >= p.life) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; } const d = Math.max(0, 1 - p.drag * sec); p.vx *= d; p.vy = p.vy * d + p.g * sec; p.x += (p.vx + (p.sway ? Math.sin(p.ph + p.t * 0.008) * p.sway : 0)) * sec; p.y += p.vy * sec; p.rot += p.vr * sec; }
        ghosts = ghosts.filter((g) => { g.t += dt; return g.t < g.ms; });
        // 카메라
        cam.zoom += (cam.tz - cam.zoom) * Math.min(1, sec * (cam.tpan ? 4 : 11));
        cam.pan += (cam.tpan - cam.pan) * Math.min(1, sec * 4);
        cam.shake *= Math.exp(-dtReal / (cam.shakeMs * 0.42));
        if (cam.shake < 0.25) cam.shake = 0;
        over.dim += (over.dimTo - over.dim) * Math.min(1, sec * 9);
        if (over.flash) { over.flash.t += dtReal; if (over.flash.t >= over.flash.ms) over.flash = null; }
        if (over.cut) { over.cut.t += dtReal; if (over.cut.t >= over.cut.ms) over.cut = null; }
    };

    const drawParts = (layer) => { for (let i = 0; i < parts.length; i += 1) { const p = parts[i]; if (p.layer !== layer || p.t < 0) continue; const k = p.t / p.life; drawBit(p.name, p.x, p.y, lerp(p.s, p.s1, k), p.rot, p.alpha * (k > 1 - p.fade ? (1 - k) / p.fade : 1), { add: p.add, flip: p.flip }); } };
    const drawList = (list) => { for (let i = 0; i < list.length; i += 1) { const f = list[i]; if (f.t < 0 || !f.draw) continue; try { f.draw(f.t); } catch (e) { f.draw = null; ctx.globalCompositeOperation = 'source-over'; if (warned < 5) { warned += 1; console.warn('petStage', e); } } } };
    const order = [];
    let backT = '';
    const render = () => {
        tickNo += 1;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = true;
        const z = cam.zoom;
        const fx = cam.tx || W / 2;
        const fy = cam.ty || H / 2;
        const sx = cam.shake ? rand(-1, 1) * cam.shake : 0;
        const sy = cam.shake ? rand(-1, 1) * cam.shake * 0.8 : 0;
        view.s = z * dpr;
        view.ox = (fx - fx * z + sx + (W / 2 - fx) * cam.pan) * dpr;
        view.oy = (fy - fy * z + sy + (H * 0.46 - fy) * cam.pan * 0.5) * dpr;
        if (backdrop) {
            // 배경은 멀리 있으니 반만 따라가요.
            const bz = 1 + (z - 1) * 0.5;
            const t = bz < 1.002 && !cam.shake ? '' : `translate(${((fx - W / 2) * (1 - bz) + sx * 0.5).toFixed(1)}px, ${((fy - H / 2) * (1 - bz) + sy * 0.5).toFixed(1)}px) scale(${bz.toFixed(3)})`;
            if (t !== backT) { backT = t; backdrop.style.transform = t; }
        }
        if (over.dim > 0.01) { ctx.globalAlpha = 1; ctx.fillStyle = `rgba(2,6,23,${over.dim.toFixed(3)})`; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        drawList(fxUnder); drawParts('under');
        // 그림자
        order.length = 0;
        if (!bossEnt.hidden) order.push(bossEnt);
        for (let i = 0; i < pets.length; i += 1) if (!pets[i].hidden) order.push(pets[i]);
        order.forEach((e) => { matrix(e, e.pose, M); const up = clamp((e.pose.z + e.jz) * 0.42, 0, 0.7); const w = M.size * (e.kind === 'boss' ? 0.78 : 0.72) * (1 - up); drawBit('shadow', M.groundX, M.ground + M.size * 0.005, w, 0, 0.62 * (1 - up * 0.8) * e.pose.a, { sy: 0.24 }); e.zy = M.ground; });
        // 내 펫 발밑 빛
        for (let i = 0; i < pets.length; i += 1) { const e = pets[i]; if (e.mine && !e.faint && !e.hidden && !e.float) { setT(1, 0, 0, 0.32, e.home.x, e.home.y); ctx.globalAlpha = 0.5 + 0.2 * Math.sin(time / 260); ctx.strokeStyle = '#fde047'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.arc(0, 0, e.home.s * 0.4, 0, TAU); ctx.stroke(); } }
        drawList(fxBack); drawParts('back');
        ghosts.forEach((g) => { const e = g.e; const keep = [e.rot, e.jz, e.sx, e.sq]; [e.rot, e.jz, e.sx, e.sq] = [g.rot, g.jz, g.sx, g.sq]; drawBody(e, g.pose, g.alpha * (1 - g.t / g.ms), { white: g.white }); [e.rot, e.jz, e.sx, e.sq] = keep; });
        order.sort((a, b) => (a.zy + (a.kind === 'pet' && a.clip && a.pose.p > 0.25 ? 4000 : 0)) - (b.zy + (b.kind === 'pet' && b.clip && b.pose.p > 0.25 ? 4000 : 0)));
        order.forEach((e) => {
            const P = e.pose;
            const auraK = Math.max(P.g, e.aura);
            if (auraK > 0.02 && !e.faint) { const c = entPoint(e, e.rig.foot[0], 56); drawGlow(e.glow, c.x, c.y, c.s * (0.72 + 0.06 * Math.sin(time / 60)), auraK * 0.8 * P.a); }
            drawResting(e, () => drawBody(e, P, P.a * (e.faint ? 0.92 : 1), { white: e.white * 0.85, tint: e.faint && e.sprite ? e.sprite.gray() : null }));
            if (e.red > 0.02) { ctx.globalCompositeOperation = 'source-over'; const c = entPoint(e, e.rig.foot[0], 55); drawGlow('#ff2a2a', c.x, c.y, c.s * 0.62, e.red * 0.55); }
            if (e.faint && e.sprite) { const c = entPoint(e, e.rig.head[0], e.rig.head[1]); drawBit('dizzy', c.x, c.y - e.home.s * 0.24, e.home.s * 0.26, (time / 1000) * 3.4, 0.95, { sy: 0.7 }); }
        });
        // 이름과 쌓인 데미지: 앞줄 펫에 가리지 않게 몸 위에 써요.
        for (let i = 0; i < pets.length; i += 1) { const e = pets[i]; if (e.hidden || !e.name) continue; if (!e.label || Math.abs(e.label.s - e.home.s) > 2) refreshLabel(e); const y = e.home.y + e.label.name.h * 0.5; if (!e.float) S.drawText(e.label.name, e.home.x, y, e.faint ? 0.6 : 0.95); if (e.label.dmg) S.drawText(e.label.dmg, e.home.x, y + e.label.name.h * 0.72, 0.95, e.dmgPop > time ? 1 + 0.35 * ((e.dmgPop - time) / 260) : 1); if (crowd && S.bars && !e.float) hpBar(e, y + e.label.name.h * 0.5); }
        drawList(fxFront); drawParts('front');
        for (let i = 0; i < pets.length; i += 1) { const e = pets[i]; if (!e.tag || !e.clip) continue; const k = e.clipT; const a = Math.min(1, k / 70) * clamp((e.tag.until - k) / 160, 0, 1); if (a <= 0.01) continue; const c = entPoint(e, e.rig.foot[0], 50); const x = clamp(c.x, e.tag.t.w / 2 + 4, W - e.tag.t.w / 2 - 4); S.drawText(e.tag.t, x, Math.max(S.field.y + 6, c.y - c.s * 0.66), a, e.mine ? 1.12 : 1); }
        if (crowd) for (let i = 0; i < pets.length; i += 1) heads(pets[i]);
        if (over.cut) drawCut(over.cut);
        if (over.flash) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = over.flash.alpha * (1 - over.flash.t / over.flash.ms); ctx.fillStyle = over.flash.color; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        ctx.globalAlpha = 1;
    };

    /* ----- 여럿이 싸울 때: 체력 막대, 머리 위 표시, 말풍선 ----- */
    const round = (x, y, w, h, r) => { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
    const hpBar = (e, y) => {
        const w = clamp(e.home.s * 0.52, 26, 92); const h = clamp(e.home.s * 0.05, 4, 8);
        setT(1, 0, 0, 1, e.home.x - w / 2, y);
        ctx.globalAlpha = 0.95; ctx.fillStyle = 'rgba(26,8,4,0.9)'; round(-1.5, -1.5, w + 3, h + 3, (h + 3) / 2); ctx.fill();
        const k = clamp(e.hpShow, 0.02, 1);
        ctx.fillStyle = k > 0.55 ? '#7be04a' : k > 0.28 ? '#ffc42e' : '#ff4a3d'; round(0, 0, Math.max(h, w * k), h, h / 2); ctx.fill();
    };
    const heads = (e) => {
        if (e.hidden) return;
        const c = entPoint(e, e.rig.head[0], e.rig.head[1]);
        const top = Math.max(S.field.y + 10, c.y - e.home.s * 0.46);
        if (e.mark) {
            const age = time - e.mark.at; const pop = age < 160 ? 0.4 + 0.75 * (age / 160) : 1 + 0.15 * Math.max(0, 1 - (age - 160) / 120); const s = e.home.s * 0.36 * pop;
            const gone = e.mark.until ? clamp((e.mark.until - time) / 200, 0, 1) : 1;
            if (gone <= 0) e.mark = null; else if (e.mark.t) S.drawText(e.mark.t, c.x, top, gone, pop); else drawBit(e.mark.bit, c.x, top, s, 0, gone);
        }
        if (e.say) {
            const left = e.say.until - time; const age = time - e.say.at;
            if (left <= 0) { e.say = null; return; }
            const t = e.say.t; const k = Math.min(1, age / 110) * (age < 110 ? 1.12 : 1); const a = clamp(left / 180, 0, 1);
            const x = clamp(c.x, t.w / 2 + 6, W - t.w / 2 - 6); const y = Math.max(S.field.y + t.h * 0.5 + 2, c.y - e.home.s * (e.mark ? 0.74 : 0.5));
            setT(1, 0, 0, 1, clamp(c.x, x - t.w / 2 + 12, x + t.w / 2 - 12), y + t.h * 0.44); ctx.globalAlpha = a; ctx.fillStyle = '#fffaf0'; ctx.beginPath(); ctx.moveTo(-6, -1); ctx.lineTo(6, -1); ctx.lineTo(0, 9); ctx.closePath(); ctx.fill();
            S.drawText(t, x, y, a, k);
        }
    };

    /* ----- 컷인: 펫 얼굴이 비스듬한 띠로 휙 지나가요 ----- */
    const drawCut = (c) => {
        const k = c.t / c.ms;
        const n = c.list.length;
        const bandH = Math.min(H * 0.30, 190) / (n > 1 ? 1.25 : 1);
        c.list.forEach((e, i) => {
            const lag = clamp((c.t - i * 90) / 170, 0, 1);
            const out = clamp((c.t - (c.ms - 190)) / 190, 0, 1);
            if (lag <= 0) return;
            const inn = 1 - (1 - lag) ** 3;
            const cy = S.field.y + S.field.h * 0.46 + (i - (n - 1) / 2) * bandH * 1.06;
            const h = bandH * inn * (1 - out * out);
            if (h < 2) return;
            const dir = i % 2 ? -1 : 1;
            const slide = (1 - inn) * W * 0.6 * dir - k * 34 * dir + out * -W * 0.4 * dir;
            const sk = h * 0.32;
            ctx.save();
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.beginPath();
            ctx.moveTo(-10, cy - h / 2 + sk * 0.5); ctx.lineTo(W + 10, cy - h / 2 - sk * 0.5); ctx.lineTo(W + 10, cy + h / 2 - sk * 0.5); ctx.lineTo(-10, cy + h / 2 + sk * 0.5); ctx.closePath();
            ctx.save();
            ctx.clip();
            const g = ctx.createLinearGradient(0, 0, W, 0);
            g.addColorStop(0, '#0b1026'); g.addColorStop(0.5, e.glow); g.addColorStop(1, '#0b1026');
            ctx.fillStyle = g;
            ctx.globalAlpha = 0.96;
            ctx.fillRect(0, cy - h, W, h * 2);
            // 빠르게 흐르는 선
            ctx.globalAlpha = 0.55;
            ctx.fillStyle = '#ffffff';
            for (let q = 0; q < 16; q += 1) { const y = cy - h / 2 + ((q * 37) % 100) / 100 * h; const x = ((q * 211 + c.t * (1.4 + (q % 4) * 0.5) * -dir) % (W * 1.4) + W * 1.4) % (W * 1.4) - W * 0.2; ctx.fillRect(x, y, W * (0.10 + (q % 5) * 0.05), 1.2 + (q % 3)); }
            const img = e.sprite && e.sprite.img;
            if (img) {
                const size = bandH * 2.5;
                const hd = e.rig.head;
                const box = e.box;
                const hx = (hd[0] - box.x) / box.w; const hy = (hd[1] - box.y) / box.h;
                const px = W * (dir > 0 ? 0.36 : 0.64) + slide;
                ctx.globalAlpha = 1;
                ctx.drawImage(img, px - hx * size * (box.w / 100), cy - hy * size * (box.h / 100) + bandH * 0.02, size * (box.w / 100), size * (box.h / 100));
            }
            ctx.restore();
            ctx.globalAlpha = 0.95;
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 3;
            ctx.stroke();
            if (e.cutText) {
                const room = W * 0.415;
                let s = clamp(bandH * 0.3, 18, 46);
                ctx.font = `900 ${s}px ${font}`;
                const wide = ctx.measureText(e.cutText).width;
                if (wide > room) { s *= room / wide; ctx.font = `900 ${s}px ${font}`; }
                ctx.textAlign = dir > 0 ? 'left' : 'right';
                ctx.textBaseline = 'middle';
                ctx.lineJoin = 'round';
                const tx = W * (dir > 0 ? 0.53 : 0.47) + slide * -0.12;
                ctx.lineWidth = s * 0.24;
                ctx.strokeStyle = '#0b1026';
                ctx.strokeText(e.cutText, tx, cy - sk * 0.02);
                ctx.fillStyle = '#fff';
                ctx.fillText(e.cutText, tx, cy - sk * 0.02);
            }
            ctx.restore();
        });
    };
    const cutIn = (list, ms, texts = {}) => { list.forEach((e) => { e.cutText = texts[e.id] || ''; }); over.cut = { list, ms, t: 0 }; };

    /* ----- 돌리기 ----- */
    let raf = 0;
    let watchdog = 0;
    let last = 0;
    let spent = 0;
    let frames = 0;
    let lastDraw = 0;
    let easy = 0;
    let raised = false;
    const advance = (now, draw, quiet = false) => {
        if (!last) last = now;
        let left = Math.min(4000, now - last);
        last = now;
        const busy = left;
        while (left > 0) { const d = Math.min(left, 34); step(d); left -= d; }
        if (draw) {
            // 느린 기기: 1초쯤 지켜보고 해상도·입자·쉬는 펫의 움직임을 줄여요(많이 느리면 한 번에). 넉넉하면 한 번은 되돌려요.
            if (quiet || time < 1500) { frames = 0; spent = 0; } else { frames += 1; spent += busy; }
            if (spent >= 1000 && frames >= 4) {
                const avg = spent / frames;
                easy = avg < 19 ? easy + 1 : 0;
                let next = quality;
                if (avg > 35 && quality < 2) next = avg > 70 ? 2 : quality + 1;
                else if (easy >= 5 && quality > 0 && !raised) { next = quality - 1; raised = true; }
                if (next !== quality) { quality = next; lastQuality = next; easy = 0; layout(); }
                frames = 0; spent = 0;
            }
            safely(render);
        }
    };
    const loop = (now) => {
        if (!alive) return;
        raf = requestAnimationFrame(loop);
        // 할 일이 없을 때(퀴즈를 푸는 동안)는 초당 30장으로 쉬어요.
        const quiet = !timers.length && !fxFront.length && !parts.length && !pets.some((e) => e.clip) && !bossEnt.clip;
        if (quiet && now - lastDraw < 30) return;
        lastDraw = now;
        advance(now, true, quiet);
    };
    const onResize = () => { if (alive) { layout(); if (!manual) render(); } };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;

    /** 이 펫 그림에 필요한 크기(px) */
    const need = (e) => (e.kind === 'boss' ? e.home.s * 1.12 : Math.max((e.goal || e.home).s, e.strike.s) * 1.1) * Math.min(window.devicePixelRatio || 1, 1.5);
    const resetEnt = (e) => { endClip(e); if (!e.faint) e.clip = null; Object.assign(e, { sx: 0, sy: 0, vx: 0, vy: 0, sq: 0, vsq: 0, rot: 0, vrot: 0, jz: 0, vz: 0, white: 0, red: 0, aura: 0, hold: 0, hidden: false }); };
    const setFaint = (e, quick) => { if (e.faint) return; e.faint = true; e.aura = 0; play(e, FAINT_CLIP); if (quick) { e.clipT = FAINT_CLIP.dur; samplePose(e.clip, e.clipT, e.pose); } };

    const stage = {
        S, canvas,
        /** 화면 크기가 바뀌면 그림을 그 크기에 맞게 다시 준비해요(작게 줄여 둔 그림을 늘리면 흐릿해져요). */
        async refit() {
            for (const e of [bossEnt, ...pets]) {
                const want = clamp(Math.ceil(need(e)), 96, 512); const has = e.sprite ? e.sprite.res : 0;
                if (has && (want > has * 1.12 || want < has * 0.6)) { const im = await artOf(e.species, e.stageNo, e.shiny); if (im && alive) e.sprite = makeSprite(im, want, e.shiny); }
            }
        },
        /** 그림을 모두 불러와요. 이펙트 그림은 늦어도 전투를 막지 않아요. */
        async load(maxWait = 2600) {
            layout();
            const arts = Promise.all([bossEnt, ...pets].map(async (e) => { const im = await artOf(e.species, e.stageNo, e.shiny); e.sprite = makeSprite(im, need(e), e.shiny); }));
            loadImage(petFxUrl('bits')).then((im) => { bits = im; });
            loadImage(petFxUrl('props')).then((im) => { props = im; });
            const fx = Promise.all(sheetsFor(members, bossInfo, boss.type).map(async (n) => { sheets[n] = await loadImage(petFxUrl(n)); }));
            await Promise.race([Promise.all([arts, fx]), new Promise((r) => { setTimeout(r, maxWait); })]);
        },
        start() {
            layout();
            if (ro) ro.observe(field);
            window.addEventListener('resize', onResize);
            if (manual) return;
            last = 0;
            raf = requestAnimationFrame(loop);
            // 화면이 가려져 그리기가 멈춰도 시계는 계속 가요.
            watchdog = setInterval(() => { const now = performance.now(); if (last && now - last > 320) advance(now, false); }, 250);
        },
        destroy() { alive = false; cancelAnimationFrame(raf); clearInterval(watchdog); if (ro) ro.disconnect(); window.removeEventListener('resize', onResize); timers.forEach((t) => { if (t.free) t.free(); }); timers = []; canvas.remove(); images.clear(); },
        /** 시험용: 시계를 직접 넘기고 한 장 그려요. */
        tick(ms) { let left = ms; while (left > 0) { const d = Math.min(left, 16); step(d); left -= d; } render(); },
        relayout: layout,
        get time() { return time; },
        get quality() { return quality; },
        wait(ms) { if (skipping || !alive) return Promise.resolve(); return new Promise((resolve) => { timers.push({ at: time + ms, fn: resolve, free: resolve }); }); },
        /** 건너뛰기: 하던 동작을 모두 끝내고 제자리로 */
        skip() {
            skipping = true;
            const free = timers.filter((t) => t.free);
            timers = [];
            free.forEach((t) => t.free());
            [fxUnder, fxBack, fxFront].forEach((l) => { l.length = 0; });
            parts = []; ghosts = [];
            [bossEnt, ...pets].forEach(resetEnt);
            Object.assign(over, { dim: 0, dimTo: 0, flash: null, cut: null });
            cam.tz = 1; cam.tpan = 0; cam.shake = 0; slowLeft = 0; slowK = 1;
        },
        resume() { skipping = false; },
        setRole(id, icon) { if (byId[id]) { byId[id].roleIcon = icon; byId[id].label = null; } },
        setDamage(id, text) { const e = byId[id]; if (e && e.dmgText !== text) { e.dmgText = text; e.dmgPop = time + 260; e.label = null; } },
        setAlive(ids) { pets.forEach((e) => { if (!ids.includes(e.id)) setFaint(e, true); }); },
        /** 등장: 보스가 쿵 내려앉고, 펫들이 차례로 뛰어 들어와요. */
        async enter() {
            if (skipping) return;
            bossEnt.jz = 1.5; bossEnt.vz = -1.2; bossEnt.idleK = 0;
            pets.forEach((e) => { e.hidden = true; });
            S.at(330, () => { S.shake(9, 300); S.dust(bossEnt.home.x, bossEnt.home.y, bossEnt.home.s * 1.15); S.ring('ring-steel', bossEnt.home.x, bossEnt.home.y, bossEnt.home.s * 1.25); });
            pets.forEach((e, i) => { S.at(140 + i * Math.min(70, 520 / pets.length), () => { e.hidden = false; play(e, ENTER_CLIP); S.at(470, () => S.dust(e.home.x, e.home.y, e.home.s * 0.8, { alpha: 0.8 })); }); });
            await stage.wait(140 + Math.min(70, 520 / pets.length) * pets.length + 560);
        },
        /**
         * 우리 팀이 차례로 때려요.
         * hits: [{ by, skill, crit, ... }], onHit(h, spot, last, part): 맞는 순간(part 는 이번 타격이 차지하는 몫)
         */
        async teamAttack(hits, { onStart = null, onHit = null, nameOf = () => '', spotlight = null } = {}) {
            const list = hits.map((h) => ({ h, e: byId[h.by] })).filter((x) => x.e);
            const gap = teamGap(list.length);
            const total = teamPhaseMs(list.map(({ h, e }) => ({ species: e.species, skill: h.skill })));
            list.forEach(({ h, e }, i) => {
                S.at(i * gap, () => {
                    const clip = attackClip(e.species, h.skill);
                    const text = nameOf(h);
                    e.tag = text ? { t: textCanvas(text, { size: (e.mine ? 14 : 12) * clamp(Math.min(S.field.w, S.field.h * 1.6) / 860, 1, 1.6), color: h.crit ? '#fde047' : '#fff', bg: e.mine ? 'rgba(120,53,15,0.92)' : 'rgba(2,6,23,0.78)', border: h.crit ? '#fde047' : e.mine ? '#fbbf24' : 'rgba(255,255,255,0.4)' }), until: clip.hits[clip.hits.length - 1] + 210 } : null;
                    if (onStart) onStart(h, e);
                    if (spotlight === h) { S.slow(0.5, 260); cutIn([e], 640, { [e.id]: text.split(' · ').pop() }); }
                    e.idleK = 0.3;
                    play(e, clip, {
                        ctx: { target: bossEnt, targets: [bossEnt], skill: Number(h.skill) || 0, crit: !!h.crit, h },
                        on: { hit: (n, isLast) => { const spot = defaultImpact(S, e, bossEnt, { n, last: isLast, count: clip.hits.length, skill: Number(h.skill) || 0, crit: !!h.crit }); if (onHit) onHit(h, spot, isLast, n, clip.hits.length); } },
                    });
                });
            });
            await stage.wait(total);
        },
        /** 보스가 때려요. targets: [{ id, guard, faint, big, cover }], onHit(id, spot) */
        async bossAttack({ all, targets, onHit = null, ult = false }) {
            const clip = bossClip(bossEnt.species, all);
            const list = targets.map((t) => ({ ...t, e: byId[t.id] })).filter((t) => t.e);
            const first = list[0] ? list[0].e : null;
            if (!list.length) return;
            // 노린 펫 앞까지 달려가요(모두 때릴 때는 제자리).
            const spotOf = (e) => ({ x: e.home.x - e.home.s * 0.1 - (S.side ? bossEnt.home.s * 0.34 : 0), y: e.home.y + (S.side ? 0 : -e.home.s * 0.25), s: bossEnt.home.s * (S.side ? 0.92 : 0.86) });
            const cover = !all && list[0].cover ? byId[list[0].cover] : null;
            Object.assign(bossEnt.strike, all ? bossEnt.home : spotOf(cover || first));
            if (cover && first) {
                // 대신 맞기: 탱커가 친구 앞으로 뛰어들어요.
                const keep = { ...first.strike };
                Object.assign(first.strike, { x: cover.home.x - cover.face * cover.home.s * 0.42, y: cover.home.y + 3, s: first.home.s * 1.08 });
                first.taunt = true;
                S.at(90, () => { first.jump = play(first, STAGE_CLIPS.taunt).then(() => { Object.assign(first.strike, keep); first.taunt = false; }); });
            }
            if (!all && first) S.draw(clip.hits[0], (t, k) => { const c = cover ? S.point(cover, 50, 50) : S.point(first, 50, 50); const r = first.home.s * (1.25 - 0.55 * k); S.setT(1, 0, 0, 1, c.x, c.y); ctx.globalAlpha = Math.min(1, k * 4); ctx.strokeStyle = '#ff3b3b'; ctx.lineWidth = 3.5; for (let i = 0; i < 4; i += 1) { ctx.beginPath(); ctx.arc(0, 0, r * 0.6, t * 0.006 + i * 1.571 + 0.25, t * 0.006 + i * 1.571 + 1.3); ctx.stroke(); } });
            const land = (t, spot) => {
                const e = t.e;
                if (onHit) onHit(t.id, spot || S.center(e));
                if (t.guard) { if (!e.taunt) play(e, GUARD_CLIPS[e.species] || GUARD_CLIPS.ironpaw, { ctx: { target: bossEnt, targets: [bossEnt], guard: t.guard } }); else if (SKILL_FX.guardSteel) SKILL_FX.guardSteel(S, e, 0, { target: bossEnt }); } else if (!t.faint && !e.taunt) play(e, t.big || ult ? HURT_BIG_CLIP : HURT_CLIP);
                const hc = S.center(e);
                if (!t.guard) S.sheet(`hit-${bossEnt.type}`, hc.x, hc.y, { w: e.home.s * (t.big || ult ? 1.45 : 0.95), rot: rand(0, 6) });
                S.react(e, { x: e.face, power: t.guard ? 0.5 : t.big || ult ? 1.7 : 1, white: t.guard ? 0.4 : 0.9 });
                if (!t.guard) e.red = 1;
                if (t.faint) setFaint(e, false);
            };
            const done = play(bossEnt, clip, {
                ctx: { target: first, targets: list.map((t) => t.e), all, ult, guarded: !all && !!list[0].guard },
                on: { hit: (n, isLast) => {
                    if (!isLast) return;
                    S.shake(all ? (ult ? 18 : 12) : 10, all ? 420 : 300);
                    // 모두 때릴 때는 보스에 가까운 펫부터 차례로 맞아요.
                    const near = list.filter((t) => !t.landed).sort((a, b) => Math.hypot(a.e.home.x - bossEnt.home.x, a.e.home.y - bossEnt.home.y) - Math.hypot(b.e.home.x - bossEnt.home.x, b.e.home.y - bossEnt.home.y));
                    near.forEach((t, i) => { const d = all ? (i * 190) / Math.max(1, near.length) : 0; const go = () => { if (!t.landed) { t.landed = true; land(t); } }; if (d < 8) go(); else S.at(d, go); });
                } },
            });
            void done;
            await stage.wait(clip.hits[clip.hits.length - 1] + BOSS_AFTER_MS);
        },
        /** 반격: 막은 펫이 보스에게 되받아쳐요. */
        counter(id, onHit) {
            const e = byId[id];
            if (!e) return;
            const color = e.glow;
            const type = e.type;
            S.at(150, () => { S.proj({ from: S.center(e), to: () => S.body(bossEnt, 0.05), ms: 170, name: S.bitsOf(type)[0], w: e.home.s * 0.42, vr: 16, glow: color, trail: (x, y) => S.bit(S.bitsOf(type)[0], x, y, { s: e.home.s * 0.2, life: 260, alpha: 0.8 }), onDone: (p) => { S.sheet(`hit-${type}`, p.x, p.y, { w: bossEnt.home.s * 0.42, rot: rand(0, 6) }); S.react(bossEnt, { x: -e.face, power: 0.8 }); if (onHit) onHit(p); } }); });
        },
        /** 회복: 건 펫이 기운을 모으고, 받은 펫에게 하트가 내려요. */
        heal(casters, targets, onEach) {
            casters.forEach((id) => { const e = byId[id]; if (e && !e.faint) play(e, CAST_CLIPS[e.species] || CAST_CLIPS.default); });
            targets.forEach((h, i) => { S.at(200 + i * 26, () => { const e = byId[h.target]; if (!e) return; const c = S.center(e); S.ring('ring-steel', e.home.x, e.home.y, e.home.s * 1.2, { alpha: 0.7 }); S.glow(c.x, c.y, '#5dffa6', e.home.s * 0.8, 420); for (let q = 0; q < 5; q += 1) S.bit(q % 2 ? 'heart2' : 'sparkle', c.x + rand(-0.32, 0.32) * e.home.s, c.y + rand(0, 0.3) * e.home.s, { vy: -rand(70, 150), s: e.home.s * rand(0.14, 0.24), life: rand(480, 760), rot: 0, sway: 26 }); e.vsq -= 1.6; onEach(h, c); }); });
            return stage.wait(620);
        },
        /** 응원(공격 ↑)·방울 가드(받는 데미지 ↓) */
        buff(list, targets) {
            list.forEach(({ by, kind }) => {
                const e = byId[by];
                if (!e) return;
                play(e, CAST_CLIPS[e.species] || CAST_CLIPS.default);
                S.at(120, () => { const c = S.mouth(e); S.sheet('ring-wind', c.x, c.y, { w: e.home.s * 2.4 }); S.burst(['note', 'ribbon'], c.x, c.y, 9, { speed: 240, g: -60, s: e.home.s * 0.24, life: 760 }); });
                targets.forEach((id, i) => { S.at(230 + i * 22, () => { const t = byId[id]; if (!t || t.faint) return; const p = S.center(t); if (kind === 'shield') S.sheet('ring-wind', t.home.x, t.home.y, { w: t.home.s * 1.3, sy: 0.34, layer: 'under' }); S.glow(p.x, p.y, kind === 'shield' ? '#7dd3fc' : '#fde047', t.home.s * 0.7, 520); S.bit(kind === 'shield' ? 'steel' : 'star', p.x, p.y - t.home.s * 0.5, { vy: -60, s: t.home.s * 0.34, s1: t.home.s * 0.3, rot: 0, life: 620 }); t.vsq -= 1.8; }); });
            });
            return stage.wait(720);
        },
        /** 합동 필살기: 기운 모으기 → 얼굴 컷인 → 다 같이 뛰어들어 터뜨리기 */
        async teamUlt(ids, onBoom) {
            const list = ids.map((id) => byId[id]).filter((e) => e && !e.faint);
            const lead = [...list.filter((e) => e.mine && !e.extra), ...list.filter((e) => !(e.mine && !e.extra))].slice(0, 3);
            S.dim(0.62);
            list.forEach((e, i) => { e.aura = 1; S.at(i * 16, () => play(e, STAGE_CLIPS.power)); });
            const gather = crowd ? { x: bossEnt.home.x, y: S.field.y + S.field.h * 0.1 } : S.side ? { x: S.field.x + S.field.w * 0.62, y: S.field.y + S.field.h * 0.18 } : { x: S.field.x + S.field.w * 0.6, y: S.field.y + S.field.h * 0.5 };
            S.draw(980, (t, k) => { const r = 20 + 74 * k; list.forEach((e, i) => { const c = S.top(e); const q = (t / 420 + i * 0.37) % 1; drawBit('sparkle', lerp(c.x, gather.x, q), lerp(c.y, gather.y, q * q), 22 * (1 - q * 0.5), t * 0.01, 0.9, { add: true }); drawGlow(e.glow, lerp(c.x, gather.x, q), lerp(c.y, gather.y, q * q), 24, 0.7); }); drawGlow('#ffffff', gather.x, gather.y, r * 1.2, 0.9); list.forEach((e, i) => drawGlow(e.glow, gather.x + Math.cos(t * 0.012 + i) * r * 0.5, gather.y + Math.sin(t * 0.012 + i) * r * 0.5, r, 0.5)); });
            await stage.wait(620);
            cutIn(lead, 640, {});
            await stage.wait(560);
            // 다 같이 빛줄기가 되어 뛰어들어요.
            const gap = Math.min(42, 360 / Math.max(1, list.length));
            list.forEach((e, i) => {
                S.at(i * gap, () => {
                    e.hidden = true;
                    const c = S.center(e);
                    const type = e.type;
                    S.proj({ from: c, to: () => S.body(bossEnt, 0.12), ms: 270, arc: rand(40, 130), curve: rand(-0.35, 0.35), name: S.bitsOf(type)[0], w: e.home.s * 0.66, vr: 18, glow: e.glow, trailMs: 12, trail: (x, y) => { S.bit(S.bitsOf(type)[0], x, y, { s: e.home.s * 0.3, life: 300, alpha: 0.9 }); }, onDone: (p) => { S.sheet(`hit-${type}`, p.x, p.y, { w: bossEnt.home.s * 0.5, rot: rand(0, 6) }); S.react(bossEnt, { x: rand(-0.6, 0.6), power: 0.7, white: 0.7 }); S.shake(6, 160); } });
                });
            });
            await stage.wait(list.length * gap + 250);
            const c = S.center(bossEnt);
            S.slow(0.3, 220);
            S.flash('#ffffff', 0.85, 300);
            S.zoom(1.12, 420, c);
            S.sheet('boom-star', c.x, c.y, { w: bossEnt.home.s * 1.9, rate: 0.9 });
            S.sheet('boom-fire', c.x, c.y, { w: bossEnt.home.s * 1.45, delay: 70, rate: 0.9 });
            S.ring('ring-steel', bossEnt.home.x, bossEnt.home.y, bossEnt.home.s * 2.6);
            S.sheet('ring-star', c.x, c.y, { w: bossEnt.home.s * 2.2 });
            list.forEach((e) => S.burst(S.bitsOf(e.type), c.x, c.y, 4, { speed: 620, s: bossEnt.home.s * 0.13, life: 900, g: 520 }));
            S.react(bossEnt, { x: S.side ? -0.8 : 0, power: 2.6, up: 1.9 });
            S.shake(20, 560);
            onBoom(c);
            S.dim(0);
            await stage.wait(330);
            list.forEach((e, i) => { e.aura = 0; S.at(i * 24, () => { e.hidden = false; play(e, ENTER_CLIP); S.at(470, () => S.dust(e.home.x, e.home.y, e.home.s * 0.7, { alpha: 0.7 })); }); });
            await stage.wait(700);
        },
        /** 보스 필살기 앞: 어두워지고 보스가 크게 부풀어요. */
        async bossRage() {
            S.dim(0.55);
            const c = S.center(bossEnt);
            bossEnt.aura = 1;
            S.zoom(1.1, 620, c);
            play(bossEnt, STAGE_CLIPS.rage);
            S.draw(640, (t, k) => { const p = S.point(bossEnt, bossEnt.rig.head[0] + 26, bossEnt.rig.head[1] - 24); drawBit('anger', p.x, p.y, bossEnt.home.s * 0.2 * (0.8 + 0.2 * Math.sin(t * 0.03)), 0, Math.min(1, k * 5)); });
            S.sheet('ring-fight', c.x, c.y, { w: bossEnt.home.s * 1.9, delay: 120, layer: crowd ? 'back' : 'front' });
            S.shake(8, 500);
            await stage.wait(600);
            S.dim(0.25);
        },
        calmDown() { bossEnt.aura = 0; S.dim(0); },
        /** 마지막 한 방: 느려지고 확 다가가요. */
        finishBlow() { const c = S.center(bossEnt); S.slow(0.22, 620); S.zoom(1.22, 760, c); S.flash('#ffffff', 0.75, 260); S.shake(18, 520); },
        /** 이겼을 때: 보스가 빛나며 쓰러지고 모두 신나게 뛰어요. */
        async win() {
            const b = bossEnt;
            const c = S.center(b);
            for (let i = 0; i < 5; i += 1) S.at(i * 130, () => { const p = S.body(b, 0.3); S.sheet(i % 2 ? 'boom-star' : 'boom-fire', p.x, p.y, { w: b.home.s * rand(0.5, 0.8) }); S.react(b, { x: rand(-1, 1), power: 0.8, white: 1 }); S.shake(8, 200); });
            S.at(660, () => { S.flash('#ffffff', 0.8, 380); S.sheet('boom-star', c.x, c.y, { w: b.home.s * 1.7 }); S.sheet('ring-star', c.x, c.y, { w: b.home.s * 2 }); S.burst(['star', 'star2', 'sparkle'], c.x, c.y, 26, { speed: 560, s: b.home.s * 0.12, life: 1100, g: 420 }); });
            b.idleK = 0;
            play(b, STAGE_CLIPS.down);
            // 카메라가 신난 우리 팀 쪽으로 다가가요.
            const up = pets.filter((e) => !e.faint);
            if (up.length) S.at(820, () => { cam.tx = up.reduce((t, e) => t + e.home.x, 0) / up.length; cam.ty = up.reduce((t, e) => t + e.home.y - e.home.s * 0.5, 0) / up.length; cam.tz = S.side ? 1.16 : 1.06; cam.tpan = S.side ? 0.6 : 0.3; });
            S.at(420, () => pets.forEach((e) => { if (!e.faint) { S.at(rand(0, 160), () => { e.win = true; play(e, WIN_CLIPS[e.species] || WIN_CLIPS.emberkit); }); } }));
        },
        /** 잠깐 신나게 뛰다가 멈춰요(기술 보기). */
        async cheer(ms) { pets.forEach((e) => { if (!e.faint) play(e, WIN_CLIPS[e.species] || WIN_CLIPS.emberkit); }); S.burst(['star', 'star2', 'sparkle'], S.center(pets[0]).x, S.center(pets[0]).y, 16, { speed: pets[0].home.s * 1.6, s: pets[0].home.s * 0.12, life: 1000, g: pets[0].home.s }); await stage.wait(ms); pets.forEach((e) => { if (!e.faint) endClip(e); }); },
        lose() { S.dim(0.4); play(bossEnt, bossClip(bossEnt.species, true), { ctx: { target: null, targets: [], quiet: true } }); },
        cutIn,
        relabel() { pets.forEach((e) => { e.label = null; }); },
        /** 대기실: 친구가 들어오고 나갈 때 무대에 세우고 빼요. */
        async addPet(m) {
            if (byId[m.id] || !alive) return byId[m.id] || null;
            const e = petEnt(m);
            e.no = pets.length + 1; e.hidden = true;
            pets.push(e); byId[m.id] = e;
            layout();
            sheetsFor([m], bossInfo, boss.type).forEach((n) => { if (!sheets[n]) loadImage(petFxUrl(n)).then((im) => { sheets[n] = im; }); });
            const im = await artOf(e.species, e.stageNo, e.shiny);
            if (!alive || byId[m.id] !== e) return null;
            e.sprite = makeSprite(im, need(e), e.shiny);
            e.hidden = false;
            void play(e, ENTER_CLIP);
            S.at(470, () => S.dust(e.home.x, e.home.y, e.home.s * 0.8, { alpha: 0.8 }));
            return e;
        },
        removePet(id) {
            const i = pets.findIndex((e) => e.id === id);
            if (i < 0) return;
            const [e] = pets.splice(i, 1);
            delete byId[id];
            endClip(e);
            pets.forEach((x, k) => { x.no = k + 1; });
            layout();
        },
        petSpot: (id) => (byId[id] ? S.center(byId[id]) : null),
        bossSpot: () => ({ ...S.center(bossEnt), s: bossEnt.home.s }),
        play, byId, bossEnt, pets,
    };
    return stage;
}

/**
 * 그림 무대를 못 쓰는 기기용: 움직임 없이 숫자·체력·미터기만 차례로 보여 줘요.
 * 전투를 끝까지 봐야 보상을 받으니, 어떤 기기에서도 전투가 끝나게 해요.
 */
export function createPlainStage({ root }) {
    let skipping = false;
    const waits = new Set();
    const wait = (ms) => (skipping ? Promise.resolve() : new Promise((resolve) => { const w = { done: () => { clearTimeout(w.id); waits.delete(w); resolve(); } }; w.id = setTimeout(w.done, ms); waits.add(w); }));
    const free = () => [...waits].forEach((w) => w.done());
    const spot = (k = 0.3) => { const r = root.getBoundingClientRect(); return { x: r.width / 2, y: r.height * k, s: 120 }; };
    const none = () => {};
    return {
        load: async () => {}, start: none, destroy: free, wait, skip() { skipping = true; free(); }, resume() { skipping = false; },
        setRole: none, setDamage: none, setAlive: none, calmDown: none, finishBlow: none, lose: none, win: async () => {}, enter: () => wait(700), bossRage: () => wait(500),
        async teamAttack(hits, { onHit = null } = {}) { for (const h of hits) { await wait(teamGap(hits.length)); if (skipping) return; if (onHit) onHit(h, spot(), true, 0, 1); } await wait(300); },
        async bossAttack({ targets, onHit = null }) { await wait(500); if (skipping) return; targets.forEach((t) => { if (onHit) onHit(t.id, spot(0.62)); }); await wait(BOSS_AFTER_MS); },
        counter(id, onHit) { if (onHit) onHit(spot()); },
        async heal(casters, targets, onEach) { targets.forEach((h) => onEach(h, spot(0.62))); await wait(500); },
        buff: () => wait(500),
        async teamUlt(ids, onBoom) { await wait(900); if (!skipping) onBoom(spot()); await wait(800); },
        bossSpot: () => spot(), petSpot: () => spot(0.62),
    };
}
