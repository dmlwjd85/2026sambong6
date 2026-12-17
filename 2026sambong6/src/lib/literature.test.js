import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
    LITERATURE_DEFAULT_REWARD_XP,
    LITERATURE_THOUGHT_MIN,
    applyDiaryReview,
    applyDiaryTeacherNote,
    applyReadingLogReview,
    applyReadingTeacherNote,
    captureLiteratureNoteDrafts,
    clipDiaryBodyLive,
    diaryBodyLength,
    diaryLocalDraftKey,
    restoreLiteratureNoteDrafts,
    stripTeacherNoteForStudentWrite,
    teacherNoteOnlyPatch,
    canApproveDiary,
    canApproveReadingLog,
    canViewDiary,
    countApprovedReadingLogs,
    diariesVisibleTo,
    diaryDocId,
    diaryHasDrawing,
    diarySubmitState,
    literatureArrivalMessage,
    LITERATURE_DIARY_MAX,
    literaturePendingCounts,
    pendingDiaries,
    pendingReadingLogs,
    parseDiaryLocalDraft,
    pickDiaryComposerSource,
    readingLogDocId,
    readingLogSubmitState,
    readingLogsForStudent,
    readingLogsVisibleTo,
    sanitizeDiaryEntry,
    sanitizeLiteratureRewards,
    sanitizeReadingLog,
    shouldReplaceDiaryComposer,
    validateDiaryDraft,
    validateReadingLogDraft,
} from './literature.js';

describe('독서기록장', () => {
    it('제목·지은이·출판사·생각이 있어야 제출한다', () => {
        const bad = validateReadingLogDraft({
            studentId: '12',
            date: '2026-09-02',
            title: '책',
            author: '작가',
            publisher: '출판',
            thought: '짧음',
        });
        assert.equal(bad.ok, false);
        assert.equal(bad.reason, 'thought');
        const thought = '이 책을 읽고 친구에게 더 잘해 줘야겠다고 생각했어요.';
        assert.ok(Array.from(thought).length >= LITERATURE_THOUGHT_MIN);
        const ok = validateReadingLogDraft({
            studentId: '12',
            date: '2026-09-02',
            title: '책',
            author: '작가',
            publisher: '출판',
            thought,
        });
        assert.equal(ok.ok, true);
        assert.equal(ok.log.status, 'pending');
    });

    it('하루에 대기·승인이 있으면 또 내지 못한다', () => {
        const logs = [
            sanitizeReadingLog({ studentId: '12', date: '2026-09-02', status: 'pending', title: 'A' }),
        ];
        const blocked = readingLogSubmitState(logs, '12', '2026-09-02');
        assert.equal(blocked.ok, false);
        assert.equal(blocked.reason, 'pending');
        const otherDay = readingLogSubmitState(logs, '12', '2026-09-03');
        assert.equal(otherDay.ok, true);
        const rejected = readingLogSubmitState([
            sanitizeReadingLog({ studentId: '12', date: '2026-09-02', status: 'rejected', title: 'A' }),
        ], '12', '2026-09-02');
        assert.equal(rejected.ok, true);
        assert.equal(rejected.reason, 'resubmit');
    });

    it('교사가 확인하면 미리 정한 보상을 지급한다', () => {
        const log = sanitizeReadingLog({ studentId: '12', date: '2026-09-02', status: 'pending', thought: 'x'.repeat(20) });
        assert.equal(canApproveReadingLog(log), true);
        const reviewed = applyReadingLogReview(log, 'approve', '', { readingRewardXp: 30, readingRewardBong: 4 }, 1);
        assert.equal(reviewed.skip, false);
        assert.equal(reviewed.log.status, 'approved');
        assert.equal(reviewed.log.rewarded, true);
        assert.equal(reviewed.grantXp, 30);
        assert.equal(reviewed.grantBong, 4);
        const again = applyReadingLogReview(reviewed.log, 'approve', '', { readingRewardXp: 30, readingRewardBong: 4 }, 2);
        assert.equal(again.skip, true);
        assert.equal(sanitizeLiteratureRewards({}).readingRewardXp, LITERATURE_DEFAULT_REWARD_XP);
        assert.equal(countApprovedReadingLogs([reviewed.log], '12'), 1);
        assert.equal(pendingReadingLogs([log]).length, 1);
        assert.equal(readingLogDocId('12', '2026-09-02'), 'rlog_12_2026-09-02');
        const older = sanitizeReadingLog({ studentId: '12', date: '2026-09-01', status: 'approved', title: '어제' });
        const stacked = readingLogsForStudent([reviewed.log, older, sanitizeReadingLog({ studentId: '1', date: '2026-09-02', title: '다른 학생' })], '12');
        assert.equal(stacked.length, 2);
        assert.equal(stacked[0].date, '2026-09-02');
        assert.equal(readingLogsVisibleTo({ id: '1' }, stacked).length, 0);
        assert.equal(readingLogsVisibleTo({ isAdmin: true }, stacked).length, 2);
        const noted = applyReadingTeacherNote(reviewed.log, '잘 읽었어요', 9);
        assert.equal(noted.skip, false);
        assert.equal(noted.log.teacherNote, '잘 읽었어요');
        assert.equal(noted.log.teacherNoteAt, 9);
        assert.equal(noted.log.rewarded, true);
        assert.equal(noted.log.status, 'approved');
    });
});

