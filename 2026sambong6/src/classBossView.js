/**
 * 다 같이 보스전 화면(학생 화면 · TV 화면). 보스전에 들어갈 때만 불러와요.
 * 규칙은 lib/classBoss.js, 연결은 lib/classBossClient.js, 그림과 동작은 petStage.js·classBossDraw.js 가 맡고, 여기서는 화면과 조작만 다뤄요.
 *
 * - 모든 장면은 저장소 시계(link.now)에 맞춰 시작해요. 늦게 들어오거나 화면을 껐다 켜도 지금 장면부터 이어서 보여 줘요.
 * - 내 펫이 막았는지·맞았는지는 내 기기가 정하고, 친구들 것은 저장소에 적힌 대로 보여 줘요.
 * - 친구 이름은 저장소에 없어요. 학번 자리표(s + 학번)를 받아서 이 기기가 아는 이름으로 바꿔 보여 줘요(nameOf).
 */
import './classBoss.css';
import { createPetStage } from './petStage.js';
import { ART_BOX, CAST_CLIPS, GUARD_CLIPS, HURT_BIG_CLIP, HURT_CLIP, SHINY_BOX, attackClip, petRig } from './lib/petMotion.js';
import { FX_BITS, FX_PROPS, TYPE_GLOW } from './lib/petFx.js';
import { petFxUrl, petImageUrl } from './lib/petArt.js';
import { PET_SKILL_NAMES, PET_SPECIES } from './lib/petGame.js';
import { defaultImpact } from './petSkillFx.js';
import { CB_BOSS, CB_COOL, CB_CRIT, CB_GATES, CB_HURT, CB_MS, CB_SYNC_WINDOW, cbAwards, cbBossHp, cbCracked, cbDamage, cbGuarded, cbInputs, cbLowest, cbSpits, cbTakeHit, cbTapNeed } from './lib/classBoss.js';
import { createBossClient } from './lib/classBossClient.js';
import { KNOCK_CLIP, SPIT_CLIP, breathClip, createArena, createCrowdLayout, dangerFloor, drawCrystal, drawDummy, oxFloor, spitMark } from './classBossDraw.js';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (l) => l[Math.floor(Math.random() * l.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const shuffle = (l) => l.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
const comma = (n) => Math.round(n).toLocaleString('ko-KR');
const STOP = new Error('stop');

const GATE_ICONS = ['steel', 'ox', 'shard', 'star'];
/** 기술 단추 그림(낱개 그림 이름) */
const ICONS = Object.freeze({
    fire: ['ember', 'fireball', 'fireball'], water: ['drop', 'bubble', 'drop'], grass: ['leaf', 'leaf2', 'petal'], electric: ['feather', 'bolt', 'bolt'], ice: ['snowball', 'flake', 'shard'], rock: ['pebble', 'boulder', 'boulder'],
    star: ['star2', 'star', 'star2'], fight: ['star', 'fist', 'fist'], heal: ['heart', 'puff', 'heart2'], steel: ['paw', 'steel', 'wall'], wind: ['bell', 'gust', 'note'],
});
/** 시작할 때 고르는 난이도: 정해 둔 보스 체력의 몇 % 로 할지 */
const LEVELS = Object.freeze([['쉬움', 70], ['보통', 100], ['어려움', 140]]);

const HTML = `
<img class="cb-back" alt="">
<section class="cb-title"><h1>다 같이 보스전</h1><p></p></section>
<header class="cb-hud">
    <div class="cb-bossline">
        <i class="cb-bossface"></i>
        <div><div class="cb-nm"><b>${CB_BOSS.name}</b><span class="cb-hpn"></span></div><div class="cb-hp"><u></u><i></i></div></div>
        <div class="cb-left"></div>
    </div>
    <div class="cb-faces"></div>
</header>
<div class="cb-field">
    <div class="cb-combo"><b>0</b>우리 반 연타</div>
    <div class="cb-call"><b></b><span></span></div>
    <div class="cb-quiz"><b></b><span></span><i></i></div>
    <div class="cb-beat"></div>
    <div class="cb-beatline"><b></b><span></span><div class="cb-track"><div class="cb-dots"></div></div></div>
</div>
<footer class="cb-foot">
    <div class="cb-room">
        <div class="cb-count" role="status"></div>
        <div class="cb-who" role="group" aria-label="내 펫 고르기"></div>
        <div class="cb-host" hidden><div class="cb-level" role="group" aria-label="난이도"></div><button type="button" class="cb-start">시작!</button></div>
    </div>
    <div class="cb-pad" data-mode="wait">
        <div class="cb-p cb-p-free">
            <button type="button" class="cb-skill" data-k="0"><span></span><b></b></button>
            <button type="button" class="cb-skill" data-k="1"><span></span><b></b></button>
            <button type="button" class="cb-skill is-ult" data-k="2"><span></span><b></b></button>
            <button type="button" class="cb-skill is-guard"><span data-bit="steel"></span><b>막기</b></button>
        </div>
        <div class="cb-p cb-p-guard"><button type="button" class="cb-round is-guard"><span data-bit="steel"></span><b>막기</b></button></div>
        <div class="cb-p cb-p-ox">
            <button type="button" class="cb-wide is-o" aria-label="O"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="36"/></svg><small>0명</small></button>
            <button type="button" class="cb-wide is-x" aria-label="X"><svg viewBox="0 0 100 100"><path d="M20 20l60 60M80 20L20 80"/></svg><small>0명</small></button>
        </div>
        <div class="cb-p cb-p-rescue"><div class="cb-timebar"><i></i></div><button type="button" class="cb-wide is-knock"><span data-bit="fist"></span><b>톡톡톡!</b><small>0번</small></button></div>
        <div class="cb-p cb-p-sync"><button type="button" class="cb-round is-sync"><b>셋!</b><small></small></button></div>
        <p class="cb-todo"></p>
    </div>
</footer>
<div class="cb-tools">
    <button type="button" class="cb-full" aria-label="전체 화면"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
    <button type="button" class="cb-quit" aria-label="나가기"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
</div>
<section class="cb-result">
    <div class="cb-card">
        <h2></h2><p></p>
        <div class="cb-prize"><i></i><div><b></b><span class="cb-why"></span><span class="cb-gain"></span></div></div>
        <ul class="cb-prizes"></ul>
        <div class="cb-go"><button type="button" class="cb-again" hidden>한 번 더</button><button type="button" class="cb-bye">나가기</button></div>
    </div>
</section>
<p class="cb-tip" role="status"></p>`;

/** 낱개 그림을 배경으로 쓰는 스타일 */
const bitCss = (name) => {
    const p = FX_PROPS.indexOf(name);
    if (p >= 0) return `background:url(${petFxUrl('props')}) ${(p / 3) * 100}% 0/400% 100%`;
    const i = Math.max(0, FX_BITS.indexOf(name));
    return `background:url(${petFxUrl('bits')}) ${((i % 8) / 7) * 100}% ${(Math.floor(i / 8) / 3) * 100}%/800% 400%`;
};
/** 펫 얼굴만 동그랗게 보여 주는 스타일 */
export function bossFaceCss({ species, stage, shiny, type }, zoom = 2.15) {
    const box = shiny ? SHINY_BOX : ART_BOX; const hd = petRig(species, stage).head;
    const u = (hd[0] - box.x) / box.w; const v = (hd[1] - box.y) / box.h; const z = zoom * (box.w / 100);
    return `background:${TYPE_GLOW[type] || '#fff'} url(${petImageUrl(species, stage, shiny)}) ${((u * z - 0.5) / (z - 1)) * 100}% ${((v * z - 0.5) / (z - 1)) * 100}%/${z * 100}% no-repeat`;
}

/**
 * 보스전 화면을 열어요.
 *   link      연결(classBossLink.js 의 openBossLink, 혼자 해 볼 때는 classBossRoom.js)
 *   id, uid   내 자리('s'+학번)와 이 기기. id 가 ''이면 구경하는 TV 화면이에요
 *   host      시작·끝내기를 누를 수 있는 선생님 화면인지
 *   nameOf    자리 → 이름
 *   pets      내 펫들 [{ key, sp, st, sh, pw, lv, name }], picked 처음 고른 펫의 key
 *   scale     선생님이 정해 둔 보스 체력(%). 시작할 때 고른 난이도를 여기에 곱해요
 *   onReward({ win, pet }) → Promise<보상 글>   전투가 끝났을 때 한 번
 *   onAgain() 한 번 더(선생님), onExit() 화면이 닫힌 뒤
 *   lead      기다리는 방 제목 아래 한마디
 */
export function openClassBoss({ link, id = '', uid = '', host = false, nameOf = (x) => x, pets: myPets = [], picked = '', scale = 100, onReward = null, onAgain = null, onExit = null, lead = '' }) {
    const tv = !id;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const root = document.createElement('div');
    root.className = 'cboss';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '다 같이 보스전');
    root.dataset.screen = 'lobby';
    root.dataset.view = tv ? 'tv' : 'me';
    root.innerHTML = HTML;
    document.body.appendChild(root);
    const $ = (q) => root.querySelector(q);
    const $$ = (q) => [...root.querySelectorAll(q)];
    $('.cb-back').src = petFxUrl('bg-fire');

    const form = { kind: 'line' };
    const arena = createArena();
    const typeOf = (sp) => PET_SPECIES[sp].type;
    let stage;
    try {
        stage = createPetStage({ root, field: $('.cb-field'), members: [], boss: { art: CB_BOSS.art, type: CB_BOSS.type }, mine: (m) => m.id === id, calm, backdrop: $('.cb-back'), layoutOf: createCrowdLayout(form, arena), crowd: true, onStep });
    } catch (e) { root.remove(); throw e; }
    const { S, pets, byId, bossEnt: B, play } = stage;
    B.hidden = true;

    const G = {
        alive: true, run: 0, key: '', mode: 'load', pad: '', b: null, seen: false, finale: false,
        hp: 100, hpLock: null, shownHp: 1, cool: [0, 0, 0], queue: null,
        boostUntil: 0, cheerUntil: 0, dizzyUntil: 0,
        combo: 0, comboAt: -1e9, tick: null, clean: [], no: 0, ox: null, rescue: null, sync: null,
        done: false, gain: '', result: false, level: 100, picked: picked || (myPets[0] && myPets[0].key) || '', joined: false, quitAt: 0, offAt: 0,
    };
    const tally = { d: 0, b: 0, h: 0, g: 0, q: 0, qt: 0, r: 0, s: -1, t: 0, c: 0 };
    const seenAct = new Map(); // 친구 → 마지막으로 본 act
    const waiting = new Map(); // 친구 → 아직 보여 주지 않은 공격 { n, d, k, c, at }
    const client = createBossClient({ link, id, onChange: onState });
    const T = () => link.now();
    const now = () => stage.time;
    const mine = () => (id && byId[id]) || null;

    /* ---------- 때를 맞춰 움직이기 ---------- */

    /** 저장소 시각 t 에 fn 을 불러요. 장면이 바뀌면 부르지 않고, late(ms)보다 늦었으면 건너뛰어요. */
    const at = (t, fn, late = 260) => { const r = G.run; const d = t - T(); if (d < -late) return; S.at(Math.max(0, d), () => { if (r === G.run && G.alive) fn(); }); };
    const still = async (job) => { const r = G.run; await job; if (r !== G.run || !G.alive) throw STOP; };
    const wait = (ms) => still(stage.wait(ms));
    const until = (t) => wait(Math.max(0, t - T()));
    const untilTrue = async (fn) => { while (!fn()) await wait(60); }; // eslint-disable-line no-await-in-loop

    /* ---------- 화면 조각 ---------- */

    const text = (el, t) => { const x = typeof el === 'string' ? $(el) : el; if (x && x.textContent !== t) x.textContent = t; };
    const pad = (mode) => { if (G.pad === mode) return; G.pad = mode; $('.cb-pad').dataset.mode = mode; };
    const again = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
    const call = (title, sub = '', kind = '') => { const c = $('.cb-call'); text(c.querySelector('b'), title); text(c.querySelector('span'), sub); c.className = 'cb-call'; void c.offsetWidth; c.className = `cb-call on ${kind}`; };
    const callOff = () => { $('.cb-call').classList.remove('on'); };
    const todo = (t) => text('.cb-todo', t);
    let tipTimer = 0;
    const tip = (t, ms = 2600) => { const el = $('.cb-tip'); text(el, t); el.classList.add('on'); clearTimeout(tipTimer); if (ms) tipTimer = setTimeout(() => el.classList.remove('on'), ms); };
    const tipOff = () => { clearTimeout(tipTimer); $('.cb-tip').classList.remove('on'); };
    const line = (e, texts, ms = 1300) => { if (e) S.say(e, pick(texts), ms); };
    const press = (e) => { if (e && e.faceEl) e.faceEl.classList.add('on'); };
    const unpress = () => pets.forEach((e) => { if (e.faceEl) e.faceEl.classList.remove('on'); });
    const setForm = (kind) => { form.kind = kind; stage.relayout(); };
    const people = () => Math.max(1, client.online().length);

    const numbers = new Map();
    const numCanvas = (t, size, color) => { const k = `${t}|${Math.round(size)}|${color}`; if (!numbers.has(k)) { if (numbers.size > 260) numbers.clear(); numbers.set(k, S.textCanvas(t, { size: Math.round(size), color, bg: '', weight: 900 })); } return numbers.get(k); };
    /** 숫자(짧은 글) 띄우기 */
    const num = (t, x, y, size, color, { ms = 760, rise = 1, alpha = 1 } = {}) => {
        const c = numCanvas(t, size, color); const dx = rand(-0.7, 0.7) * size;
        S.draw(ms, (_, k) => { const p = k < 0.16 ? 0.5 + 0.85 * (k / 0.16) : 1.35 - 0.35 * Math.min(1, (k - 0.16) / 0.14); S.drawText(c, clamp(x + dx * k, c.w * 0.5, Math.max(c.w * 0.5, S.W - c.w * 0.5)), Math.max(c.h / 2, y - size * 2 * rise * (1 - (1 - k) ** 2)), (k > 0.7 ? (1 - k) / 0.3 : 1) * alpha, p); });
    };
    const unit = () => clamp(Math.min(S.field.w, S.field.h * 1.5) / 640, 0.82, 1.7);

    /* ---------- 모인 펫 ---------- */

    const okPet = (w) => !!(w && Object.prototype.hasOwnProperty.call(PET_SPECIES, w.sp));
    function syncWho() {
        const who = client.state.who || {};
        const ids = (client.state.meta && client.state.meta.ids) || [];
        const lobby = !client.state.meta || !client.state.meta.startAt;
        let changed = false;
        pets.slice().forEach((e) => {
            const w = who[e.id];
            const gone = !okPet(w) || (lobby && !w.on);
            const other = !gone && (w.sp !== e.species || w.st !== e.stageNo || !!w.sh !== e.shiny);
            // 전투가 시작된 뒤에는 잠깐 끊겨도 자리에 그대로 서 있어요.
            if (gone || (other && lobby)) { stage.removePet(e.id); seenAct.delete(e.id); waiting.delete(e.id); changed = true; }
        });
        Object.keys(who).sort().forEach((sid) => {
            const w = who[sid];
            if (byId[sid] || !okPet(w) || (!w.on && !(ids.includes(sid) && !lobby))) return;
            const st = clamp(Math.floor(Number(w.st)) || 1, 1, 3);
            const name = nameOf(sid);
            void stage.addPet({ id: sid, species: w.sp, stage: st, shiny: !!w.sh, type: typeOf(w.sp), name: sid === id ? '나' : name });
            const e = byId[sid];
            Object.assign(e, { pw: Number(w.pw) || 0, role: PET_SPECIES[w.sp].role || '', nick: name, face0: { species: w.sp, stage: st, shiny: !!w.sh, type: typeOf(w.sp) }, side: '', slot: -1, team: 0, trap: null, float: false, acting: false, guardUntil: 0, guardAt: -1e9, next: 0, knocks: 0, boost: 0 });
            changed = true;
        });
        if (changed) { faces(); if (sid0() && G.mode === 'lobby') paintPad(); }
    }
    const sid0 = () => !!mine();
    function faces() {
        const box = $('.cb-faces');
        pets.forEach((e) => {
            if (!e.faceEl) { const f = document.createElement('div'); f.className = `cb-face${e.mine ? ' me' : ''}`; f.innerHTML = `<i style="${bossFaceCss(e.face0)}"></i><b></b>`; text(f.querySelector('b'), e.nick); e.faceEl = f; }
            if (e.faceEl.parentNode !== box) box.append(e.faceEl);
        });
        [...box.children].forEach((f) => { if (!pets.some((e) => e.faceEl === f)) f.remove(); });
    }

    /* ---------- 저장소가 바뀔 때마다 ---------- */

    function onState() {
        if (!G.alive || !stage) return;
        const st = client.state;
        if (st.meta && st.meta.seed) { G.seen = true; if (id && !G.sat && !st.over) { G.sat = true; void sit(); } }
        syncWho();
        const act = st.act || {};
        Object.keys(act).forEach((sid) => {
            const a = act[sid]; const e = byId[sid];
            if (!e || sid === id || !a) return;
            const old = seenAct.get(sid);
            seenAct.set(sid, { i: a.i, d: Number(a.d) || 0, n: Number(a.n) || 0, g: Number(a.g) || 0 });
            if (a.h !== undefined) { const h = clamp(Number(a.h) || 0, 0, 100) / 100; if (h <= 0 && e.hp > 0.01) S.mark(e, 'dizzy', CB_MS.dizzy); e.hp = h; }
            if (!old) return; // 처음 본 친구가 예전에 한 일은 다시 보여 주지 않아요
            const more = (Number(a.n) || 0) - old.n;
            if (more > 0) {
                const w = waiting.get(sid) || { n: 0, d: 0, k: 0, c: 0, at: now() };
                w.n += more; w.d += Math.max(0, a.i === old.i ? (Number(a.d) || 0) - old.d : Number(a.d) || 0); w.k = Math.max(w.k, clamp(Math.floor(Number(a.k)) || 0, 0, 2)); w.c = w.c || a.c;
                waiting.set(sid, w);
                if (G.mode === 'free') { G.combo += more; G.comboAt = now(); }
                if (Number(a.k) === 2 && G.mode === 'free') roleHelp(e);
            }
            if (Number(a.g) && Number(a.g) !== old.g && T() - Number(a.g) < 1500) shieldUp(e, CB_MS.guardHold);
        });
        if (G.mode === 'lobby' || G.mode === 'load') paintLobby();
        if (G.result) paintResult();
    }

    /* ---------- 때리고 맞기 ---------- */

    /** 기술 하나를 보여 줘요. total 은 모두 합친 데미지 */
    function strike(e, skill, { total, crit = false, rate = 1, onLast = null }) {
        const clip = attackClip(e.species, skill);
        const count = clip.hits.length;
        e.acting = true;
        return play(e, clip, {
            rate, ctx: { target: B, targets: [B], skill, crit },
            on: { hit: (n, isLast) => {
                const keep = S.shakeK;
                if (e.mine) S.shakeK = 1;
                const spot = defaultImpact(S, e, B, { n, last: isLast, count, skill, crit });
                const u = unit();
                if (e.mine && total >= 1) { G.no += 1; const v = (total * (isLast ? 1 + (count - 1) * 0.4 : 0.6)) / count; const big = crit && isLast; num(comma(v), B.home.x + [-0.2, 0.16, -0.05, 0.27, -0.3][G.no % 5] * B.home.s, B.home.y - B.home.s * [0.72, 0.6, 0.82, 0.74, 0.56][G.no % 5], (big ? 36 : 26) * u, big ? '#fff3b0' : '#ffd92e'); } else if (!e.mine && isLast && total >= 1) num(comma(total), spot.x + rand(-0.12, 0.12) * B.home.s, spot.y - B.home.s * 0.08, (crit ? 19 : 14.5) * u, crit ? '#ffd9a8' : '#ffffff', { alpha: 0.88, ms: 620 });
                S.shakeK = keep;
                if (isLast && onLast) onLast();
            } },
        }).then(() => { e.acting = false; });
    }
    /** 친구들이 한 공격을 화면이 어지럽지 않을 만큼만 보여 줘요. 밀린 것은 한 번에 모아서(숫자는 합쳐서) 보여 줘요. */
    function friendsAct() {
        if (!waiting.size || !['free', 'lobby'].includes(G.mode)) { if (G.mode !== 'lobby' && G.mode !== 'free') waiting.clear(); return; }
        const t = now();
        const most = [6, 5, 3][S.q];
        if (pets.reduce((n, e) => n + (e.acting && !e.mine ? 1 : 0), 0) >= most) return;
        let best = null;
        waiting.forEach((w, sid) => { const e = byId[sid]; if (!e) { waiting.delete(sid); return; } if (e.acting || e.clip || e.walk > 0.1 || e.trap || e.next > t) return; const score = (t - w.at) + (w.k === 2 ? 4000 : 0); if (!best || score > best.score) best = { e, w, sid, score }; });
        if (!best) return;
        const { e, w, sid } = best;
        waiting.delete(sid);
        e.next = t + rand(1150, 1700);
        void strike(e, w.k, { total: w.d, crit: !!w.c, rate: rand(1, 1.14) });
    }
    const skillBtn = $$('.cb-skill[data-k]');
    function useSkill(k) {
        const e = mine();
        const practice = G.mode === 'lobby';
        if (!e || (!practice && G.mode !== 'free')) return;
        const b = skillBtn[k]; const t = T();
        if (G.dizzyUntil > t || G.cool[k] > t) return;
        again(b, 'hit');
        if (e.acting) { G.queue = k; return; }
        G.cool[k] = t + CB_COOL[k];
        const step = practice ? -1 : G.b.step.i;
        const crit = Math.random() < CB_CRIT.chance;
        const boost = practice ? 1 : client.help() * (G.boostUntil > t ? 2 : 1) * (G.cheerUntil > t ? 1.25 : 1);
        const total = cbDamage({ power: e.pw, skill: k, crit, rnd: Math.random(), boost });
        const onLast = () => {
            if (practice ? G.mode !== 'lobby' : !(G.b && G.b.step && G.b.step.i === step && !G.b.step.cut)) return;
            client.hit(step, total, { skill: k, crit });
            if (practice) return;
            tally.d += total; tally.h += 1; tally.b = Math.max(tally.b, total);
            G.combo += 1; G.comboAt = now();
            if (k === 2) roleHelp(e);
        };
        void strike(e, k, { total, crit, rate: 1.18, onLast }).then(() => { const q = G.queue; G.queue = null; if (q !== null) useSkill(q); });
    }

    /** 세 번째 기술의 역할 도움: 힐러는 다친 친구 셋을 돌보고, 서포트는 모두의 힘을, 탱커는 두 친구에게 방패를 줘요. */
    function roleHelp(e) {
        if (!e.role) return;
        const act = client.state.act || {};
        const hps = Object.fromEntries(pets.map((p) => [p.id, p.mine ? G.hp : Number((act[p.id] || {}).h ?? 100)]));
        if (e.role === 'healer') {
            const low = cbLowest(hps, 3).map((x) => byId[x]).filter(Boolean);
            if (e.mine) tally.c += Math.max(1, low.length);
            low.forEach((p, i) => S.at(180 + i * 90, () => S.proj({ from: S.top(e), to: () => S.center(p), ms: 420, arc: S.field.h * 0.1, name: 'heart', w: e.home.s * 0.32, glow: '#ff9cc8', onDone: (q) => { S.glow(q.x, q.y, '#ff9cc8', p.home.s * 0.7, 380); S.burst(['heart', 'sparkle'], q.x, q.y, 6, { speed: p.home.s * 1.1, g: -40, s: p.home.s * 0.18, life: 620 }); p.vsq -= 1.6; if (p.mine) { setHp(G.hp + 30); const c = S.top(p); num('+30', c.x, c.y, 22 * unit(), '#a9ffcf'); } } })));
        } else if (e.role === 'support') {
            if (id) G.cheerUntil = T() + 5000;
            if (e.mine) tally.c += Math.max(1, pets.length - 1);
            const c = S.mouth(e); S.sheet('ring-wind', c.x, c.y, { w: e.home.s * 2.4 }); S.burst(['note', 'ribbon'], c.x, c.y, 9, { speed: 240, g: -60, s: e.home.s * 0.24, life: 760 });
            pets.forEach((p, i) => S.at(200 + i * 24, () => { const q = S.top(p); S.bit('note', q.x, q.y, { vy: -60, s: p.home.s * 0.26, s1: p.home.s * 0.22, rot: 0, life: 560 }); }));
        } else if (e.role === 'tank') {
            const low = cbLowest({ ...hps, [e.id]: 100 }, 2).map((x) => byId[x]).filter(Boolean);
            if (e.mine) tally.c += Math.max(1, low.length);
            low.forEach((p) => shieldUp(p, 4000));
        }
        if (!e.clip) void play(e, CAST_CLIPS[e.species] || CAST_CLIPS.default);
    }

    function setHp(v) { G.hp = clamp(v, 0, 100); const e = mine(); if (e) e.hp = G.hp / 100; client.hp(G.hp); }
    /** 방패를 들어요 */
    function shieldUp(e, ms) {
        e.guardUntil = Math.max(e.guardUntil, T() + ms);
        S.mark(e, 'steel', ms);
        const c = S.center(e);
        S.glow(c.x, c.y, '#9cc4ff', e.home.s * 0.75, 260, 0.8);
        e.vsq += 2.2;
        press(e);
        if (G.mode === 'free') setTimeout(() => { if (e.faceEl && G.mode === 'free') e.faceEl.classList.remove('on'); }, 900);
    }
    function guard() {
        const e = mine();
        if (!e || e.trap || !['free', 'settle', 'guard', 'lobby'].includes(G.mode) || G.dizzyUntil > T() || T() - e.guardAt < 260) return;
        e.guardAt = T();
        shieldUp(e, CB_MS.guardHold);
        if (G.mode !== 'lobby') client.guard();
    }
    /** 맞거나 막는 모습 */
    function showHit(e, ok, big = false) {
        const c = S.center(e);
        if (ok) {
            if (!e.clip || e.pose.p < 0.05) void play(e, GUARD_CLIPS[e.species] || GUARD_CLIPS.ironpaw, { ctx: { target: B, targets: [B], guard: true } });
            S.sheet('shield-steel', c.x, c.y, { w: e.home.s * 1.35 });
            S.react(e, { x: e.face, power: 0.45, white: 0.35 });
            return;
        }
        if (!e.clip) void play(e, big ? HURT_BIG_CLIP : HURT_CLIP);
        S.sheet('hit-fire', c.x, c.y, { w: e.home.s * (big ? 1.4 : 1), rot: rand(0, 6) });
        S.react(e, { x: e.face, power: big ? 1.6 : 1, white: 0.8 });
        e.red = 1;
    }
    /** 내 체력이 깎여요. 다 떨어지면 잠깐 어지러웠다가 다시 일어나요. */
    function takeHit(amount, ok) {
        const e = mine(); if (!e) return;
        const was = G.hp;
        setHp(cbTakeHit(G.hp, amount, { guard: ok, role: e.role === 'tank' ? 'tank' : '' }));
        tally.t += was - G.hp;
        if (!ok) again(root, 'is-ouch');
        if (G.hp <= 0 && G.dizzyUntil < T()) {
            G.dizzyUntil = T() + CB_MS.dizzy;
            S.mark(e, 'dizzy', CB_MS.dizzy);
            const c = S.top(e); num('어지러워요!', c.x, c.y - 10, 24 * unit(), '#ffd0c4', { ms: 1500, rise: 0.5 });
        }
    }
    /** 보스의 보통 공격: 두세 명에게 한꺼번에 불덩이 */
    function spit(x) {
        const list = x.ids.map((sid) => byId[sid]).filter((e) => e && !e.trap);
        if (!list.length) return;
        const mid = list.reduce((t, e) => t + e.home.x, 0) / list.length;
        B.face = mid < B.home.x ? 1 : -1;
        void play(B, SPIT_CLIP);
        list.forEach((e) => {
            spitMark(S, e, 1060);
            S.at(720, () => S.proj({ from: S.mouth(B), to: () => S.center(e), ms: 340, arc: B.home.s * 0.12, name: 'fireball', w: B.home.s * 0.2, w1: B.home.s * 0.24, face: true, rot: Math.PI * 0.82, glow: '#ff7a1a', trail: (px, py) => S.bit('ember', px, py, { s: B.home.s * 0.09, life: 260, vy: -30 }), onDone: () => {
                if (G.mode !== 'free') return;
                const ok = e.guardUntil > T();
                showHit(e, ok);
                if (!e.mine) return;
                const c = S.top(e);
                num(ok ? '막았어요!' : '아야!', c.x, c.y, 20 * unit(), ok ? '#bfe0ff' : '#ffb0a0');
                if (ok) tally.g += 1;
                takeHit(CB_HURT.spit, ok);
            } }));
        });
    }

    /* ---------- 매 순간 ---------- */

    let beatMs = 1e9;
    let slowMs = 0;
    function onStep(dt) {
        if (!G.alive || !stage) return;
        beatMs += dt; slowMs += dt;
        if (beatMs > 45) { beatMs = 0; beat(); }
        if (!G.alive) return;
        friendsAct();
        if (G.tick) G.tick();
        if (slowMs > 90) { slowMs = 0; paintSlow(); }
    }
    function sceneKey(b) {
        if (b.phase === 'none') return !G.seen ? 'load' : G.result || G.mode === 'over' ? G.key : 'gone';
        if (b.phase === 'over') return G.finale ? G.key : 'over';
        if (b.phase !== 'fight') return b.phase;
        return `s${b.step.i}${b.step.k === 'free' && b.step.cut ? 'c' : ''}`;
    }
    function beat() {
        client.tick();
        const b = client.battle();
        G.b = b;
        const key = sceneKey(b);
        if (key !== G.key) go(key, b);
        paintHp(b);
    }
    const SCENES = { load: loadScene, gone: goneScene, lobby: lobbyScene, count: countScene, intro: introScene, over: overScene, free: freeScene, guard: guardScene, ox: oxScene, rescue: rescueScene, sync: syncScene };
    function go(key, b) {
        G.run += 1; G.key = key; G.tick = null; G.queue = null; G.finale = false;
        G.clean.splice(0).forEach((f) => f());
        if (key.endsWith('c')) { G.mode = 'settle'; pad('wait'); callOff(); return; }
        tidy();
        const s = b.step;
        const scene = SCENES[key] || SCENES[s.k];
        Promise.resolve().then(() => scene(SCENES[key] ? b : s, b)).catch((e) => { if (e !== STOP) console.warn('classBoss', key, e); });
    }
    /** 장면이 바뀔 때마다 앞 장면의 흔적을 치워요. */
    function tidy() {
        ['.cb-quiz', '.cb-beatline', '.cb-beat', '.cb-call'].forEach((q) => { $(q).classList.remove('on', 'done'); });
        S.dim(0, true); S.shakeK = 0.35; S.bars = true; B.aura = 0; B.hidden = false; G.hpLock = null; G.ox = null; G.rescue = null; G.sync = null;
        pets.forEach((e) => { Object.assign(e, { side: '', slot: -1, trap: null, float: false, aim: null, knocks: 0 }); if (e.mark && e.mark.bit !== 'dizzy') S.mark(e, null); if (e.boost < T()) e.aura = 0; });
        unpress();
        form.kind = G.key === 'lobby' || G.key === 'load' ? 'line' : 'ring';
        stage.relayout();
    }
    const screen = (name) => { if (root.dataset.screen === name) return; root.dataset.screen = name; setTimeout(() => { if (G.alive) void stage.refit(); }, 700); };

    function paintHp(b) {
        const meta = client.state.meta;
        if (!meta || !meta.hp) return;
        const k = G.hpLock === null ? b.hp : G.hpLock;
        G.shownHp = Math.min(G.shownHp, k);
        if (G.paintedHp === G.shownHp) return;
        G.paintedHp = G.shownHp;
        $('.cb-hp > i').style.transform = `scaleX(${G.shownHp})`; $('.cb-hp > u').style.transform = `scaleX(${G.shownHp})`;
        text('.cb-hpn', Math.ceil(G.shownHp * meta.hp).toLocaleString('ko-KR'));
        $$('.cb-hp > em').forEach((m) => m.classList.toggle('past', G.shownHp <= Number(m.dataset.at) + 1e-4));
    }
    function paintSlow() {
        const t = T(); const e = mine();
        if (G.b && G.b.limitAt && client.state.meta) { const left = Math.max(0, Math.min(G.b.limitAt - t, G.b.limitAt - (client.state.meta.startAt + CB_MS.intro))); text('.cb-left', `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`); $('.cb-left').classList.toggle('is-low', left < 20000 && G.mode === 'free'); }
        pets.forEach((p) => {
            const v = Math.round(clamp(p.hp, 0, 1) * 100);
            if (p.faceHp !== v && p.faceEl) { p.faceHp = v; p.faceEl.style.setProperty('--hp', v); p.faceEl.classList.toggle('low', v < 35); }
            if (G.mode === 'free') p.aura = p.boost > t ? 0.75 : 0;
        });
        if (e) {
            G.cool.forEach((c, k) => { const left = clamp((c - t) / (CB_COOL[k] || 1), 0, 1); skillBtn[k].style.setProperty('--cd', left.toFixed(3)); });
            if (G.dizzyUntil && G.dizzyUntil <= t) { G.dizzyUntil = 0; setHp(35); if (G.pad === 'dizzy') pad('free'); }
            if (G.mode === 'free') pad(G.dizzyUntil > t ? 'dizzy' : 'free');
        }
        const c = $('.cb-combo'); const live = G.mode === 'free' && G.combo > 4 && now() - G.comboAt < 1500;
        c.classList.toggle('on', live); if (live) text('.cb-combo b', String(G.combo)); else if (now() - G.comboAt >= 1500) G.combo = 0;
        // 연결이 잠깐 끊겼으면 알려 줘요.
        if (link.online === false && link.kind === 'rtdb' && G.seen) { if (!G.offAt) G.offAt = Date.now(); else if (Date.now() - G.offAt > 2500 && !G.offTip) { G.offTip = true; tip('인터넷이 끊겼어요. 다시 잇고 있어요.', 0); } } else if (G.offAt) { G.offAt = 0; if (G.offTip) { G.offTip = false; tipOff(); } }
    }

    /* ---------- 기다리는 방 ---------- */

    function loadScene() { G.mode = 'load'; B.hidden = true; S.bars = false; pad('wait'); setTimeout(() => { if (G.alive && G.mode === 'load') tip('보스전에 들어가는 중이에요. 조금만 기다려 주세요.', 0); }, 2500); setTimeout(() => { if (!G.alive || G.mode !== 'load') return; tip('보스전을 찾지 못했어요. 인터넷을 확인하고 다시 참가해 주세요.', 0); setTimeout(() => { if (G.mode === 'load') close(); }, 3000); }, 13000); }
    async function goneScene() {
        G.mode = 'gone'; pad('wait'); B.hidden = true;
        tip(host ? '보스전이 닫혔어요.' : '선생님이 보스전을 닫았어요.', 0);
        await wait(2200);
        close();
    }
    const petOf = (key) => myPets.find((p) => p.key === key) || myPets[0] || null;
    /** 자리에 앉아요(펫을 바꿔도 같은 자리). */
    async function sit() {
        // 하다가 돌아왔으면 데리고 있던 펫 그대로 앉아요.
        const old = !G.joined && client.state.who && client.state.who[id];
        const same = old ? myPets.find((x) => x.sp === old.sp) : null;
        if (same && same.key !== G.picked) { G.picked = same.key; paintWho(); paintPad(); }
        const p = petOf(G.picked);
        if (!id || !p) return;
        try {
            await client.join({ sp: p.sp, st: p.st, sh: !!p.sh, pw: Math.round(p.pw), lv: Math.floor(Number(p.lv)) || 1 }, uid);
            G.joined = true;
        } catch (e) {
            console.warn('classBoss join', e);
            tip('다른 기기에서 이미 참가했어요. 그 기기에서 나온 다음 다시 눌러 주세요.', 0);
            setTimeout(() => { if (G.alive && !G.joined) close(); }, 4200);
        }
    }
    function lobbyScene() {
        G.mode = 'lobby'; G.shownHp = 1; G.hp = 100; screen('lobby'); tipOff();
        B.hidden = true; S.bars = false; pad('free');
        const box = { off: false }; G.clean.push(() => { box.off = true; });
        S.draw(3600000, () => { if (!box.off) drawDummy(S, B); }, { layer: 'back' });
        paintLobby();
    }
    function paintLobby() {
        const n = client.online().length;
        text('.cb-count', n ? `${n}명 모였어요!` : tv ? '아직 아무도 안 왔어요' : '');
        const start = $('.cb-start'); start.disabled = !n || !!G.starting;
        text('.cb-title p', lead || (tv ? '학생 화면 위쪽에 뜬 「참가」를 누르면 여기로 모여요' : host ? '다 모이면 시작을 눌러요' : '선생님이 시작을 누르면 싸움이 시작돼요'));
    }
    function paintWho() {
        const box = $('.cb-who');
        box.innerHTML = myPets.length > 1 ? myPets.map((p, i) => `<button type="button" data-i="${i}" aria-pressed="${p.key === G.picked}"><i style="${bossFaceCss({ species: p.sp, stage: p.st, shiny: !!p.sh, type: typeOf(p.sp) }, 1.75)}"></i></button>`).join('') : '';
        [...box.children].forEach((b, i) => b.setAttribute('aria-label', String(myPets[i].name || '')));
    }
    /** 아래 기술 단추를 내 펫 것으로 */
    function paintPad() {
        const p = petOf(G.picked); if (!p) return;
        const type = typeOf(p.sp);
        PET_SKILL_NAMES[p.sp].forEach((n, k) => { const b = skillBtn[k]; if (!b) return; b.style.setProperty('--c', TYPE_GLOW[type]); text(b.querySelector('b'), n); b.querySelector('span').style.cssText = bitCss(ICONS[type][k]); });
    }
    function paintLevel() { $('.cb-level').innerHTML = LEVELS.map(([n, v]) => `<button type="button" data-v="${v}" aria-pressed="${v === G.level}">${n}</button>`).join(''); }
    async function startBattle() {
        const ids = client.online();
        if (!host || !ids.length || G.starting) return;
        G.starting = true; paintLobby();
        const who = client.state.who || {};
        const power = clamp(Math.round((scale * G.level) / 100), 20, 300);
        try { await client.start({ hp: cbBossHp(ids.map((x) => who[x].pw), power), ids, tap: cbTapNeed(ids.length), scale: power }); } catch (e) { console.warn('classBoss start', e); tip('시작하지 못했어요. 이 보스전은 다른 기기에서 열었어요. 닫고 새로 열어 주세요.', 5000); }
        G.starting = false;
    }

    /* ---------- 시작 ---------- */

    async function countScene() {
        G.mode = 'count'; screen('battle'); pad('wait'); B.hidden = true; S.bars = false; G.cool = [0, 0, 0]; waiting.clear();
        const { startAt } = client.state.meta;
        call('곧 시작해요!', '', 'gold'); todo('');
        const big = $('.cb-beat');
        [3, 2, 1].forEach((n) => at(startAt - n * 900, () => { text(big, String(n)); big.className = 'cb-beat'; void big.offsetWidth; big.className = 'cb-beat on'; S.shake(3, 140); pets.forEach((e) => { e.vz = 0.8; e.jz = Math.max(e.jz, 0.01); }); if (n === 3) callOff(); }));
        await until(startAt);
    }
    async function introScene() {
        const t0 = client.state.meta.startAt;
        G.mode = 'intro'; screen('battle'); pad('wait'); S.bars = false; S.shakeK = 1; B.hidden = T() < t0 + 560;
        // 그림자가 점점 커지다가 쿵
        at(t0, () => { S.draw(760, (t, k) => S.drawBit('shadow', B.home.x, B.home.y, B.home.s * (0.3 + 0.9 * k), 0, 0.3 + 0.6 * k, { sy: 0.3 }), { layer: 'under' }); pets.forEach((e) => S.at(rand(80, 300), () => { e.vsq += 2; })); });
        at(t0 + 560, () => { B.hidden = false; B.jz = 2.2; B.vz = -3.4; B.idleK = 0; });
        at(t0 + 890, () => {
            S.shake(18, 520); S.flash('#ffb070', 0.45, 220); S.dust(B.home.x, B.home.y, B.home.s * 1.7); S.ring('ring-steel', B.home.x, B.home.y, B.home.s * 2.4); S.ring('ring-fight', B.home.x, B.home.y, B.home.s * 2);
            pets.forEach((e) => { e.vz = rand(0.7, 1.15); e.jz = 0.02; S.react(e, { x: Math.sign(e.home.x - B.home.x) || 0, power: 0.8, white: 0 }); });
        });
        at(t0 + 1310, () => { call(`${CB_BOSS.name}이 나타났어요!`, '', 'hot'); void stage.bossRage(); });
        at(t0 + 2350, () => { S.dim(0, true); B.aura = 0; });
        await until(t0 + CB_MS.intro);
    }

    /* ---------- 자유롭게 싸우기 ---------- */

    function freeScene(s) {
        G.mode = 'free'; screen('battle'); pad(G.dizzyUntil > T() ? 'dizzy' : 'free'); todo('기술을 눌러 보스를 때려요!');
        if (T() - s.at < 900) { call(s.i ? '다시 공격!' : '다 같이 덤벼!', '', 'gold'); S.at(1300, callOff); }
        const { meta } = client.state;
        cbSpits(meta, s, G.b.limitAt + 5000).forEach((x) => at(x.at, () => spit(x), 120));
    }

    /* ---------- 다 같이 하는 장면 1. 막기 ---------- */

    /** 빨간 바닥이 다 차면 보스가 불을 뿜으며 한 바퀴 훑어요. 불이 지나갈 때 막고 있으면 거의 안 아파요. */
    async function guardScene(s) {
        const rise = s.at + CB_MS.rage; const land = rise + CB_MS.rise; const end = land + CB_MS.sweep;
        G.mode = 'guard'; screen('battle'); pad('guard'); S.shakeK = 1;
        call('다 함께 막기!', '빨간 바닥이 다 차면 막기를 눌러요', 'hot'); todo('빨간 바닥이 다 차면 막기를 눌러요!');
        B.face = 1;
        at(s.at, () => void stage.bossRage(), 400);
        // 보스 둘레를 왼쪽부터 오른쪽으로 훑어요. 내 펫은 가운데라서 늘 중간쯤에 맞아요.
        const spotX = (e) => (e.goal || e.home).x;
        const order = pets.slice().sort((a, b) => spotX(a) - spotX(b));
        order.forEach((e, i) => { e.fireAt = land + 90 + (order.length > 1 ? i / (order.length - 1) : 0.5) * CB_MS.sweep; e.guarded = false; });
        const me = mine();
        G.tick = () => { if (!me) return; const t = T(); const k = clamp((me.fireAt - 260 - t) / (CB_MS.rise + 200), 0, 1); const b = $('.cb-round.is-guard'); b.style.setProperty('--r', (1 + k * 0.7).toFixed(3)); b.classList.toggle('now', t > me.fireAt - 620 && t < me.fireAt); };
        at(rise, () => {
            const gone = Math.max(0, T() - rise);
            S.dim(0.2, true);
            dangerFloor(S, arena, CB_MS.rise, gone);
            void play(B, breathClip(CB_MS.rise - gone, CB_MS.sweep));
            S.draw(CB_MS.rise - gone, (t, k) => { const m = S.mouth(B); S.drawGlow('#ff7a1a', m.x, m.y, B.home.s * (0.12 + 0.42 * k), 0.95); S.drawGlow('#ffffff', m.x, m.y, B.home.s * (0.04 + 0.22 * k), 0.95); });
            let nextBit = 0;
            S.draw(CB_MS.rise - gone - 200, (t) => { if (t < nextBit) return; nextBit = t + 34; const m = S.mouth(B); const a = rand(0, 6.28); const d = B.home.s * rand(0.4, 0.7); S.bit('ember', m.x + Math.cos(a) * d, m.y + Math.sin(a) * d, { vx: -Math.cos(a) * d * 3.2, vy: -Math.sin(a) * d * 3.2, s: B.home.s * 0.1, s1: 4, life: 300, fade: 0.1 }); }, { layer: 'back' });
        }, 1500);
        const friends = pets.filter((e) => !e.mine);
        if (friends.length) [0, 1].forEach((i) => at(rise + 100 + i * 700, () => line(pick(friends), ['막아!', '온다 온다!', '방패!'])));
        const pts = order.map((e) => ({ at: e.fireAt - land, e }));
        const aim = (t) => { if (pts.length < 2) return S.center(pts[0].e); let i = 0; while (i < pts.length - 2 && pts[i + 1].at < t) i += 1; const a = pts[i]; const b = pts[i + 1]; const k = clamp((t - a.at) / (b.at - a.at || 1), 0, 1); const p = S.center(a.e); const q = S.center(b.e); return { x: lerp(p.x, q.x, k), y: lerp(p.y, q.y, k) }; };
        if (pts.length) at(land, () => {
            let t = 0;
            S.shake(12, CB_MS.sweep);
            S.draw(CB_MS.sweep + 260, (x) => { t = x; }, { layer: 'under' });
            S.beam({ from: () => S.mouth(B), to: () => aim(t), file: 'beam-fire', ms: CB_MS.sweep + 260, w: B.home.s * 0.34, glow: '#ff7a1a', reach: 90 });
            S.at(90 + CB_MS.sweep * 0.5, () => { B.face = -1; });
        });
        const burnt = (e, ok) => {
            e.guarded = ok; showHit(e, ok, true); if (ok) { const c = S.center(e); S.burst('spark', c.x, c.y, 5, { speed: e.home.s * 2.4, s: e.home.s * 0.2, life: 240, g: 0, vr: 0, drag: 3 }); }
            S.sheet('fire-fire', e.home.x, e.home.y, { w: e.home.s * 0.8, dur: 420, layer: 'back' });
        };
        order.forEach((e) => at(e.fireAt, () => {
            if (e.mine) {
                const ok = e.guardUntil > T(); const perfect = ok && T() - e.guardAt < 420;
                client.input(s.i, perfect ? 2 : ok ? 1 : 0, { fast: true });
                if (ok) tally.g += 1;
                burnt(e, ok); takeHit(CB_HURT.beam, ok);
                const c = S.top(e); num(perfect ? '딱 맞게 막았어요!' : ok ? '막았어요!' : '앗, 뜨거워!', c.x, c.y - 8, 24 * unit(), ok ? '#cfe6ff' : '#ffb0a0', { ms: 1200, rise: 0.6 });
                return;
            }
            // 친구가 막았는지는 저장소에 적히면 보여 줘요(조금 늦게 와요).
            const look = () => { const v = cbInputs(client.state, s.i)[e.id]; if (Number(v) > 0 || e.guardUntil > T()) burnt(e, true); else if (v !== undefined || T() > end + 420) burnt(e, false); else S.at(80, () => { if (G.mode === 'guard') look(); }); };
            look();
        }, e.mine ? 700 : 260));
        await until(end + 420);
        G.tick = null; S.dim(0, true);
        // 막은 만큼 되돌려줘요
        const said = () => `${Math.max(people(), Object.keys(cbInputs(client.view, s.i)).length)}명 중 ${cbGuarded(client.view, s.i)}명이 막았어요!`;
        call(said(), '막은 만큼 불꽃을 되돌려줘요', 'good');
        G.tick = () => text('.cb-call b', said());
        G.mode = 'boom';
        const back = pets.filter((e) => e.guarded || Number(cbInputs(client.view, s.i)[e.id]) > 0);
        back.forEach((e, i) => S.at(260 + i * 46, () => S.proj({ from: S.center(e), to: () => S.body(B, 0.1), ms: 300, arc: 40, name: 'fireball', w: e.home.s * 0.42, face: true, rot: Math.PI * 0.82, glow: e.glow, trail: (x, y) => S.bit('sparkle', x, y, { s: e.home.s * 0.16, life: 240 }), onDone: (p) => { S.sheet(`hit-${e.type}`, p.x, p.y, { w: B.home.s * 0.4, rot: rand(0, 6) }); S.react(B, { x: Math.sign(B.home.x - e.home.x) || 1, power: 0.6, white: 0.6 }); S.shake(4, 140); } })));
        await until(s.end);
    }

    /* ---------- 2. OX 바닥 ---------- */

    function goSide(e, side) {
        if (e.side === side) return;
        const taken = new Set(pets.filter((p) => p.side === side).map((p) => p.slot));
        let k = e.mine ? 1 : 0; while (taken.has(k) || (!e.mine && k === 1)) k += 1;
        e.side = side; e.slot = k; S.mark(e, null); press(e);
        stage.relayout();
        text('.cb-wide.is-o small', `${pets.filter((p) => p.side === 'o').length}명`); text('.cb-wide.is-x small', `${pets.filter((p) => p.side === 'x').length}명`);
        if (e.mine) { $('.cb-wide.is-o').classList.toggle('sel', side === 'o'); $('.cb-wide.is-x').classList.toggle('sel', side === 'x'); }
    }
    function pickSide(side) {
        const e = mine();
        if (!e || !G.ox || !G.ox.open || e.side === side) return;
        goSide(e, side); G.ox.at = T();
        client.input(G.ox.i, side, { fast: true });
    }
    /** 맞다고 생각하는 쪽으로 다 같이 뛰어가요. 틀린 쪽에는 불덩이가 떨어지고, 맞힌 쪽은 힘이 두 배가 돼요. */
    async function oxScene(s) {
        const quiz = ((client.state.meta.quiz || [])[0]) || { q: '달은 스스로 빛을 내요.', a: 'x' };
        const answerAt = s.at + CB_MS.oxAnswer; const st = { answer: '', off: 0 };
        G.mode = 'ox'; screen('battle'); pad('ox'); S.shakeK = 1; S.bars = false;
        ['o', 'x'].forEach((k) => { $(`.cb-wide.is-${k}`).classList.remove('sel'); text(`.cb-wide.is-${k} small`, '0명'); });
        G.ox = { i: s.i, open: true, at: 0 };
        B.face = 1; void play(B, SPIT_CLIP);
        setForm('ox'); oxFloor(S, arena, st, s.end - T() + 400, now);
        const box = $('.cb-quiz'); box.className = `cb-quiz${quiz.q.length > 42 ? ' is-long' : ''}`; void box.offsetWidth; box.classList.add('on');
        text('.cb-quiz b', quiz.q); text('.cb-quiz span', '맞으면 O, 틀리면 X로 뛰어가요'); todo('맞으면 O, 틀리면 X!');
        pets.forEach((e) => S.at(rand(150, 600), () => { if (!e.side && G.ox && G.ox.open) e.mark = { t: S.textCanvas('?', { size: clamp(e.home.s * 0.3, 20, 44), color: '#ffd92e', bg: '', weight: 900 }), at: now(), until: 0 }; }));
        const follow = () => { const got = cbInputs(client.view, s.i); pets.forEach((e) => { const v = got[e.id]; if ((v === 'o' || v === 'x') && e.side !== v && !(e.mine && G.ox.at)) { goSide(e, v); if (!e.mine && Math.random() < 0.3) line(e, v === 'o' ? ['이쪽이야!', 'O 맞아!'] : ['이쪽이야!', 'X야 X!']); } }); };
        G.tick = () => { const t = T(); $('.cb-quiz i').style.transform = `scaleX(${clamp((answerAt - t) / CB_MS.oxAnswer, 0, 1)})`; if (G.ox.open && t > answerAt - 220) G.ox.open = false; if (!st.answer) follow(); };
        await until(answerAt);
        follow(); G.tick = null; st.answer = quiz.a;
        pets.forEach((e) => S.mark(e, null)); S.bars = true;
        const me = mine();
        const right = pets.filter((e) => e.side === quiz.a); const wrong = pets.filter((e) => e.side !== quiz.a);
        text('.cb-quiz b', `정답은 ${quiz.a.toUpperCase()}!`); text('.cb-quiz span', quiz.w || quiz.q); box.className = 'cb-quiz on done';
        const boost = answerAt + 2700 + CB_MS.boost;
        right.forEach((e, i) => { e.boost = boost; S.at(120 + i * 34, () => { e.aura = 0.85; e.vz = 1.15; e.jz = 0.01; const c = S.center(e); S.glow(c.x, c.y, '#fff0a0', e.home.s * 0.8, 420); S.burst(['star', 'sparkle'], c.x, c.y, 4, { speed: e.home.s * 1.6, s: e.home.s * 0.16, life: 640, g: 120 }); }); });
        if (me && me.side === quiz.a) { G.boostUntil = boost; tally.q += 1; tally.qt = Math.max(0, Math.round((G.ox.at || answerAt) - s.at)); }
        // 틀린 쪽(그리고 못 고른 친구)에는 불덩이가 떨어져요
        B.face = quiz.a === 'o' ? -1 : 1; void play(B, SPIT_CLIP);
        const spot = arena.ox[quiz.a === 'o' ? 'x' : 'o'];
        const drops = [...wrong.map((e) => () => ({ e, x: e.home.x, y: e.home.y })), ...[0, 1, 2].map(() => () => ({ e: null, x: S.field.x + spot.x + rand(-0.75, 0.75) * arena.ox.rx, y: S.field.y + spot.y + rand(-0.6, 0.6) * arena.ox.ry }))];
        drops.forEach((f, i) => at(answerAt + 700 + i * 95, () => { const d = f(); const z = Math.max(60, B.home.s * 0.34); S.proj({ from: { x: d.x + S.field.w * 0.16, y: -40 }, to: () => ({ x: d.x, y: d.y - z * 0.2 }), ms: 360, name: 'fireball', w: z, face: true, rot: Math.PI * 0.82, glow: '#ff7a1a', trailMs: 18, trail: (x, y) => S.bit('ember', x, y, { s: z * 0.4, life: 320 }), onDone: (p) => { S.sheet('boom-fire', p.x, p.y, { w: z * 2 }); S.shake(9, 260); if (d.e) { showHit(d.e, false, true); S.mark(d.e, 'dizzy', 1100); if (d.e.mine) takeHit(CB_HURT.ox, false); } } }); }));
        if (me) at(answerAt + 620, () => { const c = S.top(me); const ok = me.side === quiz.a; num(ok ? '정답! 힘이 두 배!' : me.side ? '아까워요!' : '못 골랐어요!', c.x, c.y - 14, 28 * unit(), ok ? '#fff3b0' : '#ffc9bd', { ms: 1500, rise: 0.5 }); });
        await until(answerAt + 2700);
        st.off = now(); box.classList.remove('on'); pets.forEach((e) => { e.side = ''; });
        setForm('ring'); unpress();
        call(`${right.length}명 정답!`, right.length ? '맞힌 친구는 잠깐 힘이 두 배예요' : '괜찮아요, 다시 힘을 모아요', 'good');
        await until(s.end);
    }

    /* ---------- 3. 친구 구하기 ---------- */

    function freeFriend(e, ok = true) {
        const c = S.center(e);
        e.trap = null; e.float = false;
        S.sheet('boom-star', c.x, c.y, { w: e.home.s * 2.2 }); S.sheet('ring-star', c.x, c.y, { w: e.home.s * 2.4 });
        S.burst('shard', c.x, c.y, 18, { speed: e.home.s * 3.6, s: e.home.s * 0.26, life: 900, g: 900 });
        S.shake(12, 320); S.flash('#ffe6f2', 0.45, 200);
        e.vz = 1.5; e.jz = 0.02; if (ok) S.say(e, pick(['고마워!', '살았다!', '최고야!']), 1700);
        const next = pets.find((v) => v.trap) || null;
        pets.forEach((p) => { if (p.aim === e || p === e) p.aim = next; if (p.aim) p.team = p.aim.team; });
        // 내가 풀려났으면 이제 나도 친구를 구하러 가요.
        if (e.mine && ok && next) { text('.cb-wide.is-knock b', '톡톡톡!'); call('이제 친구를 구해요!', '남은 수정을 톡톡 두드려요', 'hot'); }
        stage.relayout();
    }
    /** 두드린 자리에서 조각이 튀어요 */
    function knockHit(e, v) {
        const a = S.center(e); const c = S.center(v); const d = Math.hypot(a.x - c.x, a.y - c.y); const k = d > 2 ? Math.min(1, ((v.goal || v.home).s * 0.62) / d) : 0;
        const x = e === v ? c.x + rand(-0.4, 0.4) * v.home.s : c.x + (a.x - c.x) * k; const y = e === v ? c.y + rand(-0.5, 0.35) * v.home.s : c.y + (a.y - c.y) * k * 0.7;
        if (v.trap) { v.trap.shake = 1; v.trap.white = 1; }
        S.burst(['shard', 'sparkle'], x, y, e.mine ? 5 : 3, { speed: v.home.s * 2, s: v.home.s * 0.15, life: 480, g: 700 });
        S.sheet(e.mine ? 'hit-fight' : `hit-${e.type}`, x, y, { w: v.home.s * (e.mine ? 0.8 : 0.42), rot: rand(0, 6) });
        S.shake(e.mine ? 4 : 1.4, 120);
    }
    function knock(want = null) {
        const R = G.rescue; const e = mine();
        if (!R || !R.on || !e) return;
        const v = e.trap ? e : want && want.trap ? want : e.aim && e.aim.trap ? e.aim : pets.find((p) => p.trap);
        if (!v || !v.trap || e.walk > 0.6) return;
        if (!e.trap) e.aim = v;
        R.taps[v.team ? 'b' : 'a'] += e.trap ? 0.5 : 1; R.count += 1; tally.r += 1;
        client.input(R.i, { ...R.taps });
        text('.cb-wide.is-knock small', `${R.count}번`); press(e);
        knockHit(e, v);
        if (e.trap) { e.vrot += rand(-160, 160); e.vsq += 1.4; } else if (!e.acting) { e.acting = true; void play(e, KNOCK_CLIP, { rate: 1.5 }).then(() => { e.acting = false; }); }
    }
    /** 두 친구가 수정에 갇혀요. 모두 달려가 톡톡 두드려서 깨요. */
    async function rescueScene(s) {
        const me = mine(); const ready = s.at + CB_MS.rescueReady; const two = s.two.map((sid) => byId[sid]);
        const trapped = !!me && s.two.includes(id);
        G.mode = 'rescue'; screen('battle'); pad('rescue'); S.shakeK = 0.7;
        G.rescue = { i: s.i, on: false, count: 0, taps: { a: 0, b: 0 }, seen: {} };
        const old = cbInputs(client.view, s.i)[id]; if (old && typeof old === 'object') { G.rescue.taps = { a: Number(old.a) || 0, b: Number(old.b) || 0 }; }
        text('.cb-wide.is-knock small', '0번'); text('.cb-wide.is-knock b', trapped ? '흔들기!' : '톡톡톡!'); $('.cb-timebar i').style.transform = 'scaleX(1)';
        call(trapped ? '내가 갇혔어요!' : '친구가 갇혔어요!', trapped ? '흔들면서 버텨요. 친구들이 구하러 와요!' : '수정을 톡톡 두드려서 구해 줘요', 'hot'); todo('수정을 톡톡 두드려요!');
        at(s.at, () => void stage.bossRage(), 400);
        at(s.at + 600, () => { S.dim(0.22, true); B.aura = 0; });
        // 붉은 빛이 친구를 들어 올려 가둬요
        two.forEach((e, i) => { if (e) at(s.at + 600 + i * 160, () => { S.proj({ from: S.mouth(B), to: () => S.center(e), ms: 320, name: 'star2', w: e.home.s * 0.4, vr: 14, glow: '#ff3d8f', trail: (x, y) => S.bit('star2', x, y, { s: e.home.s * 0.16, life: 260 }), onDone: () => { S.flash('#ff9cc8', 0.4, 180); S.glow(S.center(e).x, S.center(e).y, '#ff3d8f', e.home.s * 1.2, 420); } }); }); });
        await until(s.at + 1120);
        B.aura = 0; S.dim(0.22, true);
        two.forEach((e, i) => { if (!e || cbCracked(client.view, s.i, i) >= 1) return; e.team = i; e.float = true; e.trap = { hp: 100, t: 0, shake: 0, white: 0 }; });
        const rest = pets.filter((e) => !e.trap).sort((a, b) => a.home.x - b.home.x);
        rest.forEach((e, i) => { e.team = two[1] && two[1].trap && i >= rest.length / 2 ? 1 : 0; e.aim = two[e.team] || null; e.next = 0; });
        setForm('help');
        const box = { off: false }; G.clean.push(() => { box.off = true; });
        [true, false].forEach((inner) => S.draw(s.end - s.at + 14000, () => { if (box.off) return; two.forEach((e) => { if (e && e.trap) drawCrystal(S, e, inner, now); }); }, { layer: inner ? 'back' : 'front' }));
        two.forEach((e) => { if (e && !e.mine) at(s.at + 1700, () => line(e, ['살려 줘!', '여기야!', '도와줘!'], 1700)); });
        const saves = rest.filter((e) => !e.mine);
        if (saves.length) { at(ready + 900, () => line(pick(saves), ['조금만 버텨!', '구해 줄게!'])); at(ready + 2400, () => line(pick(saves), ['거의 다 됐어!', '금이 갔어!'])); }
        await until(ready);
        G.rescue.on = true;
        let was = now();
        G.tick = () => {
            const R = G.rescue; const dt = now() - was; was = now(); const t = now();
            const got = cbInputs(client.view, s.i);
            two.forEach((e, v) => { if (!e || !e.trap) return; const k = cbCracked(client.view, s.i, v); e.trap.t += dt; e.trap.hp = 100 * (1 - k); if (t > (e.trap.kick || 0)) { e.trap.kick = t + rand(380, 800); e.vrot += rand(-120, 120); } if (k >= 1 && R.on) freeFriend(e); });
            // 친구들이 두드린 만큼 콩콩
            pets.forEach((e) => {
                if (e.mine) return;
                const x = got[e.id]; const o = R.seen[e.id] || { a: 0, b: 0 };
                if (x && typeof x === 'object') { const da = (Number(x.a) || 0) - o.a; const db = (Number(x.b) || 0) - o.b; if (da > 0 || db > 0) { e.knocks += da + db; const v = two[db > da ? 1 : 0]; if (v && v.trap && !e.trap) e.aim = v; R.seen[e.id] = { a: Number(x.a) || 0, b: Number(x.b) || 0 }; press(e); } }
                if (e.knocks <= 0 || t < e.next) return;
                if (e.trap) { e.knocks = 0; e.next = t + 300; e.vrot += rand(-150, 150); e.trap.shake = 1; return; }
                if (e.acting || e.walk > 0.3) return;
                const v = e.aim; e.knocks = 0; e.next = t + rand(300, 460); e.acting = true;
                void play(e, KNOCK_CLIP, { rate: rand(1.1, 1.4), on: { hit: () => { if (v && v.trap) knockHit(e, v); } } }).then(() => { e.acting = false; });
            });
            $('.cb-timebar i').style.transform = `scaleX(${clamp((ready + CB_MS.rescueMax - T()) / CB_MS.rescueMax, 0, 1)})`;
        };
        await untilTrue(() => T() >= G.b.step.freeAt || (G.b.step.done && !two.some((e) => e && e.trap)));
        const all = !!G.b.step.done; const endAt = Math.max(G.b.step.freeAt, all ? 0 : T() - 200);
        G.rescue.on = false; G.tick = null; pad('wait');
        two.forEach((e) => { if (!e || !e.trap) return; freeFriend(e, all); if (!all) { showHit(e, false); if (e.mine) takeHit(CB_HURT.ox, false); } });
        box.off = true;
        call(all ? '친구를 모두 구했어요!' : '보스가 수정을 거뒀어요!', all ? '' : '다음에는 더 빨리 두드려 봐요', all ? 'good' : '');
        pets.forEach((e) => { e.aim = null; });
        await until(endAt + 700);
        setForm('ring'); S.dim(0, true); unpress();
        // 구해 준 친구들과 함께 되갚기
        G.mode = 'boom'; S.shakeK = 1;
        await until(endAt + 1200);
        if (all) two.forEach((e, i) => { if (e) S.at(i * 180, () => void strike(e, 2, { total: 0, rate: 1.1 })); });
        await until(endAt + CB_MS.rescueAfter);
    }

    /* ---------- 4. 하나 둘 셋 ---------- */

    const glitter = (e) => { e.aura = 1; press(e); const c = S.top(e); S.burst(['sparkle', 'star'], c.x, c.y, 4, { speed: e.home.s * 1.5, s: e.home.s * 0.18, life: 520, g: -80 }); S.glow(c.x, c.y, e.glow, e.home.s * 0.8, 320); };
    function syncPress() {
        const y = G.sync; const e = mine();
        if (!y || !y.on || !e || y.got.has(id)) return;
        const d = Math.round(T() - y.zero);
        if (d < -CB_MS.syncClose) { text('.cb-round.is-sync small', '셋까지 기다려요'); return; }
        y.got.add(id); tally.s = Math.abs(d); client.input(y.i, d, { fast: true });
        glitter(e); $('.cb-round.is-sync').classList.add('sel');
    }
    /** '셋'에 다 같이 눌러요. 반 넘게 한꺼번에 누르면 크게 터져요. */
    async function syncScene(s) {
        const zero = s.at + CB_MS.syncZero; const BEAT = 900; const btn = $('.cb-round.is-sync');
        G.finale = true; G.hpLock = s.from;
        G.mode = 'sync'; screen('battle'); pad('sync'); S.shakeK = 1; btn.classList.remove('sel'); text('.cb-round.is-sync small', '한 번만 눌러요');
        call('하나 둘 셋!', '셋에 다 같이 눌러요', 'gold'); todo('셋에 다 같이 눌러요!');
        S.dim(0.5, true); B.face = 1;
        at(zero - BEAT * 2 - 60, callOff, 9000);
        G.sync = { i: s.i, zero, on: true, got: new Set() };
        if (cbInputs(client.state, s.i)[id] !== undefined) G.sync.got.add(id);
        const big = $('.cb-beat');
        [0, 1, 2].forEach((i) => at(zero - BEAT * (2 - i), () => {
            text(big, ['하나', '둘', '셋!'][i]); big.className = 'cb-beat'; void big.offsetWidth; big.className = `cb-beat on b${i}`;
            again(btn, 'tick');
            pets.forEach((e, n) => S.at(n * 9, () => { e.vz = i === 2 ? 1.7 : 0.95; e.jz = Math.max(e.jz, 0.01); }));
            S.shake(3 + i * 2, 160);
        }));
        G.tick = () => { const got = cbInputs(client.state, s.i); pets.forEach((e) => { if (!e.mine && got[e.id] !== undefined && !G.sync.got.has(e.id)) { G.sync.got.add(e.id); glitter(e); } }); };
        await until(zero + CB_MS.syncClose);
        G.sync.on = false; pad('wait');
        await untilTrue(() => G.b.steps.some((x) => x.i === s.i && x.res));
        const { res } = G.b.steps.find((x) => x.i === s.i);
        big.className = 'cb-beat'; callOff();
        // 누른 때를 한 줄에 보여 줘요
        const got = cbInputs(client.view, s.i);
        const list = pets.filter((e) => Number.isFinite(Number(got[e.id]))).map((e) => ({ e, d: Number(got[e.id]) }));
        const my = id && Number.isFinite(Number(got[id])) ? Number(got[id]) : null;
        $('.cb-dots').innerHTML = list.map((x, i) => `<i class="${x.e.mine ? 'me' : ''}${Math.abs(x.d) > CB_SYNC_WINDOW ? ' far' : ''}" style="left:${50 + (clamp(x.d, -600, 600) / 600) * 46}%;top:${[0, 34, 68][i % 3]}%;${bossFaceCss(x.e.face0)}"></i>`).join('');
        text('.cb-beatline b', `${Math.max(res.m, res.n)}명 중 ${res.n}명이 한꺼번에!`);
        text('.cb-beatline span', tv ? '' : my === null ? '이번에는 못 눌렀어요' : `나는 셋에서 ${(Math.abs(my) / 1000).toFixed(2)}초 차이`);
        if (T() < s.at + CB_MS.sync - 2800) { $('.cb-beatline').classList.add('on'); await wait(1700); $('.cb-beatline').classList.remove('on'); }
        G.mode = 'boom'; G.tick = null;
        const share = res.ok ? s.from : s.from * 0.45; const { hp } = client.state.meta;
        await still(stage.teamUlt(pets.map((e) => e.id), (c) => {
            num(comma(share * hp * (0.9 + 0.1 * Math.min(1, res.n / Math.max(1, res.m)))), c.x, c.y - B.home.s * 0.2, 62 * unit(), '#ffe14d', { ms: 1500, rise: 0.5 });
            if (id) tally.d += (share * hp) / Math.max(1, pets.length);
            G.hpLock = res.ok ? 0 : s.from - share;
            if (res.ok) stage.finishBlow();
        }));
        S.dim(0, true); S.shakeK = 0.35; unpress();
        if (!res.ok) call('조금 엇갈렸어요!', '다시 힘을 모아서 한 번 더!', '');
        G.finale = false;
    }

    /* ---------- 끝난 뒤: 상은 모두에게 하나씩 ---------- */

    const tookPart = () => { const st = client.state; return !!(id && st.who && st.who[id] && ((st.act && st.act[id] && Number(st.act[id].n) > 0) || Object.values(st.in || {}).some((x) => x && x[id] !== undefined))); };
    async function overScene() {
        const over = client.state.over || { w: 0, at: T() }; const win = !!over.w;
        G.mode = 'over'; pad('wait'); S.bars = false; screen('battle'); todo('');
        if (!G.done) {
            G.done = true; client.flush();
            const part = tookPart();
            if (id && client.state.who && client.state.who[id]) client.stat({ ...tally, d: Math.round(tally.d), b: Math.round(tally.b), t: Math.round(tally.t) });
            // 여러 기기가 한꺼번에 저장하지 않게 조금씩 엇갈려서 받아요.
            if (part && onReward) setTimeout(() => { void Promise.resolve(onReward({ win, pet: petOf(G.picked) })).then((t) => { G.gain = String(t || ''); if (G.result) paintResult(); }).catch((e) => console.warn('classBoss reward', e)); }, rand(200, 2600));
        }
        if (T() - over.at < 15000 && !G.result) {
            if (win) {
                G.hpLock = 0; S.shakeK = 1;
                await still(stage.win());
                await wait(560);
                call('다 같이 이겼어요!', '', 'gold');
                S.at(900, () => shuffle(pets.filter((e) => !e.mine)).slice(0, 3).forEach((e, i) => S.at(i * 420, () => line(e, ['해냈다!', '우리가 이겼어!', '또 하자!'], 1800))));
                await wait(3000);
            } else {
                stage.lose(); S.shake(10, 500);
                call('시간이 다 됐어요!', `보스 체력을 ${Math.round((1 - G.shownHp) * 100)}% 깎았어요`, 'hot');
                await wait(3000);
            }
        }
        callOff(); showResult();
    }
    function showResult() { G.result = true; paintResult(); paintButtons(); screen('result'); }
    function paintButtons() {
        $('.cb-again').hidden = !(host && onAgain) && !G.offer;
        text('.cb-again', G.offer ? '한 번 더 참가하기' : '한 번 더'); text('.cb-bye', host && !G.offer ? '끝내기' : '나가기');
    }
    function paintResult() {
        const st = client.state;
        if (!st.meta) return; // 방이 지워진 뒤에는 마지막 모습을 그대로 둬요
        const win = !!(st.over && st.over.w);
        const ids = pets.map((e) => e.id).filter((x) => st.stat && st.stat[x]);
        const won = cbAwards(st.stat || {}, ids.length ? ids : pets.map((e) => e.id));
        text('.cb-card h2', win ? '다 같이 이겼어요!' : '보스가 도망갔어요!');
        const cut = Math.round((1 - G.shownHp) * 100);
        text('.cb-card > p', win ? '' : `보스 체력을 ${cut}% 깎았어요. ${cut >= 55 ? '한 번 더 하면 이길 수 있어요!' : '더 많이 모여서 다시 도전해 봐요!'}`);
        const me = mine(); const p = $('.cb-prize');
        p.hidden = tv || !me;
        if (me) { p.querySelector('i').style.cssText = bossFaceCss(me.face0); const a = won[id]; text(p.querySelector('b'), a ? a.name : '함께해서 고마워요'); text(p.querySelector('.cb-why'), a ? a.why : ''); text(p.querySelector('.cb-gain'), G.gain); }
        const list = $('.cb-prizes');
        list.innerHTML = pets.filter((e) => !e.mine && won[e.id]).map((e) => `<li><i style="${bossFaceCss(e.face0)}"></i><b></b><span></span></li>`).join('');
        pets.filter((e) => !e.mine && won[e.id]).forEach((e, i) => { text(list.children[i].querySelector('b'), won[e.id].name); text(list.children[i].querySelector('span'), e.nick); });
    }

    /* ---------- 누르기 ---------- */

    /** 누르는 즉시 반응하게 pointerdown 을 쓰고, 키보드로 눌러도 되게 click 도 받아요 */
    const onPress = (el, fn) => { el.addEventListener('pointerdown', (ev) => { ev.preventDefault(); fn(ev); }); el.addEventListener('click', (ev) => { if (ev.detail === 0) fn(ev); }); };
    skillBtn.forEach((b, k) => onPress(b, () => useSkill(k)));
    onPress($('.cb-skill.is-guard'), guard);
    onPress($('.cb-round.is-guard'), guard);
    onPress($('.cb-wide.is-o'), () => pickSide('o')); onPress($('.cb-wide.is-x'), () => pickSide('x'));
    onPress($('.cb-wide.is-knock'), () => knock());
    onPress($('.cb-round.is-sync'), syncPress);
    // 전장을 바로 눌러도 돼요: 갇힌 친구, O·X 바닥
    $('.cb-field').addEventListener('pointerdown', (ev) => {
        if (tv) return;
        const r = root.getBoundingClientRect(); const f = $('.cb-field').getBoundingClientRect(); const x = ev.clientX - r.left;
        if (G.pad === 'ox') pickSide(ev.clientX - f.left < f.width / 2 ? 'o' : 'x');
        else if (G.pad === 'rescue') knock(pets.filter((e) => e.trap).sort((a, b) => Math.abs(a.home.x - x) - Math.abs(b.home.x - x))[0]);
        else if (G.pad === 'sync') syncPress();
        else if (G.pad === 'guard') guard();
        else if (G.pad === 'free') useSkill(0);
    });
    const onKey = (ev) => {
        if (ev.key === 'Escape' || ev.metaKey || ev.ctrlKey || ev.altKey) return;
        ev.stopPropagation();
        if (ev.repeat || tv) return;
        const k = ev.key;
        if (['1', '2', '3'].includes(k)) useSkill(Number(k) - 1);
        else if (G.pad === 'ox' && (k === 'ArrowLeft' || k === 'o' || k === 'O')) pickSide('o');
        else if (G.pad === 'ox' && (k === 'ArrowRight' || k === 'x' || k === 'X')) pickSide('x');
        else if (k === ' ' && !(ev.target && ev.target.closest && ev.target.closest('.cb-room, .cb-result, .cb-tools'))) { ev.preventDefault(); if (G.pad === 'sync') syncPress(); else if (G.pad === 'rescue') knock(); else guard(); }
    };
    window.addEventListener('keydown', onKey, true);
    $('.cb-who').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b || G.mode !== 'lobby') return; const p = myPets[Number(b.dataset.i)]; if (!p || p.key === G.picked) return; G.picked = p.key; paintWho(); paintPad(); void sit(); });
    $('.cb-level').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; G.level = Number(b.dataset.v) || 100; paintLevel(); });
    $('.cb-start').addEventListener('click', () => void startBattle());
    $('.cb-quit').addEventListener('click', () => {
        if (G.result || G.mode === 'gone' || G.mode === 'load' || Date.now() - G.quitAt < 3000) { close(); return; }
        G.quitAt = Date.now(); tip(host ? '한 번 더 누르면 이 화면을 닫아요' : '한 번 더 누르면 나가요', 2600);
    });
    $('.cb-bye').addEventListener('click', () => close({ end: true }));
    $('.cb-again').addEventListener('click', () => { const f = G.offer || onAgain; if (f) { $('.cb-again').disabled = true; f(); } });
    const full = $('.cb-full');
    if (root.requestFullscreen) full.addEventListener('click', () => { const p = document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen(); if (p && p.catch) p.catch(() => { full.hidden = true; }); }); else full.hidden = true;
    let refitTimer = 0;
    const onSize = () => { clearTimeout(refitTimer); refitTimer = setTimeout(() => { if (G.alive) void stage.refit(); }, 350); };
    window.addEventListener('resize', onSize);
    const offLink = link.onLink ? link.onLink((on) => { if (on && G.joined) void client.back().catch(() => {}); }) : null;
    // 하는 동안 화면이 꺼지지 않게 해요(되는 기기만).
    let lock = null;
    const awake = async () => { try { if (navigator.wakeLock && document.visibilityState === 'visible' && G.alive) lock = await navigator.wakeLock.request('screen'); } catch (_) { /* 안 되는 기기 */ } };
    document.addEventListener('visibilitychange', awake);
    void awake();

    /* ---------- 닫기 ---------- */

    function close({ end = false } = {}) {
        if (!G.alive) return;
        G.alive = false; G.run += 1;
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', onSize);
        document.removeEventListener('visibilitychange', awake);
        if (lock) lock.release().catch(() => {});
        if (offLink) offLink();
        if (document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
        client.flush();
        void Promise.race([client.leave().catch(() => {}), new Promise((ok) => { setTimeout(ok, 900); })]).then(() => { client.dispose(); link.close(); });
        stage.destroy();
        root.remove();
        if (onExit) onExit({ end });
    }

    /* ---------- 준비 ---------- */

    $('.cb-hp').insertAdjacentHTML('beforeend', CB_GATES.map((g, i) => `<em data-at="${g}" style="left:${g * 100}%"><s style="${GATE_ICONS[i] === 'ox' ? '' : bitCss(GATE_ICONS[i])}">${GATE_ICONS[i] === 'ox' ? 'OX' : ''}</s></em>`).join(''));
    $$('[data-bit]').forEach((x) => { x.style.cssText = bitCss(x.dataset.bit); });
    $('.cb-bossface').style.cssText = bossFaceCss({ species: B.species, stage: B.stageNo, shiny: B.shiny, type: CB_BOSS.type }, 2.1);
    $('.cb-host').hidden = !host;
    paintLevel(); paintWho(); paintPad(); paintLobby();
    stage.start();
    void stage.load(60000).catch(() => {});
    if (document.fonts && document.fonts.ready) void document.fonts.ready.then(() => { numbers.clear(); stage.relabel(); });
    return {
        root, client, stage, G, close,
        get alive() { return G.alive; },
        /** 새 보스전이 열렸을 때(결과 화면에 '한 번 더 참가하기'가 나와요) */
        offer(fn) { if (G.offer) return; G.offer = fn; $('.cb-again').disabled = false; paintButtons(); },
        /** 시험용 */
        _press: { useSkill, guard, pickSide, knock, syncPress, startBattle },
    };
}
