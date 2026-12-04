/* 05 · 店堂场景：座位布局 / 热区对齐 / 三项操作反馈（§7 §3.5 §9） */
'use strict';
const { board, open, toService, shot } = require('../lib/harness');

(async () => {
  const t = board('05 店堂');
  const { browser, page, errors } = await open();

  /* ---- 座位数随店铺等级：4/5/6/7/8 ---- */
  const counts = await page.evaluate(() => SHOPS.map(s => s.seats));
  t.eq(counts, [4, 5, 6, 7, 8], '座位数随店铺等级 4→8');

  /* ---- 满座（8 人）时热区两两不重叠，且与画布坐标严格对齐 ---- */
  const layout8 = await page.evaluate(async () => {
    state.shopLevel = 5;                       // 传奇：8 座
    FISH.filter(f => f.tier <= 3).slice(0, 8).forEach(f => {
      state.inventory[f.id] = { n: 4, p: 16 };
    });
    state.castsLeft = 0;
    enterNight();
    await new Promise(r => setTimeout(r, 120));
    Object.keys(state.inventory).slice(0, 3).forEach(id => addToMenu(id));
    await new Promise(r => setTimeout(r, 80));
    startService();
    await new Promise(r => setTimeout(r, 250));

    const cv = document.getElementById('dining-canvas');
    const cr = cv.getBoundingClientRect();
    const s = parseFloat(cv.style.width) / PX.W;
    const rects = [...document.querySelectorAll('.seat')].map(n => {
      const r = n.getBoundingClientRect();
      return { i: +n.dataset.i, x: r.x, y: r.y, w: r.width, h: r.height };
    });

    // 两两重叠检测
    let overlaps = [];
    for (let a = 0; a < rects.length; a++) {
      for (let b = a + 1; b < rects.length; b++) {
        const A = rects[a], B = rects[b];
        if (A.x < B.x + B.w && B.x < A.x + A.w && A.y < B.y + B.h && B.y < A.y + A.h) {
          overlaps.push(A.i + '×' + B.i);
        }
      }
    }

    // 与 LAYOUT 的偏差
    const deltas = rects.map(r => {
      const p = PX.LAYOUT.seats[r.i];
      return {
        i: r.i,
        dx: Math.round(r.x + r.w / 2) - Math.round(cr.x + p.x * s),
        dy: Math.round(r.y + r.h) - Math.round(cr.y + p.y * s),
      };
    });

    return {
      n: rects.length,
      overlaps,
      maxDelta: Math.max(...deltas.map(d => Math.max(Math.abs(d.dx), Math.abs(d.dy)))),
      spriteW: PX.LAYOUT.SEAT_W * s,
      hitW: rects[0].w,
      hitH: rects[0].h,
      scale: s,
    };
  });
  t.eq(layout8.n, 8, '传奇店开 8 个座位');
  t.eq(layout8.overlaps, [], '8 个座位热区两两不重叠（两排 × 4）');
  t.eq(layout8.maxDelta, 0, '热区与 LAYOUT 换算坐标零偏差');
  t.eq([layout8.hitW, layout8.hitH], [layout8.spriteW, 24 * layout8.scale],
    '热区尺寸 = 20×24 逻辑单位 × 缩放倍数');

  /* ---- 气泡挂在热区上沿，不压住人物 ---- */
  const bubble = await page.evaluate(async () => {
    // 塞一个客人进去
    const idx = svc.seats.findIndex(s => !s.guest && !s.dirty);
    if (idx >= 0) {
      const m = svc.menu.find(x => x.left > 0) || svc.menu[0];
      svc.seats[idx].guest = {
        id: 999, fishId: m.fishId, dish: m.dish, price: m.price, color: m.color,
        state: 'wait', patience: svc.patience, rare: false, eat: 0,
      };
      svc.seats[idx]._lookN = 5;
      renderService();
    }
    await new Promise(r => setTimeout(r, 60));
    const seat = document.querySelector('.seat.seated');
    if (!seat) return { error: 'no seated' };
    const sr = seat.getBoundingClientRect();
    const bb = seat.querySelector('.bubble').getBoundingClientRect();
    return { bubbleAbove: bb.bottom <= sr.top + 1, gap: Math.round(sr.top - bb.bottom) };
  });
  t.ok(bubble.bubbleAbove, `气泡在热区上沿之上（间距 ${bubble.gap}px）`);

  /* ---- 三项操作 ---- */
  const ops = await page.evaluate(async () => {
    const seat = svc.seats.find(s => s.guest && s.guest.state === 'wait');
    if (!seat) return { error: 'no waiting guest' };
    const i = svc.seats.indexOf(seat);
    const revBefore = svc.revenue, servedBefore = svc.served, wasabiBefore = svc.wasabi;

    // 上菜
    serve(i);
    const afterServe = { state: seat.guest.state, revenueUp: svc.revenue > revBefore, served: svc.served };

    // 芥末
    svc.wasabi = 40;
    refillWasabi();
    const afterWasabi = { wasabi: svc.wasabi };

    // 擦桌：造一个脏桌再点
    const j = svc.seats.findIndex(s => !s.guest);
    svc.seats[j].dirty = true; svc.seats[j].cleaning = 0;
    renderService();
    const dirtyNode = document.querySelector(`.seat[data-i="${j}"]`);
    const dirtyClass = dirtyNode.className.includes('dirty');
    cleanSeat(j);
    const afterClean = { cleaning: svc.seats[j].cleaning };

    return {
      servedState: afterServe.state,
      revenueUp: afterServe.revenueUp,
      servedCount: afterServe.served,
      wasabiAfter: afterWasabi.wasabi,
      dirtyClass,
      cleaning: afterClean.cleaning,
      wasabiCost: WASABI_COST,
      refill: WASABI_REFILL,
    };
  });
  t.eq(ops.servedState, 'eat', '上菜后客人转入 eat');
  t.ok(ops.revenueUp, '上菜后营收增加');
  t.eq(ops.servedCount, 1, '接待计数 +1');
  t.ok(ops.wasabiAfter > 40, `点芥末罐补满一档（40 → ${ops.wasabiAfter}）`);
  t.ok(ops.dirtyClass, '脏桌热区带 .dirty（可点标记）');
  t.ok(ops.cleaning > 0, '点脏桌后进入擦桌进度');

  await shot(page, 'page-dining-8.png');

  /* ---- 员工落位：吧台后最多画 3 人 ---- */
  const staffPos = await page.evaluate(() => PX.LAYOUT.staff.map(p => ({ x: p.x, y: p.y })));
  t.eq(staffPos.length, 3, '员工落位 3 个（吧台后 2 + 大堂 1，口径 A）');
  t.ok(staffPos.every(p => p.y === 38), '员工脚底基准统一 y=38');
  t.ok(staffPos[0].x < staffPos[1].x && staffPos[1].x < staffPos[2].x, '员工按 x 递增排布，不重叠');

  t.ok(errors.length === 0, '页面无 console/page 错误' + (errors.length ? '：' + errors[0] : ''));

  await browser.close();
  process.exit(t.done() ? 1 : 0);
})();
