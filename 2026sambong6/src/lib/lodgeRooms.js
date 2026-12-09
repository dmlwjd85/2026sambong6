/**
 * 숙소 예약 (1~4호방).
 * 1·2호는 여학생만, 3·4호는 남학생만. 한 학생은 한 방만 잡을 수 있습니다.
 * 버스 자리처럼 봉을 내고 예약하며, 취소·이동 시 낸 봉만 돌려줍니다.
 */

export const LODGE_ROOM_COUNT = 4;
export const LODGE_ROOM_IDS = Object.freeze([1, 2, 3, 4]);
export const LODGE_ROOM_GENDER = Object.freeze({
    1: 'F',
    2: 'F',
    3: 'M',
    4: 'M',
});
export const LODGE_DEFAULT_CAPACITY = 6;
export const LODGE_CAPACITY_MIN = 1;
export const LODGE_CAPACITY_MAX = 20;
export const LODGE_DEFAULT_PRICE = 10;
export const LODGE_PRICE_MAX = 5000;
export const LODGE_HISTORY_LIMIT = 40;

function cleanId(raw) {
    const id = String(raw || '').trim().slice(0, 20);
    return id && id !== 'gm' && id !== 'gm_a' && id !== 'guest' ? id : '';
}

function clipInt(v, min, max, fallback) {
    const n = Math.floor(Number(v));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}

export function sanitizeLodgePrice(raw, fallback = LODGE_DEFAULT_PRICE) {
    return clipInt(raw, 0, LODGE_PRICE_MAX, fallback);
}

export function sanitizeLodgeCapacity(raw, fallback = LODGE_DEFAULT_CAPACITY) {
    return clipInt(raw, LODGE_CAPACITY_MIN, LODGE_CAPACITY_MAX, fallback);
}

export function sanitizeLodgePaid(raw) {
    return clipInt(raw, 0, LODGE_PRICE_MAX, 0);
}

export function lodgeRoomLabel(roomId) {
    const id = Math.floor(Number(roomId));
    if (!Number.isFinite(id) || id < 1 || id > LODGE_ROOM_COUNT) return '숙소';
    return `${id}호방`;
}

export function lodgeGenderLabel(gender) {
    if (gender === 'F') return '여학생';
    if (gender === 'M') return '남학생';
    return '미설정';
}

export function lodgeRoomGender(roomId) {
    const id = Math.floor(Number(roomId));
    return LODGE_ROOM_GENDER[id] || null;
}

export function normalizeLodgeGender(raw) {
    if (raw === 'F' || raw === 'M') return raw;
    return null;
}

function emptyOccupant(id, paid = 0) {
    return { id, paid: sanitizeLodgePaid(paid) };
}

function emptyRoom(id) {
    return {
        id,
        gender: LODGE_ROOM_GENDER[id],
        capacity: LODGE_DEFAULT_CAPACITY,
        price: LODGE_DEFAULT_PRICE,
        open: true,
        occupants: [],
    };
}

export function emptyLodgeState() {
    return {
        bookingOpen: true,
        rooms: LODGE_ROOM_IDS.map((id) => emptyRoom(id)),
        purchaseHistory: [],
    };
}

function sanitizeOccupant(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const id = cleanId(raw.id);
    if (!id) return null;
    return emptyOccupant(id, raw.paid);
}

function sanitizeRoom(raw, expectedId) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const id = expectedId;
    const capacity = sanitizeLodgeCapacity(src.capacity, LODGE_DEFAULT_CAPACITY);
    const seen = new Set();
    const occupants = [];
    (Array.isArray(src.occupants) ? src.occupants : []).forEach((row) => {
        const occ = sanitizeOccupant(row);
        if (!occ || seen.has(occ.id)) return;
        if (occupants.length >= capacity) return;
        seen.add(occ.id);
        occupants.push(occ);
    });
    return {
        id,
        gender: LODGE_ROOM_GENDER[id],
        capacity,
        price: sanitizeLodgePrice(src.price, LODGE_DEFAULT_PRICE),
        open: src.open !== false,
        occupants,
    };
}

