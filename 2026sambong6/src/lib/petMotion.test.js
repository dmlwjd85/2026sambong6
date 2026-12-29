import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    ATTACK_CLIPS, BOSS_CLIPS, CAST_CLIPS, ENTER_CLIP, FAINT_CLIP, GUARD_CLIPS, HURT_BIG_CLIP, HURT_CLIP, PET_RIGS, REST, STAGE_CLIPS, ULT_MS, WIN_CLIPS,
    attackClip, bossClip, fieldLayout, hasMotion, idlePose, petRig, posePins, roundMs, samplePose, teamGap, teamPhaseMs, warpPoint,
} from './petMotion.js';
import { FX_BITS, FX_COMMON, FX_FILES, FX_NEEDS, FX_PROPS, FX_SCENES, FX_SHEETS, TYPE_BITS, TYPE_GLOW, fxNeeds } from './petFx.js';
import { PET_SKILL_NAMES, PET_SPECIES, PET_TYPES } from './petGame.js';
import { sanitizeRaidSettings } from './petRaid.js';
import { SKILL_FX } from '../petSkillFx.js';

const SPECIES = Object.keys(PET_SPECIES);
const everyClip = () => [
    ...SPECIES.flatMap((sp) => ATTACK_CLIPS[sp].map((c, i) => [`${sp} 기술 ${i + 1}`, c])),
    ...SPECIES.map((sp) => [`${sp} 막기`, GUARD_CLIPS[sp]]),
    ...SPECIES.map((sp) => [`${sp} 이김`, WIN_CLIPS[sp]]),
    ...Object.entries(CAST_CLIPS).map(([k, c]) => [`${k} 응원`, c]),
    ...Object.entries(BOSS_CLIPS).flatMap(([k, v]) => [[`${k} 보스 단일`, v.one], [`${k} 보스 전체`, v.all]]),
    ...Object.entries(STAGE_CLIPS).map(([k, c]) => [k, c]),
    ['맞기', HURT_CLIP], ['크게 맞기', HURT_BIG_CLIP], ['쓰러지기', FAINT_CLIP], ['등장', ENTER_CLIP],
];

test('모든 펫에게 저마다의 공격 3개·막기·승리 동작이 있어요', () => {
    SPECIES.forEach((sp) => {
        assert.ok(hasMotion(sp), sp);
        assert.equal(ATTACK_CLIPS[sp].length, PET_SKILL_NAMES[sp].length, sp);
        assert.ok(GUARD_CLIPS[sp] && WIN_CLIPS[sp], sp);
        [1, 2, 3].forEach((st) => assert.ok(PET_RIGS[`${sp}_${st}`], `${sp}_${st} 관절`));
    });
    // 종마다 정말 다른 동작이에요(같은 표를 돌려 쓰지 않아요).
    [0, 1, 2].forEach((k) => assert.equal(new Set(SPECIES.map((sp) => JSON.stringify(ATTACK_CLIPS[sp][k].tracks))).size, SPECIES.length));
    assert.equal(new Set(SPECIES.map((sp) => JSON.stringify(GUARD_CLIPS[sp].tracks))).size, SPECIES.length);
    assert.equal(new Set(SPECIES.map((sp) => JSON.stringify(WIN_CLIPS[sp].tracks))).size, SPECIES.length);
});

test('스테이지 보스마다 단일 공격과 전체 공격 동작이 있어요', () => {
    const arts = new Set(sanitizeRaidSettings(null).stages.map((s) => s.art.split('_')[0]));
    arts.forEach((sp) => assert.ok(BOSS_CLIPS[sp], `${sp} 보스 동작`));
    // 보스 동작이 없는 종을 보스로 정해도 기본 동작으로 싸워요.
    assert.equal(bossClip('ironpaw', true), BOSS_CLIPS.default.all);
    assert.equal(attackClip('없는 종', 9), ATTACK_CLIPS.emberkit[2]);
});

test('동작 값이 늘 올바르고, 끝나면 제자리로 돌아와요', () => {
    everyClip().forEach(([name, clip]) => {
        const pose = {};
        for (let t = 0; t <= clip.dur; t += 7) {
            samplePose(clip, t, pose);
            Object.keys(REST).forEach((k) => { if (k !== 'pv') assert.ok(Number.isFinite(pose[k]), `${name} ${t}ms ${k}`); });
            assert.ok(pose.a >= -0.001 && pose.a <= 1.001, `${name} 투명도`);
        }
        if (clip.loop || clip.stay) return;
        samplePose(clip, clip.dur, pose);
        Object.keys(REST).forEach((k) => { if (k !== 'pv') assert.ok(Math.abs(pose[k] - REST[k]) < 1e-6, `${name} 끝 ${k}=${pose[k]}`); });
    });
});

