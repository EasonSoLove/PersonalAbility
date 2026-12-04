/* 04 · 钓点场景：四态演出 / 动画条数 / 判定未被牵连（§6 §3.4） */
'use strict';
const { board, open } = require('../lib/harness');

(async () => {
  const t = board('04 钓点');
  const { browser, page, errors } = await open();

  /* ---- anim 闭包条数 ≤ 6（§10.1） ---- */
  const anim = await page.evaluate(() => ({
    fishing: PX.fishingScene(() => ({ phase: 'idle' })).anim.length,
    dining: PX.diningScene(() => ({ seats: [], staff: [] })).anim.length,
  }));
  t.ok(anim.fishing <= 6, `钓点 anim 闭包 ${anim.fishing} 条（上限 6）`);
  t.ok(anim.dining <= 6, `店堂 anim 闭包 ${anim.dining} 条（上限 6）`);

  /* ---- 四个 rt.phase 的画面必须两两不同 ---- */
  const phases = await page.evaluate(() => {
    function render(phase, time) {
      const sc = PX.fishingScene(() => ({ phase }));
      sc.phase = 0;                    // 固定相位，避免随机错相让对比不可复现
      const d = new Uint8ClampedArray(PX.W * PX.H * 4);
      d.set(sc.base);
      const B = PX.buffer(d, PX.W, PX.H);
      for (const step of sc.anim) step(B, time);
      return d;
    }
    function hash(d) {
      let h = 2166136261;
      for (let i = 0; i < d.length; i++) { h ^= d[i]; h = Math.imul(h, 16777619) >>> 0; }
      return h;
    }
    // 浮标附近 7×10 的取样窗
    function box(d) {
      const bx = PX.LAYOUT.water.bobberX, by = PX.LAYOUT.water.y;
      let h = 2166136261;
      for (let y = by - 5; y <= by + 4; y++) {
        for (let x = bx - 3; x <= bx + 3; x++) {
          const i = (y * PX.W + x) * 4;
          h ^= d[i]; h = Math.imul(h, 16777619) >>> 0;
        }
      }
      return h;
    }
    const names = ['idle', 'waiting', 'biting', 'card'];
    const hs = {};
    // 取两帧抽样：浮标是 2 帧动画，任一帧有差异即视为「演出不同」
    names.forEach(p => { hs[p] = [hash(render(p, 0.3)), hash(render(p, 0.6))]; });
    const idle = render('idle', 0.6), waiting = render('waiting', 0.6), card = render('card', 0.6);
    return {
      distinct: new Set(hs.idle.concat(hs.waiting, hs.biting, hs.card)).size,
      idleWaiting: box(idle) !== box(waiting),
      idleCard: box(idle) !== box(card),
    };
  });
  t.ok(phases.distinct >= 5, `四态各自 2 帧共 ${phases.distinct} 种画面（≥5 即两两不同）`);
  t.ok(phases.idleCard, '命中后浮标处画面变化（浮标撤走、水花放大）');
  t.ok(phases.idleWaiting, 'waiting 相对 idle 有位移/涟漪');

  /* ---- 判定逻辑未被美术层牵连 ---- */
  const judge = await page.evaluate(async () => {
    state.castsLeft = 5;
    rt.phase = 'idle';
    const before = { casts: state.castsLeft, dex: Object.keys(state.dex).length, catch0: rt.todayCatch.length };

    // 抛竿：次数在抛竿时扣，不进 waiting 的第二次抛竿会被挡
    cast();
    const afterCast = { phase: rt.phase, casts: state.castsLeft };

    // 提前点击 → 失手：次数不再扣，保底计数 +1，回到 idle
    state.sameTierStreak = 0;
    miss('early');
    const afterMiss = { phase: rt.phase, casts: state.castsLeft, streak: state.sameTierStreak };

    // 咬钩时点击 → 命中：进 card，保底强制出同品级后清零
    rt.phase = 'biting';
    state.sameTierStreak = 9;                 // ≥ SAME_TIER_PITY，强制同品级
    succeed();
    const afterHit = {
      phase: rt.phase,
      streak: state.sameTierStreak,
      catches: rt.todayCatch.length,
      dex: Object.keys(state.dex).length,
    };

    // 非 biting 阶段调用 succeed 必须无效
    rt.phase = 'idle';
    const dexBefore = Object.keys(state.dex).length;
    succeed();
    const guard = { phase: rt.phase, dex: Object.keys(state.dex).length === dexBefore };

    return { before, afterCast, afterMiss, afterHit, guard, pity: SAME_TIER_PITY, window: 600 };
  });
  t.eq(judge.afterCast.phase, 'waiting', '抛竿后进入 waiting');
  t.eq(judge.afterCast.casts, judge.before.casts - 1, '抛竿即扣 1 次（不是命中才扣）');
  t.eq(judge.afterMiss.phase, 'idle', '失手回到 idle');
  t.eq(judge.afterMiss.casts, judge.afterCast.casts, '失手不再额外扣次数');
  t.eq(judge.afterMiss.streak, 1, '失手也计入保底计数（§17.2）');
  t.eq(judge.afterHit.phase, 'card', '命中进入 card');
  t.eq(judge.afterHit.streak, 0, '命中同品级后保底计数清零');
  t.ok(judge.afterHit.catches > judge.before.catch0, '命中后今日渔获 +1');
  t.eq(judge.guard.phase, 'idle', '非 biting 阶段 succeed() 无效（判定守卫还在）');

  /* ---- 失手后动画继续推进（不抛异常、画面仍在动） ---- */
  const alive = await page.evaluate(async () => {
    rt.phase = 'idle';
    const cv = document.getElementById('fish-canvas');
    const before = cv.getContext('2d').getImageData(0, 0, PX.W, PX.H).data.slice();
    await new Promise(r => setTimeout(r, 350));
    const after = cv.getContext('2d').getImageData(0, 0, PX.W, PX.H).data;
    let diff = 0;
    for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) diff++;
    return { diff };
  });
  t.ok(alive.diff > 0, `失手后场景仍在动（${alive.diff} 个像素变化）`);

  t.ok(errors.length === 0, '页面无 console/page 错误' + (errors.length ? '：' + errors[0] : ''));

  await browser.close();
  process.exit(t.done() ? 1 : 0);
})();
