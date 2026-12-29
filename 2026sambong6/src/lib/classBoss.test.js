import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CB_AWARDS, CB_MS, CB_SKILL, battleAt, cbAttack, cbAwards, cbBossHp, cbCracked, cbDamage, cbHelp, cbLowest, cbRandom, cbShuffle, cbSpits, cbStepKind, cbSyncResult, cbTakeHit, cbTapNeed, cbTrapped, claimClassBoss, classBossLiveId, dueFacts, sanitizeBossClaims, sanitizeClassBoss } from './classBoss.js';
import { createMemoryRoom, readPath, writePath } from './classBossRoom.js';
import { createBossClient } from './classBossClient.js';

const T0 = 1_800_000_000_000;
const metaOf = (n, over = {}) => ({ v: 1, by: 'tv', at: T0, seed: 77, quiz: [{ q: '달은 스스로 빛을 내요', a: 'x' }], scale: 100, limit: 150, startAt: T0, hp: 100000, ids: Array.from({ length: n }, (_, i) => `s${i + 1}`), tap: cbTapNeed(n), ...over });

describe('다 같이 보스전 규칙', () => {
    it('장면 순서: 싸우기 사이에 막기 → OX → 구하기 → 하나 둘 셋, 그 뒤로는 하나 둘 셋이 되풀이돼요', () => {
        assert.deepEqual(Array.from({ length: 12 }, (_, i) => cbStepKind(i)), ['free', 'guard', 'free', 'ox', 'free', 'rescue', 'free', 'sync', 'free', 'sync', 'free', 'sync']);
    });

    it('시작 전·보스 등장·싸우는 중을 때로 나눠요', () => {
        const s = { meta: metaOf(5, { startAt: 0 }) };
        assert.equal(battleAt({}, T0).phase, 'none');
        assert.equal(battleAt(s, T0).phase, 'lobby');
        s.meta.startAt = T0 + 3000;
        assert.equal(battleAt(s, T0).phase, 'count');
        assert.equal(battleAt(s, T0 + 3000 + 10).phase, 'intro');
        assert.equal(battleAt(s, T0 + 3000 + CB_MS.intro).phase, 'fight');
    });

    it('모두의 데미지를 더해 체력이 줄고, 표시까지 내려가면 장면을 넘길 때가 돼요', () => {
        const s = { meta: metaOf(3), act: { s1: { i: 0, d: 6000 }, s2: { i: 0, d: 4000 }, s3: { i: 2, d: 99999 } } };
        const now = T0 + CB_MS.intro + 5000;
        const b = battleAt(s, now);
        assert.equal(b.step.i, 0);
        assert.equal(b.step.need, 20000);
        assert.ok(Math.abs(b.hp - 0.9) < 1e-9); // 다른 장면(i: 2)에서 준 데미지는 세지 않아요
        assert.deepEqual(dueFacts(s, now), []);
        s.act.s1.d = 16000;
        assert.deepEqual(dueFacts(s, now), [['cut/0', now]]);
        s.cut = { 0: now };
        const g = battleAt(s, now + CB_MS.lead + 1);
        assert.equal(g.step.k, 'guard');
        assert.equal(g.hp, 0.8);
        const f = battleAt(s, now + CB_MS.lead + CB_MS.guard + 1);
        assert.equal(f.step.i, 2);
        assert.equal(f.step.k, 'free');
    });

    it('갇히는 친구: 혼자면 없고, 2~4명은 하나, 5명부터 둘. 모두 구하면 일찍 끝나요', () => {
        assert.equal(cbTrapped(metaOf(1), 5).length, 0);
        assert.equal(cbTrapped(metaOf(3), 5).length, 1);
        assert.equal(cbTrapped(metaOf(13), 5).length, 2);
        const at = (c) => T0 + CB_MS.intro + c;
        const s = { meta: metaOf(13), cut: { 0: at(1000), 2: at(20000), 4: at(50000) } };
        const st = battleAt(s, at(52000)).step;
        assert.equal(st.k, 'rescue');
        const ready = st.at + CB_MS.rescueReady + 100;
        s.in = { 5: { s1: { a: 60, b: 10 }, s2: { a: 50, b: 60 } } };
        assert.equal(cbCracked(s, 5, 0), 1);
        assert.ok(cbCracked(s, 5, 1) < 1);
        assert.deepEqual(dueFacts(s, ready), []);
        s.in[5].s3 = { a: 0, b: 40 };
        assert.deepEqual(dueFacts(s, ready), [['done/5', ready]]);
        s.done = { 5: ready };
        assert.equal(battleAt(s, ready + CB_MS.rescueAfter + 1).step.i, 6);
        // 못 구해도 시간이 지나면 넘어가요
        delete s.done; delete s.in;
        assert.equal(battleAt(s, st.at + CB_MS.rescueReady + CB_MS.rescueMax + CB_MS.rescueAfter + 1).step.i, 6);
        // 혼자일 때는 구하기 장면을 건너뛰어요
        const solo = { meta: metaOf(1), cut: { 0: at(1000), 2: at(20000), 4: at(50000) } };
        assert.equal(battleAt(solo, at(51000)).step.i, 6);
    });

    it('하나 둘 셋: 접속한 친구의 반 넘게 한꺼번에 누르면 이기고, 아니면 다시 싸워요', () => {
        const who = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`s${i + 1}`, { on: i < 5, pw: 500 }]));
        const s = { meta: metaOf(6), who, in: { 7: { s1: 40, s2: -120, s3: 259, s4: 500 } } };
        assert.deepEqual(cbSyncResult(s, 7), { n: 3, m: 5, ok: true });
        s.in[7].s3 = 400;
        assert.deepEqual(cbSyncResult(s, 7), { n: 2, m: 5, ok: false });
        assert.deepEqual(cbSyncResult({ who: {}, in: {} }, 7), { n: 0, m: 0, ok: false });
        const at = T0 + CB_MS.intro;
        const run = { meta: metaOf(1), who: { s1: { on: true, pw: 500 } }, cut: { 0: at + 1, 2: at + 10000, 4: at + 30000, 6: at + 40000 }, in: { 7: { s1: 30 } } };
        const b = battleAt(run, at + 41000);
        assert.equal(b.step.i, 7);
        const t = b.step.at + CB_MS.syncZero + CB_MS.syncClose + CB_MS.syncGrace;
        assert.deepEqual(dueFacts(run, t - 1), []);
        assert.deepEqual(dueFacts(run, t), [['res/7', { n: 1, m: 1, ok: true }]]);
        run.res = { 7: { n: 1, m: 1, ok: true } };
        assert.deepEqual(dueFacts(run, t + 100), [['over', { w: 1, at: t + 100 }]]);
        run.res[7].ok = false;
        const again = battleAt(run, b.step.at + CB_MS.sync + 1);
        assert.equal(again.step.i, 8);
        assert.ok(again.hp < 0.14 && again.hp > 0.05);
    });

    it('시간이 다 되면 싸우는 장면에서만 끝나요(하나 둘 셋 중에는 끝까지 해요)', () => {
        const s = { meta: metaOf(4, { limit: 60 }) };
        const end = T0 + CB_MS.intro + 60000;
        assert.deepEqual(dueFacts(s, end), [['over', { w: 0, at: end }]]);
        s.over = { w: 0, at: end };
        assert.equal(battleAt(s, end + 1).phase, 'over');
        assert.equal(battleAt(s, end + 1).win, false);
        assert.deepEqual(dueFacts(s, end + 5), []);
    });

    it('우연은 씨앗이 같으면 어느 기기에서나 같아요. 불덩이는 고르게 돌아가며 맞아요', () => {
        const r = cbRandom(5, 1, 2); const q = cbRandom(5, 1, 2);
        assert.deepEqual([r(), r(), r()], [q(), q(), q()]);
        assert.deepEqual(cbShuffle([1, 2, 3, 4, 5], 9, 1), cbShuffle([1, 2, 3, 4, 5], 9, 1));
        const meta = metaOf(13); const step = { i: 0, at: T0 };
        const list = cbSpits(meta, step, T0 + 30000);
        assert.deepEqual(list, cbSpits(meta, step, T0 + 30000));
        const hit = {}; list.slice(0, 4).forEach((x) => x.ids.forEach((id) => { hit[id] = (hit[id] || 0) + 1; }));
        assert.equal(Object.keys(hit).length, 12); // 네 번이면 12명이 한 번씩
        assert.ok(Object.values(hit).every((n) => n === 1));
    });

    it('데미지와 보스 체력: 약한 펫이 와도 보스가 그만큼 약해져요. 나간 친구 몫은 남은 친구가 나눠 가져요', () => {
        assert.equal(cbAttack(700), 370);
        assert.ok(cbDamage({ power: 700, skill: 2 }) > cbDamage({ power: 700, skill: 1 }));
        assert.equal(cbDamage({ power: 700, skill: 0, rnd: 0.5 }), 370 * CB_SKILL[0]);
        assert.ok(cbBossHp([700, 700]) > cbBossHp([700, 100]));
        assert.equal(cbBossHp([700], 200), 2 * cbBossHp([700], 100));
        const who = { s1: { on: true, pw: 700 }, s2: { on: false, pw: 700 } };
        assert.equal(cbHelp({ meta: metaOf(2), who }), 2);
        who.s2.on = true;
        assert.equal(cbHelp({ meta: metaOf(2), who }), 1);
    });

    it('막으면 거의 안 아프고, 힐러는 가장 다친 친구부터 도와요', () => {
        assert.equal(cbTakeHit(100, 40), 60);
        assert.ok(cbTakeHit(100, 40, { guard: true }) > 95);
        assert.equal(cbTakeHit(10, 40), 0);
        assert.deepEqual(cbLowest({ s1: 80, s2: 30, s3: 100, s4: 30 }, 2), ['s2', 's4']);
    });

    it('상은 모두에게 하나씩, 어느 기기에서나 같게 나눠요', () => {
        const ids = Array.from({ length: 13 }, (_, i) => `s${i + 1}`);
        const stats = Object.fromEntries(ids.map((id, i) => [id, { d: 1000 * i, b: 10 * i, h: i, g: i % 3, q: i % 2, qt: 100 * i, r: 40 - i, s: i * 20, t: i, c: 0 }]));
        const a = cbAwards(stats, ids);
        assert.deepEqual(a, cbAwards(stats, ids.slice().reverse()));
        assert.equal(Object.keys(a).length, 13);
        assert.equal(new Set(Object.values(a).map((x) => x.name)).size, CB_AWARDS.length);
        assert.equal(a.s1.name, '박자왕');
        assert.equal(Object.keys(cbAwards({}, ['s1', 's2'])).length, 2); // 기록이 없어도 상을 받아요
        assert.equal(Object.keys(cbAwards({}, Array.from({ length: 20 }, (_, i) => `s${i}`))).length, 20);
    });

    it('보상은 같은 전투에서 한 번, 이긴 판은 하루 정해진 횟수만', () => {
        const settings = { winBong: 5, winExp: 40, loseExp: 10, daily: 1 };
        let c = sanitizeBossClaims(null);
        const lose = claimClassBoss(c, { id: 'a', win: false, day: '2026-12-30', settings });
        assert.deepEqual([lose.bong, lose.exp, lose.claims.n], [0, 10, 0]);
        c = lose.claims;
        assert.equal(claimClassBoss(c, { id: 'a', win: true, day: '2026-12-30', settings }).error, 'claimed');
        const win = claimClassBoss(c, { id: 'b', win: true, day: '2026-12-30', settings });
        assert.deepEqual([win.bong, win.exp, win.limited], [5, 40, false]);
        const more = claimClassBoss(win.claims, { id: 'c', win: true, day: '2026-12-30', settings });
        assert.deepEqual([more.bong, more.exp, more.limited], [0, 0, true]);
        assert.equal(claimClassBoss(more.claims, { id: 'd', win: true, day: '2026-12-31', settings }).bong, 5);
    });

    it('초대는 연 지 40분까지만 보여요. 이상한 설정은 다듬어요', () => {
        assert.equal(classBossLiveId({ live: { id: 'b1', at: T0 } }, T0 + 1000), 'b1');
        assert.equal(classBossLiveId({ live: { id: 'b1', at: T0 } }, T0 + 41 * 60000), '');
        assert.equal(classBossLiveId(null, T0), '');
        assert.deepEqual(sanitizeClassBoss({ scale: 9999, winBong: -3, daily: 'x', live: { id: '../bad' } }), { scale: 300, limit: 150, winBong: 0, winExp: 40, loseExp: 10, daily: 1, live: { id: 'bad', at: 0 } });
    });
});

