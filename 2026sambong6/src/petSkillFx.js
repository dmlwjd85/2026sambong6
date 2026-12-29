/**
 * 기술마다 터지는 이펙트(탐험 전투).
 * 동작표(src/lib/petMotion.js)의 fx 에 적힌 이름 하나가 여기 함수 하나예요: 이름(S, e, 값, c)
 *   S 무대 도구(src/petStage.js) · e 기술을 쓰는 펫(또는 보스) · c.target 맞는 쪽 · c.targets 맞는 쪽 모두
 * 크기는 모두 펫 키(e.home.s)나 상대 키(c.target.home.s)에 맞춰서, 휴대폰에서도 태블릿에서도 비율이 같아요.
 */

const TAU = Math.PI * 2;
const size = (e) => e.home.s;
const easeIn = (t) => t * t;
const easeOut = (t) => 1 - (1 - t) ** 3;
/** 몸의 어디로 때리는지(주먹·앞발·부리·꼬리) */
const WEAPON = { punchroo: () => 'fl', ironpaw: () => 'fr', stardrake: () => 'tail', emberkit: () => 'fr' };
/** 때리는 쪽에서 상대 몸에 닿는 자리: 주먹이나 앞발이 닿은 곳(너무 멀면 상대 몸 쪽으로 당겨요) */
const contact = (S, e, t, n = 0) => {
    const b = S.center(t);
    const part = WEAPON[e.species] && e.rig[WEAPON[e.species](n)];
    const a = part ? S.point(e, part[0], part[1]) : S.mouth(e);
    const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const r = Math.min(d, size(t) * 0.24);
    return { x: b.x + ((a.x - b.x) / d) * r, y: b.y + ((a.y - b.y) / d) * r, s: size(t) };
};
/** 보스의 한 방 크기: 막았으면 작게 터져서 막는 모습이 잘 보여요. */
const blow = (t, c) => size(t) * (c.guarded ? 0.58 : 1);
/** 보스의 한 방이 터지는 자리: 막았으면 몸 앞에서 막혀요. */
const blowAt = (S, e, t, c) => { const p = S.center(t); if (!c.guarded) return p; const b = S.center(e); const d = Math.hypot(b.x - p.x, b.y - p.y) || 1; return { ...p, x: p.x + ((b.x - p.x) / d) * size(t) * 0.42, y: p.y + ((b.y - p.y) / d) * size(t) * 0.3 }; };
/** 가까운 쪽부터 조금씩 늦게(모두 맞는 공격은 보스에서 가까운 펫부터 맞아요) */
const inTurn = (e, c, fn) => {
    const list = c.targets.slice().sort((a, b) => Math.hypot(a.home.x - e.home.x, a.home.y - e.home.y) - Math.hypot(b.home.x - e.home.x, b.home.y - e.home.y));
    list.forEach((t, i) => fn(t, (i * 190) / Math.max(1, list.length), i, list.length));
    return list;
};

/** 맞는 순간의 기본 타격감: 속성 불꽃·파편·번쩍임·밀림·멈칫. 돌려주는 값은 숫자를 띄울 자리예요. */
export function defaultImpact(S, e, t, { n = 0, last, skill, crit }) {
    const near = e.pose.p > 0.6;
    const p = near ? contact(S, e, t, skill === 2 ? 1 : n) : S.body(t, 0.12);
    const k = (last ? 1 : 0.62) * [0.46, 0.56, 0.72][skill] * (crit ? 1.32 : 1);
    const s = size(t);
    S.sheet(`hit-${e.type}`, p.x, p.y, { w: s * k, rot: S.rand(0, TAU) });
    S.glow(p.x, p.y, e.glow, s * k * 0.72, 210);
    S.burst(S.bitsOf(e.type), p.x, p.y, last ? 6 + skill * 3 + (crit ? 5 : 0) : 3, { speed: s * (0.9 + skill * 0.35), s: s * 0.075, life: 620, g: s * 1.7 });
    const push = Math.sign(S.center(t).x - S.center(e).x) || -1;
    S.react(t, { x: push, power: (last ? [0.7, 1, 1.45][skill] : 0.45) * (crit ? 1.35 : 1), white: last ? 1 : 0.6 });
    if (e.mine || S.shakeK === 1) S.shake(last ? [2.4, 4.4, 7.5][skill] * (crit ? 1.4 : 1) : 1.4, 200);
    if (near) S.hold(e, (last ? [38, 55, 80][skill] : 26) + (crit ? 30 : 0));
    S.hold(t, last ? 26 + skill * 12 + (crit ? 16 : 0) : 14);
    if (crit && last) {
        S.sheet('hit-fight', p.x, p.y, { w: s * k * 1.25, rot: S.rand(0, TAU), layer: 'back' });
        S.burst('spark', p.x, p.y, 9, { speed: s * 2.4, s: s * 0.2, life: 260, g: 0, vr: 0, drag: 3 });
        S.flash('#fff6d0', 0.26, 130);
    }
    return p;
}

/* ---------- 함께 쓰는 조각 ---------- */

/** 달리는 길에 흙먼지 */
const groundTrail = (S, e, ms, { fire = false } = {}) => {
    let next = 0;
    S.draw(ms, (t) => { if (t < next) return; next = t + [26, 40, 60][S.q]; const f = S.feet(e); S.dust(f.x + e.face * size(e) * 0.2, f.y, size(e) * 0.75, { alpha: 0.85, rate: 1.4 }); if (fire) S.sheet('fire-fire', f.x + e.face * size(e) * 0.18, f.y, { w: size(e) * S.rand(0.42, 0.66), dur: 300, layer: 'back' }); }, { layer: 'under' });
};
/** 빠르게 구르거나 돌 때 몸을 감싸는 회전선. dir 1 이면 앞으로 구르는 쪽 */
const spinLines = (S, e, ms, { r = 0.56, color = '#ffffff', dir = 1, layer = 'front', width = 0.05 } = {}) => {
    S.draw(ms, (t, k) => {
        const p = S.point(e, e.rig.foot[0], 55); const R = p.s * r; const g = S.ctx; const a = Math.sin(Math.PI * Math.min(1, k * 1.05));
        S.setT(1, 0, 0, 1, p.x, p.y);
        g.fillStyle = color;
        g.globalAlpha = a * 0.8;
        // 꼬리로 갈수록 가늘어지는 초승달 세 개
        for (let i = 0; i < 3; i += 1) {
            const st = -e.face * dir * t * 0.034 + (i * TAU) / 3; const rr = R * (1 - 0.16 * i); const len = 1.75 - i * 0.2;
            g.beginPath();
            for (let j = 0; j <= 14; j += 1) { const q = j / 14; const an = st + e.face * dir * q * len; const w = p.s * width * Math.sin(Math.PI * Math.min(1, 0.12 + q * 0.88)) * (1 - q * 0.6); g.lineTo(Math.cos(an) * (rr + w), Math.sin(an) * (rr + w)); }
            for (let j = 14; j >= 0; j -= 1) { const an = st + e.face * dir * (j / 14) * len; g.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); }
            g.closePath();
            g.fill();
        }
    }, { layer });
};
/** 기운이 한 점으로 모여요 */
const gather = (S, e, ms, spot, { r = 1 } = {}) => {
    const s = size(e) * r;
    let next = 0;
    S.draw(ms, (t, k) => {
        const c = spot();
        S.drawGlow(e.glow, c.x, c.y, s * (0.16 + 0.42 * k), 0.95);
        S.drawGlow('#ffffff', c.x, c.y, s * (0.05 + 0.2 * k), 0.95);
        if (t >= next && k < 0.86) {
            next = t + [20, 34, 60][S.q];
            const a = S.rand(0, TAU); const d = s * S.rand(0.55, 0.95); const life = 230;
            S.bit(S.pick(S.bitsOf(e.type)), c.x + Math.cos(a) * d, c.y + Math.sin(a) * d, { vx: (-Math.cos(a) * d) / (life / 1000), vy: (-Math.sin(a) * d) / (life / 1000), s: s * 0.15, s1: s * 0.03, life, vr: 8, fade: 0.1 });
        }
    });
};
/** 머리 위 불덩이 자리: 천장이 낮으면 앞쪽으로 비켜서 화면 안에 보여요. */
const orbSpot = (S, e) => { const p = S.point(e, e.rig.head[0] - 8, e.rig.head[1] - 46); const top = S.field.y * 0.3 + p.s * 0.42; if (p.y < top) { p.x -= e.face * Math.min(p.s * 0.75, (top - p.y) * 0.9); p.y = top; } return p; };
/** 채찍 모양의 점들: from → to, 가운데가 bow 만큼 휘고 길이는 g(0~1) */
const whipPath = (from, to, bow, g, n = 15) => {
    const pts = [];
    const nx = -(to.y - from.y); const ny = to.x - from.x;
    for (let i = 0; i <= n; i += 1) { const q = (i / n) * g; const b = Math.sin(Math.PI * q) * bow + Math.sin(q * 9) * 0.02; pts.push({ x: from.x + (to.x - from.x) * q + nx * b, y: from.y + (to.y - from.y) * q + ny * b }); }
    return pts;
};
/** 맞는 쪽들을 훑고 지나가는 빛줄기(보스의 불꽃·별빛 숨) */
const sweep = (S, e, c, ms, file, glow, each) => {
    const list = inTurn(e, c, () => {});
    if (!list.length) return;
    const pts = list.map((t) => ({ x: t.home.x, y: t.home.y - size(t) * 0.42 }));
    const at = (t) => { const k = Math.max(0, Math.min(0.999, (t - 150) / 210)) * (pts.length - 1); const i = Math.floor(k); const a = pts[i]; const b = pts[Math.min(pts.length - 1, i + 1)]; return { x: a.x + (b.x - a.x) * (k - i), y: a.y + (b.y - a.y) * (k - i) }; };
    let now = 0;
    S.draw(ms, (t) => { now = t; }, { layer: 'under' });
    S.beam({ from: () => S.mouth(e), to: () => at(now), file, ms, w: size(e) * (c.ult ? 0.52 : 0.38), glow, reach: 110 });
    list.forEach((t, i) => S.at(150 + (i * 210) / Math.max(1, list.length - 1 || 1), () => each(t)));
};
/** 하늘에서 떨어지는 벼락 */
const strikeBolt = (S, x, y, top, { flash = 0.3, k = 1 } = {}) => {
    const h = Math.max(60, y - top);
    S.sheet('zap-electric', x, y, { w: h * (176 / 384) * 1.06 * k, flip: Math.random() < 0.5 ? -1 : 1 });
    S.sheet('spark-electric', x, y - h * 0.06, { w: h * 0.42 * k });
    S.glow(x, y, '#ffe45c', h * 0.36, 240);
    if (flash) S.flash('#fff7c2', flash, 110);
};

