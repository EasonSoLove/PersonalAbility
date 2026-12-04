/* ==========================================================
   鱼参数表生成器（一次性工具，产物已内联进 pixel.js）
   ----------------------------------------------------------
   目的：把 ART-PIXEL §4.1 的「128 条鱼在参数表里显式绑定」
   落成一张字面量表。物种 → 轮廓形的对应关系是人工写的，
   数值在形制约束内由物种 id 派生的确定性 PRNG 摇出。
   改形制约束后重跑本脚本，再整体替换 pixel.js 里的 FISH_PX。
   ----------------------------------------------------------
   用法：node tests/tools/gen-fish-table.js
   ========================================================== */
'use strict';

/* 物种 → 轮廓形。顺序与 data.js 里 TIERS[].species 完全一致，
   索引 i 对应 id = `T{tier}-{i+1}`，改鱼类表必须同步改这里。 */
const SHAPE_MAP = {
  1: [
    'fusiform', 'eel', 'fusiform', 'fusiform', 'eel', 'deep', 'fusiform', 'eel',
    'fusiform', 'eel', 'fusiform', 'eel', 'flat', 'deep', 'deep', 'fusiform',
    'eel', 'eel', 'fusiform', 'deep', 'fusiform', 'fusiform', 'fusiform',
    'fusiform', 'fusiform', 'flat', 'fusiform', 'eel', 'eel', 'fusiform',
  ],
  2: [
    'fusiform', 'deep', 'fusiform', 'flat', 'deep', 'deep', 'fusiform', 'flat',
    'flat', 'fusiform', 'fusiform', 'fusiform', 'deep', 'deep', 'fusiform',
    'fusiform', 'eel', 'eel', 'eel', 'round', 'fusiform', 'fusiform',
    'fusiform', 'deep',
  ],
  3: [
    'fusiform', 'fusiform', 'deep', 'fusiform', 'fusiform', 'fusiform',
    'fusiform', 'fusiform', 'deep', 'fusiform', 'deep', 'deep', 'deep',
    'fusiform', 'fusiform', 'fusiform', 'fusiform', 'fusiform', 'deep',
  ],
  4: [
    'fusiform', 'deep', 'fusiform', 'fusiform', 'fusiform', 'bill', 'bill',
    'fusiform', 'fusiform', 'fusiform', 'fusiform', 'fusiform', 'deep',
    'fusiform', 'bill',
  ],
  5: [
    'fusiform', 'bill', 'bill', 'bill', 'fusiform', 'fusiform', 'fusiform',
    'fusiform', 'deep', 'bill', 'bill', 'bill',
  ],
  6: [
    'fusiform', 'fusiform', 'eel', 'fusiform', 'bill', 'bill', 'ray', 'round',
    'fusiform',
  ],
  7: ['shark', 'shark', 'eel', 'eel', 'shark', 'shark', 'shark'],
  8: ['whale', 'ray', 'shark', 'shark', 'whale'],
  9: ['whale', 'whale', 'whale', 'eel'],
  10: ['whale', 'whale', 'whale'],
};

/* 每种轮廓形的参数约束区间：L 体长 / H 体高 / HR 头占比 /
   TP 尾收缩 / FT 背鳍 / FB 臀鳍 / TL 尾型候选 / EP 眼位 */
