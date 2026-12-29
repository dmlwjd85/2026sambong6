import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
    MYSTERY_DICE_WIN_PROB,
    RANDOM_BOX_AMOUNTS,
    RANDOM_BOX_LOSE_AMOUNTS,
    RANDOM_BOX_WIN_AMOUNTS,
    RANDOM_BOX_WIN_PROB,
    rollMysteryDiceFace,
    rollRandomBoxAmount,
} from './lottoOdds.js';

function rngFromUnit(unit) {
    return () => unit;
}

/** 재현 가능한 난수. 분포 검증용. */
function mulberry32(seed) {
    let a = seed >>> 0;
    return function rng() {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function countBy(values) {
    const counts = new Map();
    for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
    return counts;
}

describe('랜덤 박스 확률 상수', () => {
    it('이득 성공률은 예전 5/11의 80%인 4/11이다', () => {
        assert.equal(RANDOM_BOX_WIN_PROB, 4 / 11);
        assert.equal(RANDOM_BOX_WIN_AMOUNTS.length, 5);
        assert.equal(RANDOM_BOX_LOSE_AMOUNTS.length, 6);
        assert.deepEqual([...RANDOM_BOX_AMOUNTS], [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    });
});

describe('랜덤 박스 경계값', () => {
    it('난수 0은 첫 이득 구간 60을 준다', () => {
        assert.equal(rollRandomBoxAmount(rngFromUnit(0)), 60);
    });

    it('이득 구간 경계에서 60·70·80·90·100이 순서대로 바뀐다', () => {
        // 각 이득 금액은 24/330. 칸 한가운데 난수로 경계를 확인한다.
        assert.equal(rollRandomBoxAmount(rngFromUnit(23.5 / 330)), 60);
        assert.equal(rollRandomBoxAmount(rngFromUnit(24.5 / 330)), 70);
        assert.equal(rollRandomBoxAmount(rngFromUnit(47.5 / 330)), 70);
        assert.equal(rollRandomBoxAmount(rngFromUnit(48.5 / 330)), 80);
        assert.equal(rollRandomBoxAmount(rngFromUnit(119.5 / 330)), 100);
    });

    it('이득 다음 칸부터 손해·본전 0~50이 나온다', () => {
        assert.equal(rollRandomBoxAmount(rngFromUnit(120.5 / 330)), 0);
        assert.equal(rollRandomBoxAmount(rngFromUnit(154.5 / 330)), 0);
        assert.equal(rollRandomBoxAmount(rngFromUnit(155.5 / 330)), 10);
        assert.equal(rollRandomBoxAmount(rngFromUnit(329.5 / 330)), 50);
    });

    it('330칸을 모두 넣으면 이득은 각 24칸, 손해·본전은 각 35칸이다', () => {
        const counts = countBy(
            Array.from({ length: 330 }, (_, i) => rollRandomBoxAmount(rngFromUnit((i + 0.5) / 330)))
        );
        for (const amount of RANDOM_BOX_WIN_AMOUNTS) assert.equal(counts.get(amount), 24);
        for (const amount of RANDOM_BOX_LOSE_AMOUNTS) assert.equal(counts.get(amount), 35);
    });

    it('난수 1에 가까운 값과 잘못된 난수도 유효한 금액만 준다', () => {
        assert.equal(rollRandomBoxAmount(rngFromUnit(0.999999999)), 50);
        assert.equal(rollRandomBoxAmount(rngFromUnit(1)), 50);
        assert.equal(rollRandomBoxAmount(rngFromUnit(-0.2)), 60);
        assert.equal(rollRandomBoxAmount(rngFromUnit(Number.NaN)), 60);
        assert.ok(RANDOM_BOX_AMOUNTS.includes(rollRandomBoxAmount()));
    });
});

describe('랜덤 박스 분포', () => {
    it('충분한 표본에서 이득 4/11, 각 금액 지정 확률에 가깝다', () => {
        const n = 330000;
        const rng = mulberry32(20261220);
        const rolls = [];
        for (let i = 0; i < n; i += 1) rolls.push(rollRandomBoxAmount(rng));
        const counts = countBy(rolls);

        let wins = 0;
        for (const amount of RANDOM_BOX_WIN_AMOUNTS) {
            const c = counts.get(amount) || 0;
            wins += c;
            const expected = n * (4 / 55);
            assert.ok(Math.abs(c - expected) / n < 0.004, `이득 ${amount} 빈도 ${c}가 기대 ${expected}에서 벗어남`);
        }
        assert.ok(Math.abs(wins / n - 4 / 11) < 0.004, `이득 비율 ${wins / n}`);

        let losses = 0;
        for (const amount of RANDOM_BOX_LOSE_AMOUNTS) {
            const c = counts.get(amount) || 0;
            losses += c;
            const expected = n * (7 / 66);
            assert.ok(Math.abs(c - expected) / n < 0.004, `손해·본전 ${amount} 빈도 ${c}가 기대 ${expected}에서 벗어남`);
        }
        assert.equal(wins + losses, n);
        assert.ok(Math.abs(losses / n - 7 / 11) < 0.004, `손해·본전 비율 ${losses / n}`);
    });
});

describe('미스테리 박스 확률 상수', () => {
    it('성공률은 예전 1/6의 80%인 2/15이다', () => {
        assert.equal(MYSTERY_DICE_WIN_PROB, 2 / 15);
    });
});

describe('미스테리 박스 경계값', () => {
    it('난수 0과 당첨 구간 끝은 고른 눈을 준다', () => {
        assert.equal(rollMysteryDiceFace(4, rngFromUnit(0)), 4);
        assert.equal(rollMysteryDiceFace(4, rngFromUnit(9.5 / 75)), 4);
    });

    it('미당첨이면 고른 눈을 빼고 나머지 눈을 균등 구간에 맞게 준다', () => {
        assert.equal(rollMysteryDiceFace(4, rngFromUnit(10.5 / 75)), 1);
        assert.equal(rollMysteryDiceFace(4, rngFromUnit(22.5 / 75)), 1);
        assert.equal(rollMysteryDiceFace(4, rngFromUnit(23.5 / 75)), 2);
        assert.equal(rollMysteryDiceFace(4, rngFromUnit(36.5 / 75)), 3);
        assert.equal(rollMysteryDiceFace(4, rngFromUnit(49.5 / 75)), 5);
        assert.equal(rollMysteryDiceFace(4, rngFromUnit(62.5 / 75)), 6);
        assert.equal(rollMysteryDiceFace(4, rngFromUnit(74.5 / 75)), 6);
        assert.equal(rollMysteryDiceFace(1, rngFromUnit(10.5 / 75)), 2);
        assert.equal(rollMysteryDiceFace(6, rngFromUnit(74.5 / 75)), 5);
    });

    it('75칸을 모두 넣으면 고른 눈은 10칸, 나머지 눈은 각 13칸이다', () => {
        for (const pick of [1, 2, 3, 4, 5, 6]) {
            const counts = countBy(
                Array.from({ length: 75 }, (_, i) => rollMysteryDiceFace(pick, rngFromUnit((i + 0.5) / 75)))
            );
            assert.equal(counts.get(pick), 10);
            for (const face of [1, 2, 3, 4, 5, 6]) {
                if (face === pick) continue;
                assert.equal(counts.get(face), 13);
            }
        }
    });

    it('잘못된 선택은 거절하고, 극단 난수도 1~6만 준다', () => {
        assert.throws(() => rollMysteryDiceFace(0, rngFromUnit(0)), RangeError);
        assert.throws(() => rollMysteryDiceFace(7, rngFromUnit(0)), RangeError);
        assert.throws(() => rollMysteryDiceFace(1.5, rngFromUnit(0)), RangeError);
        const face = rollMysteryDiceFace(3, rngFromUnit(1));
        assert.ok(face >= 1 && face <= 6);
        assert.notEqual(face, 3);
        const win = rollMysteryDiceFace(3);
        assert.ok(win >= 1 && win <= 6);
    });
});

describe('미스테리 박스 분포', () => {
    it('충분한 표본에서 성공률 2/15, 실패 눈은 나머지 5눈에 가깝다', () => {
        const n = 150000;
        const pick = 3;
        const rng = mulberry32(20261221);
        let wins = 0;
        const loseCounts = { 1: 0, 2: 0, 4: 0, 5: 0, 6: 0 };
        for (let i = 0; i < n; i += 1) {
            const face = rollMysteryDiceFace(pick, rng);
            assert.ok(face >= 1 && face <= 6);
            if (face === pick) wins += 1;
            else loseCounts[face] += 1;
        }
        assert.ok(Math.abs(wins / n - 2 / 15) < 0.004, `성공률 ${wins / n}`);
        const losses = n - wins;
        for (const face of Object.keys(loseCounts)) {
            const share = loseCounts[face] / losses;
            assert.ok(Math.abs(share - 1 / 5) < 0.01, `실패 눈 ${face} 비율 ${share}`);
        }
        assert.equal(loseCounts[pick], undefined);
    });
});

describe('앱 추첨 연결', () => {
    it('단건·공동구매 랜덤 박스와 미스테리 박스가 공통 추첨 함수를 쓴다', () => {
        const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../sambongWorld.js'), 'utf8');
        assert.match(src, /from '\.\/lib\/lottoOdds\.js'/);
        assert.match(src, /const result = rollRandomBoxAmount\(\);/);
        assert.match(src, /const resultRoll = shopId === 'item_random' \? rollRandomBoxAmount\(\) : 0;/);
        assert.match(src, /const roll = rollMysteryDiceFace\(pick\);/);
        assert.equal(src.includes('Math.floor(Math.random() * 11) * 10'), false);
        assert.match(src, /APP_VERSION = 'v2\.(2[89]|[3-9]\d)'/);
        assert.equal(src.includes('각 금액 균등 확률!'), true);
    });
});