function sanitizeHistoryEntry(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const roomId = Math.floor(Number(raw.roomId));
    if (!Number.isFinite(roomId) || roomId < 1 || roomId > LODGE_ROOM_COUNT) return null;
    const id = String(raw.id || '').trim().slice(0, 80);
    const studentId = cleanId(raw.studentId);
    const kind = String(raw.kind || 'book').slice(0, 20);
    const prevRoomId = Math.floor(Number(raw.prevRoomId));
    return {
        id,
        studentId,
        roomId,
        price: sanitizeLodgePaid(raw.price),
        kind: kind || 'book',
        at: Number.isFinite(Number(raw.at)) ? Number(raw.at) : 0,
        prevRoomId: Number.isFinite(prevRoomId) && prevRoomId >= 1 && prevRoomId <= LODGE_ROOM_COUNT
            ? prevRoomId
            : null,
    };
}

export function sanitizeLodgeHistory(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
        .map(sanitizeHistoryEntry)
        .filter(Boolean)
        .slice(-LODGE_HISTORY_LIMIT);
}

function dedupeOccupantsAcrossRooms(rooms) {
    const seen = new Set();
    rooms.forEach((room) => {
        room.occupants = room.occupants.filter((occ) => {
            if (!occ || seen.has(occ.id)) return false;
            seen.add(occ.id);
            return true;
        });
    });
}

export function sanitizeLodgeState(raw) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const prev = Array.isArray(src.rooms) ? src.rooms : [];
    const byId = new Map();
    prev.forEach((r, i) => {
        const expected = LODGE_ROOM_IDS[i] || Math.floor(Number(r && r.id));
        if (!LODGE_ROOM_IDS.includes(expected)) return;
        byId.set(expected, sanitizeRoom(r, expected));
    });
    const rooms = LODGE_ROOM_IDS.map((id) => byId.get(id) || emptyRoom(id));
    dedupeOccupantsAcrossRooms(rooms);
    return {
        bookingOpen: src.bookingOpen !== false,
        rooms,
        purchaseHistory: sanitizeLodgeHistory(src.purchaseHistory),
    };
}

function pushHistory(board, entry) {
    board.purchaseHistory = sanitizeLodgeHistory([...(board.purchaseHistory || []), entry]);
}

function historyHasId(board, actionId) {
    const id = String(actionId || '').trim();
    if (!id) return false;
    return (board.purchaseHistory || []).some((h) => h && h.id === id);
}

function roomById(board, roomId) {
    const id = Math.floor(Number(roomId));
    return board.rooms.find((r) => r && r.id === id) || null;
}

function occupancyOnBoard(board, studentId) {
    const id = cleanId(studentId);
    if (!id) return null;
    const rooms = board && Array.isArray(board.rooms) ? board.rooms : [];
    for (const room of rooms) {
        const occ = (room.occupants || []).find((o) => o && o.id === id);
        if (occ) return { room, occupant: occ };
    }
    return null;
}

export function findLodgeOccupancy(state, studentId) {
    return occupancyOnBoard(sanitizeLodgeState(state), studentId);
}

export function lodgeRoomOf(state, studentId) {
    const found = findLodgeOccupancy(state, studentId);
    return found ? found.room : null;
}

function removeOccupant(room, studentId) {
    const id = cleanId(studentId);
    const idx = room.occupants.findIndex((o) => o.id === id);
    if (idx < 0) return null;
    const [occ] = room.occupants.splice(idx, 1);
    return occ;
}

function alreadyResult(board, extra = {}) {
    return {
        ok: true,
        already: true,
        reason: 'already',
        state: board,
        charge: 0,
        refunds: [],
        vacatedRoomId: null,
        ...extra,
    };
}

/**
 * 학생이 방을 예약합니다.
 * 다른 방에 있으면 그 방을 비우고 낸 봉을 돌려받은 뒤 새 방 값을 냅니다.
 */
