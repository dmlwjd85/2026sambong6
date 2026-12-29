import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as XLSX from 'xlsx';
import {
    QUEST_CHECK_DETAIL_HEADERS,
    QUEST_CHECK_BY_DATE_HEADERS,
    QUEST_CHECK_TOTALS_HEADERS,
    QUEST_CHECK_STATUS,
    buildQuestCheckExport,
    buildQuestCheckFileName,
    collectQuestCheckRows,
    defaultQuestCheckRange,
    kstWeekRange,
    kstMonthRange,
    normalizeQuestCheckRange,
    questCheckPresetRange,
    sheetsToWorkbook,
    toKstTime,
    toKstYmd,
} from './questCheckExport.js';

const catalog = [
    { id: 'q1', type: 'daily', name: '출석의 축복' },
    { id: 'q8', type: 'daily', name: '잔반 제로' },
    { id: 'q2', type: 'weekly', name: '연속 등교 보너스' },
    { id: 'q_sci', type: 'locked', name: '던전 레이드(과학)' },
];

const names = { 1: '김하나', 2: '이둘' };

/** 2026-12-08 09:10:00 KST = 2026-12-08 00:10:00 UTC */
const TS_DEC8_0910 = Date.parse('2026-12-08T00:10:00Z');
/** 2026-12-09 14:05:06 KST = 2026-12-09 05:05:06 UTC */
const TS_DEC9_1405 = Date.parse('2026-12-09T05:05:06Z');
/** 2026-11-30 23:50:00 KST = 2026-11-30 14:50:00 UTC */
const TS_NOV30 = Date.parse('2026-11-30T14:50:00Z');

function sampleStudents() {
    return [
        {
            id: '1',
            questHistory: [
                { id: 'q1', name: '출석의 축복', date: '2026-12-08', timestamp: TS_DEC8_0910, xp: 8, bong: 1, by: '1' },
                { id: 'q8', name: '잔반 제로', date: '2026-12-09', timestamp: TS_DEC9_1405, xp: 16, bong: 2 },
                { id: 'q1', name: '출석의 축복', date: '2026-11-30', timestamp: TS_NOV30, xp: 8, bong: 1 },
            ],
            questCancels: [
                { id: 'q8', name: '잔반 제로', date: '2026-12-08', timestamp: TS_DEC8_0910 + 3600e3, by: '1' },
            ],
        },
        {
            id: '2',
            questHistory: [
                { id: 'q2', name: '연속 등교 보너스', date: '2026-12-09', timestamp: TS_DEC9_1405, xp: 40, bong: 2 },
                { id: 'q_sci', name: '던전 레이드(과학)', date: '2026-12-10', timestamp: Date.parse('2026-12-10T01:00:00Z'), xp: 40, bong: 3 },
            ],
            questCancels: [],
        },
        {
            id: 'gm',
            questHistory: [{ id: 'q1', date: '2026-12-09', timestamp: TS_DEC9_1405, xp: 8, bong: 1 }],
        },
    ];
}

function exportOpts(start, end) {
    return {
        students: sampleStudents(),
        studentIds: ['1', '2', 'gm'],
        getName: (sid) => names[sid] || sid,
        questCatalog: catalog,
        startYmd: start,
        endYmd: end,
    };
}

describe('퀘스트 체크 내역 날짜·시간(KST)', () => {
    it('UTC 시각을 한국 날짜·시각으로 바꾼다', () => {
        assert.equal(toKstYmd(new Date('2026-12-08T15:00:00Z')), '2026-12-09');
        assert.equal(toKstTime(TS_DEC9_1405), '14:05:06');
        assert.equal(toKstTime(TS_DEC8_0910), '09:10:00');
    });

    it('이번 주는 월~일, 이번 달은 1일~말일이다', () => {
        const wed = new Date('2026-12-09T05:00:00Z'); // KST 12-09 수
        assert.deepEqual(kstWeekRange(wed), { start: '2026-12-07', end: '2026-12-13' });
        assert.deepEqual(kstMonthRange(wed), { start: '2026-12-01', end: '2026-12-31' });
        assert.deepEqual(questCheckPresetRange('today', wed), { start: '2026-12-09', end: '2026-12-09' });
        assert.deepEqual(defaultQuestCheckRange(wed), { start: '2026-12-07', end: '2026-12-13' });
        const sun = new Date('2026-12-13T15:30:00Z'); // KST 12-14 월 00:30
        assert.deepEqual(kstWeekRange(sun), { start: '2026-12-14', end: '2026-12-20' });
    });

    it('잘못된 날짜 구간을 거절한다', () => {
        assert.equal(normalizeQuestCheckRange('', '2026-12-09').ok, false);
        assert.equal(normalizeQuestCheckRange('2026-12-09', '2026-12-01').ok, false);
        assert.deepEqual(normalizeQuestCheckRange('2026-12-01', '2026-12-09'), {
            ok: true, start: '2026-12-01', end: '2026-12-09',
        });
    });

    it('파일 이름에 한글과 기간이 들어간다', () => {
        assert.equal(buildQuestCheckFileName('2026-12-07', '2026-12-13'), '퀘스트체크내역_2026-12-07_2026-12-13.xlsx');
    });
});

