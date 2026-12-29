/**
 * 다 같이 보스전의 규칙(순수 계산, DOM·네트워크 없음).
 *
 * 우리 반이 같은 시간에 한 보스를 둘러싸고, 각자 자기 화면에서 기술과 막기를 눌러 한꺼번에 싸워요.
 * 보스 체력이 표시까지 내려가면 다 같이 하는 장면이 나와요: 막기 → OX 바닥 → 친구 구하기 → 하나 둘 셋
 *
 * 방장 기기가 없어요. 모두가 실시간 저장소의 같은 값을 보고 지금이 어느 장면인지 스스로 계산해요(battleAt).
 * 장면을 넘기는 사실 몇 개만 '먼저 적은 사람 것'으로 정해요(dueFacts): 그래서 누가 나가도 전투가 멈추지 않아요.
 *
 * 저장소 모양(bossRaid/{학급}/{전투 번호})
 *   meta  { v, by, at, seed, quiz: [{ q, a }], scale, limit, startAt, hp, ids, tap }  여는 사람(선생님)이 적어요
 *   who   { 학번: { u: 기기, sp, st, sh, pw, lv, on, at } }  참가한 펫
 *   act   { 학번: { i, d, n, k, c, h, g } }  i 장면 번호, d 그 장면에서 준 데미지 합계, n 기술 쓴 횟수, k 방금 쓴 기술, c 급소, h 체력 %, g 막기를 누른 때
 *   in    { 장면 번호: { 학번: 값 } }  막기 2·1·0, OX 'o'·'x', 구하기 { a, b }(톡톡 횟수), 하나 둘 셋(셋에서 벗어난 ms)
 *   cut   { 장면 번호: 때 }  보스 체력이 표시까지 내려간 때
 *   done  { 장면 번호: 때 }  갇힌 친구를 모두 구한 때
 *   res   { 장면 번호: { n, m, ok } }  하나 둘 셋 결과
 *   over  { w: 1 이김 · 0 시간 끝, at }
 *   stat  { 학번: 끝난 뒤 각자 적는 기록 }  상을 정할 때 써요
 */

const int = (v, def = 0) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? n : def; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const CB_VERSION = 1;
export const CB_BOSS = Object.freeze({ name: '암흑 성룡', art: 'stardrake_3_s', type: 'fire' });
/** 보스 체력이 여기까지 내려가면 다 같이 하는 장면이 나와요 */
export const CB_GATES = Object.freeze([0.8, 0.57, 0.35, 0.14]);
export const CB_MOMENTS = Object.freeze(['guard', 'ox', 'rescue', 'sync']);
/** 시간(ms) */
export const CB_MS = Object.freeze({
    count: 3200, // 시작을 누른 뒤 보스가 내려올 때까지
    intro: 2700, // 보스가 내려와 포효하는 시간
    lead: 700, // 장면이 바뀌기 전 숨 고르기(모든 기기가 같은 때에 시작하게)
    guard: 5900, rage: 600, rise: 2300, sweep: 1000,
    oxAnswer: 9000, ox: 12800,
    rescueReady: 1700, rescueMax: 9500, rescueAfter: 2600,
    syncZero: 3300, syncClose: 720, syncGrace: 450, sync: 9100,
    boost: 9000, guardHold: 950, dizzy: 3000,
});
/** '셋'에서 이만큼(ms) 안에 누르면 한꺼번에 누른 거예요 */
export const CB_SYNC_WINDOW = 260;
/** 기술 세기(공격력의 몇 배)와 다시 쓰기까지(ms) */
export const CB_SKILL = Object.freeze([0.35, 0.8, 2.2]);
export const CB_COOL = Object.freeze([0, 4200, 9000]);
export const CB_CRIT = Object.freeze({ chance: 0.25, mult: 1.6 });
/** 보스 공격에 깎이는 체력(%) */
export const CB_HURT = Object.freeze({ spit: 17, beam: 40, ox: 20 });
/** 열어 둔 보스전 초대가 살아 있는 시간 */
export const CB_LIVE_MS = 40 * 60000;

/* ---------- 마스터 설정 ---------- */