test('때리는 순간이 있고, 너무 늦거나 길지 않아요', () => {
    SPECIES.forEach((sp) => ATTACK_CLIPS[sp].forEach((c, i) => {
        assert.ok(c.hits.length >= 1, `${sp} ${i}`);
        assert.deepEqual([...c.hits], [...c.hits].sort((a, b) => a - b));
        assert.ok(c.hits[c.hits.length - 1] <= 700 && c.dur <= 1100, `${sp} ${i} ${c.dur}ms`);
    }));
    Object.entries(BOSS_CLIPS).forEach(([k, v]) => [v.one, v.all].forEach((c) => assert.ok(c.hits.length === 1 && c.hits[0] >= 480 && c.hits[0] <= 700, k)));
});

test('동작표에 적힌 이펙트가 모두 있고, 그 종이 나오는 전투에서 그림을 내려받아요', () => {
    everyClip().forEach(([name, clip]) => clip.fx.forEach(([, fx]) => assert.equal(typeof SKILL_FX[fx], 'function', `${name} → ${fx}`)));
    const files = new Set(Object.entries(FX_FILES).flatMap(([n, colors]) => colors.map((c) => `${n}-${c}`)));
    const needs = (sp, type, clips) => {
        const have = new Set([...fxNeeds([sp]), `hit-${type}`]);
        clips.forEach((c) => c.fx.forEach(([, fx]) => (SKILL_FX[fx].toString().match(/'[a-z]+-[a-z]+'/g) || []).map((q) => q.slice(1, -1)).forEach((f) => {
            assert.ok(files.has(f), `${fx} → ${f}`);
            assert.ok(have.has(f), `${sp} 의 ${fx} 에 쓰는 ${f} 를 안 내려받아요`);
        })));
    };
    SPECIES.forEach((sp) => needs(sp, PET_SPECIES[sp].type, [...ATTACK_CLIPS[sp], GUARD_CLIPS[sp]]));
    Object.entries(BOSS_CLIPS).forEach(([sp, v]) => { if (sp !== 'default') needs(sp, PET_SPECIES[sp].type, [v.one, v.all]); });
    // 무대가 직접 쓰는 그림도 늘 내려받는 목록에 있어요.
    const stage = fs.readFileSync(new URL('../petStage.js', import.meta.url), 'utf8');
    const direct = [...new Set((stage.match(/'(boom|ring|dust|hit|beam|spark|shield)-[a-z]+'/g) || []).map((q) => q.slice(1, -1)))];
    assert.ok(direct.length >= 6);
    // ring-wind 는 응원 기술을 쓰는 방울 가족이 있을 때만 나와요.
    direct.forEach((f) => { assert.ok(files.has(f), f); assert.ok(FX_COMMON.includes(f) || (f === 'ring-wind' && FX_NEEDS.bellpup.includes(f)), `${f} 는 늘 내려받아야 해요`); });
});

