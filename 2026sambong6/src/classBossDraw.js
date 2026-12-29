/**
 * 다 같이 보스전의 자리 배치와 바닥·수정 그림. 화면의 규칙과 조작은 classBossView.js 에 있어요.
 */
import { makeClip } from './lib/petMotion.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

/** 보스가 불덩이를 뱉는 동작 */
export const SPIT_CLIP = makeClip({ dur: 1080, keys: [[320, { hd: -20, r: -9, q: 0.1, g: 0.8, wg: 26 }, 'o'], [640, { hd: -22, wg: 30 }], [720, { hd: 18, r: 11, wg: -12, q: -0.04 }, 'I'], [1080, { hd: 0, r: 0, wg: 0, g: 0, q: 0 }]] });
/** 수정을 콩 들이받는 동작 */
export const KNOCK_CLIP = makeClip({ dur: 400, hits: [180], keys: [[80, { q: 0.16, fx: -0.1, r: -6 }, 'o'], [180, { q: -0.06, fx: 0.34, z: 0.14, r: 16, hd: 12 }, 'I'], [270, { fx: 0.14, z: 0.05, r: 4 }], [400, { q: 0, fx: 0, z: 0, r: 0, hd: 0 }]] });
/** 불을 모았다가 한 바퀴 훑으며 내뿜는 동작 */
export const breathClip = (rise, sweep) => makeClip({ dur: rise + sweep + 760, keys: [[Math.min(420, rise * 0.5), { hd: -24, r: -13, wg: 40, g: 1, s: 1.06, tl: 14, q: 0.04 }, 'o'], [Math.max(rise * 0.6, rise - 130), { hd: -26, r: -15, s: 1.1 }], [rise, { hd: 16, r: 12, wg: -14, s: 1.06 }, 'i'], [rise + sweep, { hd: 10, r: 9, wg: 14 }], [rise + sweep + 760, { hd: 0, r: 0, wg: 0, g: 0, s: 1, tl: 0, q: 0 }]] });

/**
 * 자리 배치. form.kind: line 기다리는 방에 줄지어 서기 · ring 보스를 둘러싸기 · ox 좌우로 갈라서기 · help 갇힌 친구 곁으로 가기
 * 내 펫은 늘 맨 앞 가운데예요. arena 에는 바닥 그림을 그릴 자리를 적어 둬요.
 */
