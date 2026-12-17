import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

/**
 * 시즌 3 가독성: 화면 곳곳의 아주 작은 글자를 1px씩 키워요.
 *   text-[8px] → 9px, text-[9px] → 10px, text-[10px] → 11px  (sm: 같은 변형도 함께)
 * 클래스 이름은 그대로 두고, 빌드할 때 Tailwind 가 만든 font-size 값만 바꿔요.
 * 그래서 index.html·JS 는 고치지 않았고, `text-[10px] sm:text-xs` 처럼 큰 화면용 크기가 따로 있으면 그대로 이겨요.
 * 원래 크기로 되돌리려면 아래 plugins 에서 season3TinyText() 한 줄만 지우면 돼요.
 */
const TINY_TEXT = { '8px': '9px', '9px': '10px', '10px': '11px' };
const TINY_TEXT_SELECTOR = /text-\\\[(?:8|9|10)px\\\]/;

const season3TinyText = () => ({
    postcssPlugin: 'season3-tiny-text',
    OnceExit(root) {
        root.walkRules(TINY_TEXT_SELECTOR, (rule) => {
            rule.walkDecls('font-size', (decl) => {
                const bigger = TINY_TEXT[decl.value.trim()];
                if (bigger) decl.value = bigger;
            });
        });
    },
});
season3TinyText.postcss = true;

export default {
    plugins: [tailwindcss(), season3TinyText(), autoprefixer()],
};
