import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * 광장 학생 카드 '보석 결정'(시안 A) 회귀 테스트.
 * 앱 본체(sambongWorld.js)는 브라우저 전용이라, 실제 소스의 LEVEL_DATA·getLevelInfo·tierClass 줄을
 * 그대로 잘라 와서 돌려 봅니다. 마스터가 카드를 눌러 +2 XP를 줄 때 등급 경계를 넘으면 카드 보석도 바뀌어야 해요.
 */
const src = fs.readFileSync(fileURLToPath(new URL('../sambongWorld.js', import.meta.url)), 'utf8');
const css = fs.readFileSync(fileURLToPath(new URL('../index.css', import.meta.url)), 'utf8');

function sliceBetween(text, startMarker, endMarker) {
    const s = text.indexOf(startMarker);
    assert.ok(s >= 0, `${startMarker} 를 찾지 못했어요`);
    const e = text.indexOf(endMarker, s + startMarker.length);
    assert.ok(e > s, `${endMarker} 를 찾지 못했어요`);
    return text.slice(s, e + endMarker.length);
}

const levelDataSrc = sliceBetween(src, 'const LEVEL_DATA = [', '];');
const getLevelInfoSrc = sliceBetween(src, 'function getLevelInfo(xp) {', 'index: LEVEL_DATA.length-1}; \n        }');
const tierLineSrc = src.split('\n').find((l) => l.includes('const tierClass = ') && l.includes('plaza-tier-'));
const hasAuraLineSrc = src.split('\n').find((l) => l.includes('const hasAuraSkin = '));
assert.ok(tierLineSrc && hasAuraLineSrc, 'renderPlaza 의 tierClass/hasAuraSkin 줄이 있어야 해요');

// eslint-disable-next-line no-new-func
const { LEVEL_DATA, getLevelInfo, tierClassFor } = new Function(`
    ${levelDataSrc}
    ${getLevelInfoSrc}
    function tierClassFor(xp, aura) {
        const lv = getLevelInfo(xp);
        const border = aura ? aura.border : lv.info.borderColor;
        const glow = aura ? aura.glow : 'shadow-md';
        ${hasAuraLineSrc.trim()}
        ${tierLineSrc.trim()}
        return tierClass.trim();
    }
    return { LEVEL_DATA, getLevelInfo, tierClassFor };
`)();

const RINGS = ['saenaegi', 'chobo', 'jungsu', 'gosu', 'guardian', 'legend'];
const MASTER_CLICK_XP = 2;

