/**
 * 복권상점 도박형 아이템 추첨.
 * 랜덤 박스·미스테리 박스(주사위)의 성공률은 예전 균등 추첨 대비 20% 낮춥니다(×0.8).
 * rng는 [0, 1) 난수를 돌려주는 함수이며, 테스트에서 주입할 수 있습니다.
 */

/** 랜덤 박스 금액 구간(10B 단위, 0~100) */
export const RANDOM_BOX_AMOUNTS = Object.freeze([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);

/** 구매가(50B)를 넘는 이득 구간 */
export const RANDOM_BOX_WIN_AMOUNTS = Object.freeze([60, 70, 80, 90, 100]);

/** 손해·본전 구간 */
export const RANDOM_BOX_LOSE_AMOUNTS = Object.freeze([0, 10, 20, 30, 40, 50]);

/**
 * 이득 구간 합계 확률. 예전 5/11의 80%.
 * 각 이득 금액은 4/55, 각 손해·본전 금액은 7/66.
 */
export const RANDOM_BOX_WIN_PROB = 4 / 11;

/** 미스테리 박스 성공 확률. 예전 1/6의 80%. */
export const MYSTERY_DICE_WIN_PROB = 2 / 15;

const RANDOM_BOX_BUCKETS = 330;
const RANDOM_BOX_WIN_BUCKET = 24; // 24/330 = 4/55
const RANDOM_BOX_LOSE_BUCKET = 35; // 35/330 = 7/66
const RANDOM_BOX_WIN_TOTAL = RANDOM_BOX_WIN_BUCKET * RANDOM_BOX_WIN_AMOUNTS.length; // 120/330 = 4/11

const MYSTERY_DICE_BUCKETS = 75;
const MYSTERY_DICE_WIN_BUCKETS = 10; // 10/75 = 2/15
const MYSTERY_DICE_LOSE_BUCKET = 13; // 13/75, 나머지 5눈에 균등

function unitRandom(rng) {
    const fn = typeof rng === 'function' ? rng : Math.random;
    const n = Number(fn());
    if (!Number.isFinite(n) || n <= 0) return 0;
    if (n >= 1) return 1 - Number.EPSILON;
    return n;
}

function bucketIndex(unit, buckets) {
    return Math.min(buckets - 1, Math.floor(unit * buckets));
}

/**
 * 랜덤 박스 당첨 금액(0~100, 10 단위)을 뽑습니다.
 * @param {() => number} [rng]
 * @returns {number}
 */
export function rollRandomBoxAmount(rng = Math.random) {
    const i = bucketIndex(unitRandom(rng), RANDOM_BOX_BUCKETS);
    if (i < RANDOM_BOX_WIN_TOTAL) {
        return RANDOM_BOX_WIN_AMOUNTS[Math.floor(i / RANDOM_BOX_WIN_BUCKET)];
    }
    const loseIndex = Math.floor((i - RANDOM_BOX_WIN_TOTAL) / RANDOM_BOX_LOSE_BUCKET);
    return RANDOM_BOX_LOSE_AMOUNTS[Math.min(RANDOM_BOX_LOSE_AMOUNTS.length - 1, loseIndex)];
}

/**
 * 미스테리 박스 주사위 눈(1~6)을 뽑습니다.
 * 당첨(2/15)이면 고른 눈을, 미당첨이면 나머지 5눈 중 하나를 균등하게 돌려줍니다.
 * @param {number} pick 학생이 고른 눈(1~6)
 * @param {() => number} [rng]
 * @returns {number}
 */
export function rollMysteryDiceFace(pick, rng = Math.random) {
    const chosen = Number(pick);
    if (!Number.isInteger(chosen) || chosen < 1 || chosen > 6) {
        throw new RangeError('mystery dice pick must be an integer from 1 to 6');
    }
    const i = bucketIndex(unitRandom(rng), MYSTERY_DICE_BUCKETS);
    if (i < MYSTERY_DICE_WIN_BUCKETS) return chosen;
    const others = [1, 2, 3, 4, 5, 6].filter((face) => face !== chosen);
    const loseIndex = Math.floor((i - MYSTERY_DICE_WIN_BUCKETS) / MYSTERY_DICE_LOSE_BUCKET);
    return others[Math.min(others.length - 1, loseIndex)];
}
