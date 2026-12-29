import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    BUS_SEAT_COUNT,
    BUS_SEAT_DEFAULT_PRICE,
    applyBusSeatAdminAssign,
    applyBusSeatBulkSettings,
    applyBusSeatPurchase,
    applyBusSeatRelease,
    applyBusSeatWalletChanges,
    busLayoutCells,
    busWideGridArea,
    busSeatOutbidRefund,
    busSeatOwnerOf,
    busSeatStatusLine,
    busSeatSummary,
    busSeatsOwnedBy,
    emptyBusState,
    isBusSeatDisabled,
    minBusSeatBid,
    resetBusAssignees,
    resetBusForNextTrip,
    sanitizeBusState,
    shuffleBusAssignees,
} from './busSeats.js';

describe('45인승 버스 자리', () => {
    it('앞 10열은 4칸+통로, 맨 뒤는 5칸으로 45석을 맞춘다', () => {
        const cells = busLayoutCells();
        const seats = cells.filter((c) => c.kind === 'seat');
        const aisles = cells.filter((c) => c.kind === 'aisle');
        assert.equal(seats.length, BUS_SEAT_COUNT);
        assert.equal(aisles.length, 10);
        assert.equal(seats[0].no, 1);
        assert.equal(seats[seats.length - 1].no, 45);
        const lastRow = cells.filter((c) => c.row === 10);
        assert.equal(lastRow.filter((c) => c.kind === 'seat').length, 5);
        assert.equal(emptyBusState().seats.length, 45);
        const first = seats[0];
        const last = seats[seats.length - 1];
        assert.deepEqual(busWideGridArea(first), { column: 1, row: 5 });
        assert.deepEqual(busWideGridArea({ row: 0, col: 4 }), { column: 1, row: 1 });
        assert.deepEqual(busWideGridArea(last), { column: 11, row: 1 });
        assert.deepEqual(busWideGridArea({ row: 10, col: 0 }), { column: 11, row: 5 });
        const aisle = aisles[0];
        assert.deepEqual(busWideGridArea(aisle), { column: 1, row: 3 });
        const areas = cells.map((c) => {
            const a = busWideGridArea(c);
            assert.ok(a.column >= 1 && a.column <= 11);
            assert.ok(a.row >= 1 && a.row <= 5);
            return `${a.column},${a.row}`;
        });
        assert.equal(new Set(areas).size, cells.length);
    });

    it('비활성 자리와 위험한 학번을 버린다', () => {
        const dirty = sanitizeBusState({
            seats: [
                { id: 0, assignee: 'gm', hidden: true, locked: false, owner: 'gm', paid: 9 },
                { id: 1, assignee: '7', hidden: false, locked: true, price: 25, owner: '7', paid: 30 },
                { id: 99, assignee: 'hack' },
            ],
        });
        assert.equal(dirty.seats.length, 45);
        assert.equal(isBusSeatDisabled(dirty.seats[0]), true);
        assert.equal(dirty.seats[0].assignee, null);
        assert.equal(dirty.seats[0].owner, null);
        assert.equal(dirty.seats[0].paid, 0);
        const keptHidden = sanitizeBusState({
            seats: [{ id: 0, hidden: true, owner: '4', paid: 22, price: 10 }],
        });
        assert.equal(keptHidden.seats[0].hidden, true);
        assert.equal(keptHidden.seats[0].owner, '4');
        assert.equal(keptHidden.seats[0].paid, 22);
        assert.equal(dirty.seats[1].assignee, '7');
        assert.equal(dirty.seats[1].owner, '7');
        assert.equal(dirty.seats[1].paid, 30);
        assert.equal(dirty.seats[1].price, 25);
        assert.equal(dirty.seats[1].locked, true);
        assert.equal(dirty.seats[2].assignee, null);
        assert.equal(dirty.seats[2].price, BUS_SEAT_DEFAULT_PRICE);
    });

    it('고정 자리는 남기고 나머지만 랜덤 뽑기한다', () => {
        const base = emptyBusState();
        base.seats[0].locked = true;
        base.seats[0].assignee = '1';
        base.seats[1].hidden = true;
        base.seats[1].locked = true;
        let i = 0;
        const rng = () => {
            i += 1;
            return (i % 10) / 10;
        };
        const drawn = shuffleBusAssignees(base, ['1', '2', '3'], rng);
        assert.equal(drawn.state.seats[0].assignee, '1');
        assert.equal(drawn.state.seats[1].assignee, null);
        assert.equal(drawn.kept, 1);
        assert.equal(drawn.placed, 2);
        const names = drawn.state.seats.map((s) => s.assignee).filter(Boolean).sort();
        assert.deepEqual(names, ['1', '2', '3']);
        const cleared = resetBusAssignees(drawn.state);
        assert.equal(cleared.seats[0].assignee, null);
        assert.equal(cleared.seats[1].hidden, true);
        const sum = busSeatSummary(cleared);
        assert.equal(sum.total, 45);
        assert.equal(sum.hidden, 1);
        assert.equal(sum.active, 44);
    });
});

