import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    BONG_CHANGE_LOG_LIMIT,
    BONG_LOG_SOURCE,
    appendBongChangeLog,
    createOnceGuard,
    groupBuyContributeReason,
    groupBuyPayoutReason,
    groupBuyRefundReason,
    makeBongLogEntry,
    plazaBongReason,
} from './bongLedger.js';
import { bankHistoryRows } from './bankHistory.js';
import { classifyBongLog } from './economyReport.js';

describe('봉 기록 도구', () => {
    it('지갑 전후와 증감을 정수로 남긴다', () => {
        const row = makeBongLogEntry('공동구매 참여: 체육시간', 40, 30, { source: BONG_LOG_SOURCE.groupBuyContribute }, 1700000000000);
        assert.equal(row.delta, -10);
        assert.equal(row.before, 40);
        assert.equal(row.after, 30);
        assert.equal(row.at, 1700000000000);
        assert.equal(row.source, 'groupBuyContribute');
    });
    it('최근 80건만 남긴다', () => {
        const logs = appendBongChangeLog(Array.from({ length: 80 }, (_, i) => ({ at: i })), { at: 99, reason: '새', before: 1, after: 2, delta: 1 });
        assert.equal(logs.length, BONG_CHANGE_LOG_LIMIT);
        assert.equal(logs[logs.length - 1].at, 99);
        assert.equal(logs[0].at, 1);
    });
    it('한글 사유가 은행 기록·분류에 그대로 보인다', () => {
        const now = Date.now();
        const logs = [
            makeBongLogEntry(groupBuyContributeReason('체육시간'), 50, 40, { source: BONG_LOG_SOURCE.groupBuyContribute }, now - 1000),
            makeBongLogEntry(groupBuyRefundReason('체육시간'), 40, 49, { source: BONG_LOG_SOURCE.groupBuyRefund }, now - 500),
            makeBongLogEntry(groupBuyPayoutReason('랜덤 박스'), 49, 59, { source: BONG_LOG_SOURCE.groupBuyPayout }, now - 200),
            makeBongLogEntry(plazaBongReason('reward', 5), 59, 64, { source: BONG_LOG_SOURCE.plazaReward }, now - 100),
        ];
        const rows = bankHistoryRows(logs, { nowMs: now });
        assert.deepEqual(rows.map((r) => r.reason), [
            '광장: 마스터 지급',
            '공동구매 랜덤박스: 랜덤 박스',
            '공동구매 환불: 체육시간',
            '공동구매 참여: 체육시간',
        ]);
        assert.equal(rows[0].delta, 5);
        assert.equal(rows[3].delta, -10);
        assert.equal(classifyBongLog(logs[0]), 'spending');
        assert.equal(classifyBongLog(logs[1]), 'refund');
        assert.equal(classifyBongLog(logs[2]), 'income');
        assert.equal(classifyBongLog(logs[3]), 'income');
        assert.equal(classifyBongLog(makeBongLogEntry(plazaBongReason('reward', -3), 10, 7, { source: BONG_LOG_SOURCE.plazaReward })), 'other');
    });
    it('더블 탭 잠금은 끝나기 전 두 번째를 막는다', () => {
        const g = createOnceGuard();
        assert.equal(g.tryEnter(), true);
        assert.equal(g.tryEnter(), false);
        g.leave();
        assert.equal(g.tryEnter(), true);
        g.leave();
    });
});
