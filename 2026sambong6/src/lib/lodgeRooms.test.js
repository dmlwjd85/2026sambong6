import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    LODGE_DEFAULT_PRICE,
    LODGE_ROOM_COUNT,
    LODGE_SPACES_PER_ROOM,
    applyLodgeAdminAssign,
    applyLodgeAdminRemove,
    applyLodgeBook,
    applyLodgeCancel,
    applyLodgeSettings,
    applyLodgeWalletChanges,
    emptyLodgeState,
    findLodgeOccupancy,
    lodgeBookBlockReason,
    lodgeOccupiedCount,
    lodgeRoomGender,
    lodgeRoomLabel,
    lodgeSpaceLabel,
    lodgeSummary,
    resetLodgeForNextTrip,
    sanitizeLodgeState,
} from './lodgeRooms.js';

function book(state, roomId, studentId, gender, bong, purchaseId, spaceId = 1) {
    return applyLodgeBook({
        state,
        roomId,
        spaceId,
        studentId,
        gender,
        buyerBong: bong,
        purchaseId,
    });
}

function ownersOf(room) {
    return (room.spaces || []).map((s) => s.owner);
}

describe('숙소 방 기본값', () => {
    it('1~4호방을 만들고 호실당 자리 5개, 1·2호는 여, 3·4호는 남으로 둔다', () => {
        const empty = emptyLodgeState();
        assert.equal(empty.rooms.length, LODGE_ROOM_COUNT);
        assert.equal(lodgeRoomGender(1), 'F');
        assert.equal(lodgeRoomGender(2), 'F');
        assert.equal(lodgeRoomGender(3), 'M');
        assert.equal(lodgeRoomGender(4), 'M');
        assert.equal(lodgeRoomLabel(1), '1호방');
        assert.equal(lodgeSpaceLabel(1, 3), '1호방 3번');
        assert.equal(empty.rooms[0].spaces.length, LODGE_SPACES_PER_ROOM);
        assert.equal(empty.rooms[0].price, LODGE_DEFAULT_PRICE);
        assert.equal(empty.bookingOpen, true);
        assert.deepEqual(ownersOf(empty.rooms[0]), [null, null, null, null, null]);
        const dirty = sanitizeLodgeState({
            bookingOpen: false,
            rooms: [
                { id: 9, gender: 'M', capacity: 99, occupants: [{ id: 'gm', paid: 3 }, { id: '2', paid: 8 }, { id: '2', paid: 1 }] },
            ],
        });
        assert.equal(dirty.bookingOpen, false);
        assert.equal(dirty.rooms[0].id, 1);
        assert.equal(dirty.rooms[0].gender, 'F');
        assert.equal(dirty.rooms[0].spaces.length, 5);
        assert.deepEqual(ownersOf(dirty.rooms[0]).filter(Boolean), ['2']);
        assert.equal(dirty.rooms[0].spaces[0].paid, 8);
        assert.equal(dirty.rooms[2].gender, 'M');
    });

    it('같은 학생이 여러 방에 있으면 앞 방만 남긴다', () => {
        const dirty = sanitizeLodgeState({
            rooms: [
                { id: 1, occupants: [{ id: '6', paid: 10 }] },
                { id: 2, occupants: [{ id: '6', paid: 4 }, { id: '7', paid: 4 }] },
            ],
        });
        assert.deepEqual(ownersOf(dirty.rooms[0]).filter(Boolean), ['6']);
        assert.deepEqual(ownersOf(dirty.rooms[1]).filter(Boolean), ['7']);
    });

    it('예전 occupants 예약을 빈 자리에 옮기고, 넘치면 같은 성별 다른 방·held에 둔다', () => {
        const six = sanitizeLodgeState({
            rooms: [{
                id: 1,
                occupants: [
                    { id: '2', paid: 10 },
                    { id: '3', paid: 11 },
                    { id: '6', paid: 12 },
                    { id: '7', paid: 13 },
                    { id: '10', paid: 14 },
                    { id: '13', paid: 15 },
                ],
            }],
        });
        assert.deepEqual(ownersOf(six.rooms[0]), ['2', '3', '6', '7', '10']);
        assert.equal(six.rooms[1].spaces[0].owner, '13');
        assert.equal(six.rooms[1].spaces[0].paid, 15);
        assert.equal(six.held.length, 0);

        const overflow = sanitizeLodgeState({
            rooms: [
                {
                    id: 1,
                    occupants: ['2', '3', '6', '7', '10', '13', '16', '19', '22', '23', '26', '29'].map((id, i) => ({
                        id,
                        paid: 10 + i,
                    })),
                },
            ],
        });
        assert.equal(lodgeOccupiedCount(overflow.rooms[0]), 5);
        assert.equal(lodgeOccupiedCount(overflow.rooms[1]), 5);
        assert.equal(overflow.held.length, 2);
        assert.deepEqual(overflow.held.map((h) => h.id), ['26', '29']);
        assert.equal(overflow.held[0].paid, 20);
        const placed = findLodgeOccupancy(overflow, '2');
        assert.equal(placed.room.id, 1);
        assert.equal(placed.space.id, 1);
        const waiting = findLodgeOccupancy(overflow, '26');
        assert.equal(waiting.held, true);
        assert.equal(waiting.occupant.paid, 20);

        const afterCancel = applyLodgeCancel({
            state: overflow,
            studentId: '2',
            refundId: 'free-one',
        });
        assert.equal(afterCancel.ok, true);
        const filled = findLodgeOccupancy(afterCancel.state, '26');
        assert.equal(filled.held, false);
        assert.ok(filled.space);
        assert.equal(afterCancel.state.held.length, 1);
    });
});

