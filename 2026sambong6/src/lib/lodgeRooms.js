/**
 * 숙소 예약 (1~4호방, 호실당 자리 1~5).
 * 1·2호는 여학생만, 3·4호는 남학생만. 한 학생은 자리 하나만 잡을 수 있습니다.
 * 버스 자리처럼 빈 자리를 골라 봉을 내고 사며, 취소·이동 시 낸 봉만 돌려줍니다.
 * 예전 방 단위 예약(occupants)은 빈 자리에 옮겨 심고, 넘치면 같은 성별 다른 방·held에 둡니다.
 */

export const LODGE_ROOM_COUNT = 4;
export const LODGE_ROOM_IDS = Object.freeze([1, 2, 3, 4]);
export const LODGE_SPACES_PER_ROOM = 5;
export const LODGE_SPACE_IDS = Object.freeze([1, 2, 3, 4, 5]);
export const LODGE_ROOM_GENDER = Object.freeze({
    1: 'F',
    2: 'F',
    3: 'M',
    4: 'M',
});
export const LODGE_DEFAULT_PRICE = 10;
export const LODGE_PRICE_MAX = 5000;
export const LODGE_HISTORY_LIMIT = 40;
export const LODGE_HELD_LIMIT = 20;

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

export function sanitizeLodgePaid(raw) {
    return clipInt(raw, 0, LODGE_PRICE_MAX, 0);
}

export function lodgeRoomLabel(roomId) {
    const id = Math.floor(Number(roomId));
    if (!Number.isFinite(id) || id < 1 || id > LODGE_ROOM_COUNT) return '숙소';
    return `${id}호방`;
}

export function lodgeSpaceLabel(roomId, spaceId) {
    const sid = Math.floor(Number(spaceId));
    const spacePart = Number.isFinite(sid) && sid >= 1 && sid <= LODGE_SPACES_PER_ROOM
        ? ` ${sid}번`
        : '';
    return `${lodgeRoomLabel(roomId)}${spacePart}`;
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

function emptySpace(id) {
    return { id, owner: null, paid: 0 };
}

function emptySpaces() {
    return LODGE_SPACE_IDS.map((id) => emptySpace(id));
}

function emptyRoom(id) {
    return {
        id,
        gender: LODGE_ROOM_GENDER[id],
        price: LODGE_DEFAULT_PRICE,
        open: true,
        spaces: emptySpaces(),
    };
}

export function emptyLodgeState() {
    return {
        bookingOpen: true,
        rooms: LODGE_ROOM_IDS.map((id) => emptyRoom(id)),
        held: [],
        purchaseHistory: [],
    };
}

function sanitizeOccupant(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const id = cleanId(raw.id || raw.owner);
    if (!id) return null;
    return { id, paid: sanitizeLodgePaid(raw.paid) };
}

function sanitizeSpace(raw, expectedId) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    // owner만 학생 번호로 봅니다. id는 자리 번호라서 비어 있는 칸의 주인으로 쓰면 안 됩니다.
    const owner = cleanId(src.owner);
    return {
        id: expectedId,
        owner: owner || null,
        paid: owner ? sanitizeLodgePaid(src.paid) : 0,
    };
}

function sanitizeHeldRow(raw) {
    const occ = sanitizeOccupant(raw);
    if (!occ) return null;
    const roomId = Math.floor(Number(raw && raw.roomId));
    return {
        id: occ.id,
        paid: occ.paid,
        roomId: Number.isFinite(roomId) && roomId >= 1 && roomId <= LODGE_ROOM_COUNT
            ? roomId
            : 1,
    };
}

function firstEmptySpace(room) {
    return (room && Array.isArray(room.spaces) ? room.spaces : []).find((s) => s && !s.owner) || null;
}

function spaceById(room, spaceId) {
    const id = Math.floor(Number(spaceId));
    if (!Number.isFinite(id)) return null;
    return (room && Array.isArray(room.spaces) ? room.spaces : []).find((s) => s && s.id === id) || null;
}

function occupiedCount(room) {
    return (room && Array.isArray(room.spaces) ? room.spaces : []).reduce((n, s) => n + (s && s.owner ? 1 : 0), 0);
}

export function lodgeOccupiedCount(room) {
    return occupiedCount(room);
}

function placeOnSpace(space, studentId, paid) {
    const id = cleanId(studentId);
    space.owner = id || null;
    space.paid = id ? sanitizeLodgePaid(paid) : 0;
}

