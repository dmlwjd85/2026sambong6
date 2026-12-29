import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as P from './petGame.js';

const H = 3600000;
// 한국 시간 2026-11-16(월) 오전 9시
const T0 = Date.UTC(2026, 10, 16, 0);
const DAY = '2026-11-16';
const raw = (species, extra = {}) => ({ phase: 'pet', species, stage: 1, level: 5, exp: 0, enhance: 0, full: 60, fedAt: T0, name: P.PET_SPECIES[species].names[0], ...extra });
/** 칸 2개(대표는 둘째 칸) + 케이지 3마리 */
const box = (over = {}) => P.sanitizePetBox({
    v: 2, slots: 2, main: 1,
    list: [raw('emberkit'), raw('snowbun', { level: 21, stage: 3 })],
    cage: [raw('dropotter', { full: 97, fedAt: T0 - 40 * 24 * H }), raw('zapowl', { full: 20, fedAt: T0 - 9 * 24 * H }), raw('punchroo', { full: 95, level: 9, exp: 60 })],
    ...over,
});
/** 굴릴 때마다 다른 값이 나오는 정해진 주사위 */
const dice = (...rolls) => { let i = 0; return () => rolls[i++ % rolls.length]; };
const R = [0.1, 0.9, 0.5, 0.3, 0.7, 0.2, 0.8];

