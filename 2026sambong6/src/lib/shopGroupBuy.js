/**
 * 상점 공동구매 모금 정산·입금·환불 계산.
 * 입금은 입력한 자연수 그대로만 빼고 모금에 더합니다. 남은 금액·잔액보다 크면 거절합니다.
 */

import { appendBongChangeLog, makeBongLogEntry } from './bongLedger.js';

export function toNaturalContribution(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.max(1, Math.round(n));
}

/** 1 이상의 정수만. 소수·문자·0 이하는 0. */
export function parsePositiveIntAmount(value) {
    if (typeof value === 'string' && value.trim() === '') return 0;
    const n = Number(value);
    if (!Number.isInteger(n) || n <= 0) return 0;
    return n;
}

export function sumGroupBuyContributions(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return Object.keys(src).reduce((sum, key) => {
        const sid = String(key).trim();
        if (!sid || sid === 'gm' || sid === 'gm_a') return sum;
        return sum + toNaturalContribution(src[key]);
    }, 0);
}

/** 학번 키 공백·중복을 합친 모금 맵 */
export function buildSanitizedContributionsMap(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const merged = {};
    Object.keys(source).forEach((k) => {
        const sid = String(k).trim();
        if (!sid || sid === 'gm' || sid === 'gm_a') return;
        const amt = toNaturalContribution(source[k]);
        if (amt <= 0) return;
        merged[sid] = (merged[sid] || 0) + amt;
    });
    return merged;
}

export function sumShopPoolContributions(poolData) {
    return sumGroupBuyContributions(poolData && poolData.contributions);
}

export function remainingGroupBuyAmount(target, contributions) {
    const t = Math.max(0, Math.floor(Number(target) || 0));
    const sum = sumGroupBuyContributions(contributions);
    return Math.max(0, t - sum);
}

/**
 * 교사가 목표 금액 전에 구매처리할 수 있는지.
 * 모금액이 1 이상이면 가능합니다. 학생 지갑은 건드리지 않습니다.
 */
export function canSettleShopGroupBuy(total) {
    const t = Math.max(0, Math.round(Number(total) || 0));
    if (t <= 0) return { ok: false, reason: 'empty', total: 0 };
    return { ok: true, total: t };
}

/**
 * 구매처리 후 모금 문서에 남길 기록.
 * contributions는 호출 쪽에서 빈 맵으로 덮어씁니다.
 */
export function shopGroupBuySettleExtra(nowMs, total, extra = {}) {
    const t = Math.max(0, Math.round(Number(total) || 0));
    const at = Math.floor(Number(nowMs) || 0);
    return {
        lastSettleAt: at,
        lastSettleOriginalTotal: t,
        lastSettleNote: String(extra.note || '교사 구매처리(환불 없음)'),
        lastSettleBy: String(extra.actor || 'gm'),
        ...(extra.contributions && typeof extra.contributions === 'object'
            ? { lastSettleContributions: extra.contributions }
            : {}),
    };
}

/** 공동구매 환불은 10% 차감 후 소수점 아래를 버림으로 통일 */
export function calcShopGroupBuyRefund(contribution) {
    const amt = toNaturalContribution(contribution);
    return Math.floor(amt * 0.9);
}

/**
 * 입금 검사: 입력한 금액 그대로만 허용. 잔액·남은 목표보다 크면 거절(조용히 줄이지 않음).
 */
export function planShopGroupBuyContribute({ amount, balance, remaining } = {}) {
    const pay = parsePositiveIntAmount(amount);
    if (!pay) return { ok: false, reason: 'invalid' };
    const bal = Math.floor(Number(balance) || 0);
    const rem = Math.max(0, Math.floor(Number(remaining) || 0));
    if (rem <= 0) return { ok: false, reason: 'full', pay, balance: bal, remaining: rem };
    if (pay > bal) return { ok: false, reason: 'balance', pay, balance: bal, remaining: rem };
    if (pay > rem) return { ok: false, reason: 'remaining', pay, balance: bal, remaining: rem };
    return {
        ok: true,
        pay,
        nextBalance: bal - pay,
        remainingAfter: rem - pay,
        balance: bal,
        remaining: rem,
    };
}

export function planShopGroupBuyRefund({ amount, currentContribution } = {}) {
    const take = parsePositiveIntAmount(amount);
    if (!take) return { ok: false, reason: 'invalid' };
    const current = Math.max(0, Math.floor(Number(currentContribution) || 0));
    if (current <= 0) return { ok: false, reason: 'no_refund' };
    if (take > current) return { ok: false, reason: 'too_much', current };
    return {
        ok: true,
        take,
        refund: calcShopGroupBuyRefund(take),
        left: current - take,
        current,
    };
}

export function applyContributeToMap(contributions, studentId, pay) {
    const merged = buildSanitizedContributionsMap(contributions);
    const sid = String(studentId || '').trim();
    const amt = toNaturalContribution(pay);
    if (!sid || sid === 'gm' || sid === 'gm_a' || amt <= 0) return merged;
    merged[sid] = (merged[sid] || 0) + amt;
    return merged;
}

export function applyRefundToMap(contributions, studentId, rawAmount) {
    const plan = planShopGroupBuyRefund({
        amount: rawAmount,
        currentContribution: buildSanitizedContributionsMap(contributions)[String(studentId || '').trim()] || 0,
    });
    const merged = buildSanitizedContributionsMap(contributions);
    if (!plan.ok) return { ...plan, merged };
    const sid = String(studentId || '').trim();
    if (plan.left > 0) merged[sid] = plan.left;
    else delete merged[sid];
    return { ...plan, merged };
}

export function shopGroupBuyPoolPayload(poolData, contributions, extra = {}, nowMs = Date.now()) {
    const base = poolData && typeof poolData === 'object' ? { ...poolData } : {};
    return {
        ...base,
        ...extra,
        contributions: buildSanitizedContributionsMap(contributions),
        updatedAt: Math.floor(Number(nowMs) || Date.now()),
    };
}

/** 학생 문서에 쓸 봉·기록 패치. 호출 쪽이 트랜잭션으로 지갑과 함께 저장합니다. */
export function studentBongLogPatch(stuData, nextBong, reason, extra = {}, nowMs = Date.now()) {
    const before = Math.floor(Number(stuData && stuData.bong) || 0);
    const after = Math.floor(Number(nextBong) || 0);
    const entry = makeBongLogEntry(reason, before, after, extra, nowMs);
    return {
        bong: after,
        bongChangeLog: appendBongChangeLog(stuData && stuData.bongChangeLog, entry),
        entry,
        before,
        after,
        delta: after - before,
    };
}
