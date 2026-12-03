#!/usr/bin/env node
/* 1203.15 三项细节修正的回归锁：
   A. 评级章可读性 —— .rv-grade / .rv-hero-grade 必须显式 text-shadow:none，
      否则继承 .gr-* 的黄字影（白字 + 黄阴影糊成一团，用户实测反馈）。
      五档章底色白字对比度 ≥4.5、两两 ΔE ≥25。
   B. 全游戏零 emoji —— 游戏交付文件（index.html / js / assets）里不允许
      出现真 emoji（图形区 + 变体选择符 + ZWJ + 国旗）。
      ★▲▼↑↓→✓✗ 属排版符号（星级/涨跌/战术箭头），白名单放行。
   C. 主底栏布局 —— DOM 顺序 模拟赛季 / 继续 / 生涯；继续 flex 更大居中，
      两侧等宽；320~480px 五档屏宽文案放得下。
   每套件独立子进程运行（本文件末尾 process.exit）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'assets/style.css'), 'utf8');
const ui = fs.readFileSync(path.join(ROOT, 'js/ui.js'), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '   ' + extra : '')); }
}

/* ---------- A. 评级章 ---------- */
console.log('\n-- A. 评级章可读性 --');
const rvGrade = css.match(/\.rv-grade\{[^}]+\}/);
const rvHero = css.match(/\.rv-hero-grade\{[^}]+\}/);
ok('.rv-grade 规则存在', !!rvGrade);
ok('.rv-hero-grade 规则存在', !!rvHero);
ok('.rv-grade 显式 text-shadow:none（切断 .gr-* 黄字影继承）',
  !!rvGrade && /text-shadow:none/.test(rvGrade[0]));
ok('.rv-hero-grade 显式 text-shadow:none',
  !!rvHero && /text-shadow:none/.test(rvHero[0]));
/* 章的 className 是 'rv-grade gr-a' 这种双类拼接 —— 继承路径必须还在，
   否则 text-shadow:none 就没有意义（防止有人顺手把 gr-* 从 JS 里删了） */
ok('JS 仍用 rv-grade + gr-* 双类拼接', /className='rv-grade '\+grade\.cls/.test(ui));
ok('JS 仍用 rv-hero-grade + gr-* 双类拼接', /className='rv-hero-grade '\+grade\.cls/.test(ui));
ok('.gr-a 裸字档仍带黄字影（成绩单那套不动）',
  /\.gr-a\{color:var\(--grass-d\);text-shadow:3px 3px 0 var\(--sun\)\}/.test(css));

