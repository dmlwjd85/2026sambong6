/**
 * 공동구매 입금·환불·랜덤박스 분배를 Firestore 트랜잭션으로 처리합니다.
 * 학생 지갑과 모금 문서, 봉 기록을 한 번에 고칩니다.
 */
import {
    applyContributeToMap,
    applyRefundToMap,
    buildSanitizedContributionsMap,
    canSettleShopGroupBuy,
    planShopGroupBuyContribute,
    remainingGroupBuyAmount,
    shopGroupBuyPoolPayload,
    shopGroupBuySettleExtra,
    studentBongLogPatch,
    sumGroupBuyContributions,
} from './shopGroupBuy.js';
import {
    BONG_LOG_SOURCE,
    groupBuyContributeReason,
    groupBuyPayoutReason,
    groupBuyRefundReason,
    groupBuyResetRefundReason,
} from './bongLedger.js';

function poolDataOf(poolSnap) {
    return poolSnap && poolSnap.exists && poolSnap.exists() ? (poolSnap.data() || {}) : {};
}

function writePool(transaction, poolRef, poolSnap, contributions, extra, nowMs) {
    const payload = shopGroupBuyPoolPayload(poolDataOf(poolSnap), contributions, extra, nowMs);
    transaction.set(poolRef, payload);
    return payload.contributions;
}

function writeStudentBong(transaction, stuRef, stuSnap, nextBong, reason, extra, nowMs) {
    const data = stuSnap && stuSnap.exists && stuSnap.exists() ? (stuSnap.data() || {}) : {};
    const patch = studentBongLogPatch(data, nextBong, reason, extra, nowMs);
    transaction.set(stuRef, { bong: patch.bong, bongChangeLog: patch.bongChangeLog }, { merge: true });
    return patch;
}

/**
 * 입금: 입력 금액 그대로 지갑에서 빼고 모금에 더합니다.
 * @throws {Error} invalid|full|balance|remaining|no_student
 */
export async function commitShopGroupBuyContribute(transaction, {
    poolRef,
    stuRef,
    studentId,
    amount,
    target,
    shopName,
    nowMs = Date.now(),
} = {}) {
    const canonId = String(studentId || '').trim();
    const poolSnap = await transaction.get(poolRef);
    const stuSnap = await transaction.get(stuRef);
    if (!stuSnap.exists()) throw new Error('no_student');
    const stu = stuSnap.data() || {};
    const pool = poolDataOf(poolSnap);
    const contributions = buildSanitizedContributionsMap(pool.contributions);
    const remaining = remainingGroupBuyAmount(target, contributions);
    const plan = planShopGroupBuyContribute({
        amount,
        balance: stu.bong,
        remaining,
    });
    if (!plan.ok) throw new Error(plan.reason);
    const nextMap = applyContributeToMap(contributions, canonId, plan.pay);
    const patch = writeStudentBong(
        transaction,
        stuRef,
        stuSnap,
        plan.nextBalance,
        groupBuyContributeReason(shopName),
        { source: BONG_LOG_SOURCE.groupBuyContribute, shopName: String(shopName || ''), amount: plan.pay },
        nowMs,
    );
    const saved = writePool(transaction, poolRef, poolSnap, nextMap, {
        lastContributeStudentId: canonId,
        lastContributeAmount: plan.pay,
        lastContributeAt: nowMs,
    }, nowMs);
    return {
        pay: plan.pay,
        nextBalance: patch.after,
        bongLogs: patch.bongChangeLog,
        contributions: saved,
        log: patch.entry,
    };
}

/**
 * 환불: 모금에서 take 만큼 빼고, 지갑에는 10% 차감 후 금액만 돌려줍니다.
 */
export async function commitShopGroupBuyRefund(transaction, {
    poolRef,
    stuRef,
    studentId,
    amount,
    shopName,
    nowMs = Date.now(),
} = {}) {
    const canonId = String(studentId || '').trim();
    const poolSnap = await transaction.get(poolRef);
    const applied = applyRefundToMap(poolDataOf(poolSnap).contributions, canonId, amount);
    if (!applied.ok) throw new Error(applied.reason);
    let patch = { after: null, bongChangeLog: null, entry: null, refund: applied.refund };
    if (applied.refund > 0) {
        const stuSnap = await transaction.get(stuRef);
        if (!stuSnap.exists()) throw new Error('no_student');
        const before = Math.floor(Number((stuSnap.data() || {}).bong) || 0);
        patch = writeStudentBong(
            transaction,
            stuRef,
            stuSnap,
            before + applied.refund,
            groupBuyRefundReason(shopName),
            { source: BONG_LOG_SOURCE.groupBuyRefund, shopName: String(shopName || ''), amount: applied.take },
            nowMs,
        );
    }
    const saved = writePool(transaction, poolRef, poolSnap, applied.merged, {
        lastRefundAt: nowMs,
        lastRefundStudentId: canonId,
        lastRefundAmount: applied.take,
    }, nowMs);
    return {
        refund: applied.refund,
        take: applied.take,
        left: applied.left,
        nextBalance: patch.after,
        bongLogs: patch.bongChangeLog,
        contributions: saved,
        log: patch.entry,
        canonId,
        rawAmount: applied.take,
    };
}

