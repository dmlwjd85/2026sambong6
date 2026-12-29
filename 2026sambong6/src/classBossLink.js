/**
 * 다 같이 보스전의 진짜 연결: Firebase Realtime Database(싱가포르).
 * 이 저장소는 보드게임월드(룰렛·마피아)와 동네방네가 함께 써요. 우리는 bossRaid/{학급} 아래만 써요(규칙: tools/classboss/bossraid.rules.json).
 *
 * 보스전에 들어갈 때만 불러오고, 나오면 연결을 끊어요(열어 두기만 한 화면은 연결을 쓰지 않아요).
 * 쓰는 방법은 lib/classBossRoom.js 의 흉내 방과 같아요.
 */
import { getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { child, connectDatabaseEmulator, get, getDatabase, goOffline, goOnline, onDisconnect, onValue, ref, remove, runTransaction, set, update } from 'firebase/database';

export const BOSS_DB_URL = 'https://sambong-world-2026-default-rtdb.asia-southeast1.firebasedatabase.app';
const safe = (v) => String(v || '').replace(/[.#$/[\]]/g, '_').slice(0, 60);
const emulated = new WeakSet();
/** 이 저장소를 쓰고 있는 화면 수. 앞 판의 화면이 늦게 닫혀도 새 판의 연결이 끊기지 않게 세요. */
const users = new WeakMap();
const use = (db, n) => { const v = Math.max(0, (users.get(db) || 0) + n); users.set(db, v); return v; };

/** 저장소. emulator: { host, port } 이면 시험용 에뮬레이터에 붙어요. */
export function bossDb({ app = getApp(), emulator = null, url = BOSS_DB_URL } = {}) {
    const db = getDatabase(app, url);
    if (emulator && !emulated.has(db)) { emulated.add(db); connectDatabaseEmulator(db, emulator.host, emulator.port); }
    return db;
}

/** 이 기기의 번호(로그인 uid) */
export const bossUid = (app = getApp()) => { const u = getAuth(app).currentUser; return u ? u.uid : ''; };

/** 연결을 하나 열어요. */
export function openBossLink({ db, classId, battleId }) {
    goOnline(db);
    use(db, 1);
    let open = true;
    const root = ref(db, `bossRaid/${safe(classId)}/${safe(battleId)}`);
    const at = (path) => child(root, path);
    let skew = 0;
    let online = false;
    const offs = [];
    const linkSubs = new Set();
    offs.push(onValue(ref(db, '.info/serverTimeOffset'), (s) => { skew = Number(s.val()) || 0; }));
    offs.push(onValue(ref(db, '.info/connected'), (s) => { const v = !!s.val(); if (v === online) return; online = v; linkSubs.forEach((f) => f(v)); }));
    return {
        kind: 'rtdb',
        now: () => Date.now() + skew,
        get online() { return online; },
        /** 연결이 끊기거나 다시 붙을 때 */
        onLink(cb) { linkSubs.add(cb); return () => linkSubs.delete(cb); },
        onState(cb, onError = null) { const off = onValue(root, (s) => cb(s.val() || {}), (e) => { console.warn('classBoss', e); if (onError) onError(e); }); offs.push(off); return off; },
        put: (path, value) => set(at(path), value),
        patch: (path, obj) => update(at(path), obj),
        /** 비어 있을 때만 적어요. 다른 기기가 먼저 적었으면 false */
        once: (path, value) => runTransaction(at(path), (cur) => (cur === null ? value : undefined), { applyLocally: false }).then((r) => r.committed),
        bye: (path, value) => onDisconnect(at(path)).set(value),
        close() { offs.splice(0).forEach((f) => { try { f(); } catch (_) { /* 이미 끊김 */ } }); linkSubs.clear(); if (!open) return; open = false; if (!use(db, -1)) goOffline(db); },
    };
}

/** 새 보스전을 열어요(선생님). 지난 판은 지워요. meta 는 { by, seed, quiz, scale, limit } */
export async function openBossRoom({ db, classId, battleId, meta }) {
    goOnline(db);
    const box = ref(db, `bossRaid/${safe(classId)}`);
    try {
        const old = await get(box);
        const ids = []; old.forEach((s) => { ids.push(s.key); });
        await Promise.all(ids.filter((id) => id !== battleId).map((id) => remove(child(box, id)).catch(() => {})));
    } catch (e) { console.warn('classBoss 지난 판 지우기', e); }
    await set(child(box, `${safe(battleId)}/meta`), { v: 1, at: Date.now(), ...meta });
}
/** 쓰지 않을 때는 연결을 끊어 둬요. */
export const restBossDb = (db) => { if (!users.get(db)) goOffline(db); };
/** 보스전을 닫고 지워요. */
export async function closeBossRoom({ db, classId, battleId }) {
    goOnline(db);
    await remove(ref(db, `bossRaid/${safe(classId)}/${safe(battleId)}`));
}
