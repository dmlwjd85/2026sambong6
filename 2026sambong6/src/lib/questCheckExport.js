/**
 * 선생님용 퀘스트 체크 내역 엑셀.
 * 학생 문서의 questHistory(완료)·questCancels(취소)를 날짜 구간으로 모아 시트만 만듭니다.
 * SheetJS(xlsx)는 다운로드 버튼을 눌렀을 때만 불러서, 평소 화면 로딩을 늘리지 않습니다.
 */

export const QUEST_CHECK_DETAIL_HEADERS = ['날짜', '시간', '번호', '이름', '퀘스트명', '종류', '상태', 'XP', '봉', '처리자'];
export const QUEST_CHECK_BY_DATE_HEADERS = ['번호', '이름', '날짜', '완료건수', '취소건수', 'XP합', '봉합'];
export const QUEST_CHECK_TOTALS_HEADERS = ['번호', '이름', '완료건수', '취소건수', 'XP합', '봉합'];

export const QUEST_CHECK_STATUS = {
    complete: '완료',
    cancel: '취소',
};

export const QUEST_TYPE_LABELS = {
    daily: '일일',
    weekly: '주간',
    locked: '특수',
};

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const KST_OFFSET_MS = 9 * 3600e3;

function pad2(n) {
    return String(n).padStart(2, '0');
}

/** 한국 시간(Asia/Seoul, UTC+9) 기준 연·월·일·시·분·초 */
export function kstParts(input = new Date()) {
    const d = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(d.getTime())) return null;
    const kst = new Date(d.getTime() + KST_OFFSET_MS);
    return {
        y: kst.getUTCFullYear(),
        m: kst.getUTCMonth() + 1,
        day: kst.getUTCDate(),
        h: kst.getUTCHours(),
        min: kst.getUTCMinutes(),
        s: kst.getUTCSeconds(),
    };
}

export function toKstYmd(input = new Date()) {
    if (typeof input === 'string' && YMD_RE.test(input.slice(0, 10))) return input.slice(0, 10);
    const p = kstParts(input);
    if (!p) return '';
    return `${p.y}-${pad2(p.m)}-${pad2(p.day)}`;
}

export function toKstTime(input) {
    if (input == null || input === '') return '';
    const p = kstParts(input);
    if (!p) return '';
    return `${pad2(p.h)}:${pad2(p.min)}:${pad2(p.s)}`;
}

export function isYmd(value) {
    return typeof value === 'string' && YMD_RE.test(value);
}

