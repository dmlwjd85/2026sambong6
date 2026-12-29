import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as R from './petRaid.js';
import * as P from './petGame.js';

const DAY = '2026-12-29';
const T0 = Date.UTC(2026, 11, 29, 0);
const KINDS = ['emberkit', 'dropotter', 'sproutdeer', 'zapowl', 'snowbun', 'pebbletle', 'stardrake', 'punchroo'];
const mem = (id, species, power = 700, extra = {}) => ({ id: String(id), name: `n${id}`, petName: `p${id}`, species, stage: 3, level: 25, enhance: 3, power, rv: 7, ...extra });
/** 격투(상성 없음) 펫 n마리 */
const squad = (n, power, extra = {}) => Array.from({ length: n }, (_, i) => mem(i + 1, 'punchroo', power, extra));
const room = (members, stage = 13) => R.sanitizeRaidParty({ leaderId: '1', leaderName: 'n1', stage, status: 'open', members: members.map((m) => ({ ...m, ready: true })), createdAt: T0, updatedAt: T0 });
const all = (moves) => moves.filter((x) => x === 'all').length;

describe('보스 예고', () => {
    it('20턴이고, 전체 공격의 수는 설정(%)만큼이에요', () => {
        for (let aoe = 0; aoe <= 100; aoe += 5) {
            for (let seed = 1; seed <= 40; seed += 1) {
                const o = R.raidOmen(seed * 977, aoe);
                assert.equal(o.length, 20);
                assert.equal(all(o), Math.round((20 * aoe) / 100), `aoe ${aoe} seed ${seed}`);
            }
        }
    });
    it('몰아치는 5턴과 잠잠한 5턴이 늘 섞여 있어요(전체 공격 50%)', () => {
        for (let seed = 1; seed <= 60; seed += 1) {
            const n = [0, 1, 2, 3].map((k) => all(R.raidSegment(seed * 31, 50, k)));
            assert.ok(Math.max(...n) >= 4 && Math.min(...n) <= 1, String(n));
            // 가운데나 양 끝에만 몰리는 순서는 안 나와요(그날만 너무 어렵거나 쉬워요)
            assert.ok(['1100', '1010', '0101', '0011'].includes(n.map((x) => (x >= 3 ? 1 : 0)).join('')), String(n));
        }
        assert.equal(R.raidMoodOf(['all', 'all', 'all', 'all', 'single']), 'storm');
        assert.equal(R.raidMoodOf(['all', 'all', 'single', 'single', 'single']), 'mixed');
        assert.equal(R.raidMoodOf(['single', 'single', 'single', 'single', 'all']), 'calm');
    });
    it('같은 날 같은 보스는 누구에게나 똑같고, 날이나 보스가 바뀌면 달라져요', () => {
        assert.equal(R.raidOmenSeed(DAY, 13), R.raidOmenSeed(DAY, 13));
        const days = Array.from({ length: 20 }, (_, i) => R.raidOmenSeed(`2026-12-${String(i + 1).padStart(2, '0')}`, 13));
        assert.equal(new Set(days).size, 20);
        assert.notEqual(R.raidOmenSeed(DAY, 13), R.raidOmenSeed(DAY, 14));
    });
    it('전투에서 보스는 정말 예고대로 움직여요', () => {
        const run = { rules: 7, stage: 13, omen: 4242, boss: { type: 'water', hp: 99999999, atk: 10, aoe: 50 }, members: squad(4, 900), seed: 5, teamBonus: 6 };
        const sim = R.replayRaidRun(run);
        assert.deepEqual(sim.rounds.map((r) => r.bossMove), R.raidOmen(4242, 50));
    });
});

