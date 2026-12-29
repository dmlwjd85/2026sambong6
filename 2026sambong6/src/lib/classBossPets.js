/**
 * 다 같이 보스전에 데려갈 펫, 퀴즈 고르기, 보상 넣기(순수 계산). 전투 규칙은 classBoss.js 에 있어요.
 */
import { claimClassBoss } from './classBoss.js';
import { PET_SPECIES, grantPetExp, petAt, petBoxPut, petBoxRefs, petPower, petView, sanitizePetBox } from './petGame.js';

/** 자리 이름: 저장소에는 이름 대신 이것만 적어요 */
export const bossSeat = (sid) => `s${String(sid || '').replace(/[^0-9A-Za-z_-]/g, '')}`.slice(0, 21);
/** 문제 은행에 쓸 문제가 없을 때 */
export const CB_QUIZ = Object.freeze([
    ['삼각기둥의 모서리는 9개예요.', 'o', '밑면에 3개씩 6개, 옆에 3개라서 모두 9개예요.'],
    ['거문고는 활로 문질러서 소리를 내요.', 'x', '술대로 줄을 뜯거나 쳐서 소리를 내요. 활로 켜는 것은 해금이에요.'],
    ['지구에서 가장 넓은 바다는 태평양이에요.', 'o', '태평양이 지구 바다 가운데 가장 넓어요.'],
    ['달은 스스로 빛을 내요.', 'x', '달은 햇빛을 반사해서 밝게 보여요.'],
].map(([q, a, w]) => Object.freeze({ q, a, w })));
/** 문제 은행에서 화면에 넣기 좋은 짧은 문제 하나를 골라요. */
export function pickBossQuiz(bank, rnd = Math.random) {
    const list = (Array.isArray(bank) ? bank : []).map((x) => ({ q: String((x && x.prompt) || '').trim(), a: String((x && x.answer) || '').toLowerCase(), w: String((x && x.explain) || '').trim().slice(0, 120) })).filter((x) => x.q && x.q.length <= 90 && (x.a === 'o' || x.a === 'x'));
    const from = list.length ? list : CB_QUIZ;
    const x = from[Math.floor(rnd() * from.length)];
    return x.w ? { q: x.q, a: x.a, w: x.w } : { q: x.q, a: x.a };
}
/** 보스전에 데려갈 수 있는 내 펫들(센 순서). 펫이 없으면 하나 빌려줘요. */
export function bossPets(rawBox, now, today) {
    const box = sanitizePetBox(rawBox);
    const list = petBoxRefs(box).map((ref) => {
        const v = petView(petAt(box, ref, now), now, today);
        if (v.phase !== 'pet' || v.away || !PET_SPECIES[v.species]) return null;
        return { key: String(ref), ref, sp: v.species, st: v.stage, sh: v.shiny === true && v.normalLook !== true, pw: petPower(v), lv: v.level, name: v.name || PET_SPECIES[v.species].names[v.stage - 1] };
    }).filter(Boolean).sort((a, b) => b.pw - a.pw);
    return list.length ? list : [{ key: 'lend', ref: null, sp: 'emberkit', st: 1, sh: false, pw: 80, lv: 1, name: '빌린 펫' }];
}
/** 보상을 펫 상자에 적용해요. pet: 싸운 펫 { ref, sp } */
export function bossRewardBox(rawBox, { id, win, day, settings, pet = null, free = false }) {
    const box = sanitizePetBox(rawBox);
    const r = claimClassBoss(box.raid.cb, { id, win, day, settings });
    if (!r.ok) return { ok: false, error: r.error };
    let next = { ...box, raid: { ...box.raid, cb: r.claims } };
    let levelUps = 0; let grew = ''; let exp = 0;
    // 경험치는 함께 싸운 펫이 받아요(빌린 펫이면 없어요).
    const refs = pet && pet.ref !== null && pet.ref !== undefined ? petBoxRefs(next).filter((x) => petAt(next, x).species === pet.sp) : [];
    const at = refs.find((x) => String(x) === String(pet.ref)) ?? refs[0];
    if (at !== undefined && r.exp > 0) {
        const g = grantPetExp(petAt(next, at), r.exp);
        exp = r.exp; levelUps = g.levelUps; grew = g.pet.name || '';
        next = petBoxPut(next, at, g.pet);
        next = { ...next, raid: { ...next.raid, cb: r.claims } };
    }
    return { ok: true, box: next, bong: free ? 0 : r.bong, exp, limited: r.limited, levelUps, grew };
}
