/**
 * 45인승 버스 자리 뽑기·구입.
 * 앞쪽은 2+통로+2, 맨 뒷줄은 5칸입니다. 부동산 자리표와 같이 활성·비활성·고정·랜덤 배치를 둡니다.
 * 자리마다 기본 가격을 두고, 더 높은 가격을 내면 그 자리의 구매자만 바뀌며 이전 구매자는 낸 봉만 돌려받습니다.
 * 한 학생은 빈 자리를 여러 개 살 수 있습니다. 이미 가진 자리는 새 구입으로 비우지 않습니다.
 * 문서 모양은 자리마다 owner 한 명입니다. 예전 1자리 데이터도 그대로 읽습니다.
 */

export const BUS_SEAT_COUNT = 45;
export const BUS_ROWS = 11;
export const BUS_COLS = 5;
export const BUS_SEAT_DEFAULT_PRICE = 10;
export const BUS_SEAT_PRICE_MAX = 5000;
export const BUS_PURCHASE_HISTORY_LIMIT = 40;

function cleanId(raw) {
    const id = String(raw || '').trim().slice(0, 20);
    return id && id !== 'gm' && id !== 'gm_a' && id !== 'guest' ? id : '';
}

function clipInt(v, min, max, fallback) {
    const n = Math.floor(Number(v));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}

export function sanitizeBusSeatPrice(raw, fallback = BUS_SEAT_DEFAULT_PRICE) {
    return clipInt(raw, 0, BUS_SEAT_PRICE_MAX, fallback);
}

export function sanitizeBusPaid(raw) {
    return clipInt(raw, 0, BUS_SEAT_PRICE_MAX, 0);
}

function emptySeat(id) {
    return {
        id,
        assignee: null,
        hidden: false,
        locked: false,
        price: BUS_SEAT_DEFAULT_PRICE,
        owner: null,
        paid: 0,
    };
}

export function emptyBusState() {
    return {
        seats: Array.from({ length: BUS_SEAT_COUNT }, (_, i) => emptySeat(i)),
        purchaseHistory: [],
    };
}

export function isBusSeatDisabled(seat) {
    if (!seat) return true;
    return seat.hidden === true;
}

/**
 * 45인승 배치: 1~10열은 창측2 + 통로 + 창측2, 11열(맨 뒤)은 5칸.
 * 칸 순서 왼쪽(창) → 오른쪽(문). 번호는 앞에서부터 1~45.
 */
export function busLayoutCells() {
    const cells = [];
    let n = 0;
    for (let row = 0; row < BUS_ROWS; row += 1) {
        const last = row === BUS_ROWS - 1;
        for (let col = 0; col < BUS_COLS; col += 1) {
            if (!last && col === 2) {
                cells.push({ kind: 'aisle', row, col });
            } else {
                cells.push({ kind: 'seat', row, col, id: n, no: n + 1 });
                n += 1;
            }
        }
    }
    return cells;
}

/**
 * 가로 버스 칸 위치. 세로 앞은 왼쪽, 세로 왼쪽(운전석·창)은 아래로 90도 돌린 값입니다.
 */
export function busWideGridArea(cell) {
    const row = Math.floor(Number(cell && cell.row));
    const col = Math.floor(Number(cell && cell.col));
    return {
        column: row + 1,
        row: BUS_COLS - col,
    };
}

export function sanitizeBusSeat(raw, fallbackId) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const id = Number.isFinite(Number(src.id)) ? Math.floor(Number(src.id)) : fallbackId;
    if (!Number.isFinite(id) || id < 0 || id >= BUS_SEAT_COUNT) return emptySeat(fallbackId);
    const hidden = src.hidden === true;
    // 비활성이어도 owner·paid는 남겨 환불이 빠지지 않게 합니다.
    const owner = cleanId(src.owner) || null;
    const paid = owner ? sanitizeBusPaid(src.paid) : 0;
    return {
        id,
        assignee: hidden ? null : (cleanId(src.assignee) || owner || null),
        hidden,
        locked: hidden ? true : src.locked === true,
        price: sanitizeBusSeatPrice(src.price, BUS_SEAT_DEFAULT_PRICE),
        owner,
        paid,
    };
}

