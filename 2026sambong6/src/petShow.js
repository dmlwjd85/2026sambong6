/**
 * 기술 보기(펫 연습장): 전투에 나가지 않아도 펫 한 마리의 공격·막기·승리 동작을 볼 수 있어요.
 * 내 펫 카드의 「▶ 기술」과 도감에서 열어요. 무대는 탐험 전투와 같은 것(petStage.js)을 써요. 저장하는 것은 없어요.
 */
import './petRaid.css';
import { PET_MAX_LEVEL, PET_ROLES, PET_SPECIES, PET_TYPES, petGuardSkill, petRoleSkills, petSkills } from './lib/petGame.js';
import { petFxUrl } from './lib/petArt.js';
import { FX_SCENES, TYPE_GLOW } from './lib/petFx.js';
import { createPetStage } from './petStage.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let open = null;

/** 둘이 비슷한 크기로 마주 서요. */
function showLayout({ w, h }) {
    const side = w / Math.max(1, h) > 1.15;
    if (side) {
        const s = Math.min(h * 0.74, w * 0.36, 460);
        return { side, boss: { x: w * 0.29, y: h * 0.93, s: s * 0.94 }, pets: [{ x: w * 0.70, y: h * 0.93, s, row: 0 }] };
    }
    return { side, boss: { x: w * 0.34, y: h * 0.47, s: Math.min(w * 0.56, h * 0.40, 400) }, pets: [{ x: w * 0.62, y: h * 0.94, s: Math.min(w * 0.62, h * 0.46, 430), row: 0 }] };
}

/**
 * @param {{ species: string, stage: number, shiny?: boolean, normalLook?: boolean, level?: number, name?: string }} pet level 을 안 주면 모든 기술을 배운 것으로 봐요
 * @returns {boolean} 열었으면 true(캔버스를 못 쓰는 기기면 false)
 */
export function openPetShow({ species, stage, shiny = false, normalLook = false, level = PET_MAX_LEVEL, name = '' }) {
    const sp = PET_SPECIES[species];
    if (!sp || open) return !!open;
    const st = Math.max(1, Math.min(3, Math.floor(stage) || 1));
    const foe = species === 'pebbletle' ? 'ironpaw' : 'pebbletle';
    const attacks = petSkills(species, level);
    const guard = petGuardSkill(species, level);
    const role = petRoleSkills(species, level).filter((k) => k.kind !== 'taunt');
    const lock = (k) => (k.learned ? '' : `<small>🔒 Lv.${k.level}</small>`);
    const el = document.createElement('div');
    el.className = `raid-fx pet-show type-${sp.type}`;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', `${sp.names[st - 1]} 기술 보기`);
    el.style.setProperty('--boss', TYPE_GLOW[sp.type]);
    el.style.setProperty('--scene', `url("${petFxUrl(`bg-${sp.type}`)}")`);
    el.style.setProperty('--scene-x', `${FX_SCENES[sp.type]}%`);
    el.innerHTML = `
        <div class="raid-fx-bg" aria-hidden="true"><i></i></div>
        <div class="pet-show-top">
            <p><b>${esc(name || sp.names[st - 1])}</b><i>${PET_TYPES[sp.type].emoji} ${esc(PET_TYPES[sp.type].name)}${sp.role ? ` · ${PET_ROLES[sp.role].emoji} ${esc(PET_ROLES[sp.role].name)}` : ''}</i></p>
            <button type="button" class="pet-show-close" data-show="close" aria-label="닫기">✕</button>
        </div>
        <div class="raid-fx-field" aria-hidden="true"></div>
        <div class="pet-show-btns">
            ${attacks.map((k, i) => `<button type="button" data-show="atk" data-i="${i}">${esc(k.name)}${lock(k)}</button>`).join('')}
            <button type="button" class="is-guard" data-show="guard">🛡️ ${esc(guard.name)}${lock(guard)}</button>
            ${role.map((k, i) => `<button type="button" class="is-role" data-show="role" data-i="${i}">${PET_ROLES[sp.role].emoji} ${esc(k.name)}${lock(k)}</button>`).join('')}
            <button type="button" class="is-win" data-show="win">🎉 승리 포즈</button>
        </div>`;
    document.body.appendChild(el);
    let show = null;
    try {
        show = createPetStage({
            root: el, field: el.querySelector('.raid-fx-field'), backdrop: el.querySelector('.raid-fx-bg'), layoutOf: showLayout, mine: () => true,
            calm: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
            members: [{ id: 'me', name: '', species, stage: st, shiny, normalLook, type: sp.type }],
            boss: { art: `${foe}_1`, type: PET_SPECIES[foe].type },
        });
    } catch (e) {
        console.warn('petShow', e);
        el.remove();
        return false;
    }
    const before = document.activeElement;
    let busy = true;
    const lockAll = (on) => { busy = on; el.querySelectorAll('.pet-show-btns button').forEach((b) => { b.disabled = on; }); };
    const act = async (kind, i) => {
        lockAll(true);
        try {
            if (kind === 'atk') await show.teamAttack([{ by: 'me', skill: i }], { nameOf: () => attacks[i].name });
            else if (kind === 'guard') await show.bossAttack({ all: false, targets: [{ id: 'me', guard: true }] });
            else if (kind === 'role') { if (role[i].kind === 'heal') await show.heal(['me'], [{ target: 'me' }], () => {}); else await show.buff([{ by: 'me', kind: role[i].kind }], ['me']); }
            else await show.cheer(2600);
            await show.wait(160);
        } catch (e) { console.warn('petShow', e); }
        if (open) lockAll(false);
    };
    const close = () => {
        if (!open) return;
        open = null;
        document.removeEventListener('keydown', onKey);
        show.destroy();
        el.remove();
        if (before && before.focus && before.isConnected) before.focus();
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    open = { close };
    document.addEventListener('keydown', onKey);
    el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-show]');
        if (!b) return;
        if (b.dataset.show === 'close') { close(); return; }
        if (!busy) void act(b.dataset.show, Number(b.dataset.i) || 0);
    });
    lockAll(true);
    el.querySelector('.pet-show-close').focus();
    // 등장하고, 배운 것 가운데 가장 센 기술을 먼저 보여 줘요.
    void (async () => {
        await show.load();
        if (!open) return;
        show.start();
        await show.enter();
        await act('atk', Math.max(0, attacks.reduce((m, k, i) => (k.learned ? i : m), 0)));
    })();
    return true;
}
/** 열려 있으면 닫아요(다른 화면으로 넘어갈 때). */
export function closePetShow() { if (open) open.close(); }