/** webp 머리글에서 가로·세로만 읽어요. */
function webpSize(file) {
    const b = fs.readFileSync(file);
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (kind === 'VP8L') { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
    return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}
test('이펙트·배경 그림 파일이 모두 있고 크기가 표와 같아요', () => {
    const at = (n) => new URL(`../../public/petfx/${n}.webp`, import.meta.url);
    Object.entries(FX_FILES).forEach(([name, colors]) => {
        const s = FX_SHEETS[name];
        assert.ok(s, name);
        colors.forEach((c) => {
            assert.deepEqual(webpSize(at(`${name}-${c}`)), [s.w * s.n, s.h], `${name}-${c}`);
            assert.ok(s.w * s.n <= 4096, `${name} 은 오래된 기기에서 못 그릴 만큼 길어요`);
        });
    });
    assert.deepEqual(webpSize(at('bits')), [8 * 128, Math.ceil(FX_BITS.length / 8) * 128]);
    assert.deepEqual(webpSize(at('props')), [FX_PROPS.length * 256, 256]);
    Object.keys(PET_TYPES).forEach((t) => {
        assert.ok(FX_FILES.hit.includes(t) && TYPE_GLOW[t] && TYPE_BITS[t], t);
        assert.ok(Number.isFinite(FX_SCENES[t]), `${t} 배경`);
        assert.ok(fs.statSync(at(`bg-${t}`)).size < 200 * 1024, `bg-${t} 는 200KB 를 넘지 않아요`);
    });
    Object.values(FX_NEEDS).flat().forEach((f) => assert.ok(fs.existsSync(at(f)), f));
    // 파일 이름표에 없는 그림이 남아 있지 않아요.
    const known = new Set([...Object.entries(FX_FILES).flatMap(([n, cs]) => cs.map((c) => `${n}-${c}`)), 'bits', 'props', ...Object.keys(FX_SCENES).map((t) => `bg-${t}`)]);
    fs.readdirSync(new URL('../../public/petfx/', import.meta.url)).forEach((f) => assert.ok(known.has(f.replace('.webp', '')), `안 쓰는 그림 ${f}`));
});

test('가만히 서 있으면 그림이 그대로이고, 손발은 정해 둔 거리까지만 가요', () => {
    const out = [0, 0];
    Object.entries(PET_RIGS).forEach(([id, rig]) => {
        const still = posePins(rig, { ...REST });
        assert.equal(still.length, 0, id);
        warpPoint(still, 0, rig.foot, 33, 44, out);
        assert.deepEqual(out, [33, 44]);
        const wild = posePins(rig, { ...REST, lx: 60, ly: 60, rx: 60, ry: 60 });
        wild.forEach((p) => assert.ok(Math.abs(p[7]) <= Math.max(...rig.reach) && Math.abs(p[8]) <= Math.max(...rig.reach), id));
    });
    assert.equal(petRig('emberkit', 99), PET_RIGS.emberkit_3);
    SPECIES.forEach((sp) => { for (let t = 0; t < 6; t += 0.21) Object.entries(idlePose(sp, t, { fly: true })).forEach(([k, v]) => { if (k !== 'pv') assert.ok(Number.isFinite(v), `${sp} ${k}`); }); });
});

test('몇 마리든 어떤 화면이든 무대 안에 서고, 내 펫은 앞줄에 서요', () => {
    [[1180, 540], [844, 250], [390, 480], [360, 380], [820, 860], [1366, 420], [600, 600]].forEach(([w, h]) => {
        for (let n = 1; n <= 13; n += 1) {
            const mine = Math.floor(n / 2);
            const L = fieldLayout({ w, h, n, front: [mine] });
            assert.equal(L.pets.length, n);
            assert.equal(L.pets[mine].row, 0);
            assert.equal(new Set(L.pets.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`)).size, n);
            L.pets.forEach((p) => {
                assert.ok(p.s >= 34, `${w}x${h} ${n}마리 ${p.s}`);
                assert.ok(p.x - p.s * 0.5 >= -6 && p.x + p.s * 0.5 <= w + 6, `${w}x${h} ${n}마리 가로 ${p.x} ${p.s}`);
                assert.ok(p.y <= h && p.y - p.s >= -4, `${w}x${h} ${n}마리 세로 ${p.y} ${p.s}`);
            });
            assert.ok(L.boss.y <= h && L.boss.y - L.boss.s >= -4 && L.boss.s > Math.max(...L.pets.map((p) => p.s)) * 0.9, `${w}x${h} ${n}마리 보스 ${L.boss.s}`);
        }
    });
});

test('한 턴은 길어도 6초 안쪽이고, 마릿수가 많으면 빠르게 몰아쳐요', () => {
    assert.ok(teamGap(1) > teamGap(6) && teamGap(6) > teamGap(13));
    const speciesOf = Object.fromEntries(SPECIES.map((sp, i) => [String(i), sp]));
    const round = { hits: Array.from({ length: 13 }, (_, i) => ({ by: String(i % SPECIES.length), skill: 2 })), boss: [{ target: '0' }, { target: '1' }], bossMove: 'all', heals: [{ by: '0' }], buff: { by: '1' } };
    SPECIES.forEach((boss) => { const ms = roundMs(round, speciesOf, boss); assert.ok(ms > 3000 && ms < 6000, `${boss} ${ms}`); });
    assert.ok(teamPhaseMs(round.hits.map((h) => ({ species: speciesOf[h.by], skill: 2 }))) < 3200);
    assert.equal(roundMs({ quiz: 0, hits: [], boss: [] }, speciesOf, 'emberkit'), ULT_MS);
    assert.equal(teamPhaseMs([]), 0);
});