describe('작전', () => {
    const boss = { type: 'fight', hp: 99999999, atk: 100, aoe: 50 };
    const total = (plan, key) => { let t = 0; for (let seed = 1; seed <= 30; seed += 1) { const sim = R.replayRaidRun({ rules: 7, stage: 5, omen: seed, boss, members: squad(5, 900, plan === 'bal' ? {} : { plan }), seed, teamBonus: 6 }); t += key === 'out' ? sim.bossMaxHp - sim.bossHp : sim.rounds.reduce((s, r) => s + r.boss.reduce((x, h) => x + h.dmg, 0), 0); } return t; };
    it('총공격은 1.4배로 주고받고, 버티기는 0.6배로 주고 반만 받아요', () => {
        const near = (a, b, tol = 0.04) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);
        near(total('atk', 'out') / total('bal', 'out'), 1.4);
        near(total('def', 'out') / total('bal', 'out'), 0.6);
        near(total('atk', 'in') / total('bal', 'in'), 1.4, 0.06);
        near(total('def', 'in') / total('bal', 'in'), 0.5, 0.06);
    });
    it('버티기 작전인 펫은 친구에게 오는 단일 공격을 대신 맞기도 해요', () => {
        const team = [mem(1, 'punchroo', 1000, { plan: 'def' }), mem(2, 'punchroo', 500), mem(3, 'punchroo', 500)];
        let covered = 0;
        let singles = 0;
        for (let seed = 1; seed <= 20; seed += 1) {
            R.replayRaidRun({ rules: 7, stage: 5, omen: seed, boss: { ...boss, aoe: 0, atk: 5 }, members: team, seed, teamBonus: 0 }).rounds.forEach((r) => {
                singles += 1;
                if (r.boss[0] && r.boss[0].cover) { covered += 1; assert.equal(r.boss[0].target, '1'); assert.notEqual(r.boss[0].cover, '1'); }
            });
        }
        // 친구가 노려질 확률 2/3 × 대신 맞을 확률 1/2
        assert.ok(covered / singles > 0.22 && covered / singles < 0.45, String(covered / singles));
    });
    it('준비할 때 작전이 같이 적히고, 준비한 뒤에 바꿔도 준비는 그대로예요', () => {
        const p = R.sanitizeRaidParty({ leaderId: '1', stage: 5, status: 'open', members: [mem(1, 'emberkit'), mem(2, 'snowbun')], createdAt: T0, updatedAt: T0 });
        const a = R.readyRaidParty(p, { id: '1', ready: true, plan: 'def', now: T0 });
        assert.deepEqual([a.party.members[0].ready, a.party.members[0].plan, a.allReady], [true, 'def', false]);
        const b = R.readyRaidParty(a.party, { id: '1', ready: true, plan: 'atk', now: T0 });
        assert.deepEqual([b.party.members[0].ready, b.party.members[0].plan], [true, 'atk']);
        const c = R.readyRaidParty(b.party, { id: '1', ready: true, plan: 'bal', now: T0 });
        assert.equal('plan' in c.party.members[0], false, '균형은 적지 않아요');
        assert.equal(R.readyRaidParty(p, { id: '1', ready: true, plan: '이상한 값', now: T0 }).party.members[0].plan, undefined);
    });
    it('준비할 때 내 펫의 지금 모습(레벨·연구)이 방에 새로 적혀요', () => {
        const p = R.sanitizeRaidParty({ leaderId: '1', stage: 13, status: 'open', members: [mem(1, 'emberkit', 700), mem('1~1', 'zapowl', 300, { owner: '1' }), mem(2, 'snowbun', 600)], createdAt: T0, updatedAt: T0 });
        const fresh = [mem(1, 'zapowl', 345, { study: { 13: 1 } }), mem(1, 'emberkit', 715, { level: 26, study: { 13: 1 } }), mem(1, 'snowbun', 999)];
        const r = R.readyRaidParty(p, { id: '1', ready: true, plan: 'def', fresh, now: T0 }).party.members;
        assert.deepEqual(r.map((m) => [m.id, m.owner, m.species, m.power, R.raidStudyOf(m, 13), m.plan, m.ready]), [
            ['1', undefined, 'emberkit', 715, 1, 'def', true],
            ['1~1', '1', 'zapowl', 345, 1, undefined, undefined],
            ['2', undefined, 'snowbun', 600, 0, undefined, undefined], // 다른 사람 펫은 그대로
        ]);
    });
    it('다시 모으거나 스테이지가 바뀌면 준비와 작전이 처음으로 돌아가요', () => {
        const p = room([mem(1, 'emberkit', 700, { plan: 'atk' }), mem(2, 'snowbun', 700, { plan: 'def' })], 5);
        const moved = R.setRaidStage(p, { id: '1', stage: 4, unlocked: 22, now: T0 }).party;
        assert.ok(moved.members.every((m) => !m.ready && !m.plan));
        const again = R.reopenRaidParty({ ...p, status: 'fight', run: null }, { id: '1', now: T0 }).party;
        assert.ok(again.members.every((m) => !m.ready && !m.plan));
    });
    it('더 데려간 펫은 주인의 작전을 따라요', () => {
        const team = [mem(1, 'punchroo', 800, { plan: 'atk' }), mem('1~1', 'emberkit', 800, { owner: '1' }), mem(2, 'snowbun', 800)];
        const sim = R.replayRaidRun({ rules: 7, stage: 5, omen: 3, boss: { type: 'fight', hp: 99999999, atk: 0, aoe: 0 }, members: team, seed: 9, teamBonus: 0 });
        assert.deepEqual(sim.plans, { 1: 'atk', 2: 'bal' });
        const same = R.replayRaidRun({ rules: 7, stage: 5, omen: 3, boss: { type: 'fight', hp: 99999999, atk: 0, aoe: 0 }, members: team.map((m) => { const x = { ...m }; delete x.plan; return x; }), seed: 9, teamBonus: 0 });
        assert.ok(Math.abs(sim.dealt['1~1'] / same.dealt['1~1'] - 1.4) < 0.01);
        assert.equal(sim.dealt['2'], same.dealt['2']);
    });
});

