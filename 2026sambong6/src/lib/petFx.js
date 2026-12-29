/**
 * 탐험 전투 이펙트의 목록(그림 파일 이름표와 색). DOM 없음.
 * 그림은 tools/petfx/bake.py(여러 장짜리)와 tools/petfx/bits.mjs(낱개 그림)로 구워서 public/petfx/ 에 둬요.
 */

/** 여러 장짜리 그림: n 장 수, w·h 한 장 크기, fps 빠르기, ax·ay 기준점(0~1), loop 되풀이 */
export const FX_SHEETS = Object.freeze({
    boom: { n: 14, w: 256, h: 256, fps: 30, ax: 0.5, ay: 0.5 },
    dust: { n: 10, w: 192, h: 112, fps: 24, ax: 0.5, ay: 0.9 },
    fire: { n: 12, w: 160, h: 208, fps: 24, ax: 0.5, ay: 0.95, loop: true },
    splash: { n: 12, w: 256, h: 256, fps: 27, ax: 0.5, ay: 0.88 },
    slash: { n: 8, w: 256, h: 256, fps: 30, ax: 0.5, ay: 0.5 },
    claw: { n: 8, w: 256, h: 256, fps: 30, ax: 0.5, ay: 0.5 },
    hit: { n: 7, w: 256, h: 256, fps: 30, ax: 0.5, ay: 0.5 },
    zap: { n: 7, w: 176, h: 384, fps: 24, ax: 0.5, ay: 0.94 },
    spark: { n: 8, w: 224, h: 224, fps: 28, ax: 0.5, ay: 0.5 },
    ice: { n: 14, w: 256, h: 256, fps: 24, ax: 0.5, ay: 0.95 },
    rock: { n: 13, w: 272, h: 224, fps: 24, ax: 0.5, ay: 0.95 },
    ring: { n: 9, w: 224, h: 224, fps: 28, ax: 0.5, ay: 0.5 },
    swirl: { n: 12, w: 208, h: 256, fps: 26, ax: 0.5, ay: 0.95, loop: true },
    beam: { n: 8, w: 192, h: 112, fps: 28, ax: 0, ay: 0.5, loop: true },
    wave: { n: 8, w: 384, h: 272, fps: 16, ax: 0.45, ay: 0.97, loop: true },
    cloud: { n: 2, w: 304, h: 168, fps: 9, ax: 0.5, ay: 0.6, loop: true },
    shield: { n: 10, w: 224, h: 224, fps: 22, ax: 0.5, ay: 0.5 },
    root: { n: 13, w: 288, h: 272, fps: 22, ax: 0.5, ay: 0.97 },
});

/** 낱개 그림(bits.webp): 8칸씩 4줄, 한 칸 128 */
export const FX_BITS = Object.freeze(['ember', 'fireball', 'drop', 'bubble', 'leaf', 'leaf2', 'petal', 'feather', 'snowball', 'flake', 'shard', 'pebble', 'boulder', 'sparkle', 'star', 'star2', 'heart', 'heart2', 'note', 'bell', 'puff', 'bolt', 'ribbon', 'spark', 'glow', 'shadow', 'sweat', 'dizzy', 'anger', 'crack', 'steel', 'gust']);
/** 큰 소품(props.webp): 한 줄 4칸, 한 칸 256 */
export const FX_PROPS = Object.freeze(['fist', 'paw', 'wall', 'cotton']);

/** 구워 둔 그림의 색(파일 이름은 {이름}-{색}.webp). tools/petfx/bake.py 의 COLORS 와 같아야 해요. */
export const FX_FILES = Object.freeze({
    hit: ['fire', 'water', 'grass', 'electric', 'ice', 'rock', 'star', 'fight', 'heal', 'steel', 'wind'],
    dust: ['dirt', 'ice', 'heal'],
    ring: ['steel', 'star', 'wind', 'rock', 'fight', 'heal'],
    fire: ['fire'], boom: ['fire', 'star', 'ice', 'dirt', 'heal'], claw: ['fire', 'steel'], splash: ['water'], beam: ['water', 'star', 'heal', 'fire'], wave: ['water'],
    swirl: ['water', 'wind', 'ice'], slash: ['grass', 'star', 'fight'], root: ['grass'], spark: ['electric', 'steel'], zap: ['electric'], cloud: ['storm'],
    ice: ['ice'], rock: ['rock'], shield: ['water', 'star', 'steel', 'heal', 'rock'],
});

/** 전투마다 늘 쓰는 그림 */
export const FX_COMMON = Object.freeze(['dust-dirt', 'ring-steel', 'ring-star', 'ring-fight', 'boom-fire', 'boom-star', 'hit-fight']);
/** 종마다 쓰는 그림(그 종이 나오는 전투에서만 내려받아요) */
export const FX_NEEDS = Object.freeze({
    emberkit: ['fire-fire', 'boom-fire', 'claw-fire', 'hit-fire', 'beam-fire', 'ring-fight'],
    dropotter: ['splash-water', 'beam-water', 'wave-water', 'swirl-water', 'hit-water', 'shield-water'],
    sproutdeer: ['slash-grass', 'root-grass', 'hit-grass'],
    zapowl: ['spark-electric', 'zap-electric', 'cloud-storm', 'hit-electric'],
    snowbun: ['ice-ice', 'dust-ice', 'boom-ice', 'swirl-ice', 'hit-ice'],
    pebbletle: ['rock-rock', 'ring-rock', 'boom-dirt', 'hit-rock', 'shield-rock'],
    stardrake: ['slash-star', 'beam-star', 'ring-star', 'hit-star', 'shield-star'],
    punchroo: ['ring-fight', 'slash-fight', 'hit-fight'],
    bellpup: ['swirl-wind', 'ring-wind', 'hit-wind'],
    ironpaw: ['spark-steel', 'claw-steel', 'hit-steel', 'shield-steel'],
    heartail: ['dust-heal', 'boom-heal', 'beam-heal', 'ring-heal', 'hit-heal', 'shield-heal'],
});
/** 이 전투에서 내려받을 그림 이름표 */
export function fxNeeds(speciesList) {
    return [...new Set([...FX_COMMON, ...speciesList.flatMap((sp) => FX_NEEDS[sp] || [])])];
}

/** 속성 색(빛·기운) */
export const TYPE_GLOW = Object.freeze({ fire: '#ff8a2b', water: '#4db8ff', grass: '#8be04e', electric: '#ffd83a', ice: '#a9e4ff', rock: '#d9b27a', star: '#b98cff', fight: '#ff5a3c', heal: '#ff9cc8', steel: '#b9cdf0', wind: '#6ff0db' });

/** 속성별로 튀는 낱개 그림 */
export const TYPE_BITS = Object.freeze({
    fire: ['ember'], water: ['drop'], grass: ['leaf', 'leaf2'], electric: ['bolt', 'feather'], ice: ['shard', 'flake'], rock: ['pebble'],
    star: ['star', 'star2'], fight: ['star'], heal: ['heart', 'heart2'], steel: ['sparkle'], wind: ['note', 'ribbon'],
});

/**
 * 전장 배경(bg-{속성}.webp, tools/petfx/scene.py 로 구워요). 값은 세로 화면에서 보여 줄 가로 자리(%)예요.
 * 화산·행성·달처럼 볼거리가 있는 쪽을 가리켜요.
 */
export const FX_SCENES = Object.freeze({ fire: 80, water: 18, grass: 50, electric: 72, ice: 42, rock: 28, star: 90, fight: 50, heal: 62, steel: 52, wind: 62 });