export function applyLodgeBook({
    state,
    roomId,
    studentId,
    gender,
    buyerBong,
    purchaseId = '',
} = {}) {
    const board = sanitizeLodgeState(state);
    const buyer = cleanId(studentId);
    if (!buyer) return { ok: false, reason: 'login', state: board };
    const g = normalizeLodgeGender(gender);
    if (!g) return { ok: false, reason: 'gender', state: board };
    const rid = Math.floor(Number(roomId));
    const room = roomById(board, rid);
    if (!room) return { ok: false, reason: 'missing', state: board };

    const pid = String(purchaseId || '').trim().slice(0, 80);
    if (pid && historyHasId(board, pid)) {
        return alreadyResult(board, {
            roomId: rid,
            purchaseId: pid,
            buyerBong: Math.floor(Number(buyerBong) || 0),
        });
    }

    if (!board.bookingOpen) return { ok: false, reason: 'closed', state: board };
    if (!room.open) return { ok: false, reason: 'roomClosed', state: board };
    if (room.gender !== g) {
        return {
            ok: false,
            reason: 'wrongGender',
            state: board,
            roomGender: room.gender,
            studentGender: g,
        };
    }

    const current = occupancyOnBoard(board, buyer);
    if (current && current.room.id === rid) {
        return { ok: false, reason: 'self', state: board, roomId: rid };
    }
    if (room.occupants.length >= room.capacity) {
        return { ok: false, reason: 'full', state: board, capacity: room.capacity };
    }

    const refunds = [];
    let vacatedRoomId = null;
    let vacateCredit = 0;
    if (current) {
        const paid = sanitizeLodgePaid(current.occupant.paid);
        removeOccupant(current.room, buyer);
        vacatedRoomId = current.room.id;
        vacateCredit = paid;
        if (paid > 0) {
            refunds.push({
                studentId: buyer,
                amount: paid,
                roomId: current.room.id,
                kind: 'vacate',
            });
        }
    }

    const price = sanitizeLodgePrice(room.price, LODGE_DEFAULT_PRICE);
    const wallet = Math.floor(Number(buyerBong) || 0);
    const nextBuyerBong = wallet + vacateCredit - price;
    if (nextBuyerBong < 0) {
        return {
            ok: false,
            reason: 'funds',
            state: sanitizeLodgeState(state),
            need: price,
            credit: vacateCredit,
            wallet,
        };
    }

    room.occupants.push(emptyOccupant(buyer, price));
    if (pid) {
        pushHistory(board, {
            id: pid,
            studentId: buyer,
            roomId: rid,
            price,
            kind: 'book',
            at: Date.now(),
            prevRoomId: vacatedRoomId,
        });
    }

    return {
        ok: true,
        already: false,
        state: board,
        buyerBong: nextBuyerBong,
        charge: price,
        refunds,
        roomId: rid,
        vacatedRoomId,
        purchaseId: pid,
    };
}

/** 학생이 자기 예약을 취소하고 낸 봉을 돌려받습니다. */
export function applyLodgeCancel({
    state,
    studentId,
    refundId = '',
} = {}) {
    const board = sanitizeLodgeState(state);
    const id = cleanId(studentId);
    if (!id) return { ok: false, reason: 'login', state: board, refunds: [] };
    const rid = String(refundId || '').trim().slice(0, 80);
    if (rid && historyHasId(board, rid)) {
        return alreadyResult(board, { refunds: [], refundId: rid });
    }
    const found = occupancyOnBoard(board, id);
    if (!found) return { ok: false, reason: 'missing', state: board, refunds: [] };
    const paid = sanitizeLodgePaid(found.occupant.paid);
    removeOccupant(found.room, id);
    const refunds = paid > 0
        ? [{ studentId: id, amount: paid, roomId: found.room.id, kind: 'cancel' }]
        : [];
    if (rid) {
        pushHistory(board, {
            id: rid,
            studentId: id,
            roomId: found.room.id,
            price: paid,
            kind: 'cancel',
            at: Date.now(),
        });
    }
    return {
        ok: true,
        already: false,
        state: board,
        refunds,
        paid,
        roomId: found.room.id,
        refundId: rid,
    };
}

/**
 * 마스터가 학생을 방에 넣거나, selectedId가 비면 그 방에서 한 명을 지정해 빼지 않고
 * 방 설정만 맞춥니다. 학생을 빼려면 applyLodgeAdminRemove 를 씁니다.
 */