function sanitizeHistoryEntry(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const seatId = Math.floor(Number(raw.seatId));
    if (!Number.isFinite(seatId) || seatId < 0 || seatId >= BUS_SEAT_COUNT) return null;
    const id = String(raw.id || '').trim().slice(0, 80);
    const studentId = cleanId(raw.studentId);
    const kind = String(raw.kind || 'buy').slice(0, 20);
    return {
        id,
        studentId,
        seatId,
        price: sanitizeBusPaid(raw.price),
        prevOwner: cleanId(raw.prevOwner) || null,
        kind: kind || 'buy',
        at: Number.isFinite(Number(raw.at)) ? Number(raw.at) : 0,
    };
}

export function sanitizeBusPurchaseHistory(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
        .map(sanitizeHistoryEntry)
        .filter(Boolean)
        .slice(-BUS_PURCHASE_HISTORY_LIMIT);
}

export function sanitizeBusState(raw) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const prev = Array.isArray(src.seats) ? src.seats : [];
    const byId = new Map();
    prev.forEach((s, i) => {
        const seat = sanitizeBusSeat(s, i);
        if (seat) byId.set(seat.id, seat);
    });
    const seats = [];
    for (let i = 0; i < BUS_SEAT_COUNT; i += 1) {
        seats.push(byId.get(i) || emptySeat(i));
    }
    return {
        seats,
        purchaseHistory: sanitizeBusPurchaseHistory(src.purchaseHistory),
    };
}

function shuffleCopy(list, rng) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor((typeof rng === 'function' ? rng() : Math.random()) * (i + 1));
        const tmp = out[i];
        out[i] = out[j];
        out[j] = tmp;
    }
    return out;
}

function pushHistory(board, entry) {
    const next = sanitizeBusPurchaseHistory([...(board.purchaseHistory || []), entry]);
    board.purchaseHistory = next;
}

function historyHasId(board, purchaseId) {
    const id = String(purchaseId || '').trim();
    if (!id) return false;
    return (board.purchaseHistory || []).some((h) => h && h.id === id);
}

/** 빈 자리는 기본가 이상, 주인이 있으면 낸 금액보다 커야 합니다. */
export function minBusSeatBid(seat) {
    if (!seat || seat.hidden) return 0;
    if (seat.owner) return sanitizeBusPaid(seat.paid) + 1;
    return Math.max(0, sanitizeBusSeatPrice(seat.price, BUS_SEAT_DEFAULT_PRICE));
}

/**
 * 다른 학생이 이 자리를 더 비싸게 살 때 원래 주인에게 돌려줄 금액.
 * 빈 자리, 본인 자리, 낸 금액이 0인 자리(마스터 무료 배정)는 환불하지 않습니다.
 */
export function busSeatOutbidRefund(seat, buyerId) {
    if (!seat || seat.hidden) return null;
    const owner = cleanId(seat.owner);
    const buyer = cleanId(buyerId);
    if (!owner || !buyer || owner === buyer) return null;
    const amount = sanitizeBusPaid(seat.paid);
    if (amount <= 0) return null;
    const seatId = Math.floor(Number(seat.id));
    if (!Number.isFinite(seatId) || seatId < 0 || seatId >= BUS_SEAT_COUNT) return null;
    return { studentId: owner, amount, seatId, kind: 'outbid' };
}

function findOwnedSeats(seats, studentId) {
    const id = cleanId(studentId);
    if (!id) return [];
    return seats.filter((s) => s && String(s.owner || '') === id);
}

/**
 * 버스 자리 구입·입찰을 한 번에 계산합니다.
 * 환불은 이번 자리의 이전 구매자가 낸 paid만 해당합니다.
 * 구매자가 이미 가진 다른 자리는 그대로 두고, 제시 금액은 지갑에서만 냅니다.
 * 본인 자리는 다시 살 수 없고, 다른 학생 자리는 더 높은 금액이 아니면 바꾸지 않습니다.
 */
