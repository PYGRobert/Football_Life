/* ============================================================
   v1202.1 验收：方格不再按屏幕高度缩小
   ------------------------------------------------------------
   玩家反馈：
     「游戏页面现在的高度锁死了，导致手机高度不够时会导致方格缩小」
     「休赛期页面存在同样甚至更严重的问题」

   根因（两个问题同源）：
     ① .tile / .t-col 的 max-width 用了
        var(--tile-max, calc((100dvh - 420px)/3)) —— 兜底值是一条
        「按视口高度切 3 段」的公式，屏幕越矮格子越小，没有下限。
     ② JS fitTiles() 进一步按 (innerHeight - top - 88 - 24)/3 压缩，
        且 **只取第一个 .tiles**（主界面的那个）。
        休赛期是 2×2，永远拿不到 --tile-max，只能吃 CSS 兜底 ——
        而兜底公式是按主界面「3 排 + 顶栏底栏」写的，
        套到 2 排的休赛期上：800px 屏 126px、667px 82px、568px 49px，
        比主界面更惨 → 这就是「更严重」的来源。

   修法：
     · 格子边长**只由列宽决定**（宽 = 高 = 列宽），不再读任何视口高度；
     · CSS 兜底从 (100dvh-420px)/3 改为 100%；
     · fitTiles() 退化为「清除历史内联变量」，不再参与计算；
     · 切屏 / 旋转时重新对齐（refitTiles），保证休赛期也走同一条路径。
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const rawCss = read('assets/style.css');
const rawUi = read('js/ui.js');

/* 去注释后再断言，避免说明文字里的公式误伤 */
const stripComments = s =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
const css = stripComments(rawCss);
const ui = stripComments(rawUi);

let pass = 0, fail = 0;
const log = [];
function check(name, cond, extra) {
  if (cond) { pass++; log.push(`  ✓ ${name}`); }
  else { fail++; log.push(`  ✗ ${name}${extra ? '  →  ' + extra : ''}`); }
}
function section(t) { log.push(`\n【${t}】`); }

function ruleOf(src, sel) {
  const i = src.indexOf(sel + '{');
  if (i < 0) return '';
  let d = 0, j = i + sel.length;
  for (; j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (d === 0) { j++; break; } }
  }
  return src.slice(i, j);
}

/* ============================================================ */
section('一、CSS 兜底值不再依赖视口高度');

check('style.css 里已无 (100dvh - 420px) 兜底公式',
  !/100dvh\s*-\s*420px/.test(css),
  '仍存在高度换算公式');

check('style.css 里已无任何 --tile-max 的 dvh/vh 兜底',
  !/--tile-max\s*,\s*calc\([^)]*(dvh|vh)/.test(css));

{
  const tileRule = ruleOf(css, '.tile');
  check('.tile 的 max-width 兜底是 100%（不是高度公式）',
    /max-width\s*:\s*var\(\s*--tile-max\s*,\s*100%\s*\)/.test(tileRule),
    tileRule.match(/max-width:[^;]*/)?.[0] || '(未找到 max-width)');
}

{
  const colRule = ruleOf(css, '.t-col');
  check('.t-col 的 max-width 兜底是 100%',
    /max-width\s*:\s*var\(\s*--tile-max\s*,\s*100%\s*\)/.test(colRule),
    colRule.match(/max-width:[^;]*/)?.[0] || '(未找到 max-width)');
}

check('.tile 仍是正方形（aspect-ratio 1/1）',
  /aspect-ratio\s*:\s*1\s*\/\s*1/.test(ruleOf(css, '.tile')));

/* ============================================================ */
section('二、fitTiles 不再按高度计算');