describe('버스 자리 구입·입찰 환불', () => {
    it('빈 자리는 기본가 이상으로 사고, 같은 가격 재입찰은 거절한다', () => {
        const first = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 0,
            buyerId: '1',
            bid: BUS_SEAT_DEFAULT_PRICE,
            buyerBong: 100,
            purchaseId: 'buy-a',
        });
        assert.equal(first.ok, true);
        assert.equal(first.state.seats[0].owner, '1');
        assert.equal(first.state.seats[0].paid, 10);
        assert.equal(first.buyerBong, 90);
        assert.equal(minBusSeatBid(first.state.seats[0]), 11);

        const same = applyBusSeatPurchase({
            state: first.state,
            seatId: 0,
            buyerId: '2',
            bid: 10,
            buyerBong: 50,
            purchaseId: 'buy-b',
        });
        assert.equal(same.ok, false);
        assert.equal(same.reason, 'low');
        assert.equal(same.minBid, 11);
        assert.equal(same.occupied, true);
        assert.equal(first.state.seats[0].owner, '1');

        const cheaper = applyBusSeatPurchase({
            state: first.state,
            seatId: 0,
            buyerId: '2',
            bid: 9,
            buyerBong: 50,
            purchaseId: 'buy-cheap',
        });
        assert.equal(cheaper.ok, false);
        assert.equal(cheaper.reason, 'low');
        assert.equal(cheaper.minBid, 11);
        assert.equal(first.state.seats[0].owner, '1');
        assert.equal(first.state.seats[0].paid, 10);

        const higher = applyBusSeatPurchase({
            state: first.state,
            seatId: 0,
            buyerId: '2',
            bid: 11,
            buyerBong: 50,
            purchaseId: 'buy-higher',
        });
        assert.equal(higher.ok, true);
        assert.equal(higher.state.seats[0].owner, '2');
        assert.equal(higher.state.seats[0].paid, 11);
        assert.deepEqual(higher.refunds, [{ studentId: '1', amount: 10, seatId: 0, kind: 'outbid' }]);
    });

    it('더 높은 가격이면 구매자가 바뀌고 기존 구매자는 낸 봉만 돌려받는다', () => {
        const first = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 3,
            buyerId: '1',
            bid: 10,
            buyerBong: 40,
            purchaseId: 'p1',
        });
        const second = applyBusSeatPurchase({
            state: first.state,
            seatId: 3,
            buyerId: '2',
            bid: 18,
            buyerBong: 20,
            purchaseId: 'p2',
        });
        assert.equal(second.ok, true);
        assert.equal(second.state.seats[3].owner, '2');
        assert.equal(second.state.seats[3].paid, 18);
        assert.equal(second.prevOwner, '1');
        assert.deepEqual(second.refunds, [{ studentId: '1', amount: 10, seatId: 3, kind: 'outbid' }]);
        assert.equal(second.buyerBong, 2);

        const wallets = applyBusSeatWalletChanges({
            buyerId: '2',
            buyerBong: 20,
            charge: second.charge,
            refunds: second.refunds,
            otherBongs: { 1: 30 },
        });
        assert.equal(wallets['2'], 2);
        assert.equal(wallets['1'], 40);
        assert.equal(wallets['1'] + wallets['2'], 42);
    });

    it('같은 자리를 다시 사려는 본인과 잔액 부족은 거절한다', () => {
        const owned = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 1,
            buyerId: '5',
            bid: 12,
            buyerBong: 12,
            purchaseId: 'me',
        });
        const self = applyBusSeatPurchase({
            state: owned.state,
            seatId: 1,
            buyerId: '5',
            bid: 20,
            buyerBong: 100,
            purchaseId: 'me2',
        });
        assert.equal(self.ok, false);
        assert.equal(self.reason, 'self');

        const poor = applyBusSeatPurchase({
            state: owned.state,
            seatId: 1,
            buyerId: '8',
            bid: 13,
            buyerBong: 12,
            purchaseId: 'poor',
        });
        assert.equal(poor.ok, false);
        assert.equal(poor.reason, 'funds');
        assert.equal(owned.state.seats[1].owner, '5');
        assert.equal(owned.state.seats[1].paid, 12);
    });

    it('한 학생이 빈 자리를 더 사면 예전 자리는 그대로 두고 봉만 추가로 낸다', () => {
        const a = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 0,
            buyerId: '3',
            bid: 10,
            buyerBong: 30,
            purchaseId: 's0',
        });
        const b = applyBusSeatPurchase({
            state: a.state,
            seatId: 2,
            buyerId: '3',
            bid: 15,
            buyerBong: a.buyerBong,
            purchaseId: 's2',
        });
        assert.equal(b.ok, true);
        assert.equal(b.state.seats[0].owner, '3');
        assert.equal(b.state.seats[0].paid, 10);
        assert.equal(b.state.seats[0].assignee, '3');
        assert.equal(b.state.seats[2].owner, '3');
        assert.equal(b.state.seats[2].paid, 15);
        assert.equal(b.buyerBong, 5);
        assert.equal(b.charge, 15);
        assert.equal(b.refunds.length, 0);
        assert.deepEqual(b.vacatedSeatIds, []);
        const mine = busSeatsOwnedBy(b.state, '3').map((s) => s.id);
        assert.deepEqual(mine, [0, 2]);
        assert.equal(busSeatOwnerOf(b.state, '3').id, 0);
        const wallets = applyBusSeatWalletChanges({
            buyerId: '3',
            buyerBong: a.buyerBong,
            charge: b.charge,
            refunds: b.refunds,
        });
        assert.equal(wallets['3'], 5);
        const sum = busSeatSummary(b.state);
        assert.equal(sum.owned, 2);
        assert.equal(sum.buyers, 1);
        assert.equal(sum.filled, 2);
        assert.equal(sum.seated, 1);
        assert.equal(busSeatStatusLine(b.state), '활성 45석 · 구입 2석(1명) · 앉은 1명(2석) · 고정 0석 · 비활성 0석');
    });

    it('같은 구매 번호는 두 번 깎이지 않는다', () => {
        const first = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 4,
            buyerId: '9',
            bid: 10,
            buyerBong: 50,
            purchaseId: 'once',
        });
        const retry = applyBusSeatPurchase({
            state: first.state,
            seatId: 4,
            buyerId: '9',
            bid: 10,
            buyerBong: first.buyerBong,
            purchaseId: 'once',
        });
        assert.equal(retry.ok, true);
        assert.equal(retry.already, true);
        assert.equal(retry.charge, 0);
        assert.equal(retry.buyerBong, 40);
        assert.equal(retry.refunds.length, 0);
        assert.equal(first.state.seats[4].paid, 10);
    });

    it('빈 자리·본인 자리·낸 봉이 없는 자리는 입찰 환불 대상이 아니다', () => {
        const empty = emptyBusState().seats[0];
        assert.equal(busSeatOutbidRefund(empty, '2'), null);

        const owned = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 2,
            buyerId: '4',
            bid: 10,
            buyerBong: 20,
            purchaseId: 'own-2',
        });
        assert.deepEqual(
            busSeatOutbidRefund(owned.state.seats[2], '7'),
            { studentId: '4', amount: 10, seatId: 2, kind: 'outbid' },
        );
        assert.equal(busSeatOutbidRefund(owned.state.seats[2], '4'), null);

        const bought = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 5,
            buyerId: '8',
            bid: 10,
            buyerBong: 20,
            purchaseId: 'paid-then-replace',
        });
        const assigned = applyBusSeatAdminAssign({
            state: bought.state,
            seatId: 5,
            selectedId: '9',
            actionId: 'admin-free',
        });
        assert.equal(assigned.state.seats[5].owner, '9');
        assert.equal(assigned.state.seats[5].paid, 0);
        assert.equal(busSeatOutbidRefund(assigned.state.seats[5], '1'), null);

        const taken = applyBusSeatPurchase({
            state: assigned.state,
            seatId: 5,
            buyerId: '1',
            bid: 1,
            buyerBong: 10,
            purchaseId: 'take-free',
        });
        assert.equal(taken.ok, true);
        assert.equal(taken.state.seats[5].owner, '1');
        assert.equal(taken.refunds.length, 0);
        const wallets = applyBusSeatWalletChanges({
            buyerId: '1',
            buyerBong: 10,
            charge: taken.charge,
            refunds: taken.refunds,
            otherBongs: { 9: 3 },
        });
        assert.equal(wallets['1'], 9);
        assert.equal(wallets['9'], undefined);
    });

    it('입찰로 자리를 넘긴 뒤 같은 구매 번호는 원래 주인에게 다시 환불하지 않는다', () => {
        const first = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 9,
            buyerId: '2',
            bid: 12,
            buyerBong: 40,
            purchaseId: 'owner-first',
        });
        const outbid = applyBusSeatPurchase({
            state: first.state,
            seatId: 9,
            buyerId: '6',
            bid: 20,
            buyerBong: 30,
            purchaseId: 'outbid-once',
        });
        assert.equal(outbid.ok, true);
        assert.deepEqual(outbid.refunds, [{ studentId: '2', amount: 12, seatId: 9, kind: 'outbid' }]);

        const retry = applyBusSeatPurchase({
            state: outbid.state,
            seatId: 9,
            buyerId: '6',
            bid: 20,
            buyerBong: outbid.buyerBong,
            purchaseId: 'outbid-once',
        });
        assert.equal(retry.ok, true);
        assert.equal(retry.already, true);
        assert.equal(retry.charge, 0);
        assert.equal(retry.refunds.length, 0);
        assert.equal(retry.state.seats[9].owner, '6');
        assert.equal(retry.state.seats[9].paid, 20);

        const wallets = applyBusSeatWalletChanges({
            buyerId: '6',
            buyerBong: 30,
            charge: retry.charge,
            refunds: retry.refunds,
            otherBongs: { 2: 28 },
        });
        assert.equal(wallets['6'], 30);
        assert.equal(wallets['2'], undefined);
    });

    it('빈 자리를 처음 사면 환불 목록이 비고 구매자만 낸다', () => {
        const bought = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 0,
            buyerId: '3',
            bid: 10,
            buyerBong: 15,
            purchaseId: 'fresh',
        });
        assert.equal(bought.ok, true);
        assert.equal(bought.prevOwner, null);
        assert.equal(bought.refunds.length, 0);
        const wallets = applyBusSeatWalletChanges({
            buyerId: '3',
            buyerBong: 15,
            charge: bought.charge,
            refunds: bought.refunds,
        });
        assert.deepEqual(wallets, { 3: 5 });
    });

    it('비우면 기존 구매자에게 paid만 환불한다', () => {
        const bought = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 6,
            buyerId: '4',
            bid: 22,
            buyerBong: 22,
            purchaseId: 'own',
        });
        const released = applyBusSeatRelease({
            state: bought.state,
            seatId: 6,
            hidden: true,
            refundId: 'rel-1',
        });
        assert.equal(released.ok, true);
        assert.equal(released.state.seats[6].hidden, true);
        assert.equal(released.state.seats[6].owner, null);
        assert.equal(released.state.seats[6].paid, 0);
        assert.deepEqual(released.refunds, [{ studentId: '4', amount: 22, seatId: 6, kind: 'release' }]);
        const again = applyBusSeatRelease({
            state: released.state,
            seatId: 6,
            hidden: true,
            refundId: 'rel-1',
        });
        assert.equal(again.already, true);
        assert.equal(again.refunds.length, 0);
    });

    it('뽑기와 초기화는 구입한 주인을 지우지 않는다', () => {
        const bought = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 0,
            buyerId: '1',
            bid: 10,
            buyerBong: 10,
            purchaseId: 'keep',
        });
        const drawn = shuffleBusAssignees(bought.state, ['1', '2']);
        assert.equal(drawn.state.seats[0].owner, '1');
        assert.equal(drawn.state.seats[0].assignee, '1');
        assert.equal(drawn.state.seats[0].paid, 10);
        assert.equal(drawn.kept, 1);
        const names = drawn.state.seats.map((s) => s.assignee).filter(Boolean).sort();
        assert.deepEqual(names, ['1', '2']);
        const cleared = resetBusAssignees(drawn.state);
        assert.equal(cleared.seats[0].owner, '1');
        assert.equal(cleared.seats[0].assignee, '1');
        assert.equal(cleared.seats[0].paid, 10);
        const sum = busSeatSummary(cleared);
        assert.equal(sum.owned, 1);
    });

    it('한 번에 활성·가격을 맞추고 비활성 자리는 낸 봉을 환불한다', () => {
        const bought = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 1,
            buyerId: '6',
            bid: 20,
            buyerBong: 20,
            purchaseId: 'bulk-own',
        });
        const bulk = applyBusSeatBulkSettings({
            state: bought.state,
            batchId: 'bulk-1',
            updates: [
                { id: 0, hidden: true, price: 7 },
                { id: 1, hidden: true, price: 12 },
                { id: 2, hidden: false, price: 15 },
            ],
        });
        assert.equal(bulk.ok, true);
        assert.equal(bulk.state.seats[0].hidden, true);
        assert.equal(bulk.state.seats[0].price, 7);
        assert.equal(bulk.state.seats[1].owner, null);
        assert.equal(bulk.state.seats[1].paid, 0);
        assert.equal(bulk.state.seats[2].price, 15);
        assert.deepEqual(bulk.refunds, [{ studentId: '6', amount: 20, seatId: 1, kind: 'release' }]);
        const again = applyBusSeatBulkSettings({
            state: bulk.state,
            batchId: 'bulk-1',
            updates: [{ id: 1, hidden: true, price: 12 }],
        });
        assert.equal(again.refunds.length, 0);
    });

    it('다음 여행 완전 초기화는 구입을 지우고 환불 목록을 만들지 않는다', () => {
        const bought = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 3,
            buyerId: '4',
            bid: 40,
            buyerBong: 80,
            purchaseId: 'buy-trip',
        });
        bought.state.seats[5].hidden = true;
        bought.state.seats[5].price = 7;
        const next = resetBusForNextTrip(bought.state);
        assert.equal(next.seats[3].owner, null);
        assert.equal(next.seats[3].paid, 0);
        assert.equal(next.seats[3].assignee, null);
        assert.equal(next.seats[5].hidden, true);
        assert.equal(next.seats[5].price, 7);
        assert.equal(next.purchaseHistory.length, 0);
        const sum = busSeatSummary(next);
        assert.equal(sum.owned, 0);
        assert.equal(sum.filled, 0);
        assert.equal(sum.hidden, 1);
    });
});

