import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
    XP_PACK_GAIN,
    XP_PACK_MAX_PER_BUY,
    applyXpPackPurchase,
    maxXpPacksAffordable,
    parseXpPackCount,
    shopXpBlockReason,
    shopXpLoanMessage,
    undoUnsavedPurchase,
    xpAfterSaveRise,
} from './xpPack.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

describe('경험치 팩 다량 구매', () => {
    it('하루 구매 횟수 없이 여러 개를 사면 경험치가 그대로 쌓인다', () => {
        const first = applyXpPackPurchase({ xp: 120, bong: 400 }, { count: 1, price: 20 });
        assert.equal(first.ok, true);
        assert.equal(first.xpGain, XP_PACK_GAIN);
        assert.equal(first.xpAfter, 145);
        assert.equal(first.bongAfter, 380);

        const bulk = applyXpPackPurchase(
            { xp: first.xpAfter, bong: first.bongAfter },
            { count: 12, price: 20 },
        );
        assert.equal(bulk.ok, true);
        assert.equal(bulk.count, 12);
        assert.equal(bulk.xpGain, XP_PACK_GAIN * 12);
        assert.equal(bulk.xpAfter, 145 + XP_PACK_GAIN * 12);
        assert.equal(bulk.bongAfter, 140);
        assert.equal(bulk.xpAfter > 400, true);
    });

    it('기존 경험치·레벨을 유지한 채 팩 경험치만 더한다', () => {
        const stu = { xp: 2540, level: 12, bong: 80, seasonNumberApplied: 2 };
        const bought = applyXpPackPurchase(stu, { count: 3, price: 20 });
        assert.equal(bought.ok, true);
        assert.equal(bought.xpBefore, 2540);
        assert.equal(bought.xpAfter, 2540 + 75);
        assert.equal(stu.level, 12);
        assert.equal(stu.seasonNumberApplied, 2);
        assert.equal(stu.xp, 2540);
    });

    it('봉이 모자라면 사지 않고, 마스터는 봉 없이 여러 개를 살 수 있다', () => {
        assert.equal(applyXpPackPurchase({ xp: 10, bong: 30 }, { count: 2, price: 20 }).reason, 'bong');
        const admin = applyXpPackPurchase({ xp: 10, bong: 0 }, { count: 4, price: 20, isAdmin: true });
        assert.equal(admin.ok, true);
        assert.equal(admin.cost, 0);
        assert.equal(admin.xpAfter, 10 + XP_PACK_GAIN * 4);
        assert.equal(maxXpPacksAffordable(100, 20), 5);
        assert.equal(maxXpPacksAffordable(0, 20, true), XP_PACK_MAX_PER_BUY);
        assert.equal(parseXpPackCount('0'), 0);
        assert.equal(parseXpPackCount('12'), 12);
    });

    it('저장할 때 경험치 상승분을 하루·1회 상한으로 자르지 않는다', () => {
        assert.equal(xpAfterSaveRise(100, 100 + XP_PACK_GAIN * 20), 600);
        assert.equal(xpAfterSaveRise(50, 50 + 800), 850);
        assert.equal(xpAfterSaveRise(10, 10), 10);
    });
});

describe('대출을 다 갚기 전에는 경험치를 팔지 않는다', () => {
    const loan = { id: 'loan_1', principal: 200, interest: 5, days: 5, startYmd: '2026-12-30', dueYmd: '2027-01-13', rateAtStart: 10 };

    it('대출이 남아 있으면 막고, 다 갚으면 푼다', () => {
        assert.equal(shopXpBlockReason({ bong: 500 }), '');
        assert.equal(shopXpBlockReason({ bong: 500, bankLoan: null }), '');
        assert.equal(shopXpBlockReason({ bong: 500, bankLoan: loan }), 'loan');
        // 일부만 갚은 대출, 기록이 깨진 대출도 남은 대출이에요.
        assert.equal(shopXpBlockReason({ bong: 500, bankLoan: { ...loan, principal: 0, interest: 1 } }), 'loan');
        assert.equal(shopXpBlockReason({ bong: 500, bankLoan: { principal: 30 } }), 'loan');
    });

    it('신용불량을 먼저 알려 주고, 선생님은 막지 않는다', () => {
        assert.equal(shopXpBlockReason({ bankLoan: loan }, { inDefault: true }), 'default');
        assert.equal(shopXpBlockReason({ bankLoan: loan }, { inDefault: true, isAdmin: true }), '');
        assert.equal(shopXpBlockReason(null), '');
    });

    it('남은 금액과 갚는 곳을 알려 준다', () => {
        assert.equal(shopXpLoanMessage(loan, 'B'), '대출을 다 갚기 전에는 경험치를 살 수 없어요.\n남은 대출: 205B (약정일 2027-01-13)\n경제 → 은행 → 대출에서 갚을 수 있어요.');
        assert.equal(shopXpLoanMessage({ id: 'x' }), '대출을 다 갚기 전에는 경험치를 살 수 없어요.\n경제 → 은행 → 대출에서 갚을 수 있어요.');
    });

    it('개인 구매·공동구매 입금·공동구매 실행·서버 저장이 모두 같은 규칙을 본다', () => {
        const src = readFileSync(join(root, 'src/sambongWorld.js'), 'utf8');
        const part = (from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));
        const buy = part('async function buyShopXp(', 'window.buyItem = async function');
        assert.match(buy, /myShopXpBlock\(\)/);
        assert.match(buy, /checkShopXpBlock: !groupEx && !free/);
        const pay = part('window.contributeShopGroupBuy = async function', 'commitShopGroupBuyContribute(transaction');
        assert.match(pay, /isShopXpItem\(shop\) \? myShopXpBlock\(\)/);
        const run = part('window.executeShopGroupBuy = async function', 'await runTransaction(db');
        assert.match(run, /isShopXpItem\(shop\) \? myShopXpBlock\(\)/);
        assert.match(part('async function saveDataToCloud', 'transaction.set(currentStudentDocRef, dataToSave'), /if \(opts\.checkShopXpBlock\)/);
    });

    it('막기 전에 미리 보인다: 상점 카드, 대출 신청 창, 대출 안내', () => {
        const src = readFileSync(join(root, 'src/sambongWorld.js'), 'utf8');
        const html = readFileSync(join(root, 'index.html'), 'utf8');
        assert.match(src, /대출을 다 갚으면 살 수 있어요/);
        assert.match(src, /다 갚기 전에는 상점에서 경험치를 살 수 없습니다/);
        assert.match(html, /대출을 다 갚기 전에는 상점에서 경험치를 살 수 없습니다/);
        assert.match(html, /대출을 다 갚기 전에는 상점 경험치\(경험치 팩·직접 만든 경험치 아이템\)를 살 수 없습니다/);
    });
});