export function createCrowdLayout(form, arena) {
    return ({ w, h, front, pets }) => {
        const tall = w / h < 0.95;
        const my = front.length ? front[0] : 0;
        if (form.kind === 'line') return lineUp({ w, h, tall, my, pets });
        const boss = { x: w / 2, y: tall ? h * 0.54 : h * 0.72, s: tall ? Math.min(w * 0.68, h * 0.43) : Math.min(h * 0.57, w * 0.42) };
        if (form.kind === 'ox') { boss.s *= tall ? 0.72 : 0.8; boss.y -= h * (tall ? 0.035 : 0.05); }
        if (form.kind === 'help') { boss.s *= 0.84; boss.y -= h * 0.05; }
        const few = pets.length <= 7 ? 1.12 : 1; // 적게 모이면 조금 크게 세워요
        const ps = few * (tall ? Math.min(w * 0.245, h * 0.165) : Math.min(h * 0.265, w * 0.132));
        const fy = h * 0.95;
        const rx = Math.min(w / 2 - ps * 0.5, tall ? 1e4 : h * 0.98);
        const ry = tall ? h * 0.35 : h * 0.285;
        const cy = fy - ry;
        const wide = 2.3; // 보스 뒤쪽은 비워 둬요
        const yb = cy + ry * Math.cos(wide);
        const depth = (y) => 0.8 + 0.27 * clamp((y - yb) / (fy - yb), 0, 1);
        const baby = (e) => (e.stageNo === 1 ? 0.8 : 1);
        const out = [];
        const others = pets.map((_, i) => i).filter((i) => i !== my);
        const half = Math.ceil(others.length / 2);
        out[my] = { x: w / 2, y: fy, s: ps * (pets[my] && pets[my].mine ? 1.25 : 1.06) };
        // 타원 둘레를 같은 간격으로 나눠요(옆쪽에 몰리지 않게). 내 펫 둘레는 조금 넓게 비워요.
        const arc = [0]; const N = 60; const step = wide / N;
        for (let i = 1; i <= N; i += 1) { const a = (i - 0.5) * step; arc.push(arc[i - 1] + Math.hypot(rx * Math.cos(a), ry * 1.9 * Math.sin(a)) * step); }
        const angleAt = (d) => { let i = 1; while (i < N && arc[i] < d) i += 1; return (i - 1 + (d - arc[i - 1]) / (arc[i] - arc[i - 1])) * step; };
        const from = half <= 2 ? 0.27 : 0.2;
        const to = Math.min(1, 0.3 + 0.14 * half);
        others.forEach((i, k) => {
            const a = (k % 2 ? 1 : -1) * angleAt(arc[N] * lerp(from, to, half > 1 ? Math.floor(k / 2) / (half - 1) : 0));
            // 안팎으로 엇갈려 서서 서로 가리지 않게 해요
            const inn = half > 3 && Math.floor(k / 2) % 2 ? (tall ? 0.62 : 0.84) : 1;
            const y = cy + ry * Math.cos(a) * (inn < 1 && tall ? 0.94 : 1);
            out[i] = { x: w / 2 + rx * inn * Math.sin(a), y, s: ps * depth(y) * baby(pets[i]) };
        });
        if (form.kind === 'ox') {
            const cols = tall ? 3 : 4;
            pets.forEach((e, i) => {
                if (!e.side) return;
                const row = Math.floor(e.slot / cols); const col = e.slot % cols;
                const dx = tall ? w * 0.142 : Math.min(w * 0.09, ps * 0.78);
                out[i] = { x: w * (e.side === 'o' ? 0.25 : 0.75) + (col - (cols - 1) / 2) * dx + (row % 2 ? 0.22 : -0.06) * dx, y: fy - row * h * (tall ? 0.082 : 0.105), s: (ps / few) * 0.88 * (1 - row * 0.045) * baby(e) * (e.mine ? 1.15 : 1) };
            });
        }
        if (form.kind === 'help') {
            const alone = !pets.some((e) => e.trap && e.team === 1); // 한 명만 갇히면 가운데에 세워요
            const cx = alone ? [w * 0.5, w * 0.5] : [w * 0.265, w * 0.735];
            const ty = h * (tall ? 0.79 : 0.87); const R = Math.min(ps * 1.12, w * (alone ? 0.3 : 0.2));
            [0, 1].forEach((v) => {
                const team = pets.map((e, i) => [e, i]).filter(([e]) => (alone ? v === 0 : e.team === v) && !e.trap && !e.mine);
                team.forEach(([e, i], k) => { const a = lerp(-1.85, 1.85, team.length > 1 ? k / (team.length - 1) : 0.28); out[i] = { x: clamp(cx[v] + Math.sin(a) * R, ps * 0.42, w - ps * 0.42), y: ty + Math.cos(a) * R * (tall ? 0.62 : 0.34) + h * 0.01, s: ps * 0.88 * baby(e) }; });
            });
            pets.forEach((e, i) => { if (e.trap) out[i] = { x: cx[e.team], y: ty, s: ps * 1.12 }; });
            if (pets[my] && !pets[my].trap && pets[my].mine) out[my] = { x: alone ? w * 0.5 - R * 0.95 : w / 2, y: fy, s: ps * 1.12 };
        }
        Object.assign(arena, { x: w / 2, y: cy, rx: rx + ps * 0.42, ry: ry + ps * 0.2 });
        Object.assign(arena.ox, { o: { x: w * 0.25, y: tall ? h * 0.785 : h * 0.83 }, x: { x: w * 0.75, y: tall ? h * 0.785 : h * 0.83 }, rx: w * 0.235, ry: tall ? h * 0.2 : h * 0.165, tile: tall ? { top: h * 0.575, bottom: h * 0.99, w } : null });
        return { side: false, boss, pets: out };
    };
}
/** 기다리는 방: 연습 벽 앞에 단체 사진처럼 줄지어 서요. 내 펫은 앞줄 가운데예요. */
function lineUp({ w, h, tall, my, pets }) {
    const cols = tall ? 4 : Math.min(w / h > 2.2 ? 8 : 7, Math.max(4, pets.length));
    const rows = Math.max(1, Math.ceil(pets.length / cols));
    const gap = h * (tall ? 0.165 : rows > 1 ? 0.25 : 0.3);
    const ps = Math.min(h * (tall ? 0.2 : rows > 1 ? 0.4 : 0.46), (w / (cols + 0.4)) * (tall ? 1.18 : 1.05));
    const order = [my, ...pets.map((_, i) => i).filter((i) => i !== my)];
    const out = [];
    for (let r = 0; r < rows; r += 1) {
        const line = order.slice(r * cols, (r + 1) * cols);
        const dx = Math.min(w / (cols + 0.4), ps * 1.12);
        line.forEach((i, k) => {
            const side = (k % 2 ? 1 : -1) * Math.ceil(k / 2); // 가운데부터 양옆으로
            const shift = (line.length % 2 ? 0 : -0.5) + (r % 2 && line.length % 2 ? 0.5 : 0);
            out[i] = { x: clamp(w / 2 + (side + shift) * dx, ps * 0.4, w - ps * 0.4), y: h * 0.94 - r * gap, s: ps * (1 - r * 0.09) * (pets[i] && pets[i].stageNo === 1 ? 0.8 : 1) };
        });
    }
    const y = Math.max(h * 0.46, h * 0.94 - rows * gap + gap * 0.3);
    return { side: false, boss: { x: w / 2, y, s: Math.min(w * 0.6, h * (tall ? 0.36 : 0.66), y * 1.42) }, pets: out };
}
export const createArena = () => ({ x: 0, y: 0, rx: 1, ry: 1, ox: { o: { x: 0, y: 0 }, x: { x: 0, y: 0 }, rx: 1, ry: 1, tile: null } });