function clearSpace(space) {
    if (!space) return null;
    const owner = cleanId(space.owner);
    if (!owner) {
        space.owner = null;
        space.paid = 0;
        return null;
    }
    const occ = { id: owner, paid: sanitizeLodgePaid(space.paid) };
    space.owner = null;
    space.paid = 0;
    return occ;
}

function sanitizeRoom(raw, expectedId) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const spaces = emptySpaces();
    if (Array.isArray(src.spaces) && src.spaces.length) {
        LODGE_SPACE_IDS.forEach((sid, i) => {
            const byId = src.spaces.find((s) => Math.floor(Number(s && s.id)) === sid);
            spaces[i] = sanitizeSpace(byId || src.spaces[i], sid);
        });
    }
    const leftover = [];
    (Array.isArray(src.occupants) ? src.occupants : []).forEach((row) => {
        const occ = sanitizeOccupant(row);
        if (occ) leftover.push(occ);
    });
    return {
        id: expectedId,
        gender: LODGE_ROOM_GENDER[expectedId],
        price: sanitizeLodgePrice(src.price, LODGE_DEFAULT_PRICE),
        open: src.open !== false,
        spaces,
        leftover,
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
    const spaceId = Math.floor(Number(raw.spaceId));
    const prevSpaceId = Math.floor(Number(raw.prevSpaceId));
    return {
        id,
        studentId,
        roomId,
        spaceId: Number.isFinite(spaceId) && spaceId >= 1 && spaceId <= LODGE_SPACES_PER_ROOM
            ? spaceId
            : null,
        price: sanitizeLodgePaid(raw.price),
        kind: kind || 'book',
        at: Number.isFinite(Number(raw.at)) ? Number(raw.at) : 0,
        prevRoomId: Number.isFinite(prevRoomId) && prevRoomId >= 1 && prevRoomId <= LODGE_ROOM_COUNT
            ? prevRoomId
            : null,
        prevSpaceId: Number.isFinite(prevSpaceId) && prevSpaceId >= 1 && prevSpaceId <= LODGE_SPACES_PER_ROOM
            ? prevSpaceId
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

function placeOccupantIntoRooms(rooms, occ, seen) {
    if (!occ || !occ.id || seen.has(occ.id)) return true;
    const preferId = Math.floor(Number(occ.roomId));
    const prefer = rooms.find((r) => r.id === preferId) || null;
    // 닫힌 방에는 자동으로 넣지 않습니다. 선생님이 직접 넣을 때만 닫힌 방을 씁니다.
    let slot = prefer && prefer.open !== false ? firstEmptySpace(prefer) : null;
    if (!slot) {
        const gender = (prefer && prefer.gender) || LODGE_ROOM_GENDER[preferId] || null;
        const alt = rooms.find((r) => r.open !== false && (!gender || r.gender === gender) && firstEmptySpace(r));
        slot = alt ? firstEmptySpace(alt) : null;
    }
    if (!slot) return false;
    placeOnSpace(slot, occ.id, occ.paid);
    seen.add(occ.id);
    return true;
}

/**
 * 예전 occupants 배열·넘친 예약을 빈 자리에 심습니다.
 * 같은 방이 가득이면 같은 성별 다른 방, 그래도 남으면 held에 두어 봉을 잃지 않게 합니다.
 */
function migrateOccupantsIntoSpaces(rooms, extraHeld) {
    const seen = new Set();
    rooms.forEach((room) => {
        (room.spaces || []).forEach((space) => {
            if (!space || !space.owner) return;
            if (seen.has(space.owner)) {
                clearSpace(space);
                return;
            }
            seen.add(space.owner);
        });
    });
    const queue = [];
    rooms.forEach((room) => {
        (room.leftover || []).forEach((occ) => {
            if (!occ || !occ.id || seen.has(occ.id)) return;
            queue.push({ id: occ.id, paid: occ.paid, roomId: room.id });
        });
        delete room.leftover;
    });
    (Array.isArray(extraHeld) ? extraHeld : []).forEach((row) => {
        const held = sanitizeHeldRow(row);
        if (!held || seen.has(held.id)) return;
        queue.push(held);
    });
    const held = [];
    queue.forEach((occ) => {
        if (!placeOccupantIntoRooms(rooms, occ, seen)) {
            if (held.length < LODGE_HELD_LIMIT && !held.some((h) => h.id === occ.id)) {
                held.push({
                    id: occ.id,
                    paid: sanitizeLodgePaid(occ.paid),
                    roomId: Math.floor(Number(occ.roomId)) || 1,
                });
                seen.add(occ.id);
            }
        }
    });
    return held;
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
    const held = migrateOccupantsIntoSpaces(rooms, src.held);
    return {
        bookingOpen: src.bookingOpen !== false,
        rooms,
        held,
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
        const space = (room.spaces || []).find((s) => s && s.owner === id);
        if (space) {
            return {
                room,
                space,
                occupant: { id, paid: sanitizeLodgePaid(space.paid) },
                held: false,
            };
        }
    }
    const held = (board && Array.isArray(board.held) ? board.held : [])
        .find((h) => h && h.id === id);
    if (held) {
        return {
            room: roomById(board, held.roomId) || { id: held.roomId, gender: LODGE_ROOM_GENDER[held.roomId] },
            space: null,
            occupant: { id, paid: sanitizeLodgePaid(held.paid) },
            held: true,
        };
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

export function lodgeSpaceOf(state, studentId) {
    const found = findLodgeOccupancy(state, studentId);
    return found ? found.space : null;
}

function removeOccupant(board, studentId) {
    const id = cleanId(studentId);
    const found = occupancyOnBoard(board, id);
    if (!found) return null;
    if (found.held) {
        board.held = (board.held || []).filter((h) => h && h.id !== id);
        return found.occupant;
    }
    return clearSpace(found.space);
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
        vacatedSpaceId: null,
        ...extra,
    };
}

/**
 * 학생이 방의 특정 자리를 예약합니다.
 * 다른 자리에 있으면 그 자리를 비우고 낸 봉을 돌려받은 뒤 새 자리 값을 냅니다.
 */
export function applyLodgeBook({
    state,
    roomId,
    spaceId,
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
    const sid = Math.floor(Number(spaceId));
    const space = spaceById(room, sid);
    if (!space) return { ok: false, reason: 'missingSpace', state: board, roomId: rid };

    const pid = String(purchaseId || '').trim().slice(0, 80);
    if (pid && historyHasId(board, pid)) {
        return alreadyResult(board, {
            roomId: rid,
            spaceId: sid,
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
    if (current && !current.held && current.room.id === rid && current.space && current.space.id === sid) {
        return { ok: false, reason: 'self', state: board, roomId: rid, spaceId: sid };
    }
    if (space.owner && space.owner !== buyer) {
        return { ok: false, reason: 'taken', state: board, roomId: rid, spaceId: sid };
    }

    const refunds = [];
    let vacatedRoomId = null;
    let vacatedSpaceId = null;
    let vacateCredit = 0;
    if (current) {
        const paid = sanitizeLodgePaid(current.occupant.paid);
        removeOccupant(board, buyer);
        vacatedRoomId = current.room && current.room.id != null ? current.room.id : null;
        vacatedSpaceId = current.space ? current.space.id : null;
        vacateCredit = paid;
        if (paid > 0) {
            refunds.push({
                studentId: buyer,
                amount: paid,
                roomId: vacatedRoomId,
                spaceId: vacatedSpaceId,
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

    placeOnSpace(space, buyer, price);
    if (pid) {
        pushHistory(board, {
            id: pid,
            studentId: buyer,
            roomId: rid,
            spaceId: sid,
            price,
            kind: 'book',
            at: Date.now(),
            prevRoomId: vacatedRoomId,
            prevSpaceId: vacatedSpaceId,
        });
    }

    return {
        ok: true,
        already: false,
        state: sanitizeLodgeState(board),
        buyerBong: nextBuyerBong,
        charge: price,
        refunds,
        roomId: rid,
        spaceId: sid,
        vacatedRoomId,
        vacatedSpaceId,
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
    const roomId = found.room && found.room.id != null ? found.room.id : null;
    const spaceId = found.space ? found.space.id : null;
    removeOccupant(board, id);
    const refunds = paid > 0
        ? [{ studentId: id, amount: paid, roomId, spaceId, kind: 'cancel' }]
        : [];
    if (rid) {
        pushHistory(board, {
            id: rid,
            studentId: id,
            roomId: roomId || 1,
            spaceId,
            price: paid,
            kind: 'cancel',
            at: Date.now(),
        });
    }
    return {
        ok: true,
        already: false,
        state: sanitizeLodgeState(board),
        refunds,
        paid,
        roomId,
        spaceId,
        refundId: rid,
    };
}

/**
 * 마스터가 학생을 특정 자리에 넣습니다.
 * 그 자리에 다른 학생이 있고 넣을 학생도 자리가 있으면 둘을 바꿉니다.
 */
export function applyLodgeAdminAssign({
    state,
    roomId,
    spaceId,
    selectedId = null,
    gender = null,
    actionId = '',
} = {}) {
    const board = sanitizeLodgeState(state);
    const room = roomById(board, Math.floor(Number(roomId)));
    if (!room) return { ok: false, reason: 'missing', state: board, refunds: [] };
    const sid = Math.floor(Number(spaceId));
    let space = spaceById(room, sid);
    if (!space) {
        space = firstEmptySpace(room);
    }
    if (!space) {
        return { ok: false, reason: 'taken', state: board, refunds: [], roomId: room.id };
    }
    const aid = String(actionId || '').trim().slice(0, 80);
    if (aid && historyHasId(board, aid)) {
        return alreadyResult(board, {
            refunds: [],
            roomId: room.id,
            spaceId: space.id,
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
    if (current && !current.held && current.room.id === room.id && current.space && current.space.id === space.id) {
        return {
            ok: true,
            already: false,
            state: board,
            refunds: [],
            roomId: room.id,
            spaceId: space.id,
            selectedId: selected,
            kind: 'keep',
            movedFromRoomId: null,
            movedFromSpaceId: null,
            actionId: aid,
        };
    }
    const occupantId = cleanId(space.owner);
    if (occupantId && occupantId !== selected) {
        if (current && !current.held && current.space) {
            const aPaid = sanitizeLodgePaid(current.space.paid);
            const bPaid = sanitizeLodgePaid(space.paid);
            placeOnSpace(current.space, occupantId, bPaid);
            placeOnSpace(space, selected, aPaid);
            if (aid) {
                pushHistory(board, {
                    id: aid,
                    studentId: selected,
                    roomId: room.id,
                    spaceId: space.id,
                    price: aPaid,
                    kind: 'swap',
                    at: Date.now(),
                    prevRoomId: current.room.id,
                    prevSpaceId: current.space.id,
                });
            }
            return {
                ok: true,
                already: false,
                state: sanitizeLodgeState(board),
                refunds: [],
                roomId: room.id,
                spaceId: space.id,
                selectedId: selected,
                kind: 'swap',
                movedFromRoomId: current.room.id,
                movedFromSpaceId: current.space.id,
                paid: aPaid,
                actionId: aid,
            };
        }
        return {
            ok: false,
            reason: 'taken',
            state: board,
            refunds: [],
            roomId: room.id,
            spaceId: space.id,
        };
    }

    const refunds = [];
    let movedFromRoomId = null;
    let movedFromSpaceId = null;
    let carry = 0;
    if (current) {
        carry = sanitizeLodgePaid(current.occupant.paid);
        removeOccupant(board, selected);
        movedFromRoomId = current.room && current.room.id != null ? current.room.id : null;
        movedFromSpaceId = current.space ? current.space.id : null;
    }
    placeOnSpace(space, selected, carry);
    if (aid) {
        pushHistory(board, {
            id: aid,
            studentId: selected,
            roomId: room.id,
            spaceId: space.id,
            price: carry,
            kind: movedFromRoomId ? 'move' : 'admin',
            at: Date.now(),
            prevRoomId: movedFromRoomId,
            prevSpaceId: movedFromSpaceId,
        });
    }
    return {
        ok: true,
        already: false,
        state: sanitizeLodgeState(board),
        refunds,
        roomId: room.id,
        spaceId: space.id,
        selectedId: selected,
        kind: movedFromRoomId ? 'move' : 'assign',
        movedFromRoomId,
        movedFromSpaceId,
        paid: carry,
        actionId: aid,
    };
}

/** 마스터가 자리에서 학생을 빼고 낸 봉을 돌려줍니다. */
export function applyLodgeAdminRemove({
    state,
    roomId,
    spaceId,
    studentId,
    actionId = '',
} = {}) {
    const board = sanitizeLodgeState(state);
    const room = roomById(board, Math.floor(Number(roomId)));
    if (!room) return { ok: false, reason: 'missing', state: board, refunds: [] };
    let id = cleanId(studentId);
    const sid = Math.floor(Number(spaceId));
    const space = spaceById(room, sid);
    if (!id && space && space.owner) id = space.owner;
    if (!id) return { ok: false, reason: 'missingStudent', state: board, refunds: [] };
    const aid = String(actionId || '').trim().slice(0, 80);
    if (aid && historyHasId(board, aid)) {
        return alreadyResult(board, { refunds: [], roomId: room.id, spaceId: space ? space.id : null, actionId: aid, kind: 'already' });
    }
    const found = occupancyOnBoard(board, id);
    if (!found) return { ok: false, reason: 'missing', state: board, refunds: [] };
    if (!found.held && found.room.id !== room.id) {
        return { ok: false, reason: 'missing', state: board, refunds: [] };
    }
    if (space && space.owner && space.owner !== id) {
        return { ok: false, reason: 'missing', state: board, refunds: [] };
    }
    const occ = removeOccupant(board, id);
    if (!occ) return { ok: false, reason: 'missing', state: board, refunds: [] };
    const paid = sanitizeLodgePaid(occ.paid);
    const refunds = paid > 0
        ? [{ studentId: id, amount: paid, roomId: room.id, spaceId: found.space ? found.space.id : sid || null, kind: 'remove' }]
        : [];
    if (aid) {
        pushHistory(board, {
            id: aid,
            studentId: id,
            roomId: room.id,
            spaceId: found.space ? found.space.id : sid || null,
            price: paid,
            kind: 'remove',
            at: Date.now(),
        });
    }
    return {
        ok: true,
        already: false,
        state: sanitizeLodgeState(board),
        refunds,
        paid,
        roomId: room.id,
        spaceId: found.space ? found.space.id : sid || null,
        studentId: id,
        kind: 'remove',
        actionId: aid,
    };
}

function refundRoomSpaces(room, kind) {
    const refunds = [];
    (room.spaces || []).forEach((space) => {
        if (!space || !space.owner) return;
        const paid = sanitizeLodgePaid(space.paid);
        if (paid > 0) {
            refunds.push({
                studentId: space.owner,
                amount: paid,
                roomId: room.id,
                spaceId: space.id,
                kind,
            });
        }
        clearSpace(space);
    });
    return refunds;
}

function refundHeldForRoom(board, roomId, kind) {
    const refunds = [];
    const keep = [];
    (board.held || []).forEach((row) => {
        if (!row || Math.floor(Number(row.roomId)) !== roomId) {
            if (row) keep.push(row);
            return;
        }
        const paid = sanitizeLodgePaid(row.paid);
        if (paid > 0) {
            refunds.push({
                studentId: row.id,
                amount: paid,
                roomId,
                spaceId: null,
                kind,
            });
        }
    });
    board.held = keep;
    return refunds;
}

/**
 * 마스터가 예약 열림·방별 가격·열림을 맞춥니다.
 * 방을 닫으면 그 방 자리·held 학생을 모두 빼고 환불합니다.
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
        const becomeClosed = u.open === false;
        if (becomeClosed && (occupiedCount(room) || (board.held || []).some((h) => h && h.roomId === room.id))) {
            refunds.push(...refundRoomSpaces(room, 'release'));
            refunds.push(...refundHeldForRoom(board, room.id, 'release'));
        }
        if (u.open != null) room.open = u.open !== false;
    });
    if (bid) {
        pushHistory(board, {
            id: bid,
            studentId: '',
            roomId: 1,
            spaceId: null,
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
 * 가격·열림만 남깁니다.
 */
export function resetLodgeForNextTrip(state) {
    const prev = sanitizeLodgeState(state);
    const next = emptyLodgeState();
    next.bookingOpen = prev.bookingOpen;
    next.rooms.forEach((room, i) => {
        const src = prev.rooms[i];
        room.price = src ? src.price : LODGE_DEFAULT_PRICE;
        room.open = src ? src.open : true;
        room.spaces = emptySpaces();
    });
    next.held = [];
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
    const count = (rooms) => rooms.reduce((n, r) => n + occupiedCount(r), 0);
    const cap = (rooms) => rooms.reduce((n, r) => n + (r.open ? LODGE_SPACES_PER_ROOM : 0), 0);
    const held = Array.isArray(board.held) ? board.held.length : 0;
    return {
        bookingOpen: board.bookingOpen,
        total: count(board.rooms) + held,
        capacity: cap(board.rooms),
        girls: count(girls),
        girlsCapacity: cap(girls),
        boys: count(boys),
        boysCapacity: cap(boys),
        held,
        closedRooms: board.rooms.filter((r) => !r.open).length,
    };
}

export function lodgeBookBlockReason(room, { gender, bookingOpen, studentId, space } = {}) {
    if (!room) return 'missing';
    if (bookingOpen === false) return 'closed';
    if (!room.open) return 'roomClosed';
    const g = normalizeLodgeGender(gender);
    if (!g) return 'gender';
    if (room.gender !== g) return 'wrongGender';
    const sid = cleanId(studentId);
    if (space) {
        if (sid && space.owner === sid) return 'self';
        if (space.owner) return 'taken';
        return null;
    }
    if (occupiedCount(room) >= LODGE_SPACES_PER_ROOM) return 'full';
    return null;
}