/** 교사 구매처리: 모금만 비우고 지갑은 건드리지 않습니다. */
export async function commitShopGroupBuySettle(transaction, {
    poolRef,
    extra = {},
    nowMs = Date.now(),
} = {}) {
    const poolSnap = await transaction.get(poolRef);
    const merged = buildSanitizedContributionsMap(poolDataOf(poolSnap).contributions);
    const total = sumGroupBuyContributions(merged);
    const gate = canSettleShopGroupBuy(total);
    if (!gate.ok) throw new Error('empty');
    const saved = writePool(
        transaction,
        poolRef,
        poolSnap,
        {},
        shopGroupBuySettleExtra(nowMs, gate.total, {
            note: extra.note,
            actor: extra.actor,
            contributions: merged,
        }),
        nowMs,
    );
    return { total: gate.total, contributions: saved };
}

/**
 * 교사 초기화: 각 학생에게 10% 차감 환불을 주고 모금을 비웁니다.
 * studentRefOf(학번) → DocumentReference
 */
export async function commitShopGroupBuyReset(transaction, {
    poolRef,
    studentRefOf,
    shopName,
    nowMs = Date.now(),
} = {}) {
    const poolSnap = await transaction.get(poolRef);
    const merged = buildSanitizedContributionsMap(poolDataOf(poolSnap).contributions);
    const sids = Object.keys(merged);
    const snaps = {};
    for (const sid of sids) {
        const refund = Math.floor(merged[sid] * 0.9);
        if (refund <= 0) continue;
        snaps[sid] = await transaction.get(studentRefOf(sid));
    }
    const refunds = [];
    for (const sid of sids) {
        const take = merged[sid];
        const refund = Math.floor(take * 0.9);
        if (refund <= 0) continue;
        const stuSnap = snaps[sid];
        if (!stuSnap || !stuSnap.exists()) continue;
        const before = Math.floor(Number((stuSnap.data() || {}).bong) || 0);
        writeStudentBong(
            transaction,
            studentRefOf(sid),
            stuSnap,
            before + refund,
            groupBuyResetRefundReason(shopName),
            { source: BONG_LOG_SOURCE.groupBuyResetRefund, shopName: String(shopName || ''), amount: take },
            nowMs,
        );
        refunds.push({ sid, take, refund });
    }
    const refundTotal = refunds.reduce((s, r) => s + r.refund, 0);
    const originalTotal = sumGroupBuyContributions(merged);
    writePool(transaction, poolRef, poolSnap, {}, {
        lastResetAt: nowMs,
        lastResetRefundTotal: refundTotal,
        lastResetOriginalTotal: originalTotal,
    }, nowMs);
    return { refundTotal, originalTotal, refunds };
}

/**
 * 랜덤박스 분배: 이미 계산된 shares 를 지갑·기록에 넣고 모금을 비웁니다.
 * shares: { 학번: 봉 }
 */
export async function commitShopGroupBuyPayout(transaction, {
    poolRef,
    studentRefOf,
    shares,
    shopName,
    extra = {},
    nowMs = Date.now(),
} = {}) {
    const poolSnap = await transaction.get(poolRef);
    const sids = Object.keys(shares || {}).filter((sid) => Math.floor(Number(shares[sid]) || 0) > 0);
    const snaps = {};
    for (const sid of sids) {
        snaps[sid] = await transaction.get(studentRefOf(sid));
    }
    const paid = [];
    for (const sid of sids) {
        const amt = Math.floor(Number(shares[sid]) || 0);
        const stuSnap = snaps[sid];
        if (!stuSnap || !stuSnap.exists() || amt <= 0) continue;
        const before = Math.floor(Number((stuSnap.data() || {}).bong) || 0);
        writeStudentBong(
            transaction,
            studentRefOf(sid),
            stuSnap,
            before + amt,
            groupBuyPayoutReason(shopName),
            { source: BONG_LOG_SOURCE.groupBuyPayout, shopName: String(shopName || ''), amount: amt },
            nowMs,
        );
        paid.push({ sid, amt });
    }
    writePool(transaction, poolRef, poolSnap, {}, extra, nowMs);
    return { paid };
}
