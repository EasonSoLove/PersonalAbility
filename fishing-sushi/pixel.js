/* ==========================================================
   钓鱼寿司店 · 像素美术层（ART-PIXEL.md）
   ----------------------------------------------------------
   三套绘制体系并存，不可混用（§3.6）：
     · 鱼  —— 参数化轮廓 + 扫描线填充（128 条共用一套生成器）
     · 人  —— 字符网格分层（21 个部件拼装）
     · 场景 —— 缓冲原语直接绘制（钓点 / 店堂两套底图）
   ----------------------------------------------------------
   本文件不含任何游戏状态，只提供 PX 命名空间：
     PX.W / PX.H / PX.LAYOUT        常量
     PX.buffer(data,w,h,tint)       缓冲原语
     PX.fishPixels(id,opts)         16×16 鱼像素
     PX.fishImage(id,size,opts)     整数倍放大后的 canvas
     PX.drawChar(B,x,y,spec)        人形拼装
     PX.paint(canvas,scene,t)       推一帧
     PX.mount / PX.unmount          调度接入
     PX.validate()                  自检
   ========================================================== */
(function (root, factory) {
  var PX = factory();
  if (typeof module === 'object' && module.exports) module.exports = PX;
  if (root) root.PX = PX;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ========================================================
     PART 0 · 常量
     ======================================================== */
  var W = 208, H = 96;              // 逻辑画布（§2.1）
  var FISH_GRID = 16;               // 鱼绘制网格（§4.1）
  var BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  var FPS_MS = 110;                 // 9fps（§3.4）

  /* ========================================================
     PART 1 · 颜色
     ======================================================== */
  var rgbCache = new Map();
  var HEX6 = /^#[0-9a-fA-F]{6}$/;
  var badColorSeen = false;
  function rgb(h) {
    var v = rgbCache.get(h);
    if (!v) {
      if (typeof h !== 'string' || !HEX6.test(h)) {
        // 非 6 位十六进制一律回退洋红：写错颜色会立刻在画面上看到，而不是静默变成 NaN
        if (!badColorSeen && typeof console !== 'undefined') {
          console.warn('[px] 非法颜色值：', h);
          badColorSeen = true;
        }
        v = [255, 0, 255];
      } else {
        v = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
      }
      rgbCache.set(h, v);
    }
    return v;
  }
  function hex(n) {
    n = n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
    return (n < 16 ? '0' : '') + n.toString(16);
  }
  /** 两色线性插值（§3.3） */
  function mix(a, b, t) {
    var x = rgb(a), y = rgb(b);
    return '#' + hex(x[0] + (y[0] - x[0]) * t) + hex(x[1] + (y[1] - x[1]) * t) + hex(x[2] + (y[2] - x[2]) * t);
  }
  /** 压暗/提亮一个色 */
  function tone(h, f) { return mix(h, f < 1 ? '#000000' : '#ffffff', f < 1 ? 1 - f : f - 1); }

  /* ========================================================
     PART 2 · 缓冲原语（§3.1）
     全部越界自动裁掉，调用方无需判边界
     ======================================================== */
  function buffer(d, w, h, tint) {
    var col = tint || function (c) { return c; };

    function at(x, y) { return (y * w + x) * 4; }

    var B = {
      d: d, w: w, h: h,

      raw: function (x, y, c) {
        x = Math.round(x); y = Math.round(y);
        if (x < 0 || y < 0 || x >= w || y >= h) return;
        var v = rgb(c), i = at(x, y);
        d[i] = v[0]; d[i + 1] = v[1]; d[i + 2] = v[2]; d[i + 3] = 255;
      },

      /** 过调色板映射，换色靠它 */
      set: function (x, y, c) { B.raw(x, y, col(c)); },

      rect: function (x, y, rw, rh, c) {
        for (var j = 0; j < rh; j++) for (var i = 0; i < rw; i++) B.set(x + i, y + j, c);
      },

      /** c2 走右下暗面，一步出体积感 */
      oval: function (cx, cy, rx, ry, c, c2) {
        if (rx <= 0 || ry <= 0) return;
        for (var y = -ry; y <= ry; y++) {
          for (var x = -rx; x <= rx; x++) {
            var q = (x / rx) * (x / rx) + (y / ry) * (y / ry);
            if (q <= 1.08) {
              var dark = c2 && (x > rx * 0.25 || y > ry * 0.45);
              B.set(cx + x, cy + y, dark ? c2 : c);
            }
          }
        }
      },

      /** 贴字符网格，`.` 跳过；pal 缺失的键同样跳过 */
      stamp: function (rows, x, y, pal) {
        for (var j = 0; j < rows.length; j++) {
          var row = rows[j];
          for (var i = 0; i < row.length; i++) {
            var ch = row.charAt(i);
            if (ch === '.' || !pal[ch]) continue;
            B.set(x + i, y + j, pal[ch]);
          }
        }
      },

      /** 按比例压暗已有像素 */
      shade: function (x, y, f) {
        x = Math.round(x); y = Math.round(y);
        if (x < 0 || y < 0 || x >= w || y >= h) return;
        var i = at(x, y);
        d[i] *= f; d[i + 1] *= f; d[i + 2] *= f;
      },

      /** 椅子/人脚下的扁椭圆阴影 */
      shadow: function (cx, cy, rx) {
        for (var x = -rx; x <= rx; x++) {
          B.shade(cx + x, cy, 0.8);
          if (Math.abs(x) < rx - 1) B.shade(cx + x, cy + 1, 0.82);
        }
      },

      /** Bresenham，做栈桥木纹、菜单板边框 */
      line: function (x0, y0, x1, y1, c) {
        x0 = Math.round(x0); y0 = Math.round(y0);
        x1 = Math.round(x1); y1 = Math.round(y1);
        var dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
        var dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
        var err = dx + dy, guard = 0;
        for (;;) {
          B.set(x0, y0, c);
          if ((x0 === x1 && y0 === y1) || ++guard > 4096) break;
          var e2 = 2 * err;
          if (e2 >= dy) { err += dy; x0 += sx; }
          if (e2 <= dx) { err += dx; y0 += sy; }
        }
      },

      /** 用 Bayer 把 y 方向 N 档渐变抖成点阵（§3.3） */
      ditherBand: function (y0, y1, x0, x1, stops) {
        var n = stops.length - 1;
        for (var y = y0; y < y1; y++) {
          var q = (y - y0) / Math.max(1, y1 - y0) * n;
          for (var x = x0; x < x1; x++) {
            var f = q - Math.floor(q);
            var idx = Math.floor(q) + (f > BAYER[(y & 3) * 4 + (x & 3)] / 16 ? 1 : 0);
            B.set(x, y, stops[Math.min(n, idx)]);
          }
        }
      },
    };
    return B;
  }

  /* ========================================================
     PART 3 · 品级调色板与光效档（§4.2）
     ======================================================== */
  var TIER_PAL = {
    1: { body: '#7c8894', light: '#a7b3bf', dark: '#4d5763', fin: '#66707c' },
    2: { body: '#b06a3b', light: '#d59a68', dark: '#7a4425', fin: '#94582e' },
    3: { body: '#b8c4d0', light: '#e6eef7', dark: '#76838f', fin: '#9daab8' },
    4: { body: '#e0b83c', light: '#f8e08c', dark: '#a3801a', fin: '#c79f2b' },
    5: { body: '#8fd4d0', light: '#cbf2ee', dark: '#4a938f', fin: '#6fbcb8' },
    6: { body: '#35b87a', light: '#7ce6b0', dark: '#17764a', fin: '#27995f' },
    7: { body: '#6fa8ff', light: '#c0daff', dark: '#2f60b0', fin: '#4e88e0' },
    8: { body: '#b47bff', light: '#e0c6ff', dark: '#723fc0', fin: '#9660e0' },
    9: { body: '#ff7f50', light: '#ffbf9e', dark: '#bc4d26', fin: '#e0693c' },
    10: { body: '#ff4d6d', light: '#ffa3b3', dark: '#bb1c38', fin: '#e03a58' },
  };
  /** 光效档：0 无 / 1 描边提亮 / 2 外发光 / 3 棱光 */
  var TIER_GLOW = { 1: 0, 2: 0, 3: 1, 4: 1, 5: 2, 6: 2, 7: 3, 8: 3, 9: 3, 10: 3 };

  /* ========================================================
     PART 4 · 鱼参数表（128 条 · §4.1）
     由 tests/tools/gen-fish-table.js 生成，勿手改。
     ======================================================== */
  var FISH_PX = [
    ['T1-1', 'fusiform', 11, 6, 0.33, 0.52, 1, 1, 'round', 0.27, 'stripe'],
    ['T1-2', 'eel', 15, 4, 0.14, 0.84, 1, 0, 'round', 0.18, 'none'],
    ['T1-3', 'fusiform', 16, 6, 0.32, 0.6, 1, 2, 'fork', 0.25, 'speck'],
    ['T1-4', 'fusiform', 11, 6, 0.25, 0.61, 1, 1, 'round', 0.31, 'none'],
    ['T1-5', 'eel', 16, 3, 0.17, 0.85, 0, 0, 'none', 0.2, 'speck'],
    ['T1-6', 'deep', 10, 9, 0.29, 0.48, 1, 1, 'round', 0.26, 'band'],
    ['T1-7', 'fusiform', 12, 5, 0.22, 0.59, 1, 2, 'round', 0.26, 'edge'],
    ['T1-8', 'eel', 15, 4, 0.1, 0.76, 1, 1, 'none', 0.21, 'speck'],
    ['T1-9', 'fusiform', 13, 5, 0.23, 0.53, 2, 2, 'round', 0.27, 'edge'],
    ['T1-10', 'eel', 15, 4, 0.16, 0.71, 1, 0, 'round', 0.14, 'speck'],
    ['T1-11', 'fusiform', 15, 7, 0.23, 0.6, 1, 2, 'round', 0.3, 'speck'],
    ['T1-12', 'eel', 14, 3, 0.14, 0.85, 1, 1, 'none', 0.18, 'none'],
    ['T1-13', 'flat', 11, 6, 0.28, 0.4, 0, 1, 'round', 0.24, 'spot'],
    ['T1-14', 'deep', 11, 7, 0.3, 0.55, 2, 1, 'fork', 0.23, 'spot'],
    ['T1-15', 'deep', 9, 6, 0.31, 0.5, 1, 2, 'round', 0.24, 'band'],
    ['T1-16', 'fusiform', 13, 4, 0.26, 0.54, 2, 1, 'round', 0.25, 'stripe'],
    ['T1-17', 'eel', 16, 3, 0.12, 0.87, 0, 1, 'none', 0.16, 'stripe'],
    ['T1-18', 'eel', 14, 2, 0.11, 0.73, 1, 0, 'round', 0.22, 'none'],
    ['T1-19', 'fusiform', 14, 6, 0.29, 0.5, 2, 2, 'fork', 0.24, 'band'],
    ['T1-20', 'deep', 10, 8, 0.27, 0.46, 1, 1, 'round', 0.22, 'edge'],
    ['T1-21', 'fusiform', 12, 5, 0.27, 0.57, 1, 1, 'round', 0.28, 'stripe'],
    ['T1-22', 'fusiform', 13, 6, 0.24, 0.52, 2, 1, 'fork', 0.26, 'none'],
    ['T1-23', 'fusiform', 11, 5, 0.28, 0.49, 1, 2, 'round', 0.3, 'speck'],
    ['T1-24', 'fusiform', 12, 4, 0.3, 0.61, 1, 1, 'round', 0.29, 'edge'],
    ['T1-25', 'fusiform', 15, 6, 0.25, 0.58, 2, 2, 'fork', 0.23, 'stripe'],
    ['T1-26', 'flat', 12, 5, 0.24, 0.47, 0, 1, 'round', 0.2, 'speck'],
    ['T1-27', 'fusiform', 14, 7, 0.22, 0.55, 1, 2, 'round', 0.27, 'band'],
    ['T1-28', 'eel', 16, 2, 0.13, 0.9, 0, 0, 'none', 0.15, 'none'],
    ['T1-29', 'eel', 15, 3, 0.15, 0.79, 0, 0, 'none', 0.19, 'speck'],
    ['T1-30', 'fusiform', 13, 5, 0.31, 0.56, 1, 1, 'round', 0.26, 'stripe'],

    ['T2-1', 'fusiform', 14, 6, 0.26, 0.5, 2, 1, 'fork', 0.25, 'stripe'],
    ['T2-2', 'deep', 11, 8, 0.3, 0.45, 1, 2, 'round', 0.24, 'spot'],
    ['T2-3', 'fusiform', 15, 6, 0.29, 0.52, 1, 2, 'round', 0.27, 'band'],
    ['T2-4', 'flat', 12, 6, 0.26, 0.38, 0, 1, 'round', 0.22, 'speck'],
    ['T2-5', 'deep', 10, 7, 0.32, 0.48, 1, 1, 'fork', 0.25, 'band'],
    ['T2-6', 'deep', 9, 6, 0.34, 0.53, 2, 1, 'round', 0.23, 'edge'],
    ['T2-7', 'fusiform', 13, 7, 0.27, 0.47, 2, 2, 'fork', 0.28, 'spot'],
    ['T2-8', 'flat', 13, 5, 0.23, 0.42, 0, 1, 'round', 0.21, 'band'],
    ['T2-9', 'flat', 11, 4, 0.25, 0.4, 0, 1, 'round', 0.19, 'spot'],
    ['T2-10', 'fusiform', 16, 6, 0.24, 0.55, 1, 1, 'round', 0.26, 'stripe'],
    ['T2-11', 'fusiform', 12, 5, 0.28, 0.58, 1, 2, 'round', 0.29, 'edge'],
    ['T2-12', 'fusiform', 14, 5, 0.3, 0.53, 2, 1, 'fork', 0.24, 'speck'],
    ['T2-13', 'deep', 10, 9, 0.26, 0.44, 1, 1, 'round', 0.2, 'spot'],
    ['T2-14', 'deep', 11, 7, 0.28, 0.51, 2, 2, 'round', 0.26, 'band'],
    ['T2-15', 'fusiform', 15, 7, 0.25, 0.49, 1, 1, 'round', 0.27, 'stripe'],
    ['T2-16', 'fusiform', 13, 6, 0.31, 0.46, 2, 2, 'fork', 0.3, 'none'],
    ['T2-17', 'eel', 16, 3, 0.12, 0.82, 1, 1, 'round', 0.17, 'stripe'],
    ['T2-18', 'eel', 15, 4, 0.14, 0.75, 0, 1, 'none', 0.16, 'speck'],
    ['T2-19', 'eel', 14, 4, 0.16, 0.8, 1, 0, 'round', 0.2, 'none'],
    ['T2-20', 'round', 9, 9, 0.38, 0.3, 0, 0, 'none', 0.32, 'spot'],
    ['T2-21', 'fusiform', 14, 6, 0.27, 0.57, 1, 2, 'round', 0.25, 'band'],
    ['T2-22', 'fusiform', 15, 5, 0.23, 0.52, 2, 1, 'fork', 0.28, 'speck'],
    ['T2-23', 'fusiform', 16, 7, 0.22, 0.48, 1, 1, 'round', 0.26, 'stripe'],
    ['T2-24', 'deep', 10, 7, 0.33, 0.47, 1, 2, 'fork', 0.22, 'spot'],

    ['T3-1', 'fusiform', 15, 6, 0.26, 0.51, 2, 1, 'fork', 0.24, 'stripe'],
    ['T3-2', 'fusiform', 16, 6, 0.28, 0.54, 1, 2, 'round', 0.26, 'band'],
    ['T3-3', 'deep', 11, 8, 0.29, 0.44, 1, 1, 'round', 0.23, 'spot'],
    ['T3-4', 'fusiform', 14, 7, 0.25, 0.48, 2, 2, 'fork', 0.27, 'edge'],
    ['T3-5', 'fusiform', 15, 7, 0.24, 0.5, 2, 1, 'fork', 0.25, 'stripe'],
    ['T3-6', 'fusiform', 13, 6, 0.3, 0.53, 1, 1, 'round', 0.29, 'band'],
    ['T3-7', 'fusiform', 14, 6, 0.27, 0.56, 2, 2, 'fork', 0.28, 'stripe'],
    ['T3-8', 'fusiform', 16, 7, 0.23, 0.46, 1, 2, 'round', 0.26, 'spot'],
    ['T3-9', 'deep', 12, 9, 0.27, 0.42, 1, 1, 'round', 0.21, 'band'],
    ['T3-10', 'fusiform', 15, 8, 0.26, 0.47, 2, 1, 'fork', 0.24, 'stripe'],
    ['T3-11', 'deep', 10, 7, 0.31, 0.49, 1, 2, 'round', 0.25, 'spot'],
    ['T3-12', 'deep', 11, 6, 0.33, 0.5, 2, 1, 'fork', 0.22, 'edge'],
    ['T3-13', 'deep', 10, 8, 0.28, 0.45, 1, 1, 'round', 0.2, 'band'],
    ['T3-14', 'fusiform', 16, 8, 0.24, 0.43, 2, 2, 'fork', 0.27, 'spot'],
    ['T3-15', 'fusiform', 14, 7, 0.29, 0.52, 1, 1, 'round', 0.25, 'band'],
    ['T3-16', 'fusiform', 13, 6, 0.3, 0.55, 2, 1, 'fork', 0.28, 'spot'],
    ['T3-17', 'fusiform', 15, 7, 0.25, 0.49, 1, 2, 'round', 0.26, 'edge'],
    ['T3-18', 'fusiform', 12, 5, 0.32, 0.58, 1, 1, 'round', 0.3, 'stripe'],
    ['T3-19', 'deep', 9, 6, 0.35, 0.52, 1, 2, 'round', 0.24, 'spot'],

    ['T4-1', 'fusiform', 16, 6, 0.25, 0.5, 2, 1, 'fork', 0.24, 'stripe'],
    ['T4-2', 'deep', 12, 9, 0.28, 0.43, 1, 1, 'round', 0.21, 'band'],
    ['T4-3', 'fusiform', 15, 8, 0.26, 0.47, 2, 2, 'fork', 0.27, 'spot'],
    ['T4-4', 'fusiform', 16, 7, 0.24, 0.52, 2, 1, 'fork', 0.25, 'edge'],
    ['T4-5', 'fusiform', 14, 7, 0.29, 0.49, 1, 1, 'round', 0.28, 'stripe'],
    ['T4-6', 'bill', 15, 5, 0.22, 0.45, 3, 1, 'fork', 0.2, 'band'],
    ['T4-7', 'bill', 14, 6, 0.2, 0.5, 2, 1, 'fork', 0.18, 'edge'],
    ['T4-8', 'fusiform', 13, 6, 0.3, 0.54, 2, 2, 'fork', 0.29, 'spot'],
    ['T4-9', 'fusiform', 16, 8, 0.23, 0.42, 2, 1, 'fork', 0.26, 'stripe'],
    ['T4-10', 'fusiform', 15, 9, 0.27, 0.44, 1, 2, 'round', 0.24, 'spot'],
    ['T4-11', 'fusiform', 14, 8, 0.25, 0.46, 2, 1, 'fork', 0.25, 'band'],
    ['T4-12', 'fusiform', 12, 7, 0.31, 0.51, 1, 2, 'round', 0.3, 'spot'],
    ['T4-13', 'deep', 11, 8, 0.3, 0.45, 1, 1, 'round', 0.22, 'band'],
    ['T4-14', 'fusiform', 15, 7, 0.26, 0.48, 2, 2, 'fork', 0.27, 'stripe'],
    ['T4-15', 'bill', 13, 5, 0.21, 0.52, 3, 1, 'fork', 0.19, 'stripe'],

    ['T5-1', 'fusiform', 16, 8, 0.26, 0.45, 2, 1, 'fork', 0.24, 'stripe'],
    ['T5-2', 'bill', 15, 6, 0.2, 0.47, 3, 1, 'fork', 0.18, 'band'],
    ['T5-3', 'bill', 14, 5, 0.19, 0.52, 3, 1, 'fork', 0.17, 'edge'],
    ['T5-4', 'bill', 16, 6, 0.22, 0.44, 3, 1, 'fork', 0.2, 'stripe'],
    ['T5-5', 'fusiform', 16, 7, 0.27, 0.48, 2, 2, 'fork', 0.26, 'spot'],
    ['T5-6', 'fusiform', 15, 8, 0.25, 0.43, 2, 1, 'fork', 0.25, 'stripe'],
    ['T5-7', 'fusiform', 16, 9, 0.28, 0.42, 1, 2, 'round', 0.23, 'spot'],
    ['T5-8', 'fusiform', 15, 9, 0.27, 0.46, 2, 1, 'fork', 0.24, 'band'],
    ['T5-9', 'deep', 12, 9, 0.3, 0.44, 1, 1, 'round', 0.21, 'band'],
    ['T5-10', 'bill', 16, 6, 0.2, 0.46, 3, 1, 'fork', 0.19, 'stripe'],
    ['T5-11', 'bill', 13, 5, 0.21, 0.5, 2, 1, 'fork', 0.18, 'edge'],
    ['T5-12', 'bill', 15, 6, 0.22, 0.49, 3, 1, 'fork', 0.2, 'band'],

    ['T6-1', 'fusiform', 16, 8, 0.26, 0.43, 2, 1, 'fork', 0.24, 'stripe'],
    ['T6-2', 'fusiform', 16, 9, 0.28, 0.41, 1, 2, 'round', 0.23, 'spot'],
    ['T6-3', 'eel', 16, 4, 0.14, 0.88, 1, 1, 'none', 0.17, 'stripe'],
    ['T6-4', 'fusiform', 15, 8, 0.27, 0.46, 2, 1, 'fork', 0.25, 'band'],
    ['T6-5', 'bill', 16, 6, 0.2, 0.45, 3, 1, 'fork', 0.19, 'edge'],
    ['T6-6', 'bill', 15, 5, 0.21, 0.5, 3, 1, 'fork', 0.18, 'stripe'],
    ['T6-7', 'ray', 15, 8, 0.2, 0.86, 0, 0, 'none', 0.12, 'spot'],
    ['T6-8', 'round', 8, 9, 0.4, 0.3, 0, 0, 'none', 0.33, 'speck'],
    ['T6-9', 'fusiform', 16, 7, 0.25, 0.48, 2, 2, 'fork', 0.26, 'spot'],

    ['T7-1', 'shark', 16, 5, 0.22, 0.32, 3, 1, 'fork', 0.17, 'edge'],
    ['T7-2', 'shark', 15, 6, 0.24, 0.35, 3, 1, 'fork', 0.19, 'edge'],
    ['T7-3', 'eel', 14, 4, 0.16, 0.82, 0, 0, 'none', 0.18, 'speck'],
    ['T7-4', 'eel', 16, 4, 0.15, 0.86, 0, 0, 'none', 0.16, 'speck'],
    ['T7-5', 'shark', 15, 5, 0.2, 0.34, 3, 1, 'fork', 0.18, 'none'],
    ['T7-6', 'shark', 16, 5, 0.23, 0.3, 3, 1, 'skew', 0.17, 'edge'],
    ['T7-7', 'shark', 14, 6, 0.25, 0.37, 3, 1, 'fork', 0.2, 'none'],

    ['T8-1', 'whale', 16, 8, 0.32, 0.24, 1, 0, 'skew', 0.26, 'speck'],
    ['T8-2', 'ray', 16, 9, 0.22, 0.88, 0, 0, 'none', 0.11, 'spot'],
    ['T8-3', 'shark', 15, 6, 0.26, 0.33, 3, 1, 'fork', 0.21, 'none'],
    ['T8-4', 'shark', 16, 6, 0.28, 0.3, 3, 1, 'fork', 0.23, 'edge'],
    ['T8-5', 'whale', 16, 9, 0.34, 0.22, 1, 0, 'skew', 0.29, 'spot'],

    ['T9-1', 'whale', 16, 9, 0.35, 0.21, 1, 0, 'skew', 0.28, 'speck'],
    ['T9-2', 'whale', 16, 8, 0.3, 0.25, 1, 0, 'skew', 0.26, 'spot'],
    ['T9-3', 'whale', 16, 9, 0.33, 0.23, 1, 0, 'fork', 0.3, 'edge'],
    ['T9-4', 'eel', 15, 4, 0.17, 0.84, 0, 0, 'none', 0.19, 'speck'],

    ['T10-1', 'whale', 16, 9, 0.34, 0.2, 1, 0, 'skew', 0.27, 'speck'],
    ['T10-2', 'whale', 16, 6, 0.3, 0.28, 1, 0, 'skew', 0.28, 'none'],
    ['T10-3', 'whale', 15, 6, 0.32, 0.22, 1, 0, 'skew', 0.28, 'edge'],
  ];

  var FISH_INDEX = new Map();
  FISH_PX.forEach(function (r) { FISH_INDEX.set(r[0], r); });

  /* ---------- 4.1 轮廓剖面 ---------- */
  /** 返回 x 处鱼的半高（体高的一半），t: 0 头 → 1 尾 */
  function halfHeight(p, t) {
    // 下限 1.5：bodyH=2 时若只有 2 行，鱼会退化成一条线（无暗面、无体积）
    var hh = Math.min(Math.max(p.bodyH / 2, 1.5), 4.5);
    var hr = p.headRatio;
    var taperStart = 0.62;
    var f;

    if (t < hr) {
      var u = Math.max(0, t) / hr;
      // 长吻鱼头部尖，圆吻鱼头部钝
      if (p.shape === 'bill' || p.shape === 'shark') f = 0.16 + 0.84 * Math.pow(u, 0.6);
      else if (p.shape === 'round') f = 0.55 + 0.45 * Math.sin(u * Math.PI / 2);
      else f = 0.34 + 0.66 * Math.sin(u * Math.PI / 2);
    } else if (t < taperStart) {
      var v = (t - hr) / Math.max(0.01, taperStart - hr);
      f = 1 - (p.shape === 'deep' ? 0.14 : 0.08) * Math.sin(v * Math.PI);
    } else {
      var w = (t - taperStart) / Math.max(0.01, 1 - taperStart);
      f = 1 - (1 - p.taper) * Math.pow(w, p.shape === 'shark' ? 0.6 : 0.9);
    }
    return Math.max(0.55, hh * f);
  }

  /* ---------- 4.1 绘制 ---------- */
  /**
   * 把一条鱼画进 16×16 缓冲。
   * opts.silhouette 只用纯黑填充，轮廓与彩图共用（§4.3）
   */
  /** 把鱼体写进缓冲（内部用），sil=true 时只写纯黑，轮廓与彩图共用（§4.3） */
  function drawBody(B, p, pal, opts) {
    opts = opts || {};
    var sil = !!opts.silhouette;
    var G = FISH_GRID;
    var cy = 9;

    var headW = p.shape === 'bill' ? 3 : 0;
    var tailW = p.tailType === 'none' ? 0 : (p.tailType === 'fork' ? 2 : 1);
    var L = Math.max(4, Math.min(p.bodyLen, G - headW - tailW));
    var x0 = headW;
    var xEnd = x0 + L;

    var C = sil
      ? { body: '#000000', light: '#000000', dark: '#000000', fin: '#000000', eye: '#000000' }
      : { body: pal.body, light: pal.light, dark: pal.dark, fin: pal.fin, eye: '#101820' };

    // 长吻（旗鱼/剑鱼）
    if (p.shape === 'bill') {
      B.line(0, cy, x0, cy, C.body);
      B.line(0, cy + 1, x0, cy + 1, C.dark);
    }

    // 翼形（魟鱼 / 蝠鲼）：菱形 + 细尾
    if (p.shape === 'ray') {
      for (var rx = 0; rx < L; rx++) {
        var rt = rx / Math.max(1, L - 1);
        var span = (1 - Math.abs(rt - 0.42) / 0.58) * Math.min(p.bodyH / 2, 4.5);
        if (span <= 0) continue;
        var top = Math.round(cy - span), bot = Math.round(cy + span);
        for (var ry = top; ry <= bot; ry++) {
          B.set(x0 + rx, ry, ry > cy + span * 0.4 ? C.dark : (ry < cy - span * 0.4 ? C.light : C.body));
        }
      }
      B.line(xEnd, cy, Math.min(G - 1, xEnd + 2), cy + 1, C.dark);
      if (!sil) {
        B.set(x0 + Math.round(L * 0.2), cy - Math.round(p.bodyH / 2) + 1, C.eye);
        B.set(x0 + Math.round(L * 0.2), cy - Math.round(p.bodyH / 2) + 2, C.eye);
      }
      return;
    }

    // 主体扫描线填充（上下对称）
    var eyeHalf = 0;
    for (var x = 0; x < L; x++) {
      var t = (x + 0.5) / L;
      var h = halfHeight(p, t);
      var top2 = Math.round(cy - h);
      var bot2 = Math.round(cy + h - 1);
      if (bot2 < top2) bot2 = top2;
      for (var y = top2; y <= bot2; y++) {
        var c = C.body;
        if (y > cy + h * 0.42) c = C.dark;
        else if (y < cy - h * 0.46) c = C.light;
        if (p.shape === 'whale' && y > cy + 1) c = C.light;
        B.set(x0 + x, y, c);
      }
      if (Math.abs(t - p.eyePos) < 0.5 / L) eyeHalf = h;
    }

    // 背鳍 / 臀鳍
    var finBase = x0 + Math.round(L * (p.headRatio + (1 - p.headRatio) * 0.28));
    for (var f = 0; f < p.finTop; f++) {
      var fw = Math.max(1, Math.round((p.finTop - f + 1) * 1.2));
      var fy = Math.round(cy - halfHeight(p, (finBase - x0 + f) / L)) - 1 - f;
      for (var q = 0; q < fw; q++) B.set(finBase + q + f, fy, C.fin);
    }
    for (var fb2 = 0; fb2 < p.finBottom; fb2++) {
      var bw = Math.max(1, Math.round((p.finBottom - fb2 + 1) * 1.2));
      var by = Math.round(cy + halfHeight(p, (finBase - x0 + fb2) / L)) + fb2;
      for (var q2 = 0; q2 < bw; q2++) B.set(finBase + q2 + fb2, by, C.fin);
    }

    // 尾
    var tb = xEnd;
    if (p.tailType === 'fork') {
      for (var k = 1; k <= 3; k++) {
        B.set(tb + (k > 2 ? 1 : 0), cy - k, C.fin);
        B.set(tb + (k > 2 ? 1 : 0), cy + k, C.fin);
      }
      B.set(tb, cy - 1, C.fin); B.set(tb, cy, C.fin); B.set(tb, cy + 1, C.fin);
    } else if (p.tailType === 'round') {
      B.oval(tb + 1, cy, 2, 3, C.fin, C.dark);
    } else if (p.tailType === 'skew') {
      for (var m = 0; m < 4; m++) {
        B.set(tb + (m > 1 ? 1 : 0), cy - 2 - Math.floor(m / 2), C.fin);
      }
      B.set(tb, cy + 1, C.fin);
      B.set(tb + 1, cy + 2, C.fin);
    }

    // 鲸的尾鳍水平展开
    if (p.shape === 'whale') {
      for (var wx = 0; wx < 3; wx++) {
        B.set(tb + wx, cy - 2, C.fin);
        B.set(tb + wx, cy + 2, C.fin);
      }
    }

    if (sil) return;

    /* 细节一律用 ink 落笔：只在体表已有的不透明像素上改色。
       这样彩图与剪影逐像素同轮廓（§4.3），细长鱼的眼/鳃/斑也不会戳出体型。 */
    var bodyMask = opts.mask || null;
    function ink(x, y, c) {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= B.w || y >= B.h) return;
      // 有掩码就照掩码：外发光档会先把体表外 1px 变不透明，只查 alpha 会让细节漏到光环上
      if (bodyMask) {
        if (!bodyMask[y * B.w + x]) return;
      } else if (!B.d[(y * B.w + x) * 4 + 3]) {
        return;
      }
      B.set(x, y, c);
    }

    // 眼
    var ex = x0 + Math.max(0, Math.round(p.eyePos * L) - 1);
    var eh = halfHeight(p, (ex - x0 + 0.5) / L);
    var ey = Math.round(cy - eh * 0.34);
    ink(ex, ey, C.eye);
    ink(ex, ey + 1, C.eye);
    ink(ex + 1, ey + 1, mix(C.body, '#ffffff', 0.6));

    // 鳃线
    var gillX = x0 + Math.round(p.headRatio * L);
    var gh2 = halfHeight(p, p.headRatio);
    for (var gy = Math.round(cy - gh2 * 0.6); gy <= Math.round(cy + gh2 * 0.6); gy++) {
      ink(gillX, gy, C.dark);
    }

    // 细节标记（6 种）
    if (p.detail === 'stripe') {
      for (var sx = x0 + 2; sx < xEnd - 1; sx += 2) {
        var sh = halfHeight(p, (sx - x0) / L);
        ink(sx, cy - sh * 0.15, C.dark);
      }
    } else if (p.detail === 'band') {
      for (var bx = x0 + 3; bx < xEnd - 1; bx += 3) {
        var bh = halfHeight(p, (bx - x0) / L);
        for (var by2 = Math.round(cy - bh * 0.7); by2 <= Math.round(cy + bh * 0.5); by2++) {
          ink(bx, by2, C.dark);
        }
      }
    } else if (p.detail === 'spot') {
      var pts = [[0.32, -0.3], [0.48, 0.25], [0.62, -0.15], [0.75, 0.3]];
      pts.forEach(function (pt) {
        var px2 = x0 + Math.round(pt[0] * L);
        var ph = halfHeight(p, pt[0]);
        ink(px2, cy + pt[1] * ph, C.light);
      });
    } else if (p.detail === 'speck') {
      for (var kx = x0 + 2; kx < xEnd; kx += 3) {
        var kh = halfHeight(p, (kx - x0) / L);
        ink(kx, cy - kh * 0.1, C.light);
        ink(kx + 1, cy + kh * 0.35, C.dark);
      }
    } else if (p.detail === 'edge') {
      for (var ex2 = x0; ex2 < xEnd; ex2++) {
        var eh2 = halfHeight(p, (ex2 - x0 + 0.5) / L);
        ink(ex2, cy - eh2, C.light);
        ink(ex2, cy + eh2 - 1, C.dark);
      }
    }

    // 光效档 3：体侧 2–3 条棱光带
    if (opts.glow === 3) {
      var bands = [0.24, 0.44, 0.64];
      bands.forEach(function (tt) {
        var bxx = x0 + Math.round(tt * L);
        var bh3 = halfHeight(p, tt);
        for (var yy = Math.round(cy - bh3 * 0.55); yy <= Math.round(cy - bh3 * 0.2); yy++) {
          B.set(bxx, yy, mix(pal.light, '#ffffff', 0.7));
        }
      });
    }
  }

  /* ---------- 光效：基于轮廓掩码，保证光晕贴着体型而不是外接矩形 ---------- */
  var maskData = null, maskBuf = null;

  /** 轮廓掩码：每次返回独立数组，调用方持有期间不会被下一次调用改写 */
  function shapeMask(p) {
    if (!maskData) {
      maskData = new Uint8ClampedArray(FISH_GRID * FISH_GRID * 4);
      maskBuf = buffer(maskData, FISH_GRID, FISH_GRID);
    }
    maskData.fill(0);
    drawBody(maskBuf, p, null, { silhouette: true });
    var m = new Uint8Array(FISH_GRID * FISH_GRID);
    for (var i = 0; i < m.length; i++) m[i] = maskData[i * 4 + 3] ? 1 : 0;
    return m;
  }

  /**
   * 鱼绘制入口。
   * 光效档 §4.2：0 无 / 1 描边提亮 / 2 外发光 1px / 3 棱光
   */
  function drawFish(B, p, pal, opts) {
    opts = opts || {};
    var sil = !!opts.silhouette;
    var glow = sil ? 0 : (opts.glow || 0);
    var G = FISH_GRID;
    var m = shapeMask(p);

    // 档 2：外发光 —— 紧贴轮廓外扩 1px 的冷白晕
    if (glow === 2) {
      var halo = mix(pal.light, '#ffffff', 0.45);
      for (var y = 0; y < G; y++) {
        for (var x = 0; x < G; x++) {
          if (m[y * G + x]) continue;
          var near =
            (x > 0 && m[y * G + x - 1]) || (x < G - 1 && m[y * G + x + 1]) ||
            (y > 0 && m[(y - 1) * G + x]) || (y < G - 1 && m[(y + 1) * G + x]);
          if (near) B.set(x, y, halo);
        }
      }
    }

    drawBody(B, p, pal, { silhouette: sil, glow: glow, mask: m });

    // 档 1：描边提亮 —— 体表上沿一圈亮边
    if (glow === 1) {
      for (var y2 = 0; y2 < G; y2++) {
        for (var x2 = 0; x2 < G; x2++) {
          if (!m[y2 * G + x2]) continue;
          if (y2 === 0 || !m[(y2 - 1) * G + x2]) B.set(x2, y2, pal.light);
        }
      }
    }
  }

  /** 16×16 鱼像素（含剪影模式） */
  function fishPixels(id, opts) {
    opts = opts || {};
    var row = FISH_INDEX.get(id);
    if (!row) return null;
    var tier = parseInt(id.slice(1, id.indexOf('-')), 10) || 1;
    var p = {
      id: row[0], shape: row[1], bodyLen: row[2], bodyH: row[3],
      headRatio: row[4], taper: row[5], finTop: row[6], finBottom: row[7],
      tailType: row[8], eyePos: row[9], detail: row[10],
    };
    var data = new Uint8ClampedArray(FISH_GRID * FISH_GRID * 4);
    var B = buffer(data, FISH_GRID, FISH_GRID);
    drawFish(B, p, TIER_PAL[tier], {
      silhouette: opts.silhouette,
      glow: opts.glow === undefined ? TIER_GLOW[tier] : opts.glow,
    });
    return { w: FISH_GRID, h: FISH_GRID, data: data, tier: tier, shape: p.shape };
  }

  /** 最近邻整数放大，保持像素锐利 */
  function upscale(src, sw, sh, dw, dh) {
    var out = new Uint8ClampedArray(dw * dh * 4);
    var k = Math.max(1, Math.floor(Math.min(dw / sw, dh / sh)));
    var ox = Math.floor((dw - sw * k) / 2);
    var oy = Math.floor((dh - sh * k) / 2);
    for (var y = 0; y < sh; y++) {
      for (var x = 0; x < sw; x++) {
        var si = (y * sw + x) * 4;
        if (src[si + 3] === 0) continue;
        for (var dy = 0; dy < k; dy++) {
          for (var dx = 0; dx < k; dx++) {
            var px = ox + x * k + dx, py = oy + y * k + dy;
            if (px < 0 || py < 0 || px >= dw || py >= dh) continue;
            var di = (py * dw + px) * 4;
            out[di] = src[si]; out[di + 1] = src[si + 1];
            out[di + 2] = src[si + 2]; out[di + 3] = 255;
          }
        }
      }
    }
    return out;
  }

  /** 生成的鱼图 canvas（图鉴 32×32 / 卡片 64×64），带 LRU（§10.1） */
  var thumbCache = new Map();
  var THUMB_MAX = 128;
  function fishImage(id, size, opts) {
    opts = opts || {};
    if (typeof document === 'undefined') return null;
    var key = id + '|' + size + '|' + (opts.silhouette ? 's' : 'c');
    var hit = thumbCache.get(key);
    if (hit) return hit;

    var px = fishPixels(id, opts);
    if (!px) return null;
    var cv = document.createElement('canvas');
    cv.width = size; cv.height = size;
    var ctx = cv.getContext('2d');
    if (!ctx) return null;
    var img = ctx.createImageData(size, size);
    img.data.set(upscale(px.data, px.w, px.h, size, size));
    ctx.putImageData(img, 0, 0);

    if (thumbCache.size >= THUMB_MAX) {
      thumbCache.delete(thumbCache.keys().next().value);
    }
    thumbCache.set(key, cv);
    return cv;
  }
  function thumbCacheSize() { return thumbCache.size; }
  function clearThumbCache() { thumbCache.clear(); }

  /* ---------- 小图标（芥末罐 2 帧，§7.3） ---------- */
  function wasabiIcon(frame, size) {
    var S = 16;
    var d = new Uint8ClampedArray(S * S * 4);
    var B = buffer(d, S, S);

    // 研钵
    B.oval(8, 10, 6, 3, '#7d6c58', '#5a4a3c');
    B.rect(2, 7, 13, 2, '#94826c');
    B.oval(8, 7, 6, 2, '#a4917a', '#8a7862');
    // 芥末
    B.oval(8, 7, 4, 1, '#a8d63f', '#7ea828');
    B.oval(7, 6, 2, 1, '#bfe668', '#a8d63f');
    // 研磨杵（2 帧左右摆）
    var dx = frame ? 2 : -1;
    B.line(11 + dx, 0, 9, 6, '#c2baaa');
    B.line(12 + dx, 0, 10, 6, '#8f8778');
    B.oval(12 + dx, 1, 1, 2, '#ddd6c8', '#b9b0a0');

    if (typeof document === 'undefined') return null;
    var key = 'wasabi|' + frame + '|' + size;
    var hit = thumbCache.get(key);
    if (hit) return hit;
    var cv = document.createElement('canvas');
    cv.width = size; cv.height = size;
    var ctx = cv.getContext('2d');
    if (!ctx) return null;
    var img = ctx.createImageData(size, size);
    img.data.set(upscale(d, S, S, size, size));
    ctx.putImageData(img, 0, 0);
    if (thumbCache.size >= THUMB_MAX) thumbCache.delete(thumbCache.keys().next().value);
    thumbCache.set(key, cv);
    return cv;
  }

  /* ========================================================
     PART 5 · 人形部件（§5.1 §5.2，共 21 个）
     尺寸（口径 B，对齐参考实现的 1.9 头身）：头 14×16 / 躯干 14×8 /
     腿 14×6 / 帽 14×5 / 道具 6×6，全高 30，坐姿 16+8=24
     键位：k 描边 / h 发 / H 发高光 / s 肤 / S 肤暗 / e 眼 / p 腮 /
           c 衣 / C 衣高光 / m 衣暗 / d 滚边（腰带·围巾·袖口·领口）/
           t 裤 / o 鞋 / . 透明
     头发占头上部 9 行、面部只留 4 行——这是 30px 下读得出「人」的关键
     ======================================================== */
  var PX_HEAD = {
    // 短发：发顶 7 行、面部 6 行（发/脸 ≈ 44:37，接近参考实现的 55:45）
    short: [
      '...kkkkkkkk...',
      '.kkhhhhhhhhkk.',
      'khhhhhhhhhhhhk',
      'khhhhHHhhhhhhk',
      'khhhhhhhhhhhhk',
      'khhhhhhhhhhhhk',
      'khhhhhhhhhhhhk',
      'khsssssssssshk',
      'khssessssesshk',
      'khpssssssssphk',
      'khsssssssssshk',
      'khsssssssssshk',
      '.kSSSSSSSSSSk.',
      '.....kSSk.....',
      '.....kSSk.....',
      '....kcccck....',
    ],
    // 丸子：顶部发髻占 3 行
    bun: [
      '.....kkkk.....',
      '....khhhhk....',
      '..kkhhhhhhkk..',
      'khhhhhhhhhhhhk',
      'khhhhHHhhhhhhk',
      'khhhhhhhhhhhhk',
      'khhhhhhhhhhhhk',
      'khsssssssssshk',
      'khssessssesshk',
      'khpssssssssphk',
      'khsssssssssshk',
      'khsssssssssshk',
      '.kSSSSSSSSSSk.',
      '.....kSSk.....',
      '.....kSSk.....',
      '....kcccck....',
    ],
    // 长发：发列一直垂到颈侧
    long: [
      '...kkkkkkkk...',
      '.kkhhhhhhhhkk.',
      'khhhhhhhhhhhhk',
      'khhhhHHhhhhhhk',
      'khhhhhhhhhhhhk',
      'khhhhhhhhhhhhk',
      'khhhhhhhhhhhhk',
      'khsssssssssshk',
      'khssessssesshk',
      'khpssssssssphk',
      'khsssssssssshk',
      'khsssssssssshk',
      '.khSSSSSSSSHk.',
      '.khk.kSSk.khk.',
      '..kk.kSSk.kk..',
      '....kcccck....',
    ],
    // 光头
    bald: [
      '...kkkkkkkk...',
      '.kksssssssskk.',
      'kssssssssssssk',
      'kssssssssssssk',
      'kssssssssssssk',
      'kssssssssssssk',
      'kssssssssssssk',
      'kssssssssssssk',
      'ksssessssesssk',
      'ksspsssssspssk',
      'kssssssssssssk',
      'kssssssssssssk',
      '.kSSSSSSSSSSk.',
      '.....kSSk.....',
      '.....kSSk.....',
      '....kcccck....',
    ],
    // 头巾
    band: [
      '...kkkkkkkk...',
      '..kcccccccck..',
      '.kCCCCCCCCCCk.',
      '.kcccccccccck.',
      'khhhhhhhhhhhhk',
      'khhhhhhhhhhhhk',
      'khhhhhhhhhhhhk',
      'khsssssssssshk',
      'khssessssesshk',
      'khpssssssssphk',
      'khsssssssssshk',
      'khsssssssssshk',
      '.kSSSSSSSSSSk.',
      '.....kSSk.....',
      '.....kSSk.....',
      '....kcccck....',
    ],
    // 厨师帽底（帽檐压在发顶上）
    chefbase: [
      '..kkkkkkkkkk..',
      '.kcccccccccck.',
      '.kCCCCCCCCCCk.',
      '.kcccccccccck.',
      'khhhhhhhhhhhhk',
      'khhhhhhhhhhhhk',
      'khhhhhhhhhhhhk',
      'khsssssssssshk',
      'khssessssesshk',
      'khpssssssssphk',
      'khsssssssssshk',
      'khsssssssssshk',
      '.kSSSSSSSSSSk.',
      '.....kSSk.....',
      '.....kSSk.....',
      '....kcccck....',
    ],
  };

  /* 躯干：整体一块，靠滚边（d）做视觉焦点。
     在 30px 下把手臂单独描边会变成两根悬空的柱子，参考实现同样不做手臂分离；
     bare（裸臂）是唯一例外——肤色与衣色天然分得开，才画臂列 */
  var PX_BODY = {
    robe: [
      '...kcccccck...',
      '.kcccccccccck.',
      '.kcccccccccck.',
      '.kddddddddddk.',
      '.kcccccccccck.',
      '.kcccccccccck.',
      '.kcccccccccck.',
      '.kkcccccccckk.',
    ],
    apron: [
      '...kcccccck...',
      '.kccdccccdcck.',
      '.kccdccccdcck.',
      '.kddddddddddk.',
      '.kccddddddcck.',
      '.kccddddddcck.',
      '.kccddddddcck.',
      '.kkddddddddkk.',
    ],
    shirt: [
      '...kcccccck...',
      '.kccccddcccck.',
      '.kcccccccccck.',
      '.kcccccccccck.',
      '.kcccccccccck.',
      '.kcccccccccck.',
      '.kcccccccccck.',
      '.kkcccccccckk.',
    ],
    work: [
      '...kcccccck...',
      '.kcccccccccck.',
      '.kcccccccccck.',
      '.kddddddddddk.',
      '.kcccccccccck.',
      '.kcccccccccck.',
      '.kcccccccccck.',
      '.kkcccccccckk.',
    ],
    bare: [
      '...kcccccck...',
      '.kskccccccksk.',
      '.kskccccccksk.',
      '.kskddddddksk.',
      '.kskccccccksk.',
      '.kskccccccksk.',
      '.kskccccccksk.',
      '.kkkcccccckkk.',
    ],
  };

  var PX_LEGS = {
    stand: [
      '...kttkkttk...',
      '...kttkkttk...',
      '...kttkkttk...',
      '...kttkkttk...',
      '...kookkook...',
      '...kkkkkkkk...',
    ],
    sit: [
      '..............',
      '..............',
      '..............',
      '..............',
      '..kttttttttk..',
      '..kkkkkkkkkk..',
    ],
    crouch: [
      '..............',
      '...kttkkttk...',
      '...kookkook...',
      '...kkkkkkkk...',
      '..............',
      '..............',
    ],
  };

  var PX_HAT = {
    chef: [
      '...kkkkkkkk...',
      '.kCCCCCCCCCCk.',
      '.kCCCCCCCCCCk.',
      '..kCCCCCCCCk..',
      '..kkkkkkkkkk..',
    ],
    band: [
      '..............',
      '..kkkkkkkkkk..',
      '.kCCCCCCCCCCk.',
      '.kcccccccccck.',
      '..kkkkkkkkkk..',
    ],
    none: [
      '..............',
      '..............',
      '..............',
      '..............',
      '..............',
    ],
  };

  var PX_PROP = {
    pot: [
      '.kkkk.',
      'kcccck',
      'kcddck',
      'kcccck',
      '.kddk.',
      '..kk..',
    ],
    tray: [
      '......',
      'kkkkkk',
      'kCCCCk',
      'kcccck',
      'kkkkkk',
      '......',
    ],
    cloth: [
      '......',
      '.kkkk.',
      'kCCCCk',
      'kcccck',
      '.kkkk.',
      '......',
    ],
    grinder: [
      '..kk..',
      '.kCCk.',
      '.kCCk.',
      '.kcck.',
      '..kk..',
      '......',
    ],
  };

  var PART_SETS = {
    head: PX_HEAD, body: PX_BODY, legs: PX_LEGS, hat: PX_HAT, prop: PX_PROP,
  };
  var PART_COUNT = 6 + 5 + 3 + 3 + 4;

  /** 部件调色板：k/h/H/s/S/e/p/c/C/m/d/t/o 十三个键 */
  function partPal(spec) {
    var s = spec.pal || {};
    var cloth = s.cloth || '#8e3b46';
    var skin = s.skin || '#f2cca6';
    var pal = {
      k: s.outline || '#3b2433',
      h: s.hair || '#2a2228',
      H: s.hairHi || mix(s.hair || '#2a2228', '#ffffff', 0.22),
      s: skin,
      S: s.skinDark || mix(skin, '#b8604a', 0.25),
      e: s.eye || '#3b2433',
      p: s.cheek || mix(skin, '#ff7a8a', 0.45),
      c: cloth,
      C: s.clothHi || mix(cloth, '#ffffff', 0.22),
      m: s.clothDark || mix(cloth, '#3b2433', 0.22),
      d: s.trim || mix(cloth, '#3b2433', 0.38),
      t: s.legs || '#4a4a5a',
      o: s.shoe || '#5a4038',
    };
    // 眨眼：把眼位换回肤色
    if (spec.blink) pal.e = pal.s;
    return pal;
  }

  /** 保留顶部 n 行、裁掉下半（体型差异靠裁行实现，§5.1）。
   *  keep 省略 / <=0 / >= 原长 都视为不裁——本项目不存在「裁成 0 行」的用法。 */
  function cropTop(rows, keep) {
    if (keep == null || keep <= 0 || keep >= rows.length) return rows;
    return rows.slice(0, keep);
  }

  /**
   * 人形拼装。坐标 (x,y) 是脚底基准点（站姿 y 为脚下沿）。
   * spec: { head, body, legs, hat, prop, pal, sit, bodyRows, headRows,
   *         facing, hatDy, propDx, propDy, blink }
   */
  function drawChar(B, x, y, spec) {
    var pal = partPal(spec);
    var headRows = cropTop(PX_HEAD[spec.head] || PX_HEAD.short, spec.headRows);
    var bodyRows = cropTop(PX_BODY[spec.body] || PX_BODY.robe, spec.bodyRows);
    var legRows = PX_LEGS[spec.sit ? 'sit' : (spec.legs || 'stand')] || PX_LEGS.stand;
    var hatRows = PX_HAT[spec.hat || 'none'] || PX_HAT.none;
    var propRows = spec.prop ? PX_PROP[spec.prop] : null;

    var hh = headRows.length, bh = bodyRows.length;
    var total = hh + bh + (spec.sit ? 0 : legRows.length);
    var top = y - total;
    // 坐姿：腿部网格只用最后两行（膝/脚），要对齐到 24px 人物的底沿而不是脚下沿
    var legY = spec.sit ? (top + total - legRows.length) : (top + hh + bh);

    var flip = spec.facing === -1;
    function stampRows(rows, sx, sy, p) {
      if (!rows) return;
      if (!flip) { B.stamp(rows, sx, sy, p); return; }
      for (var j = 0; j < rows.length; j++) {
        var r = rows[j];
        var rev = '';
        for (var i = r.length - 1; i >= 0; i--) rev += r.charAt(i);
        B.stamp([rev], sx, sy + j, p);
      }
    }
    function stampAll(rows, sx, sy) { stampRows(rows, sx, sy, pal); }

    // 躯干
    stampAll(bodyRows, x - 7, top + hh);
    // 腿：站姿在躯干之下、互不重叠；坐姿膝盖两行压在躯干底沿，必须后画才看得见
    stampAll(legRows, x - 7, legY);
    // 头
    stampAll(headRows, x - 7, top);
    // 帽（与发顶重叠，不额外增高，§5.2；可换独立帽色）
    if (spec.hat && spec.hat !== 'none') {
      var hatPal = spec.hatPal ? Object.assign({}, pal, spec.hatPal) : pal;
      stampRows(hatRows, x - 7, top - (spec.hatDy || 0), hatPal);
    }
    // 道具：贴在手边（躯干宽 14，右手在 x+4 起）
    if (propRows) {
      var px2 = flip ? x - 8 + (spec.propDx || 0) : x + 3 + (spec.propDx || 0);
      stampAll(propRows, px2, top + hh + 3 + (spec.propDy || 0));
    }
    return total;
  }
  /* ---------- 角色档案（§5.4 差异化） ---------- */
  var SKINS = ['#f2cca6', '#d9a173', '#a9764c'];
  var CLOTHS = ['#8e3b46', '#2f4f6f', '#3f6b5a'];
  var TRIMS = ['#f0e2c0', '#b8283a', '#3f6b5a'];
  var TROUSERS = ['#3a3a48', '#4a3a2a', '#2f3a4a'];
  // 体型差异靠裁躯干行数：瘦 6 / 普通 7 / 壮 8
  var BUILDS = [
    { key: 'slim', headRows: 16, bodyRows: 6 },
    { key: 'adult', headRows: 16, bodyRows: 7 },
    { key: 'stout', headRows: 16, bodyRows: 8 },
  ];
  var HEADS = ['short', 'bun', 'long', 'bald', 'band'];

  /** 客人外观：3 体型 × 3 肤色 × 3 衣色 = 27（§5.4） */
  function guestLook(i) {
    var n = ((i % 27) + 27) % 27;
    return {
      build: n % 3,
      skin: Math.floor(n / 3) % 3,
      cloth: Math.floor(n / 9) % 3,
      head: HEADS[n % HEADS.length],
      body: n % 2 ? 'shirt' : 'robe',
    };
  }

  function guestSpec(look, rare, blink) {
    var b = BUILDS[look.build] || BUILDS[1];
    var n = ((look.build || 0) * 3 + (look.skin || 0) * 3 + (look.cloth || 0));
    var pal = {
      skin: SKINS[look.skin],
      cloth: CLOTHS[look.cloth],
      trim: TRIMS[n % TRIMS.length],
      legs: TROUSERS[n % TROUSERS.length],
    };
    if (rare) {
      pal.cloth = '#c9a227'; pal.clothHi = '#f3e0a0';
      pal.clothDark = '#8a6a12'; pal.trim = '#7a2a3a';
    }
    return {
      head: look.head, body: look.body, legs: 'sit', sit: true,
      headRows: b.headRows, bodyRows: b.bodyRows,
      pal: pal, hat: 'none', prop: null, blink: !!blink,
    };
  }

  /** 员工：按技能决定道具（§5.4） */
  var SKILL_PROP = { cook: 'pot', serve: 'tray', clean: 'cloth', wasabi: 'grinder' };
  function staffSpec(skillKey, opts) {
    opts = opts || {};
    if (opts.ame) {
      return {
        head: 'bun', body: 'apron', legs: 'stand', sit: false, bodyRows: 7,
        pal: {
          hair: '#b9b3ac', skin: SKINS[0], cloth: '#e6dcc8',
          clothDark: '#b8ab92', clothHi: '#fbf6ea', trim: '#c9a27a', legs: '#5a4a3a',
        },
        hat: 'band', prop: 'cloth', propDy: 0,
      };
    }
    return {
      head: 'band', body: 'apron', legs: 'stand', sit: false, bodyRows: 8,
      pal: {
        hair: '#2a2228', skin: SKINS[1], cloth: '#33404f',
        clothDark: '#232c37', clothHi: '#4d5d70', trim: '#e9e4d8', legs: '#2b3340',
      },
      // 帽覆盖头 0–4 行、眼在第 10 行，不需要上移，包围盒保持 20×30
      hat: 'chef', hatDy: 0, prop: SKILL_PROP[skillKey] || null,
      // 厨师帽是白帽，与深色制服分开取色
      hatPal: { c: '#e9e4d8', C: '#ffffff', m: '#c3bcac', d: '#c3bcac' },
    };
  }

  /* ========================================================
     PART 6 · LAYOUT（§3.5）
     canvas 内坐标与叠在上面的 DOM 热区必须同源
     ======================================================== */
  var LAYOUT = {
    water: { y: 52, bobberX: 104 },
    // 口径 A：吧台后固定 2 位给厨房，第 3 位给大堂（吧台右段侧身）
    staff: [{ x: 70, y: 38 }, { x: 100, y: 38 }, { x: 130, y: 38 }],
    seats: [
      { x: 34, y: 94 }, { x: 80, y: 94 }, { x: 126, y: 94 }, { x: 172, y: 94 },
      { x: 34, y: 66 }, { x: 80, y: 66 }, { x: 126, y: 66 }, { x: 172, y: 66 },
    ],
    SEAT_W: 20, SEAT_H: 24,
    CHAR_W: 20, CHAR_H: 30,
    BAR_TOP: 30, BAR_X0: 56, BAR_X1: 152,
    HORIZON: 38,
  };

  /* ========================================================
     PART 7 · 钓点场景（§6）
     ======================================================== */
  var SKY_MORNING = ['#12263f', '#22506b', '#4a8296', '#9dbfb4', '#d8dfc2'];
  var SEA_STOPS = ['#2f7182', '#245c6d', '#194758', '#123641'];

  function buildFishingBase() {
    var data = new Uint8ClampedArray(W * H * 4);
    var B = buffer(data, W, H);
    var HZ = LAYOUT.HORIZON;

    // 天空：Bayer 抖动渐变（禁平滑渐变）
    B.ditherBand(0, HZ, 0, W, SKY_MORNING);

    // 远山两层
    for (var x = 0; x < W; x++) {
      var y1 = HZ - 3 - Math.round(4 * Math.sin(x / 23) + 3 * Math.sin(x / 9.3 + 1.2));
      for (var y = y1; y < HZ; y++) B.set(x, y, y === y1 ? '#5b7d84' : '#3f626c');
      var y2 = HZ - 1 - Math.round(2.4 * Math.sin(x / 13 + 2.1) + 1.6 * Math.sin(x / 5.1));
      for (var y3 = y2; y3 < HZ; y3++) B.set(x, y3, '#2a4a55');
    }

    // 海面：纵向抖动 + 静态波纹
    B.ditherBand(HZ, 78, 0, W, SEA_STOPS);
    for (var sx = 0; sx < W; sx++) {
      for (var sy = HZ; sy < 78; sy++) {
        var k = (sx * 3 + sy * 11) % 31;
        if (k === 0) B.set(sx, sy, '#3f8798');
        else if (k === 13 && sy > HZ + 6) B.set(sx, sy, '#10303a');
      }
    }
    // 水天线
    B.line(0, HZ, W - 1, HZ, '#7fb6c0');

    // 栈桥：木板 + 木桩 + 绳（前景侧视）
    var deckY = 78;
    for (var py = deckY; py < H; py++) {
      var band = py - deckY;
      var col = band < 3 ? '#8a6642' : (band < 4 ? '#6d4e31' : (band % 5 === 0 ? '#5b4029' : '#6d4e31'));
      for (var px = 0; px < W; px++) B.set(px, py, col);
    }
    for (var bx = 6; bx < W; bx += 26) {
      B.line(bx, deckY + 4, bx, H - 1, '#4d3623');
      B.line(bx + 1, deckY + 4, bx + 1, H - 1, '#3d2a1a');
    }
    B.line(0, deckY + 1, W - 1, deckY + 1, '#a8825a');
    // 绳
    for (var rx2 = 0; rx2 < W; rx2++) {
      B.set(rx2, deckY + 6 + Math.round(Math.sin(rx2 / 7) * 1.2), '#c2a878');
    }
    // 木桩（水里的两根）
    [26, 168].forEach(function (px2) {
      for (var q = 62; q < deckY + 3; q++) {
        B.set(px2, q, '#503a26');
        B.set(px2 + 1, q, '#6b4f34');
        B.set(px2 + 2, q, '#3d2a1a');
      }
      B.set(px2, 60, '#8a6642');
      B.set(px2 + 1, 60, '#8a6642');
    });

    return data;
  }

  /* ========================================================
     PART 8 · 店堂场景（§7）
     ======================================================== */
  var WALL_STOPS = ['#3a2a20', '#4a3428', '#5c4132', '#6d4d3a'];
  var FLOOR_STOPS = ['#4a3526', '#553d2b', '#5f4531'];

  /* 吧台单独成函数：base 画一次，员工画完后要重画一遍盖住腿（遮挡关系） */
  function drawBar(B) {
    var x0 = LAYOUT.BAR_X0 - 2, x1 = LAYOUT.BAR_X1 + 2, t = LAYOUT.BAR_TOP;
    B.rect(x0, t, x1 - x0, 2, '#8a6642');
    B.rect(x0, t, x1 - x0, 1, '#b08a5a');
    B.rect(x0, t + 2, x1 - x0, 9, '#5b4029');
    for (var vx = LAYOUT.BAR_X0 + 4; vx < LAYOUT.BAR_X1; vx += 9) {
      B.rect(vx, t + 3, 1, 8, '#472f1e');
    }
    B.rect(x0, t, 2, 11, '#6d4d2f');
    B.rect(x1 - 2, t, 2, 11, '#6d4d2f');
  }

  function buildDiningBase() {
    var data = new Uint8ClampedArray(W * H * 4);
    var B = buffer(data, W, H);

    // 墙 / 地板：分界线压在吧台底座之上，后排座位才落在地面上而不是挂在墙上
    B.ditherBand(0, 43, 0, W, WALL_STOPS);
    B.ditherBand(43, H, 0, W, FLOOR_STOPS);
    // 地板木纹
    for (var fy = 46; fy < H; fy += 6) B.line(0, fy, W - 1, fy, '#3e2c1f');
    for (var fx = 0; fx < W; fx += 16) B.line(fx, 43, fx, H - 1, '#432f21');
    // 踢脚线
    B.rect(0, 41, W, 2, '#2c1f16');

    // 招牌（左）
    B.rect(8, 4, 46, 13, '#20160f');
    B.rect(9, 5, 44, 11, '#7a5a2c');
    B.rect(11, 7, 40, 7, '#c9a24a');
    for (var tx = 13; tx < 49; tx += 4) B.rect(tx, 8, 2, 5, '#4a3413');

    // 后柜（酒架，员工在其前）
    B.rect(54, 16, 96, 11, '#2a1c12');
    B.rect(55, 17, 94, 4, '#3d2a1a');
    B.rect(55, 22, 94, 4, '#3d2a1a');
    for (var bx2 = 58; bx2 < 148; bx2 += 7) {
      B.rect(bx2, 18, 2, 2, ['#8e3b46', '#3f6b5a', '#c9a24a', '#2f4f6f'][bx2 % 4]);
      B.rect(bx2, 23, 2, 2, ['#2f4f6f', '#c9a24a', '#8e3b46'][bx2 % 3]);
    }

    // 窗（右上）
    B.rect(158, 3, 32, 16, '#20160f');
    B.rect(159, 4, 30, 14, '#26414c');
    B.ditherBand(5, 18, 160, 188, ['#356070', '#26414c']);
    B.line(173, 4, 173, 17, '#20160f');
    B.line(159, 11, 188, 11, '#20160f');

    // 门（右下）
    B.rect(158, 22, 32, 30, '#20160f');
    B.rect(160, 24, 28, 28, '#5a3c25');
    for (var dx = 163; dx < 187; dx += 3) B.rect(dx, 26, 1, 24, '#4a3020');
    B.rect(184, 38, 2, 3, '#c9a24a');

    // 吧台
    drawBar(B);

    // 座位：底座阴影 + 椅背（桌椅的遮挡层在 anim 末尾，见 diningAnim 第 5 条）
    var order = [4, 5, 6, 7, 0, 1, 2, 3];
    order.forEach(function (i) {
      var s = LAYOUT.seats[i];
      B.shadow(s.x, s.y + 1, 8);
      // 椅背：偏在客人左侧，侧视下才看得见，坐姿才读得出来
      B.rect(s.x - 13, s.y - 20, 7, 12, '#3d2a1e');
      B.rect(s.x - 12, s.y - 19, 5, 10, '#6b4c31');
      B.rect(s.x - 13, s.y - 20, 7, 2, '#8a6642');
      B.rect(s.x - 12, s.y - 16, 5, 1, '#5a3f28');
      B.rect(s.x - 12, s.y - 12, 5, 1, '#5a3f28');
    });

    return data;
  }

  /** 一张桌子（台面 + 前脸）。画在客人之后，用前脸遮住坐姿下摆 */
  function drawTable(B, s) {
    // 台面压低到 y-6：坐姿只裁 6px，客人的头与肩才露得出来
    B.rect(s.x - 9, s.y - 6, 18, 3, '#7b5636');
    B.rect(s.x - 9, s.y - 6, 18, 1, '#a97c4e');
    B.rect(s.x - 9, s.y - 3, 18, 3, '#5b4029');
    for (var vx = s.x - 7; vx < s.x + 8; vx += 5) B.rect(vx, s.y - 2, 1, 2, '#4a3222');
    B.rect(s.x - 10, s.y - 6, 1, 6, '#3d2a1e');
    B.rect(s.x + 9, s.y - 6, 1, 6, '#3d2a1e');
    // 盘
    B.rect(s.x - 3, s.y - 8, 6, 1, '#ded7c8');
    B.rect(s.x - 2, s.y - 9, 4, 1, '#f0ebdf');
  }

  /* ---------- 蒸汽 / 灯笼 / 灯光 ---------- */
  function diningAnim(scene, getState) {
    var anim = [];

    // 1) 吊灯：3 盏，灯芯亮度 2 档交替
    anim.push(ambient(function (B, t) {
      var xs = [62, 106, 150];
      for (var i = 0; i < 3; i++) {
        var lx = xs[i];
        var on = Math.floor(t * 1.6 + i * 1.3) % 2 === 0;
        B.line(lx, 0, lx, 3, '#2a1c12');
        B.rect(lx - 1, 4, 3, 1, '#2a1c12');
        B.oval(lx, 7, 2, 3, on ? '#e8c46a' : '#c9a24a', on ? '#c9a24a' : '#8a6a2a');
        B.set(lx, 5, on ? '#fff0c0' : '#c9a24a');
        B.set(lx, 11, '#2a1c12');
      }
    }));

    // 2) 蒸汽：吧台后 3 缕
    anim.push(ambient(function (B, t) {
      for (var i = 0; i < 3; i++) {
        var baseX = 76 + i * 30;
        for (var k = 0; k < 6; k++) {
          var yy = LAYOUT.BAR_TOP - 1 - ((t * 6 + k * 3 + i * 5) % 16);
          if (yy < 4) continue;
          var xx = baseX + Math.round(Math.sin((t * 1.4 + k * 0.7 + i) * 1.1) * 2);
          B.set(xx, yy, k < 2 ? '#8a7a68' : '#6b5b4a');
        }
      }
    }));

    // 3) 员工（吧台后，脚底 y=38；画完重画整条吧台盖掉腿）
    anim.push(function (B, t) {
      var st = getState();
      var list = st.staff || [];
      for (var i = 0; i < list.length && i < LAYOUT.staff.length; i++) {
        var pos = LAYOUT.staff[i];
        var bob = Math.round(Math.sin(t * 2 + i) * 0.6);
        var sp = staffSpec(list[i].skill, { ame: list[i].ame });
        drawChar(B, pos.x, pos.y + bob, sp);
      }
      drawBar(B);
    });

    // 4) 客人（呼吸 / 动作）
    anim.push(function (B, t) {
      var st = getState();
      var seats = st.seats || [];
      var order = [4, 5, 6, 7, 0, 1, 2, 3];
      for (var oi = 0; oi < order.length; oi++) {
        var i = order[oi];
        var seat = seats[i];
        if (!seat || !seat.guest) continue;
        var g = seat.guest;
        var pos = LAYOUT.seats[i];
        var phase = i * 1.7;
        var bob = Math.round(Math.sin(t * 2.1 + phase) * 0.5);
        if (g.state === 'eat') bob += 1;
        var look = guestLook(seat._lookN != null ? seat._lookN : i);
        // 眨眼：每 3.7 秒一瞬（§5.3 idle 的附加细节）
        var blink = (t % 3.7) < 0.16;
        var sp = guestSpec(look, g.rare, blink);
        B.shadow(pos.x, pos.y, 6);
        drawChar(B, pos.x, pos.y + bob, sp);
      }
    });

    // 5) 前景：桌椅前脸（遮住坐姿下摆）+ 桌面两态（净/脏）
    anim.push(function (B, t) {
      var st = getState();
      var seats = st.seats || [];
      var order = [4, 5, 6, 7, 0, 1, 2, 3];
      for (var oi = 0; oi < order.length; oi++) {
        var i = order[oi];
        var pos = LAYOUT.seats[i];
        if (!pos) continue;
        drawTable(B, pos);
        var seat = seats[i];
        if (!seat) continue;
        if (seat.dirty && !seat.guest) {
          var n = seat.cleaning > 0 ? 2 : 4;
          for (var k = 0; k < n; k++) {
            B.set(pos.x - 5 + k * 3, pos.y - 7, '#3a2a1c');
            B.set(pos.x - 4 + k * 3, pos.y - 6, '#2f2116');
          }
          B.set(pos.x + 2, pos.y - 8, '#3a2a1c');
        }
      }
    });

    // 6) 芥末研磨（右侧面板的像素芥末罐由 DOM 内小 canvas 单独跑，不在此处）
    return anim;
  }

  /* ========================================================
     PART 9 · 场景装配与调度
     ======================================================== */
  /** 标记为「环境动画」：prefers-reduced-motion 命中时跳过，状态闭包照常执行 */
  function ambient(fn) { fn.ambient = true; return fn; }

  function sceneOf(base, anim, phase, tint) {
    return { base: base, anim: anim || [], phase: phase || 0, tint: tint || null };
  }

  var fishingBase = null;
  var diningBase = null;

  function getFishingBase() {
    if (!fishingBase) fishingBase = buildFishingBase();
    return fishingBase;
  }
  function getDiningBase() {
    if (!diningBase) diningBase = buildDiningBase();
    return diningBase;
  }

  /** 钓点场景：base + 云 / 海面高光 / 浮标 / 事件层（§6.1） */
  function fishingScene(getState) {
    var base = getFishingBase();
    var anim = [];

    // 云 3–5 朵，横向漂移，出界回绕
    var clouds = [
      { x: 12, y: 8, s: 0.9, sp: 1.3 },
      { x: 74, y: 15, s: 1.3, sp: 0.9 },
      { x: 132, y: 5, s: 1.0, sp: 1.1 },
      { x: 178, y: 18, s: 0.8, sp: 1.5 },
    ];
    anim.push(ambient(function (B, t) {
      for (var i = 0; i < clouds.length; i++) {
        var c = clouds[i];
        var span = W + 40;
        var x = Math.round(((c.x + t * c.sp) % span + span) % span) - 20;
        var y = c.y;
        var w = Math.round(10 * c.s), h2 = Math.round(3 * c.s);
        B.oval(x, y, w, h2, '#dfe6dd', '#c3cec6');
        B.oval(x - 4, y + 1, Math.round(w * 0.6), Math.max(1, h2 - 1), '#e8eee6', '#cdd8cf');
      }
    }));

    // 海面高光点闪烁
    anim.push(ambient(function (B, t) {
      var f = Math.floor(t * 2.2);
      for (var y = LAYOUT.HORIZON + 2; y < 78; y += 2) {
        for (var x = (y * 7) % 5; x < W; x += 5) {
          var k = (x * 3 + y * 11 + f * 5) % 31;
          if (k < 2) B.set(x, y, '#7fb6c0');
          else if (k === 9) B.set(x, y, '#14434f');
        }
      }
    }));

    // 浮标 + 涟漪 + 事件层（水花 / 鱼影 / 「!」）
    anim.push(function (B, t) {
      var st = getState();
      var phase = st.phase || 'idle';
      if (phase !== 'idle' && phase !== 'waiting' && phase !== 'biting' && phase !== 'card') phase = 'idle';
      var bx = LAYOUT.water.bobberX;
      var by = LAYOUT.water.y;
      var frame = Math.floor(t * 2) % 2;

      var dip = 0, shake = 0;
      if (phase === 'biting') { dip = 2; shake = frame ? 1 : -1; }
      else if (phase === 'waiting') { dip = frame; }

      if (phase === 'idle' || phase === 'waiting' || phase === 'biting') {
        // 水线涟漪
        for (var r = 0; r < 2; r++) {
          var rr = 3 + r * 2 + (phase === 'waiting' ? (frame ? 1 : 0) : 0);
          B.set(bx - rr, by + 3, '#5d97a4');
          B.set(bx + rr, by + 3, '#5d97a4');
        }
        // 浮标：上白下红
        B.rect(bx - 1 + shake, by - 3 + dip, 2, 3, '#e8e4dc');
        B.rect(bx - 1 + shake, by + dip, 2, 3, '#c8384a');
        B.set(bx + shake, by - 4 + dip, '#e8e4dc');
      }

      if (phase === 'biting') {
        // 水花 3 帧：半径逐帧扩张，外加飞溅白点
        var sf = Math.floor(t * 12) % 3;
        var spread = [4, 6, 8][sf];
        for (var i2 = 0; i2 <= 10; i2++) {
          var ang = (i2 / 10) * Math.PI;
          var sxp = bx + Math.round(Math.cos(ang) * spread);
          var syp = by + 2 - Math.round(Math.sin(ang) * spread * 0.9);
          B.set(sxp, syp, '#dff2f6');
          B.set(sxp, syp + 1, '#8fd4d0');
        }
        for (var d2 = 0; d2 < 4; d2++) {
          B.set(bx - 4 + d2 * 3, by - 2 - (sf + d2) % 4, '#ffffff');
        }
        // 鱼影 2 帧，自左下方掠过
        var shf = Math.floor(t * 6) % 2;
        var shx = bx - 22 + shf * 14;
        for (var k2 = 0; k2 < 9; k2++) {
          var shh = Math.round(Math.sin(k2 / 8 * Math.PI) * 3);
          for (var q2 = -shh; q2 <= shh; q2++) B.set(shx + k2, by + 7 + q2, '#0b2a33');
        }
        // 「!」气泡
        B.rect(bx - 5, by - 20, 11, 13, '#2a1c12');
        B.rect(bx - 4, by - 19, 9, 11, '#f7f2e4');
        B.rect(bx - 1, by - 17, 3, 5, '#c8384a');
        B.rect(bx - 1, by - 11, 3, 2, '#c8384a');
        B.set(bx - 2, by - 6, '#f7f2e4');
        B.set(bx + 2, by - 6, '#f7f2e4');
      }

      if (phase === 'card') {
        // 命中：水花放大一档 + 鱼影上冲
        var lf = Math.floor(t * 10) % 2;
        var big = 11 + lf * 3;
        for (var j = 0; j <= 14; j++) {
          var a2 = (j / 14) * Math.PI;
          var cxp = bx + Math.round(Math.cos(a2) * big);
          var cyp = by + 1 - Math.round(Math.sin(a2) * big * 0.95);
          B.set(cxp, cyp, '#eafaff');
          B.set(cxp, cyp + 1, '#9fdde0');
        }
        // 鱼跃出水面（深色剪影 + 顶沿高光，保证在海水上看得见）
        var jy = by - 15 - lf * 2;
        for (var k3 = 0; k3 < 9; k3++) {
          var jh = Math.round(Math.sin(k3 / 8 * Math.PI) * 3);
          for (var q3 = -jh; q3 <= jh; q3++) B.set(bx - 5 + k3, jy + q3, q3 < 0 ? '#0a2831' : '#16525f');
        }
        for (var k4 = 0; k4 < 9; k4++) B.set(bx - 5 + k4, jy - Math.round(Math.sin(k4 / 8 * Math.PI) * 3) - 1, '#d8f2f6');
        for (var k5 = 0; k5 < 3; k5++) B.set(bx - 8, jy + k5 - 1, '#16525f');
      }
    });

    return sceneOf(base, anim, Math.random() * 6, { color: '#ffd9a0', alpha: 0.06 });
  }

  /** 店堂场景：base + 动画 + 暖色叠加（§7.1） */
  function diningScene(getState) {
    var base = getDiningBase();
    return sceneOf(base, diningAnim(null, getState), Math.random() * 6, { color: '#ffb060', alpha: 0.12 });
  }

  /* ---------- 推帧 ---------- */
  var frameData = null;
  var frameBuf = null;

  function ensureFrame() {
    if (!frameData) {
      frameData = new Uint8ClampedArray(W * H * 4);
      frameBuf = buffer(frameData, W, H);
    }
    return frameData;
  }

  function paint(canvas, scene, t) {
    if (!canvas || !scene) return false;
    ensureFrame();
    frameData.set(scene.base);
    for (var i = 0; i < scene.anim.length; i++) {
      var step = scene.anim[i];
      if (reduced && step.ambient) continue;          // 只冻结环境动效
      step(frameBuf, reduced ? 0 : t + (scene.phase || 0));
    }

    var ctx = canvas.getContext('2d');
    if (!ctx) return false;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    if (!canvas._pxImage) canvas._pxImage = ctx.createImageData(W, H);
    canvas._pxImage.data.set(frameData);
    ctx.putImageData(canvas._pxImage, 0, 0);

    if (scene.tint) {
      ctx.save();
      ctx.globalAlpha = scene.tint.alpha;
      ctx.fillStyle = scene.tint.color;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    return true;
  }

  /* ---------- 调度（§3.4） ---------- */
  var live = new Map();
  var timer = 0;
  var reduced = false;
  if (typeof matchMedia === 'function') {
    try { reduced = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { reduced = false; }
  }
  var io = (typeof IntersectionObserver === 'function')
    ? new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var v = live.get(e.target);
        if (v) v.visible = e.isIntersecting;
      });
    })
    : null;

  function now() {
    if (typeof performance !== 'undefined' && performance.now) return performance.now() / 1000;
    return Date.now() / 1000;
  }

  function safePaint(canvas, v, t) {
    try {
      paint(canvas, v.scene, t);
    } catch (e) {
      // 单个场景出错只废掉这一块，不能让整轮 tick 中断（否则会固定每 110ms 复现）
      v.fails = (v.fails || 0) + 1;
      if (v.fails === 1 && typeof console !== 'undefined') console.warn('[px] 推帧失败', e);
    }
  }

  function tick() {
    var t = now();
    var hidden = typeof document !== 'undefined' && document.hidden;
    live.forEach(function (v, canvas) {
      if (!canvas.isConnected) { live.delete(canvas); if (io) io.unobserve(canvas); return; }
      if (hidden) return;
      if (!v.visible) return;
      safePaint(canvas, v, reduced ? 0 : t);
    });
    if (!live.size && timer) { clearInterval(timer); timer = 0; }
  }

  function mount(canvas, scene) {
    if (!canvas) return;
    live.set(canvas, { scene: scene, visible: true });
    if (io) io.observe(canvas);
    safePaint(canvas, live.get(canvas), reduced ? 0 : now());
    // reduced-motion 也必须重绘：客人入座、员工落位、脏桌都是状态而不是动效
    if (!timer) timer = setInterval(tick, FPS_MS);
  }

  function unmount(canvas) {
    if (!canvas) return;
    live.delete(canvas);
    if (io) io.unobserve(canvas);
    if (!live.size && timer) { clearInterval(timer); timer = 0; }
  }

  function setScene(canvas, scene) {
    var v = live.get(canvas);
    if (v) v.scene = scene;
    else mount(canvas, scene);
  }

  function stats() {
    return { live: live.size, timer: !!timer, reduced: reduced };
  }

  /* ========================================================
     PART 10 · 自检
     ======================================================== */
  function validate(extFish) {
    var errs = [];

    if (FISH_PX.length !== 128) errs.push('鱼参数表应为 128 行，实际 ' + FISH_PX.length);

    var seen = new Set();
    FISH_PX.forEach(function (r) {
      if (seen.has(r[0])) errs.push('鱼参数 id 重复：' + r[0]);
      seen.add(r[0]);
      if (!TIER_PAL[parseInt(r[0].slice(1, r[0].indexOf('-')), 10)]) errs.push('未知品级：' + r[0]);
      if (r[2] < 8 || r[2] > 16) errs.push(r[0] + ' bodyLen 越界');
      if (r[3] < 2 || r[3] > 9) errs.push(r[0] + ' bodyH 越界');
      if (r[4] < 0.1 || r[4] > 0.45) errs.push(r[0] + ' headRatio 越界');
      if (r[5] < 0.2 || r[5] > 0.9) errs.push(r[0] + ' taper 越界');
      if (r[6] < 0 || r[6] > 3) errs.push(r[0] + ' finTop 越界');
      if (r[7] < 0 || r[7] > 3) errs.push(r[0] + ' finBottom 越界');
      if (['fork', 'round', 'skew', 'none'].indexOf(r[8]) < 0) errs.push(r[0] + ' tailType 非法');
      if (r[9] < 0.1 || r[9] > 0.4) errs.push(r[0] + ' eyePos 越界');
      if (['none', 'stripe', 'spot', 'band', 'speck', 'edge'].indexOf(r[10]) < 0) errs.push(r[0] + ' detail 非法');
    });

    if (extFish && extFish.length) {
      extFish.forEach(function (f) {
        if (!FISH_INDEX.has(f.id)) errs.push('缺少鱼参数：' + f.id + ' ' + f.name);
      });
      if (extFish.length !== FISH_PX.length) {
        errs.push('鱼表条数不一致：data.js ' + extFish.length + ' / pixel ' + FISH_PX.length);
      }
    }

    // 部件尺寸（口径 B：头 14×16 / 躯干 14×8 / 腿 14×6 / 帽 14×5 / 道具 6×6）
    var widths = { head: 14, body: 14, legs: 14, hat: 14, prop: 6 };
    var heights = { head: 16, body: 8, legs: 6, hat: 5, prop: 6 };
    Object.keys(PART_SETS).forEach(function (kind) {
      var set = PART_SETS[kind];
      Object.keys(set).forEach(function (name) {
        if (set[name].length !== heights[kind]) {
          errs.push('部件 ' + kind + '.' + name + ' 行数 ' + set[name].length + '，应为 ' + heights[kind]);
        }
        set[name].forEach(function (row, i) {
          if (row.length !== widths[kind]) {
            errs.push('部件 ' + kind + '.' + name + ' 第 ' + i + ' 行宽 ' + row.length + '，应为 ' + widths[kind]);
          }
        });
      });
    });

    if (PART_COUNT !== 21) errs.push('人形部件应为 21 个，实际 ' + PART_COUNT);

    return errs;
  }

  /* ========================================================
     导出
     ======================================================== */
  return {
    W: W, H: H, FISH_GRID: FISH_GRID, BAYER: BAYER, FPS_MS: FPS_MS,
    LAYOUT: LAYOUT,
    TIER_PAL: TIER_PAL, TIER_GLOW: TIER_GLOW,
    FISH_PX: FISH_PX,
    buffer: buffer, mix: mix, tone: tone, rgb: rgb,
    fishPixels: fishPixels, fishImage: fishImage, wasabiIcon: wasabiIcon,
    thumbCacheSize: thumbCacheSize, clearThumbCache: clearThumbCache,
    drawFish: drawFish, drawChar: drawChar,
    PX_HEAD: PX_HEAD, PX_BODY: PX_BODY, PX_LEGS: PX_LEGS, PX_HAT: PX_HAT, PX_PROP: PX_PROP,
    PART_COUNT: PART_COUNT,
    guestLook: guestLook, guestSpec: guestSpec, staffSpec: staffSpec,
    buildFishingBase: buildFishingBase, buildDiningBase: buildDiningBase,
    fishingScene: fishingScene, diningScene: diningScene,
    paint: paint, mount: mount, unmount: unmount, setScene: setScene, stats: stats,
    validate: validate,
  };
});