describe('숙소 예약·성별·자리', () => {
    it('여학생은 1·2호만, 남학생은 3·4호만 예약한다', () => {
        const girlOk = book(emptyLodgeState(), 1, '2', 'F', 50, 'g1', 2);
        assert.equal(girlOk.ok, true);
        assert.equal(girlOk.state.rooms[0].spaces[1].owner, '2');
        assert.equal(girlOk.spaceId, 2);
        assert.equal(girlOk.buyerBong, 40);

        const girlBad = book(emptyLodgeState(), 3, '2', 'F', 50, 'g-bad', 1);
        assert.equal(girlBad.ok, false);
        assert.equal(girlBad.reason, 'wrongGender');

        const boyOk = book(emptyLodgeState(), 3, '1', 'M', 50, 'b1', 5);
        assert.equal(boyOk.ok, true);
        assert.equal(boyOk.state.rooms[2].spaces[4].owner, '1');
        const boyBad = book(emptyLodgeState(), 1, '1', 'M', 50, 'b-bad', 1);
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

    it('자리가 차 있으면 거절하고, 방의 자리 5개가 차면 가득이다', () => {
        const taken = book(emptyLodgeState(), 1, '2', 'F', 20, 'f1', 1);
        const clash = book(taken.state, 1, '3', 'F', 20, 'f2', 1);
        assert.equal(clash.ok, false);
        assert.equal(clash.reason, 'taken');

        let state = emptyLodgeState();
        ['2', '3', '6', '7', '10'].forEach((id, i) => {
            const r = book(state, 1, id, 'F', 50, `fill-${id}`, i + 1);
            assert.equal(r.ok, true);
            state = r.state;
        });
        const extra = book(state, 1, '13', 'F', 50, 'f6', 3);
        assert.equal(extra.ok, false);
        assert.equal(extra.reason, 'taken');
        assert.equal(lodgeOccupiedCount(state.rooms[0]), 5);
        assert.equal(lodgeBookBlockReason(state.rooms[0], { gender: 'F', bookingOpen: true }), 'full');
        assert.equal(lodgeBookBlockReason(state.rooms[0], {
            gender: 'F',
            bookingOpen: true,
            space: state.rooms[0].spaces[0],
        }), 'taken');
    });

    it('한 학생이 두 자리를 동시에 갖지 못하고, 다른 자리로 옮기면 예전 자리를 비운다', () => {
        const first = book(emptyLodgeState(), 1, '2', 'F', 40, 'r1', 1);
        const again = book(first.state, 1, '2', 'F', first.buyerBong, 'r1b', 1);
        assert.equal(again.ok, false);
        assert.equal(again.reason, 'self');

        const sameRoom = book(first.state, 1, '2', 'F', first.buyerBong, 'r1c', 4);
        assert.equal(sameRoom.ok, true);
        assert.equal(sameRoom.state.rooms[0].spaces[0].owner, null);
        assert.equal(sameRoom.state.rooms[0].spaces[3].owner, '2');
        assert.equal(sameRoom.vacatedSpaceId, 1);

        const moved = book(first.state, 2, '2', 'F', first.buyerBong, 'r2', 2);
        assert.equal(moved.ok, true);
        assert.equal(moved.state.rooms[0].spaces[0].owner, null);
        assert.equal(moved.state.rooms[1].spaces[1].owner, '2');
        assert.equal(moved.vacatedRoomId, 1);
        assert.equal(moved.buyerBong, 30);
        assert.equal(moved.refunds.some((r) => r.kind === 'vacate' && r.amount === 10), true);
        assert.equal(findLodgeOccupancy(moved.state, '2').room.id, 2);
        assert.equal(findLodgeOccupancy(moved.state, '2').space.id, 2);
    });

    it('잔액이 부족하면 거절하고, 같은 구매 번호는 두 번 깎지 않는다', () => {
        const poor = book(emptyLodgeState(), 1, '2', 'F', 5, 'poor');
        assert.equal(poor.ok, false);
        assert.equal(poor.reason, 'funds');

        const first = book(emptyLodgeState(), 1, '2', 'F', 50, 'once', 3);
        const retry = book(first.state, 1, '2', 'F', first.buyerBong, 'once', 3);
        assert.equal(retry.ok, true);
        assert.equal(retry.already, true);
        assert.equal(retry.charge, 0);
        assert.equal(first.state.rooms[0].spaces[2].owner, '2');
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
    it('취소하면 자리를 비우고 낸 봉을 돌려준다', () => {
        const booked = book(emptyLodgeState(), 3, '1', 'M', 30, 'boy-book', 4);
        const cancelled = applyLodgeCancel({
            state: booked.state,
            studentId: '1',
            refundId: 'boy-cancel',
        });
        assert.equal(cancelled.ok, true);
        assert.equal(cancelled.roomId, 3);
        assert.equal(cancelled.spaceId, 4);
        assert.equal(cancelled.state.rooms[2].spaces[3].owner, null);
        assert.deepEqual(cancelled.refunds, [{
            studentId: '1',
            amount: 10,
            roomId: 3,
            spaceId: 4,
            kind: 'cancel',
        }]);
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
    it('마스터는 같은 성별 학생을 특정 자리에 넣고 다른 자리로 옮긴다', () => {
        const assigned = applyLodgeAdminAssign({
            state: emptyLodgeState(),
            roomId: 1,
            spaceId: 3,
            selectedId: '6',
            gender: 'F',
            actionId: 'adm-in',
        });
        assert.equal(assigned.ok, true);
        assert.equal(assigned.kind, 'assign');
        assert.equal(assigned.state.rooms[0].spaces[2].owner, '6');

        const moved = applyLodgeAdminAssign({
            state: assigned.state,
            roomId: 2,
            spaceId: 1,
            selectedId: '6',
            gender: 'F',
            actionId: 'adm-move',
        });
        assert.equal(moved.ok, true);
        assert.equal(moved.kind, 'move');
        assert.equal(moved.movedFromRoomId, 1);
        assert.equal(moved.movedFromSpaceId, 3);
        assert.equal(moved.state.rooms[0].spaces[2].owner, null);
        assert.equal(moved.state.rooms[1].spaces[0].owner, '6');
    });

    it('마스터가 자리가 있는 두 학생을 바꾸면 낸 봉을 그대로 가져간다', () => {
        const a = applyLodgeAdminAssign({
            state: emptyLodgeState(),
            roomId: 1,
            spaceId: 1,
            selectedId: '6',
            gender: 'F',
            actionId: 'adm-a',
        });
        a.state.rooms[0].spaces[0].paid = 8;
        const b = applyLodgeAdminAssign({
            state: a.state,
            roomId: 2,
            spaceId: 5,
            selectedId: '7',
            gender: 'F',
            actionId: 'adm-b',
        });
        b.state.rooms[1].spaces[4].paid = 3;
        const swapped = applyLodgeAdminAssign({
            state: b.state,
            roomId: 2,
            spaceId: 5,
            selectedId: '6',
            gender: 'F',
            actionId: 'adm-swap',
        });
        assert.equal(swapped.ok, true);
        assert.equal(swapped.kind, 'swap');
        assert.equal(swapped.state.rooms[1].spaces[4].owner, '6');
        assert.equal(swapped.state.rooms[1].spaces[4].paid, 8);
        assert.equal(swapped.state.rooms[0].spaces[0].owner, '7');
        assert.equal(swapped.state.rooms[0].spaces[0].paid, 3);
    });

    it('마스터도 잘못된 성별·이미 찬 자리는 거절한다', () => {
        const bad = applyLodgeAdminAssign({
            state: emptyLodgeState(),
            roomId: 1,
            spaceId: 1,
            selectedId: '1',
            gender: 'M',
            actionId: 'adm-bad',
        });
        assert.equal(bad.ok, false);
        assert.equal(bad.reason, 'wrongGender');

        const one = applyLodgeAdminAssign({
            state: emptyLodgeState(),
            roomId: 3,
            spaceId: 2,
            selectedId: '1',
            gender: 'M',
            actionId: 'adm-one',
        });
        const two = applyLodgeAdminAssign({
            state: one.state,
            roomId: 3,
            spaceId: 2,
            selectedId: '4',
            gender: 'M',
            actionId: 'adm-two',
        });
        assert.equal(two.ok, false);
        assert.equal(two.reason, 'taken');
    });

    it('마스터가 내보내면 낸 봉을 돌려준다', () => {
        const booked = book(emptyLodgeState(), 4, '8', 'M', 20, 'own', 2);
        const removed = applyLodgeAdminRemove({
            state: booked.state,
            roomId: 4,
            spaceId: 2,
            studentId: '8',
            actionId: 'adm-out',
        });
        assert.equal(removed.ok, true);
        assert.equal(removed.state.rooms[3].spaces[1].owner, null);
        assert.deepEqual(removed.refunds, [{
            studentId: '8',
            amount: 10,
            roomId: 4,
            spaceId: 2,
            kind: 'remove',
        }]);
    });

    it('방을 닫으면 그 방 학생에게 환불한다', () => {
        const a = book(emptyLodgeState(), 1, '2', 'F', 20, 's1', 1);
        const b = book(a.state, 1, '3', 'F', 20, 's2', 2);
        const closed = applyLodgeSettings({
            state: b.state,
            rooms: [{ id: 1, open: false }],
            batchId: 'close-1',
        });
        assert.equal(closed.state.rooms[0].open, false);
        assert.equal(lodgeOccupiedCount(closed.state.rooms[0]), 0);
        assert.equal(closed.refunds.length, 2);
        assert.equal(closed.refunds[0].kind, 'release');
    });

    it('다음 여행 초기화는 예약을 지우고 환불 목록을 만들지 않는다', () => {
        const booked = book(emptyLodgeState(), 1, '2', 'F', 40, 'trip', 2);
        booked.state.rooms[0].price = 7;
        booked.state.bookingOpen = false;
        const next = resetLodgeForNextTrip(booked.state);
        assert.equal(lodgeOccupiedCount(next.rooms[0]), 0);
        assert.equal(next.rooms[0].spaces.length, 5);
        assert.equal(next.rooms[0].price, 7);
        assert.equal(next.bookingOpen, false);
        assert.equal(next.purchaseHistory.length, 0);
        assert.equal(next.held.length, 0);
        const sum = lodgeSummary(next);
        assert.equal(sum.total, 0);
        assert.equal(sum.bookingOpen, false);
        assert.equal(sum.girlsCapacity, 10);
    });
});
