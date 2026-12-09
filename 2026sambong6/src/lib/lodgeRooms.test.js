import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    LODGE_DEFAULT_CAPACITY,
    LODGE_DEFAULT_PRICE,
    LODGE_ROOM_COUNT,
    applyLodgeAdminAssign,
    applyLodgeAdminRemove,
    applyLodgeBook,
    applyLodgeCancel,
    applyLodgeSettings,
    applyLodgeWalletChanges,
    emptyLodgeState,
    findLodgeOccupancy,
    lodgeBookBlockReason,
    lodgeRoomGender,
    lodgeRoomLabel,
    lodgeSummary,
    resetLodgeForNextTrip,
    sanitizeLodgeState,
} from './lodgeRooms.js';

function book(state, roomId, studentId, gender, bong, purchaseId) {
    return applyLodgeBook({
        state,
        roomId,
        studentId,
        gender,
        buyerBong: bong,
        purchaseId,
    });
}

describe('숙소 방 기본값', () => {
    it('1~4호방을 만들고 1·2호는 여, 3·4호는 남으로 둔다', () => {
        const empty = emptyLodgeState();
        assert.equal(empty.rooms.length, LODGE_ROOM_COUNT);
        assert.equal(lodgeRoomGender(1), 'F');
        assert.equal(lodgeRoomGender(2), 'F');
        assert.equal(lodgeRoomGender(3), 'M');
        assert.equal(lodgeRoomGender(4), 'M');
        assert.equal(lodgeRoomLabel(1), '1호방');
        assert.equal(empty.rooms[0].capacity, LODGE_DEFAULT_CAPACITY);
        assert.equal(empty.rooms[0].price, LODGE_DEFAULT_PRICE);
        assert.equal(empty.bookingOpen, true);
        const dirty = sanitizeLodgeState({
            bookingOpen: false,
            rooms: [
                { id: 9, gender: 'M', capacity: 99, occupants: [{ id: 'gm', paid: 3 }, { id: '2', paid: 8 }, { id: '2', paid: 1 }] },
            ],
        });
        assert.equal(dirty.bookingOpen, false);
        assert.equal(dirty.rooms[0].id, 1);
        assert.equal(dirty.rooms[0].gender, 'F');
        assert.equal(dirty.rooms[0].capacity, 20);
        assert.deepEqual(dirty.rooms[0].occupants.map((o) => o.id), ['2']);
        assert.equal(dirty.rooms[2].gender, 'M');
    });

    it('같은 학생이 여러 방에 있으면 앞 방만 남긴다', () => {
        const dirty = sanitizeLodgeState({
            rooms: [
                { id: 1, occupants: [{ id: '6', paid: 10 }] },
                { id: 2, occupants: [{ id: '6', paid: 4 }, { id: '7', paid: 4 }] },
            ],
        });
        assert.deepEqual(dirty.rooms[0].occupants.map((o) => o.id), ['6']);
        assert.deepEqual(dirty.rooms[1].occupants.map((o) => o.id), ['7']);
    });
});