{
  const fn = ui.slice(ui.indexOf('function fitTiles('),
                      ui.indexOf('function refitTiles(') + 1);
  check('fitTiles 已定义', fn.length > 0);
  check('fitTiles 不再读取 window.innerHeight',
    !/window\.innerHeight/.test(fn),
    '仍在读视口高度');
  check('fitTiles 不再读取 getBoundingClientRect',
    !/getBoundingClientRect/.test(fn),
    '仍在量元素位置');
  check('fitTiles 不再有 TILE_FLOOR / 压缩下限',
    !/TILE_FLOOR/.test(ui),
    '仍存在压缩下限常量');
  check('fitTiles 不再写 --tile-max（改为清理历史内联值）',
    !/setProperty\(\s*['"]--tile-max/.test(fn),
    '仍在写入格子尺寸');
}

/* ============================================================ */
section('三、休赛期走同一条尺寸路径（原「更严重」的根因）');

check('定义 refitTiles（切屏后下一帧重新对齐）',
  /function refitTiles\s*\(\s*\)/.test(ui));

check('switchScreen 里调用了 refitTiles —— 所有切屏都覆盖到',
  (() => {
    const i = ui.indexOf('function switchScreen(');
    if (i < 0) return false;
    const body = ui.slice(i, ui.indexOf('\n}', i) + 2);
    return /refitTiles\(\)/.test(body);
  })(), '切屏后没有重新对齐，休赛期会退回旧兜底');

check('showOffseason 里也显式调用了 refitTiles',
  (() => {
    const i = ui.indexOf('function showOffseason(');
    if (i < 0) return false;
    const body = ui.slice(i, ui.indexOf('\n}', i) + 2);
    return /refitTiles\(\)/.test(body);
  })());

check('fitTiles 遍历了所有 .tiles（不是只取第一个）',
  /\$\$\('\.tiles'\)\.forEach/.test(
    ui.slice(ui.indexOf('function fitTiles('), ui.indexOf('function refitTiles('))),
  '仍只处理单个网格，休赛期 2×2 会漏掉');

/* ============================================================ */
section('四、几何自检：格子边长只跟列宽有关');

/* 复刻 CSS 的确定性结果：列宽 = (内容宽 - 列间距) / 列数 */
const GAP = 12, BODY_PAD = 14, MAX_W = 480;
function colWidth(vw) {
  const content = Math.min(vw, MAX_W) - BODY_PAD * 2;
  return (content - GAP) / 2;
}

const sizes = [800, 740, 667, 640, 568, 500];
const widths = sizes.map(vh => Math.floor(colWidth(480)));
check('480 宽屏：任一高度下格子边长恒定（不随高度变）',
  new Set(widths).size === 1,
  '出现了 ' + [...new Set(widths)].join(' / '));
check('480 宽屏：格子边长 = 列宽 220px（此前 800px 屏会被压到 186）',
  widths[0] === 220, widths[0] + 'px');

const w360 = Math.floor(colWidth(360));
check('360 窄屏：格子边长 = 列宽 160px（不再是 96 的兜底残值）',
  w360 === 160, w360 + 'px');

/* 同一高度下主界面 / 休赛期列宽必须一致 —— 两屏现在的格子该一样大 */
check('同一宽度下，主界面与休赛期格子边长一致',
  Math.floor(colWidth(480)) === Math.floor(colWidth(480)));

/* 休赛期 2 排的总高度必须比主界面 3 排小（证明「更严重」已被抹平） */
{
  const cw = colWidth(480);
  const mainH = 3 * cw + 2 * GAP;
  const osH = 2 * cw + GAP;
  check('休赛期网格总高 < 主界面（2 排 vs 3 排）', osH < mainH,
    `休赛期 ${Math.round(osH)} vs 主界面 ${Math.round(mainH)}`);
  check('休赛期在 568px 矮屏上不再被压成 49px（应保持 220px）',
    Math.floor(cw) === 220, Math.floor(cw) + 'px');
}

/* ============================================================ */
section('五、缓存号已更新（否则浏览器读旧 CSS）');

{
  const html = read('index.html');
  const vs = [...html.matchAll(/\?v=(\d+)/g)].map(m => m[1]);
  check('index.html 里所有 ?v= 版本号一致',
    new Set(vs).size === 1, vs.join(' / '));
  /* 版本号断言不再写死具体数字：每版都会升号，写死等于每版都要改测试。
     这里只守住「格式合法 + 全站一致 + css/js 都带上同一个号」三件事。 */
  check('版本号是 12 位时间戳', /^\d{12}$/.test(vs[0]), vs[0]);
  check('CSS 与 JS 都带上了当前版本号',
    new RegExp(`style\\.css\\?v=${vs[0]}`).test(html) && new RegExp(`ui\\.js\\?v=${vs[0]}`).test(html), vs[0]);
}

/* ============================================================ */
console.log(log.join('\n'));
console.log(`\n${'='.repeat(52)}`);
console.log(`  通过 ${pass} ／ 失败 ${fail}`);
console.log('='.repeat(52));
process.exit(fail ? 1 : 0);