describe('광장 카드 보석 등급(시안 A)', () => {
    it('등급은 여섯 개이고 순서가 새내기→전설이에요', () => {
        assert.deepEqual(LEVEL_DATA.map((d) => d.ring), RINGS);
        assert.deepEqual(LEVEL_DATA.map((d) => d.name), ['새내기', '초보', '중수', '고수', '수호자', '전설']);
    });

    it('등급마다 보석 색 변수 묶음이 CSS에 있어요', () => {
        for (const ring of RINGS) {
            const m = css.match(new RegExp(`\\.plaza-tier-${ring}\\s*\\{([^}]*)\\}`));
            assert.ok(m, `.plaza-tier-${ring} 규칙이 있어야 해요`);
            for (const v of ['--pt-g1', '--pt-g2', '--pt-g3', '--pt-edge', '--pt-plate', '--pt-ray', '--pt-fs']) {
                assert.match(m[1], new RegExp(`${v}\\s*:`), `${ring} 에 ${v} 가 있어야 해요`);
            }
        }
    });

    it('카드 클래스는 등급 이름을 그대로 따라가요', () => {
        const sample = [0, 520, 2800, 7200, 15800, 30500, 52000, 999999];
        const want = ['saenaegi', 'saenaegi', 'chobo', 'jungsu', 'gosu', 'guardian', 'legend', 'legend'];
        sample.forEach((xp, i) => assert.equal(tierClassFor(xp), `plaza-tier plaza-tier-${want[i]}`, `xp ${xp}`));
    });

    it('마스터가 카드를 눌러 +2 XP를 주면 경계에서 다음 보석으로 바뀌어요(전설까지)', () => {
        assert.match(src, /window\.plazaClickXP = async function[\s\S]{0,300}quickReward\('xp', 2, stuId, element\)/,
            '광장 카드 클릭 지급은 +2 XP 여야 해요');
        for (let i = 0; i < LEVEL_DATA.length - 1; i++) {
            const max = LEVEL_DATA[i].max;
            // 경계 바로 아래(max-1)와 경계(max)에서 +2 → 다음 등급
            for (const before of [max - 1, max]) {
                assert.equal(tierClassFor(before), `plaza-tier plaza-tier-${RINGS[i]}`, `${before}XP 는 ${RINGS[i]}`);
                assert.equal(tierClassFor(before + MASTER_CLICK_XP), `plaza-tier plaza-tier-${RINGS[i + 1]}`,
                    `${before}+2XP 는 ${RINGS[i + 1]}`);
            }
            // 경계에서 두 칸 아래는 +2 해도 그대로
            assert.equal(tierClassFor(max - 2 + MASTER_CLICK_XP), `plaza-tier plaza-tier-${RINGS[i]}`);
        }
        // 전설은 끝 — 아무리 눌러도 전설
        assert.equal(tierClassFor(40000 + MASTER_CLICK_XP * 1000), 'plaza-tier plaza-tier-legend');
    });

    it('오라 스킨을 끼면 plaza-tier-aura 가 붙어 오라 테두리·빛을 덮지 않아요', () => {
        assert.equal(tierClassFor(30500, { border: 'border-red-500', glow: 'shadow-[0_0_12px_red]' }),
            'plaza-tier plaza-tier-guardian plaza-tier-aura');
        assert.match(css, /\.plaza-card\.plaza-tier:not\(\.plaza-tier-aura\)\s*\{\s*border-color: var\(--pt-edge\)/);
    });

    it('renderPlaza 학생 카드에 등급 클래스가 붙고 쨈 글꼴은 한 번만 불러와요', () => {
        assert.match(src, /class="plaza-card [^"]*relative\$\{tierClass\}/);
        // 글꼴 CSS 는 한 함수에서만, 한 번만 불러와요
        const loader = sliceBetween(src, 'function loadAlkkagiFontsOnce(opts) {', '\n        }');
        assert.match(loader, /^function loadAlkkagiFontsOnce\(opts\) \{\s*if \(loadAlkkagiFontsOnce\.started\) return;/);
        assert.match(loader, /loadAlkkagiFontsOnce\.started = true;\s*loadAlkkagiTitleCssOnce\(\);\s*import\('\.\/alkkagiFonts\.css'\)/);
        // 입체 제목을 먼저 받는 중이면 알까기 판에서도 본문은 제목 뒤에 이어서 받아요(예약만 하고 돌아가요)
        assert.match(loader, /if \(prefetchAlkkagiTitleOnce\.holdBody\) \{[^}]*loadAlkkagiFontsOnce\.queued = true;\s*loadAlkkagiTitleCssOnce\(\);\s*return;\s*\}\s*loadAlkkagiFontsOnce\.started = true;/);
        // 입체 제목 글꼴 CSS도 한 함수에서 한 번만 불러와요
        const titleCss = sliceBetween(src, 'function loadAlkkagiTitleCssOnce() {', '\n        }');
        assert.match(titleCss, /if \(!loadAlkkagiTitleCssOnce\.p\) loadAlkkagiTitleCssOnce\.p = import\('\.\/alkkagiTitleFont\.css'\)/);
        assert.equal(src.split("import('./alkkagiTitleFont.css')").length - 1, 1);
        // 입체 제목을 먼저 받는 중이면 한가할 때 본문 받기는 제목 뒤로 미뤄요
        assert.match(loader, /const run = \(\) => \{ if \(!prefetchAlkkagiTitleOnce\.holdBody\) loadAlkkagiFontsOnce\(\); \};/);
        // 한가할 때 불러오기는 한 번만 예약해요
        assert.match(loader, /if \(loadAlkkagiFontsOnce\.queued\) return;\s*loadAlkkagiFontsOnce\.queued = true;/);
        assert.match(loader, /requestIdleCallback\(run, \{ timeout: 2000 \}\)/);
        assert.equal(src.split("import('./alkkagiFonts.css')").length - 1, 1, '글꼴 CSS import 는 한 곳에만 있어야 해요');
        assert.match(css, /\.plaza-tier \.plaza-card-name \{[^}]*font-family: 'JJAEM Body'/);
    });

    it('B-1: 쨈 글꼴은 앱 시작이 아니라 광장이 보일 때만 불러와요', () => {
        // renderPlaza 는 광장이 숨어 있어도 앱 시작 때 불리므로, 여기서는 글꼴을 부르지 않아요
        const body = sliceBetween(src, 'window.renderPlaza = function(studentsData, gmData, gmaData) {', 'const createCard');
        assert.ok(body.length > 0);
        assert.doesNotMatch(body, /loadAlkkagiFontsOnce\(\)/);
        assert.doesNotMatch(body, /import\('\.\/alkkagiFonts\.css'\)/);
        // 광장 탭으로 바꿀 때 불러요
        const sw = sliceBetween(src, 'window.switchTab = function(tabId, subOrOpts) {', "if(activeSec) activeSec.classList.remove('hidden');");
        assert.ok(sw.length > 0);
        const afterShow = src.slice(src.indexOf("if(activeSec) activeSec.classList.remove('hidden');", src.indexOf('window.switchTab = function(tabId, subOrOpts) {')), src.indexOf("const activeBtn = document.getElementById('tab-' + tabId);"));
        assert.match(afterShow, /if \(tabId === 'plaza'\) loadAlkkagiFontsOnce\(\{ idle: true \}\);/);
        // 알까기 판도 같은 함수로 불러요
        assert.match(sliceBetween(src, 'function ensureAlkkagiBoard() {', '_alkBoard = createAlkkagiBoard('), /loadAlkkagiFontsOnce\(\);/);
    });

    it('알까기 입체 제목 조각은 광장·알까기 로비에서 첫 화면 직후 한 번만 미리 받아요', () => {
        const fn = sliceBetween(src, 'function prefetchAlkkagiTitleOnce() {', '\n        }\n');
        assert.ok(fn.length > 0);
        // 한 번만 예약해요
        assert.match(fn, /^function prefetchAlkkagiTitleOnce\(\) \{\s*if \(isSlowConnection\(window\.navigator\)\) return;\s*if \(prefetchAlkkagiTitleOnce\.queued\) return;\s*prefetchAlkkagiTitleOnce\.queued = true;/);
        // 첫 화면이 그려진 다음 프레임 뒤 바로(Safari는 setTimeout) 시작하고, 본문 글꼴이 끝나기를 기다리지 않아요
        assert.match(fn, /requestAnimationFrame\(\(\) => soon\(step\)\)/);
        assert.match(fn, /requestIdleCallback\(fn, \{ timeout: 300 \}\)/);
        assert.match(fn, /setTimeout\(fn, 50\)/);
        assert.doesNotMatch(fn, /document\.fonts\.ready/);
        // 성공·실패는 콘솔에만 가볍게 남겨요(DB에 쓰지 않아요)
        assert.match(fn, /console\.debug\('alkkagiTitlePrefetch', faces\.length \? 'ok' : 'none'/);
        assert.match(fn, /console\.debug\('alkkagiTitlePrefetch', 'fail', e\)/);
        assert.doesNotMatch(fn, /setDoc|updateDoc|addDoc|writeBatch|runTransaction/);
        // 제목 CSS → 제목 글꼴 순서로 받고, 끝나면(실패해도) 본문을 이어서 받아요. 15초가 넘으면 본문을 먼저 받아요
        assert.match(fn, /prefetchAlkkagiTitleOnce\.holdBody = true;/);
        assert.match(fn, /loadAlkkagiTitleCssOnce\(\)\s*\.then\(\(\) => document\.fonts\.load\(/);
        assert.match(fn, /\.finally\(releaseBody\)/);
        assert.match(fn, /setTimeout\(releaseBody, 15000\)/);
        assert.match(fn, /prefetchAlkkagiTitleOnce\.holdBody = false;\s*if \(loadAlkkagiFontsOnce\.queued\) loadAlkkagiFontsOnce\(\);/);
        // CSS에 있는 입체 제목 글꼴을 불러요(새 URL을 따로 받지 않아요). '알까기'만 넣어서 ks 조각 하나만 받아요
        assert.match(fn, /document\.fonts\.load\("48px 'JJAEM Title'", '알까기'\)/);
        assert.doesNotMatch(fn, /new FontFace|woff2|fetch\(/);
        assert.equal(src.split('document.fonts.load(').length - 1, 1);
        // 앱 시작(renderPlaza)에서는 부르지 않고, 광장 탭과 알까기 로비에서만 불러요
        const body = sliceBetween(src, 'window.renderPlaza = function(studentsData, gmData, gmaData) {', 'const createCard');
        assert.doesNotMatch(body, /prefetchAlkkagiTitleOnce/);
        assert.match(src, /if \(tabId === 'plaza'\) prefetchAlkkagiTitleOnce\(\);/);
        assert.match(sliceBetween(src, 'window.openBoardGameLobby = function (gameType) {', 'renderBoardGameLobby();'), /if \(def\.id === 'alkkagi'\) prefetchAlkkagiTitleOnce\(\);/);
        assert.equal(src.split('prefetchAlkkagiTitleOnce()').length - 1, 3);
    });

    it('숨쉬기 움직임은 수호자·전설만, 움직임 줄이기에서는 멈춰요', () => {
        const block = sliceBetween(css, '@media (prefers-reduced-motion: no-preference) {\n            .plaza-card.plaza-tier-guardian::before', '}\n        }');
        assert.match(block, /plaza-tier-guardian::before,\s*\.plaza-card\.plaza-tier-legend::before \{ animation: plaza-gem-breathe/);
        assert.doesNotMatch(block, /saenaegi|chobo|jungsu|gosu/);
        // C-2: 숨쉬는 빛살만 따로 합성해서 매 프레임 다시 그리지 않아요
        assert.match(block, /animation: plaza-gem-breathe 3\.2s ease-in-out infinite; will-change: opacity; \}/);
        assert.equal(css.split('will-change: opacity; }').length - 1, 1, '숨쉬는 빛살 말고 다른 등급에는 will-change 를 붙이지 않아요');
    });

    it('C-2: 고수·수호자·전설 안쪽 금선은 outline 대신 안쪽 그림자로 그려요(눌렀을 때도 유지)', () => {
        for (const ring of ['gosu', 'guardian', 'legend']) {
            const m = css.match(new RegExp(`\\.plaza-tier-${ring}\\s*\\{([^}]*)\\}`));
            assert.match(m[1], /--pt-rim-sh: inset 0 0 0 1px rgba\(2, 6, 23, 0\.35\), inset 0 0 0 2px var\(--pt-rim\);/, `${ring} 금선`);
        }
        for (const ring of ['saenaegi', 'chobo', 'jungsu']) {
            const m = css.match(new RegExp(`\\.plaza-tier-${ring}\\s*\\{([^}]*)\\}`));
            assert.doesNotMatch(m[1], /--pt-rim-sh/, `${ring} 는 금선 없어요`);
        }
        // 일반·눌림·전설 그림자 모두 금선 변수를 맨 앞에 둬요
        assert.match(css, /:not\(\.is-credit-default\) \{\s*box-shadow: var\(--pt-rim-sh, 0 0 0 0 transparent\), inset 0 1px 0 rgba\(255, 255, 255, 0\.22\)/);
        assert.match(css, /:not\(\.is-credit-default\):active \{\s*box-shadow: var\(--pt-rim-sh, 0 0 0 0 transparent\), inset 0 1px 0 rgba\(255, 255, 255, 0\.12\)/);
        assert.match(css, /plaza-tier-legend:not\(\.plaza-tier-aura\):not\(\.is-credit-default\):not\(:active\) \{\s*box-shadow: var\(--pt-rim-sh\), /);
        // outline 금선은 그림자를 따로 쓰는 신용불량 카드에만 남아요
        assert.doesNotMatch(css, /\.plaza-card\.plaza-tier-(gosu|guardian|legend):not\(\.plaza-tier-aura\)(,|\s*\{)/);
        const ol = css.match(/((?:\.plaza-card\.plaza-tier-\w+[^,{]*,?\s*)+)\{\s*outline: 1px solid var\(--pt-rim\);/);
        assert.ok(ol, 'outline 금선 규칙이 있어요');
        assert.equal(ol[1].split(',').filter(x => x.trim()).length, 3);
        for (const sel of ol[1].split(',').filter(x => x.trim())) assert.match(sel, /\.is-credit-default:not\(\.plaza-tier-aura\)/);
    });
});

describe('광장 카드 좁은 화면(폰 6칸 자리표)', () => {
    it('좁은 카드에서 따봉·역따봉이 카드 폭 안에서 반씩 나뉘어요', () => {
        const block = sliceBetween(css, '@container (max-width: 6rem) {', '.praise-btn img { width: 0.72rem; height: 0.72rem; }\n        }');
        assert.match(block, /\.praise-btn \{[^}]*flex: 1 1 0;[^}]*min-width: 0;/);
        assert.match(block, /flex-direction: column;/);
    });

    it('C-1: 320·360px 폰에서 수치는 두 줄(경험치 / 온도계·봉)이고 아주 좁으면 온도계 아이콘만 빼요', () => {
        const block = sliceBetween(css, '@container (max-width: 5.2rem) {', '\n        }');
        assert.match(block, /\.plaza-card-stats \{ flex-wrap: wrap;/);
        assert.match(block, /\.plaza-stat-xp \{ flex: 0 0 100%;/);
        assert.match(block, /\.plaza-learning-thermometer \{ min-width: 0; max-width: none;/);
        const tiny = sliceBetween(css, '@container (max-width: 2.9rem) {', '\n        }');
        assert.match(tiny, /\.plaza-therm-ico \{ display: none; \}/);
        // 온도계 아이콘은 따로 감싸서 숫자만 남길 수 있어요
        assert.match(src, /<span class="plaza-therm-ico" aria-hidden="true">🌡<\/span>\$\{value >= 0 \? '\+' : ''\}\$\{value\}<\/span>/);
    });

    it('C-1: 폰에서도 방패 배지는 보이고, 카드 안쪽 오른쪽 위에 깜빡이지 않게 붙어요', () => {
        const phone = sliceBetween(css, '.plaza-card-extra { display: none !important; }', '/* 자리표 연동');
        const badge = sliceBetween(phone, '.plaza-card .plaza-card-extra.plaza-hp-badge {', '}');
        assert.match(badge, /display: flex !important;/);
        assert.match(badge, /top: 0\.12rem;/);
        assert.match(badge, /right: 0\.12rem;/);
        assert.match(badge, /animation: none;/);
        assert.match(src, /plaza-card-extra plaza-hp-badge absolute/);
    });
});

describe('광장 이름표 등급 꾸밈', () => {
    it('학생 이름표에 등급 표시와 이름 글자가 나뉘고, 말줄임(truncate)은 쓰지 않아요', () => {
        assert.match(src, /class="plaza-card-name font-black w-full text-center" data-rank="\$\{lv\.info\.ring\}"/);
        assert.match(src, /plaza-name-mark" aria-hidden="true">\$\{lv\.info\.prop/);
        assert.match(src, /plaza-name-text">\$\{idLabel\}<\/span>/);
        const studentNameLine = src.split('\n').find((l) => l.includes('data-rank="${lv.info.ring}"'));
        assert.ok(studentNameLine, '학생 이름표 줄이 있어야 해요');
        assert.doesNotMatch(studentNameLine, /truncate/);
    });

    it('등급마다 이름 색·이름판·테두리·빛이 CSS 변수로 달라요', () => {
        const vars = ['--pt-name', '--pt-name-plate', '--pt-name-edge', '--pt-name-glow'];
        for (const ring of RINGS) {
            const m = css.match(new RegExp(`\\.plaza-tier-${ring}\\s*\\{([^}]*)\\}`));
            assert.ok(m, `.plaza-tier-${ring} 규칙이 있어야 해요`);
            for (const v of vars) {
                assert.match(m[1], new RegExp(`${v}\\s*:`), `${ring} 에 ${v} 가 있어야 해요`);
            }
        }
        assert.match(css, /\.plaza-card\.plaza-tier \.plaza-card-name:not\(\.plaza-staff-name\) \{[^}]*color: var\(--pt-name/);
        assert.match(css, /background-color: var\(--pt-name-plate/);
        assert.match(css, /border-color: var\(--pt-name-edge/);
        assert.match(css, /box-shadow: var\(--pt-name-glow/);
    });

    it('이름표는 굵고 검정 외곽이 있고, 매 프레임 움직임은 없어요', () => {
        assert.match(css, /\.plaza-tier \.plaza-card-name \{[^}]*font-weight: 900;/);
        const nameBlock = sliceBetween(css, '.plaza-card.plaza-tier .plaza-card-name:not(.plaza-staff-name) {', '.plaza-card.plaza-tier-guardian .plaza-card-name:not(.plaza-staff-name)::after,');
        assert.match(nameBlock, /text-shadow:/);
        assert.match(nameBlock, /overflow: visible;/);
        assert.match(nameBlock, /word-break: keep-all;/);
        assert.match(nameBlock, /overflow-wrap: normal;/);
        assert.doesNotMatch(nameBlock, /animation:/);
        assert.doesNotMatch(nameBlock, /will-change:/);
        assert.match(css, /\.plaza-cards-md \.plaza-card-name \{ font-size: 13px !important; \}/);
        assert.match(css, /\.plaza-cards-seating \.plaza-card-name \{\s*font-size: 12px !important;/);
        assert.match(css, /교실 TV\(큰 화면\)/);
        assert.match(css, /@media \(min-width: 1600px\) \{/);
    });

    it('수호자·전설 이름표만 별 표식이 있고 움직이지 않아요', () => {
        assert.match(css, /\.plaza-card\.plaza-tier-guardian \.plaza-card-name:not\(\.plaza-staff-name\)::after,\s*\.plaza-card\.plaza-tier-legend \.plaza-card-name:not\(\.plaza-staff-name\)::after \{/);
        assert.match(css, /content: '★';/);
        assert.doesNotMatch(css, /\.plaza-card-name[^{]*::after[^{]*animation:/);
        assert.doesNotMatch(css, /plaza-tier-saenaegi[^{]*::after/);
    });
});