/* ---------- 여러 기기가 함께 하는 전투(시간을 빨리 돌려 흉내) ---------- */

/** 시간을 마음대로 넘기는 시계 */
function virtualClock() {
    let t = T0; const q = [];
    return { now: () => t, later: (fn, ms) => { q.push({ at: t + ms, fn, n: q.length + Math.random() * 1e-6 }); }, step(ms) { const end = t + ms; for (;;) { let k = -1; for (let i = 0; i < q.length; i += 1) if (q[i].at <= end && (k < 0 || q[i].at < q[k].at)) k = i; if (k < 0) break; const [x] = q.splice(k, 1); t = Math.max(t, x.at); x.fn(); } t = end; } };
}
/** 학생 한 명 흉내: 부지런함(0~1)에 맞춰 기술·막기·OX·톡톡·셋을 눌러요 */
function player(client, id, { busy = 0.7, seed = 1 } = {}) {
    const rnd = cbRandom(seed, 3); let next = 0; const cool = [0, 0, 0]; const did = {}; const taps = { a: 0, b: 0 }; const seen = [];
    return {
        client, seen,
        act() {
            const t = client.now(); const b = client.battle(); const s = b.step;
            client.tick();
            if (b.phase !== 'fight' || !s || t < s.at) return;
            if (seen[seen.length - 1] !== s.i) seen.push(s.i);
            if (s.k === 'free' && !s.cut && t >= next) {
                const k = cool[2] <= t ? 2 : cool[1] <= t ? 1 : 0; cool[k] = t + [0, 4200, 9000][k];
                client.hit(s.i, cbDamage({ power: 600, skill: k, crit: rnd() < 0.25, rnd: rnd(), boost: client.help() }), { skill: k }); next = t + [620, 720, 900][k] / busy;
            }
            if (s.k === 'guard' && !did[s.i] && t > s.at + 3300) { did[s.i] = 1; client.input(s.i, rnd() < 0.9 ? 1 : 0, { fast: true }); }
            if (s.k === 'ox' && !did[s.i] && t > s.at + 3000) { did[s.i] = 1; client.input(s.i, rnd() < 0.7 ? 'x' : 'o'); }
            if (s.k === 'rescue' && t > s.at + CB_MS.rescueReady && t < s.freeAt && !s.two.includes(id) && rnd() < 0.42 * busy) { const v = s.two.length > 1 && (cbCracked(client.state, s.i, 0) >= 1 || (Number(id.slice(1)) % 2 && cbCracked(client.state, s.i, 1) < 1)) ? 'b' : 'a'; taps[v] += 1; client.input(s.i, { ...taps }); }
            if (s.k === 'sync' && !did[s.i] && t >= s.at + CB_MS.syncZero + 40) { did[s.i] = 1; client.input(s.i, Math.round(t - s.at - CB_MS.syncZero + (rnd() - 0.5) * 200), { fast: true }); }
        },
    };
}
function setUp(n, { lag = 90, busy = 0.7, limit = 150, scale = 100 } = {}) {
    const clock = virtualClock(); const room = createMemoryRoom({ now: clock.now, later: clock.later });
    const tv = createBossClient({ link: room.link({ lag: 60 }) });
    writePath(room.server, 'meta', { v: 1, by: 'tv', at: T0, seed: 4242, quiz: [{ q: '달은 스스로 빛을 내요', a: 'x' }], scale, limit });
    const kids = Array.from({ length: n }, (_, i) => { const id = `s${i + 1}`; const link = room.link({ lag: typeof lag === 'function' ? () => lag(i) : lag, skew: 0 }); const c = createBossClient({ link, id }); void c.join({ sp: 'emberkit', st: 3, sh: false, pw: 600, lv: 25 }, `u${i}`); return { ...player(c, id, { busy, seed: i + 5 }), link, id }; });
    clock.step(500);
    const ids = kids.map((k) => k.id);
    return { clock, room, tv, kids, ids, go() { void tv.start({ hp: cbBossHp(ids.map(() => 600), scale), ids, tap: cbTapNeed(n) }); }, run(ms, each = null) { for (let t = 0; t < ms; t += 50) { clock.step(50); tv.tick(); kids.forEach((k) => { if (!k.gone) k.act(); }); if (each) each(clock.now()); if (room.server.over) break; } } };
}