export function applyLodgeAdminAssign({
    state,
    roomId,
    selectedId = null,
    gender = null,
    actionId = '',
} = {}) {
    const board = sanitizeLodgeState(state);
    const room = roomById(board, Math.floor(Number(roomId)));
    if (!room) return { ok: false, reason: 'missing', state: board, refunds: [] };
    const aid = String(actionId || '').trim().slice(0, 80);
    if (aid && historyHasId(board, aid)) {
        return alreadyResult(board, {
            refunds: [],
            roomId: room.id,
            actionId: aid,
            selectedId: cleanId(selectedId) || null,
            kind: 'already',
        });
    }
    const selected = cleanId(selectedId) || null;
    if (!selected) {
        return { ok: false, reason: 'missingStudent', state: board, refunds: [] };
    }
    const g = normalizeLodgeGender(gender);
    if (!g) return { ok: false, reason: 'gender', state: board, refunds: [] };
    if (room.gender !== g) {
        return {
            ok: false,
            reason: 'wrongGender',
            state: board,
            refunds: [],
            roomGender: room.gender,
            studentGender: g,
        };
    }
    const current = occupancyOnBoard(board, selected);
    if (current && current.room.id === room.id) {
        return {
            ok: true,
            already: false,
            state: board,
            refunds: [],
            roomId: room.id,
            selectedId: selected,
            kind: 'keep',
            movedFromRoomId: null,
            actionId: aid,
        };
    }
    if (room.occupants.length >= room.capacity) {
        return { ok: false, reason: 'full', state: board, refunds: [], capacity: room.capacity };
    }
    const refunds = [];
    let movedFromRoomId = null;
    let carry = 0;
    if (current) {
        carry = sanitizeLodgePaid(current.occupant.paid);
        removeOccupant(current.room, selected);
        movedFromRoomId = current.room.id;
    }
    room.occupants.push(emptyOccupant(selected, carry));
    if (aid) {
        pushHistory(board, {
            id: aid,
            studentId: selected,
            roomId: room.id,
            price: carry,
            kind: movedFromRoomId ? 'move' : 'admin',
            at: Date.now(),
            prevRoomId: movedFromRoomId,
        });
    }
    return {
        ok: true,
        already: false,
        state: board,
        refunds,
        roomId: room.id,
        selectedId: selected,
        kind: movedFromRoomId ? 'move' : 'assign',
        movedFromRoomId,
        paid: carry,
        actionId: aid,
    };
}

/** 마스터가 방에서 학생을 빼고 낸 봉을 돌려줍니다. */
export function applyLodgeAdminRemove({
    state,
    roomId,
    studentId,
    actionId = '',
} = {}) {
    const board = sanitizeLodgeState(state);
    const room = roomById(board, Math.floor(Number(roomId)));
    if (!room) return { ok: false, reason: 'missing', state: board, refunds: [] };
    const id = cleanId(studentId);
    if (!id) return { ok: false, reason: 'missingStudent', state: board, refunds: [] };
    const aid = String(actionId || '').trim().slice(0, 80);
    if (aid && historyHasId(board, aid)) {
        return alreadyResult(board, { refunds: [], roomId: room.id, actionId: aid, kind: 'already' });
    }
    const occ = removeOccupant(room, id);
    if (!occ) return { ok: false, reason: 'missing', state: board, refunds: [] };
    const paid = sanitizeLodgePaid(occ.paid);
    const refunds = paid > 0
        ? [{ studentId: id, amount: paid, roomId: room.id, kind: 'remove' }]
        : [];
    if (aid) {
        pushHistory(board, {
            id: aid,
            studentId: id,
            roomId: room.id,
            price: paid,
            kind: 'remove',
            at: Date.now(),
        });
    }
    return {
        ok: true,
        already: false,
        state: board,
        refunds,
        paid,
        roomId: room.id,
        studentId: id,
        kind: 'remove',
        actionId: aid,
    };
}

function refundRoomOccupants(room, kind) {
    const refunds = [];
    room.occupants.forEach((occ) => {
        const paid = sanitizeLodgePaid(occ.paid);
        if (paid > 0) {
            refunds.push({
                studentId: occ.id,
                amount: paid,
                roomId: room.id,
                kind,
            });
        }
    });
    room.occupants = [];
    return refunds;
}

/**
 * 마스터가 예약 열림·방별 정원·가격·열림을 맞춥니다.
 * 정원이 줄어 넘치면 뒤쪽 학생부터 빼고 낸 봉을 돌려줍니다.
 * 방을 닫으면 그 방 학생을 모두 빼고 환불합니다.
 */