describe('퀴즈에 답하며 작전 바꾸기', () => {
    const start = (members) => R.startRaid(room(members), { id: '1', settings: { stages: Array.from({ length: 13 }, (_, i) => (i === 12 ? { hp: 5000000, atk: 50 } : {})) }, seed: 7, now: T0, today: DAY, question: { q: '문제', a: 'O' } }).party;
    it('답과 작전이 한 번에 적히고, 마감되면 다음 묶음부터 그 작전이에요', () => {
        let p = start([mem(1, 'emberkit'), mem(2, 'snowbun', 700, { plan: 'def' })]);
        assert.equal(p.run.rules, 7);
        assert.equal(p.run.omen, R.raidOmenSeed(DAY, 13));
        p = R.answerRaidQuiz(p, { id: '1', runId: p.run.id, n: 0, answer: 'O', plan: 'atk', now: T0 }).party;
        assert.deepEqual(p.run.quiz.plans, { 1: 'atk' });
        const r = R.answerRaidQuiz(p, { id: '2', runId: p.run.id, n: 0, answer: 'O', plan: '', next: { q: '다음', a: 'X' }, now: T0 });
        assert.equal(r.settled, true);
        assert.deepEqual(r.party.run.plans, [{ 1: 'atk' }]);
        assert.deepEqual(R.replayRaidRun(r.party.run).plans, { 1: 'atk', 2: 'def' }, '안 고른 사람은 쓰던 작전 그대로');
        // 다른 기기에서 읽어도 같은 전투예요
        const other = R.sanitizeRaidParty(JSON.parse(JSON.stringify(r.party)));
        assert.deepEqual(R.replayRaidRun(other.run), R.replayRaidRun(r.party.run));
        assert.deepEqual(other.run.quiz.plans, {});
    });
    it('참가자가 아닌 사람의 작전이나 이상한 작전은 걸러요', () => {
        const p = start([mem(1, 'emberkit'), mem(2, 'snowbun')]);
        const dirty = JSON.parse(JSON.stringify(p));
        dirty.run.quiz.plans = { 1: 'atk', 9: 'def', 2: 'fly' };
        assert.deepEqual(R.sanitizeRaidParty(dirty).run.quiz.plans, { 1: 'atk' });
    });
    it('시간이 다 되어 마감해도 고른 작전은 살아요', () => {
        let p = start([mem(1, 'emberkit'), mem(2, 'snowbun')]);
        p = R.answerRaidQuiz(p, { id: '1', runId: p.run.id, n: 0, answer: 'O', plan: 'def', now: T0 }).party;
        const r = R.closeRaidQuiz(p, { id: '1', runId: p.run.id, n: 0, now: T0 });
        assert.deepEqual(r.party.run.plans, [{ 1: 'def' }]);
    });
});

