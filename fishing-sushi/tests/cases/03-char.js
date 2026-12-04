/* 03 · 角色：21 部件 / 拼装边界 / 27 组合互异 / 坐站高度 / 道具区分 / 眨眼（§5） */
'use strict';
const { board, open } = require('../lib/harness');

(async () => {
  const t = board('03 角色');
  const { browser, page, errors } = await open();

  /* ---- 部件清单与尺寸 ---- */
  const parts = await page.evaluate(() => ({
    count: PX.PART_COUNT,
    heads: Object.keys(PX.PX_HEAD).length,
    bodies: Object.keys(PX.PX_BODY).length,
    legs: Object.keys(PX.PX_LEGS).length,
    hats: Object.keys(PX.PX_HAT).length,
    props: Object.keys(PX.PX_PROP).length,
    errs: PX.validate(),
  }));
  t.eq(parts.count, 21, '人形部件共 21 个（§10.2）');
  t.eq([parts.heads, parts.bodies, parts.legs, parts.hats, parts.props], [6, 5, 3, 3, 4],
    '部件分布 头6 / 躯干5 / 腿3 / 帽3 / 道具4');
  t.eq(parts.errs, [], '部件网格宽度与行数自检通过');

  /* ---- 拼装不出界：站姿占 20×30、坐姿占 20×24 ---- */
  const box = await page.evaluate(() => {
    function measure(spec) {
      const W = 64, H = 80, X = 32, Y = 62;
      const d = new Uint8ClampedArray(W * H * 4);
      const B = PX.buffer(d, W, H);
      PX.drawChar(B, X, Y, spec);
      let minX = 99, maxX = -1, minY = 99, maxY = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (!d[(y * W + x) * 4 + 3]) continue;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      return { left: X - minX, right: maxX - X + 1, up: Y - minY, down: maxY - Y + 1 };
    }
    const stand = measure(PX.staffSpec('cook'));
    const ame = measure(PX.staffSpec(null, { ame: true }));
    const sit = measure(PX.guestSpec(PX.guestLook(0), false));
    const rare = measure(PX.guestSpec(PX.guestLook(3), true));
    return { stand, ame, sit, rare };
  });
  const within = (b, halfW, h) =>
    b.left <= halfW && b.right <= halfW && b.up <= h && b.down <= 1;
  t.ok(within(box.stand, 10, 30), `员工（带帽带道具）落在 20×30 内：${JSON.stringify(box.stand)}`);
  t.ok(within(box.ame, 10, 30), `阿梅落在 20×30 内：${JSON.stringify(box.ame)}`);
  t.ok(box.sit.up >= 22 && box.sit.up <= 24, `坐姿高 22–24（实测 ${box.sit.up}，瘦体型裁 2 行躯干）`);
  t.ok(within(box.sit, 10, 24), `坐姿落在 20×24 内：${JSON.stringify(box.sit)}`);
  t.ok(box.rare.up >= 22 && box.rare.up <= 24, `贵客坐姿同样 22–24（实测 ${box.rare.up}）`);

  /* ---- 客人 27 种组合两两不同 ---- */
  const looks = await page.evaluate(() => {
    function hash(spec) {
      const W = 24, H = 36;
      const d = new Uint8ClampedArray(W * H * 4);
      const B = PX.buffer(d, W, H);
      PX.drawChar(B, 12, 34, spec);
      let h = 2166136261;
      for (let i = 0; i < d.length; i++) { h ^= d[i]; h = Math.imul(h, 16777619) >>> 0; }
      return h;
    }
    const hs = [];
    for (let n = 0; n < 27; n++) hs.push(hash(PX.guestSpec(PX.guestLook(n), false)));
    const rare = hash(PX.guestSpec(PX.guestLook(0), true));
    const plain = hash(PX.guestSpec(PX.guestLook(0), false));
    return { distinct: new Set(hs).size, total: hs.length, rareDiffers: rare !== plain };
  });
  t.eq(looks.distinct, 27, '27 种客人外观两两不同');
  t.eq(looks.total, 27, '组合数 3 体型 × 3 肤色 × 3 衣色 = 27');
  t.ok(looks.rareDiffers, '贵客换调色板后与普通客不同');

  /* ---- 员工按技能配道具，四职业可区分 ---- */
  const staff = await page.evaluate(() => {
    function hash(spec) {
      const W = 24, H = 36;
      const d = new Uint8ClampedArray(W * H * 4);
      const B = PX.buffer(d, W, H);
      PX.drawChar(B, 12, 34, spec);
      let h = 2166136261;
      for (let i = 0; i < d.length; i++) { h ^= d[i]; h = Math.imul(h, 16777619) >>> 0; }
      return h;
    }
    const keys = ['cook', 'serve', 'clean', 'wasabi'];
    const hs = keys.map(k => hash(PX.staffSpec(k)));
    return {
      distinct: new Set(hs).size,
      props: keys.map(k => PX.staffSpec(k).prop),
      ameDiffers: hash(PX.staffSpec(null, { ame: true })) !== hs[0],
    };
  });
  t.eq(staff.props, ['pot', 'tray', 'cloth', 'grinder'], '四个技能对应锅/托盘/抹布/研磨杵');
  t.eq(staff.distinct, 4, '四个职业外观两两可辨');
  t.ok(staff.ameDiffers, '阿梅与普通员工外观不同');

  /* ---- 眨眼：眼位换回肤色 ---- */
  const blink = await page.evaluate(() => {
    function count(spec) {
      const W = 24, H = 36;
      const d = new Uint8ClampedArray(W * H * 4);
      const B = PX.buffer(d, W, H);
      PX.drawChar(B, 12, 34, spec);
      let eye = 0;
      const ec = PX.rgb('#3b2433');
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] === ec[0] && d[i + 1] === ec[1] && d[i + 2] === ec[2]) eye++;
      }
      return eye;
    }
    const base = PX.guestSpec(PX.guestLook(0), false);
    const a = count(base);
    const b = count(PX.guestSpec(PX.guestLook(0), false, true));
    return { open: a, closed: b };
  });
  t.ok(blink.closed < blink.open, `眨眼时深色像素减少（${blink.open} → ${blink.closed}）`);

  /* ---- 朝向镜像：去掉道具后包围盒不漂移；道具本身镜像到另一侧 ---- */
  const mirror = await page.evaluate(() => {
    function bbox(flip, noProp) {
      const W = 40, H = 40;
      const d = new Uint8ClampedArray(W * H * 4);
      const B = PX.buffer(d, W, H);
      const sp = PX.staffSpec('cook');
      if (noProp) sp.prop = null;
      sp.facing = flip ? -1 : 1;
      PX.drawChar(B, 20, 36, sp);
      let minX = 99, maxX = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (!d[(y * W + x) * 4 + 3]) continue;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
      }
      return { minX, maxX };
    }
    return { body: bbox(false, true), bodyFlip: bbox(true, true), prop: bbox(false, false), propFlip: bbox(true, false) };
  });
  t.eq([mirror.body.minX, mirror.body.maxX], [mirror.bodyFlip.minX, mirror.bodyFlip.maxX],
    '镜像后身体包围盒不漂移');
  t.ok(mirror.propFlip.minX < mirror.prop.minX && mirror.propFlip.maxX < mirror.prop.maxX,
    '道具镜像到另一侧（右手 → 左手）');

  t.ok(errors.length === 0, '页面无 console/page 错误' + (errors.length ? '：' + errors[0] : ''));

  await browser.close();
  process.exit(t.done() ? 1 : 0);
})();