export const CB_DEFAULTS = Object.freeze({ scale: 100, limit: 150, winBong: 5, winExp: 40, loseExp: 10, daily: 1 });
export function sanitizeClassBoss(raw) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const num = (v, def, lo, hi) => { const n = int(v, NaN); return Number.isFinite(n) && v !== null && v !== '' ? clamp(n, lo, hi) : def; };
    const d = CB_DEFAULTS;
    const l = src.live && typeof src.live === 'object' ? src.live : null;
    const id = l ? String(l.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) : '';
    return {
        scale: num(src.scale, d.scale, 20, 300),
        limit: num(src.limit, d.limit, 60, 600),
        winBong: num(src.winBong, d.winBong, 0, 200),
        winExp: num(src.winExp, d.winExp, 0, 1000),
        loseExp: num(src.loseExp, d.loseExp, 0, 1000),
        daily: num(src.daily, d.daily, 0, 20),
        live: id ? { id, at: int(l.at) } : null,
    };
}
/** 지금 열려 있는 보스전 번호(없거나 오래됐으면 '') */
export function classBossLiveId(settings, now) {
    const l = sanitizeClassBoss(settings).live;
    return l && now - l.at < CB_LIVE_MS && l.at - now < 10 * 60000 ? l.id : '';
}

/* ---------- 정해진 우연: 씨앗이 같으면 모든 기기에서 같아요 ---------- */

export function cbRandom(seed, ...parts) {
    let h = int(seed) ^ 0x9e3779b9;
    parts.forEach((p) => { h = Math.imul(h ^ int(p), 0x85ebca6b); h ^= h >>> 13; });
    return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function cbShuffle(list, seed, ...parts) {
    const rnd = cbRandom(seed, ...parts);
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i -= 1) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
}

/* ---------- 힘 ---------- */

/** 공격력(탐험과 같은 식: 20 + 전투력 × 0.5) */
export const cbAttack = (power) => 20 + clamp(int(power), 0, 5000) * 0.5;
/** 기술 한 번의 데미지. rnd 는 0~1 */
export function cbDamage({ power, skill = 0, crit = false, boost = 1, rnd = 0.5 }) {
    return cbAttack(power) * CB_SKILL[clamp(int(skill), 0, 2)] * (0.88 + 0.24 * rnd) * (crit ? CB_CRIT.mult : 1) * boost;
}
/** 보스 체력: 모인 펫들의 힘에 맞춰요. 몇 명이 오든, 약한 펫이 와도 걸리는 시간이 비슷해요. */
export function cbBossHp(powers, scale = 100) {
    const sum = (powers || []).reduce((t, p) => t + cbAttack(p), 0);
    return Math.max(500, Math.round((sum * 28 * clamp(int(scale, 100), 20, 300)) / 100));
}
/** 수정 하나를 깨는 데 드는 톡톡 횟수 */
export const cbTapNeed = (count) => Math.max(14, int(count) * 8);
/** 중간에 나간 친구가 있으면 남은 친구들이 그만큼 세져요(최대 2.2배). */
export function cbHelp(state) {
    const who = state.who || {};
    const ids = state.meta && Array.isArray(state.meta.ids) ? state.meta.ids : [];
    const all = ids.reduce((t, id) => t + (who[id] ? cbAttack(who[id].pw) : 0), 0);
    const on = Object.keys(who).reduce((t, id) => t + (who[id].on ? cbAttack(who[id].pw) : 0), 0);
    return on > 0 ? clamp(all / on, 1, 2.2) : 1;
}

/* ---------- 지금이 어느 장면인지 ---------- */

export const cbStepKind = (i) => (i % 2 === 0 ? 'free' : CB_MOMENTS[Math.min(CB_MOMENTS.length - 1, (i - 1) / 2)]);

/** 수정에 갇히는 친구들(5명부터 둘, 2~4명은 하나, 혼자면 없음) */
export function cbTrapped(meta, step) {
    const ids = Array.isArray(meta && meta.ids) ? meta.ids : [];
    const n = ids.length >= 5 ? 2 : ids.length >= 2 ? 1 : 0;
    return cbShuffle(ids, meta.seed, step, 71).slice(0, n);
}