describe('옛 화면이 섞인 방', () => {
    it('한 명이라도 옛 화면이면 예전 규칙(6)으로 싸우고 예고·작전을 적지 않아요', () => {
        const old = mem(2, 'snowbun');
        delete old.rv;
        const r = R.startRaid(room([mem(1, 'emberkit', 700, { plan: 'atk' }), old]), { id: '1', seed: 3, now: T0, today: DAY });
        assert.equal(r.party.run.rules, 6);
        assert.equal('omen' in r.party.run, false);
        assert.equal('plans' in r.party.run, false);
        assert.equal(R.raidPartyRules([mem(1, 'emberkit'), mem(2, 'snowbun')]), 7);
    });
    it('규칙 6 전투에서는 작전·연구가 있어도 결과가 달라지지 않아요', () => {
        const team = squad(6, 700);
        const run = { rules: 6, stage: 13, boss: { ...R.RAID_DEFAULT_STAGES[12] }, members: team, seed: 11, teamBonus: 6, quizEvery: 5, teamUlt: 300, bossUlt: 120, results: [true, false, true] };
        const spiced = { ...run, omen: 5, plans: [{ 1: 'atk' }], members: team.map((m) => ({ ...m, plan: 'def', study: { 13: 5 } })) };
        const a = R.replayRaidRun(run);
        const b = R.replayRaidRun(spiced);
        assert.deepEqual([a.win, a.bossHp, a.dealt, a.alive], [b.win, b.bossHp, b.dealt, b.alive]);
    });
});

describe('보스 연구', () => {
    const boss = { ...R.RAID_DEFAULT_STAGES[12] };
    const lost = (hp, extra = {}) => ({ id: 'run1', rules: 7, stage: 13, omen: 9, plans: [], boss: { ...boss, hp }, members: squad(5, 700), seed: 2, teamBonus: 6, quizEvery: 0, results: [], win: false, extraFee: 2, ...extra });
    const cutOf = (run) => { const s = R.replayRaidRun(run); return (1 - s.bossHp / s.bossMaxHp) * 100; };
    it('져도 보스 체력을 20% 넘게 깎으면 한 단계 오르고, 5단계까지예요', () => {
        const run = lost(60000);
        assert.ok(cutOf(run) >= 20 && cutOf(run) < 100, String(cutOf(run)));
        const a = R.claimRaidReward(null, run, { id: '1', today: DAY });
        assert.deepEqual([a.ok, a.bong, a.studied, a.study, a.progress.study], [true, 0, true, 1, { 13: 1 }]);
        const full = R.claimRaidReward({ study: { 13: 5 } }, run, { id: '1', today: DAY });
        assert.deepEqual([full.studied, full.study, full.progress.study], [false, 5, { 13: 5 }]);
    });
    it('조금밖에 못 깎았으면 연구가 안 돼요(일부러 지는 일로는 안 돼요)', () => {
        const run = lost(5000000);
        const a = R.claimRaidReward(null, run, { id: '1', today: DAY });
        assert.deepEqual([a.studied, a.study, a.progress.study], [false, 0, {}]);
        assert.ok(a.cut < 20);
    });
    it('옛 규칙 전투와 이긴 전투에서는 오르지 않아요', () => {
        assert.deepEqual(R.claimRaidReward(null, lost(60000, { rules: 6 }), { id: '1', today: DAY }).progress.study, {});
        assert.deepEqual(R.claimRaidReward(null, { ...lost(100), win: true }, { id: '1', today: DAY }).progress.study, {});
    });
    it('저장했다 읽어도 남고, 탐험에 갈 때 팀원 정보에 실려요', () => {
        const b = P.sanitizePetBox({ v: 2, slots: 1, list: [], raid: { study: { 13: 2, 0: 3, x: 1 } } });
        assert.deepEqual(P.sanitizePetBox(P.petBoxToDoc(b)).raid.study, { 13: 2 });
        const pet = { phase: 'pet', species: 'emberkit', stage: 3, level: 25, full: 90, fedAt: T0 };
        const m = R.raidMemberFromPet(pet, { id: '1', name: 'a', now: T0, today: DAY, study: { 13: 2, 40: 3 } });
        assert.deepEqual([m.study, m.rv, R.raidStudyOf(m, 13), R.raidStudyOf(m, 14)], [{ 13: 2 }, 7, 2, 0]);
    });
    it('연구 단계만큼 더 세게 때려요(한 단계 5%)', () => {
        const base = { rules: 7, stage: 13, omen: 9, boss: { type: 'fight', hp: 99999999, atk: 0, aoe: 0 }, seed: 4, teamBonus: 0 };
        const a = R.replayRaidRun({ ...base, members: squad(3, 800) });
        const b = R.replayRaidRun({ ...base, members: squad(3, 800, { study: { 13: 4 } }) });
        const c = R.replayRaidRun({ ...base, members: squad(3, 800, { study: { 12: 4 } }) });
        assert.ok(Math.abs(b.dealt['1'] / a.dealt['1'] - 1.2) < 0.01);
        assert.equal(c.dealt['1'], a.dealt['1'], '다른 보스 연구는 상관없어요');
    });
});

