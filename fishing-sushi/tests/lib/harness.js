/* 测试基座：Playwright + 系统 Edge（不下载浏览器），file:// 直开 index.html。
   每个用例文件都是独立的 node 进程，退出码 = 失败数 > 0 ? 1 : 0。 */
'use strict';
const { chromium } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..', '..');
const ART = path.join(ROOT, 'tests', 'artifacts');
const FILE_URL = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');

function board(name) {
  const rows = [];
  let failed = 0;
  return {
    ok(cond, msg) {
      rows.push((cond ? '  PASS  ' : '  FAIL  ') + msg);
      if (!cond) failed++;
      return !!cond;
    },
    eq(a, b, msg) {
      const same = JSON.stringify(a) === JSON.stringify(b);
      rows.push((same ? '  PASS  ' : '  FAIL  ') + msg + (same ? '' : `\n         期望 ${JSON.stringify(b)}\n         实际 ${JSON.stringify(a)}`));
      if (!same) failed++;
      return same;
    },
    info(msg) { rows.push('  ..  ' + msg); },
    done() {
      console.log('\n' + rows.join('\n'));
      console.log(`\n[${name}] ${failed ? '失败 ' + failed + ' 项' : '全部通过'}`);
      return failed;
    },
    get failed() { return failed; },
  };
}

async function open(opts = {}) {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({
    viewport: opts.viewport || { width: 1280, height: 900 },
  });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  if (opts.reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
  const url = opts.nopx ? FILE_URL + '?nopx=1' : FILE_URL;
  await page.goto(url);
  await page.waitForTimeout(opts.settle || 300);
  return { browser, page, errors };
}

/** 把游戏推进到营业中：塞鱼 → 进夜 → 摆菜 → 开门 */
async function toService(page, nMenu = 3) {
  await page.evaluate(() => {
    FISH.filter(f => f.tier <= 3).slice(0, 8).forEach(f => {
      state.inventory[f.id] = { n: 4, p: 16 };
      if (!state.dex[f.id]) state.dex[f.id] = { count: 1, maxKg: f.kg[1] };
    });
    state.castsLeft = 0;
    enterNight();
  });
  await page.waitForTimeout(150);
  await page.evaluate(n => {
    Object.keys(state.inventory).slice(0, n).forEach(id => addToMenu(id));
  }, nMenu);
  await page.waitForTimeout(80);
  await page.evaluate(() => startService());
  await page.waitForTimeout(250);
}

async function shot(page, name) {
  fs.mkdirSync(ART, { recursive: true });
  await page.screenshot({ path: path.join(ART, name) });
}

module.exports = { board, open, toService, shot, ROOT, ART, FILE_URL };
