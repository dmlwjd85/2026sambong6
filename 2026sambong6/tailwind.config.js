/** @type {import('tailwindcss').Config} */

/**
 * 시즌 3 색 팔레트.
 * 화면 곳곳에 쓰인 Tailwind 색 이름(slate·amber·yellow·cyan·sky)은 그대로 두고 색 값만 바꿨어요.
 * 단계별 밝기는 Tailwind 기본값과 같게 맞춰서 글자 대비는 예전과 같아요.
 *  - slate  → 잉크 네이비(짙은 남색 계열 무채색)
 *  - amber  → 샴페인 골드(주황기를 덜어 낸 금색)
 *  - yellow → 따뜻한 금빛 노랑
 *  - cyan   → 아쿠아마린(형광기를 덜어 낸 청록)
 *  - sky    → 사파이어 블루
 * 같은 값이 src/index.css 맨 위 --s3-* 변수에도 있어요. 한쪽을 바꾸면 다른 쪽도 맞춰 주세요.
 */
const season3 = {
    slate: { 50: '#f8fafe', 100: '#f2f4fc', 200: '#e4e7f3', 300: '#ced3e6', 400: '#99a0bf', 500: '#687195', 600: '#495177', 700: '#363d61', 800: '#202645', 900: '#11152f', 950: '#040517' },
    amber: { 50: '#fdfbef', 100: '#faf3d4', 200: '#f5e7a7', 300: '#e7d47c', 400: '#e3c266', 500: '#dba552', 600: '#c98235', 700: '#a65e26', 800: '#87491f', 900: '#6f3d1b', 950: '#3f1f09' },
    yellow: { 50: '#fefcea', 100: '#fff8ca', 200: '#ffee99', 300: '#fadb63', 400: '#f5c848', 500: '#e4b03f', 600: '#c68b36', 700: '#9d6429', 800: '#814f23', 900: '#6d4121', 950: '#40210f' },
    cyan: { 50: '#effdfe', 100: '#d6f8fc', 200: '#b4f0f9', 300: '#85e4f4', 400: '#5ecee7', 500: '#4db2cd', 600: '#3e8eab', 700: '#32728a', 800: '#2c5c70', 900: '#264c5e', 950: '#153240' },
    sky: { 50: '#f2f8ff', 100: '#e3f1fd', 200: '#c2e4fc', 300: '#90cffb', 400: '#61b8f5', 500: '#4da0e5', 600: '#3f80c2', 700: '#31669d', 800: '#295682', 900: '#23486c', 950: '#162d47' },
};

export default {
    content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
    theme: {
        extend: {
            fontFamily: {
                sans: ['Noto Sans KR', 'sans-serif'],
                display: ['Black Han Sans', 'sans-serif'],
            },
            colors: {
                ...season3,
                'sb-bg': '#11152f',
                'sb-panel': '#1a1f3e',
                'sb-gold': '#e7d47c',
                'sb-blue': '#61b8f5',
                'sb-green': '#22c55e',
                'sb-red': '#f43f5e',
            },
            backgroundImage: {
                'card-grad':
                    'linear-gradient(145deg, #2c4271 0%, #202645 48%, #11152f 100%)',
            },
        },
    },
    plugins: [],
};