describe('이길 가능성과 돌아보기', () => {
    const boss = { type: 'fight', name: '연습 보스', art: 'punchroo_3', hp: 250000, atk: 700, aoe: 50 };
    const team = squad(13, 760);
    const avg = (f) => { let t = 0; for (let omen = 1; omen <= 8; omen += 1) t += f(omen * 7001); return t / 8; };
    it('예고를 읽고 고르는 쪽이, 한 작전만 쓰는 쪽보다 훨씬 자주 이겨요', () => {
        const same = (plan) => avg((omen) => R.raidWinRate(squad(13, 760, plan === 'bal' ? {} : { plan }), boss, { stage: 13, omen, tries: 25, plans: [{}, {}, {}] }));
        const read = avg((omen) => R.raidWinRate(team, boss, { stage: 13, omen, tries: 25, read: true }));
        const fixed = ['atk', 'bal', 'def'].map(same);
        assert.ok(read >= Math.max(...fixed) + 15, `읽기 ${read} / 총공격·균형·버티기 ${fixed}`);
        assert.ok(read < 100);
    });
    it('0~100 사이이고, 세거나 많을수록 높아요', () => {
        const r = (n, power) => R.raidWinRate(squad(n, power), boss, { stage: 13, omen: 14002, tries: 25, read: true });
        assert.equal(r(3, 300), 0);
        assert.equal(r(13, 1300), 100);
        assert.ok(r(13, 760) >= r(10, 760));
        assert.equal(R.raidWinRate([], boss, {}), 0);
    });
    it('퀴즈를 모두 틀리면 떨어져요', () => {
        const wrong = R.raidWinRate(team, boss, { stage: 13, omen: 14002, tries: 25, read: true, results: [false, false, false] });
        assert.ok(wrong < R.raidWinRate(team, boss, { stage: 13, omen: 14002, tries: 25, read: true }));
    });
    it('작전을 안 바꾸고 진 전투는 「예고대로 작전 고르기」를 알려 줘요', () => {
        const omen = 14002;
        let run = null;
        for (let seed = 1; seed < 60 && !run; seed += 1) { const r = { id: 'x', rules: 7, stage: 13, omen, boss, members: team, seed, teamBonus: 6, quizEvery: 5, teamUlt: 300, bossUlt: 120, results: [true, false, true], plans: [{}, {}, {}], win: false }; if (!R.replayRaidRun(r).win) run = r; }
        const a = R.raidAdvice(run, { id: '1', tries: 25, mine: [mem(1, 'punchroo', 1200, { petName: '더 센 펫' })] });
        assert.ok(a.now < 20, JSON.stringify(a));
        assert.ok(a.steps.some((t) => t.kind === 'plan') && a.steps.some((t) => t.kind === 'quiz'), JSON.stringify(a));
        assert.ok(a.steps[a.steps.length - 1].rate >= 50, '다 하면 이길 만해요');
        assert.ok(a.reasons.includes('quiz'));
        assert.ok(['time', 'wiped'].includes(a.reasons[0]));
        // 하나씩 더할수록 낮아지지 않아요(어림이라 조금은 봐줘요)
        a.steps.forEach((t, i) => assert.ok(t.rate >= (i ? a.steps[i - 1].rate : a.now) - 10, JSON.stringify(a.steps)));
        assert.equal(a.steps.some((t) => t.kind === 'more'), false, '13마리면 더 못 데려가요');
    });
    it('불리한 속성으로 졌으면 더 잘 맞는 내 펫과 친구를 알려 줘요', () => {
        const water = { type: 'water', name: '물', art: 'dropotter_1', hp: 42000, atk: 400, aoe: 50 };
        const members = Array.from({ length: 5 }, (_, i) => mem(i + 1, 'emberkit', 700));
        const run = { id: 'x', rules: 7, stage: 13, omen: 14002, boss: water, members, seed: 3, teamBonus: 6, quizEvery: 5, teamUlt: 300, bossUlt: 120, results: [true, true, true], plans: [{}, {}, {}], win: false };
        const a = R.raidAdvice(run, { id: '1', tries: 40, mine: [mem(1, 'pebbletle', 700), mem(1, 'zapowl', 700, { petName: '찌릿부' })] });
        assert.ok(a.reasons.includes('type'));
        const pet = a.steps.find((t) => t.kind === 'pet');
        if (pet) assert.equal(pet.member.petName, '찌릿부');
        const more = a.steps.find((t) => t.kind === 'more');
        assert.ok(more && more.count === 4, JSON.stringify(a));
        assert.ok(a.steps[a.steps.length - 1].rate > a.now + 20, JSON.stringify(a));
        assert.ok(a.steps.every((t) => !('on' in t)));
    });
    it('이미 다 했는데도 진 전투에는 억지 도움말을 붙이지 않아요', () => {
        const huge = { type: 'fight', name: '큰', art: 'punchroo_3', hp: 5000000, atk: 900, aoe: 50 };
        const run = { id: 'x', rules: 7, stage: 22, omen: 14002, boss: huge, members: squad(13, 500), seed: 3, teamBonus: 6, quizEvery: 5, teamUlt: 300, bossUlt: 120, results: [true], plans: [{}], win: false };
        const a = R.raidAdvice(run, { id: '1', tries: 20 });
        assert.deepEqual([a.now, a.steps], [0, []]);
    });
    it('다음 5턴에 잃을 체력 어림: 전체 공격 수·상성·작전·연구가 들어가요', () => {
        const m = mem(1, 'sproutdeer', 700); // 풀은 물에게 강해요(받는 데미지 0.75배)
        const moves = ['all', 'all', 'single', 'all', 'single'];
        const bossW = { type: 'water', atk: 800, aoe: 50 };
        assert.deepEqual(R.raidExpectedLoss(m, bossW, moves, 'bal', 13), { all: 900, single: 900 });
        assert.deepEqual(R.raidExpectedLoss(m, bossW, moves, 'def', 13), { all: 450, single: 450 });
        assert.equal(R.raidExpectedLoss({ ...m, study: { 13: 5 } }, bossW, moves, 'bal', 13).all, 765);
    });
});