describe('퀘스트 체크 내역 행 모으기', () => {
    it('고른 날짜 안의 완료·취소만 남긴다', () => {
        const rows = collectQuestCheckRows(exportOpts('2026-12-08', '2026-12-09'));
        const keys = rows.map((r) => `${r.date}|${r.sid}|${r.questName}|${r.status}`);
        assert.deepEqual(keys, [
            '2026-12-08|1|출석의 축복|완료',
            '2026-12-08|1|잔반 제로|취소',
            '2026-12-09|1|잔반 제로|완료',
            '2026-12-09|2|연속 등교 보너스|완료',
        ]);
        assert.equal(rows.some((r) => r.date === '2026-11-30'), false);
        assert.equal(rows.some((r) => r.date === '2026-12-10'), false);
        assert.equal(rows.some((r) => r.sid === 'gm'), false);
    });

    it('시각은 한국 시간이고 처리자는 있을 때만 적는다', () => {
        const rows = collectQuestCheckRows(exportOpts('2026-12-08', '2026-12-08'));
        const done = rows.find((r) => r.status === QUEST_CHECK_STATUS.complete);
        assert.equal(done.time, '09:10:00');
        assert.equal(done.actor, '1 김하나');
        assert.equal(done.type, '일일');
        assert.equal(done.xp, 8);
        assert.equal(done.bong, 1);
        const cancel = rows.find((r) => r.status === QUEST_CHECK_STATUS.cancel);
        assert.equal(cancel.xp, 0);
        assert.equal(cancel.actor, '1 김하나');
    });
});

describe('퀘스트 체크 내역 엑셀 시트', () => {
    it('한글 헤더와 기간 안 행만 넣고 xlsx로 왕복된다', () => {
        const built = buildQuestCheckExport(exportOpts('2026-12-08', '2026-12-09'));
        assert.equal(built.fileName, '퀘스트체크내역_2026-12-08_2026-12-09.xlsx');
        assert.equal(built.detailCount, 4);
        assert.deepEqual(built.sheets.map((s) => s.name), ['상세', '학생별날짜', '학생합계', '안내']);
        assert.deepEqual(built.sheets[0].rows[0], QUEST_CHECK_DETAIL_HEADERS);
        assert.deepEqual(built.sheets[1].rows[0], QUEST_CHECK_BY_DATE_HEADERS);
        assert.deepEqual(built.sheets[2].rows[0], QUEST_CHECK_TOTALS_HEADERS);

        const detailBody = built.sheets[0].rows.slice(1);
        assert.equal(detailBody.length, 4);
        assert.equal(detailBody[0][0], '2026-12-08');
        assert.equal(detailBody[0][1], '09:10:00');
        assert.equal(detailBody[0][2], '1');
        assert.equal(detailBody[0][3], '김하나');
        assert.equal(detailBody[0][4], '출석의 축복');
        assert.equal(detailBody[0][6], '완료');
        assert.equal(detailBody.some((r) => r[0] === '2026-11-30'), false);
        assert.equal(detailBody.some((r) => String(r[4]).includes('던전')), false);

        const totals = built.sheets[2].rows.slice(1);
        const one = totals.find((r) => r[0] === '1');
        assert.equal(one[1], '김하나');
        assert.equal(one[2], 2); // 완료 2
        assert.equal(one[3], 1); // 취소 1
        assert.equal(one[4], 24); // 8+16 XP
        assert.equal(one[5], 3); // 1+2 봉

        const wb = sheetsToWorkbook(XLSX, built.sheets);
        const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        const parsed = XLSX.read(buf, { type: 'buffer' });
        assert.deepEqual(parsed.SheetNames, ['상세', '학생별날짜', '학생합계', '안내']);
        const aoa = XLSX.utils.sheet_to_json(parsed.Sheets['상세'], { header: 1 });
        assert.deepEqual(aoa[0], QUEST_CHECK_DETAIL_HEADERS);
        assert.equal(aoa[1][3], '김하나');
        assert.equal(aoa[1][4], '출석의 축복');
        assert.equal(aoa[1][6], '완료');
        const guide = XLSX.utils.sheet_to_json(parsed.Sheets['안내'], { header: 1 });
        assert.equal(guide[0][0], '퀘스트 체크 내역 안내');
        assert.ok(String(guide[2][1]).includes('Asia/Seoul'));
    });

    it('구간에 기록이 없으면 헤더만 남긴다', () => {
        const built = buildQuestCheckExport(exportOpts('2025-01-01', '2025-01-02'));
        assert.equal(built.detailCount, 0);
        assert.deepEqual(built.sheets[0].rows, [QUEST_CHECK_DETAIL_HEADERS]);
        assert.equal(built.sheets[1].rows.length, 1);
        assert.equal(built.sheets[2].rows.length, 1);
    });
});

describe('퀘스트 체크 엑셀은 선생님만', () => {
    it('앱 코드에서 마스터(isAdmin)만 받게 막는다', () => {
        const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../sambongWorld.js'), 'utf8');
        const start = src.indexOf('window.downloadQuestCheckExcel');
        assert.ok(start > 0, 'downloadQuestCheckExcel 핸들러가 있어야 합니다');
        const body = src.slice(start, start + 500);
        assert.match(body, /isAdmin/);
        assert.match(body, /선생님만/);
        assert.match(src, /APP_VERSION = 'v2\.(2[89]|[3-9]\d)'/);
    });
});