/** 처음부터 지금까지의 장면들. 아직 안 끝난 장면에서 멈춰요. */
export function cbSteps(state) {
    const meta = state.meta;
    const { cut = {}, done = {}, res = {} } = { cut: state.cut || {}, done: state.done || {}, res: state.res || {} };
    const steps = [];
    let at = meta.startAt + CB_MS.intro;
    let hp = 1;
    for (let i = 0; i < 80; i += 1) {
        const k = cbStepKind(i);
        const s = { i, k, at, from: hp, to: hp, end: 0 };
        steps.push(s);
        if (k === 'free') {
            s.to = i / 2 < CB_GATES.length ? CB_GATES[i / 2] : hp * 0.55;
            s.need = Math.max(1, Math.round(meta.hp * (hp - s.to)));
            s.cut = int(cut[i]);
            if (!s.cut) break;
            hp = s.to;
            s.end = Math.max(s.cut, at) + CB_MS.lead;
        } else if (k === 'guard') s.end = at + CB_MS.guard;
        else if (k === 'ox') s.end = at + CB_MS.ox;
        else if (k === 'rescue') {
            s.two = cbTrapped(meta, i);
            s.done = int(done[i]);
            s.freeAt = s.done ? Math.max(s.done, at + CB_MS.rescueReady) : at + CB_MS.rescueReady + CB_MS.rescueMax;
            s.end = s.two.length ? s.freeAt + CB_MS.rescueAfter : at;
        } else {
            s.res = res[i] && typeof res[i] === 'object' ? { n: int(res[i].n), m: int(res[i].m), ok: !!res[i].ok } : null;
            if (!s.res) break;
            s.to = s.res.ok ? 0 : hp * 0.55;
            hp = s.to;
            s.end = at + CB_MS.sync;
            if (s.res.ok) break;
        }
        at = s.end;
    }
    return steps;
}

/** 그 장면에서 모두가 준 데미지 */
export const cbStepDamage = (state, i) => Object.values(state.act || {}).reduce((t, a) => t + (a && int(a.i, -1) === i ? Math.max(0, Number(a.d) || 0) : 0), 0);

/**
 * 지금 상태.
 * phase: none(없음) · lobby(모이는 중) · count(곧 시작) · intro(보스 등장) · fight · over
 * step: 지금 장면, hp: 보스 체력(0~1), limitAt: 시간이 끝나는 때, win
 */
export function battleAt(state, now) {
    const meta = state && state.meta;
    if (!meta || !meta.seed) return { phase: 'none', step: null, steps: [], hp: 1, limitAt: 0, win: false };
    if (!meta.startAt) return { phase: 'lobby', step: null, steps: [], hp: 1, limitAt: 0, win: false };
    const fightAt = meta.startAt + CB_MS.intro;
    const limitAt = fightAt + int(meta.limit, CB_DEFAULTS.limit) * 1000;
    const steps = cbSteps(state);
    let step = steps[0];
    steps.forEach((s) => { if (s.at <= now) step = s; });
    const hp = step.k === 'free' && !step.cut ? step.from - (step.from - step.to) * Math.min(1, cbStepDamage(state, step.i) / step.need) : step.k === 'free' ? step.to : step.from;
    const win = !!(state.over && state.over.w);
    const phase = state.over ? 'over' : now < meta.startAt ? 'count' : now < fightAt ? 'intro' : 'fight';
    return { phase, step, steps, hp: state.over && win ? 0 : hp, limitAt, win };
}

/* ---------- 다 같이 하는 장면의 결과 ---------- */

export const cbInputs = (state, i) => (state.in && state.in[i]) || {};
/** 막은 친구 수 */
export const cbGuarded = (state, i) => Object.values(cbInputs(state, i)).filter((v) => int(v) > 0).length;
/** 수정이 깨진 정도(0~1). v 는 갇힌 친구 순서(0·1) */
export function cbCracked(state, i, v) {
    const need = int(state.meta && state.meta.tap, 14) || 14;
    const sum = Object.values(cbInputs(state, i)).reduce((t, x) => t + (x && typeof x === 'object' ? Math.max(0, Number(v ? x.b : x.a) || 0) : 0), 0);
    return Math.min(1, sum / need);
}
/** 하나 둘 셋 결과: 반 넘게 한꺼번에 눌렀으면 성공 */
export function cbSyncResult(state, i) {
    const got = Object.values(cbInputs(state, i)).filter((d) => Number.isFinite(Number(d)));
    const n = got.filter((d) => Math.abs(Number(d)) <= CB_SYNC_WINDOW).length;
    const m = Math.max(got.length, Object.values(state.who || {}).filter((w) => w && w.on).length);
    return { n, m, ok: n >= 1 && n * 2 >= m };
}

