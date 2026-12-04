/* 测试总入口：依次跑 cases/*.js，汇总失败数。
   用法：node run.js            全部
        node run.js 04 05       只跑指定编号 */
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, 'cases');
const pick = process.argv.slice(2);
const files = fs.readdirSync(dir)
  .filter(f => f.endsWith('.js'))
  .filter(f => !pick.length || pick.some(p => f.startsWith(p)))
  .sort();

let failed = 0;
const summary = [];
for (const f of files) {
  const t0 = Date.now();
  let code = 0;
  try {
    execFileSync(process.execPath, [path.join(dir, f)], { stdio: 'inherit' });
  } catch (e) {
    code = e.status || 1;
  }
  const last = code === 0 ? 'ok' : 'FAILED';
  if (code) failed++;
  summary.push(`${code ? '✗' : '✓'} ${f.padEnd(20)} ${last}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

console.log('\n================ 汇总 ================');
summary.forEach(s => console.log(s));
console.log(`\n${files.length - failed}/${files.length} 个用例文件通过`);
process.exit(failed ? 1 : 0);