const SHAPE_RULES = {
  fusiform: { L: [11, 16], H: [4, 7],  HR: [0.22, 0.34], TP: [0.45, 0.62], FT: [1, 2], FB: [1, 2], TL: ['fork', 'round'],        EP: [0.20, 0.32] },
  deep:     { L: [9, 12],  H: [6, 9],  HR: [0.24, 0.36], TP: [0.38, 0.55], FT: [1, 2], FB: [1, 2], TL: ['round', 'fork'],       EP: [0.18, 0.28] },
  eel:      { L: [14, 16], H: [2, 4],  HR: [0.10, 0.18], TP: [0.70, 0.90], FT: [0, 1], FB: [0, 1], TL: ['none', 'round'],       EP: [0.14, 0.24] },
  flat:     { L: [10, 13], H: [4, 6],  HR: [0.22, 0.30], TP: [0.35, 0.50], FT: [0, 0], FB: [1, 1], TL: ['round'],              EP: [0.16, 0.24] },
  round:    { L: [8, 10],  H: [8, 9],  HR: [0.35, 0.42], TP: [0.25, 0.35], FT: [0, 0], FB: [0, 0], TL: ['none'],               EP: [0.28, 0.36] },
  shark:    { L: [13, 16], H: [4, 6],  HR: [0.20, 0.28], TP: [0.28, 0.40], FT: [3, 3], FB: [1, 1], TL: ['fork', 'skew'],       EP: [0.16, 0.24] },
  bill:     { L: [12, 15], H: [4, 6],  HR: [0.18, 0.26], TP: [0.40, 0.55], FT: [2, 3], FB: [1, 1], TL: ['fork'],               EP: [0.16, 0.24] },
  ray:      { L: [12, 16], H: [6, 9],  HR: [0.18, 0.26], TP: [0.80, 0.90], FT: [0, 0], FB: [0, 0], TL: ['none'],               EP: [0.10, 0.16] },
  whale:    { L: [15, 16], H: [6, 9],  HR: [0.28, 0.36], TP: [0.20, 0.30], FT: [1, 1], FB: [0, 0], TL: ['skew', 'fork'],       EP: [0.22, 0.30] },
};

/* 细节标记：6 种。按形制给一组无冲突的候选，再按 id 摇一个 */
const DETAILS = ['none', 'stripe', 'spot', 'band', 'speck', 'edge'];
const DETAIL_BY_SHAPE = {
  fusiform: ['stripe', 'band', 'speck', 'none', 'edge'],
  deep:     ['band', 'spot', 'edge', 'stripe'],
  eel:      ['stripe', 'speck', 'none'],
  flat:     ['spot', 'speck', 'band'],
  round:    ['spot', 'speck', 'none'],
  shark:    ['edge', 'none', 'speck'],
  bill:     ['band', 'edge', 'stripe'],
  ray:      ['spot', 'speck', 'none'],
  whale:    ['speck', 'edge', 'none'],
};

/* xorshift32，种子来自 id 字符哈希 —— 同一 id 永远同一组参数 */
function seedOf(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h || 0x9e3779b9;
}
function rng(seed) {
  let s = seed >>> 0;
  return function () {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;  s >>>= 0;
    return s / 4294967296;
  };
}
const pick = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const pickF = (r, lo, hi, d = 2) => +(lo + r() * (hi - lo)).toFixed(d);

const rows = [];
for (let tier = 1; tier <= 10; tier++) {
  SHAPE_MAP[tier].forEach((shape, i) => {
    const id = `T${tier}-${i + 1}`;
    const rule = SHAPE_RULES[shape];
    const r = rng(seedOf(id));
    const len = pick(r, rule.L[0], rule.L[1]);
    const hgt = pick(r, rule.H[0], rule.H[1]);
    const hr = pickF(r, rule.HR[0], rule.HR[1]);
    const tp = pickF(r, rule.TP[0], rule.TP[1]);
    const ft = pick(r, rule.FT[0], rule.FT[1]);
    const fb = pick(r, rule.FB[0], rule.FB[1]);
    const tl = rule.TL[Math.floor(r() * rule.TL.length)];
    const ep = pickF(r, rule.EP[0], rule.EP[1]);
    const dlist = DETAIL_BY_SHAPE[shape];
    const dt = dlist[Math.floor(r() * dlist.length)];

    rows.push(`  ['${id}', '${shape}', ${len}, ${hgt}, ${hr}, ${tp}, ${ft}, ${fb}, '${tl}', ${ep}, '${dt}'],`);
  });
}

const header = `/* ==========================================================
   鱼参数表（128 条 · ART-PIXEL §4.1）
   ----------------------------------------------------------
   字段：id / 轮廓形 / bodyLen / bodyH / headRatio / taper /
         finTop / finBottom / tailType / eyePos / detail
   由 tests/tools/gen-fish-table.js 生成，勿手改。
   形态与品级调色板、光效档在绘制时按鱼所属品级叠加。
   ========================================================== */`;

console.log(header);
console.log('const FISH_PX = [');
console.log(rows.join('\n'));
console.log('];');
console.log('');
console.log(`/* 行数校验：${rows.length} */`);