describe('일기장', () => {
    it('교사만 다른 학생 일기를 본다', () => {
        const entry = sanitizeDiaryEntry({
            studentId: '12',
            date: '2026-09-02',
            weather: 'rain',
            mood: 'happy',
            body: '오늘 비가 왔다.',
            strokes: [{ color: '#111', width: 2, pts: [0.1, 0.1, 0.2, 0.2, 0.3, 0.25] }],
        });
        assert.equal(entry.weather, 'rain');
        assert.equal(canViewDiary({ id: '12' }, entry), true);
        assert.equal(canViewDiary({ id: '1' }, entry), false);
        assert.equal(canViewDiary({ isAdmin: true, id: 'gm' }, entry), true);
        assert.equal(diaryHasDrawing(entry), true);
        assert.equal(diaryHasDrawing({ strokes: [] }), false);
        const visible = diariesVisibleTo({ id: '1' }, [entry]);
        assert.equal(visible.length, 0);
        assert.equal(diaryDocId('12', '2026-09-02'), 'diary_12_2026-09-02');
        const empty = validateDiaryDraft({ studentId: '12', date: '2026-09-02', body: '', strokes: [] });
        assert.equal(empty.ok, false);
        const ok = validateDiaryDraft({ studentId: '12', date: '2026-09-02', body: '오늘 하루' });
        assert.equal(ok.ok, true);
        assert.equal(ok.entry.status, 'pending');
        const long = '가'.repeat(LITERATURE_DIARY_MAX + 20);
        const clipped = sanitizeDiaryEntry({ studentId: '12', date: '2026-09-02', body: long });
        assert.equal(Array.from(clipped.body).length, LITERATURE_DIARY_MAX);
        assert.equal(LITERATURE_DIARY_MAX, 4000);
        assert.equal(diaryBodyLength('가나다\n'), 4);
        assert.equal(clipDiaryBodyLive(' 오늘 \n', 2), ' 오');
    });

    it('쓰던 일기는 화면을 다시 그려도 서버 빈값으로 덮지 않는다', () => {
        assert.equal(shouldReplaceDiaryComposer({
            prevKey: '12|2026-09-11',
            nextKey: '12|2026-09-11',
            localBody: '길게 쓴 글',
            serverBody: '',
        }), false);
        assert.equal(shouldReplaceDiaryComposer({
            prevKey: '',
            nextKey: '12|2026-09-11',
            localBody: '길게 쓴 글',
            serverBody: '',
            keepLocalDraft: true,
        }), false);
        assert.equal(shouldReplaceDiaryComposer({
            prevKey: '',
            nextKey: '12|2026-09-11',
            localBody: '길게 쓴 글',
            drawing: true,
        }), false);
        assert.equal(shouldReplaceDiaryComposer({
            prevKey: '12|2026-09-11',
            nextKey: '7|2026-09-11',
            localBody: '다른 학생 글',
            keepLocalDraft: false,
        }), true);
        assert.equal(shouldReplaceDiaryComposer({
            prevKey: '',
            nextKey: '12|2026-09-11',
            localBody: '',
            serverBody: '저장된 일기',
        }), true);
        const draft = parseDiaryLocalDraft(JSON.stringify({
            body: '초안',
            weather: 'rain',
            mood: 'happy',
            updatedAt: 20,
            strokes: [{ color: '#111', width: 2, pts: [0.1, 0.1, 0.2, 0.2] }],
        }));
        const picked = pickDiaryComposerSource({
            serverBody: '서버',
            serverStrokes: [],
            serverUpdatedAt: 10,
            draft,
        });
        assert.equal(picked.body, '초안');
        assert.equal(picked.fromDraft, true);
        assert.equal(diaryLocalDraftKey('cls', '12', '2026-09-11'), 'sambong_diary_draft_cls_12_2026-09-11');
    });

    it('확인 전까지는 같은 날을 고쳐 저장하고, 확인하면 보상을 준다', () => {
        const pending = sanitizeDiaryEntry({ studentId: '12', date: '2026-09-02', body: '오늘 하루', status: 'pending' });
        const updating = diarySubmitState([pending], '12', '2026-09-02');
        assert.equal(updating.ok, true);
        assert.equal(updating.reason, 'update');
        assert.equal(canApproveDiary(pending), true);
        const reviewed = applyDiaryReview(pending, 'approve', '잘 썼어요', { diaryRewardXp: 15, diaryRewardBong: 3 }, 1);
        assert.equal(reviewed.skip, false);
        assert.equal(reviewed.entry.status, 'approved');
        assert.equal(reviewed.entry.rewarded, true);
        assert.equal(reviewed.grantXp, 15);
        assert.equal(reviewed.grantBong, 3);
        const locked = diarySubmitState([reviewed.entry], '12', '2026-09-02');
        assert.equal(locked.ok, true);
        assert.equal(locked.reason, 'revise');
        const noted = applyDiaryTeacherNote(reviewed.entry, '나중에 한마디', 9);
        assert.equal(noted.skip, false);
        assert.equal(noted.entry.teacherNote, '나중에 한마디');
        assert.equal(noted.entry.rewarded, true);
        assert.equal(noted.entry.status, 'approved');
        const again = applyDiaryReview(reviewed.entry, 'approve', '', { diaryRewardXp: 15, diaryRewardBong: 3 }, 2);
        assert.equal(again.skip, true);
        const rejected = applyDiaryReview(pending, 'reject', '조금 더 써 보자', {}, 3);
        assert.equal(rejected.entry.status, 'rejected');
        assert.equal(rejected.grantXp, 0);
        const resubmit = diarySubmitState([rejected.entry], '12', '2026-09-02');
        assert.equal(resubmit.ok, true);
        assert.equal(resubmit.reason, 'resubmit');
        assert.equal(pendingDiaries([pending]).length, 1);
        const pay = sanitizeLiteratureRewards({ readingRewardXp: 22, readingRewardBong: 6 });
        assert.equal(pay.diaryRewardXp, 22);
        assert.equal(pay.diaryRewardBong, 6);
        const counts = literaturePendingCounts(
            [sanitizeReadingLog({ studentId: '1', date: '2026-09-02', status: 'pending' })],
            [pending],
        );
        assert.equal(counts.reading, 1);
        assert.equal(counts.diary, 1);
        assert.equal(counts.total, 2);
        assert.match(literatureArrivalMessage(counts), /독서기록 1건/);
        assert.match(literatureArrivalMessage(counts), /일기 1건/);
        assert.equal(literatureArrivalMessage({ reading: 0, diary: 0 }), '');
    });

    it('학생 저장은 선생님 한마디를 덮지 않고, 다시 그려도 입력 중인 한마디를 되살린다', () => {
        const entry = sanitizeDiaryEntry({
            studentId: '12',
            date: '2026-09-02',
            body: '오늘 하루',
            teacherNote: '잘 썼어요',
            teacherNoteAt: 5,
        });
        const stripped = stripTeacherNoteForStudentWrite({ ...entry, body: '고친 일기' });
        assert.equal('teacherNote' in stripped, false);
        assert.equal('teacherNoteAt' in stripped, false);
        assert.equal(stripped.body, '고친 일기');
        const patch = teacherNoteOnlyPatch('나중에 고침', 9);
        assert.equal(patch.teacherNote, '나중에 고침');
        assert.equal(patch.teacherNoteAt, 9);
        assert.deepEqual(Object.keys(patch).sort(), ['teacherNote', 'teacherNoteAt']);
        const inputs = {
            diaryTeacherNoteInput: {
                id: 'diaryTeacherNoteInput',
                value: '잘 썼어요',
                selectionStart: 2,
                selectionEnd: 2,
                focused: false,
                focus() { this.focused = true; },
                setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; },
            },
            reviewNote_r1: { id: 'reviewNote_r1', value: '확인 한마디' },
        };
        const root = {
            querySelectorAll() { return [inputs.diaryTeacherNoteInput, inputs.reviewNote_r1]; },
            getElementById(id) { return inputs[id] || null; },
        };
        const cap = captureLiteratureNoteDrafts(root, inputs.diaryTeacherNoteInput);
        inputs.diaryTeacherNoteInput.value = '';
        inputs.reviewNote_r1.value = '';
        restoreLiteratureNoteDrafts(root, cap);
        assert.equal(inputs.diaryTeacherNoteInput.value, '잘 썼어요');
        assert.equal(inputs.reviewNote_r1.value, '확인 한마디');
        assert.equal(inputs.diaryTeacherNoteInput.focused, true);
    });
});

