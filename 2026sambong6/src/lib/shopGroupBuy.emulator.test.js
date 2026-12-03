/**
 * Firestore 에뮬레이터에서만 실행합니다. FIRESTORE_EMULATOR_HOST 가 없으면 건너뜁니다.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import {
    connectFirestoreEmulator,
    doc,
    getDocFromServer,
    getFirestore,
    runTransaction,
    setDoc,
    terminate,
} from 'firebase/firestore';
import { commitShopGroupBuyContribute, commitShopGroupBuyRefund } from './shopGroupBuyCommit.js';

const fsHost = process.env.FIRESTORE_EMULATOR_HOST || '';
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';
const skip = !fsHost || !authHost;

function splitHost(raw) {
    const [host, port] = String(raw).split(':');
    return { host, port: Number(port) };
}

describe('공동구매 입금 에뮬레이터', { skip: skip ? '에뮬레이터 호스트가 없어 건너뜁니다' : false }, () => {
    /** @type {import('firebase/app').FirebaseApp} */
    let app;
    /** @type {import('firebase/firestore').Firestore} */
    let db;

    before(async () => {
        app = initializeApp({
            apiKey: 'demo',
            authDomain: 'demo.firebaseapp.com',
            projectId: 'demo-sambong-groupbuy',
        }, 'groupbuy-emulator');
        const auth = getAuth(app);
        const authAddr = splitHost(authHost);
        connectAuthEmulator(auth, `http://${authAddr.host}:${authAddr.port}`, { disableWarnings: true });
        db = getFirestore(app);
        const fsAddr = splitHost(fsHost);
        connectFirestoreEmulator(db, fsAddr.host, fsAddr.port);
        await signInAnonymously(auth);
    });

    after(async () => {
        if (db) await terminate(db);
        if (app) await deleteApp(app);
    });

    function refs(classId, studentId, shopId) {
        return {
            stuRef: doc(db, 'artifacts', classId, 'public', 'data', 'students', 'student_' + studentId),
            poolRef: doc(db, 'artifacts', classId, 'public', 'data', 'shopGroupBuy', shopId),
        };
    }

    it('N봉 입금은 지갑에서 정확히 N을 빼고 모금에 N을 더하며 기록을 남긴다', async () => {
        const classId = 'emulator-gb-exact';
        const { stuRef, poolRef } = refs(classId, '3', 's4');
        await setDoc(stuRef, { pin: '3333', xp: 1, bong: 80, bongChangeLog: [] });
        await setDoc(poolRef, { contributions: {} });
        const out = await runTransaction(db, (tx) => commitShopGroupBuyContribute(tx, {
            poolRef,
            stuRef,
            studentId: '3',
            amount: 12,
            target: 100,
            shopName: '체육시간',
            nowMs: 1700000000000,
        }));
        assert.equal(out.pay, 12);
        const stu = (await getDocFromServer(stuRef)).data();
        const pool = (await getDocFromServer(poolRef)).data();
        assert.equal(stu.bong, 68);
        assert.equal(pool.contributions['3'], 12);
        assert.equal(stu.bongChangeLog[0].delta, -12);
        assert.equal(stu.bongChangeLog[0].reason, '공동구매 참여: 체육시간');
    });

    it('남은 목표를 넘는 두 입금은 하나만 성공한다', async () => {
        const classId = 'emulator-gb-race';
        const a = refs(classId, '1', 's4');
        const b = refs(classId, '2', 's4');
        await setDoc(a.stuRef, { pin: '1111', xp: 1, bong: 50, bongChangeLog: [] });
        await setDoc(b.stuRef, { pin: '2222', xp: 1, bong: 50, bongChangeLog: [] });
        await setDoc(a.poolRef, { contributions: {} });
        const results = await Promise.allSettled([
            runTransaction(db, (tx) => commitShopGroupBuyContribute(tx, {
                poolRef: a.poolRef, stuRef: a.stuRef, studentId: '1', amount: 10, target: 10, shopName: '체육시간',
            })),
            runTransaction(db, (tx) => commitShopGroupBuyContribute(tx, {
                poolRef: b.poolRef, stuRef: b.stuRef, studentId: '2', amount: 10, target: 10, shopName: '체육시간',
            })),
        ]);
        const ok = results.filter((r) => r.status === 'fulfilled');
        const fail = results.filter((r) => r.status === 'rejected');
        assert.equal(ok.length, 1);
        assert.equal(fail.length, 1);
        const pool = (await getDocFromServer(a.poolRef)).data();
        const sum = Object.values(pool.contributions || {}).reduce((s, n) => s + Number(n), 0);
        assert.equal(sum, 10);
    });

    it('환불은 모금에서 빼고 10% 차감 후 지갑·기록에 남긴다', async () => {
        const classId = 'emulator-gb-refund';
        const { stuRef, poolRef } = refs(classId, '5', 's4');
        await setDoc(stuRef, { pin: '5555', xp: 1, bong: 20, bongChangeLog: [] });
        await setDoc(poolRef, { contributions: { '5': 10 } });
        const out = await runTransaction(db, (tx) => commitShopGroupBuyRefund(tx, {
            poolRef,
            stuRef,
            studentId: '5',
            amount: 10,
            shopName: '체육시간',
            nowMs: 1700000001000,
        }));
        assert.equal(out.refund, 9);
        const stu = (await getDocFromServer(stuRef)).data();
        const pool = (await getDocFromServer(poolRef)).data();
        assert.equal(stu.bong, 29);
        assert.equal(pool.contributions['5'] || 0, 0);
        assert.equal(stu.bongChangeLog[0].delta, 9);
        assert.match(stu.bongChangeLog[0].reason, /공동구매 환불/);
    });
});