describe('저장하지 못한 구매 되돌리기', () => {
    const before = { xp: 5000, bong: 2000 };
    const after = { xp: 6000, bong: 1900 };

    it('경험치와 봉을 사기 전으로 돌린다', () => {
        const state = { ...after, name: '가온' };
        assert.equal(undoUnsavedPurchase(state, before, after), true);
        assert.deepEqual(state, { ...before, name: '가온' });
        assert.equal(undoUnsavedPurchase(state, before, after), false);
    });

    it('그 사이 바뀐 칸은 건드리지 않는다', () => {
        const state = { xp: 6000, bong: 1950 };
        assert.equal(undoUnsavedPurchase(state, before, after), true);
        assert.deepEqual(state, { xp: 5000, bong: 1950 });
        const server = { xp: 5100, bong: 2010 };
        assert.equal(undoUnsavedPurchase(server, before, after), false);
        assert.deepEqual(server, { xp: 5100, bong: 2010 });
    });

    it('공짜로 받은 것은 경험치만 돌린다', () => {
        const state = { xp: 5050, bong: 3 };
        assert.equal(undoUnsavedPurchase(state, { xp: 5000, bong: 3 }, { xp: 5050, bong: 3 }), true);
        assert.deepEqual(state, { xp: 5000, bong: 3 });
        assert.equal(undoUnsavedPurchase(null, before, after), false);
    });
});

describe('경험치 팩 상점·저장 연결', () => {
    it('상점 경험치 팩은 일일 횟수 제한이 없고 여러 개 구매를 받는다', () => {
        const src = readFileSync(join(root, 'src/sambongWorld.js'), 'utf8');
        const season2 = readFileSync(join(root, 'src/lib/season2.js'), 'utf8');
        assert.equal(season2.includes('XP_PACK_DAILY_LIMIT'), false);
        assert.equal(src.includes('XP_PACK_DAILY_LIMIT'), false);
        assert.match(src, /applyXpPackPurchase/);
        assert.match(src, /parseXpPackCount/);
        assert.match(src, /하루에 몇 번이든 살 수 있어요/);
        assert.match(src, /item_random: SHOP_DAILY_PURCHASE_LIMIT/);
        assert.match(src, /item_mystery_dice: SHOP_DAILY_PURCHASE_LIMIT/);
        assert.equal(src.includes('오늘 경험치 팩은 1인당'), false);
        assert.match(src, /APP_VERSION = 'v2\.(2[89]|[3-9]\d)'/);
        const season2Src = readFileSync(join(root, 'src/lib/season2.js'), 'utf8');
        assert.match(season2Src, /isShopXpPurchaseLog/);
        const saveStart = src.indexOf('async function saveDataToCloud');
        const saveEnd = src.indexOf('window._suppressXpSyncToast', saveStart);
        const saveHead = src.slice(saveStart, saveStart + 4500);
        assert.equal(saveHead.includes('serverXp + maxRise'), false);
        assert.equal(saveHead.includes(': 250'), false);
        assert.ok(saveEnd > saveStart);
    });

    it('마스터가 만든 경험치 아이템도 기본 팩과 같은 길로 사고, 하루 제한은 공짜일 때만 있다', () => {
        const src = readFileSync(join(root, 'src/sambongWorld.js'), 'utf8');
        const season2 = readFileSync(join(root, 'src/lib/season2.js'), 'utf8');
        assert.equal((src.match(/return await buyShopXp\(/g) || []).length, 2);
        assert.equal((src.match(/applyXpPackPurchase\(/g) || []).length, 1);
        assert.equal(season2.includes('CUSTOM_SHOP_XP_DAILY_LIMIT'), false);
        assert.equal(src.includes('상점 경험치 아이템은 1인 1일'), false);
        const flow = src.slice(src.indexOf('async function buyShopXp('), src.indexOf('window.buyItem = async function'));
        const checks = flow.match(/canShopItemBePurchasedToday\(/g) || [];
        assert.equal(checks.length, 1);
        assert.ok(flow.indexOf('if (!groupEx && free)') < flow.indexOf('canShopItemBePurchasedToday('));
        assert.ok(flow.indexOf('canShopItemBePurchasedToday(') < flow.indexOf('} else if (!groupEx) {'));
    });

    it('관리자 안내에서 옛 경험치 상승 상한 문구를 뺀다', () => {
        const html = readFileSync(join(root, 'index.html'), 'utf8');
        assert.equal(html.includes('학생 저장은 1회 +650 XP까지만 반영됩니다'), false);
        assert.match(html, /경험치 팩과 직접 만든 경험치 아이템은 하루 구매 횟수 제한 없이/);
    });
});