/**
 * 지금 적어야 할 '사실'들: [[자리, 값]]. 모든 기기가 같은 것을 계산하고, 먼저 적은 것만 남아요.
 */
export function dueFacts(state, now) {
    const b = battleAt(state, now);
    if (b.phase !== 'fight' || !b.step) return [];
    const s = b.step;
    if (s.k === 'free' && !s.cut) {
        if (now >= b.limitAt) return [['over', { w: 0, at: now }]];
        if (now >= s.at && cbStepDamage(state, s.i) >= s.need) return [[`cut/${s.i}`, now]];
    } else if (s.k === 'rescue') {
        if (s.two.length && !s.done && now >= s.at + CB_MS.rescueReady && now < s.freeAt && s.two.every((_, v) => cbCracked(state, s.i, v) >= 1)) return [[`done/${s.i}`, now]];
    } else if (s.k === 'sync') {
        if (!s.res) { if (now >= s.at + CB_MS.syncZero + CB_MS.syncClose + CB_MS.syncGrace) return [[`res/${s.i}`, cbSyncResult(state, s.i)]]; } else if (s.res.ok) return [['over', { w: 1, at: now }]];
    }
    return [];
}

/** 보스의 보통 공격: 싸우는 장면마다 정해진 때에 두세 명에게 불덩이를 뱉어요. 고르게 돌아가며 맞아요. */
export function cbSpits(meta, step, until) {
    const ids = Array.isArray(meta.ids) ? meta.ids : [];
    if (!ids.length) return [];
    const order = cbShuffle(ids, meta.seed, step.i, 13);
    const each = Math.min(ids.length, ids.length >= 9 ? 3 : ids.length >= 4 ? 2 : 1);
    const out = [];
    for (let j = 0; j < 40; j += 1) {
        const at = step.at + 2600 + j * 4300;
        if (at > until) break;
        out.push({ j, at, ids: Array.from({ length: each }, (_, q) => order[(j * each + q) % order.length]) });
    }
    return out;
}

/** 맞은 뒤 체력(%) */
export function cbTakeHit(hp, amount, { guard = false, role = '' } = {}) {
    return clamp(hp - amount * (guard ? 0.12 : 1) * (role === 'tank' ? 0.7 : 1), 0, 100);
}
/** 체력이 가장 낮은 친구들(힐러·탱커 도움). hps: { 학번: % } */
export const cbLowest = (hps, count) => Object.keys(hps).filter((id) => hps[id] < 100).sort((a, b) => hps[a] - hps[b] || (a < b ? -1 : 1)).slice(0, count);

/* ---------- 상: 모두에게 하나씩 ---------- */

const secs = (ms) => (Math.abs(ms) / 1000).toFixed(2);
/**
 * [이름, 점수, 까닭]. 기록: d 데미지 합계, b 가장 큰 한 방, h 때린 횟수, g 막은 횟수, q 맞힌 퀴즈, qt 고른 때(ms), r 톡톡 횟수, s 셋에서 벗어난 ms(-1 못 누름), t 깎인 체력, c 도운 횟수
 */