export function applyBusSeatPurchase({
    state,
    seatId,
    buyerId,
    bid,
    buyerBong,
    purchaseId = '',
} = {}) {
    const board = sanitizeBusState(state);
    const buyer = cleanId(buyerId);
    if (!buyer) return { ok: false, reason: 'login', state: board };
    const sid = Math.floor(Number(seatId));
    if (!Number.isFinite(sid) || sid < 0 || sid >= BUS_SEAT_COUNT) {
        return { ok: false, reason: 'missing', state: board };
    }
    const pid = String(purchaseId || '').trim().slice(0, 80);
    if (pid && historyHasId(board, pid)) {
        const seat = board.seats[sid];
        return {
            ok: true,
            already: true,
            reason: 'already',
            state: board,
            buyerBong: Math.floor(Number(buyerBong) || 0),
            charge: 0,
            refunds: [],
            prevOwner: seat && seat.owner !== buyer ? (seat.owner || null) : null,
            seatId: sid,
            vacatedSeatIds: [],
            purchaseId: pid,
        };
    }
    const seat = board.seats[sid];
    if (!seat || seat.hidden) return { ok: false, reason: 'hidden', state: board };
    if (seat.locked) return { ok: false, reason: 'locked', state: board };

    const bidN = Math.floor(Number(bid));
    if (!Number.isFinite(bidN) || bidN < 0 || bidN > BUS_SEAT_PRICE_MAX) {
        return { ok: false, reason: 'bid', state: board, max: BUS_SEAT_PRICE_MAX };
    }
    const prevOwner = seat.owner || null;
    const prevPaid = prevOwner ? sanitizeBusPaid(seat.paid) : 0;
    if (prevOwner === buyer) {
        return {
            ok: false,
            reason: 'self',
            state: board,
            minBid: prevPaid + 1,
            currentPaid: prevPaid,
        };
    }
    const minBid = minBusSeatBid(seat);
    // 주인이 있으면 새 가격 > 기존 가격(paid)만 허용합니다. 같거나 더 싸면 거절합니다.
    if (bidN < minBid || (prevOwner && bidN <= prevPaid)) {
        return {
            ok: false,
            reason: 'low',
            state: board,
            minBid,
            currentPaid: prevPaid,
            listPrice: seat.price,
            occupied: !!prevOwner,
        };
    }

    const wallet = Math.floor(Number(buyerBong) || 0);
    const nextBuyerBong = wallet - bidN;
    if (nextBuyerBong < 0) {
        return {
            ok: false,
            reason: 'funds',
            state: sanitizeBusState(state),
            need: bidN,
            credit: 0,
            wallet,
        };
    }

    // 뽑기로만 앉아 있던 칸은 비웁니다. 돈을 내고 산 다른 자리는 그대로 둡니다.
    board.seats.forEach((s) => {
        if (s.id === sid) return;
        if (String(s.owner || '') === buyer) return;
        if (String(s.assignee || '') === buyer) s.assignee = null;
    });

    const refunds = [];
    const outbidRefund = busSeatOutbidRefund(seat, buyer);
    if (outbidRefund) refunds.push(outbidRefund);

    seat.owner = buyer;
    seat.paid = bidN;
    seat.assignee = buyer;
    if (pid) {
        pushHistory(board, {
            id: pid,
            studentId: buyer,
            seatId: sid,
            price: bidN,
            prevOwner,
            kind: 'buy',
            at: Date.now(),
        });
    }

    return {
        ok: true,
        already: false,
        state: board,
        buyerBong: nextBuyerBong,
        charge: bidN,
        refunds,
        prevOwner,
        minBid,
        seatId: sid,
        vacatedSeatIds: [],
        purchaseId: pid,
    };
}

/**
 * 구입 결과를 지갑 잔액에 반영합니다.
 * 구매자는 이번 자리 금액(charge)만 내고, 그 자리의 이전 주인은 paid만 받습니다.
 */