describe('여러 기기가 함께 하는 보스전', () => {
    it('13명이 끝까지 하고, 모든 기기가 같은 장면을 차례로 봐요', async () => {
        const g = setUp(13, { lag: () => 60 + Math.random() * 180 });
        g.go(); g.run(170000);
        assert.deepEqual({ w: g.room.server.over && g.room.server.over.w }, { w: 1 });
        const took = (g.room.server.over.at - g.tv.state.meta.startAt) / 1000;
        assert.ok(took > 55 && took < 120, `걸린 시간 ${took}초`);
        g.kids.forEach((k) => assert.deepEqual(k.seen, [0, 1, 2, 3, 4, 5, 6, 7]));
        assert.equal(Object.keys(g.room.server.cut).length, 4);
        assert.equal(Object.keys(g.room.server.in[1]).length, 13); // 막기를 모두 적었어요
        assert.ok(g.room.writes < 13 * 130 + 200, `적은 횟수 ${g.room.writes}`);
    });

    it('TV 화면이 꺼지고 다섯 명이 나가도 남은 친구들이 이겨요', async () => {
        const g = setUp(13);
        g.go(); let done = false; const t0 = g.clock.now();
        g.run(200000, (t) => { if (!done && t - t0 > 15000) { done = true; g.tv.dispose(); g.tv.tick = () => {}; g.kids.slice(0, 5).forEach((k) => { k.gone = true; k.link.drop(); }); } });
        assert.equal(g.room.server.over && g.room.server.over.w, 1);
        assert.equal(Object.values(g.room.server.who).filter((w) => w.on).length, 8);
    });

    it('혼자여도, 셋이어도 끝까지 할 수 있어요', async () => {
        for (const n of [1, 3]) { const g = setUp(n); g.go(); g.run(200000); assert.equal(g.room.server.over && g.room.server.over.w, 1, `${n}명`); }
    });

    it('아무도 안 누르면 시간이 다 돼서 끝나요', async () => {
        const g = setUp(4, { limit: 60 });
        g.kids.forEach((k) => { k.act = () => k.client.tick(); });
        g.go(); g.run(90000);
        assert.equal(g.room.server.over && g.room.server.over.w, 0);
    });

    it('어려움(체력 150%)도 보통으로 누르면 시간 안에 이길 수 있어요', async () => {
        const g = setUp(13, { scale: 150, busy: 0.75 });
        g.go(); g.run(200000);
        assert.equal(g.room.server.over && g.room.server.over.w, 1);
    });

    it('방 흉내: 먼저 적은 사실만 남고, 끊기면 남겨 둔 값이 적혀요', async () => {
        const clock = virtualClock(); const room = createMemoryRoom({ now: clock.now, later: clock.later });
        const a = room.link({ lag: 50 }); const b = room.link({ lag: 80 });
        const got = []; void a.once('cut/0', 1).then((x) => got.push(['a', x])); void b.once('cut/0', 2).then((x) => got.push(['b', x]));
        clock.step(300); await Promise.resolve(); await Promise.resolve();
        assert.equal(room.server.cut[0], 1);
        assert.deepEqual(got.sort(), [['a', true], ['b', false]]);
        void b.put('who/s1', { on: true }); void b.bye('who/s1/on', false); clock.step(200); b.drop(); clock.step(200);
        assert.equal(readPath(room.server, 'who/s1/on'), false);
    });

    it('새로고침하고 돌아와도 내가 준 데미지가 이어져요', async () => {
        const room = createMemoryRoom({ lag: () => 1 }); const host = room.link(); const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
        await host.put('meta', { v: 1, by: 'tv', at: 1, seed: 3, startAt: Date.now() - 9000, hp: 50000, ids: ['s1'], tap: 14, limit: 150, scale: 100 });
        await wait(20);
        const pet = { sp: 'emberkit', st: 3, sh: false, pw: 600, lv: 25 };
        const a = createBossClient({ link: room.link(), id: 's1' }); await wait(20); await a.join(pet, 'dev'); await wait(20);
        a.hit(0, 500); a.hit(0, 300); a.tick(); await wait(20);
        assert.equal(room.server.act.s1.d, 800); a.dispose();
        const b = createBossClient({ link: room.link(), id: 's1' }); await wait(20); await b.join(pet, 'dev'); await wait(20);
        b.hit(0, 200); b.tick(); await wait(20);
        assert.equal(room.server.act.s1.d, 1000); assert.equal(room.server.act.s1.n, 3); b.dispose();
    });
    it('방이 없어지면 아무것도 보내지 않아요', async () => {
        const room = createMemoryRoom({ lag: () => 1 }); const host = room.link(); const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
        await host.put('meta', { v: 1, by: 'tv', at: 1, seed: 3 }); await wait(20);
        const a = createBossClient({ link: room.link(), id: 's1' }); await wait(20); await a.join({ sp: 'emberkit', st: 1, sh: false, pw: 80, lv: 1 }, 'dev'); await wait(20);
        ['meta', 'who', 'act'].forEach((k) => { void host.put(k, null); }); await wait(30);
        a.hit(-1, 10); a.guard(); a.input(1, 'o', { fast: true }); a.tick(); a.flush(); a.stat({ d: 1 }); await a.leave(); await wait(30);
        assert.deepEqual(room.server, {}); a.dispose();
    });
});