describe('숙소 예약·성별·정원', () => {
    it('여학생은 1·2호만, 남학생은 3·4호만 예약한다', () => {
        const girlOk = book(emptyLodgeState(), 1, '2', 'F', 50, 'g1');
        assert.equal(girlOk.ok, true);
        assert.equal(girlOk.state.rooms[0].occupants[0].id, '2');
        assert.equal(girlOk.buyerBong, 40);

        const girlBad = book(emptyLodgeState(), 3, '2', 'F', 50, 'g-bad');
        assert.equal(girlBad.ok, false);
        assert.equal(girlBad.reason, 'wrongGender');

        const boyOk = book(emptyLodgeState(), 3, '1', 'M', 50, 'b1');
        assert.equal(boyOk.ok, true);
        const boyBad = book(emptyLodgeState(), 1, '1', 'M', 50, 'b-bad');
        assert.equal(boyBad.ok, false);
        assert.equal(boyBad.reason, 'wrongGender');
    });

    it('성별이 없으면 막는다', () => {
        const none = book(emptyLodgeState(), 1, '2', null, 50, 'no-g');
        assert.equal(none.ok, false);
        assert.equal(none.reason, 'gender');
        assert.equal(lodgeBookBlockReason(emptyLodgeState().rooms[0], { gender: null, bookingOpen: true }), 'gender');
        assert.equal(lodgeBookBlockReason(emptyLodgeState().rooms[2], { gender: 'F', bookingOpen: true }), 'wrongGender');
    });

    it('정원이 차면 거절한다', () => {
        let state = emptyLodgeState();
        state.rooms[0].capacity = 2;
        const a = book(state, 1, '2', 'F', 20, 'f1');
        const b = book(a.state, 1, '3', 'F', 20, 'f2');
        const c = book(b.state, 1, '6', 'F', 20, 'f3');
        assert.equal(a.ok, true);
        assert.equal(b.ok, true);
        assert.equal(c.ok, false);
        assert.equal(c.reason, 'full');
        assert.equal(b.state.rooms[0].occupants.length, 2);
    });

    it('한 학생이 두 방을 동시에 갖지 못하고, 다른 방으로 옮기면 예전 방을 비운다', () => {
        const first = book(emptyLodgeState(), 1, '2', 'F', 40, 'r1');
        const again = book(first.state, 1, '2', 'F', first.buyerBong, 'r1b');
        assert.equal(again.ok, false);
        assert.equal(again.reason, 'self');

        const moved = book(first.state, 2, '2', 'F', first.buyerBong, 'r2');
        assert.equal(moved.ok, true);
        assert.equal(moved.state.rooms[0].occupants.length, 0);
        assert.equal(moved.state.rooms[1].occupants[0].id, '2');
        assert.equal(moved.vacatedRoomId, 1);
        assert.equal(moved.buyerBong, 30);
        assert.equal(moved.refunds.some((r) => r.kind === 'vacate' && r.amount === 10), true);
        assert.equal(findLodgeOccupancy(moved.state, '2').room.id, 2);
    });

    it('잔액이 부족하면 거절하고, 같은 구매 번호는 두 번 깎지 않는다', () => {
        const poor = book(emptyLodgeState(), 1, '2', 'F', 5, 'poor');
        assert.equal(poor.ok, false);
        assert.equal(poor.reason, 'funds');

        const first = book(emptyLodgeState(), 1, '2', 'F', 50, 'once');
        const retry = book(first.state, 1, '2', 'F', first.buyerBong, 'once');
        assert.equal(retry.ok, true);
        assert.equal(retry.already, true);
        assert.equal(retry.charge, 0);
        assert.equal(first.state.rooms[0].occupants.length, 1);
    });

    it('예약이 닫혀 있으면 학생이 새로 잡지 못한다', () => {
        const closed = emptyLodgeState();
        closed.bookingOpen = false;
        const r = book(closed, 1, '2', 'F', 50, 'closed');
        assert.equal(r.ok, false);
        assert.equal(r.reason, 'closed');

        const roomOff = emptyLodgeState();
        roomOff.rooms[0].open = false;
        const r2 = book(roomOff, 1, '2', 'F', 50, 'off');
        assert.equal(r2.ok, false);
        assert.equal(r2.reason, 'roomClosed');
    });
});

describe('숙소 취소·환불', () => {
    it('취소하면 방을 비우고 낸 봉을 돌려준다', () => {
        const booked = book(emptyLodgeState(), 3, '1', 'M', 30, 'boy-book');
        const cancelled = applyLodgeCancel({
            state: booked.state,
            studentId: '1',
            refundId: 'boy-cancel',
        });
        assert.equal(cancelled.ok, true);
        assert.equal(cancelled.roomId, 3);
        assert.equal(cancelled.state.rooms[2].occupants.length, 0);
        assert.deepEqual(cancelled.refunds, [{ studentId: '1', amount: 10, roomId: 3, kind: 'cancel' }]);
        const wallets = applyLodgeWalletChanges({
            buyerId: '1',
            buyerBong: booked.buyerBong,
            charge: 0,
            refunds: cancelled.refunds,
            otherBongs: {},
        });
        assert.equal(wallets['1'], 30);

        const again = applyLodgeCancel({
            state: cancelled.state,
            studentId: '1',
            refundId: 'boy-cancel',
        });
        assert.equal(again.already, true);
        assert.equal(again.refunds.length, 0);
    });
});

