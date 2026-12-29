/**
 * 다 같이 보스전에 붙은 기기 하나(화면 없음). 저장소를 지켜보고, 내가 한 일을 모아 적고, 장면을 넘길 때가 되면 알려요.
 *   link  연결(classBossLink.js 또는 classBossRoom.js)
 *   id    내 자리 이름('s' + 학번). 구경만 하는 TV 화면은 ''
 */
import { CB_MS, battleAt, cbHelp, dueFacts } from './classBoss.js';

const SEND_MS = 650; // 기술을 연달아 눌러도 이만큼에 한 번만 적어요(데미지는 합계라서 빠지지 않아요)
const LOBBY_MS = 1500; // 기다리는 동안 연습으로 누르는 것은 더 드물게
const TAP_MS = 320;

export function createBossClient({ link, id = '', onChange = null }) {
    let state = {};
    let alive = true;
    let off = null;
    const due = new Map(); // 적어야 할 사실 → { at 처음 알아챈 때, tries, last }
    const act = { i: -1, d: 0, n: 0, k: 0, c: 0, h: 100, g: 0 };
    let actDirty = false;
    let actAt = 0;
    const inputs = new Map(); // 장면 번호 → { value, sent, at, gap }
    let joined = null;

    const now = () => link.now();
    const online = () => Object.keys(state.who || {}).filter((k) => state.who[k] && state.who[k].on).sort();
    /** 사실을 먼저 적을 차례: TV 가 0, 그다음 학번 순서. 앞사람이 못 적으면 조금 뒤에 다음 사람이 적어요. */
    const rank = () => { if (!id) return 0; const i = online().indexOf(id); return 1 + (i < 0 ? 8 : Math.min(8, i)); };

    /** 저장소의 값에, 아직 보내지 않은 내 것을 얹은 모습(누르자마자 내 화면에 보이게) */
    let merged = null;
    const view = () => {
        if (!id) return state;
        if (!merged) {
            merged = { ...state };
            if (act.i >= 0) merged.act = { ...(state.act || {}), [id]: act };
            inputs.forEach((x, i) => { if (state.in && state.in[i] && state.in[i][id] !== undefined && x.sent) return; merged.in = { ...(merged.in || {}), [i]: { ...((merged.in || {})[i] || {}), [id]: x.value } }; });
        }
        return merged;
    };

    off = link.onState((s) => { state = s || {}; merged = null; if (alive && onChange) onChange(state); });

    /** 내 자리가 저장소에 있을 때만 적어요(선생님이 닫아서 방이 없어졌으면 아무것도 보내지 않아요). */
    const seated = () => !!(id && state.meta && state.who && state.who[id]);
    // 거절된 저장은 다시 보내지 않아요. 인터넷이 끊긴 동안 적은 것은 저장소가 알아서 모아 뒀다가 보내고, 데미지는 합계라서 다음 것에 들어 있어요.
    function sendAct(t) {
        if (!actDirty || !seated()) return;
        actDirty = false; actAt = t;
        void link.put(`act/${id}`, { ...act, d: Math.round(act.d) }).catch(() => {});
    }
    function sendInputs(t) {
        if (!seated()) return;
        inputs.forEach((x, i) => { if (x.sent || t - x.at < x.gap) return; x.sent = true; x.at = t; void link.put(`in/${i}/${id}`, x.value).catch(() => {}); });
    }

    return {
        get state() { return state; },
        get joined() { return joined; },
        now, online, rank,
        get view() { return view(); },
        battle: () => battleAt(view(), now()),
        help: () => cbHelp(state),
        me: act,

        /** 참가. pet: { sp, st, sh, pw, lv }, u: 이 기기 */
        async join(pet, u) {
            if (!id) return;
            joined = { ...pet, u };
            const old = state.who && state.who[id];
            // 새로고침하고 돌아왔으면 하던 데미지에 이어서 더해요(처음부터 세면 보스 체력이 도로 늘어요).
            const prev = state.act && state.act[id];
            if (prev && act.n === 0) Object.assign(act, { i: Number(prev.i) || 0, d: Number(prev.d) || 0, n: Number(prev.n) || 0, k: Number(prev.k) || 0, g: Number(prev.g) || 0 });
            // 자리를 적은 바로 뒤에 '끊기면 나간 것으로'를 맡겨요(보내는 차례대로 처리돼요).
            await Promise.all([link.put(`who/${id}`, { ...pet, u, on: true, at: old && old.at ? old.at : now() }), link.bye(`who/${id}/on`, false)]);
        },
        /** 다시 연결됐을 때 자리로 돌아와요. */
        async back() {
            if (!joined || !seated()) return;
            await Promise.all([link.put(`who/${id}/on`, true), link.bye(`who/${id}/on`, false)]);
        },
        async leave() { if (!joined) return; joined = null; if (seated()) await link.put(`who/${id}/on`, false); },

        /** 기술로 때렸어요. dmg 는 지금 장면의 데미지에 더해져요. */
        hit(step, dmg, { skill = 0, crit = false } = {}) {
            if (act.i !== step) { act.i = step; act.d = 0; }
            act.d += Math.max(0, dmg); act.n += 1; act.k = skill; act.c = crit ? 1 : 0;
            actDirty = true; merged = null;
        },
        guard() { act.g = now(); actDirty = true; actAt = 0; },
        hp(v) { const h = Math.round(v); if (h !== act.h) { act.h = h; actDirty = true; } },
        /** 다 같이 하는 장면에서 고르거나 누른 것 */
        input(step, value, { fast = false } = {}) {
            if (!id) return;
            const x = inputs.get(step) || { at: -1e9 };
            inputs.set(step, { value, sent: false, at: x.at, gap: fast ? 0 : TAP_MS });
            merged = null;
            if (fast) sendInputs(now());
        },
        /** 자주(0.05~0.1초마다) 불러 주세요. */
        tick() {
            if (!alive) return;
            const t = now();
            if (id) { if (actDirty && t - actAt >= (act.i < 0 ? LOBBY_MS : SEND_MS)) sendAct(t); sendInputs(t); }
            const facts = dueFacts(state, t);
            const keys = new Set(facts.map((f) => f[0]));
            due.forEach((_, k) => { if (!keys.has(k)) due.delete(k); });
            facts.forEach(([path, value]) => {
                let d = due.get(path);
                if (!d) { d = { at: t, tries: 0, last: -1e9 }; due.set(path, d); }
                if (t - d.at < rank() * 250 || t - d.last < 2500 || d.tries >= 6) return;
                d.tries += 1; d.last = t;
                void link.once(path, value).catch(() => {});
            });
        },
        /** 모아 둔 것을 지금 보내요(끝나거나 나갈 때). */
        flush() { const t = now(); sendAct(t); inputs.forEach((x) => { x.gap = 0; }); sendInputs(t); },
        stat(s) { if (seated()) void link.put(`stat/${id}`, s).catch(() => {}); },
        /** 여는 사람(선생님)이 시작해요. */
        start({ hp, ids, tap, scale = null }) { return link.patch('meta', { hp, ids, tap, ...(scale ? { scale } : {}), startAt: Math.round(now() + CB_MS.count) }); },
        dispose() { alive = false; if (off) off(); },
    };
}
