/**
 * 다 같이 보스전으로 들어가는 문: 탐험 탭의 카드, 어느 탭에서나 뜨는 초대 띠, 보상, 마스터 설정.
 * 선생님이 「TV 화면으로 열기」를 누르면 열리고(settings/global 의 petSettings.boss.live), 학생 화면마다 「참가」가 떠요.
 * 전투 화면(classBossView.js)과 실시간 연결(classBossLink.js)은 들어갈 때만 불러와요. 그래서 평소에는 읽기도 연결도 쓰지 않아요.
 *
 * deps: { canPlay(), isAdmin(), free(), selfId(), selfName(), students(), state(), today(), now(), settings() → petSettings, saveSettings(petSettings),
 *   save(opts), lastSaveError(), applyBong(n), flushPets(), oxQuestions(), toast(t), confirm(t), classId(), ensureAuth(), uid(), emulator() → null 또는 { host, port }, refresh() → 탐험 탭 다시 그리기 }
 */
import './classBossPanel.css';
import { CB_BOSS, CB_DEFAULTS, classBossLiveId, sanitizeClassBoss } from './lib/classBoss.js';
import { bossPets, bossRewardBox, bossSeat, pickBossQuiz } from './lib/classBossPets.js';
import { PET_SPECIES, petBoxToDoc, sanitizePetBox } from './lib/petGame.js';
import { petImageUrl } from './lib/petArt.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 이 기기에서 연 보스전 번호(TV 화면을 실수로 닫거나 새로 고쳐도 바로 돌아가게) */
const HOST_KEY = 'sambong_boss_host';
const hostOf = () => { try { return localStorage.getItem(HOST_KEY) || ''; } catch (_) { return ''; } };