function addDaysYmd(ymd, days) {
    if (!isYmd(ymd)) return '';
    const [y, m, d] = ymd.split('-').map(Number);
    const utc = Date.UTC(y, m - 1, d + days);
    const dt = new Date(utc);
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function lastDayOfMonthYmd(ymd) {
    if (!isYmd(ymd)) return '';
    const [y, m] = ymd.split('-').map(Number);
    const utc = Date.UTC(y, m, 0);
    const dt = new Date(utc);
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/** 월요일 시작 주(월~일), KST 달력 */
export function kstWeekRange(now = new Date()) {
    const today = toKstYmd(now);
    const p = kstParts(now);
    if (!p || !today) return { start: '', end: '' };
    const weekday = new Date(Date.UTC(p.y, p.m - 1, p.day)).getUTCDay(); // 0 일
    const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
    const start = addDaysYmd(today, mondayOffset);
    return { start, end: addDaysYmd(start, 6) };
}

export function kstMonthRange(now = new Date()) {
    const today = toKstYmd(now);
    if (!today) return { start: '', end: '' };
    const start = `${today.slice(0, 7)}-01`;
    return { start, end: lastDayOfMonthYmd(start) };
}

/** 기본 구간: 이번 주(월~일, KST) */
export function defaultQuestCheckRange(now = new Date()) {
    return kstWeekRange(now);
}

export function questCheckPresetRange(preset, now = new Date()) {
    const today = toKstYmd(now);
    if (preset === 'today') return { start: today, end: today };
    if (preset === 'month') return kstMonthRange(now);
    return kstWeekRange(now);
}

export function normalizeQuestCheckRange(startYmd, endYmd) {
    const start = String(startYmd || '').slice(0, 10);
    const end = String(endYmd || '').slice(0, 10);
    if (!isYmd(start) || !isYmd(end)) {
        return { ok: false, error: '시작 날짜와 끝 날짜를 모두 골라 주세요.' };
    }
    if (end < start) {
        return { ok: false, error: '끝 날짜가 시작 날짜보다 앞설 수 없습니다.' };
    }
    return { ok: true, start, end };
}

export function buildQuestCheckFileName(startYmd, endYmd) {
    const start = isYmd(startYmd) ? startYmd : '날짜없음';
    const end = isYmd(endYmd) ? endYmd : '날짜없음';
    return `퀘스트체크내역_${start}_${end}.xlsx`;
}

function inRange(ymd, start, end) {
    return ymd && start && end && ymd >= start && ymd <= end;
}

function studentSortKey(sid) {
    const n = Number(sid);
    return Number.isFinite(n) ? n : sid;
}

function compareStudents(a, b) {
    const na = studentSortKey(a);
    const nb = studentSortKey(b);
    if (typeof na === 'number' && typeof nb === 'number') return na - nb;
    return String(a).localeCompare(String(b), 'ko');
}

function questTypeLabel(catalog, qId, fallbackType) {
    const hit = (catalog || []).find((q) => String(q.id) === String(qId));
    const type = (hit && hit.type) || fallbackType || '';
    return QUEST_TYPE_LABELS[type] || (type ? String(type) : '');
}

function questNameOf(catalog, qId, fallback) {
    const hit = (catalog || []).find((q) => String(q.id) === String(qId));
    return (hit && hit.name) || fallback || String(qId || '');
}

function eventYmd(entry) {
    if (!entry) return '';
    if (typeof entry.date === 'string' && YMD_RE.test(entry.date.slice(0, 10))) return entry.date.slice(0, 10);
    if (entry.timestamp) return toKstYmd(entry.timestamp);
    return '';
}

function actorLabel(entry, getName) {
    const by = entry && (entry.by || entry.actor);
    if (by == null || by === '') return '';
    const id = String(by);
    if (id === 'gm') return '선생님';
    if (id === 'gm_a') return '선생님(A)';
    const name = typeof getName === 'function' ? getName(id) : '';
    if (name && name !== id) return `${id} ${name}`;
    return id;
}

function listExportStudents(opts) {
    const ids = (opts.studentIds || []).map(String).filter((id) => id && id !== 'gm' && id !== 'gm_a');
    const byId = new Map((opts.students || []).map((s) => [String(s.id), s]));
    return ids
        .slice()
        .sort(compareStudents)
        .map((id) => byId.get(id) || { id });
}

/**
 * 지정 구간의 완료·취소 행을 모읍니다.
 * @returns {object[]}
 */
export function collectQuestCheckRows(opts) {
    const start = opts.startYmd;
    const end = opts.endYmd;
    const catalog = Array.isArray(opts.questCatalog) ? opts.questCatalog : [];
    const getName = opts.getName;
    const rows = [];

    listExportStudents(opts).forEach((stu) => {
        const sid = String(stu.id);
        const name = (getName && getName(sid)) || stu.name || sid;
        (Array.isArray(stu.questHistory) ? stu.questHistory : []).forEach((h) => {
            if (!h) return;
            const day = eventYmd(h);
            if (!inRange(day, start, end)) return;
            const qid = String(h.id || '');
            rows.push({
                date: day,
                time: h.timestamp ? toKstTime(h.timestamp) : '',
                timestamp: Math.max(0, Math.floor(Number(h.timestamp) || 0)),
                sid,
                name,
                questId: qid,
                questName: h.name || questNameOf(catalog, qid, qid),
                type: questTypeLabel(catalog, qid, h.type),
                status: QUEST_CHECK_STATUS.complete,
                xp: Math.floor(Number(h.xp) || 0),
                bong: Number(h.bong) || 0,
                actor: actorLabel(h, getName),
            });
        });
        (Array.isArray(stu.questCancels) ? stu.questCancels : []).forEach((c) => {
            if (!c) return;
            const day = eventYmd(c);
            if (!inRange(day, start, end)) return;
            const qid = String(c.id || '');
            rows.push({
                date: day,
                time: c.timestamp ? toKstTime(c.timestamp) : '',
                timestamp: Math.max(0, Math.floor(Number(c.timestamp) || 0)),
                sid,
                name,
                questId: qid,
                questName: c.name || questNameOf(catalog, qid, qid),
                type: questTypeLabel(catalog, qid, c.type),
                status: QUEST_CHECK_STATUS.cancel,
                xp: 0,
                bong: 0,
                actor: actorLabel(c, getName),
            });
        });
    });

    rows.sort((a, b) => {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
        if (a.time !== b.time) return String(a.time).localeCompare(String(b.time));
        const sidCmp = compareStudents(a.sid, b.sid);
        if (sidCmp) return sidCmp;
        return String(a.questName).localeCompare(String(b.questName), 'ko');
    });
    return rows;
}

export function buildQuestCheckDetailRows(events) {
    const rows = [QUEST_CHECK_DETAIL_HEADERS.slice()];
    (events || []).forEach((e) => {
        rows.push([
            e.date || '',
            e.time || '',
            e.sid || '',
            e.name || '',
            e.questName || '',
            e.type || '',
            e.status || '',
            e.status === QUEST_CHECK_STATUS.complete ? (Number(e.xp) || 0) : '',
            e.status === QUEST_CHECK_STATUS.complete ? (Number(e.bong) || 0) : '',
            e.actor || '',
        ]);
    });
    return rows;
}

export function buildQuestCheckByDateRows(events) {
    const rows = [QUEST_CHECK_BY_DATE_HEADERS.slice()];
    const map = new Map();
    (events || []).forEach((e) => {
        const key = `${e.sid}|${e.date}`;
        if (!map.has(key)) {
            map.set(key, {
                sid: e.sid,
                name: e.name,
                date: e.date,
                complete: 0,
                cancel: 0,
                xp: 0,
                bong: 0,
            });
        }
        const row = map.get(key);
        if (e.status === QUEST_CHECK_STATUS.cancel) row.cancel += 1;
        else {
            row.complete += 1;
            row.xp += Number(e.xp) || 0;
            row.bong += Number(e.bong) || 0;
        }
    });
    [...map.values()]
        .sort((a, b) => compareStudents(a.sid, b.sid) || String(a.date).localeCompare(String(b.date)))
        .forEach((r) => {
            rows.push([r.sid, r.name, r.date, r.complete, r.cancel, r.xp, r.bong]);
        });
    return rows;
}

export function buildQuestCheckTotalsRows(events) {
    const rows = [QUEST_CHECK_TOTALS_HEADERS.slice()];
    const map = new Map();
    (events || []).forEach((e) => {
        if (!map.has(e.sid)) {
            map.set(e.sid, {
                sid: e.sid,
                name: e.name,
                complete: 0,
                cancel: 0,
                xp: 0,
                bong: 0,
            });
        }
        const row = map.get(e.sid);
        if (e.status === QUEST_CHECK_STATUS.cancel) row.cancel += 1;
        else {
            row.complete += 1;
            row.xp += Number(e.xp) || 0;
            row.bong += Number(e.bong) || 0;
        }
    });
    [...map.values()]
        .sort((a, b) => compareStudents(a.sid, b.sid))
        .forEach((r) => {
            rows.push([r.sid, r.name, r.complete, r.cancel, r.xp, r.bong]);
        });
    return rows;
}

function buildGuideRows(opts, events) {
    const complete = (events || []).filter((e) => e.status === QUEST_CHECK_STATUS.complete).length;
    const cancel = (events || []).filter((e) => e.status === QUEST_CHECK_STATUS.cancel).length;
    return [
        ['퀘스트 체크 내역 안내'],
        ['기간', `${opts.startYmd} ~ ${opts.endYmd}`],
        ['시간대', 'Asia/Seoul (한국 시간)'],
        ['상세 건수', events.length],
        ['완료', complete],
        ['취소', cancel],
        [''],
        ['이 파일은 학생 문서에 남아 있는 퀘스트 완료 기록(questHistory)과 취소 기록(questCancels)을 모은 것입니다.'],
        ['오늘 화면의 체크칸만 보고 만든 것이 아니라, 예전에 완료한 날짜가 남아 있으면 그 날짜까지 나옵니다.'],
        ['취소 기록은 학생마다 최근 60건만 남습니다. 그보다 오래된 취소는 없을 수 있습니다.'],
        ['시즌 2 시작이나 학생 초기화를 하면 기록이 비워집니다.'],
        ['처리자 칸은 이 기능이 생긴 뒤부터 채워집니다. 예전 기록은 비어 있을 수 있습니다. 학생 본인이 체크하면 학번이 들어갑니다.'],
        ['선생님(마스터)이 대신 눌러 주는 기능은 없어서, 처리자는 보통 학생 본인입니다.'],
    ];
}

const DETAIL_COLS = [
    { wch: 12 }, { wch: 10 }, { wch: 8 }, { wch: 12 }, { wch: 22 },
    { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 16 },
];
const SUMMARY_COLS = [
    { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 },
];
const TOTAL_COLS = [
    { wch: 8 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 },
];

/**
 * 엑셀에 넣을 시트 묶음.
 * @returns {{ sheets: { name: string, rows: any[][], cols?: object[] }[], fileName: string, detailCount: number }}
 */
export function buildQuestCheckExport(opts) {
    const parsed = normalizeQuestCheckRange(opts && opts.startYmd, opts && opts.endYmd);
    if (!parsed.ok) throw new Error(parsed.error);
    const events = collectQuestCheckRows({ ...opts, startYmd: parsed.start, endYmd: parsed.end });
    const sheets = [
        { name: '상세', rows: buildQuestCheckDetailRows(events), cols: DETAIL_COLS },
        { name: '학생별날짜', rows: buildQuestCheckByDateRows(events), cols: SUMMARY_COLS },
        { name: '학생합계', rows: buildQuestCheckTotalsRows(events), cols: TOTAL_COLS },
        { name: '안내', rows: buildGuideRows({ startYmd: parsed.start, endYmd: parsed.end }, events), cols: [{ wch: 88 }, { wch: 28 }] },
    ];
    return {
        sheets,
        fileName: buildQuestCheckFileName(parsed.start, parsed.end),
        detailCount: events.length,
        startYmd: parsed.start,
        endYmd: parsed.end,
    };
}

export function sheetsToWorkbook(XLSX, sheets) {
    const wb = XLSX.utils.book_new();
    (sheets || []).forEach((sh) => {
        const name = String(sh.name || 'Sheet').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet';
        const rows = sh.rows && sh.rows.length ? sh.rows : [['(데이터 없음)']];
        const ws = XLSX.utils.aoa_to_sheet(rows);
        if (sh.cols) ws['!cols'] = sh.cols;
        XLSX.utils.book_append_sheet(wb, ws, name);
    });
    if (!wb.SheetNames.length) {
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['(데이터 없음)']]), 'Sheet');
    }
    return wb;
}

let xlsxImportPromise = null;

function loadXlsx() {
    if (!xlsxImportPromise) xlsxImportPromise = import('xlsx');
    return xlsxImportPromise;
}

/** 브라우저에서 .xlsx 파일을 받습니다. SheetJS는 이때만 불러옵니다. */
export async function downloadQuestCheckXlsx(opts) {
    const built = buildQuestCheckExport(opts);
    const XLSX = await loadXlsx();
    const wb = sheetsToWorkbook(XLSX, built.sheets);
    XLSX.writeFile(wb, built.fileName);
    return {
        fileName: built.fileName,
        sheetCount: wb.SheetNames.length,
        detailCount: built.detailCount,
    };
}