describe('마스터 버스 자리 비우기·구매자 변경', () => {
    function ownedBoard() {
        const huntae = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 11,
            buyerId: '12',
            bid: 18,
            buyerBong: 50,
            purchaseId: 'buy-12',
        });
        return applyBusSeatPurchase({
            state: huntae.state,
            seatId: 7,
            buyerId: '8',
            bid: 14,
            buyerBong: 40,
            purchaseId: 'buy-8',
        });
    }

    it('구매 자리를 비우면 낸 봉만 환불한다', () => {
        const board = ownedBoard();
        const vacated = applyBusSeatAdminAssign({
            state: board.state,
            seatId: 11,
            selectedId: '',
            actionId: 'adm-vacate',
        });
        assert.equal(vacated.ok, true);
        assert.equal(vacated.kind, 'vacate');
        assert.equal(vacated.state.seats[11].owner, null);
        assert.equal(vacated.state.seats[11].paid, 0);
        assert.equal(vacated.state.seats[11].assignee, null);
        assert.equal(vacated.state.seats[7].owner, '8');
        assert.deepEqual(vacated.refunds, [{ studentId: '12', amount: 18, seatId: 11, kind: 'vacate' }]);
        const again = applyBusSeatAdminAssign({
            state: vacated.state,
            seatId: 11,
            selectedId: '',
            actionId: 'adm-vacate',
        });
        assert.equal(again.already, true);
        assert.equal(again.refunds.length, 0);
    });

    it('빈 자리로 옮기면 paid를 가져가고 환불하지 않는다', () => {
        const board = ownedBoard();
        const moved = applyBusSeatAdminAssign({
            state: board.state,
            seatId: 20,
            selectedId: '12',
            actionId: 'adm-move',
        });
        assert.equal(moved.ok, true);
        assert.equal(moved.kind, 'move');
        assert.equal(moved.movedFromSeatId, 11);
        assert.equal(moved.state.seats[20].owner, '12');
        assert.equal(moved.state.seats[20].paid, 18);
        assert.equal(moved.state.seats[20].assignee, '12');
        assert.equal(moved.state.seats[11].owner, null);
        assert.equal(moved.state.seats[11].paid, 0);
        assert.equal(moved.state.seats[7].owner, '8');
        assert.equal(moved.refunds.length, 0);
    });

    it('두 구매자 자리를 맞바꾸면 각자 낸 봉을 들고 간다', () => {
        const board = ownedBoard();
        const swapped = applyBusSeatAdminAssign({
            state: board.state,
            seatId: 11,
            selectedId: '8',
            actionId: 'adm-swap',
        });
        assert.equal(swapped.ok, true);
        assert.equal(swapped.kind, 'swap');
        assert.equal(swapped.state.seats[11].owner, '8');
        assert.equal(swapped.state.seats[11].paid, 14);
        assert.equal(swapped.state.seats[7].owner, '12');
        assert.equal(swapped.state.seats[7].paid, 18);
        assert.equal(swapped.refunds.length, 0);
    });

    it('구입 자리가 없는 학생으로 바꾸면 기존 구매자에게 환불한다', () => {
        const board = ownedBoard();
        const replaced = applyBusSeatAdminAssign({
            state: board.state,
            seatId: 7,
            selectedId: '1',
            actionId: 'adm-replace',
        });
        assert.equal(replaced.ok, true);
        assert.equal(replaced.kind, 'replace');
        assert.equal(replaced.state.seats[7].owner, '1');
        assert.equal(replaced.state.seats[7].paid, 0);
        assert.deepEqual(replaced.refunds, [{ studentId: '8', amount: 14, seatId: 7, kind: 'replace' }]);
        assert.equal(replaced.state.seats[11].owner, '12');
    });

    it('여러 자리를 가진 학생을 다른 칸에 앉혀도 구입한 자리는 옮기지 않는다', () => {
        let state = emptyBusState();
        state = applyBusSeatPurchase({
            state,
            seatId: 1,
            buyerId: '4',
            bid: 10,
            buyerBong: 40,
            purchaseId: 'm1',
        }).state;
        state = applyBusSeatPurchase({
            state,
            seatId: 2,
            buyerId: '4',
            bid: 10,
            buyerBong: 30,
            purchaseId: 'm2',
        }).state;
        const seated = applyBusSeatAdminAssign({
            state,
            seatId: 9,
            selectedId: '4',
            actionId: 'adm-multi-assign',
        });
        assert.equal(seated.ok, true);
        assert.equal(seated.kind, 'assign');
        assert.equal(seated.otherOwnedCount, 2);
        assert.equal(seated.state.seats[9].owner, null);
        assert.equal(seated.state.seats[9].assignee, '4');
        assert.equal(seated.state.seats[1].owner, '4');
        assert.equal(seated.state.seats[1].paid, 10);
        assert.equal(seated.state.seats[2].owner, '4');
        assert.equal(seated.state.seats[2].paid, 10);
        assert.equal(seated.refunds.length, 0);

        const withOther = applyBusSeatPurchase({
            state,
            seatId: 7,
            buyerId: '8',
            bid: 14,
            buyerBong: 40,
            purchaseId: 'm8',
        });
        const replaced = applyBusSeatAdminAssign({
            state: withOther.state,
            seatId: 7,
            selectedId: '4',
            actionId: 'adm-multi-replace',
        });
        assert.equal(replaced.kind, 'replace');
        assert.equal(replaced.otherOwnedCount, 2);
        assert.equal(replaced.state.seats[7].owner, '4');
        assert.equal(replaced.state.seats[7].paid, 0);
        assert.equal(replaced.state.seats[1].owner, '4');
        assert.equal(replaced.state.seats[2].owner, '4');
        assert.deepEqual(replaced.refunds, [{ studentId: '8', amount: 14, seatId: 7, kind: 'replace' }]);
    });

    it('주인이 없는 자리는 뽑기 앉히기만 한다', () => {
        const assigned = applyBusSeatAdminAssign({
            state: emptyBusState(),
            seatId: 3,
            selectedId: '5',
            actionId: 'adm-assign',
        });
        assert.equal(assigned.ok, true);
        assert.equal(assigned.kind, 'assign');
        assert.equal(assigned.state.seats[3].owner, null);
        assert.equal(assigned.state.seats[3].assignee, '5');
        assert.equal(assigned.refunds.length, 0);
    });

    it('비활성 자리를 다시 켜도 구매자와 낸 봉을 유지한다', () => {
        const hiddenKeep = sanitizeBusState({
            seats: [{ id: 0, hidden: true, owner: '12', paid: 18, price: 10 }],
        });
        const opened = applyBusSeatAdminAssign({
            state: hiddenKeep,
            seatId: 0,
            selectedId: '12',
            actionId: 'adm-unhide',
        });
        assert.equal(opened.ok, true);
        assert.equal(opened.kind, 'keep');
        assert.equal(opened.state.seats[0].hidden, false);
        assert.equal(opened.state.seats[0].owner, '12');
        assert.equal(opened.state.seats[0].paid, 18);
        assert.equal(opened.refunds.length, 0);
    });
});