export function createClassBossPanel(deps) {
    let view = null; // 열려 있는 화면
    let viewId = ''; // 그 보스전 번호
    let viewTv = false;
    let busy = false;
    let banner = null;
    let lastLive = null;
    const dismissed = new Set();
    const ended = new Set();
    const claimed = new Set();

    const cfg = () => sanitizeClassBoss((deps.settings() || {}).boss);
    const live = () => classBossLiveId((deps.settings() || {}).boss, deps.now());
    const me = () => String(deps.selfId() || '');
    const nameMap = () => { const map = {}; deps.students().forEach((s) => { map[bossSeat(s.id)] = s.name; }); if (me()) map[bossSeat(me())] = deps.selfName(); return map; };
    const face = () => `background:#ff5a3c url(${petImageUrl('stardrake', 3, true)}) 60% 12%/190% no-repeat`;
    const patch = async (more) => { const cur = deps.settings() || {}; await deps.saveSettings({ ...cur, boss: { ...sanitizeClassBoss(cur.boss), ...more } }); };
    const soon = (job, ms, message) => { let t = 0; return Promise.race([job, new Promise((_, no) => { t = setTimeout(() => no(new Error(message)), ms); })]).finally(() => clearTimeout(t)); };

    async function loadParts() {
        try {
            const [a, b] = await Promise.all([import('./classBossView.js'), import('./classBossLink.js')]);
            return { ...a, ...b };
        } catch (e) {
            console.warn('classBoss load', e);
            throw new Error('새 버전이 나와서 화면을 못 불러왔어요. 새로고침한 다음 다시 눌러 주세요.', { cause: e });
        }
    }
    /** 실시간 저장소 준비(로그인 확인까지) */
    async function connect(parts) {
        if (!(await deps.ensureAuth())) throw new Error('로그인 확인에 실패했어요. 잠시 뒤 다시 눌러 주세요.');
        return parts.bossDb({ emulator: deps.emulator() });
    }

    /* ---------- 화면 열기 ---------- */

    /** 저장소에 이어진 보스전 화면을 열어요. seat 이 ''이면 TV 화면 */
    async function openRoom(battleId, { tv = false } = {}) {
        if (busy) return;
        busy = true;
        try {
            const parts = await loadParts();
            const db = await connect(parts);
            if (view && view.alive) view.close();
            const names = nameMap();
            const link = parts.openBossLink({ db, classId: deps.classId(), battleId });
            const pets = tv ? [] : bossPets((deps.state() || {}).pet, deps.now(), deps.today());
            const host = tv && deps.isAdmin();
            viewId = battleId; viewTv = tv;
            view = parts.openClassBoss({
                link, id: tv ? '' : bossSeat(me()), uid: deps.uid(), host, pets, picked: pets[0] ? pets[0].key : '', scale: cfg().scale,
                nameOf: (x) => names[x] || '친구',
                onReward: ({ win, pet }) => claim(battleId, win, pet),
                onAgain: host ? () => void openNew() : null,
                onExit: ({ end }) => { view = null; if (end || ended.has(battleId)) dismissed.add(battleId); if (host && end) void closeLive(true); else render(); deps.refresh(); },
            });
        } catch (e) {
            console.warn('classBoss open', e);
            deps.toast(e && e.message ? e.message : '보스전을 열지 못했어요.');
        } finally { busy = false; render(); }
    }
    /** 선생님: 새 보스전을 열고 학생들을 불러요. */
    async function openNew() {
        if (!deps.isAdmin() || busy) return;
        busy = true;
        const old = cfg().live;
        const battleId = `${deps.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        let rest = null;
        try {
            const parts = await loadParts();
            const db = await connect(parts);
            rest = () => parts.restBossDb(db);
            const bank = await soon(Promise.resolve(deps.oxQuestions()).catch(() => []), 4000, '').catch(() => []);
            const c = cfg();
            const meta = { by: deps.uid(), seed: 1 + Math.floor(Math.random() * 2e9), quiz: [pickBossQuiz(bank)], scale: c.scale, limit: c.limit };
            await soon(parts.openBossRoom({ db, classId: deps.classId(), battleId, meta }), 9000, '실시간 연결이 안 돼요. 인터넷을 확인하고 다시 눌러 주세요.');
            await patch({ live: { id: battleId, at: deps.now() } });
            try { localStorage.setItem(HOST_KEY, battleId); } catch (_) { /* 저장소를 못 쓰는 기기 */ }
            if (old) ended.add(old.id);
        } catch (e) {
            console.warn('classBoss new', e);
            deps.toast(/permission/i.test(String((e && e.code) || (e && e.message) || '')) ? '실시간 저장소가 아직 준비되지 않았어요.' : (e && e.message) || '보스전을 열지 못했어요.');
            if (rest) rest();
            busy = false;
            deps.refresh();
            return;
        }
        busy = false;
        await openRoom(battleId, { tv: true });
    }
    /** 선생님: 닫기. 학생 화면의 초대도 사라져요. */
    async function closeLive(quiet = false) {
        if (!deps.isAdmin()) return;
        const id = live() || (cfg().live || {}).id;
        if (!id) return;
        if (!quiet && !(await deps.confirm('다 같이 보스전을 닫을까요? 학생 화면의 초대도 사라져요.'))) return;
        try { await patch({ live: null }); } catch (e) { deps.toast(`닫지 못했어요: ${e && e.message ? e.message : e}`); return; }
        // 저장소의 방은 학생들이 결과를 다 본 뒤에 지워요(다음에 열 때도 지난 방을 지워요).
        setTimeout(() => {
            void (async () => { try { const parts = await loadParts(); const db = await connect(parts); await soon(parts.closeBossRoom({ db, classId: deps.classId(), battleId: id }), 9000, ''); if (!view) parts.restBossDb(db); } catch (_) { /* 다음에 열 때 지워요 */ } })();
        }, quiet ? 20000 : 0);
        render(); deps.refresh();
    }
    /** 혼자 미리 해 보기: 저장소를 쓰지 않고 이 화면 안에서만 해요. 친구들은 컴퓨터가 흉내 내요. */
    async function solo() {
        if (busy) return;
        busy = true;
        try {
            const [{ openClassBoss }, { createMemoryRoom }, { CB_BOTS, createBossBot }] = await Promise.all([import('./classBossView.js'), import('./lib/classBossRoom.js'), import('./lib/classBossBots.js')]);
            if (view && view.alive) view.close();
            const bank = await soon(Promise.resolve(deps.oxQuestions()).catch(() => []), 3000, '').catch(() => []);
            const room = createMemoryRoom({ lag: () => 40 + Math.random() * 90 });
            const c = cfg();
            const link = room.link();
            void link.put('meta', { v: 1, by: 'me', at: Date.now(), seed: 1 + Math.floor(Math.random() * 2e9), quiz: [pickBossQuiz(bank)], scale: c.scale, limit: c.limit });
            const pets = bossPets((deps.state() || {}).pet, deps.now(), deps.today());
            const names = {};
            const mid = Math.max(200, Math.min(900, pets[0].pw));
            const bots = CB_BOTS.map(([sp, st, sh, name], i) => { const id = `b${i}`; names[id] = name; return createBossBot({ link: room.link(), id, pet: { sp, st, sh: !!sh, pw: Math.round(mid * (0.7 + 0.05 * i)), lv: 20 }, role: PET_SPECIES[sp].role || '' }); });
            const joins = bots.map((b, i) => setTimeout(() => void b.join(), 700 + i * 260));
            const timer = setInterval(() => bots.forEach((b) => b.tick()), 70);
            view = openClassBoss({
                link, id: 'me', uid: 'me', host: true, pets, picked: pets[0].key, scale: c.scale, nameOf: (x) => names[x] || '나',
                lead: '혼자 해 보는 연습이에요. 친구 12명은 컴퓨터가 흉내 내요',
                onReward: async () => '연습이라서 보상은 없어요', onAgain: () => { if (view) view.close(); void solo(); },
                onExit: () => { view = null; joins.forEach(clearTimeout); clearInterval(timer); bots.forEach((b) => b.dispose()); render(); },
            });
            viewId = '';
        } catch (e) { console.warn('classBoss solo', e); deps.toast('화면을 못 불러왔어요. 새로고침한 다음 다시 눌러 주세요.'); } finally { busy = false; render(); }
    }

    /* ---------- 보상 ---------- */

    async function claim(battleId, win, pet) {
        ended.add(battleId);
        if (claimed.has(battleId)) return '';
        claimed.add(battleId);
        if (!deps.canPlay()) return '';
        if (deps.flushPets) await deps.flushPets();
        const st = deps.state();
        const args = { id: battleId, win, day: deps.today(), settings: (deps.settings() || {}).boss, pet: pet ? { ref: pet.ref, sp: pet.sp } : null, free: deps.free() };
        const first = bossRewardBox(st.pet, args);
        if (!first.ok) return first.error === 'claimed' ? '이 보스전의 보상은 이미 받았어요' : '';
        const text = () => {
            if (first.limited) return '오늘 보상은 이미 다 받았어요';
            const got = [first.bong ? `봉 ${first.bong}` : '', first.exp ? `경험치 ${first.exp}` : ''].filter(Boolean).join(' · ');
            return got ? `${got} 받았어요!${first.levelUps ? ` ${first.grew ? `${first.grew} ` : ''}레벨이 올랐어요!` : ''}` : '';
        };
        const before = petBoxToDoc(sanitizePetBox(st.pet));
        st.pet = petBoxToDoc(first.box);
        if (first.bong) deps.applyBong(first.bong);
        const opts = {
            petBongDelta: first.bong, ...(first.bong > 0 ? { maxBongIncrease: first.bong } : {}), operationLabel: '다 같이 보스전 보상', quietFail: true,
            // 서버의 최신 펫 상자에 다시 적용해요(이미 받았으면 다시 주지 않아요).
            petMutator: (serverPet) => { const r = bossRewardBox(serverPet, args); if (!r.ok) return r; if (r.bong !== first.bong) return { ok: false, error: 'changed' }; return { ok: true, pet: petBoxToDoc(r.box) }; },
        };
        let saved = await deps.save(opts);
        if (!saved && String(deps.lastSaveError() || '').startsWith('net:')) { await new Promise((ok) => { setTimeout(ok, 900); }); saved = await deps.save(opts); }
        if (!saved) {
            if (deps.state() === st) { st.pet = before; if (first.bong) deps.applyBong(-first.bong); }
            claimed.delete(battleId);
            return '보상을 저장하지 못했어요. 선생님께 말해 주세요';
        }
        return text();
    }

    /* ---------- 초대 띠 ---------- */

    /** 다른 전투나 확인 창이 떠 있으면 가리지 않아요. */
    const blocked = () => !!document.querySelector('.raid-fx-wrap, .oxb-scene, .sambong-custom-modal');
    function render() {
        const id = live();
        const open = view && view.alive;
        if (open && !viewTv && id && viewId && id !== viewId) view.offer(() => { const v = view; if (v) v.close(); void openRoom(id, { tv: false }); });
        const show = !!id && !open && !busy && deps.canPlay() && !dismissed.has(id) && !blocked();
        if (!show) { if (banner) { banner.remove(); banner = null; } return; }
        if (banner) return;
        const tv = deps.isAdmin() && hostOf() === id; // 내가 연 보스전이면 TV 화면으로 돌아가요
        banner = document.createElement('div');
        banner.className = 'cb-invite';
        banner.setAttribute('role', 'status');
        banner.innerHTML = `<i style="${face()}" aria-hidden="true"></i><span><b>다 같이 보스전!</b><em>${tv ? '열어 둔 보스전이 있어요' : `${esc(CB_BOSS.name)}과 싸워요`}</em></span><button type="button" class="cb-invite-go">${tv ? 'TV 화면' : '참가'}</button><button type="button" class="cb-invite-x" aria-label="닫기">✕</button>`;
        banner.querySelector('.cb-invite-go').addEventListener('click', () => { banner.remove(); banner = null; void openRoom(live() || id, { tv }); });
        banner.querySelector('.cb-invite-x').addEventListener('click', () => { dismissed.add(id); render(); });
        document.body.appendChild(banner);
    }
    /** 설정이 바뀌었는지 가끔 봐요(이 기기에 이미 받아 둔 값만 봐서 읽기를 쓰지 않아요). */
    function sync() {
        const id = live();
        if (id !== lastLive) { const was = lastLive; lastLive = id; if (was !== null) deps.refresh(); }
        render();
    }

    /* ---------- 탐험 탭의 카드 ---------- */

    const num = (name, value, min, max) => `<input type="number" inputmode="numeric" class="pet-set-input" data-cb-set="${name}" value="${value}" min="${min}" max="${max}">`;
    function cardHtml(isOpen = () => false) {
        const id = live(); const admin = deps.isAdmin();
        if (!admin && (!id || !deps.canPlay())) return '';
        const c = cfg();
        const top = (p) => `<div class="cb-tile-top"><i style="${face()}" aria-hidden="true"></i><div><h3>다 같이 보스전</h3><p>${p}</p></div></div>`;
        if (!admin) return `<div class="pet-card cb-tile">${top('지금 열려 있어요! 친구들과 한꺼번에 싸워요.')}<div class="cb-tile-go"><button type="button" class="is-main" data-p="cb-join">참가하기</button></div></div>`;
        const buttons = id
            ? '<button type="button" class="is-main" data-p="cb-tv">TV 화면 보기</button><button type="button" data-p="cb-join">나도 내 펫으로 참가</button><button type="button" data-p="cb-close">닫기</button>'
            : '<button type="button" class="is-main" data-p="cb-open">TV 화면으로 열기</button><button type="button" data-p="cb-solo">혼자 미리 해 보기</button>';
        return `<div class="pet-card cb-tile">
            ${top(id ? '지금 열려 있어요. 학생 화면 위쪽에 「참가」가 떠 있어요.' : '우리 반이 같은 시간에 모여 암흑 성룡과 싸워요. TV 화면으로 열면 학생 화면마다 「참가」가 떠요.')}
            <div class="cb-tile-go">${buttons}</div>
            <details class="pet-admin raid-admin cb-admin" data-d="cb-admin"${isOpen('cb-admin') ? ' open' : ''}>
                <summary>보상과 시간 정하기 (선생님만 보여요)</summary>
                <div class="pet-admin-body">
                    <label class="pet-set-row"><span>이기면</span>봉 ${num('winBong', c.winBong, 0, 200)} · 싸운 펫 경험치 ${num('winExp', c.winExp, 0, 1000)}</label>
                    <label class="pet-set-row"><span>져도</span>싸운 펫 경험치 ${num('loseExp', c.loseExp, 0, 1000)}</label>
                    <label class="pet-set-row"><span>보상 횟수</span>한 사람이 하루에 ${num('daily', c.daily, 0, 20)} 번 (이긴 판만 세요 · 0 = 보상 없음, 보스전은 몇 번이든)</label>
                    <label class="pet-set-row"><span>제한 시간</span>${num('limit', c.limit, 60, 600)} 초</label>
                    <label class="pet-set-row"><span>보스 체력</span>${num('scale', c.scale, 20, 300)} % (기본 100. 모인 펫의 힘에 맞춰 저절로 정해지고, 시작할 때 쉬움·보통·어려움을 골라요)</label>
                    <div class="pet-foods"><button type="button" class="pet-btn is-main" data-p="cb-save">저장</button><button type="button" class="pet-btn" data-p="cb-reset">기본값으로</button></div>
                </div>
            </details>
        </div>`;
    }
    async function saveCard(el, reset) {
        if (!deps.isAdmin()) return;
        const box = el.closest('.cb-tile');
        const val = (k) => { const i = box && box.querySelector(`[data-cb-set="${k}"]`); return i ? i.value : ''; };
        const next = reset ? { ...CB_DEFAULTS } : Object.fromEntries(Object.keys(CB_DEFAULTS).map((k) => [k, val(k)]));
        try { await patch(sanitizeClassBoss({ ...next, live: cfg().live })); deps.toast(reset ? '보스전 설정을 기본값으로 되돌렸어요.' : '보스전 설정을 저장했어요.'); } catch (e) { deps.toast(`저장하지 못했어요: ${e && e.message ? e.message : e}`); }
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        deps.refresh();
    }
    /** 탐험 탭에서 눌린 단추. 내 것이면 true */
    function handle(act, el) {
        if (act === 'cb-open') { void openNew(); return true; }
        if (act === 'cb-tv') { void openRoom(live(), { tv: true }); return true; }
        if (act === 'cb-join') { const id = live(); if (id) void openRoom(id); else deps.toast('지금은 열려 있지 않아요.'); return true; }
        if (act === 'cb-solo') { void solo(); return true; }
        if (act === 'cb-close') { void closeLive(); return true; }
        if (act === 'cb-save') { void saveCard(el, false); return true; }
        if (act === 'cb-reset') { void saveCard(el, true); return true; }
        return false;
    }

    setInterval(sync, 2500);
    return { cardHtml, handle, sync, isOpen: () => !!(view && view.alive), get view() { return view; } };
}