/* 对比度 / ΔE 工具（与 offseason-review 套件同口径） */
function rgb(h) { h = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
function lum(h) {
  const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const [r, g, b] = rgb(h); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function cr(a, b) { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); }
function lab(h) {
  let [r, g, b] = rgb(h).map(v => { v /= 255; return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92; });
  let x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
  let y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  let z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  [x, y, z] = [f(x), f(y), f(z)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function dE(a, b) { const [p, q] = [lab(a), lab(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }

const GRADES = {};
['s', 'a', 'b', 'c', 'd'].forEach(g => {
  GRADES[g] = (css.match(new RegExp('\\.rv-grade\\.gr-' + g + '[^{]*\\{background:(#[0-9a-f]{6})')) || [])[1];
});
ok('五档章底色都能读到', Object.values(GRADES).every(Boolean), JSON.stringify(GRADES));
Object.keys(GRADES).forEach(g => {
  if (!GRADES[g]) return;
  ok(`章 ${g.toUpperCase()} 档白字对比度 ≥4.5`, cr(GRADES[g], '#ffffff') >= 4.5,
    cr(GRADES[g], '#ffffff').toFixed(2) + ':1');
});
const gk = Object.keys(GRADES);
let gMin = 999;
for (let i = 0; i < gk.length; i++) for (let j = i + 1; j < gk.length; j++) {
  if (!GRADES[gk[i]] || !GRADES[gk[j]]) continue;
  gMin = Math.min(gMin, dE(GRADES[gk[i]], GRADES[gk[j]]));
}
ok('五档章底色两两 ΔE ≥25', gMin >= 25, '最小 ' + gMin.toFixed(1));

/* ---------- B. 全游戏零 emoji ---------- */
console.log('\n-- B. 全游戏零 emoji --');
/* 真 emoji 区段；★(2605)☆▲▼△↑↓→←↔✓✗·× 是排版符号，白名单放行 */
const EMO = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;
const ALLOW = /[★☆▲▼△↑↓→←↔✓✗·×]/;
const hits = [];
function scanFile(p) {
  fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => {
    const m = l.match(EMO);
    if (m && m.some(c => !ALLOW.test(c))) hits.push(p + ':' + (i + 1) + ' [' + m.filter(c => !ALLOW.test(c)).join('') + ']');
  });
}
['index.html'].forEach(f => scanFile(path.join(ROOT, f)));
['js', 'assets'].forEach(d => {
  fs.readdirSync(path.join(ROOT, d)).forEach(f => {
    if (/\.(js|css)$/.test(f)) scanFile(path.join(ROOT, d, f));
  });
});
ok('游戏交付文件零真 emoji', hits.length === 0, hits.join(' ; ').slice(0, 200));
/* 六处原 🏆 位置的替代文案必须还在（防止误删整句） */
ok('模拟杯赛行仍是「夺冠」', /if\(champion\) resTxt=`夺冠/.test(ui));
ok('成绩单杯赛战绩仍是「冠军」', /x\.won\?'冠军':x\.reached/.test(ui));
ok('赛事中心夺冠 note 仍在', /note='奖杯已经进陈列室了。'/.test(ui));
ok('杯赛结论条仍是「冠军」', /c\.won\?'冠军':/.test(ui));
ok('杯赛结算 toast 仍是「夺冠！」', /msgs\.push\(`\$\{r\.pend\?r\.pend\.roundName:''\}夺冠！`\)/.test(ui));
ok('转播结论仍是「冠军！」', /txt:`\$\{m\.cupName\}冠军！`/.test(ui));
/* 排版符号保留：星级 / 涨跌 / 战术箭头是信息载体，不是 emoji */
ok('starsText 仍用 ★（排版符号）', /\+'★'/.test(fs.readFileSync(path.join(ROOT, 'js/engine.js'), 'utf8')));
ok('growthCell 仍用 ▲▼', /dTxt='▲ '/.test(ui) && /dTxt='▼ '/.test(ui));

/* ---------- C. 主底栏布局 ---------- */
console.log('\n-- C. 主底栏：继续居中 --');
const bar = html.match(/<div id="bottombar">[\s\S]*?<\/div>/);
ok('#bottombar 存在', !!bar);
const ids = bar ? (bar[0].match(/<button id="([^"]+)"/g) || []).map(s => s.slice(12, -1)) : [];
ok('DOM 顺序 = 模拟赛季 / 继续 / 生涯',
  JSON.stringify(ids) === JSON.stringify(['btn-sim-season', 'btn-continue', 'btn-career']),
  ids.join(' → '));
ok('继续 flex:1.5（比两侧宽）', /#bottombar #btn-continue\{flex:1\.5;/.test(css));
ok('两侧按钮 flex:1 等宽', /#bottombar \.btn\{flex:1;margin:0;width:auto\}/.test(css));
ok('生涯不再固定 34%（旧布局已移除）', !/#btn-career\{flex:0 0 34%/.test(css));
ok('继续仍是红底白字主按钮', /#bottombar #btn-continue\{flex:1\.5;background:var\(--comic-red\);color:#fff/.test(css));
/* 几何居中：flex 1:1.5:1 + 等 gap → 中间按钮的几何中心 = 容器中心 */
const avail = 1; /* 归一化 */
const side = avail / 3.5, mid = avail * 1.5 / 3.5;
const midCenter = side + mid / 2;
ok('继续几何中心 = 底栏中点（±0.001）', Math.abs(midCenter - 0.5) < 0.001, midCenter.toFixed(4));
/* 宽度预算：容器 padding 14×2、gap 10×2；≤420px 按钮 padding 6px、≤360px 4px */
[[480, 14, 0], [420, 13, 6], [390, 13, 6], [360, 12, 4], [320, 12, 4]].forEach(([w, fsz, px]) => {
  const a = w - 28 - 20;
  const s = a / 3.5, m = a * 1.5 / 3.5;
  const needSide = 4 * fsz + 2 * px + 5;          /* 「模拟赛季」4 字 + padding + 边框 */
  const needMid = 2 * 17 + 4 + 2 * px + 5;        /* 「继续」17px + letter-spacing 2×2 */
  ok(`${w}px 屏三按钮文案放得下`, s >= needSide && m >= needMid,
    `侧 ${s.toFixed(0)}/${needSide} 中 ${m.toFixed(0)}/${needMid}`);
});
/* 窄屏字号覆盖仍在（420/360 两档） */
ok('420px 档按钮字号收窄仍在', /#bottombar \.btn\{font-size:13px;padding:10px 6px\}/.test(css));
ok('360px 档按钮字号收窄仍在', /#bottombar \.btn\{font-size:12px;padding:9px 4px\}/.test(css));
/* 「赛季收官」4 字动态文案在中间按钮也放得下（17px×4 + spacing 8 + 边框） */
ok('「赛季收官」4 字在 320px 中位放得下', (320 - 28 - 20) * 1.5 / 3.5 >= 4 * 17 + 8 + 8 + 5);

console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);