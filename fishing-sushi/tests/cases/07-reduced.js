/* 07 · prefers-reduced-motion：只冻结环境动效，状态仍要重绘（§3.4 的实现口径） */
'use strict';
const { board, open, toService } = require('../lib/harness');

(async () => {
  const t = board('07 reduced-motion');
  const { browser, page, errors } = await open({ reduced: true });

  const boot = await page.evaluate(() => ({
    reduced: PX.stats().reduced,
    timer: PX.stats().timer,
    px: document.documentElement.classList.contains('px'),
  }));
  t.ok(boot.px, 'reduced-motion 下像素层仍启用');
  t.ok(boot.reduced, 'PX 识别到 prefers-reduced-motion');
  t.ok(boot.timer, 'reduced-motion 下调度定时器仍在跑（状态变化需要重绘）');

  /* ---- 环境动效冻结：无人入座时，隔一段时间画面应逐像素不变 ---- */
  await toService(page, 2);
  const frozen = await page.evaluate(async () => {
    const cv = document.getElementById('dining-canvas');
    const grab = () => cv.getContext('2d').getImageData(0, 0, PX.W, PX.H).data.slice();
    const a = grab();
    await new Promise(r => setTimeout(r, 450));
    const b = grab();
    let diff = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
    return { diff };
  });
  t.eq(frozen.diff, 0, '无状态变化时画面逐像素冻结（吊灯/蒸汽不动）');

  /* ---- 状态仍要重绘：客人入座后画面必须变化 ---- */
  const stateful = await page.evaluate(async () => {
    const cv = document.getElementById('dining-canvas');
    const before = cv.getContext('2d').getImageData(0, 0, PX.W, PX.H).data.slice();
    const idx = svc.seats.findIndex(s => !s.guest && !s.dirty);
    const m = svc.menu.find(x => x.left > 0) || svc.menu[0];
    svc.seats[idx].guest = {
      id: 7, fishId: m.fishId, dish: m.dish, price: m.price, color: m.color,
      state: 'wait', patience: svc.patience, rare: false, eat: 0,
    };
    svc.seats[idx]._lookN = 3;
    renderService();
    await new Promise(r => setTimeout(r, 300));
    const after = cv.getContext('2d').getImageData(0, 0, PX.W, PX.H).data;
    let diff = 0;
    for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) diff++;
    return { diff, guestIdx: idx };
  });
  t.ok(stateful.diff > 100, `客人入座后画面重绘（${stateful.diff} 像素变化）`);

  /* ---- 离席后座位恢复空态，同样要重绘 ---- */
  const leave = await page.evaluate(async () => {
    const cv = document.getElementById('dining-canvas');
    const before = cv.getContext('2d').getImageData(0, 0, PX.W, PX.H).data.slice();
    leaveSeat(0, false);
    renderService();
    await new Promise(r => setTimeout(r, 300));
    const after = cv.getContext('2d').getImageData(0, 0, PX.W, PX.H).data;
    let diff = 0;
    for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) diff++;
    return { diff };
  });
  t.ok(leave.diff > 50, `客人离席后画面重绘（${leave.diff} 像素变化）`);

  /* ---- 钓点：浮标/水花这些「状态」仍画，云不动 ---- */
  const fish = await page.evaluate(async () => {
    switchTab('fish');                     // 回到钓鱼页，钓点 canvas 才在视口内
    await new Promise(r => setTimeout(r, 200));
    const cv = document.getElementById('fish-canvas');
    const grab = () => cv.getContext('2d').getImageData(0, 0, PX.W, PX.H).data.slice();
    rt.phase = 'idle';
    await new Promise(r => setTimeout(r, 250));
    const idleA = grab();
    await new Promise(r => setTimeout(r, 400));
    const idleB = grab();
    let idleDiff = 0;
    for (let i = 0; i < idleA.length; i++) if (idleA[i] !== idleB[i]) idleDiff++;

    rt.phase = 'biting';
    await new Promise(r => setTimeout(r, 250));
    const bite = grab();
    let biteDiff = 0;
    for (let i = 0; i < idleB.length; i++) if (idleB[i] !== bite[i]) biteDiff++;
    rt.phase = 'idle';
    return { idleDiff, biteDiff };
  });
  t.eq(fish.idleDiff, 0, 'idle 状态下钓点画面冻结（云与海面高光不动）');
  t.ok(fish.biteDiff > 100, `咬钩时浮标下沉 + 「!」+ 水花仍要画出（${fish.biteDiff} 像素变化）`);

  t.ok(errors.length === 0, '页面无 console/page 错误' + (errors.length ? '：' + errors[0] : ''));

  await browser.close();
  process.exit(t.done() ? 1 : 0);
})();
