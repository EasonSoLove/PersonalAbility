/* 参考实现（100bcards-archive）人形算法复刻，用于和本项目的人形做同尺寸对照。
   只复刻「半幅 5 列 + 镜像」这一套贴图与调色规则，不涉及它的场景与数据。
   用法：node tests/tools/compare-ref.js */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const PX = require('../../pixel.js');

const OUT = path.join(__dirname, '..', 'artifacts');
fs.mkdirSync(OUT, { recursive: true });

/* ---- PNG 编码 ---- */
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(w, h, rgba) {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}
function save(name, w, h, rgba) {
  fs.writeFileSync(path.join(OUT, name), png(w, h, rgba));
  console.log('wrote', name, w + 'x' + h);
}
function zoom(rgba, w, h, k, bg = [16, 18, 24, 255]) {
  const dw = w * k, dh = h * k;
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const si = (((y / k) | 0) * w + ((x / k) | 0)) * 4;
    const di = (y * dw + x) * 4;
    const a = rgba[si + 3];
    for (let c = 0; c < 3; c++) out[di + c] = a ? rgba[si + c] : bg[c];
    out[di + 3] = 255;
  }
  return { data: out, w: dw, h: dh };
}

/* ==========================================================
   参考实现的原样模板（5 列半幅 × 9 行头 / 5 行躯干）
   ========================================================== */
const REF_HEADS = {
  short: ['.....', '..kkk', '.khhh', 'khhHh', 'khhhh', 'khsss', 'ksses', 'kpsss', '.ksss'],
  crop: ['.....', '..kkk', '.khhh', 'khHhh', 'khsss', 'kssss', 'ksses', 'kpsss', '.ksss'],
  bald: ['.....', '..kkk', '.ksss', 'kssss', 'kssss', 'kssss', 'ksses', 'kpsss', '.ksss'],
  topknot: ['....k', '...kh', '..kkh', '.khhh', 'khhHh', 'khsss', 'ksses', 'kpsss', '.ksss'],
  bun: ['...kk', '..khh', '.kkhh', '.khhh', 'khhHh', 'khsss', 'ksses', 'kpsss', '.ksss'],
  long: ['.....', '..kkk', '.khhh', 'khHhh', 'khhhh', 'khhss', 'khses', 'khpss', 'khkss'],
  bob: ['.....', '..kkk', '.khhh', 'khHhh', 'khhhh', 'khhss', 'khses', 'khpss', '.kkss'],
  afro: ['.kkkk', 'khhhh', 'khhhh', 'khhHh', 'khhhh', 'khsss', 'ksses', 'kpsss', '.ksss'],
  scarf: ['.....', '..kkk', '.kaaa', 'kaaAa', 'kaaaa', 'kasss', 'kases', 'kapss', 'kakss'],
  turban: ['..kkk', '.kaaa', 'kaaAa', 'kaaaa', 'kkaaa', 'khsss', 'ksses', 'kpsss', '.ksss'],
  helmet: ['....k', '..kka', '.kaaa', 'kaaAa', 'kaaaa', 'kasss', 'kases', 'kpsss', '.ksss'],
};
const REF_BODIES = {
  robe: ['kcccd', 'kcCcc', 'kcCcc', '.kCcc', '..kok'],
  sash: ['kcccd', 'kcCcc', 'kdddd', '.kCcc', '..kok'],
  shirt: ['.kccd', 'kccCc', 'kscCc', '..ktt', '..kok'],
  dress: ['.kccd', 'kccCc', '.kcCc', 'kccCc', '..kok'],
  bare: ['.ksss', 'kssss', 'kssss', '..kcc', '..ksk'],
  wrap: ['.kscc', 'kscCc', 'ksccc', '..kCc', '..ksk'],
  toga: ['kccds', 'kcCcd', 'kcCcc', '.kCcc', '..ksk'],
  armor: ['kaaad', 'kaAaa', 'ksccc', '..ktt', '..kok'],
  suit: ['.kccd', 'kccCd', 'kscCc', '..ktt', '..kok'],
  child: ['.kccd', '.kcCc', '..kok'],
};
const REF_HATS = {
  cap: [['..aaaaaa..', '.aaaaaaaaa'], 0, 1, { a: '#e85a5a' }],
  fedora: [['...aaaa...', '...AAAA...', '.aaaaaaaa.'], 0, 0, { a: '#5a4a44', A: '#2a2430' }],
};
const REF_ITEMS = {
  note: [['.kk', '.k.', 'kk.'], 10, 8, { k: '#3b2433' }],
  scroll: [['www', 'wkw', 'www'], 9, 10, { w: '#f4ecd8', k: '#8a6a44' }],
};

/** 参考算法：半幅 + 镜像 → 10 宽 */
function refRows(head, body) {
  return [...REF_HEADS[head], ...REF_BODIES[body]].map(r => r + [...r].reverse().join(''));
}
function refPal(o) {
  const m = (a, b, t) => PX.mix(a, b, t);
  return {
    k: '#3b2433', h: o.hair, H: m(o.hair, '#ffffff', 0.22),
    s: o.skin, S: m(o.skin, '#b8604a', 0.25), e: '#3b2433',
    p: m(o.skin, '#ff7a8a', 0.45),
    a: o.headCloth || o.cloth, A: m(o.headCloth || o.cloth, '#ffffff', 0.3),
    c: o.cloth, C: m(o.cloth, '#3b2433', 0.16), d: o.trim,
    t: o.legs, o: '#5a4038',
  };
}
function stampRef(buf, w, h, rows, x, y, pal) {
  for (let j = 0; j < rows.length; j++) {
    for (let i = 0; i < rows[j].length; i++) {
      const ch = rows[j][i];
      if (ch === '.' || !pal[ch]) continue;
      const px = x + i, py = y + j;
      if (px < 0 || py < 0 || px >= w || py >= h) continue;
      const v = PX.rgb(pal[ch]), di = (py * w + px) * 4;
      buf[di] = v[0]; buf[di + 1] = v[1]; buf[di + 2] = v[2]; buf[di + 3] = 255;
    }
  }
}

/* ---- 只并排两个单人，便于看清 ---- */
{
  const w2 = 44, h2 = 33;
  const gg = new Uint8ClampedArray(w2 * h2 * 4);
  const B2 = PX.buffer(gg, w2, h2);
  // 左：参考算法原样（10 宽 × 14 高）
  stampRef(gg, w2, h2, refRows('bob', 'suit'), 3, 15, refPal({
    hair: '#2a2228', skin: '#ffe0c4', cloth: '#3a4a7a', trim: '#b8283a', legs: '#4a6aaa',
  }));
  // 右：本项目原样（14 宽 × 30 高）
  PX.drawChar(B2, 33, 31, {
    head: 'short', body: 'robe', legs: 'stand', sit: false,
    pal: { hair: '#2a2228', skin: '#ffe0c4', cloth: '#3a4a7a', clothDark: '#232c37', clothHi: '#4d5d70', trim: '#b8283a', legs: '#4a6aaa' },
    hat: 'none',
  });
  const z2 = zoom(gg, w2, h2, 12);
  save('compare-single.png', z2.w, z2.h, z2.data);
}