const flat = (S, x, y, ky = 0.42) => S.setT(1, 0, 0, ky, S.field.x + x, S.field.y + y);

/** 불덩이가 떨어질 자리(차오르는 동그라미) */
export function spitMark(S, e, ms) {
    S.draw(ms, (t, k) => {
        const g = S.ctx; const r = e.home.s * (0.72 - 0.22 * k);
        S.setT(1, 0, 0, 0.42, e.home.x, e.home.y); g.globalAlpha = Math.min(1, t / 90) * 0.95;
        g.strokeStyle = '#ff2f1f'; g.lineWidth = Math.max(3, e.home.s * 0.045); g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
        g.fillStyle = `rgba(255,50,24,${0.18 + 0.3 * k})`; g.beginPath(); g.arc(0, 0, r * k, 0, TAU); g.fill();
    }, { layer: 'under' });
}

/** 빨간 바닥이 바깥으로 차올라요. ms 전체 시간, t0 이미 지난 시간 */
export function dangerFloor(S, arena, ms, t0 = 0) {
    S.draw(ms - t0 + 500, (t1) => {
        const t = t1 + t0; const g = S.ctx; const k = clamp(t / ms, 0, 1); const a = t > ms ? 1 - (t - ms) / 500 : Math.min(1, t1 / 200);
        const ky = arena.ry / arena.rx;
        flat(S, arena.x, arena.y, ky);
        g.globalAlpha = Math.max(0, a); g.fillStyle = 'rgba(255,38,16,0.20)'; g.beginPath(); g.arc(0, 0, arena.rx, 0, TAU); g.fill();
        const r = arena.rx * (0.12 + 0.88 * k);
        const q = g.createRadialGradient(0, 0, r * 0.35, 0, 0, r); q.addColorStop(0, 'rgba(255,60,20,0.10)'); q.addColorStop(1, 'rgba(255,44,16,0.62)');
        g.fillStyle = q; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
        g.strokeStyle = '#ffe08a'; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
        g.strokeStyle = '#ff4a2a'; g.lineWidth = 6; g.setLineDash([24, 16]); g.lineDashOffset = -t * 0.05; g.beginPath(); g.arc(0, 0, arena.rx, 0, TAU); g.stroke(); g.setLineDash([]);
    }, { layer: 'under' });
}