describe('마스터 숙소 관리', () => {
    it('마스터는 같은 성별 학생을 넣고 다른 방으로 옮긴다', () => {
        const assigned = applyLodgeAdminAssign({
            state: emptyLodgeState(),
            roomId: 1,
            selectedId: '6',
            gender: 'F',
            actionId: 'adm-in',
        });
        assert.equal(assigned.ok, true);
        assert.equal(assigned.kind, 'assign');
        assert.equal(assigned.state.rooms[0].occupants[0].id, '6');

        const moved = applyLodgeAdminAssign({
            state: assigned.state,
            roomId: 2,
            selectedId: '6',
            gender: 'F',
            actionId: 'adm-move',
        });
        assert.equal(moved.ok, true);
        assert.equal(moved.kind, 'move');
        assert.equal(moved.movedFromRoomId, 1);
        assert.equal(moved.state.rooms[0].occupants.length, 0);
        assert.equal(moved.state.rooms[1].occupants[0].id, '6');
    });

    it('마스터도 잘못된 성별·정원 초과는 거절한다', () => {
        const bad = applyLodgeAdminAssign({
            state: emptyLodgeState(),
            roomId: 1,
            selectedId: '1',
            gender: 'M',
            actionId: 'adm-bad',
        });
        assert.equal(bad.ok, false);
        assert.equal(bad.reason, 'wrongGender');

        const fullBase = emptyLodgeState();
        fullBase.rooms[2].capacity = 1;
        const one = applyLodgeAdminAssign({
            state: fullBase,
            roomId: 3,
            selectedId: '1',
            gender: 'M',
            actionId: 'adm-one',
        });
        const two = applyLodgeAdminAssign({
            state: one.state,
            roomId: 3,
            selectedId: '4',
            gender: 'M',
            actionId: 'adm-two',
        });
        assert.equal(two.ok, false);
        assert.equal(two.reason, 'full');
    });

    it('마스터가 내보내면 낸 봉을 돌려준다', () => {
        const booked = book(emptyLodgeState(), 4, '8', 'M', 20, 'own');
        const removed = applyLodgeAdminRemove({
            state: booked.state,
            roomId: 4,
            studentId: '8',
            actionId: 'adm-out',
        });
        assert.equal(removed.ok, true);
        assert.equal(removed.state.rooms[3].occupants.length, 0);
        assert.deepEqual(removed.refunds, [{ studentId: '8', amount: 10, roomId: 4, kind: 'remove' }]);
    });

    it('정원을 줄이거나 방을 닫으면 넘치는 학생에게 환불한다', () => {
        let state = emptyLodgeState();
        state.rooms[0].capacity = 2;
        const a = book(state, 1, '2', 'F', 20, 's1');
        const b = book(a.state, 1, '3', 'F', 20, 's2');
        const shrunk = applyLodgeSettings({
            state: b.state,
            rooms: [{ id: 1, capacity: 1 }],
            batchId: 'cap-1',
        });
        assert.equal(shrunk.state.rooms[0].capacity, 1);
        assert.equal(shrunk.state.rooms[0].occupants.length, 1);
        assert.equal(shrunk.refunds.length, 1);
        assert.equal(shrunk.refunds[0].kind, 'overflow');

        const closed = applyLodgeSettings({
            state: shrunk.state,
            rooms: [{ id: 1, open: false }],
            batchId: 'close-1',
        });
        assert.equal(closed.state.rooms[0].open, false);
        assert.equal(closed.state.rooms[0].occupants.length, 0);
        assert.equal(closed.refunds[0].kind, 'release');
    });

    it('다음 여행 초기화는 예약을 지우고 환불 목록을 만들지 않는다', () => {
        const booked = book(emptyLodgeState(), 1, '2', 'F', 40, 'trip');
        booked.state.rooms[0].capacity = 8;
        booked.state.rooms[0].price = 7;
        booked.state.bookingOpen = false;
        const next = resetLodgeForNextTrip(booked.state);
        assert.equal(next.rooms[0].occupants.length, 0);
        assert.equal(next.rooms[0].capacity, 8);
        assert.equal(next.rooms[0].price, 7);
        assert.equal(next.bookingOpen, false);
        assert.equal(next.purchaseHistory.length, 0);
        const sum = lodgeSummary(next);
        assert.equal(sum.total, 0);
        assert.equal(sum.bookingOpen, false);
    });
});