describe('마스터: 전체 난이도', () => {
    it('모든 보스의 체력을 한 번에 조절하고, 표의 숫자는 그대로예요', () => {
        const cfg = R.sanitizeRaidSettings({ hpScale: 70 });
        assert.equal(R.raidBossOf(cfg, 13).hp, 175000);
        assert.equal(cfg.stages[12].hp, 250000);
        assert.equal(R.raidBossOf(null, 13).hp, 250000);
        assert.deepEqual([R.sanitizeRaidSettings({ hpScale: 5 }).hpScale, R.sanitizeRaidSettings({ hpScale: 999 }).hpScale, R.sanitizeRaidSettings({}).hpScale], [20, 300, 100]);
        const r = R.startRaid(room([mem(1, 'emberkit'), mem(2, 'snowbun')]), { id: '1', settings: { hpScale: 70 }, seed: 3, now: T0, today: DAY });
        assert.equal(r.party.run.boss.hp, 175000);
    });
    it('기본 시간: 퀴즈와 작전 15초, 준비 기다리기 20초', () => {
        assert.deepEqual([R.RAID_DEFAULT_SETTINGS.quizSec, R.RAID_DEFAULT_SETTINGS.idleSec], [15, 20]);
    });
    it('여덟 종 모두 새 규칙 전투에서 끝까지 계산돼요', () => {
        const team = KINDS.map((k, i) => mem(i + 1, k, 1000, { level: 40, plan: ['atk', 'def', 'bal'][i % 3] }));
        const sim = R.replayRaidRun({ rules: 7, stage: 22, omen: 77, boss: { ...R.RAID_DEFAULT_STAGES[21] }, members: team, seed: 5, teamBonus: 6, quizEvery: 5, teamUlt: 300, bossUlt: 120, results: [true, false, true], plans: [{ 1: 'def' }, {}, { 2: 'atk' }] });
        assert.equal(Object.keys(sim.hp).length, 8);
        assert.ok(sim.turns > 0);
    });
});
