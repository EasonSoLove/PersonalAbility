/* 预览渲染：把场景与鱼/人形导出成 PNG，供人工目检。
   用法：node tests/tools/preview.js  → 输出到 tests/artifacts/*.png */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const PX = require('../../pixel.js');

const OUT = path.join(__dirname, '..', 'artifacts');
fs.mkdirSync(OUT, { recursive: true });

/* ---- 极简 PNG 编码（RGBA8，无滤波） ---- */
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
  const t = Buffer.from(type, 'ascii');
  const body = Buffer.concat([t, data]);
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
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
function save(name, w, h, rgba) {
  const f = path.join(OUT, name);
  fs.writeFileSync(f, png(w, h, rgba));
  console.log('wrote', f, w + 'x' + h);
}
/** 整数倍放大，背景填暗色便于看清边界 */
function zoom(rgba, w, h, k, bg = [20, 24, 30, 255]) {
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

/* ---- 场景 ---- */
function renderScene(scene, t) {
  const data = new Uint8ClampedArray(PX.W * PX.H * 4);
  data.set(scene.base);
  const B = PX.buffer(data, PX.W, PX.H);
  for (const step of scene.anim) step(B, t + scene.phase);
  return data;
}

const noop = () => ({ phase: 'idle', seats: [], staff: [] });

const fish = PX.fishingScene(noop);
let img = renderScene(fish, 1.2);
let z = zoom(img, PX.W, PX.H, 3);
save('scene-fishing.png', z.w, z.h, z.data);

const dine0 = PX.diningScene(() => ({
  seats: [
    { guest: { state: 'wait', rare: false } },
    { guest: { state: 'eat', rare: true } },
    {},
    { guest: { state: 'wait' }, _look: PX.guestLook(7) },
  ],
  staff: [{ skill: 'cook' }, { skill: 'serve' }, { skill: 'clean', ame: true }],
}));
img = renderScene(dine0, 0.8);
z = zoom(img, PX.W, PX.H, 3);
save('scene-dining.png', z.w, z.h, z.data);

/* ---- 鱼网格：全部 128 条 ---- */
{
  const cell = 16, cols = 16, rows = 8;
  const gw = cols * cell, gh = rows * cell;
  const g = new Uint8ClampedArray(gw * gh * 4);
  PX.FISH_PX.forEach((r, i) => {
    const px = PX.fishPixels(r[0], {});
    const cx = (i % cols) * cell, cy = ((i / cols) | 0) * cell;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const si = (y * cell + x) * 4;
      if (!px.data[si + 3]) continue;
      const di = ((cy + y) * gw + cx + x) * 4;
      g[di] = px.data[si]; g[di + 1] = px.data[si + 1]; g[di + 2] = px.data[si + 2]; g[di + 3] = 255;
    }
  });
  z = zoom(g, gw, gh, 3);
  save('fish-all.png', z.w, z.h, z.data);
}

/* ---- 鱼：逐品级放大 ---- */
{
  const ids = ['T1-1', 'T2-2', 'T3-10', 'T4-1', 'T5-7', 'T6-7', 'T7-1', 'T8-2', 'T9-1', 'T10-1'];
  const cell = 16, gw = ids.length * 20, gh = 20;
  const g = new Uint8ClampedArray(gw * gh * 4);
  ids.forEach((id, i) => {
    const px = PX.fishPixels(id, {});
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const si = (y * cell + x) * 4;
      if (!px.data[si + 3]) continue;
      const di = ((y + 2) * gw + i * 20 + x + 2) * 4;
      g[di] = px.data[si]; g[di + 1] = px.data[si + 1]; g[di + 2] = px.data[si + 2]; g[di + 3] = 255;
    }
  });
  z = zoom(g, gw, gh, 5);
  save('fish-tiers.png', z.w, z.h, z.data);
}

/* ---- 人形：部件与组合 ---- */
{
  const specs = [
    PX.guestSpec(PX.guestLook(0), false),
    PX.guestSpec(PX.guestLook(1), false),
    PX.guestSpec(PX.guestLook(2), false),
    PX.guestSpec(PX.guestLook(3), true),
    PX.staffSpec('cook'),
    PX.staffSpec('serve'),
    PX.staffSpec('clean'),
    PX.staffSpec('wasabi'),
    PX.staffSpec(null, { ame: true }),
  ];
  const cw = 24, ch = 34, gw = specs.length * cw, gh = ch;
  const g = new Uint8ClampedArray(gw * gh * 4);
  specs.forEach((sp, i) => {
    const B = PX.buffer(g, gw, gh);
    PX.drawChar(B, i * cw + 12, ch - 2, sp);
  });
  z = zoom(g, gw, gh, 4);
  save('chars.png', z.w, z.h, z.data);
}

/* ---- 剪影 ---- */
{
  const cell = 16, ids = PX.FISH_PX.slice(0, 32).map(r => r[0]);
  const gw = ids.length * 18, gh = 18;
  const g = new Uint8ClampedArray(gw * gh * 4);
  ids.forEach((id, i) => {
    const px = PX.fishPixels(id, { silhouette: true });
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const si = (y * cell + x) * 4;
      if (!px.data[si + 3]) continue;
      const di = ((y + 1) * gw + i * 18 + x + 1) * 4;
      g[di] = 0; g[di + 1] = 0; g[di + 2] = 0; g[di + 3] = 255;
    }
  });
  z = zoom(g, gw, gh, 4, [120, 120, 128, 255]);
  save('fish-silhouette.png', z.w, z.h, z.data);
}

/* ---- 员工放大：检查帽子与脸 ---- */
{
  const specs = [PX.staffSpec('cook'), PX.staffSpec('clean', { ame: true })];
  const cw = 22, ch = 34, gw = cw * specs.length, gh = ch;
  const g = new Uint8ClampedArray(gw * gh * 4);
  specs.forEach((sp, i) => {
    const B = PX.buffer(g, gw, gh);
    PX.drawChar(B, i * cw + 11, ch - 1, sp);
  });
  z = zoom(g, gw, gh, 9);
  save('staff-zoom.png', z.w, z.h, z.data);
}

console.log('done');

/* ---- 钓点四态 ---- */
{
  const phases = ['idle', 'waiting', 'biting', 'card'];
  const pieces = phases.map(ph => {
    const sc = PX.fishingScene(() => ({ phase: ph }));
    return renderScene(sc, 1.1);
  });
  const gw = PX.W, gh = PX.H * pieces.length;
  const g = new Uint8ClampedArray(gw * gh * 4);
  pieces.forEach((p, i) => g.set(p, i * gw * PX.H * 4));
  const z2 = zoom(g, gw, gh, 2);
  save('fish-phases.png', z2.w, z2.h, z2.data);
}