/* ---------- 기술 ---------- */

export const SKILL_FX = {
    /** 몸에 기운을 둘러요 */
    aura(S, e, ms) {
        let next = 0;
        S.draw(ms, (t, k) => { e.aura = Math.sin(Math.PI * Math.min(1, k * 1.15)); if (t >= next) { next = t + [46, 80, 130][S.q]; const c = S.feet(e); S.bit(S.pick(S.bitsOf(e.type)), c.x + S.rand(-0.4, 0.4) * c.s, c.y - S.rand(0, 0.2) * c.s, { vy: -c.s * S.rand(0.9, 1.6), s: c.s * 0.14, life: 460, vr: 4 }); } }, { layer: 'under', end: () => { e.aura = 0; } });
    },
    charge(S, e, ms) { gather(S, e, ms, () => S.mouth(e), { r: e.kind === 'boss' ? 0.72 : 1 }); },
    chargeDust(S, e, ms) { groundTrail(S, e, ms); },

    /* 불냥 · 화르냥 · 염호랑 */
    ember(S, e, i, c) {
        const from = S.point(e, e.rig.tail[0], e.rig.tail[1] - 16);
        S.proj({ from, to: () => S.body(c.target, 0.1), ms: 195, arc: size(e) * (0.45 + i * 0.25), name: 'fireball', w: size(e) * 0.34, w1: size(e) * 0.5, face: true, rot: Math.PI, glow: '#ff8a2b', trail: (x, y) => S.bit('ember', x, y, { s: size(e) * 0.2, life: 260, vy: -40, rot: 0 }), onDone: (p) => S.sheet('boom-fire', p.x, p.y, { w: size(c.target) * 0.36, rate: 1.5 }) });
    },
    flameOn(S, e, ms) {
        let next = 0;
        S.draw(ms, (t, k) => {
            const p = S.feet(e); const f = Math.floor(t / 42) % 12; const a = Math.min(1, t / 80) * (k > 0.7 ? (1 - k) / 0.3 : 1);
            const y = S.center(e).y + p.s * 0.5;
            S.drawSheet('fire-fire', f, p.x, y, p.s * 1.05, { alpha: a, flip: e.face });
            S.drawSheet('fire-fire', (f + 5) % 12, p.x + e.face * p.s * 0.32, y, p.s * 0.72, { alpha: a * 0.9 });
            if (t >= next && e.pose.p > 0.06 && t < 320) { next = t + [22, 34, 60][S.q]; S.sheet('fire-fire', p.x + e.face * p.s * 0.12, y, { w: p.s * S.rand(0.42, 0.68), dur: 300, layer: 'back' }); S.ghost(e, { alpha: 0.5, ms: 220 }); }
        }, { layer: 'back' });
    },
    flameCrash(S, e, _, c) {
        const p = contact(S, e, c.target); const s = size(c.target);
        S.sheet('claw-fire', p.x, p.y, { w: s * 0.92, flip: e.face, rate: 0.95 });
        S.sheet('boom-fire', p.x, p.y, { w: s * 0.66, delay: 50, layer: 'back' });
        S.flash('#ff8a2b', 0.24, 150);
    },
    fireOrb(S, e, ms) {
        S.draw(ms, (t, k) => { const p = orbSpot(S, e); const r = p.s * (0.18 + 0.5 * easeOut(k)); S.drawGlow('#ff7a1a', p.x, p.y, r * 1.7, 0.9); S.drawSheet('boom-fire', 2 + (Math.floor(t / 50) % 2), p.x, p.y, r * 1.55, { rot: t * 0.008 }); S.drawBit('ember', p.x, p.y - r * 0.55, r * 0.9, Math.sin(t * 0.02) * 0.3, 0.9); if (Math.random() < 0.5) S.bit('ember', p.x + S.rand(-r, r), p.y + S.rand(-r, r), { vy: -90, s: p.s * 0.13, life: 280, rot: 0 }); });
    },
    fireDrop(S, e, ms, c) {
        const s = size(c.target);
        S.proj({ from: orbSpot(S, e), to: () => S.center(c.target), ms, name: 'fireball', w: size(e) * 1.05, w1: size(e) * 1.35, face: true, rot: Math.PI, glow: '#ff7a1a', ease: easeIn, trailMs: 12, trail: (x, y) => { S.sheet('fire-fire', x, y + size(e) * 0.2, { w: size(e) * 0.6, dur: 260, layer: 'back' }); S.bit('ember', x, y, { s: size(e) * 0.22, life: 320, vy: -60 }); },
            onDone: (p) => {
                S.sheet('boom-fire', p.x + s * 0.46, p.y + s * 0.2, { w: s * 0.6, delay: 110, layer: 'back' });
                S.sheet('boom-fire', p.x - s * 0.44, p.y + s * 0.02, { w: s * 0.54, delay: 160, layer: 'back' });
                S.sheet('boom-fire', p.x, p.y, { w: s * 1.24, rate: 1.12 });
                S.ring('ring-fight', c.target.home.x, c.target.home.y, s * 1.7);
                S.burst('ember', p.x, p.y, 16, { speed: s * 1.7, s: s * 0.12, life: 800, g: s * 0.8 });
                S.flash('#ffb55c', 0.42, 190);
                S.shake(11, 380);
            } });
    },

    /* 몽달 · 물보달 · 해달왕 */
    bubble(S, e, ms, c) {
        const s = size(e);
        for (let i = 0; i < 3; i += 1) S.bit('bubble', S.mouth(e).x, S.mouth(e).y, { vx: -e.face * s * S.rand(0.8, 1.6), vy: -s * S.rand(0.3, 1), s: s * 0.16, s1: s * 0.2, life: 420, sway: 30, vr: 0 });
        S.proj({ from: S.mouth(e), to: () => S.body(c.target, 0.08), ms, arc: s * 0.22, sway: s * 0.07, name: 'bubble', w: s * 0.26, w1: s * 0.82, glow: '#8fd8ff', onDone: (p) => { S.sheet('splash-water', p.x, p.y + size(c.target) * 0.12, { w: size(c.target) * 0.62, rate: 1.15 }); S.burst('drop', p.x, p.y, 9, { speed: size(c.target) * 1.1, s: size(c.target) * 0.075, vr: 0 }); } });
    },
    waterJet(S, e, ms, c) {
        const s = size(e); const b = size(c.target);
        const to = () => { const p = S.center(c.target); return { x: p.x + e.face * b * 0.12, y: p.y }; };
        S.beam({ from: () => S.mouth(e), to, file: 'beam-water', ms, w: s * 0.5, glow: '#4db8ff', reach: 70 });
        let next = 60;
        S.draw(ms, (t) => { if (t < next) return; next = t + [44, 70, 110][S.q]; const p = to(); S.sheet('splash-water', p.x, p.y + b * 0.16, { w: b * S.rand(0.4, 0.62), rate: 1.5, flip: S.pick([1, -1]) }); S.burst('drop', p.x, p.y, 3, { speed: b * 1.2, dir: e.face > 0 ? -0.6 : -2.5, spread: 2.2, s: b * 0.06, vr: 0 }); S.react(c.target, { x: -e.face, power: 0.24, white: 0.2 }); });
    },
    tideRise(S, e, ms) {
        const s = size(e);
        S.draw(ms + 60, (t, k) => {
            const q = Math.min(1, t / ms); const p = S.feet(e); const w = s * (1.1 + 2.1 * easeOut(q));
            const f = Math.floor(t / 62) % 8; const a = Math.min(1, t / 90) * (k > 0.86 ? (1 - k) / 0.14 : 1);
            S.drawSheet('wave-water', f, p.x + e.face * w * 0.10, p.y + s * 0.1, w, { flip: e.face, alpha: a });
            if (Math.random() < 0.7) S.bit('drop', p.x + S.rand(-0.4, 0.5) * w, p.y - w * S.rand(0.2, 0.6), { vx: e.face * s * 0.8, vy: -s * S.rand(0.4, 1.2), g: s * 6, s: s * 0.14, life: 420, vr: 0, rot: 0 });
        }, { layer: 'back' });
    },
    tideCrash(S, e, _, c) {
        const b = c.target.home; const s = b.s;
        S.sheet('splash-water', b.x, b.y, { w: s * 1.42, rate: 0.95 });
        S.sheet('splash-water', b.x + s * 0.34, b.y + s * 0.04, { w: s * 0.8, delay: 70, flip: -1 });
        S.sheet('splash-water', b.x - s * 0.36, b.y + s * 0.04, { w: s * 0.76, delay: 110 });
        S.sheet('swirl-water', b.x, b.y + s * 0.04, { w: s * 1.02, dur: 520, delay: 60 });
        S.burst('drop', b.x, b.y - s * 0.4, 18, { speed: s * 1.7, s: s * 0.085, g: s * 2.6, vr: 0, life: 800 });
        S.flash('#8fd8ff', 0.28, 170);
        S.shake(9, 340);
    },

    /* 싹록 · 잎사록 · 숲왕록 */
    leafCut(S, e, i, c) {
        const s = size(e);
        const from = S.point(e, e.rig.cr ? e.rig.cr[0] : e.rig.head[0], e.rig.head[1] - 14);
        S.proj({ from, to: () => S.body(c.target, 0.16), ms: 205, curve: [0.26, -0.22, 0.1][i % 3], name: i % 2 ? 'leaf2' : 'leaf', w: s * 0.42, w1: s * 0.56, vr: 30, glow: '#8be04e', trail: (x, y) => S.bit('leaf2', x, y, { s: s * 0.15, life: 260, vr: 8 }), onDone: (p) => S.sheet('slash-grass', p.x, p.y, { w: size(c.target) * 0.62, rot: S.rand(-0.8, 0.8), flip: i % 2 ? 1 : -1 }) });
    },
    vine(S, e, i, c) {
        const s = size(e); const from = S.point(e, e.rig.fl[0] - 6, 94);
        S.dust(from.x, from.y, s * 0.6);
        S.whip(330, (k) => { const to = S.body(c.target, 0); const g = k < 0.24 ? easeOut(k / 0.24) : k < 0.62 ? 1 : 1 - easeIn((k - 0.62) / 0.38) * 0.75; const bow = (i % 2 ? -1 : 1) * e.face * (0.55 * (1 - Math.min(1, k / 0.26)) - 0.12 * Math.sin(k * 14)); return whipPath(from, to, bow, g); }, { w: s * 0.15 });
        S.at(75, () => { const p = S.body(c.target, 0.08); S.sheet('slash-grass', p.x, p.y, { w: size(c.target) * 0.78, rot: i % 2 ? 0.9 : -0.6, flip: i % 2 ? 1 : -1 }); });
    },
    roots(S, e, _, c) {
        const s = size(e); const b = c.target.home; const f = S.feet(e);
        S.ring('ring-steel', f.x, f.y, s * 1.9);
        S.dust(f.x, f.y, s * 1.3);
        // 땅이 보스 쪽으로 갈라져 가요
        for (let i = 1; i <= 4; i += 1) S.at(i * 22, () => { const x = S.lerp(f.x, b.x, i / 5); const y = S.lerp(f.y, b.y, i / 5); S.dust(x, y, s * 0.7); S.burst(['leaf', 'pebble'], x, y, 3, { speed: s * 2, dir: -1.57, spread: 1.2, s: s * 0.16 }); });
        S.sheet('root-grass', b.x, b.y + b.s * 0.03, { w: b.s * 1.42, layer: 'back', delay: 90, flip: -1 });
        S.sheet('root-grass', b.x, b.y + b.s * 0.06, { w: b.s * 1.3, delay: 120 });
        S.at(130, () => { S.dust(b.x, b.y, b.s * 1.2); S.burst(['petal', 'leaf', 'leaf2'], b.x, b.y - b.s * 0.3, 18, { speed: b.s * 1.3, s: b.s * 0.085, g: b.s * 0.5, life: 1100, drag: 1.8 }); S.shake(8, 420); });
    },

    /* 찌릿부 · 번쩍부엉 · 뇌신부엉 */
    peck(S, e, i, c) {
        const p = S.mouth(e); const s = size(c.target);
        S.sheet('spark-electric', p.x, p.y, { w: s * (0.42 + 0.14 * i), rot: S.rand(0, 6) });
        S.burst('feather', p.x, p.y, 2, { speed: s * 0.7, s: s * 0.09, g: s * 0.6, life: 760, drag: 2 });
    },
    feather(S, e, i, c) {
        const s = size(e); const p = S.center(e);
        S.proj({ from: { x: p.x + (i - 2) * s * 0.16, y: p.y - Math.abs(i - 2) * s * 0.08 }, to: () => { const q = S.center(c.target); return { x: q.x + (i - 2) * size(c.target) * 0.06, y: q.y + (i - 2) * size(c.target) * 0.1 }; }, ms: 185, curve: (i - 2) * 0.13, name: 'feather', w: s * 0.44, face: true, rot: Math.PI * 0.25 + Math.PI / 2, glow: '#ffd83a', trail: (x, y) => S.bit('bolt', x, y, { s: s * 0.13, life: 180, vr: 3 }), onDone: (q) => S.sheet('spark-electric', q.x, q.y, { w: size(c.target) * 0.34, rate: 1.4, rot: S.rand(0, 6) }) });
    },
    storm(S, e, ms, c) {
        const b = c.target.home; const s = b.s; const y = Math.max(S.field.y + s * 0.12, b.y - s * 1.08);
        S.dim(0.38);
        S.at(ms, () => S.dim(0));
        S.draw(ms + 140, (t, k) => { const a = Math.min(1, t / 130) * (k > 0.8 ? (1 - k) / 0.2 : 1); const f = (t % 104 < 44 && t > 200) ? 1 : 0; S.drawSheet('cloud-storm', f, b.x + s * 0.18, y + Math.sin(t * 0.01) * 3, s * 1.02, { alpha: a, flip: -1 }); S.drawSheet('cloud-storm', 1 - f, b.x - s * 0.16, y - s * 0.05, s * 1.12, { alpha: a }); });
        [260, 360, 470].forEach((at, i) => S.at(at, () => strikeBolt(S, b.x + [-0.16, 0.18, 0][i] * s, b.y + s * 0.02, y, { flash: i === 2 ? 0.42 : 0.24, k: i === 2 ? 1.25 : 1 })));
    },

    /* 눈토 · 서리토 · 빙설토 */
    snowball(S, e, ms, c) {
        const s = size(e);
        S.proj({ from: S.point(e, e.rig.fr[0] - 16, e.rig.fr[1] - 22), to: () => S.body(c.target, 0.1), ms, arc: s * 0.5, name: 'snowball', w: s * 0.34, w1: s * 0.52, vr: 12, glow: '#d8f1ff', trail: (x, y) => S.bit('flake', x, y, { s: s * 0.14, life: 300 }), onDone: (p) => { S.sheet('boom-ice', p.x, p.y, { w: size(c.target) * 0.56, rate: 1.25 }); S.burst(['flake', 'snowball'], p.x, p.y, 9, { speed: size(c.target) * 1.1, s: size(c.target) * 0.065 }); } });
    },
    iceKick(S, e, _, c) {
        const p = contact(S, e, c.target); const s = size(c.target);
        S.sheet('ice-ice', p.x, p.y + s * 0.26, { w: s * 0.74, rate: 2.1 });
        S.burst('shard', p.x, p.y, 14, { speed: s * 1.9, dir: e.face > 0 ? Math.PI : 0, spread: 2.4, s: s * 0.1, g: s * 1.8, life: 620 });
        S.ring('ring-steel', p.x, p.y, s * 0.8, { flat: 0.9, layer: 'front' });
    },
    blizzard(S, e, ms, c) {
        const F = S.field; const b = c.target.home; let next = 0;
        S.sheet('swirl-ice', b.x, b.y + b.s * 0.03, { w: b.s * 0.98, dur: ms + 160, delay: 120, layer: 'back' });
        S.draw(ms, (t) => { if (t < next) return; next = t + [16, 30, 60][S.q]; for (let i = 0; i < 2; i += 1) S.bit(Math.random() < 0.7 ? 'flake' : 'snowball', F.x + F.w * S.rand(0.3, 1.1), F.y + F.h * S.rand(-0.1, 0.9), { vx: -F.w * S.rand(0.9, 1.6), vy: F.h * S.rand(0.1, 0.5), s: b.s * S.rand(0.03, 0.08), s1: b.s * 0.04, life: 620, vr: 6, alpha: 0.9 }); }, { layer: 'under' });
    },
    clones(S, e, ms) {
        const o = {};
        S.draw(ms, (t, k) => { for (let i = 3; i >= 1; i -= 1) { Object.assign(o, e.pose); o.p = Math.max(0, e.pose.p - i * 0.15); o.z = 0.34 * Math.abs(Math.sin(t * 0.0165 + i * 1.1)); o.fx = 0; const keep = e.home.y; e.home.y = keep + [0, -0.34, 0.26, -0.1][i] * size(e); S.drawBody(e, o, 0.6 * Math.min(1, t / 100) * (k > 0.8 ? (1 - k) / 0.2 : 1), { white: 0.7 }); e.home.y = keep; } }, { layer: 'back' });
    },
    iceRise(S, e, _, c) {
        const b = c.target.home;
        S.sheet('ice-ice', b.x, b.y + b.s * 0.06, { w: b.s * 1.36, rate: 1.9 });
        S.sheet('ice-ice', b.x, b.y - b.s * 0.02, { w: b.s * 1.5, rate: 1.9, layer: 'back', flip: -1 });
        S.at(175, () => { const p = S.center(c.target); S.burst(['shard', 'flake'], p.x, p.y, 20, { speed: b.s * 1.8, s: b.s * 0.1, g: b.s * 1.6, life: 780 }); S.flash('#d8f1ff', 0.36, 160); S.shake(8, 300); });
    },

    /* 돌북 · 바위북 · 산악북 */
    pebble(S, e, i, c) {
        const s = size(e); const from = S.point(e, e.rig.fl[0] - 8 + i * 12, 92);
        S.dust(from.x, from.y, s * 0.5, { rate: 1.5 });
        S.proj({ from, to: () => S.body(c.target, 0.14), ms: 180 + i * 14, arc: s * (0.42 + 0.14 * i), name: i === 2 ? 'boulder' : 'pebble', w: s * (0.26 + 0.07 * i), w1: s * (0.32 + 0.1 * i), vr: 16, onDone: (p) => { S.burst('pebble', p.x, p.y, 4, { speed: size(c.target) * 1.1, s: size(c.target) * 0.055 }); S.sheet('boom-dirt', p.x, p.y, { w: size(c.target) * (0.22 + 0.07 * i), rate: 1.7 }); } });
    },
    rollDust(S, e, ms) { groundTrail(S, e, ms); spinLines(S, e, ms + 40, { color: '#fff3d6' }); let next = 0; S.draw(ms, (t) => { if (t < next) return; next = t + 30; S.ghost(e, { alpha: 0.35, ms: 150 }); const f = S.feet(e); S.burst('pebble', f.x, f.y, 1, { speed: size(e) * 1.6, dir: e.face > 0 ? -0.7 : -2.4, spread: 0.8, s: size(e) * 0.12 }); }, { layer: 'under' }); },
    rollCrash(S, e, _, c) {
        const p = contact(S, e, c.target); const s = size(c.target);
        S.sheet('boom-dirt', p.x, p.y, { w: s * 0.86, rate: 1.15 });
        S.dust(c.target.home.x, c.target.home.y, s * 1.2);
        S.burst(['pebble', 'boulder'], p.x, p.y, 9, { speed: s * 1.5, s: s * 0.085, g: s * 2.4 });
        S.react(c.target, { x: Math.sign(c.target.home.x - e.home.x) || -1, power: 1.1 });
        S.shake(9, 320);
    },
    quake(S, e, _, c) {
        const s = size(e); const f = S.feet(e); const b = c.target.home;
        S.ring('ring-rock', f.x, f.y, s * 3); S.dust(f.x, f.y, s * 2.1);
        S.draw(1000, (t, k) => S.drawBit('crack', f.x, f.y, s * 1.7 * Math.min(1, t / 60), 0, k > 0.7 ? (1 - k) / 0.3 : 0.95, { sy: 0.34 }), { layer: 'under' });
        for (let i = 1; i <= 4; i += 1) S.at(i * 14, () => S.dust(S.lerp(f.x, b.x, i / 5), S.lerp(f.y, b.y, i / 5), s * 0.95));
        S.draw(950, (t, k) => S.drawBit('crack', b.x, b.y, b.s * 1.15 * Math.min(1, t / 70), 0.6, k > 0.7 ? (1 - k) / 0.3 : 0.9, { sy: 0.32 }), { layer: 'under', delay: 50 });
        S.sheet('rock-rock', b.x, b.y - b.s * 0.02, { w: b.s * 1.4, layer: 'back', delay: 40, flip: -1 });
        S.sheet('rock-rock', b.x, b.y + b.s * 0.07, { w: b.s * 1.22, delay: 60 });
        S.at(70, () => { S.dust(b.x, b.y, b.s * 1.5); S.burst(['pebble', 'boulder'], b.x, b.y - b.s * 0.1, 14, { speed: b.s * 1.8, dir: -1.57, spread: 2.2, s: b.s * 0.085, g: b.s * 3 }); });
        S.shake(15, 620);
    },

    /* 별룡이 · 은하룡 · 삼봉성룡 */
    stardust(S, e, _, c) {
        const s = size(e);
        for (let i = 0; i < [10, 7, 4][S.q]; i += 1) S.proj({ from: () => { const p = S.center(e); return { x: p.x + S.rand(-0.3, 0.3) * s, y: p.y - s * S.rand(0.1, 0.4) }; }, to: () => S.body(c.target, 0.24), ms: S.rand(200, 260), delay: i * 14, arc: s * S.rand(0.1, 0.5), curve: S.rand(-0.25, 0.25), name: ['star', 'star2', 'sparkle'][i % 3], w: s * S.rand(0.16, 0.3), vr: 12, glow: i % 2 ? '#ffe96b' : '#b98cff', trail: (x, y) => S.bit('sparkle', x, y, { s: s * 0.1, life: 320, add: true }), onDone: (p) => S.bit('sparkle', p.x, p.y, { s: s * 0.34, s1: 0, life: 200, add: true }) });
    },
    cometTrail(S, e, ms) {
        let next = 0;
        spinLines(S, e, ms, { color: '#ffe96b', r: 0.6, width: 0.06 });
        S.draw(ms, (t) => { const p = S.point(e, e.rig.tail[0], e.rig.tail[1]); S.drawGlow('#ffe96b', p.x, p.y, p.s * 0.42, 0.95); if (t >= next) { next = t + [13, 24, 44][S.q]; S.bit(S.pick(['star', 'star2', 'sparkle']), p.x, p.y, { s: p.s * S.rand(0.16, 0.3), life: 380, vr: 6, vy: 30 }); S.ghost(e, { alpha: 0.32, ms: 170 }); } });
    },
    cometHit(S, e, _, c) {
        const p = contact(S, e, c.target); const s = size(c.target);
        S.sheet('slash-star', p.x, p.y, { w: s * 1.12, flip: e.face, rot: -0.5 * e.face });
        S.sheet('slash-star', p.x, p.y, { w: s * 0.8, flip: -e.face, rot: 0.7, delay: 50 });
        S.sheet('ring-star', p.x, p.y, { w: s * 0.95 });
        S.burst(['star', 'star2'], p.x, p.y, 11, { speed: s * 1.6, s: s * 0.09, g: s * 1.2, life: 760 });
    },
    starBeam(S, e, ms, c) {
        const s = size(e); const b = size(c.target); let next = 40;
        const to = () => { const p = S.center(c.target); return { x: p.x, y: p.y - b * 0.02 }; };
        S.flash('#c9a2ff', 0.28, 200);
        S.beam({ from: () => S.mouth(e), to, file: 'beam-star', ms, w: s * 0.78, glow: '#9257ef', reach: 80 });
        S.draw(ms, (t) => { if (t < next) return; next = t + [34, 60, 100][S.q]; const p = to(); S.sheet('hit-star', p.x + S.rand(-0.1, 0.1) * b, p.y + S.rand(-0.1, 0.1) * b, { w: b * S.rand(0.4, 0.62), rot: S.rand(0, 6), rate: 1.4 }); S.burst(['star', 'star2', 'sparkle'], p.x, p.y, 3, { speed: b * 1.5, s: b * 0.075, g: b * 0.8 }); S.react(c.target, { x: -e.face, power: 0.26, white: 0.25 }); S.shake(5, 150); });
    },

    /* 펀치루 · 권투루 · 챔피루 */
    jab(S, e) {
        const g = e.rig.fl; const p = S.point(e, g[0], g[1]);
        S.sheet('ring-fight', p.x - e.face * size(e) * 0.1, p.y, { w: size(e) * 0.8, rate: 1.4 });
        S.burst('spark', p.x, p.y, 5, { speed: size(e) * 4.2, dir: e.face > 0 ? Math.PI : 0, spread: 1.3, s: size(e) * 0.34, g: 0, life: 170, vr: 0, drag: 4 });
    },
    bigFist(S, e, _, c) {
        const s = size(e); const g = e.rig.fr;
        S.proj({ from: () => S.point(e, g[0], g[1]), to: () => contact(S, e, c.target, 1), ms: 60, name: 'fist', w: s * 0.5, w1: s * 0.85, flip: e.face, glow: '#ff5a3c', onDone: (p) => {
            const b = size(c.target);
            S.draw(230, (t, k) => S.drawBit('fist', p.x - e.face * b * 0.1 * easeOut(k), p.y, s * (0.86 + 0.3 * easeOut(k)), 0, (1 - k) ** 1.6, { flip: e.face }));
            S.sheet('ring-fight', p.x, p.y, { w: b * 1.05 });
            S.burst('spark', p.x, p.y, 10, { speed: b * 3, dir: e.face > 0 ? Math.PI : 0, spread: 1.7, s: b * 0.2, g: 0, life: 230, vr: 0, drag: 3 });
            S.react(c.target, { x: -e.face, power: 1.2 });
            S.shake(9, 300);
        } });
    },
    uppercut(S, e, _, c) {
        const p = contact(S, e, c.target, 1); const s = size(c.target);
        S.sheet('slash-fight', p.x, p.y - s * 0.1, { w: s * 1.2, rot: e.face > 0 ? -1.2 : 1.2, flip: e.face });
        S.sheet('hit-fight', p.x, p.y, { w: s * 1.02, delay: 20 });
        S.ring('ring-fight', c.target.home.x, c.target.home.y, s * 1.5);
        S.burst(['star', 'spark'], p.x, p.y, 13, { speed: s * 2, dir: -1.57, spread: 1.5, s: s * 0.12, g: s * 2, life: 760 });
        S.react(c.target, { x: -e.face * 0.5, power: 1.2, up: 2.1 });
        S.flash('#fff1a8', 0.36, 150);
        S.shake(11, 380);
    },

    /* 방울 · 응원방울 · 함성방울 */
    chime(S, e, i, c) {
        const s = size(e); const p = S.mouth(e);
        S.sheet('ring-wind', p.x, p.y + s * 0.1, { w: s * 1.7, rate: 1.1 });
        S.bit('bell', p.x, p.y - s * 0.25, { vy: -s * 0.5, s: s * 0.34, s1: s * 0.3, rot: i ? 0.3 : -0.3, vr: i ? -5 : 5, life: 320 });
        for (let k = 0; k < 3; k += 1) S.proj({ from: { x: p.x, y: p.y }, to: () => S.body(c.target, 0.16), ms: 215, delay: k * 22, sway: s * 0.12, curve: (k - 1) * 0.2, name: 'note', w: s * 0.3, w1: s * 0.4, glow: '#6ff0db', onDone: (q) => S.sheet('ring-wind', q.x, q.y, { w: size(c.target) * 0.4, rate: 1.4 }) });
    },
    whirl(S, e, ms, c) {
        const s = size(e); const b = c.target.home; let next = 0;
        S.draw(ms, (t, k) => {
            const q = easeIn(Math.max(0, Math.min(1, (t - 90) / 200))); const f = S.feet(e);
            const x = S.lerp(f.x - e.face * s * 0.3, b.x, q); const y = S.lerp(f.y, b.y + b.s * 0.03, q); const w = S.lerp(s * 0.85, b.s * 1.02, q);
            const a = Math.min(1, t / 80) * (k > 0.84 ? (1 - k) / 0.16 : 1);
            S.drawSheet('swirl-wind', Math.floor(t / 36) % 12, x, y, w * (0.9 + 0.1 * Math.sin(t * 0.03)), { alpha: a, flip: e.face });
            if (t >= next) { next = t + [26, 44, 80][S.q]; const an = t * 0.02; S.bit(S.pick(['ribbon', 'note', 'leaf2']), x + Math.cos(an) * w * 0.4, y - w * S.rand(0.1, 1), { vx: -Math.sin(an) * w * 2, vy: -w * 0.5, s: w * 0.13, life: 340, vr: 8 }); if (q >= 1) S.react(c.target, { x: Math.sin(t * 0.05), power: 0.3, white: 0.12 }); }
        });
    },
    cheerStorm(S, e, ms, c) {
        const s = size(e); const b = c.target.home;
        [0, 100, 200].forEach((d, i) => S.at(d, () => { const p = S.mouth(e); S.sheet('ring-wind', p.x, p.y, { w: s * (1.6 + i * 0.5) }); S.burst(['note', 'star'], p.x, p.y, 4, { speed: s * 2.4, dir: e.face > 0 ? Math.PI + 0.5 : -0.5, spread: 1.4, s: s * 0.22, g: -40, life: 600 }); }));
        S.sheet('swirl-wind', b.x, b.y + b.s * 0.05, { w: b.s * 1.3, dur: ms, delay: 120 });
        S.sheet('swirl-wind', b.x, b.y, { w: b.s * 1.0, dur: ms - 60, delay: 160, flip: -1, layer: 'back' });
        [270, 380, 500].forEach((d, i) => { const x = b.x + [-0.22, 0.2, 0][i] * b.s; S.proj({ from: { x, y: b.y - b.s * 1.35 }, to: { x, y: b.y - b.s * 0.55 }, ms: 130, delay: d - 130, name: 'bell', w: b.s * (0.26 + i * 0.05), rot: [-0.25, 0.25, 0][i], ease: easeIn, glow: '#ffd83a', onDone: (p) => { S.draw(170, (t, k) => S.drawBit('bell', p.x, p.y - b.s * 0.12 * easeOut(k), b.s * (0.26 + i * 0.05), Math.sin(t * 0.06) * 0.4, 1 - k)); S.sheet('ring-wind', p.x, p.y, { w: b.s * 0.7 }); S.burst(['note', 'star'], p.x, p.y, 5, { speed: b.s * 1.2, s: b.s * 0.08 }); } }); });
    },

    /* 철뭉 · 갑옷뭉 · 성벽뭉 */
    pawStamp(S, e, _, c) {
        const p = contact(S, e, c.target); const s = size(c.target); const rot = S.rand(-0.2, 0.2);
        S.draw(470, (t, k) => { const q = Math.min(1, t / 70); S.drawBit('paw', p.x, p.y, s * S.lerp(0.95, 0.5, easeIn(q)), rot, k > 0.62 ? (1 - k) / 0.38 : Math.min(1, 0.4 + q)); });
        S.sheet('ring-steel', p.x, p.y, { w: s * 0.85, delay: 50 });
        S.sheet('spark-steel', p.x, p.y, { w: s * 0.55, delay: 40 });
        S.dust(c.target.home.x, c.target.home.y, s * 0.9);
        S.shake(7, 260);
    },
    bodySlam(S, e, _, c) {
        const p = contact(S, e, c.target); const s = size(c.target);
        S.sheet('ring-steel', p.x, p.y, { w: s * 1.15 });
        S.sheet('spark-steel', p.x, p.y, { w: s * 0.85 });
        S.burst(['steel', 'spark'], p.x, p.y, 8, { speed: s * 1.9, dir: e.face > 0 ? Math.PI : 0, spread: 2.2, s: s * 0.13, g: s * 1.6 });
        S.dust(c.target.home.x + e.face * s * 0.2, c.target.home.y, s * 1.05);
        S.react(c.target, { x: -e.face, power: 1.5 });
        S.shake(10, 340);
    },
    wallFall(S, e, ms, c) {
        const b = c.target.home; const s = b.s; let landed = false;
        const w = s * 0.98;
        S.draw(ms, (t, k) => { S.drawBit('shadow', b.x, b.y, s * (0.4 + 0.7 * k), 0, 0.7 * k, { sy: 0.26 }); }, { layer: 'under' });
        S.draw(ms + 520, (t) => {
            const q = Math.min(1, t / ms); const y0 = b.y - s * 1.9; const y1 = b.y - w * 0.46;
            if (q < 1) { S.drawBit('wall', b.x, S.lerp(y0, y1, easeIn(q)), w, 0.05 * Math.sin(t * 0.02), Math.min(1, q * 4)); return; }
            if (!landed) {
                landed = true;
                S.dust(b.x, b.y, s * 1.8, { layer: 'front' });
                S.ring('ring-steel', b.x, b.y, s * 2);
                S.burst(['pebble', 'boulder'], b.x, b.y - s * 0.1, 14, { speed: s * 1.7, dir: -1.57, spread: 2.6, s: s * 0.09, g: s * 3 });
                S.draw(800, (z, r) => S.drawBit('crack', b.x, b.y, s * 1.35, 0.3, r > 0.6 ? (1 - r) / 0.4 : 0.95, { sy: 0.32 }), { layer: 'under' });
                c.target.vsq += 9;
                S.shake(16, 520);
            }
            const u = (t - ms) / 520; const bounce = Math.sin(Math.min(1, u * 3.2) * Math.PI) * 0.03;
            S.drawBit('wall', b.x, y1 + w * 0.03 - bounce * s, w * (1 + bounce * 0.6), 0, u > 0.52 ? Math.max(0, (1 - u) / 0.48) : 1, { sy: 1 - bounce });
        });
    },

    /* 하뜨 · 하트솜 · 치유솜 */
    heartShot(S, e, i, c) {
        const s = size(e); const p = S.mouth(e);
        for (let k = 0; k < 3; k += 1) S.proj({ from: { x: p.x, y: p.y }, to: () => S.body(c.target, 0.15), ms: 225, delay: k * 20, sway: s * 0.13, curve: (k - 1) * 0.24, name: k === 1 ? 'heart2' : 'heart', w: s * 0.22, w1: s * (0.38 + 0.08 * i), glow: '#ff9cc8', trail: (x, y) => S.bit('heart', x, y, { s: s * 0.11, life: 260, rot: 0, vr: 0, vy: -30 }), onDone: (q) => { S.sheet('ring-heal', q.x, q.y, { w: size(c.target) * 0.42, rate: 1.4 }); S.burst('heart', q.x, q.y, 3, { speed: size(c.target) * 0.8, s: size(c.target) * 0.07, vr: 1 }); } });
    },
    cotton(S, e, ms, c) {
        const s = size(e); const b = size(c.target);
        S.proj({ from: () => S.mouth(e), to: () => S.center(c.target), ms, arc: s * 0.25, name: 'cotton', w: s * 0.4, w1: s * 1.35, vr: 7, glow: '#ffc6de', trail: (x, y) => S.bit('puff', x, y, { s: s * 0.24, life: 340, vr: 2 }), onDone: (p) => { S.sheet('boom-heal', p.x, p.y, { w: b * 1.02, rate: 1.05 }); S.sheet('dust-heal', c.target.home.x, c.target.home.y, { w: b * 1.4, layer: 'under' }); S.burst(['puff', 'heart'], p.x, p.y, 12, { speed: b * 1.2, s: b * 0.12, g: b * 0.6, life: 820, drag: 2, vr: 3 }); c.target.vsq += 8; S.shake(6, 260); } });
    },
    healRay(S, e, ms, c) {
        const b = c.target.home; const s = b.s; const top = Math.min(S.field.y - 40, b.y - s * 1.7); let next = 0;
        S.dim(0.3); S.at(ms, () => S.dim(0));
        S.beam({ from: () => ({ x: b.x, y: top }), to: () => ({ x: b.x, y: b.y - s * 0.04 }), file: 'beam-heal', ms, w: s * 0.62, glow: '#ff86b8', reach: 90 });
        S.ring('ring-heal', b.x, b.y, s * 1.5, { delay: 80 }); S.ring('ring-heal', b.x, b.y, s * 1.8, { delay: 260 });
        S.draw(ms, (t) => { if (t < next) return; next = t + [26, 48, 90][S.q]; S.bit(S.pick(['heart', 'heart2', 'sparkle']), b.x + S.rand(-0.42, 0.42) * s, b.y - S.rand(0, 0.3) * s, { vy: -s * S.rand(1, 2), s: s * S.rand(0.06, 0.12), life: 520, rot: 0, sway: 40 }); });
        S.flash('#ffd3e6', 0.26, 220);
    },

    /* 막기 */
    guardFire(S, e) { const f = S.feet(e); const s = size(e); S.sheet('fire-fire', f.x, f.y + s * 0.04, { w: s * 1.5, dur: 420, layer: 'back' }); S.sheet('fire-fire', f.x - e.face * s * 0.35, f.y + s * 0.05, { w: s * 0.8, dur: 360 }); S.burst('ember', f.x, f.y - s * 0.4, 7, { speed: s * 2, s: s * 0.18, rot: 0 }); },
    guardBubble(S, e) { const p = S.center(e); const s = size(e); S.sheet('shield-water', p.x, p.y, { w: s * 1.5 }); S.burst('drop', p.x - e.face * s * 0.5, p.y, 6, { speed: s * 1.8, s: s * 0.16, vr: 0 }); },
    guardVine(S, e) { const f = S.feet(e); const s = size(e); S.sheet('root-grass', f.x - e.face * s * 0.25, f.y + s * 0.05, { w: s * 1.45, rate: 1.7 }); S.burst(['leaf', 'leaf2'], f.x, f.y - s * 0.5, 7, { speed: s * 1.8, s: s * 0.2 }); },
    guardBlink(S, e) { const p = S.center(e); const s = size(e); S.sheet('spark-electric', p.x, p.y, { w: s * 1.25 }); S.burst('feather', p.x, p.y, 4, { speed: s * 1.2, s: s * 0.24, g: s, life: 700, drag: 2 }); S.at(180, () => { const q = S.center(e); S.sheet('spark-electric', q.x, q.y, { w: s * 1.1, rate: 1.4 }); }); },
    guardIce(S, e) { const f = S.feet(e); const s = size(e); S.sheet('ice-ice', f.x - e.face * s * 0.2, f.y + s * 0.05, { w: s * 1.35, rate: 1.7 }); S.at(210, () => { const p = S.center(e); S.burst(['shard', 'flake'], p.x, p.y, 7, { speed: s * 2, s: s * 0.17 }); }); },
    guardShell(S, e) { const p = S.center(e); const s = size(e); S.sheet('shield-rock', p.x, p.y + s * 0.06, { w: s * 1.5 }); S.burst('spark', p.x - e.face * s * 0.4, p.y, 6, { speed: s * 3.4, s: s * 0.3, g: 0, life: 220, vr: 0 }); },
    guardStar(S, e) { const p = S.center(e); const s = size(e); S.sheet('shield-star', p.x, p.y, { w: s * 1.55 }); S.burst(['star2', 'sparkle'], p.x, p.y, 7, { speed: s * 1.8, s: s * 0.18, g: 0 }); },
    guardFist(S, e) { const p = S.point(e, e.rig.fl[0], e.rig.fl[1]); const s = size(e); S.sheet('hit-fight', p.x, p.y, { w: s * 0.85 }); S.sheet('ring-fight', p.x, p.y, { w: s * 1.1 }); },
    guardWind(S, e) { const f = S.feet(e); const s = size(e); S.sheet('swirl-wind', f.x, f.y + s * 0.05, { w: s * 1.15, dur: 430 }); for (let i = 0; i < 2; i += 1) S.bit('gust', f.x - e.face * s * (0.5 - 0.7 * i), f.y - s * (0.28 + 0.4 * i), { vx: e.face * s * (2.6 + i), s: s * 0.34, s1: s * 0.4, rot: 0, life: 300, flip: -e.face, alpha: 0.85 }); },
    guardSteel(S, e) { const p = S.point(e, e.rig.fr[0] - 10, e.rig.fr[1]); const s = size(e); S.sheet('shield-steel', S.center(e).x, S.center(e).y, { w: s * 1.6 }); S.sheet('spark-steel', p.x, p.y, { w: s * 0.9 }); S.shake(4, 160); },
    guardCotton(S, e) { const p = S.center(e); const s = size(e); S.sheet('shield-heal', p.x, p.y, { w: s * 1.5 }); S.sheet('dust-heal', p.x, p.y + s * 0.4, { w: s * 1.5 }); S.burst('puff', p.x, p.y, 6, { speed: s * 1.4, s: s * 0.24, drag: 2 }); },

    /* 보스 */
    bossClaw(S, e, _, c) { const t = c.target; if (!t) return; const p = blowAt(S, e, t, c); const s = blow(t, c); S.sheet(e.type === 'fire' ? 'claw-fire' : 'claw-fire', p.x, p.y, { w: s * 2.3, flip: e.face }); S.sheet('boom-fire', p.x, p.y, { w: s * 1.5, layer: 'back', delay: 40 }); S.burst(S.bitsOf(e.type), p.x, p.y, 9, { speed: s * 2.6, s: s * 0.24 }); },
    bossFlame(S, e, ms, c) { sweep(S, e, c, ms, 'beam-fire', '#ff7a1a', (t) => { S.sheet('fire-fire', t.home.x, t.home.y + size(t) * 0.04, { w: size(t) * (c.ult ? 1.7 : 1.35), dur: 520 }); S.burst('ember', t.home.x, t.home.y - size(t) * 0.4, 3, { speed: size(t) * 2, s: size(t) * 0.2, rot: 0 }); }); S.flash('#ff7a1a', c.ult ? 0.4 : 0.22, 260); },
    bossJet(S, e, ms, c) { const t = c.target; if (!t) return; const to = () => S.center(t); S.beam({ from: () => S.mouth(e), to, file: 'beam-water', ms, w: size(e) * 0.26, glow: '#4db8ff', reach: 90 }); S.at(90, () => { const p = to(); S.sheet('splash-water', p.x, p.y + size(t) * 0.45, { w: blow(t, c) * 2.2 }); S.burst('drop', p.x, p.y, 9, { speed: size(t) * 2.4, s: size(t) * 0.2, vr: 0 }); }); },
    bossTide(S, e, ms, c) {
        const F = S.field; const b = e.home; const list = c.targets; if (!list.length) return;
        const far = list.reduce((m, t) => (Math.hypot(t.home.x - b.x, t.home.y - b.y) > Math.hypot(m.home.x - b.x, m.home.y - b.y) ? t : m), list[0]);
        const w = Math.min(F.w * (S.side ? 0.72 : 1.15), b.s * 2.1) * (c.ult ? 1.2 : 1); let next = 0; let foam = 120;
        // 보스 앞에서 솟았다가, 맞는 순간(ms 의 86%쯤)에 맞춰 펫들을 쓸고 지나가요.
        S.draw(ms + 230, (t, k) => {
            const grow = Math.min(1, t / 260); const q = Math.max(0, Math.min(1, (t - 170) / (ms - 60))) ** 1.25;
            const x = S.lerp(b.x + (S.side ? w * 0.05 : 0), far.home.x + (S.side ? w * 0.34 : 0), q); const y = S.lerp(b.y, S.side ? F.y + F.h * 0.98 : far.home.y + 10, q);
            S.drawSheet('wave-water', Math.floor(t / 62) % 8, x, y, w * (0.35 + 0.65 * easeOut(grow)), { flip: -1, alpha: Math.min(1, t / 120) * (k > 0.84 ? (1 - k) / 0.16 : 1) });
            if (t >= foam && q < 0.96) { foam = t + [70, 110, 190][S.q]; [-0.3, 0.02, 0.34].forEach((d) => S.sheet('splash-water', x + (d + S.rand(-0.06, 0.06)) * w, y + S.rand(0, 0.03) * w, { w: w * S.rand(0.26, 0.38), rate: 1.5, flip: S.pick([1, -1]) })); }
            if (t >= next) { next = t + [18, 34, 60][S.q]; S.bit('drop', x + S.rand(-0.3, 0.4) * w, y - w * S.rand(0.1, 0.6), { vx: w * 0.8, vy: -w * S.rand(0.3, 0.9), g: w * 3, s: w * 0.05, life: 520, rot: 0, vr: 0 }); }
        });
        S.flash('#4db8ff', 0.24, 260);
    },
    bossRam(S, e, _, c) { const t = c.target; if (!t) return; const p = blowAt(S, e, t, c); const s = blow(t, c); S.sheet('slash-grass', p.x, p.y, { w: s * 2.2, flip: -1 }); S.sheet('hit-grass', p.x, p.y, { w: s * 1.7 }); S.burst(['leaf', 'leaf2', 'petal'], p.x, p.y, 12, { speed: s * 2.8, s: s * 0.24, life: 800 }); S.dust(t.home.x, t.home.y, s * 1.5); },
    bossRoots(S, e, _, c) { const f = S.feet(e); S.ring('ring-steel', f.x, f.y, size(e) * 1.8); S.dust(f.x, f.y, size(e) * 1.2); S.shake(9, 300); inTurn(e, c, (t, d) => { S.sheet('root-grass', t.home.x, t.home.y + size(t) * 0.07, { w: size(t) * (c.ult ? 1.8 : 1.45), delay: d + 40, rate: 1.15 }); S.at(d + 90, () => { S.dust(t.home.x, t.home.y + size(t) * 0.09, size(t) * 1.5, { layer: 'front', hold: 160 }); S.burst(['leaf', 'petal'], t.home.x, t.home.y - size(t) * 0.3, 3, { speed: size(t) * 1.8, s: size(t) * 0.2 }); }); }); },
    bossBolt(S, e, _, c) { const t = c.target; if (!t) return; strikeBolt(S, t.home.x, t.home.y + size(t) * 0.02, Math.max(S.field.y - 30, t.home.y - size(t) * 3.4), { flash: 0.42, k: 1.3 }); S.sheet('spark-electric', t.home.x, t.home.y - size(t) * 0.45, { w: blow(t, c) * 1.7 }); },
    bossStorm(S, e, ms, c) {
        const F = S.field; const xs = c.targets.map((t) => t.home.x); if (!xs.length) return;
        const mid = (Math.min(...xs) + Math.max(...xs)) / 2; const w = Math.max(size(e) * 1.1, (Math.max(...xs) - Math.min(...xs)) * 0.95); const y = S.side ? F.y + F.h * 0.07 : Math.min(...c.targets.map((t) => t.home.y - size(t) * 1.5));
        S.dim(0.42); S.at(ms, () => S.dim(0));
        S.draw(ms + 160, (t, k) => { const a = Math.min(1, t / 160) * (k > 0.82 ? (1 - k) / 0.18 : 1); const f = t % 120 < 40 && t > 260 ? 1 : 0; S.drawSheet('cloud-storm', f, mid - w * 0.24, y, w * 0.78, { alpha: a }); S.drawSheet('cloud-storm', 1 - f, mid + w * 0.26, y + 6, w * 0.74, { alpha: a, flip: -1 }); });
        inTurn(e, c, (t, d, i) => S.at(440 + d, () => strikeBolt(S, t.home.x, t.home.y + size(t) * 0.02, y, { flash: i % 3 === 0 ? 0.3 : 0, k: c.ult ? 1.2 : 0.9 })));
    },
    bossIceKick(S, e, _, c) { const t = c.target; if (!t) return; const s = blow(t, c); const p = blowAt(S, e, t, c); S.sheet('ice-ice', p.x, t.home.y + s * 0.06, { w: s * 2, rate: 1.7 }); S.burst(['shard', 'flake'], p.x, p.y, 13, { speed: s * 2.8, s: s * 0.24 }); S.sheet('ring-steel', p.x, p.y, { w: s * 1.9 }); },
    bossBlizzard(S, e, ms, c) { const F = S.field; let next = 0; const n = c.ult ? 3 : 2; S.draw(ms, (t) => { if (t < next) return; next = t + [16, 30, 60][S.q]; for (let i = 0; i < n; i += 1) S.bit(Math.random() < 0.75 ? 'flake' : 'shard', F.x + F.w * S.rand(-0.1, 0.6), F.y + F.h * S.rand(-0.2, 0.7), { vx: F.w * S.rand(0.9, 1.7), vy: F.h * S.rand(0.2, 0.7), s: size(e) * S.rand(0.04, 0.09), s1: size(e) * 0.04, life: 640, vr: 6 }); }); },
    bossIce(S, e, _, c) { const f = S.feet(e); S.ring('ring-steel', f.x, f.y, size(e) * 1.9); S.shake(9, 300); S.flash('#d8f1ff', c.ult ? 0.45 : 0.25, 240); inTurn(e, c, (t, d) => S.sheet('ice-ice', t.home.x, t.home.y + size(t) * 0.07, { w: size(t) * (c.ult ? 1.9 : 1.5), delay: d + 40, rate: 1.4 })); },
    bossRoll(S, e, _, c) { const t = c.target; if (!t) return; const p = blowAt(S, e, t, c); const s = blow(t, c); S.sheet('hit-rock', p.x, p.y, { w: s * 1.8 }); S.dust(p.x, t.home.y, s * 2.4); S.sheet('boom-dirt', p.x, p.y, { w: s * 1.6 }); S.burst(['pebble', 'boulder'], p.x, p.y, 11, { speed: s * 2.8, s: s * 0.24, g: s * 6 }); },
    bossQuake(S, e, _, c) {
        const f = S.feet(e); const b = size(e);
        S.ring('ring-rock', f.x, f.y, b * 2.7); S.dust(f.x, f.y, b * 1.7);
        S.draw(900, (t, k) => S.drawBit('crack', f.x, f.y, b * 1.5 * Math.min(1, t / 70), 0, k > 0.7 ? (1 - k) / 0.3 : 0.95, { sy: 0.32 }), { layer: 'under' });
        S.shake(c.ult ? 20 : 15, 620);
        inTurn(e, c, (t, d) => { S.sheet('rock-rock', t.home.x, t.home.y + size(t) * 0.07, { w: size(t) * (c.ult ? 1.75 : 1.35), delay: d + 20, rate: 1.25 }); S.at(d + 60, () => { S.dust(t.home.x, t.home.y + size(t) * 0.09, size(t) * 1.4, { layer: 'front', hold: 160 }); S.burst('pebble', t.home.x, t.home.y - size(t) * 0.1, 3, { speed: size(t) * 2.4, dir: -1.57, spread: 1.8, s: size(t) * 0.16, g: size(t) * 6 }); }); });
    },
    bossComet(S, e, _, c) { const t = c.target; if (!t) return; const p = blowAt(S, e, t, c); const s = blow(t, c); S.sheet('slash-star', p.x, p.y, { w: s * 2.4, flip: -1 }); S.sheet('hit-star', p.x, p.y, { w: s * 1.8 }); S.burst(['star', 'star2'], p.x, p.y, 11, { speed: s * 2.6, s: s * 0.24 }); },
    bossBeam(S, e, ms, c) { sweep(S, e, c, ms, 'beam-star', '#9257ef', (t) => { S.sheet('boom-star', t.home.x, t.home.y - size(t) * 0.35, { w: size(t) * (c.ult ? 1.7 : 1.3) }); S.burst(['star2', 'sparkle'], t.home.x, t.home.y - size(t) * 0.4, 3, { speed: size(t) * 2, s: size(t) * 0.18 }); }); S.flash('#c9a2ff', c.ult ? 0.45 : 0.25, 300); },
    bossFist(S, e, ms, c) { const t = c.target; if (!t) return; const g = e.rig.fl; const b = size(e); S.proj({ from: () => S.point(e, g[0], g[1]), to: () => blowAt(S, e, t, c), ms, name: 'fist', w: b * 0.3, w1: b * 0.52, flip: -1, ease: easeIn, glow: '#ff5a3c', trail: (x, y) => S.bit('spark', x, y, { s: b * 0.12, life: 200, rot: 0 }), onDone: (p) => { const s = blow(t, c); S.sheet('hit-fight', p.x, p.y, { w: s * 2 }); S.sheet('ring-fight', p.x, p.y, { w: s * 2.1 }); S.dust(t.home.x, t.home.y, s * 1.5); } }); },
    bossPound(S, e, _, c) { const f = S.feet(e); const b = size(e); S.ring('ring-fight', f.x, f.y, b * 2.6); S.ring('ring-steel', f.x, f.y, b * 2, { delay: 90 }); S.dust(f.x, f.y, b * 1.7); S.sheet('boom-fire', f.x, f.y - b * 0.06, { w: b * 0.7 }); S.shake(c.ult ? 20 : 14, 560); S.draw(820, (t, k) => S.drawBit('crack', f.x, f.y, b * 1.3 * Math.min(1, t / 70), 0.4, k > 0.7 ? (1 - k) / 0.3 : 0.95, { sy: 0.32 }), { layer: 'under' }); inTurn(e, c, (t, d) => S.at(d + 50, () => { S.dust(t.home.x, t.home.y, size(t) * 1.2); S.sheet('hit-fight', t.home.x, t.home.y - size(t) * 0.35, { w: size(t) * (c.ult ? 1.5 : 1.1) }); })); },
};
