/**
 * 다 같이 보스전: 진짜 SDK 와 보안 규칙으로 여러 기기를 붙여 봐요.
 * 실행: npm run test:boss (에뮬레이터가 없으면 건너뛰어요)
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import { get, ref, set } from 'firebase/database';
import { bossDb, closeBossRoom, openBossLink, openBossRoom } from '../classBossLink.js';
import { createBossClient } from './classBossClient.js';
import { CB_MS, cbBossHp, cbCracked, cbDamage, cbTapNeed } from './classBoss.js';

const HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || '';
const [host, port] = HOST.split(':');
const CLASS = 'test-class';
const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

describe('다 같이 보스전(에뮬레이터)', { skip: !HOST && '에뮬레이터가 없어요' }, () => {
    const apps = [];
    async function device(name) {
        const app = initializeApp({ apiKey: 'demo', projectId: 'demo-sambong', appId: 'demo' }, name);
        apps.push(app);
        const auth = getAuth(app);
        connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
        await signInAnonymously(auth);
        const db = bossDb({ app, emulator: { host, port: Number(port) }, url: `http://${HOST}?ns=demo-sambong-default-rtdb` });
        return { app, db, uid: auth.currentUser.uid };
    }
    const denied = async (p) => { try { await p; return false; } catch (e) { return /permission/i.test(String(e.code || e.message || e)); } };
    let tv; let kids;
    before(async () => { tv = await device('tv'); kids = await Promise.all(Array.from({ length: 13 }, (_, i) => device(`kid${i + 1}`))); });
    after(async () => { await Promise.all(apps.map((a) => deleteApp(a).catch(() => {}))); });

    it('규칙: 남의 자리·지난 사실·보스전 설정은 못 바꿔요', async () => {
        const battleId = 'rules'; const at = (d, path) => ref(d.db, `bossRaid/${CLASS}/${battleId}/${path}`);
        await openBossRoom({ db: tv.db, classId: CLASS, battleId, meta: { by: tv.uid, seed: 1, quiz: [{ q: '달은 스스로 빛을 내요', a: 'x' }], scale: 100, limit: 150 } });
        const [a, b] = kids;
        const pet = { sp: 'emberkit', st: 3, sh: false, pw: 600, lv: 25, on: true, at: 1 };
        assert.ok(await denied(set(ref(a.db, `bossRaid/${CLASS}/nobody/who/s1`), { ...pet, u: a.uid }))); // 열리지 않은 보스전에는 자리가 생기지 않아요
        assert.ok(await denied(set(ref(a.db, `bossRaid/${CLASS}/이상한방/meta`), { v: 1, by: a.uid, at: 1, seed: 1 })));
        await set(at(a, 'who/s1'), { ...pet, u: a.uid });
        assert.ok(await denied(set(at(b, 'who/s1'), { ...pet, u: b.uid }))); // 접속 중인 친구 자리는 못 빼앗아요
        assert.ok(await denied(set(at(b, 'who/s2'), { ...pet, u: a.uid }))); // 다른 기기 이름으로는 못 들어와요
        assert.ok(await denied(set(at(b, 'act/s1'), { i: 0, d: 1 })));
        await set(at(a, 'act/s1'), { i: 0, d: 10, n: 1, k: 0, c: 0, h: 100, g: 0 });
        assert.ok(await denied(set(at(a, 'act/s1'), { i: 0, d: '많이' })));
        await set(at(a, 'in/1/s1'), 2); await set(at(a, 'in/3/s1'), 'o'); await set(at(a, 'in/5/s1'), { a: 3, b: 0 });
        assert.ok(await denied(set(at(a, 'in/3/s1'), '아무 글')));
        assert.ok(await denied(set(at(a, 'meta/scale'), 20)));
        assert.ok(await denied(set(at(a, 'other'), 1)));
        await set(at(a, 'cut/0'), 5);
        assert.ok(await denied(set(at(b, 'cut/0'), 6))); // 먼저 적은 것만 남아요
        await set(at(a, 'who/s1/on'), false);
        await set(at(b, 'who/s1'), { ...pet, u: b.uid }); // 나간 자리는 같은 학번이 다른 기기로 다시 들어올 수 있어요
        assert.ok(await denied(set(ref(a.db, `bossRaid/${CLASS}/${battleId}`), null)));
        assert.ok(await denied(get(ref(a.db, 'rooms')))); // 다른 게임 자리는 안 보여요(이 규칙 파일에는 없는 자리)
        await closeBossRoom({ db: tv.db, classId: CLASS, battleId });
        assert.equal((await get(ref(tv.db, `bossRaid/${CLASS}/${battleId}`))).exists(), false);
    });

    it('13대가 붙어서 한 판을 끝까지 하고, 모두 같은 장면을 봐요', { timeout: 200000 }, async () => {
        const battleId = 'full'; const scale = 100;
        await openBossRoom({ db: tv.db, classId: CLASS, battleId, meta: { by: tv.uid, seed: 4242, quiz: [{ q: '달은 스스로 빛을 내요', a: 'x' }], scale, limit: 150 } });
        const host0 = createBossClient({ link: openBossLink({ db: tv.db, classId: CLASS, battleId }) });
        const me = kids.map((k, i) => { const id = `s${i + 1}`; const link = openBossLink({ db: k.db, classId: CLASS, battleId }); return { id, uid: k.uid, link, c: createBossClient({ link, id }), next: 0, cool: [0, 0, 0], did: {}, taps: { a: 0, b: 0 }, seen: [], ats: {} }; });
        await Promise.all(me.map((k) => k.c.join({ sp: 'emberkit', st: 3, sh: false, pw: 600, lv: 25 }, k.uid)));
        await sleep(400);
        const ids = host0.online(); assert.equal(ids.length, 13);
        await host0.start({ hp: cbBossHp(ids.map(() => 600), scale), ids, tap: cbTapNeed(13) });
        const t0 = Date.now(); let gone = false;
        while (Date.now() - t0 < 180000) {
            await sleep(40); host0.tick();
            // 가운데에 한 명이 갑자기 끊겨요
            if (!gone && Date.now() - t0 > 20000) { gone = true; me[12].c.dispose(); me[12].link.close(); }
            me.forEach((k, i) => {
                if (i === 12 && gone) return;
                k.c.tick(); const t = k.c.now(); const b = k.c.battle(); const s = b.step;
                if (b.phase !== 'fight' || t < s.at) return;
                if (k.seen[k.seen.length - 1] !== s.i) { k.seen.push(s.i); k.ats[s.i] = Date.now(); }
                if (s.k === 'free' && !s.cut && t >= k.next) { const q = k.cool[2] <= t ? 2 : k.cool[1] <= t ? 1 : 0; k.cool[q] = t + [0, 4200, 9000][q]; k.next = t + 900; k.c.hit(s.i, cbDamage({ power: 600, skill: q, boost: k.c.help() }), { skill: q }); }
                if (s.k === 'guard' && !k.did[s.i] && t > s.at + 3300) { k.did[s.i] = 1; k.c.input(s.i, 1, { fast: true }); }
                if (s.k === 'ox' && !k.did[s.i] && t > s.at + 2000 + i * 200) { k.did[s.i] = 1; k.c.input(s.i, i % 4 ? 'x' : 'o'); }
                if (s.k === 'rescue' && t > s.at + CB_MS.rescueReady && t < s.freeAt && !s.two.includes(k.id) && Math.random() < 0.25) { const v = (i % 2 ? cbCracked(k.c.state, s.i, 1) < 1 : cbCracked(k.c.state, s.i, 0) >= 1) ? 'b' : 'a'; k.taps[v] += 1; k.c.input(s.i, { ...k.taps }); }
                if (s.k === 'sync' && !k.did[s.i] && t >= s.at + CB_MS.syncZero + 40) { k.did[s.i] = 1; k.c.input(s.i, Math.round(t - s.at - CB_MS.syncZero), { fast: true }); }
            });
            if (host0.state.over) break;
        }
        await sleep(500);
        assert.equal(host0.state.over && host0.state.over.w, 1);
        me.slice(0, 12).forEach((k) => assert.deepEqual(k.seen, [0, 1, 2, 3, 4, 5, 6, 7]));
        assert.equal(host0.state.who.s13.on, false); // 끊긴 친구는 저장소가 나간 것으로 적어요
        const spread = [1, 3, 5, 7].map((i) => { const a = me.slice(0, 12).map((k) => k.ats[i]); return Math.max(...a) - Math.min(...a); });
        console.log(`# 걸린 시간 ${((Date.now() - t0) / 1000).toFixed(1)}초, 장면 시작이 어긋난 정도(ms) ${spread.join('/')}`);
        assert.ok(Math.max(...spread) < 400);
        assert.equal(Object.keys(me[0].c.state.in[1]).length, 13); // 끊기기 전 막기는 13명
        assert.equal(Object.keys(me[0].c.state.in[7]).length, 12); // 끊긴 다음 셋 세기는 12명
        [...me.slice(0, 12)].forEach((k) => { k.c.dispose(); k.link.close(); });
        await closeBossRoom({ db: tv.db, classId: CLASS, battleId }); host0.dispose();
    });
});
