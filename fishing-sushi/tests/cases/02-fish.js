/* 02 · 鱼类：128 条生成 / 边界 / 剪影同轮廓 / 同品级可辨 / 缩略图 LRU（§4 §10.1） */
'use strict';
const { board, open } = require('../lib/harness');

(async () => {
  const t = board('02 鱼类');
  const { browser, page, errors } = await open();

  const r = await page.evaluate(() => {
    const G = PX.FISH_GRID;
    const ids = FISH.map(f => f.id);

    // 1) 全部 128 条都能生成，且落在 16×16 网格内
    const bump = [];
    const hashes = {};
    for (const id of ids) {
      const px = PX.fishPixels(id, {});
      if (!px) { bump.push(id + ' 无法生成'); continue; }
      if (px.data.length !== G * G * 4) bump.push(id + ' 缓冲尺寸错');
      let n = 0;
      for (let i = 3; i < px.data.length; i += 4) if (px.data[i]) n++;
      if (n < 12) bump.push(id + ' 有效像素过少 ' + n);
      // 哈希全部像素，用于判重
      let h = 2166136261;
      for (let i = 0; i < px.data.length; i++) { h ^= px.data[i]; h = Math.imul(h, 16777619) >>> 0; }
      hashes[id] = h;
    }

    // 2) 剪影与彩图共用同一轮廓：glow=0 的品级必须 alpha 完全一致
    const silMismatch = [];
    for (const f of FISH) {
      if (PX.TIER_GLOW[f.tier] !== 0) continue;   // 有光晕的会多出外扩像素，单独说明
      const a = PX.fishPixels(f.id, { glow: 0 });
      const b = PX.fishPixels(f.id, { silhouette: true });
      for (let i = 3; i < a.data.length; i += 4) {
        if ((a.data[i] ? 1 : 0) !== (b.data[i] ? 1 : 0)) { silMismatch.push(f.id); break; }
      }
    }

    // 3) 同品级两两可辨
    const perTier = {};
    for (const f of FISH) {
      perTier[f.tier] = perTier[f.tier] || [];
      perTier[f.tier].push(hashes[f.id]);
    }
    const dupTier = Object.entries(perTier)
      .filter(([, hs]) => new Set(hs).size !== hs.length)
      .map(([tier, hs]) => `品级 ${tier}: ${hs.length} 条里只有 ${new Set(hs).size} 种`);

    // 4) 剪影必须是纯黑
    const s = PX.fishPixels('T4-1', { silhouette: true });
    let notBlack = 0;
    for (let i = 0; i < s.data.length; i += 4) if (s.data[i + 3] && (s.data[i] || s.data[i + 1] || s.data[i + 2])) notBlack++;

    return {
      count: ids.length,
      bump: bump.slice(0, 5),
      allDistinct: new Set(Object.values(hashes)).size,
      silMismatch: silMismatch.slice(0, 5),
      silChecked: FISH.filter(f => PX.TIER_GLOW[f.tier] === 0).length,
      dupTier,
      notBlack,
    };
  });

  t.eq(r.count, 128, '鱼参数表 128 条');
  t.eq(r.bump, [], '每条鱼都能生成且像素量足够');
  t.eq(r.allDistinct, 128, '128 条鱼两两不同（无重复像素结果）');
  t.eq(r.dupTier, [], '同一品级内没有重样');
  t.eq(r.silMismatch, [], `剪影与彩图共用轮廓（抽查 ${r.silChecked} 条无光晕鱼）`);
  t.eq(r.notBlack, 0, '剪影是纯黑（不剧透颜色）');

  /* ---- 光效档：档位越高，外围像素越多 ---- */
  const glow = await page.evaluate(() => {
    const count = (id) => {
      const px = PX.fishPixels(id, { glow: arguments });
      let n = 0;
      for (let i = 3; i < px.data.length; i += 4) if (px.data[i]) n++;
      return n;
    };
    const a = PX.fishPixels('T3-1', { glow: 0 });
    const b = PX.fishPixels('T3-1', { glow: 2 });
    const n = (px) => { let c = 0; for (let i = 3; i < px.data.length; i += 4) if (px.data[i]) c++; return c; };
    return { g0: n(a), g2: n(b), glowOf: [1, 3, 5, 7, 10].map(t => PX.TIER_GLOW[t]) };
  });
  t.ok(glow.g2 > glow.g0, '外发光档（2）在体表外扩出像素');
  t.eq(glow.glowOf, [0, 1, 2, 3, 3], '光效档按品级 0/1/2/3 递增（§4.2）');

  /* ---- 细节不许漏到剪影之外：外发光环里不能出现暗部色（ink 必须按掩码落笔） ---- */
  const leak = await page.evaluate(() => {
    const bad = [];
    for (const f of FISH) {
      const col = PX.fishPixels(f.id, {});                    // 默认光效档
      const sil = PX.fishPixels(f.id, { silhouette: true });
      const dark = PX.rgb(PX.TIER_PAL[f.tier].dark);
      let n = 0;
      for (let i = 0; i < col.data.length; i += 4) {
        if (!col.data[i + 3]) continue;
        if (sil.data[i + 3]) continue;                        // 在轮廓内，正常
        if (col.data[i] === dark[0] && col.data[i + 1] === dark[1] && col.data[i + 2] === dark[2]) n++;
      }
      if (n) bad.push(f.id + '×' + n);
    }
    return bad.slice(0, 6);
  });
  t.eq(leak, [], '细节墨点不落在剪影之外（发光环里无暗点）');

  /* ---- 缩略图 LRU 上限 128 ---- */
  const lru = await page.evaluate(() => {
    PX.clearThumbCache();
    for (const f of FISH) PX.fishImage(f.id, 32);
    const a = PX.thumbCacheSize();
    for (const f of FISH) PX.fishImage(f.id, 32, { silhouette: true });
    const b = PX.thumbCacheSize();
    return { after128: a, afterMore: b };
  });
  t.eq(lru.after128, 128, '128 张缩略图全部入缓存');
  t.eq(lru.afterMore, 128, '超出上限后按 LRU 淘汰，容量仍为 128');

  /* ---- thumbCache 复用同一节点（不重复建 canvas） ---- */
  const reuse = await page.evaluate(() => {
    const a = PX.fishImage('T2-3', 32);
    const b = PX.fishImage('T2-3', 32);
    return a === b;
  });
  t.ok(reuse, '同一 id + 尺寸命中缓存，返回同一个 canvas');

  t.ok(errors.length === 0, '页面无 console/page 错误' + (errors.length ? '：' + errors[0] : ''));

  await browser.close();
  process.exit(t.done() ? 1 : 0);
})();