describe('모두 돌보기', () => {
    it('칸과 케이지의 펫을 한 번에 먹이고 놀아 주고 산책 보내요', () => {
        const r = P.careAllPets(box(), { food: 'kibble', bong: 50, now: T0, today: DAY, rnd: dice(...R) });
        assert.equal(r.ok, true);
        assert.deepEqual([r.fed, r.plays, r.walks, r.meals, r.away], [3, 5, 5, 0, 0]);
        // 배부름 60 → 사료 2개(100), 20 → 사료 4개(100). 97·95는 배불러서 안 먹어요.
        assert.equal(r.cost, 2 + 2 + 4);
        assert.deepEqual(r.rows.map((x) => x.ref), [1, 0, 'cage:dropotter', 'cage:zapowl', 'cage:punchroo'], '대표 펫부터');
        assert.equal(r.gain, r.rows.reduce((t, x) => t + x.gain, 0));
        assert.ok(r.gain >= 5);
        assert.equal(r.exp, 8 * 5 + 5 * 8);
        r.box.list.concat(r.box.cage).forEach((p) => { assert.equal(p.walkDate, DAY); assert.equal(p.playCount, 1); assert.ok(p.full >= 95); });
        // 케이지에 그대로 있어요
        assert.deepEqual(r.box.cage.map((p) => p.species), ['dropotter', 'zapowl', 'punchroo']);
    });

    it('한 마리씩 꺼내서 돌본 것과 결과가 똑같아요', () => {
        const start = box({ list: [raw('emberkit'), raw('snowbun', { level: 21, stage: 3 })], main: 0 });
        const all = P.careAllPets(start, { food: 'feast', bong: 99, now: T0, today: DAY, rnd: dice(...R) });
        // 손으로: 칸 두 마리를 돌보고, 케이지 펫을 하나씩 0번 칸으로 바꿔 꺼내 돌본 뒤 제자리로
        const rnd = dice(...R);
        let b = start; let bong = 99; let gain = 0;
        const care = (i) => {
            for (;;) { const f = P.feedPet(P.petBoxSlot(b, i), { food: 'feast', bong, now: T0, today: DAY }); if (!f.ok) break; b = P.petBoxWith(b, i, f.pet); bong -= f.cost; }
            const p = P.playWithPet(P.petBoxSlot(b, i), { now: T0, today: DAY }); if (p.ok) b = P.petBoxWith(b, i, p.pet);
            const w = P.walkPet(P.petBoxSlot(b, i), { now: T0, today: DAY, rnd }); if (w.ok) { b = P.petBoxWith(b, i, w.pet); gain += w.gain; }
        };
        care(0); care(1);
        for (let c = 0; c < 3; c += 1) {
            b = P.uncagePet(b, c, 0, { now: T0, today: DAY }).box; // emberkit 과 자리 바꾸기
            care(0);
            b = P.uncagePet(b, c, 0, { now: T0, today: DAY }).box; // 제자리로
        }
        assert.equal(all.gain, gain);
        assert.equal(99 - all.cost, bong);
        const look = (x) => x.list.concat(x.cage).map((p) => [p.species, p.level, p.exp, p.full, p.walkDate, p.playCount, p.earned]);
        assert.deepEqual(look(all.box), look(b));
    });

    it('바로 한 번 더 누르면 할 일이 없고, 4시간 뒤에는 또 놀아 줄 수 있어요', () => {
        const a = P.careAllPets(box(), { food: 'kibble', bong: 50, now: T0, today: DAY, rnd: dice(...R) });
        assert.equal(P.careAllPets(a.box, { food: 'kibble', bong: 50, now: T0 + 60000, today: DAY }).error, 'nothing_to_care');
        assert.equal(P.petNextPlayAt(a.box, T0 + 60000, DAY), T0 + P.PET_PLAY_COOLDOWN_MS);
        const b = P.careAllPets(a.box, { food: 'kibble', bong: 50, now: T0 + 4 * H, today: DAY });
        assert.equal(b.ok, true);
        assert.deepEqual([b.plays, b.walks], [5, 0]);
        // 칸의 펫만 배가 고파져서 먹어요(16 줄어 84 → 사료 1개)
        assert.equal(b.fed, 2);
    });

    it('먹이는 가진 봉까지만 사고, 모자라면 사료로 바꿔요. 산책으로 번 봉은 쓰지 않아요', () => {
        const r = P.careAllPets(box(), { food: 'feast', bong: 4, now: T0, today: DAY, rnd: dice(...R) });
        // 대표(눈토) 특식 3봉 → 남은 1봉으로 불냥 사료 1개(80) → 찌릿부는 급식(40)
        assert.equal(r.cost, 4);
        assert.equal(r.box.list[1].full, 100);
        assert.equal(r.box.list[0].full, 80);
        assert.equal(r.meals, 1);
        assert.equal(r.box.cage[1].full, P.PET_MEAL_FULL);
        assert.equal(r.box.cage[1].mealDate, DAY);
    });

    it('최고 레벨 펫은 비싼 먹이를 골라도 사료만 먹어요', () => {
        const b = box({ slots: 1, main: 0, list: [raw('stardrake', { level: 40, stage: 3 })], cage: [] });
        const r = P.careAllPets(b, { food: 'feast', bong: 50, now: T0, today: DAY, rnd: dice(...R) });
        assert.equal(r.cost, 2);
        assert.equal(r.exp, 0);
        assert.equal(r.rows[0].fed, 2);
    });

    it('먹이를 안 주기로 하면 놀이와 산책만 해요', () => {
        const r = P.careAllPets(box(), { food: '', bong: 50, now: T0, today: DAY, rnd: dice(...R) });
        assert.equal(r.cost, 0);
        assert.equal(r.fed, 0);
        assert.equal(r.plays, 5);
        assert.equal(r.walks, 4, '배부름 20인 케이지 펫은 배고파서 못 가요');
        assert.equal(r.hungry, 1);
    });

    it('가출한 펫은 건너뛰고, 펫이 없으면 알려 줘요', () => {
        const b = box({ list: [raw('emberkit', { full: 0, fedAt: T0 - 5 * 24 * H }), raw('snowbun')] });
        const r = P.careAllPets(b, { food: 'kibble', bong: 50, now: T0, today: DAY, rnd: dice(...R) });
        assert.equal(r.away, 1);
        assert.equal(r.rows.find((x) => x.ref === 0).away, true);
        assert.equal(r.box.list[0].walkDate, '');
        assert.equal(P.careAllPets(null, { bong: 5, now: T0, today: DAY }).error, 'no_pet');
    });

    it('레벨이 오른 펫과 진화할 수 있는 펫을 알려 줘요', () => {
        const r = P.careAllPets(box(), { food: '', bong: 0, now: T0, today: DAY, rnd: dice(...R) });
        const kang = r.rows.find((x) => x.species === 'punchroo'); // Lv.9, 60 + 8 ≥ 64
        assert.deepEqual([kang.levelUps, kang.level, kang.canEvolve], [1, 10, true]);
        assert.equal(r.levelUps, 1);
    });
});

