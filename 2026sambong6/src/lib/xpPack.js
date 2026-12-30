/**
 * 상점 경험치 구매(기본 경험치 팩·마스터가 만든 경험치 아이템).
 * 하루 구매 횟수·하루 경험치 상한은 두지 않습니다. 가진 봉만큼 여러 개를 한 번에 살 수 있습니다.
 */

import { loanDueTotal, loanStillOutstanding, readOutstandingLoan } from './bankLoan.js';
import { XP_PACK_GAIN } from './season2.js';

export { XP_PACK_GAIN };

/** 한 번에 살 수 있는 최대 개수. 봉이 더 많아도 입력 실수로 과도하게 사지 않게 둡니다. */
export const XP_PACK_MAX_PER_BUY = 999;

/**
 * 봉으로 경험치를 살 수 없는 까닭. 살 수 있으면 ''.
 * 빌린 봉으로 등수를 올리지 못하게, 대출을 다 갚기 전에는 팔지 않아요(자기 봉이어도 막아요).
 */
export function shopXpBlockReason(state, { inDefault = false, isAdmin = false } = {}) {
    if (isAdmin) return '';
    if (inDefault) return 'default';
    return loanStillOutstanding(state && state.bankLoan) ? 'loan' : '';
}

export function shopXpLoanMessage(rawLoan, unit = '봉') {
    const left = loanDueTotal(rawLoan);
    const due = (readOutstandingLoan(rawLoan) || {}).dueYmd;
    const rest = left > 0 ? `\n남은 대출: ${left}${unit}${due ? ` (약정일 ${due})` : ''}` : '';
    return `대출을 다 갚기 전에는 경험치를 살 수 없어요.${rest}\n경제 → 은행 → 대출에서 갚을 수 있어요.`;
}

export function parseXpPackCount(raw) {
    if (typeof raw === 'string' && raw.trim() === '') return 0;
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n) || n < 1) return 0;
    return Math.min(XP_PACK_MAX_PER_BUY, n);
}

export function maxXpPacksAffordable(bong, price, isAdmin = false) {
    if (isAdmin) return XP_PACK_MAX_PER_BUY;
    const p = Number(price);
    const wallet = Number(bong);
    if (!Number.isFinite(p) || p <= 0) return 0;
    if (!Number.isFinite(wallet) || wallet < p) return 0;
    return Math.min(XP_PACK_MAX_PER_BUY, Math.floor(wallet / p));
}

/**
 * 경험치 팩을 count개 산 다음 지갑·경험치.
 * 기존 xp·레벨 필드는 그대로 두고 경험치만 더합니다.
 */
export function applyXpPackPurchase(state, { count = 1, price = 20, gain = XP_PACK_GAIN, isAdmin = false } = {}) {
    const n = parseXpPackCount(count);
    if (n <= 0) return { ok: false, reason: 'count', count: 0, cost: 0, xpGain: 0 };
    const unitPrice = Math.max(0, Number(price) || 0);
    const unitGain = Math.max(0, Math.floor(Number(gain) || 0));
    const cost = isAdmin ? 0 : unitPrice * n;
    const wallet = Number(state && state.bong) || 0;
    if (!isAdmin && wallet + 1e-9 < cost) {
        return { ok: false, reason: 'bong', count: n, cost, xpGain: 0 };
    }
    const xpBefore = Math.max(0, Math.floor(Number(state && state.xp) || 0));
    const xpGain = unitGain * n;
    return {
        ok: true,
        reason: '',
        count: n,
        cost,
        xpGain,
        xpBefore,
        xpAfter: xpBefore + xpGain,
        bongAfter: isAdmin ? wallet : wallet - cost,
    };
}

/**
 * 저장하지 못한 구매를 화면에서 되돌려요. before·after 는 { xp, bong } 이에요.
 * 그대로 두면 다음 저장에서 경험치만 서버에 올라가고 봉은 안 빠져요.
 * 그 사이 다른 값으로 바뀐 칸은 건드리지 않아요.
 */
export function undoUnsavedPurchase(state, before, after) {
    if (!state || !before || !after) return false;
    let undone = false;
    ['xp', 'bong'].forEach((key) => {
        if (after[key] === before[key] || state[key] !== after[key]) return;
        state[key] = before[key];
        undone = true;
    });
    return undone;
}

/**
 * 저장 직전 경험치. 예전에는 1회 저장마다 상승분을 잘랐지만,
 * 경험치 팩을 여러 개 사면 그 상한에 걸려 경험치가 사라졌습니다.
 */
export function xpAfterSaveRise(serverXp, nextXp) {
    const next = Math.floor(Number(nextXp) || 0);
    if (!Number.isFinite(next)) return Math.max(0, Math.floor(Number(serverXp) || 0));
    return Math.max(0, next);
}