export function applyBusSeatWalletChanges({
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

/**
 * 비활성·환불: 주인이 낸 paid만 돌려주고 자리를 비웁니다.
 */
export function applyBusSeatRelease({
    state,
    seatId,
    hidden = true,
    refundId = '',
} = {}) {
    const board = sanitizeBusState(state);
    const sid = Math.floor(Number(seatId));
    if (!Number.isFinite(sid) || sid < 0 || sid >= BUS_SEAT_COUNT) {
        return { ok: false, reason: 'missing', state: board, refunds: [] };
    }
    const rid = String(refundId || '').trim().slice(0, 80);
    if (rid && historyHasId(board, rid)) {
        return { ok: true, already: true, state: board, refunds: [], seatId: sid, refundId: rid };
    }
    const seat = board.seats[sid];
    const owner = seat.owner || null;
    const paid = owner ? sanitizeBusPaid(seat.paid) : 0;
    const refunds = owner && paid > 0
        ? [{ studentId: owner, amount: paid, seatId: sid, kind: 'release' }]
        : [];
    seat.owner = null;
    seat.paid = 0;
    seat.assignee = null;
    if (hidden) {
        seat.hidden = true;
        seat.locked = true;
    }
    if (rid) {
        pushHistory(board, {
            id: rid,
            studentId: owner || '',
            seatId: sid,
            price: paid,
            prevOwner: owner,
            kind: 'release',
            at: Date.now(),
        });
    }
    return {
        ok: true,
        already: false,
        state: board,
        refunds,
        prevOwner: owner,
        paid,
        seatId: sid,
        refundId: rid,
    };
}

/**
 * 마스터가 자리를 비우거나 구매자를 바꿉니다.
 * - 비우면 이 자리의 기존 구매자에게 paid만 환불합니다. 그 학생의 다른 자리는 그대로입니다.
 * - 구입 자리가 하나뿐이면, 빈 자리로 옮길 때 paid를 가져가고 환불하지 않습니다.
 * - 구입 자리가 하나뿐인 다른 구매자와 바꾸면 각자 paid를 들고 자리를 맞바꿉니다.
 * - 구입 자리가 둘 이상이면 그 자리들은 옮기지 않고, 이 자리만 바꿉니다.
 * - 구입 자리가 없는 학생으로 바꾸면 기존 구매자에게 환불하고 새 주인의 paid는 0입니다.
 * - 주인이 없는 자리에 구입 이력이 없는 학생을 넣으면 뽑기(assignee)만 바꿉니다.
 */
export function applyBusSeatAdminAssign({
    state,
    seatId,
    selectedId = null,
    locked = false,
    price,
    actionId = '',
} = {}) {
    const board = sanitizeBusState(state);
    const sid = Math.floor(Number(seatId));
    if (!Number.isFinite(sid) || sid < 0 || sid >= BUS_SEAT_COUNT) {
        return { ok: false, reason: 'missing', state: board, refunds: [] };
    }
    const aid = String(actionId || '').trim().slice(0, 80);
    if (aid && historyHasId(board, aid)) {
        return {
            ok: true,
            already: true,
            reason: 'already',
            state: board,
            refunds: [],
            seatId: sid,
            actionId: aid,
            kind: 'already',
            movedFromSeatId: null,
            prevOwner: board.seats[sid] ? board.seats[sid].owner : null,
            selectedId: cleanId(selectedId) || null,
            paid: board.seats[sid] ? sanitizeBusPaid(board.seats[sid].paid) : 0,
            otherOwnedCount: 0,
        };
    }
    const seat = board.seats[sid];
    if (!seat) {
        return { ok: false, reason: 'missing', state: board, refunds: [] };
    }
    const selected = cleanId(selectedId) || null;
    const prevOwner = seat.owner || null;
    const prevPaid = prevOwner ? sanitizeBusPaid(seat.paid) : 0;
    const otherOwnedList = selected
        ? board.seats.filter((s) => s && s.id !== sid && String(s.owner || '') === selected)
        : [];
    // 자리가 하나일 때만 옮기거나 맞바꿉니다. 여러 자리면 다른 구입을 건드리지 않습니다.
    const otherOwned = otherOwnedList.length === 1 ? otherOwnedList[0] : null;
    const refunds = [];
    let kind = 'keep';
    let movedFromSeatId = null;

    function clearLotteryAssignee(id, exceptId) {
        if (!id) return;
        board.seats.forEach((s) => {
            if (!s || s.id === exceptId) return;
            if (String(s.assignee || '') === id && !s.owner) s.assignee = null;
        });
    }

    if (!selected) {
        if (prevOwner && prevPaid > 0) {
            refunds.push({ studentId: prevOwner, amount: prevPaid, seatId: sid, kind: 'vacate' });
        }
        seat.owner = null;
        seat.paid = 0;
        seat.assignee = null;
        kind = prevOwner ? 'vacate' : 'clear';
    } else if (otherOwned && prevOwner && prevOwner !== selected) {
        const otherPaid = sanitizeBusPaid(otherOwned.paid);
        otherOwned.owner = prevOwner;
        otherOwned.paid = prevPaid;
        otherOwned.assignee = prevOwner;
        seat.owner = selected;
        seat.paid = otherPaid;
        seat.assignee = selected;
        clearLotteryAssignee(selected, sid);
        clearLotteryAssignee(prevOwner, otherOwned.id);
        movedFromSeatId = otherOwned.id;
        kind = 'swap';
    } else if (otherOwned) {
        const carry = sanitizeBusPaid(otherOwned.paid);
        if (prevOwner && prevOwner !== selected && prevPaid > 0) {
            refunds.push({ studentId: prevOwner, amount: prevPaid, seatId: sid, kind: 'replace' });
        }
        otherOwned.owner = null;
        otherOwned.paid = 0;
        if (String(otherOwned.assignee || '') === selected) otherOwned.assignee = null;
        seat.owner = selected;
        seat.paid = carry;
        seat.assignee = selected;
        clearLotteryAssignee(selected, sid);
        movedFromSeatId = otherOwned.id;
        kind = 'move';
    } else if (prevOwner && prevOwner !== selected) {
        if (prevPaid > 0) {
            refunds.push({ studentId: prevOwner, amount: prevPaid, seatId: sid, kind: 'replace' });
        }
        seat.owner = selected;
        seat.paid = 0;
        seat.assignee = selected;
        clearLotteryAssignee(selected, sid);
        kind = 'replace';
    } else if (prevOwner && prevOwner === selected) {
        seat.assignee = selected;
        kind = 'keep';
    } else {
        clearLotteryAssignee(selected, sid);
        seat.assignee = selected;
        kind = 'assign';
    }

    seat.hidden = false;
    seat.locked = locked === true;
    if (price != null) seat.price = sanitizeBusSeatPrice(price, seat.price);

    if (aid) {
        pushHistory(board, {
            id: aid,
            studentId: selected || prevOwner || '',
            seatId: sid,
            price: sanitizeBusPaid(seat.paid),
            prevOwner,
            kind: kind === 'keep' || kind === 'clear' || kind === 'assign' ? 'admin' : kind,
            at: Date.now(),
        });
    }

    return {
        ok: true,
        already: false,
        state: board,
        refunds,
        prevOwner,
        seatId: sid,
        selectedId: selected,
        movedFromSeatId,
        kind,
        paid: sanitizeBusPaid(seat.paid),
        actionId: aid,
        otherOwnedCount: otherOwnedList.length,
    };
}

/**
 * 마스터가 자리 활성·기본 가격을 한 번에 맞출 때 씁니다.
 * 비활성으로 바뀌고 주인이 있으면 낸 paid만 환불 목록에 넣습니다.
 */
export function applyBusSeatBulkSettings({ state, updates, batchId = '' } = {}) {
    let board = sanitizeBusState(state);
    const refunds = [];
    const bid = String(batchId || '').trim().slice(0, 60);
    (Array.isArray(updates) ? updates : []).forEach((u) => {
        const sid = Math.floor(Number(u && u.id));
        if (!Number.isFinite(sid) || sid < 0 || sid >= BUS_SEAT_COUNT) return;
        const seat = board.seats[sid];
        const hidden = u.hidden === true;
        const price = sanitizeBusSeatPrice(u.price, seat.price);
        const wasHidden = seat.hidden === true;
        if (hidden && seat.owner && sanitizeBusPaid(seat.paid) > 0) {
            const rid = bid ? `${bid}_${sid}` : '';
            const applied = applyBusSeatRelease({
                state: board,
                seatId: sid,
                hidden: true,
                refundId: rid,
            });
            board = applied.state;
            if (!applied.already) refunds.push(...applied.refunds);
            board.seats[sid].price = price;
            return;
        }
        seat.hidden = hidden;
        seat.price = price;
        if (hidden) {
            seat.locked = true;
            if (!seat.owner) seat.assignee = null;
        } else if (wasHidden) {
            seat.locked = false;
        }
    });
    return {
        ok: true,
        state: sanitizeBusState(board),
        refunds,
    };
}

/**
 * 고정(잠금+이름) 자리와 구입한 자리는 남기고, 활성·잠기지 않은 자리에 학생을 무작위로 앉힙니다.
 */
export function shuffleBusAssignees(state, studentIds, rng = Math.random) {
    const next = sanitizeBusState(state);
    const keptIds = new Set();
    let keptSeats = 0;
    next.seats.forEach((s) => {
        if (s.hidden) {
            s.assignee = null;
            if (s.owner) {
                keptIds.add(String(s.owner));
                keptSeats += 1;
            }
            return;
        }
        if (s.owner) {
            s.assignee = s.owner;
            keptIds.add(String(s.owner));
            keptSeats += 1;
            return;
        }
        if (s.locked && s.assignee) {
            keptIds.add(String(s.assignee));
            keptSeats += 1;
            return;
        }
        if (!s.locked) s.assignee = null;
    });
    const needing = (Array.isArray(studentIds) ? studentIds : [])
        .map((id) => cleanId(id))
        .filter((id) => id && !keptIds.has(id));
    const available = next.seats.filter((s) => !s.hidden && !s.locked && !s.owner);
    const students = shuffleCopy(needing, rng);
    const seats = shuffleCopy(available, rng);
    const n = Math.min(students.length, seats.length);
    for (let i = 0; i < n; i += 1) {
        seats[i].assignee = students[i];
    }
    return {
        state: next,
        placed: n,
        leftoverStudents: Math.max(0, students.length - n),
        leftoverSeats: Math.max(0, seats.length - n),
        kept: keptSeats,
        available: available.length,
        needing: needing.length,
    };
}

export function resetBusAssignees(state, { keepHidden = true } = {}) {
    const next = sanitizeBusState(state);
    next.seats.forEach((s) => {
        if (s.owner) {
            s.assignee = s.owner;
        } else {
            s.assignee = null;
        }
        if (!keepHidden) {
            s.hidden = false;
            s.locked = false;
        } else if (s.hidden) {
            s.locked = true;
        }
    });
    return next;
}

/**
 * 다음 여행을 위한 완전 초기화.
 * 구입·뽑기·이력을 모두 지우고, 낸 봉은 돌려주지 않습니다.
 * 자리 활성(hidden)·기본 가격만 남깁니다.
 */
export function resetBusForNextTrip(state) {
    const prev = sanitizeBusState(state);
    const next = emptyBusState();
    next.seats.forEach((s, i) => {
        const src = prev.seats[i];
        const hidden = !!(src && src.hidden);
        s.hidden = hidden;
        s.locked = hidden;
        s.price = src ? sanitizeBusSeatPrice(src.price, BUS_SEAT_DEFAULT_PRICE) : BUS_SEAT_DEFAULT_PRICE;
        s.owner = null;
        s.paid = 0;
        s.assignee = null;
    });
    next.purchaseHistory = [];
    return next;
}

export function busSeatSummary(state) {
    const board = sanitizeBusState(state);
    const active = board.seats.filter((s) => !isBusSeatDisabled(s));
    const filledSeats = active.filter((s) => !!s.assignee);
    const ownedSeats = active.filter((s) => !!s.owner);
    const locked = active.filter((s) => s.locked).length;
    return {
        total: BUS_SEAT_COUNT,
        active: active.length,
        hidden: board.seats.length - active.length,
        filled: filledSeats.length,
        seated: new Set(filledSeats.map((s) => String(s.assignee))).size,
        locked,
        owned: ownedSeats.length,
        buyers: new Set(ownedSeats.map((s) => String(s.owner))).size,
    };
}

/** 좌석표 한 줄. 한 사람이 한 자리일 때는 예전 문구와 같습니다. */
export function busSeatStatusLine(state) {
    const sum = busSeatSummary(state);
    const ownedLabel = sum.buyers < sum.owned
        ? `구입 ${sum.owned}석(${sum.buyers}명)`
        : `구입 ${sum.owned}석`;
    const seatedLabel = sum.seated < sum.filled
        ? `앉은 ${sum.seated}명(${sum.filled}석)`
        : `앉은 ${sum.filled}명`;
    return `활성 ${sum.active}석 · ${ownedLabel} · ${seatedLabel} · 고정 ${sum.locked}석 · 비활성 ${sum.hidden}석`;
}

/** 한 학생이 구입한 자리를 번호순으로 모두 돌려줍니다. 없으면 빈 배열입니다. */
export function busSeatsOwnedBy(state, studentId) {
    const id = cleanId(studentId);
    if (!id) return [];
    const board = sanitizeBusState(state);
    return findOwnedSeats(board.seats, id);
}

export function busSeatOwnerOf(state, studentId) {
    return busSeatsOwnedBy(state, studentId)[0] || null;
}