const OX_COLOR = { o: ['#1f7bff', '#9fd0ff'], x: ['#f02c3d', '#ffb0ae'] };
/** 왼쪽 O, 오른쪽 X 바닥. st: { answer 정답이 나온 뒤 'o'·'x', off 사라지기 시작한 무대 시각 } */
export function oxFloor(S, arena, st, ms, now) {
    S.draw(ms, (t) => {
        const g = S.ctx; const a = st.off ? clamp(1 - (now() - st.off) / 420, 0, 1) : Math.min(1, t / 260);
        if (a <= 0) return;
        ['o', 'x'].forEach((side) => {
            const c = arena.ox[side]; const { rx, ry, tile } = arena.ox; const [deep, light] = OX_COLOR[side];
            const lose = st.answer && st.answer !== side; const win = st.answer === side; const beat = win ? 0.5 + 0.5 * Math.sin(now() * 0.018) : 0;
            const pop = Math.min(1, t / 320); const R = rx * (0.7 + 0.3 * (1 - (1 - pop) ** 3));
            if (tile) {
                // 앞이 넓은 바닥판
                const m = side === 'o' ? 1 : -1; const grow = 0.6 + 0.4 * (1 - (1 - pop) ** 3);
                S.setT(1, 0, 0, 1, S.field.x + tile.w / 2, S.field.y);
                const near = [-m * tile.w * 0.5, -m * 6]; const far = [-m * tile.w * 0.44, -m * 4]; const top = tile.bottom - (tile.bottom - tile.top) * grow;
                g.lineJoin = 'round'; g.beginPath(); g.moveTo(near[0] + m * 8, tile.bottom); g.lineTo(near[1], tile.bottom); g.lineTo(far[1], top); g.lineTo(far[0] + m * 8, top); g.closePath();
                g.globalAlpha = a * (lose ? 0.74 : 0.68 + 0.2 * beat); g.fillStyle = lose ? '#2b0d0a' : deep; g.fill();
                g.globalAlpha = a; g.lineWidth = 5; g.strokeStyle = lose ? '#7a2a1c' : light; g.stroke();
                flat(S, c.x, S.field.h * 0.672, 0.66);
            } else {
                flat(S, c.x, c.y, ry / rx);
                g.globalAlpha = a * (lose ? 0.72 : 0.66 + 0.2 * beat); g.fillStyle = lose ? '#2b0d0a' : deep; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
                g.globalAlpha = a; g.lineWidth = R * 0.05; g.strokeStyle = lose ? '#7a2a1c' : light; g.beginPath(); g.arc(0, 0, R * 0.965, 0, TAU); g.stroke();
            }
            g.globalAlpha = a * (lose ? 0.35 : 0.95); g.strokeStyle = lose ? '#a55a48' : '#ffffff'; g.lineCap = 'round'; g.lineWidth = R * 0.2;
            const m = R * (tile ? 0.44 : 0.46);
            if (side === 'o') { g.beginPath(); g.arc(0, 0, m, 0, TAU); g.stroke(); } else { g.beginPath(); g.moveTo(-m, -m); g.lineTo(m, m); g.moveTo(m, -m); g.lineTo(-m, m); g.stroke(); }
        });
    }, { layer: 'under' });
}

/* ---------- 수정 감옥 ---------- */

