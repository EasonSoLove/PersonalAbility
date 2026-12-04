/* 01 · 像素基座：缓冲原语 / Bayer / 推帧 / 调度（ART-PIXEL §3.1 §3.3 §3.4） */
'use strict';
const { board, open } = require('../lib/harness');

(async () => {
  const t = board('01 基座');
  const { browser, page, errors } = await open();

  /* ---- 原语：越界裁剪、颜色写入、着色映射 ---- */
  const prim = await page.evaluate(() => {
    const d = new Uint8ClampedArray(8 * 8 * 4);
    const B = PX.buffer(d, 8, 8);
    B.raw(-5, -5, '#ffffff');          // 越界
    B.raw(50, 50, '#ffffff');          // 越界
    B.raw(3, 3, '#ff0000');
    const at = (x, y) => { const i = (y * 8 + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
    const corner = at(3, 3);
    // 四角必须全为 0（越界写入没有污染数组）
    let clean = true;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      if (x === 3 && y === 3) continue;
      const p = at(x, y);
      if (p[3] !== 0) clean = false;
    }
    // 着色映射：tint 把白色换成红色
    const d2 = new Uint8ClampedArray(4 * 4 * 4);
    const B2 = PX.buffer(d2, 4, 4, c => (c === '#ffffff' ? '#00ff00' : c));
    B2.set(1, 1, '#ffffff');
    const i2 = (1 * 4 + 1) * 4;
    return { corner, clean, tinted: [d2[i2], d2[i2 + 1], d2[i2 + 2]] };
  });
  t.eq(prim.corner, [255, 0, 0, 255], 'raw 写入正确颜色与 alpha=255');
  t.ok(prim.clean, '越界写入不污染缓冲');
  t.eq(prim.tinted, [0, 255, 0], 'set 走 tint 调色板映射（换色依赖它）');

  /* ---- 原语：rect / oval / line / shade / stamp 的覆盖范围 ---- */
  const prim2 = await page.evaluate(() => {
    const d = new Uint8ClampedArray(16 * 16 * 4);
    const B = PX.buffer(d, 16, 16);
    B.rect(2, 2, 4, 3, '#ffffff');
    let n = 0; for (let i = 0; i < 16 * 16; i++) if (d[i * 4 + 3]) n++;

    const d2 = new Uint8ClampedArray(16 * 16 * 4);
    const B2 = PX.buffer(d2, 16, 16);
    B2.oval(8, 8, 4, 4, '#ffffff', '#888888');
    let o = 0, two = 0;
    for (let i = 0; i < 16 * 16; i++) {
      if (d2[i * 4 + 3]) o++;
      if (d2[i * 4] === 0x88) two++;
    }

    const d3 = new Uint8ClampedArray(16 * 16 * 4);
    const B3 = PX.buffer(d3, 16, 16);
    B3.line(0, 0, 15, 15, '#ffffff');
    let ln = 0; for (let i = 0; i < 16 * 16; i++) if (d3[i * 4 + 3]) ln++;

    const d4 = new Uint8ClampedArray(16 * 16 * 4);
    const B4 = PX.buffer(d4, 16, 16);
    B4.raw(5, 5, '#ffffff');
    const before = d4[(5 * 16 + 5) * 4];
    B4.shade(5, 5, 0.5);
    const after = d4[(5 * 16 + 5) * 4];

    const d5 = new Uint8ClampedArray(16 * 16 * 4);
    const B5 = PX.buffer(d5, 16, 16);
    B5.stamp(['.k.', 'kkk'], 1, 1, { k: '#ffffff' });
    let st = 0; for (let i = 0; i < 16 * 16; i++) if (d5[i * 4 + 3]) st++;

    return { rect: n, oval: o, ovalTwoTone: two, line: ln, shadeBefore: before, shadeAfter: after, stamp: st };
  });
  t.eq(prim2.rect, 12, 'rect 覆盖 4×3=12 像素');
  t.ok(prim2.oval > 40 && prim2.oval < 70, `oval 面积在椭圆范围内（${prim2.oval}）`);
  t.ok(prim2.ovalTwoTone > 0, 'oval 的 c2 暗面生效（一步出体积感）');
  t.eq(prim2.line, 16, 'line 对角线穿过 16 像素');
  t.ok(prim2.shadeAfter < prim2.shadeBefore, 'shade 压暗已有像素');
  t.eq(prim2.stamp, 4, 'stamp 跳过 "."，只贴 4 个实心像素');

  /* ---- Bayer 抖动：同一 y 带内必须出现多档颜色，且不产生平滑渐变 ---- */
  const dither = await page.evaluate(() => {
    const d = new Uint8ClampedArray(64 * 16 * 4);
    const B = PX.buffer(d, 64, 16);
    B.ditherBand(0, 16, 0, 64, ['#000000', '#ff0000', '#ffffff']);
    const seen = new Set();
    let sameNeighbourRun = 0;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 64; x++) {
        const i = (y * 64 + x) * 4;
        seen.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]);
        if (x > 0) {
          const j = (y * 64 + x - 1) * 4;
          if (d[i] === d[j] && d[i + 1] === d[j + 1]) sameNeighbourRun++;
        }
      }
    }
    return { colors: [...seen].length, runs: sameNeighbourRun };
  });
  t.eq(dither.colors, 3, 'ditherBand 在 3 档色之间切换');
  t.ok(dither.runs > 100, '抖动产生同色相邻块（点阵而非逐像素插值）');

  /* ---- pxPaint：同 t 两次推帧结果完全一致（确定性） ---- */
  const paint = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    const sc = PX.fishingScene(() => ({ phase: 'waiting' }));
    PX.paint(cv, sc, 1.25);
    const a = cv.getContext('2d').getImageData(0, 0, PX.W, PX.H).data;
    PX.paint(cv, sc, 1.25);
    const b = cv.getContext('2d').getImageData(0, 0, PX.W, PX.H).data;
    let diff = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
    let opaque = 0;
    for (let i = 3; i < a.length; i += 4) if (a[i] === 255) opaque++;
    return { diff, opaque, total: PX.W * PX.H, w: cv.width, h: cv.height };
  });
  t.eq(paint.diff, 0, '同一 t 推两帧结果逐像素一致');
  t.eq([paint.w, paint.h], [208, 96], 'canvas 逻辑尺寸 208×96');
  t.eq(paint.opaque, paint.total, '整幅缓冲无透明像素');

  /* ---- 调度：mount/unmount 计数；全部卸载后空闲停机 ---- */
  const sched = await page.evaluate(async () => {
    const fishCv = document.getElementById('fish-canvas');
    PX.unmount(fishCv);                       // 先摘掉游戏自己的 canvas
    await new Promise(r => setTimeout(r, 250));
    const idleBefore = PX.stats();

    const cv = document.createElement('canvas');
    document.body.appendChild(cv);
    PX.mount(cv, PX.fishingScene(() => ({ phase: 'idle' })));
    const mounted = PX.stats();

    PX.unmount(cv);
    cv.remove();
    await new Promise(r => setTimeout(r, 250));
    const idleAfter = PX.stats();

    PX.mount(fishCv, PX.fishingScene(() => ({ phase: rt.phase })));  // 复原
    return { idleBefore, mounted, idleAfter };
  });
  t.ok(sched.idleBefore.timer === false, '全部卸载后定时器停止（空闲停机）');
  t.ok(sched.mounted.live === sched.idleBefore.live + 1, 'mount 后 live 计数 +1');
  t.ok(sched.mounted.timer === true, 'mount 后定时器重新启动');
  t.ok(sched.idleAfter.live === sched.idleBefore.live, 'unmount 后 live 计数回落');
  t.ok(sched.idleAfter.timer === false, '再次全部卸载后定时器再次停止');

  /* ---- 推帧异常隔离：一个场景抛错不能拖垮整轮调度 ---- */
  const iso = await page.evaluate(async () => {
    const fishCv = document.getElementById('fish-canvas');
    const bomb = document.createElement('canvas');
    document.body.appendChild(bomb);
    // 场景的 anim 故意抛错
    PX.mount(bomb, { base: new Uint8ClampedArray(PX.W * PX.H * 4), anim: [() => { throw new Error('boom'); }], phase: 0 });

    const before = fishCv.getContext('2d').getImageData(0, 0, PX.W, PX.H).data.slice();
    await new Promise(r => setTimeout(r, 400));
    const after = fishCv.getContext('2d').getImageData(0, 0, PX.W, PX.H).data;
    let moved = 0;
    for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) moved++;

    PX.unmount(bomb); bomb.remove();
    return { moved, stats: PX.stats() };
  });
  t.ok(iso.moved > 0, `一个场景抛错时另一块 canvas 仍在推进（${iso.moved} 像素变化）`);
  t.ok(iso.stats.timer === true, '抛错后调度定时器没有被中断');
  const fps = await page.evaluate(() => PX.FPS_MS);
  t.eq(fps, 110, '调度间隔 110ms ≈ 9fps');

  t.ok(errors.length === 0, '页面无 console/page 错误' + (errors.length ? '：' + errors[0] : ''));

  await browser.close();
  process.exit(t.done() ? 1 : 0);
})();
