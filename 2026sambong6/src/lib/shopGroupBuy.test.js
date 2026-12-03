import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    applyContributeToMap,
    applyRefundToMap,
    buildSanitizedContributionsMap,
    calcShopGroupBuyRefund,
    canSettleShopGroupBuy,
    parsePositiveIntAmount,
    planShopGroupBuyContribute,
    planShopGroupBuyRefund,
    remainingGroupBuyAmount,
    shopGroupBuySettleExtra,
    studentBongLogPatch,
    sumGroupBuyContributions,
    toNaturalContribution,
} from './shopGroupBuy.js';
import { createOnceGuard } from './bongLedger.js';

describe('공동구매 구매처리', () => {
    it('모금액이 있으면 목표 전이라도 구매처리할 수 있다', () => {
        assert.equal(toNaturalContribution(12.4), 12);
        assert.equal(sumGroupBuyContributions({ '1': 20, '2': 15, gm: 9 }), 35);
        assert.equal(canSettleShopGroupBuy(0).ok, false);
        assert.equal(canSettleShopGroupBuy(120).ok, true);
        assert.equal(canSettleShopGroupBuy(120).total, 120);
        const extra = shopGroupBuySettleExtra(1700000000000, 120, {
            note: '체육시간 이미 구매',
            actor: 'migration',
            contributions: { '1': 80, '2': 40 },
        });
        assert.equal(extra.lastSettleOriginalTotal, 120);
        assert.equal(extra.lastSettleBy, 'migration');
        assert.equal(extra.lastSettleContributions['1'], 80);
    });
});

describe('공동구매 입금 검사', () => {
    it('자연수만 받고 잔액·남은 목표보다 크면 거절한다', () => {
        assert.equal(parsePositiveIntAmount('7'), 7);
        assert.equal(parsePositiveIntAmount(7.5), 0);
        assert.equal(parsePositiveIntAmount(-3), 0);
        assert.equal(planShopGroupBuyContribute({ amount: 10, balance: 40, remaining: 30 }).pay, 10);
        assert.equal(planShopGroupBuyContribute({ amount: 10, balance: 40, remaining: 30 }).nextBalance, 30);
        assert.equal(planShopGroupBuyContribute({ amount: 10, balance: 8, remaining: 30 }).reason, 'balance');
        assert.equal(planShopGroupBuyContribute({ amount: 10, balance: 40, remaining: 4 }).reason, 'remaining');
        assert.equal(planShopGroupBuyContribute({ amount: 10, balance: 40, remaining: 0 }).reason, 'full');
        assert.equal(planShopGroupBuyContribute({ amount: 0, balance: 40, remaining: 30 }).reason, 'invalid');
        assert.equal(remainingGroupBuyAmount(100, { 1: 40, 2: 25 }), 35);
    });
    it('조용히 줄이지 않고 입력한 금액 그대로만 모금에 더한다', () => {
        const plan = planShopGroupBuyContribute({ amount: 12, balance: 20, remaining: 12 });
        assert.equal(plan.ok, true);
        const next = applyContributeToMap({ 3: 5 }, '7', plan.pay);
        assert.deepEqual(next, { '3': 5, '7': 12 });
        assert.equal(sumGroupBuyContributions(next), 17);
    });
    it('잠금이 있으면 같은 입금을 두 번 적용하지 않는다', () => {
        const guard = createOnceGuard();
        let bong = 50;
        let pool = 0;
        const click = () => {
            if (!guard.tryEnter()) return false;
            try {
                const plan = planShopGroupBuyContribute({ amount: 10, balance: bong, remaining: 100 - pool });
                if (!plan.ok) return false;
                bong = plan.nextBalance;
                pool += plan.pay;
                return true;
            } finally {
                guard.leave();
            }
        };
        assert.equal(click(), true);
        assert.equal(bong, 40);
        assert.equal(pool, 10);
        const g2 = createOnceGuard();
        g2.tryEnter();
        const blocked = (() => {
            if (!g2.tryEnter()) return 'blocked';
            return 'applied';
        })();
        assert.equal(blocked, 'blocked');
        assert.equal(bong, 40);
        assert.equal(pool, 10);
    });
});

describe('공동구매 환불', () => {
    it('10% 차감 후 버림이고, 입금액보다 많이 환불하지 못한다', () => {
        assert.equal(calcShopGroupBuyRefund(10), 9);
        assert.equal(calcShopGroupBuyRefund(1), 0);
        assert.equal(planShopGroupBuyRefund({ amount: 10, currentContribution: 10 }).refund, 9);
        assert.equal(planShopGroupBuyRefund({ amount: 15, currentContribution: 10 }).reason, 'too_much');
        const applied = applyRefundToMap({ 1: 20, 2: 5 }, '1', 8);
        assert.equal(applied.ok, true);
        assert.equal(applied.refund, 7);
        assert.deepEqual(applied.merged, { '1': 12, '2': 5 });
    });
    it('학번 키 공백을 합친다', () => {
        assert.deepEqual(buildSanitizedContributionsMap({ ' 1': 4, '1': 6, gm: 9 }), { '1': 10 });
    });
});

describe('학생 지갑 패치', () => {
    it('봉과 기록을 같이 만든다', () => {
        const patch = studentBongLogPatch(
            { bong: 30, bongChangeLog: [] },
            20,
            '공동구매 참여: 체육시간',
            { source: 'groupBuyContribute' },
            1,
        );
        assert.equal(patch.bong, 20);
        assert.equal(patch.delta, -10);
        assert.equal(patch.bongChangeLog.length, 1);
        assert.equal(patch.entry.reason, '공동구매 참여: 체육시간');
    });
});