export const CB_AWARDS = Object.freeze([
    ['박자왕', (s) => (s.s >= 0 ? 1e6 - s.s : -1), (s) => (s.s >= 0 ? `셋에서 ${secs(s.s)}초 차이로 눌렀어요` : '끝까지 함께했어요')],
    ['구조왕', (s) => s.r, (s) => (s.r ? `수정을 ${s.r}번 두드려 친구를 구했어요` : '친구 곁을 지켰어요')],
    ['막기왕', (s) => s.g, (s) => (s.g ? `보스의 불을 ${s.g}번 막았어요` : '끝까지 버텼어요')],
    ['퀴즈왕', (s) => (s.q ? s.q * 1e5 - s.qt : -1), (s) => (s.q ? '정답으로 가장 먼저 뛰어갔어요' : '용감하게 골랐어요')],
    ['공격왕', (s) => s.d, (s) => `데미지 ${Math.round(s.d).toLocaleString('ko-KR')}`],
    ['도움왕', (s) => s.c, (s) => (s.c ? `친구를 ${s.c}번 도왔어요` : '친구들에게 힘을 줬어요')],
    ['한방왕', (s) => s.b, (s) => `한 번에 ${Math.round(s.b).toLocaleString('ko-KR')}`],
    ['연타왕', (s) => s.h, (s) => `${s.h}번이나 때렸어요`],
    ['끈기왕', (s) => s.t, () => '많이 맞고도 버텼어요'],
    ['용기왕', (s) => s.d, () => '겁내지 않고 덤볐어요'],
    ['응원왕', (s) => s.h, () => '친구들에게 힘을 줬어요'],
    ['단짝왕', (s) => s.r + s.g, () => '친구 곁을 지켰어요'],
    ['새싹왕', (s) => -s.d, () => '작지만 큰 힘이 됐어요'],
]);
export function sanitizeBossStat(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const n = (v, hi = 1e9) => clamp(Number(v) || 0, 0, hi);
    return { d: n(s.d), b: n(s.b), h: int(n(s.h, 9999)), g: int(n(s.g, 99)), q: int(n(s.q, 99)), qt: n(s.qt, 99999), r: int(n(s.r, 9999)), s: Number.isFinite(Number(s.s)) && s.s !== null && s.s !== undefined ? clamp(Number(s.s), -1, 9999) : -1, t: n(s.t, 9999), c: int(n(s.c, 999)) };
}
/** 상 나누기: { 학번: { name, why } }. 같은 기록이면 어느 기기에서나 결과가 같아요. 13명이 넘으면 상 이름이 한 번 더 돌아요. */
export function cbAwards(stats, ids) {
    const rest = ids.slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const st = Object.fromEntries(rest.map((id) => [id, sanitizeBossStat(stats && stats[id])]));
    const out = {};
    for (let round = 0; rest.length && round < 8; round += 1) {
        CB_AWARDS.forEach(([name, score, why]) => {
            if (!rest.length) return;
            let best = 0;
            rest.forEach((id, i) => { if (score(st[id]) > score(st[rest[best]])) best = i; });
            const [id] = rest.splice(best, 1);
            out[id] = { name, why: why(st[id]) };
        });
    }
    return out;
}

/* ---------- 보상: 하루 정해진 횟수만 ---------- */

/** 보상 기록(펫 상자의 raid.cb): 받은 전투 번호들과 오늘 받은 횟수 */
export function sanitizeBossClaims(raw) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return { ids: (Array.isArray(src.ids) ? src.ids : []).map((x) => String(x || '').slice(0, 40)).filter(Boolean).slice(-10), day: String(src.day || '').slice(0, 10), n: clamp(int(src.n), 0, 99) };
}
export function claimClassBoss(claims, { id, win, day, settings }) {
    const cur = sanitizeBossClaims(claims);
    const cfg = sanitizeClassBoss(settings);
    const key = String(id || '');
    if (!key) return { ok: false, error: 'no_run' };
    if (cur.ids.includes(key)) return { ok: false, error: 'claimed' };
    const today = String(day || '');
    const n = cur.day === today ? cur.n : 0;
    const limited = n >= cfg.daily;
    const next = { ids: cur.ids.concat(key).slice(-10), day: today, n: limited ? n : n + 1 };
    // 진 판도 위로 경험치를 주지만, 하루 횟수는 이긴 판만 세요(져도 다시 해서 이기면 보상을 받게).
    if (!win) return { ok: true, error: '', bong: 0, exp: limited ? 0 : cfg.loseExp, limited, claims: { ...next, n } };
    return { ok: true, error: '', bong: limited ? 0 : cfg.winBong, exp: limited ? 0 : cfg.winExp, limited, claims: next };
}
