import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CB_QUIZ, bossPets, bossRewardBox, bossSeat, pickBossQuiz } from './classBossPets.js';
import { petAt, petBoxToDoc, sanitizePetBox, sanitizePetSettings } from './petGame.js';

const NOW = Date.UTC(2026, 11, 30, 3);
const DAY = '2026-12-30';
const pet = (species, level, more = {}) => ({ v: 1, phase: 'pet', species, stage: level >= 20 ? 3 : level >= 10 ? 2 : 1, level, exp: 0, enhance: 0, full: 90, fedAt: NOW, bornAt: NOW - 1e9, name: '콩', shiny: false, ...more });
const box = (list, more = {}) => ({ v: 2, slots: list.length, main: 0, list, dex: {}, raid: {}, cage: [], ...more });

describe('다 같이 보스전: 데려갈 펫과 보상', () => {
    it('저장소에는 이름 대신 자리표만 적어요', () => {
        assert.equal(bossSeat('7'), 's7'); assert.equal(bossSeat('gm_a'), 'sgm_a'); assert.equal(bossSeat('가 나/1'), 's1');
        ['7', '13', 'gm', 'gm_a'].forEach((x) => assert.match(bossSeat(x), /^s[0-9A-Za-z_-]{1,20}$/));
    });
    it('센 펫부터 보여 주고, 펫이 없으면 하나 빌려줘요', () => {
        const list = bossPets(box([pet('emberkit', 3), pet('snowbun', 25)]), NOW, DAY);
        assert.deepEqual(list.map((p) => p.sp), ['snowbun', 'emberkit']); assert.ok(list[0].pw > list[1].pw); assert.equal(list[0].key, '1');
        assert.deepEqual(bossPets(null, NOW, DAY).map((p) => [p.key, p.st]), [['lend', 1]]);
        // 겉모습을 일반 그림으로 바꾼 색다른 펫은 일반 그림으로 보여요
        assert.equal(bossPets(box([pet('emberkit', 25, { shiny: true, normalLook: true })]), NOW, DAY)[0].sh, false);
    });
    it('퀴즈는 짧은 문제에서 고르고, 없으면 준비된 문제를 써요', () => {
        const bank = [{ prompt: '가'.repeat(120), answer: 'O' }, { prompt: '물은 100도에서 끓어요.', answer: 'O', explain: '1기압에서 그래요.' }, { prompt: '답이 없는 문제', answer: '' }];
        assert.deepEqual(pickBossQuiz(bank, () => 0.99), { q: '물은 100도에서 끓어요.', a: 'o', w: '1기압에서 그래요.' });
        assert.ok(CB_QUIZ.includes(CB_QUIZ.find((x) => x.q === pickBossQuiz([], () => 0).q)));
    });
    it('이기면 봉과 경험치를 한 번만 받고, 하루 횟수를 넘으면 더 주지 않아요', () => {
        const b0 = box([pet('emberkit', 3), pet('snowbun', 12)]);
        const args = { id: 'a', win: true, day: DAY, settings: { winBong: 5, winExp: 40, daily: 1 }, pet: { ref: 1, sp: 'snowbun' } };
        const r = bossRewardBox(b0, args);
        assert.equal(r.ok, true); assert.equal(r.bong, 5); assert.equal(r.exp, 40);
        const doc = petBoxToDoc(r.box);
        assert.deepEqual(doc.raid.cb, { ids: ['a'], day: DAY, n: 1 });
        const grown = petAt(sanitizePetBox(doc), 1); assert.ok(grown.level > 12 || grown.exp === 40);
        assert.equal(petAt(sanitizePetBox(doc), 0).level, 3); // 싸우지 않은 펫은 그대로
        assert.equal(bossRewardBox(doc, args).error, 'claimed');
        const second = bossRewardBox(doc, { ...args, id: 'b' }); assert.equal(second.limited, true); assert.equal(second.bong, 0); assert.equal(second.exp, 0);
        assert.equal(bossRewardBox(doc, { ...args, id: 'c', day: '2026-12-31' }).bong, 5); // 다음 날에는 다시 받아요
    });
    it('선생님은 봉을 받지 않고, 빌린 펫이면 경험치가 없어요', () => {
        const args = { id: 'a', win: true, day: DAY, settings: null };
        assert.equal(bossRewardBox(box([pet('emberkit', 3)]), { ...args, free: true, pet: { ref: 0, sp: 'emberkit' } }).bong, 0);
        const r = bossRewardBox(null, { ...args, pet: { ref: null, sp: 'emberkit' } }); assert.equal(r.bong, 5); assert.equal(r.exp, 0);
    });
    it('펫 설정을 다듬어도 보스전 설정이 지워지지 않아요', () => {
        const s = sanitizePetSettings({ boss: { winBong: 9, live: { id: 'x', at: 1 } }, raid: { hpScale: 80 } });
        assert.deepEqual(s.boss, { winBong: 9, live: { id: 'x', at: 1 } }); assert.deepEqual(s.raid, { hpScale: 80 });
        assert.equal('boss' in sanitizePetSettings({}), false);
    });
    it('보스전을 한 적 없는 펫 상자에는 기록 칸이 생기지 않아요', () => {
        assert.equal('cb' in petBoxToDoc(sanitizePetBox(box([pet('emberkit', 3)]))).raid, false);
    });
});