describe('일기 저장 중 다시 쓰기', async () => {
    const L = await import('./literature.js');
    it('저장을 시작한 뒤 순번이 늘면 스냅샷으로 끝내지 않아요', () => {
        assert.equal(L.diarySaveNeedsFollowUp(3, 3), false);
        assert.equal(L.diarySaveNeedsFollowUp(3, 4), true);
        assert.equal(L.diarySaveNeedsFollowUp(0, 0), false);
        // 로그인 확인 동안 3에서 5가 됐다면, 5에서 찍은 스냅샷만 '이미 저장'입니다.
        assert.equal(L.diarySaveNeedsFollowUp(5, 5), false);
        assert.equal(L.diarySaveNeedsFollowUp(3, 5), true);
    });

    it('본문과 순번을 보내는 순간에 같이 찍고, 실패한 본문을 그대로 다시 쓰지 않아요', () => {
        const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../sambongWorld.js'), 'utf8');
        const start = src.indexOf('async function persistDiaryEntry');
        const end = src.indexOf('window.saveDiaryEntry');
        assert.ok(start > 0 && end > start, '일기 저장 함수가 있어야 합니다');
        const body = src.slice(start, end);
        const savingAt = body.indexOf('_diarySaving = true');
        const authAt = body.indexOf('ensureAnonAuthReady');
        const payloadAt = body.indexOf('const payload = readDiarySavePayload()');
        const stampAt = body.indexOf('const seqAtSave = _diaryEditSeq');
        assert.ok(savingAt > 0 && savingAt < authAt, '로그인 확인 중에도 다른 저장이 끼어들면 안 됩니다');
        assert.ok(authAt > 0 && payloadAt > authAt && stampAt > payloadAt, '순번은 로그인 확인 뒤에 찍어야 합니다');
        assert.equal(body.slice(payloadAt, stampAt).includes('await'), false, '스냅샷과 순번 사이에 대기가 있으면 그 사이 입력이 지워집니다');
        assert.equal(body.includes('runWithNetworkRetry'), false, '실패한 스냅샷을 재시도 줄에 넣으면 나중 글을 덮습니다');
        assert.match(body, /persistDiaryEntry\(\{ silent: true \}\)/);
    });
});

