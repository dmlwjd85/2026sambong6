/**
 * 학생 문서 bongChangeLog(최근 80건)에 남기는 봉 기록.
 * 지갑이 바뀌는 쓰기와 같은 트랜잭션에서 만들어야 잔액과 기록이 어긋나지 않아요.
 */

export const BONG_CHANGE_LOG_LIMIT = 80;

export const BONG_LOG_SOURCE = Object.freeze({
    groupBuyContribute: 'groupBuyContribute',
    groupBuyRefund: 'groupBuyRefund',
    groupBuyResetRefund: 'groupBuyResetRefund',
    groupBuyPayout: 'groupBuyPayout',
    plazaReward: 'plazaReward',
    plazaBulkAdd: 'plazaBulkAdd',
    plazaBulkDeduct: 'plazaBulkDeduct',
    plazaEditStat: 'plazaEditStat',
});

function clipReason(reason) {
    return String(reason || '봉 변경').slice(0, 60);
}

function intBong(v) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.floor(n) : 0;
}

/** 봉 기록 한 줄. extra.source 등으로 분류해요. */
export function makeBongLogEntry(reason, beforeBong, afterBong, extra = {}, nowMs = Date.now()) {
    const before = intBong(beforeBong);
    const after = intBong(afterBong);
    return {
        at: Math.floor(Number(nowMs) || Date.now()),
        reason: clipReason(reason),
        before,
        after,
        delta: after - before,
        ...extra,
    };
}

export function appendBongChangeLog(logs, entry) {
    const next = Array.isArray(logs) ? logs.slice() : [];
    if (entry && typeof entry === 'object') next.push(entry);
    return next.slice(-BONG_CHANGE_LOG_LIMIT);
}

function shopLabel(shopName) {
    const s = String(shopName || '').trim();
    return s ? s.slice(0, 28) : '상품';
}

export function groupBuyContributeReason(shopName) {
    return `공동구매 참여: ${shopLabel(shopName)}`;
}

export function groupBuyRefundReason(shopName) {
    return `공동구매 환불: ${shopLabel(shopName)}`;
}

export function groupBuyResetRefundReason(shopName) {
    return `공동구매 초기화 환불: ${shopLabel(shopName)}`;
}

export function groupBuyPayoutReason(shopName) {
    return `공동구매 랜덤박스: ${shopLabel(shopName)}`;
}

/** 광장에서 봉이 바뀔 때 은행에 보이는 한글 사유 */
export function plazaBongReason(kind, amount = 0) {
    const n = Number(amount) || 0;
    if (kind === 'reward') return n >= 0 ? '광장: 마스터 지급' : '광장: 마스터 차감';
    if (kind === 'bulkAdd') return '광장: 일괄 지급';
    if (kind === 'bulkDeduct') return '광장: 일괄 차감';
    if (kind === 'edit') return '광장: 잔액 수정';
    return '광장';
}

/**
 * 더블 탭·연속 클릭을 한 번만 처리하는 잠금.
 * 첫 await 전에 tryEnter 해야 두 번째 클릭이 끼어들지 않아요.
 */
export function createOnceGuard() {
    let busy = false;
    return {
        tryEnter() {
            if (busy) return false;
            busy = true;
            return true;
        },
        leave() {
            busy = false;
        },
        get busy() {
            return busy;
        },
    };
}