let crystalPic = null;
/** 수정 한 덩이를 미리 그려 둬요. 뒤쪽(속)과 앞쪽(겉)을 나눠서, 갇힌 친구가 그 사이에 또렷하게 보여요. */
function crystal() {
    if (crystalPic) return crystalPic;
    const make = () => { const c = document.createElement('canvas'); c.width = 360; c.height = 440; const g = c.getContext('2d'); g.lineJoin = 'round'; g.lineCap = 'round'; return { c, g }; };
    const poly = (g, pts, fill, lw = 0) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (lw) { g.strokeStyle = '#3a0828'; g.lineWidth = lw; g.stroke(); } };
    const small = (g, x, y, w, h, tilt) => { g.save(); g.translate(x, y); g.rotate(tilt); poly(g, [[0, -h], [w * 0.5, -h * 0.72], [w * 0.5, 0], [-w * 0.5, 0], [-w * 0.5, -h * 0.66]], '#d63a86'); poly(g, [[0, -h], [-w * 0.5, -h * 0.66], [-w * 0.5, 0], [-w * 0.1, 0], [-w * 0.12, -h * 0.7]], '#ff8cc0'); poly(g, [[0, -h], [w * 0.5, -h * 0.72], [w * 0.5, 0], [w * 0.2, 0], [w * 0.16, -h * 0.72]], '#8e1c62'); poly(g, [[0, -h], [w * 0.5, -h * 0.72], [w * 0.5, 0], [-w * 0.5, 0], [-w * 0.5, -h * 0.66]], null, 9); g.restore(); };
    const out = [[176, 12], [312, 104], [326, 372], [184, 430], [38, 370], [46, 98]];
    const back = make();
    small(back.g, 36, 414, 62, 190, -0.36); small(back.g, 328, 416, 66, 210, 0.34);
    const fill = back.g.createLinearGradient(0, 0, 0, 430); fill.addColorStop(0, '#f27bb6'); fill.addColorStop(0.45, '#a92a74'); fill.addColorStop(1, '#5c0f45');
    poly(back.g, out, fill, 12);
    const front = make(); const g = front.g;
    poly(g, [[176, 12], [46, 98], [38, 370], [84, 390], [96, 122]], 'rgba(255,196,226,0.50)');
    poly(g, [[176, 12], [312, 104], [326, 372], [284, 390], [270, 126]], 'rgba(120,10,80,0.45)');
    poly(g, [[176, 12], [96, 122], [270, 126]], 'rgba(255,222,238,0.42)');
    g.strokeStyle = 'rgba(255,236,246,0.75)'; g.lineWidth = 3.5; [[[96, 122], [84, 390]], [[270, 126], [284, 390]], [[96, 122], [270, 126]]].forEach(([u, v]) => { g.beginPath(); g.moveTo(...u); g.lineTo(...v); g.stroke(); });
    g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 9; g.beginPath(); g.moveTo(66, 138); g.lineTo(62, 232); g.stroke(); g.beginPath(); g.moveTo(61, 256); g.lineTo(60, 274); g.stroke();
    poly(g, out, null, 11);
    small(g, 92, 434, 52, 74, -0.14); small(g, 274, 436, 56, 84, 0.18); small(g, 186, 440, 44, 52, 0.02);
    crystalPic = { back: back.c, front: front.c };
    return crystalPic;
}
const CRACKS = [[[0.5, 0.5], [0.4, 0.6], [0.28, 0.62], [0.2, 0.74]], [[0.5, 0.5], [0.64, 0.42], [0.7, 0.3], [0.82, 0.26]], [[0.5, 0.5], [0.58, 0.66], [0.52, 0.8], [0.6, 0.92]], [[0.4, 0.6], [0.42, 0.74], [0.32, 0.86]], [[0.64, 0.42], [0.76, 0.48], [0.84, 0.6]], [[0.5, 0.5], [0.38, 0.38], [0.4, 0.22]]];
/** 갇힌 친구 e 를 감싼 수정. inner 면 친구 뒤쪽 면만 그려요. e.trap: { hp 남은 %, t 생긴 뒤 ms, shake, white } */
export function drawCrystal(S, e, inner, now) {
    const T = e.trap; const g = S.ctx; const im = crystal(); const grow = Math.min(1, T.t / 260); const s = (e.goal || e.home).s * 1.5 * (0.4 + 0.6 * grow); const w = s * 0.94; const h = w * (440 / 360);
    const dx = Math.sin(now() * 0.09) * T.shake * s * 0.05;
    S.setT(1, 0, 0, 1, e.home.x + dx, e.home.y + s * 0.07); g.globalAlpha = Math.min(1, T.t / 160);
    if (inner) { g.drawImage(im.back, -w / 2, -h, w, h); return; }
    T.shake *= 0.86;
    g.drawImage(im.front, -w / 2, -h, w, h);
    const done = 1 - T.hp / 100; const n = Math.ceil(done * CRACKS.length);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (let i = 0; i < n; i += 1) { const pts = CRACKS[i]; [['rgba(58,8,40,0.85)', s * 0.034], ['#fff2f8', s * 0.016]].forEach(([col, lw]) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); pts.forEach(([x, y], j) => { const X = (x - 0.5) * w; const Y = (y - 1) * h; if (j) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.stroke(); }); }
    if (T.white > 0.03) { g.globalAlpha = T.white * 0.5; g.globalCompositeOperation = 'lighter'; g.drawImage(im.front, -w / 2, -h, w, h); g.globalCompositeOperation = 'source-over'; T.white *= 0.82; }
    // 얼마나 깨졌는지
    const bw = s * 0.8; const bh = Math.max(7, s * 0.075); g.globalAlpha = 1;
    S.setT(1, 0, 0, 1, e.home.x - bw / 2, e.home.y - h - bh * 0.7);
    const bar = (x, y, ww, hh, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(x + hh / 2, y); g.arcTo(x + ww, y, x + ww, y + hh, hh / 2); g.arcTo(x + ww, y + hh, x, y + hh, hh / 2); g.arcTo(x, y + hh, x, y, hh / 2); g.arcTo(x, y, x + ww, y, hh / 2); g.fill(); };
    bar(-3, -3, bw + 6, bh + 6, '#3a0828'); bar(0, 0, bw, bh, '#8a3464'); if (done > 0) bar(0, 0, Math.max(bh, bw * done), bh, '#ffd92e');
}

/** 기다리는 동안 때려 보는 연습 벽. 맞으면 보스처럼 밀리고 출렁여요. */
export function drawDummy(S, B) {
    const s = B.home.s * 0.66; const x = B.home.x + B.sx * s * 1.2; const y = B.home.y - B.home.s * 0.06;
    S.drawBit('shadow', x, y, s * 1.05, 0, 0.6, { sy: 0.24 });
    S.drawBit('wall', x, y - s * (0.45 - B.sq * 0.22), s * (1 + B.sq * 0.12), (-B.rot * Math.PI) / 180, 1, { sy: 1 - B.sq * 0.5 });
}