describe('급식: 봉이 없는 학생의 펫', () => {
    const hungry = () => P.sanitizePet(raw('emberkit', { full: 0 }));
    it('봉이 없으면 하루 한 번 배부름 40까지, 경험치 없이', () => {
        const r = P.petFreeMeal(hungry(), { bong: -181, now: T0, today: DAY });
        assert.equal(r.ok, true);
        assert.deepEqual([r.cost, r.exp, r.pet.full, r.pet.mealDate, r.pet.exp], [0, 0, 40, DAY, 0]);
        // 급식을 먹으면 산책을 갈 수 있어서 봉을 벌어요
        assert.equal(P.walkPet(r.pet, { now: T0, today: DAY, rnd: () => 0 }).ok, true);
        assert.equal(P.petFreeMeal({ ...r.pet, full: 0 }, { bong: 0, now: T0, today: DAY }).error, 'meal_done');
        assert.equal(P.petFreeMeal({ ...r.pet, full: 0 }, { bong: 0, now: T0 + 24 * H, today: '2026-11-17' }).ok, true);
    });
    it('봉이 있거나 배가 안 고프거나 마스터가 끄면 안 나와요', () => {
        assert.equal(P.petFreeMeal(hungry(), { bong: 1, now: T0, today: DAY }).error, 'meal_has_bong');
        assert.equal(P.petFreeMeal({ ...hungry(), full: 55 }, { bong: 0, now: T0, today: DAY }).error, 'meal_full');
        assert.equal(P.petFreeMeal(hungry(), { bong: 0, now: T0, today: DAY, mealFull: 0 }).error, 'meal_off');
    });
    it('설정 기본값은 40이고 마스터가 바꿀 수 있어요', () => {
        assert.equal(P.sanitizePetSettings(null).mealFull, 40);
        assert.equal(P.sanitizePetSettings({ mealFull: 0 }).mealFull, 0);
        const r = P.careAllPets(box({ slots: 1, main: 0, list: [raw('emberkit', { full: 0 })], cage: [] }), { food: 'kibble', bong: 0, now: T0, today: DAY, settings: { mealFull: 70 }, rnd: () => 0 });
        assert.equal(r.box.list[0].full, 70);
    });
    it('급식 날짜는 저장했다 읽어도 남고, 없던 펫에는 칸이 생기지 않아요', () => {
        const b = P.sanitizePetBox({ v: 2, slots: 1, list: [raw('emberkit', { mealDate: DAY })] });
        assert.equal(P.sanitizePetBox(P.petBoxToDoc(b)).list[0].mealDate, DAY);
        assert.equal('mealDate' in P.sanitizePet(raw('emberkit')), false);
    });
});

describe('케이지 펫도 자리(ref)로 골라요', () => {
    it('petAt·petBoxPut 은 칸 번호와 cage:종 을 모두 받아요', () => {
        const b = box();
        assert.equal(P.petAt(b, 0).species, 'emberkit');
        assert.equal(P.petAt(b, P.petCageRef('zapowl'), T0).fedAt, T0, '배가 멈춰 있게 지금으로 봐요');
        assert.equal(P.petAt(b, 'cage:pebbletle'), null);
        const next = P.petBoxPut(b, 'cage:zapowl', { ...P.petAt(b, 'cage:zapowl', T0), level: 12 });
        assert.equal(next.cage[1].level, 12);
        assert.equal(next.list[0].level, 5);
    });
    it('재료 강화·강화석·겉모습도 케이지 펫에게 써요', () => {
        const b = box({ mats: { zapowl: 1 }, stones: 1, cage: [raw('zapowl', { shiny: true })] });
        const a = P.enhancePetWithMat(b, 'cage:zapowl', { now: T0, today: DAY });
        assert.deepEqual([a.ok, a.box.cage[0].enhance, a.box.mats.zapowl], [true, 1, 0]);
        const s = P.useEnhanceStone(a.box, 'cage:zapowl', { now: T0, today: DAY });
        assert.deepEqual([s.ok, s.box.cage[0].boost, s.box.stones], [true, 10, 0]);
        assert.equal(P.setPetLook(s.box, 'cage:zapowl', true).box.cage[0].normalLook, true);
    });
    it('꺼낼 때 종 이름으로도 찾아요(다른 화면에서 순서가 바뀌어도 그 펫이 나와요)', () => {
        const r = P.uncagePet(box(), 'cage:punchroo', 0, { now: T0, today: DAY });
        assert.equal(r.box.list[0].species, 'punchroo');
        assert.deepEqual(r.box.cage.map((p) => p.species), ['dropotter', 'zapowl', 'emberkit']);
        assert.equal(P.uncagePet(box(), 'cage:pebbletle', 0, { now: T0, today: DAY }).error, 'cage_empty');
    });
});

describe('방학에는 가출하지 않아요', () => {
    afterEach(() => P.setPetRestDays([]));
    it('방학 날짜와 겹친 시간은 가출 시간에서 빼요(배는 그대로 고파져요)', () => {
        const p = P.sanitizePet(raw('emberkit', { full: 0 }));
        const later = T0 + 10 * 24 * H;
        assert.equal(P.petView(p, later, '2026-11-26').away, true);
        P.setPetRestDays([{ start: '2026-11-17', end: '2026-11-25' }]);
        const v = P.petView(p, later, '2026-11-26');
        assert.equal(v.away, false);
        assert.equal(v.fullNow, 0);
        // 방학이 끝나고 3일이 지나면 다시 가출해요
        assert.equal(P.petView(p, T0 + 13 * 24 * H, '2026-11-29').away, true);
    });
    it('날짜가 이상하면 무시해요', () => {
        assert.equal(P.setPetRestDays([{ start: '', end: '2026-11-25' }, null, { start: '2026-12-02', end: '2026-12-01' }]), 0);
    });
});