export function applyLodgeSettings({
    state,
    bookingOpen,
    rooms = [],
    batchId = '',
} = {}) {
    const board = sanitizeLodgeState(state);
    if (bookingOpen != null) board.bookingOpen = bookingOpen !== false;
    const refunds = [];
    const bid = String(batchId || '').trim().slice(0, 60);
    (Array.isArray(rooms) ? rooms : []).forEach((u) => {
        const room = roomById(board, u && u.id);
        if (!room) return;
        if (u.price != null) room.price = sanitizeLodgePrice(u.price, room.price);
        if (u.capacity != null) room.capacity = sanitizeLodgeCapacity(u.capacity, room.capacity);
        const becomeClosed = u.open === false;
        if (becomeClosed && room.occupants.length) {
            refunds.push(...refundRoomOccupants(room, 'release'));
        }
        if (u.open != null) room.open = u.open !== false;
        while (room.occupants.length > room.capacity) {
            const occ = room.occupants.pop();
            const paid = sanitizeLodgePaid(occ && occ.paid);
            if (occ && paid > 0) {
                refunds.push({
                    studentId: occ.id,
                    amount: paid,
                    roomId: room.id,
                    kind: 'overflow',
                });
            }
        }
    });
    if (bid) {
        pushHistory(board, {
            id: bid,
            studentId: '',
            roomId: 1,
            price: 0,
            kind: 'settings',
            at: Date.now(),
        });
    }
    return {
        ok: true,
        state: sanitizeLodgeState(board),
        refunds,
    };
}

/**
 * 다음 여행을 위한 초기화.
 * 예약·이력을 지우고, 낸 봉은 돌려주지 않습니다.
 * 정원·가격·열림만 남깁니다.
 */
export function resetLodgeForNextTrip(state) {
    const prev = sanitizeLodgeState(state);
    const next = emptyLodgeState();
    next.bookingOpen = prev.bookingOpen;
    next.rooms.forEach((room, i) => {
        const src = prev.rooms[i];
        room.capacity = src ? src.capacity : LODGE_DEFAULT_CAPACITY;
        room.price = src ? src.price : LODGE_DEFAULT_PRICE;
        room.open = src ? src.open : true;
        room.occupants = [];
    });
    next.purchaseHistory = [];
    return next;
}

export function applyLodgeWalletChanges({
    buyerId,
    buyerBong,
    charge,
    refunds,
    otherBongs = {},
} = {}) {
    const next = {};
    const buyer = cleanId(buyerId);
    if (buyer) {
        next[buyer] = Math.floor(Number(buyerBong) || 0) - Math.max(0, Math.floor(Number(charge) || 0));
    }
    (Array.isArray(refunds) ? refunds : []).forEach((row) => {
        const id = cleanId(row && row.studentId);
        const amt = Math.max(0, Math.floor(Number(row && row.amount) || 0));
        if (!id || amt <= 0) return;
        if (next[id] == null) {
            next[id] = Math.floor(Number(otherBongs[id]) || 0);
        }
        next[id] += amt;
    });
    Object.keys(next).forEach((id) => {
        next[id] = Math.floor(Number(next[id]) || 0);
    });
    return next;
}

export function lodgeSummary(state) {
    const board = sanitizeLodgeState(state);
    const girls = board.rooms.filter((r) => r.gender === 'F');
    const boys = board.rooms.filter((r) => r.gender === 'M');
    const count = (rooms) => rooms.reduce((n, r) => n + r.occupants.length, 0);
    const cap = (rooms) => rooms.reduce((n, r) => n + (r.open ? r.capacity : 0), 0);
    return {
        bookingOpen: board.bookingOpen,
        total: count(board.rooms),
        capacity: cap(board.rooms),
        girls: count(girls),
        girlsCapacity: cap(girls),
        boys: count(boys),
        boysCapacity: cap(boys),
        closedRooms: board.rooms.filter((r) => !r.open).length,
    };
}

export function lodgeBookBlockReason(room, { gender, bookingOpen, studentId } = {}) {
    if (!room) return 'missing';
    if (bookingOpen === false) return 'closed';
    if (!room.open) return 'roomClosed';
    const g = normalizeLodgeGender(gender);
    if (!g) return 'gender';
    if (room.gender !== g) return 'wrongGender';
    if (studentId && room.occupants.some((o) => o.id === cleanId(studentId))) return 'self';
    if (room.occupants.length >= room.capacity) return 'full';
    return null;
}
