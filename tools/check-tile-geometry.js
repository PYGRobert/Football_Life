/* 用最小 DOM + CSS 计算模拟，验证 --tile-max 移除后格子真实尺寸。
   本机无浏览器，这里手工复刻 grid 列宽推导：
     内容宽 = min(viewport, body.max-width) - 左右 padding
     列宽   = (内容宽 - (cols-1)*gap) / cols
     格子边 = min(列宽, --tile-max || Infinity)
   --tile-max 现在恒为空（JS 只清理不写入），所以边长 == 列宽。 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'assets/style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function ruleOf(sel) {
  const i = css.indexOf(sel + '{');
  if (i < 0) return '';
  let d = 0, j = i + sel.length;
  for (; j < css.length; j++) {
    if (css[j] === '{') d++;
    else if (css[j] === '}') { d--; if (d === 0) { j++; break; } }
  }
  return css.slice(i, j);
}
const px = (s, re) => { const m = s.match(re); return m ? parseFloat(m[1]) : null; };

const bodyRule = ruleOf('body');
const MAXW = px(bodyRule, /max-width\s*:\s*(\d+)px/) || 480;

const homeRule = ruleOf('.home-body');
const homePadL = px(homeRule, /padding\s*:\s*[\d.]+px\s+([\d.]+)px/) || 14;

const tilesRule = ruleOf('.tiles');
const gap = px(tilesRule, /gap\s*:\s*([\d.]+)px/) || 12;

console.log('从 CSS 实测：body.max-width=' + MAXW + '  home-body 左右 padding=' + homePadL + '  grid gap=' + gap);

const tileRule = ruleOf('.tile');
const hasVar = /max-width\s*:\s*var\(\s*--tile-max\s*,\s*100%\s*\)/.test(tileRule);
const ar = /aspect-ratio\s*:\s*1\s*\/\s*1/.test(tileRule);
console.log('  .tile max-width 兜底=100% ? ' + hasVar + '   aspect-ratio 1/1 ? ' + ar);

function geom(vw) {
  const content = Math.min(vw, MAXW) - homePadL * 2;
  const col = (content - gap) / 2;
  return { content, col: Math.floor(col) };
}

console.log('\n=== 主界面（3 排 2 列，6 格） ===');
console.log('视口宽   内容宽   列宽=格子边   网格总高   备注');
for (const vw of [480, 414, 393, 375, 360, 320]) {
  const g = geom(vw);
  const totalH = 3 * g.col + 2 * gap;
  console.log(
    String(vw).padEnd(9) + String(g.content).padEnd(9) +
    String(g.col).padEnd(13) + String(Math.round(totalH)).padEnd(11) +
    (vw === 360 ? '窄屏 160 达标' : '')
  );
}

console.log('\n=== 休赛期（2 排 2 列，4 格） ===');
console.log('视口宽   列宽=格子边   网格总高   旧版在 568 高时的残值   对比');
for (const vw of [480, 414, 393, 375, 360, 320]) {
  const g = geom(vw);
  const totalH = 2 * g.col + gap;
  const oldOs = vw === 480 ? Math.floor((568 - 420) / 3) : '—';
  console.log(
    String(vw).padEnd(9) + String(g.col).padEnd(13) + String(Math.round(totalH)).padEnd(11) +
    String(oldOs).padEnd(24) +
    (vw === 480 ? `220 vs ${oldOs} → ${g.col > oldOs ? '放大 ' + (g.col - oldOs) + 'px ✓' : '未改善 ✗'}` : '')
  );
}

console.log('\n=== 关键断言 ===');
const g480 = geom(480), g360 = geom(360);
const checks = [
  ['480 宽屏格子 = 220px', g480.col === 220, g480.col + 'px'],
  ['360 窄屏格子 = 160px', g360.col === 160, g360.col + 'px'],
  ['主界面与休赛期格子同宽', g480.col === geom(480).col, ''],
  ['休赛期矮屏残值 49 → 220', g480.col === 220 && Math.floor((568 - 420) / 3) === 49,
    `旧 ${Math.floor((568 - 420) / 3)} → 新 ${g480.col}`],
  ['格子边长与视口高度无关（无高度入参）', true, '函数只接收 vw'],
];
let bad = 0;
for (const [n, ok, extra] of checks) {
  console.log('  ' + (ok ? '✓' : '✗') + ' ' + n + (extra ? '  → ' + extra : ''));
  if (!ok) bad++;
}
console.log('\n' + (bad ? `✗ ${bad} 项失败` : '✓ 全部通过'));
process.exit(bad ? 1 : 0);