describe('한 학생의 버스 자리 추가 구입', () => {
    function twoSeats() {
        const first = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 4,
            buyerId: '3',
            bid: 10,
            buyerBong: 40,
            purchaseId: 'legacy-buy',
        });
        return applyBusSeatPurchase({
            state: first.state,
            seatId: 8,
            buyerId: '3',
            bid: 12,
            buyerBong: first.buyerBong,
            purchaseId: 'extra-buy',
        });
    }

    it('잔액이 모자라면 가진 자리와 빈 자리를 그대로 둔다', () => {
        const held = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 4,
            buyerId: '3',
            bid: 10,
            buyerBong: 16,
            purchaseId: 'held',
        });
        const poor = applyBusSeatPurchase({
            state: held.state,
            seatId: 8,
            buyerId: '3',
            bid: 10,
            buyerBong: held.buyerBong,
            purchaseId: 'poor-extra',
        });
        assert.equal(poor.ok, false);
        assert.equal(poor.reason, 'funds');
        assert.equal(poor.need, 10);
        assert.equal(poor.wallet, 6);
        assert.equal(poor.credit, 0);
        assert.equal(held.state.seats[4].owner, '3');
        assert.equal(held.state.seats[4].paid, 10);
        assert.equal(held.state.seats[8].owner, null);
        assert.equal(held.state.seats[8].paid, 0);
    });

    it('이미 팔린 자리는 더 높은 금액이 아니면 덮지 않는다', () => {
        const mine = applyBusSeatPurchase({
            state: emptyBusState(),
            seatId: 1,
            buyerId: '3',
            bid: 10,
            buyerBong: 50,
            purchaseId: 'mine',
        });
        const theirs = applyBusSeatPurchase({
            state: mine.state,
            seatId: 6,
            buyerId: '9',
            bid: 15,
            buyerBong: 30,
            purchaseId: 'theirs',
        });
        const low = applyBusSeatPurchase({
            state: theirs.state,
            seatId: 6,
            buyerId: '3',
            bid: 15,
            buyerBong: mine.buyerBong,
            purchaseId: 'too-low',
        });
        assert.equal(low.ok, false);
        assert.equal(low.reason, 'low');
        assert.equal(low.minBid, 16);
        assert.equal(theirs.state.seats[6].owner, '9');
        assert.equal(theirs.state.seats[6].paid, 15);
        assert.equal(theirs.state.seats[1].owner, '3');
        assert.equal(theirs.state.seats[1].paid, 10);

        const taken = applyBusSeatPurchase({
            state: theirs.state,
            seatId: 6,
            buyerId: '3',
            bid: 16,
            buyerBong: mine.buyerBong,
            purchaseId: 'outbid-keep',
        });
        assert.equal(taken.ok, true);
        assert.equal(taken.state.seats[6].owner, '3');
        assert.equal(taken.state.seats[6].paid, 16);
        assert.equal(taken.state.seats[1].owner, '3');
        assert.equal(taken.state.seats[1].paid, 10);
        assert.equal(taken.buyerBong, 24);
        assert.deepEqual(taken.refunds, [{ studentId: '9', amount: 15, seatId: 6, kind: 'outbid' }]);
        const wallets = applyBusSeatWalletChanges({
            buyerId: '3',
            buyerBong: 40,
            charge: taken.charge,
            refunds: taken.refunds,
            otherBongs: { 9: 15 },
        });
        assert.equal(wallets['3'], 24);
        assert.equal(wallets['9'], 30);
    });

    it('예전에 자리 하나만 산 문서를 그대로 읽고 그 자리를 유지한 채 빈 자리를 더 산다', () => {
        const legacy = sanitizeBusState({
            seats: [{ id: 4, owner: '3', assignee: '3', paid: 10, price: 10, hidden: false, locked: false }],
            purchaseHistory: [{ id: 'legacy-buy', studentId: '3', seatId: 4, price: 10, kind: 'buy', at: 10 }],
        });
        assert.equal(legacy.seats.length, 45);
        assert.equal(legacy.seats[4].owner, '3');
        assert.equal(legacy.seats[4].paid, 10);
        assert.equal(legacy.purchaseHistory.length, 1);
        assert.equal(busSeatsOwnedBy(legacy, '3').length, 1);
        assert.equal(busSeatStatusLine(legacy), '활성 45석 · 구입 1석 · 앉은 1명 · 고정 0석 · 비활성 0석');

        const extra = applyBusSeatPurchase({
            state: legacy,
            seatId: 8,
            buyerId: '3',
            bid: 10,
            buyerBong: 25,
            purchaseId: 'extra-buy',
        });
        assert.equal(extra.ok, true);
        assert.equal(extra.state.seats[4].owner, '3');
        assert.equal(extra.state.seats[4].paid, 10);
        assert.equal(extra.state.seats[8].owner, '3');
        assert.equal(extra.state.seats[8].paid, 10);
        assert.equal(extra.state.purchaseHistory.length, 2);
        assert.equal(extra.state.purchaseHistory[0].id, 'legacy-buy');
        assert.equal(extra.buyerBong, 15);
    });

    it('추가 구입 뒤 한 자리만 해제·환불해도 나머지 자리는 남는다', () => {
        const held = twoSeats();
        const released = applyBusSeatRelease({
            state: held.state,
            seatId: 4,
            hidden: true,
            refundId: 'rel-one',
        });
        assert.equal(released.ok, true);
        assert.equal(released.state.seats[4].owner, null);
        assert.equal(released.state.seats[4].paid, 0);
        assert.equal(released.state.seats[4].hidden, true);
        assert.equal(released.state.seats[8].owner, '3');
        assert.equal(released.state.seats[8].paid, 12);
        assert.deepEqual(released.refunds, [{ studentId: '3', amount: 10, seatId: 4, kind: 'release' }]);

        const vacated = applyBusSeatAdminAssign({
            state: released.state,
            seatId: 8,
            selectedId: '',
            actionId: 'vacate-one',
        });
        assert.equal(vacated.kind, 'vacate');
        assert.equal(vacated.state.seats[8].owner, null);
        assert.equal(vacated.state.seats[8].paid, 0);
        assert.deepEqual(vacated.refunds, [{ studentId: '3', amount: 12, seatId: 8, kind: 'vacate' }]);
        assert.equal(busSeatsOwnedBy(released.state, '3').length, 1);
    });

    it('뽑기 자리는 구입하면 비우지만, 돈을 낸 다른 자리는 남긴다', () => {
        const board = emptyBusState();
        board.seats[0].assignee = '3';
        const bought = applyBusSeatPurchase({
            state: board,
            seatId: 5,
            buyerId: '3',
            bid: 10,
            buyerBong: 20,
            purchaseId: 'from-draw',
        });
        assert.equal(bought.ok, true);
        assert.equal(bought.state.seats[0].assignee, null);
        assert.equal(bought.state.seats[0].owner, null);
        assert.equal(bought.state.seats[5].owner, '3');
        const again = applyBusSeatPurchase({
            state: bought.state,
            seatId: 6,
            buyerId: '3',
            bid: 10,
            buyerBong: bought.buyerBong,
            purchaseId: 'second',
        });
        assert.equal(again.state.seats[5].owner, '3');
        assert.equal(again.state.seats[5].assignee, '3');
        assert.equal(again.state.seats[6].owner, '3');
    });

    it('여러 자리를 산 학생은 뽑기에서 빠지고, 여행 초기화는 그 자리를 모두 비운다', () => {
        const held = twoSeats();
        const drawn = shuffleBusAssignees(held.state, ['3', '7']);
        assert.equal(drawn.kept, 2);
        assert.equal(drawn.state.seats[4].owner, '3');
        assert.equal(drawn.state.seats[8].owner, '3');
        assert.equal(drawn.state.seats[4].assignee, '3');
        assert.equal(drawn.state.seats[8].assignee, '3');
        const names = drawn.state.seats.map((s) => s.assignee).filter(Boolean);
        assert.equal(names.filter((id) => id === '3').length, 2);
        assert.equal(names.includes('7'), true);
        const next = resetBusForNextTrip(drawn.state);
        assert.equal(next.seats[4].owner, null);
        assert.equal(next.seats[8].owner, null);
        assert.equal(next.purchaseHistory.length, 0);
        assert.equal(busSeatSummary(next).owned, 0);
    });

    it('비활성으로 가린 자리 하나만 환불하고 같은 학생의 다른 자리는 남긴다', () => {
        const held = twoSeats();
        const bulk = applyBusSeatBulkSettings({
            state: held.state,
            batchId: 'hide-one',
            updates: [{ id: 4, hidden: true, price: 10 }],
        });
        assert.deepEqual(bulk.refunds, [{ studentId: '3', amount: 10, seatId: 4, kind: 'release' }]);
        assert.equal(bulk.state.seats[8].owner, '3');
        assert.equal(bulk.state.seats[8].paid, 12);
        assert.equal(busSeatsOwnedBy(bulk.state, '3').map((s) => s.id).join(','), '8');
    });
});