describe('독서기록 기기 초안', async () => {
    const L = await import('./literature.js');
    it('읽고 난 생각은 3000자까지 들어가요', () => {
        const long = '가'.repeat(2500);
        const log = L.sanitizeReadingLog({ thought: long });
        assert.equal(Array.from(log.thought).length, 2500);
        assert.equal(Array.from(L.sanitizeReadingLog({ thought: '나'.repeat(4000) }).thought).length, L.LITERATURE_THOUGHT_MAX);
    });
    it('초안을 읽고, 빈 초안은 버려요', () => {
        assert.equal(L.parseReadingLocalDraft('{"thought":"  "}'), null);
        assert.equal(L.parseReadingLocalDraft('깨진 글'), null);
        const d = L.parseReadingLocalDraft(JSON.stringify({ title: '어린 왕자', thought: '좋았다', updatedAt: 5, stars: 4 }));
        assert.equal(d.title, '어린 왕자');
        assert.equal(d.stars, 4);
    });
    it('서버에 낸 것보다 나중에 쓴 다른 내용일 때만 초안을 써요', () => {
        const d = L.parseReadingLocalDraft({ title: 'a', thought: '생각이 길어요', updatedAt: 100 });
        assert.equal(L.pickReadingDraft({ draft: d }), d);
        assert.equal(L.pickReadingDraft({ draft: d, editable: false }), null);
        assert.equal(L.pickReadingDraft({ draft: d, serverLog: { submittedAt: 200, title: 'b' } }), null);
        assert.equal(L.pickReadingDraft({ draft: d, serverLog: { submittedAt: 50, title: 'b' } }), d);
        assert.equal(L.pickReadingDraft({ draft: d, serverLog: { submittedAt: 50, title: 'a', author: '', publisher: '', genre: '', quote: '', thought: '생각이 길어요' } }), null);
    });
});
