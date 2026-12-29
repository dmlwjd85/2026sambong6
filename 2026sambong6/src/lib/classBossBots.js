/**
 * 다 같이 보스전을 혼자 미리 해 볼 때 친구들을 흉내 내요(선생님 화면의 「혼자 미리 해 보기」).
 * 진짜 친구 화면과 똑같은 클라이언트(classBossClient)를 하나씩 들고, 사람처럼 조금씩 늦게·틀리게 눌러요. 저장되는 것은 없어요.
 */
import { CB_COOL, CB_HURT, CB_MS, cbCracked, cbDamage, cbSpits, cbTakeHit } from './classBoss.js';
import { createBossClient } from './classBossClient.js';

/** [종, 단계, 색다른, 이름] 이름은 지어낸 것이에요 */
export const CB_BOTS = Object.freeze([
    ['dropotter', 3, 0, '보리'], ['punchroo', 3, 0, '단추'], ['zapowl', 3, 0, '감자'], ['sproutdeer', 3, 0, '두부'], ['snowbun', 3, 0, '모찌'], ['pebbletle', 3, 0, '호두'],
    ['heartail', 3, 0, '솜이'], ['bellpup', 3, 0, '구름'], ['ironpaw', 3, 0, '초코'], ['emberkit', 3, 1, '콩이'], ['snowbun', 1, 1, '땅콩'], ['dropotter', 1, 0, '방글'],
].map((x) => Object.freeze(x)));

export function createBossBot({ link, id, pet, role = '', rnd = Math.random }) {
    const client = createBossClient({ link, id });
    const rand = (a, b) => a + (b - a) * rnd();
    const normal = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(Math.PI * 2 * rnd());
    const cool = [0, 0, 0];
    const taps = { a: 0, b: 0 };
    const tally = { d: 0, b: 0, h: 0, g: 0, q: 0, qt: 0, r: 0, s: -1, t: 0, c: 0 };
    let hp = 100;
    let next = 0;
    let plan = null; // 지금 장면에서 하기로 한 것
    let told = false;

    const hurt = (amount, ok) => { const was = hp; hp = cbTakeHit(hp, amount, { guard: ok, role }); tally.t += was - hp; if (ok) tally.g += 1; if (hp <= 0) { hp = 35; next = client.now() + CB_MS.dizzy; } client.hp(hp); };

    function planFor(s, meta) {
        const p = { i: s.i, done: {} };
        if (s.k === 'free') p.spits = cbSpits(meta, s, s.at + 200000).filter((x) => x.ids.includes(id)).map((x) => ({ at: x.at, ok: rnd() < 0.55 }));
        if (s.k === 'guard') { p.at = s.at + CB_MS.rage + CB_MS.rise + 90 + rand(0.2, 0.8) * CB_MS.sweep; p.ok = rnd() < 0.88; }
        if (s.k === 'ox') { const a = meta.quiz && meta.quiz[0] ? meta.quiz[0].a : 'o'; p.pick = rnd() < 0.8 ? a : a === 'o' ? 'x' : 'o'; p.at = s.at + rand(1100, 6200); p.again = rnd() < 0.2 ? p.at + rand(900, 1900) : 0; }
        if (s.k === 'rescue') { p.v = rnd() < 0.5 ? 0 : 1; p.next = s.at + CB_MS.rescueReady + rand(200, 900); }
        if (s.k === 'sync') p.d = rnd() < 0.92 ? normal() * 95 : (rnd() < 0.5 ? -1 : 1) * rand(280, 480);
        return p;
    }

    return {
        id, client,
        join: () => client.join(pet, `bot-${id}`),
        tick() {
            client.tick();
            const t = client.now();
            const { state } = client;
            const b = client.battle();
            if (b.phase === 'over' && !told) { told = true; client.stat(tally); }
            if (b.phase === 'lobby') { if (t > next) { next = t + rand(2600, 6500); client.hit(-1, cbDamage({ power: pet.pw, skill: rnd() < 0.7 ? 0 : 1, rnd: rnd() }), { skill: rnd() < 0.7 ? 0 : 1 }); } return; }
            if (b.phase !== 'fight' || !b.step || t < b.step.at) return;
            const s = b.step;
            if (!plan || plan.i !== s.i) plan = planFor(s, state.meta);
            if (s.k === 'free' && !s.cut) {
                plan.spits.forEach((x) => { if (!x.g && x.ok && t > x.at + 560) { x.g = 1; client.guard(); } if (!x.d && t > x.at + 1060) { x.d = 1; hurt(CB_HURT.spit, x.ok); } });
                if (t < next) return;
                let k = 0;
                if (t > cool[2] && rnd() < 0.3) k = 2; else if (t > cool[1] && rnd() < 0.5) k = 1;
                cool[k] = t + CB_COOL[k];
                next = t + rand(850, 1900) + (k === 2 ? 700 : 0);
                const crit = rnd() < 0.2;
                const dmg = cbDamage({ power: pet.pw, skill: k, crit, rnd: rnd(), boost: client.help() * (plan.boost > t ? 2 : 1) });
                tally.d += dmg; tally.h += 1; tally.b = Math.max(tally.b, dmg);
                if (k === 2 && role) tally.c += 1;
                client.hit(s.i, dmg, { skill: k, crit });
            } else if (s.k === 'guard') {
                if (plan.ok && !plan.done.g && t > plan.at - 420) { plan.done.g = 1; client.guard(); }
                if (!plan.done.h && t > plan.at) { plan.done.h = 1; client.input(s.i, plan.ok ? 1 : 0, { fast: true }); hurt(CB_HURT.beam, plan.ok); }
            } else if (s.k === 'ox') {
                const a = state.meta.quiz && state.meta.quiz[0] ? state.meta.quiz[0].a : 'o';
                if (!plan.done.p && t > plan.at) { plan.done.p = 1; client.input(s.i, plan.pick, { fast: true }); tally.qt = Math.round(t - s.at); }
                if (plan.again && !plan.done.q && t > plan.again) { plan.done.q = 1; plan.pick = plan.pick === 'o' ? 'x' : 'o'; client.input(s.i, plan.pick, { fast: true }); }
                if (!plan.done.r && t > s.at + CB_MS.oxAnswer + 1400) { plan.done.r = 1; if (plan.pick === a) tally.q += 1; else hurt(CB_HURT.ox, false); }
            } else if (s.k === 'rescue') {
                const own = s.two.indexOf(id);
                if (t < plan.next || t > s.freeAt || s.done) return;
                plan.next = t + rand(230, 420);
                const v = own >= 0 ? own : cbCracked(state, s.i, plan.v) >= 1 || plan.v >= s.two.length ? (plan.v ? 0 : 1) : plan.v;
                if (v >= s.two.length) return;
                taps[v ? 'b' : 'a'] += own >= 0 ? 0.5 : 1; tally.r += 1;
                client.input(s.i, { ...taps });
            } else if (s.k === 'sync' && !plan.done.s && t > s.at + CB_MS.syncZero + plan.d) { plan.done.s = 1; const d = Math.round(t - s.at - CB_MS.syncZero); tally.s = Math.abs(d); client.input(s.i, d, { fast: true }); }
        },
        dispose() { client.dispose(); link.close(); },
    };
}