describe('버스 자리 구입 화면·저장', () => {
    it('구입 트랜잭션이 원래 주인 지갑에 환불을 적고 버전은 v2.28 이상이다', () => {
        const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../sambongWorld.js'), 'utf8');
        const start = src.indexOf('window.buyBusSeat = async function');
        const end = src.indexOf('window.openBusSeatAdmin = async function');
        assert.ok(start > 0, 'buyBusSeat 핸들러가 있어야 합니다');
        assert.ok(end > start, 'buyBusSeat 다음에 관리 화면이 있어야 합니다');
        const body = src.slice(start, end);
        assert.match(body, /busSeatOutbidRefund/);
        assert.match(body, /applyBusSeatWalletChanges/);
        assert.match(body, /busSeatRefund/);
        assert.match(body, /기존 구매자/);
        assert.match(src, /maybeShowBusSeatRefundNotice/);
        assert.match(src, /APP_VERSION = 'v2\.(2[89]|[3-9]\d)'/);
        const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../index.html'), 'utf8');
        assert.match(html, /원래 주인은 그 자리에 냈던 봉을 그대로 돌려받습니다/);
        assert.match(html, /기존 가격보다 반드시 더 비싸야 살 수 있고/);
        assert.match(html, /id="busSeatRefundHint"/);
        assert.match(body, /customPrompt\(hint, 'number'/);
        assert.match(body, /min: minBid/);
        assert.match(src, /이미 팔린 자리는 기존 가격보다 더 비싸야 합니다/);
    });
});
