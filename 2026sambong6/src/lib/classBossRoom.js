/**
 * 실시간 저장소 흉내(메모리 안의 방). 시험과 '혼자 미리 해 보기'에 써요.
 * 진짜 연결(src/classBossLink.js)과 쓰는 방법이 같아요: now, onState, put, patch, once, bye, close
 *   - 내가 적은 것은 내 화면에 바로 보이고, 친구에게는 조금 늦게(lag) 가요.
 *   - once 는 비어 있을 때만 적혀요(먼저 적은 사람 것만 남아요).
 *   - bye 는 연결이 끊기면 저장소가 대신 적어 주는 값이에요.
 */
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export function readPath(root, path) {
    return String(path).split('/').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), root);
}
/** 값이 null 이면 지워요. 빈 칸은 남기지 않아요(실시간 저장소와 같아요). */
export function writePath(root, path, value) {
    const keys = String(path).split('/');
    const walk = (o, i) => {
        if (i === keys.length - 1) { if (value === null || value === undefined) delete o[keys[i]]; else o[keys[i]] = clone(value); return; }
        if (!o[keys[i]] || typeof o[keys[i]] !== 'object') o[keys[i]] = {};
        walk(o[keys[i]], i + 1);
        if (!Object.keys(o[keys[i]]).length) delete o[keys[i]];
    };
    walk(root, 0);
    return root;
}

export function createMemoryRoom({ now = () => Date.now(), later = (fn, ms) => { setTimeout(fn, ms); }, lag = () => 60 } = {}) {
    const server = {};
    const links = new Set();
    let writes = 0;

    const spread = (path, value, except = null) => {
        links.forEach((l) => { if (l !== except && l.alive) later(() => { if (l.alive) { writePath(l.copy, path, value); l.emit(); } }, l.lag()); });
    };
    const apply = (path, value, from = null) => { writes += 1; writePath(server, path, value); spread(path, value, from); };

    function link({ lag: own = lag, skew = 0 } = {}) {
        const l = { alive: true, copy: clone(server), subs: new Set(), byes: new Map(), lag: typeof own === 'function' ? own : () => own, emit() { l.subs.forEach((f) => f(l.copy)); } };
        links.add(l);
        const send = (fn) => later(() => { if (l.alive) fn(); }, l.lag());
        return {
            kind: 'memory',
            now: () => now() + skew,
            get online() { return l.alive; },
            onState(cb) { l.subs.add(cb); later(() => { if (l.alive) cb(l.copy); }, 0); return () => l.subs.delete(cb); },
            put(path, value) { writePath(l.copy, path, value); l.emit(); send(() => apply(path, value, l)); return Promise.resolve(); },
            patch(path, obj) { Object.keys(obj).forEach((k) => writePath(l.copy, `${path}/${k}`, obj[k])); l.emit(); send(() => Object.keys(obj).forEach((k) => apply(`${path}/${k}`, obj[k], l))); return Promise.resolve(); },
            once(path, value) { return new Promise((ok) => { send(() => { const empty = readPath(server, path) === undefined; if (empty) apply(path, value); ok(empty); }); }); },
            bye(path, value) { l.byes.set(path, value); return Promise.resolve(); },
            close() { l.alive = false; links.delete(l); l.subs.clear(); },
            /** 시험용: 인터넷이 끊긴 것처럼 */
            drop() { if (!l.alive) return; l.alive = false; links.delete(l); l.byes.forEach((v, p) => apply(p, v)); },
        };
    }
    return { link, server, get writes() { return writes; } };
}
