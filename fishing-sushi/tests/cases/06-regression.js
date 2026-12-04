/* 06 · 回归：撤掉 canvas 仍可玩 / 存档不变 / 图鉴与卡片接入（§9 §12） */
'use strict';
const { board, open, toService } = require('../lib/harness');

(async () => {
  const t = board('06 回归');

  /* ================= A. 无像素层（?nopx=1）仍能完整打一夜 ================= */
  {
    const { browser, page, errors } = await open({ nopx: true });

    const mode = await page.evaluate(() => ({
      nopx: document.documentElement.classList.contains('nopx'),
      px: document.documentElement.classList.contains('px'),
    }));
    t.ok(mode.nopx && !mode.px, '?nopx=1 时挂 nopx、不挂 px');

    await toService(page, 3);

    const dom = await page.evaluate(() => {
      const seat = document.querySelector('.seat');
      const r = seat.getBoundingClientRect();
      return {
        hasDiningCanvas: !!document.getElementById('dining-canvas'),
        seatW: Math.round(r.width),
        seatH: Math.round(r.height),
        hasGbody: !!seat.querySelector('.gbody'),
        count: document.querySelectorAll('.seat').length,
      };
    });
    t.ok(!dom.hasDiningCanvas, 'nopx 模式不建店堂 canvas');
    t.eq([dom.seatW, dom.seatH], [104, 118], 'nopx 模式座位退回原 104×118 盒子');
    t.ok(dom.hasGbody, 'nopx 模式保留 CSS 人形 .gbody');
    t.eq(dom.count, 4, 'nopx 模式座位数正确');

    // 完整操作一遍：上菜 / 擦桌 / 芥末
    const play = await page.evaluate(async () => {
      const idx = svc.seats.findIndex(s => !s.guest && !s.dirty);
      const m = svc.menu.find(x => x.left > 0);
      svc.seats[idx].guest = {
        id: 1, fishId: m.fishId, dish: m.dish, price: m.price, color: m.color,
        state: 'wait', patience: svc.patience, rare: false, eat: 0,
      };
      renderService();
      const rev = svc.revenue;
      const before = svc.served;
      serve(idx);
      const j = svc.seats.findIndex(s => !s.guest);
      svc.seats[j].dirty = true;
      renderService();
      const dirtyShown = document.querySelector(`.seat[data-i="${j}"]`).className.includes('dirty');
      cleanSeat(j);
      svc.wasabi = 10; refillWasabi();
      return {
        served: svc.served > before,
        revenue: svc.revenue > rev,
        dirtyShown,
        cleaning: svc.seats[j].cleaning,
        wasabi: svc.wasabi,
      };
    });
    t.ok(play.served && play.revenue, 'nopx 模式下上菜与营收正常');
    t.ok(play.dirtyShown, 'nopx 模式下脏桌仍显示 .dirty');
    t.ok(play.cleaning > 0, 'nopx 模式下擦桌正常');
    t.ok(play.wasabi > 10, 'nopx 模式下补芥末正常');
    t.ok(errors.length === 0, 'nopx 模式无 console/page 错误' + (errors.length ? '：' + errors[0] : ''));
    await browser.close();
  }

  /* ================= B. 像素模式：存档、图鉴、卡片 ================= */
  {
    const { browser, page, errors } = await open();

    // 存档键与版本未变
    const save = await page.evaluate(() => {
      state.coins = 12345;
      const ok = save();
      const raw = localStorage.getItem(SAVE_KEY);
      const parsed = JSON.parse(raw);
      const back = load();
      return {
        ok, key: SAVE_KEY, keys: Object.keys(parsed).sort(), saveVersionConst: typeof SAVE_VERSION === 'number' ? SAVE_VERSION : null,
        coins: back.coins,
        hasDex: !!back.dex, hasStaff: Array.isArray(back.staff),
        hasInventory: !!back.inventory, hasHours: back.hoursLevel !== undefined,
      };
    });
    t.eq(save.key, 'fishing_sushi_save_v1', '存档键未变（既有测试档不失效）');
    // 存档体就是 state 本身（无包裹层），这是既有契约；SAVE_VERSION 声明了但未被使用
    t.ok(save.keys.includes('coins') && save.keys.includes('dex') && save.keys.includes('inventory'),
      '存档体是裸 state，字段扁平（与旧档兼容）');
    t.ok(save.saveVersionConst === 1 && !save.keys.includes('version'),
      'SAVE_VERSION 有声明但未写入存档（既有死常量，记入 TODO）');
    t.ok(save.ok, '写入成功');
    t.eq(save.coins, 12345, '读回金币一致');
    t.ok(save.hasDex && save.hasStaff && save.hasInventory && save.hasHours, '存档字段完整');

    // 图鉴：128 格 + 每格一张像素图
    const dex = await page.evaluate(async () => {
      switchTab('dex');
      await new Promise(r => setTimeout(r, 200));
      const cells = document.querySelectorAll('.fish-cell');
      const pics = document.querySelectorAll('.fish-cell .fpic');
      const lockedPics = document.querySelectorAll('.fish-cell.locked .fpic');
      return { cells: cells.length, pics: pics.length, lockedPics: lockedPics.length };
    });
    t.eq(dex.cells, 128, '图鉴 128 格');
    t.eq(dex.pics, 128, '每格都插入像素鱼图（含未获得的剪影）');
    t.ok(dex.lockedPics > 0, '未获得格用剪影而非空白');

    // 鱼卡片顶部 64×64 图
    const card = await page.evaluate(async () => {
      switchTab('fish');
      const f = FISH.find(x => x.tier === 4);
      showCard(f, 30, 6, true, false);
      await new Promise(r => setTimeout(r, 60));
      const pic = document.getElementById('card-pic');
      const shown = document.getElementById('card-layer').classList.contains('show');
      const data = pic ? pic.getContext('2d').getImageData(0, 0, 64, 64).data : null;
      let opaque = 0;
      if (data) for (let i = 3; i < data.length; i += 4) if (data[i]) opaque++;
      const size = pic ? [pic.width, pic.height] : null;
      document.getElementById('card-layer').classList.remove('show');
      return { shown, size, opaque };
    });
    t.ok(card.shown, '鱼卡片正常弹出');
    t.eq(card.size, [64, 64], '卡片顶图 64×64');
    t.ok(card.opaque > 80, `卡片顶图有内容（${card.opaque} 个不透明像素）`);

    // 像素层仍在跑，没有被 validate 降级
    const alive = await page.evaluate(() => ({
      px: document.documentElement.classList.contains('px'),
      stats: PX.stats(),
    }));
    t.ok(alive.px, '像素层处于启用状态');
    t.ok(alive.stats.live >= 1, '至少一个 canvas 在跑');

    t.ok(errors.length === 0, '像素模式无 console/page 错误' + (errors.length ? '：' + errors[0] : ''));
    await browser.close();
  }

  process.exit(t.done() ? 1 : 0);
})();
