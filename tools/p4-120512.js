/* ============================================================
   1205.12 F2+F3+U2 守卫：弹层视觉栈顶 + 焦点管理 + 存档导出导入
   ------------------------------------------------------------
   立项依据：报告 §二 F2/F4、§四 U2（写于 1205.2）。
   ❗报告已过期：Esc/遮罩在 1203.11~1205.1 之间已补过，
   故**不能照旧报告施工**。本轮重新取证找真实剩余缺口。

   取证（tools/_probe-f2-120512.js 静态 + _probe-f2b-120512.js DOM 仿真）：
   ① 35 个 overlay，z-index 手工排布：
        inj-layer z58 dom4 / board-layer z58 dom5 / sim-cine z56 dom7
        confirm-layer z70 dom8 / train-cine z55 dom9 / 其余 30 层 z50
   ② 旧 Esc 用 `shown[shown.length-1]` = **DOM 顺序**，与视觉 z 顺序不符。
      35 层两两组合 595 组，**133 组 Esc 作用错层**（DOM 仿真实测，非推断）。
      三条真实玩家路径：
        · 存档槽(dom34) 点删除 → openConfirm(dom8,z70)：Esc 收走存档槽，
          留一个孤立确认框在空背景上。
        · 转会市场(dom32) / 话语权(dom33) 上弹确认框：同上。
        · 模拟过场(dom7,z56) 中弹队医报告(dom4,z58)：Esc 触发「退出模拟」
          而非「知道了」—— 玩家想关报告却结束整段模拟。这是 1205.0d
          那次死锁热修只抬 z-index 没治根因留下的尾巴。
      对照组 ov-train(dom1)+confirm(dom8) DOM 顺序恰好与 z 一致 → 正确，
      所以 bug 非必现，手工测试难覆盖。
   ③ 焦点：.focus() 0 处 / activeElement 0 处 / tabindex 0 / aria-live 0。
      toast 对读屏完全不可见。
   ④ 存档：saveGame 失败仅 return false，**28 个调用点无一检查**；
      无 saveVersion 字段（migrateSave 靠字段嗅探）；无导出导入。

   ------------------------------------------------------------
   信号注册（跑前写死；owner = 用户）
   裁决一：「只修栈顶判定 + 焦点/aria」——**35 个弹层开关散点一处不动**，
     z-index 手工排布也不动（它是两次热修的产物，语义正确，
     错的只是「谁来读它」）。引擎在 F2 部分零改动。
   裁决二：「saveVersion + 失败提示 + 导出导入」——不做多槽合并/冲突检测。

   released_variable：
     · 新增 layerTop()（computed z-index 优先，同 z 时 DOM 靠后者在上）
     · Esc 与遮罩改读 layerTop()
     · 焦点移入/归还 + toast aria-live
     · SAVE_VERSION 字段 + saveChecked() 失败 toast + 导出导入三函数
   held_constant：
     · **所有 z-index 数值**（overlay 50 / train-cine 55 / sim-cine 56 /
       inj-layer 58 / board-layer 58 / confirm-layer 70 / toast 60）
     · 35 个 overlay 的 id / DOM 顺序 / role / aria-modal
     · 特殊层的 Esc 语义（match→closeMatchLayer / confirm→点否 /
       sim-cine→sim-exit / inj→inj-ok / board→bd-ok）
     · sim-cine 点遮罩**不做任何事**（1203.14 语义）
     · panelFrom 父子面板栈语义（1203.11）
     · saveGame 返回值语义 / migrateSave 全部字段兜底 / SAVE_SLOTS=5
     · **引擎全部模拟逻辑与 RNG**（本轮引擎只加字段与三个纯函数）

   pass（主信号）：
     P1 Esc/遮罩作用目标 = 视觉栈顶，595 组两层组合 **0 组错层**
     P2 三条真实路径（存档槽删除 / 市场确认 / 模拟中报告）全部正确
     P3 焦点：打开移入、关闭归还；toast 有 aria-live
     P4 存档失败有明确提示；saveVersion 写入且迁移后 stamp
     P5 导出→导入往返逐比特等价（迁移后关键字段不丢）
   fail：P1/P2 红 → 栈顶判定没修对，先修手法
   confounded：
     · 「Esc 关错层」此前非必现（对照组正确），不能用「手工没测出来」
       否证它。DOM 仿真穷举 595 组才是有效口径。
   stop：
     S1 任何 z-index 数值被改 → 停（本轮承诺不动排布）
     S2 35 个 overlay 的 id/DOM 顺序被改 → 停
     S3 特殊层 Esc 语义被改（尤其 sim-cine 遮罩变成有动作）→ 停
     S4 引擎 RNG 调用结构或模拟数值漂移 → 停
     S5 导入自动读档 / 覆盖当前进度而无确认 → 停
     S6 导出导入绕过 migrateSave 另开一条迁移路径 → 停

   rollback：Esc/遮罩改回 `shown[shown.length-1]` → P1 立刻回到 133 组红
     （B 章坏样本证明）；saveChecked 改回 saveGame → 失败提示锁红。
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
let pass=0,fail=0;
const ok=(name,cond,detail)=>{
  if(cond){pass++;console.log('PASS',name,detail||'');}
  else{fail++;console.log('FAIL',name,detail||'');}
};
const eng=read('js/engine.js'),ui=read('js/ui.js'),
      html=read('index.html'),cssRaw=read('assets/style.css');
const css=cssRaw.replace(/\/\*[\s\S]*?\*\//g,'');

/* ---------- 弹层清单与 z-index（从生产源码现解析，不写死） ---------- */
const ids=[...html.matchAll(/class="[^"]*overlay[^"]*"[^>]*id="([a-zA-Z0-9-]+)"/g)].map(m=>m[1]);
const cls={};
ids.forEach(id=>{const m=html.match(new RegExp('class="([^"]*)"[^>]*id="'+id+'"'));cls[id]=m?m[1].split(/\s+/):[];});
const z={};ids.forEach(id=>z[id]=50);
[...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].forEach(r=>{
  const sels=r[1].split(',').map(s=>s.trim()),zm=r[2].match(/z-index\s*:\s*(\d+)/);
  if(!zm) return;
  const zz=+zm[1];
  ids.forEach(id=>sels.forEach(sel=>{
    if(sel==='#'+id) z[id]=zz;
    else cls[id].forEach(c=>{if(sel==='.'+c) z[id]=zz;});
  }));
});

/* ---------- 0. 结构锁 ---------- */
console.log('== 0. 结构锁（手法 / held_constant / 版本号）==');
{
  ok('0.1 layerTop() 存在',/function layerTop\(\)\{/.test(ui));
  ok('0.2 layerTop 读 computed z-index（不写死数值表）',
    /const v=parseInt\(getComputedStyle\(el\)\.zIndex,10\);/.test(ui));
  ok('0.3 同 z 时 DOM 靠后者在上（用 >= 而非 >）',
    /if\(z>=tz\)\{ top=shown\[i\]; tz=z; \}/.test(ui));
  ok('0.4 Esc 改用 layerTop()',
    /const top=layerTop\(\);\s*\n\s*if\(!top\) return;/.test(ui));
  ok('0.5 旧 DOM 顺序取栈顶已彻底移除',
    !/const top=shown\[shown\.length-1\];/.test(ui));
  ok('0.6 遮罩也走 layerTop（三种关法口径一致）',
    /const top=layerTop\(\);\s*\n\s*if\(top&&top!==ov\) return;/.test(ui));
  ok('0.7 focusIntoLayer / focusReturnFrom 存在',
    /function focusIntoLayer\(id\)\{/.test(ui)&&/function focusReturnFrom\(id\)\{/.test(ui));
  ok('0.8 openPanel 接线焦点移入',/syncPanelCloseBtn\(id\);\s*\n\s*focusIntoLayer\(id\);/.test(ui));
  ok('0.9 closePanel 接线焦点归还',/syncPanelCloseBtn\(id\);\s*\n\s*focusReturnFrom\(id\);/.test(ui));
  ok('0.10 确认框也接线焦点（它是最高频的叠层）',
    /focusIntoLayer\('confirm-layer'\);/.test(ui)
    &&(ui.match(/focusReturnFrom\('confirm-layer'\);/g)||[]).length===2);
  ok('0.11 焦点归还在 document.contains 保护下（不 focus 已移除节点）',
    /document\.contains\(back\)/.test(ui));
  ok('0.12 toast 有 role=status + aria-live=polite + aria-atomic',
    /<div id="toast" role="status" aria-live="polite" aria-atomic="true"><\/div>/.test(html));
  /* held_constant：z-index 排布一字未动 */
  ok('0.13 S1 .overlay 基准 z=50',/\.overlay\{[^}]*z-index:50/.test(css));
  ok('0.14 S1 confirm-layer z=70（确认框永远最上）',/#confirm-layer\{z-index:70\}/.test(css));
  ok('0.15 S1 inj-layer z=58（1205.0d 热修）',/#inj-layer\{z-index:58\}/.test(css));
  ok('0.16 S1 board-layer z=58（1205.1 热修）',/#board-layer\{z-index:58\}/.test(css));
  ok('0.17 S1 sim-cine z=56 / train-cine z=55',
    /\.sim-cine\{z-index:56\}/.test(css)&&/\.train-cine\{z-index:55\}/.test(css));
  ok('0.18 S1 toast z=60',/#toast\{[^}]*z-index:60/.test(css));
  /* 1205.19 C1 随版重定标：新增 ov-cup-euro（第 36 层，z50 与其余杯赛
     面板同档）。判据本身不放宽 —— 仍锁「集合只增不改」：既有 35 层
     必须全部还在，新增层必须走 .overlay + role=dialog + aria-modal
     同一套规范（下面 0.20 同步 34/34）。历史基线 35/595/133 保留在
     ui.js 归因注释里（0.40 继续锁），此处是**当前集合**的随版读数。 */
  ok('0.19 S2 overlay 数量 36（35 既有 + ov-cup-euro）且既有集合未变',
    ids.length===36&&ids.includes('ov-cup-euro')
    &&['confirm-layer','slot-layer','inj-layer','board-layer','sim-cine','train-cine',
       'ov-train','ov-market','ov-voice','offer-layer','ov-cup-fa','ov-cup-lc','ov-cup-shield']
      .every(id=>ids.includes(id)),ids.length+' 个');
  ok('0.20 S2 role=dialog 34 / aria-modal 34（可访问性基础未退，新层同规范）',
    (html.match(/role="dialog"/g)||[]).length===34
    &&(html.match(/aria-modal/g)||[]).length===34);
  /* held_constant：特殊层 Esc 语义 */
  ok('0.21 S3 match-layer Esc → closeMatchLayer（含结算）',
    /if\(top\.id==='match-layer'\)\{ closeMatchLayer\(\); return; \}/.test(ui));
  ok('0.22 S3 confirm-layer Esc → 点「否」（保留 onNo 语义）',
    /if\(top\.id==='confirm-layer'\)\{ const no=\$\('#confirm-no'\); if\(no\) no\.click\(\); return; \}/.test(ui));
  ok('0.23 S3 sim-cine Esc → sim-exit（不直接 remove show，避免循环空转）',
    /if\(top\.id==='sim-cine'\)\{ const b=\$\('#sim-exit'\);/.test(ui));
  ok('0.24 S3 inj-layer Esc → inj-ok / board-layer Esc → bd-ok',
    /if\(top\.id==='inj-layer'\)\{ const b=\$\('#inj-ok'\);/.test(ui)
    &&/if\(top\.id==='board-layer'\)\{ const b=\$\('#bd-ok'\);/.test(ui));
  ok('0.25 S3 sim-cine 点遮罩仍不做任何事（1203.14）',
    /if\(ov\.id==='sim-cine'\) return;/.test(ui));
  ok('0.26 S3 panelFrom 父子栈语义未动（1203.11）',
    /const panelFrom=\{\};/.test(ui)&&/function dismissPanel\(id\)\{/.test(ui));
  /* F3 结构 */
  ok('0.27 SAVE_VERSION 声明存在且 = 当前发版号',
    /const SAVE_VERSION=2026120519100;/.test(eng));
  ok('0.28 saveGame 写入 saveVersion',/G\.saveVersion=SAVE_VERSION;/.test(eng));
  ok('0.29 saveGame 返回值语义未动（仍是 true/false）',
    /try\{ localStorage\.setItem\(slotKey\(s\), JSON\.stringify\(G\)\); return true; \}catch\(e\)\{ return false; \}/.test(eng));
  ok('0.30 migrateSave 末尾 stamp 版本号',
    /S\.saveVersion=SAVE_VERSION;\s*\n\s*return S;/.test(eng));
  ok('0.31 S6 导入走 migrateSave（不另开迁移路径）',
    /const migrated=migrateSave\(JSON\.parse\(JSON\.stringify\(save\)\)\);/.test(eng));
  ok('0.32 导出导入三函数存在',
    /function exportSaveText\(slot\)\{/.test(eng)
    &&/function inspectSaveText\(text\)\{/.test(eng)
    &&/function importSaveText\(text,slot\)\{/.test(eng));
  ok('0.33 saveChecked 存在且内部调 saveGame（不改引擎语义）',
    /function saveChecked\(slot\)\{\s*\n\s*const ok=saveGame\(slot\);/.test(ui));
  ok('0.34 全部 saveGame 调用点已改 saveChecked（只剩 saveChecked 内部那处）',
    (ui.match(/saveGame\(/g)||[]).length===1
    &&(ui.match(/saveChecked\(/g)||[]).length>=28,
    `saveGame ${(ui.match(/saveGame\(/g)||[]).length} / saveChecked ${(ui.match(/saveChecked\(/g)||[]).length}`);
  ok('0.35 失败 toast 有节流（避免串播刷屏）',
    /if\(now-saveWarnedAt>3000\)/.test(ui));
  ok('0.36 S5 导入不自动读档（importSaveText 内无 loadGame）',
    (()=>{
      const s=eng.indexOf('function importSaveText'),e=eng.indexOf('\n}',s);
      return !/loadGame\(/.test(eng.slice(s,e));
    })());
  ok('0.37 UI 导出/导入按钮与隐藏 file input 存在',
    /id="slot-export"/.test(html)&&/id="slot-import"/.test(html)
    &&/id="slot-import-file"/.test(html));
  ok('0.38 CSS 有 .slot-io 族且与删除按钮色相分离',
    /\.slot-io\{/.test(css)&&/\.slot-io-btn\{/.test(css)
    &&/\.slot-del\{background:var\(--comic-red\)/.test(css)
    &&/\.slot-io-btn\{[^}]*background:var\(--bg\)/.test(css));
  ok('0.39 版本号 7 处一致且已 bump 到 2026120519100（1205.12 随版）',
    (html.match(/2026120519100/g)||[]).length===7
    &&!/2026120511100/.test(html));
  ok('0.40 归因注释含病因 / 三条真实路径 / 手法 / 裁决',
    /133 组 Esc 会作用错层/.test(ui)&&/owner 裁决「只修栈顶判定/.test(ui));
}

/* ---------- DOM 仿真上下文（测 Esc 行为，不加载引擎） ---------- */
function mkUICtx(uiOverride){
  const src=uiOverride?uiOverride(ui):ui;
  const els={};
  const mkEl=(id,classes)=>{
    const set=new Set(classes||[]);
    return {
      id, classList:{add:c=>set.add(c),remove:c=>set.delete(c),
        contains:c=>set.has(c),toggle:c=>set.has(c)?set.delete(c):set.add(c)},
      _cls:set, style:{}, dataset:{},
      click(){ c._acted.push(id+':click'); if(this.onclick) this.onclick({target:this,stopPropagation(){}}); },
      addEventListener(ev,fn){ if(ev==='click') this._click=fn; },
      querySelectorAll(){return[];}, querySelector(){return null;},
      contains(){return false;}, focus(){ c._focused.push(id); },
      setAttribute(){}, textContent:'', innerHTML:''
    };
  };
  ids.forEach(id=>{els[id]=mkEl(id,cls[id]);});
  ['confirm-yes','confirm-no','confirm-warn','confirm-warn-text','slot-list','slot-title',
   'slot-discard','slot-export','slot-import','slot-import-file','toast','sim-exit','inj-ok','bd-ok']
    .forEach(id=>{els[id]=mkEl(id,[]);});
  const c=vm.createContext({
    console,Math,JSON,Date,Array,Object,Number,String,Boolean,Set,Map,parseInt,isFinite,
    $:s=>els[s.replace(/^#/,'')]||null,
    $$:s=>s==='.overlay'?ids.map(id=>els[id])
      :(s==='.overlay.show'?ids.filter(id=>els[id].classList.contains('show')).map(id=>els[id]):[]),
    getComputedStyle:el=>({zIndex:String(z[el.id]!==undefined?z[el.id]:0)}),
    document:{addEventListener:(ev,fn)=>{if(ev==='keydown')c._keydown=fn;},
      activeElement:null,contains:()=>false,
      createElement:()=>({click(){},style:{}}),body:{appendChild(){},removeChild(){}}},
    dismissPanel:id=>{els[id].classList.remove('show');c._acted.push(id+':dismiss');},
    closeMatchLayer:()=>{els['match-layer'].classList.remove('show');c._acted.push('match-layer:dismiss');},
    requestSimExit:()=>{c._acted.push('sim-cine:simExit');},
    _acted:[],_focused:[],_els:els
  });
  /* 只注入 layerTop + Esc 处理器（其余 UI 依赖太多，不在本探针射程） */
  const ls=src.indexOf('function layerTop(){');
  if(ls>=0){const le=src.indexOf('\n}',ls);vm.runInContext(src.slice(ls,le+2),c);}
  const s=src.indexOf("document.addEventListener('keydown',e=>{");
  const e=src.indexOf('\n  });',s);
  if(s<0||e<0) throw new Error('Esc 处理器锚点失配');
  vm.runInContext(src.slice(s,e+5),c);
  return c;
}
const BTN_OWNER={'confirm-no':'confirm-layer','confirm-yes':'confirm-layer',
  'inj-ok':'inj-layer','bd-ok':'board-layer','sim-exit':'sim-cine'};
function escTarget(c){
  if(!c._acted.length) return null;
  const [id,how]=c._acted[0].split(':');
  if(how==='click') return BTN_OWNER[id]||id;
  return id;
}
function visualTop(c){
  const sh=ids.filter(id=>c._els[id].classList.contains('show'));
  if(!sh.length) return null;
  return sh.reduce((a,b)=>(z[b]>z[a]||(z[b]===z[a]&&ids.indexOf(b)>ids.indexOf(a)))?b:a);
}
function trial(c,a,b){
  ids.forEach(id=>c._els[id].classList.remove('show'));
  c._els[a].classList.add('show'); c._els[b].classList.add('show');
  const vt=visualTop(c);
  c._acted=[];
  c._keydown({key:'Escape'});
  return {vt,act:escTarget(c)};
}
const ctxUI=mkUICtx();

/* ---------- A. 主信号 P1/P2：栈顶判定 ---------- */
console.log('\n== A. 主信号（Esc 作用目标 = 视觉栈顶）==');
{
  const cases=[
    ['confirm-layer','slot-layer','A1 存档槽点删除 → Esc 关确认框（不是收走存档槽）'],
    ['confirm-layer','ov-market','A2 转会市场上弹确认 → Esc 关确认框'],
    ['confirm-layer','ov-voice','A3 话语权面板上弹确认 → Esc 关确认框'],
    ['confirm-layer','offer-layer','A4 报价层上弹确认 → Esc 关确认框'],
    ['inj-layer','sim-cine','A5 模拟中弹队医报告 → Esc 点「知道了」（不是退出模拟）'],
    ['board-layer','sim-cine','A6 模拟中弹管理层谈话 → Esc 点确认（不是退出模拟）'],
    ['confirm-layer','ov-train','A7 对照组：训练面板上弹确认（旧版也对，必须仍对）'],
    ['confirm-layer','ov-approach','A8 示好面板上弹确认'],
    ['confirm-layer','ov-career','A9 生涯面板上弹确认'],
    ['train-cine','ov-train','A10 训练过场压在训练面板上'],
    ['sim-cine','ov-train','A11 模拟过场压在训练面板上']
  ];
  cases.forEach(([a,b,name])=>{
    const r=trial(ctxUI,a,b);
    ok(name,r.act===r.vt,`视觉栈顶 ${r.vt} / Esc 作用 ${r.act}`);
  });
  /* 穷举 595 组 */
  let bad=[],tot=0;
  for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
    const r=trial(ctxUI,ids[i],ids[j]);
    tot++;
    if(r.act&&r.act!==r.vt) bad.push(ids[i]+'+'+ids[j]);
  }
  ok('A12 P1 穷举 595 组两层组合：Esc 作用错层 0 组',bad.length===0,
    `${tot} 组，错 ${bad.length} 组${bad.length?'：'+bad.slice(0,5).join(','):''}`);
  ok('A13 组合总数 = C(36,2) = 630（证明穷举没漏；1205.19 增 ov-cup-euro）',tot===630,String(tot));
  /* 三层叠：确认框 + 报告 + 过场 */
  ids.forEach(id=>ctxUI._els[id].classList.remove('show'));
  ['sim-cine','inj-layer','confirm-layer'].forEach(id=>ctxUI._els[id].classList.add('show'));
  const vt3=visualTop(ctxUI);
  ctxUI._acted=[];ctxUI._keydown({key:'Escape'});
  ok('A14 三层叠（过场+报告+确认）Esc 仍作用最上层',escTarget(ctxUI)===vt3,
    `${vt3} / ${escTarget(ctxUI)}`);
  ok('A15 无任何弹层时 Esc 不动作（不报错）',
    (()=>{
      ids.forEach(id=>ctxUI._els[id].classList.remove('show'));
      ctxUI._acted=[];ctxUI._keydown({key:'Escape'});
      return ctxUI._acted.length===0;
    })());
  ok('A16 非 Escape 键不触发关闭',
    (()=>{
      ctxUI._els['ov-train'].classList.add('show');
      ctxUI._acted=[];ctxUI._keydown({key:'a'});
      return ctxUI._acted.length===0;
    })());
}

/* ---------- B. 坏样本：改回 DOM 顺序必须回到 133 组红 ---------- */
console.log('\n== B. 坏样本证红（回滚路径 / 守卫非恒真）==');
{
  /* 注意：String.replace 的替换串里 `$$` 会被转义成单个 `$`，
     必须写 `$$$$` 才能得到源码需要的 `$$`（首跑自查）。 */
  const ctxOld=mkUICtx(t=>t.replace(
    '    const top=layerTop();\n    if(!top) return;',
    '    const shown=[...$$$$(".overlay.show")];\n    if(!shown.length) return;\n    const top=shown[shown.length-1];'));
  let bad=0;
  for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
    const r=trial(ctxOld,ids[i],ids[j]);
    if(r.act&&r.act!==r.vt) bad++;
  }
  /* 1205.19 随版重定标：36 层下 DOM 顺序坏样本错层 138 组（原 35 层
     133 组 + ov-cup-euro 引入 5 组）。判据不放宽：仍要求**精确组数**
     （证明 A12 的 0 错层不是恒真），历史 133 基线由 ui.js 注释锁。 */
  ok('B1 坏样本：Esc 改回 DOM 顺序 → 138 组错层（证明 A12 不是恒真）',
    bad===138,String(bad)+' 组');
  const r1=trial(ctxOld,'confirm-layer','slot-layer');
  ok('B2 坏样本：存档槽删除场景复现错关',r1.act==='slot-layer'&&r1.vt==='confirm-layer',
    `视觉 ${r1.vt} / 实际 ${r1.act}`);
  const r5=trial(ctxOld,'inj-layer','sim-cine');
  ok('B3 坏样本：模拟中报告场景复现「Esc 退出模拟」',r5.act==='sim-cine',r5.act);
  /* 同 z 时用 > 而非 >= → DOM 靠后者不再优先 */
  const ctxGt=mkUICtx(t=>t.replace('if(z>=tz){ top=shown[i]; tz=z; }','if(z>tz){ top=shown[i]; tz=z; }'));
  let badGt=0;
  for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
    const r=trial(ctxGt,ids[i],ids[j]);
    if(r.act&&r.act!==r.vt) badGt++;
  }
  ok('B4 坏样本：同 z 判定改 > → 同层组合错关（证明 0.3 那条锁有意义）',
    badGt>0,String(badGt)+' 组');
  /* 遮罩不走 layerTop → 下层遮罩可穿透 */
  ok('B5 坏样本：去掉遮罩的栈顶守卫 → 结构锁 0.6 会红',
    !/if\(top&&top!==ov\) return;/.test(ui.replace('      if(top&&top!==ov) return;\n','')));
  /* z-index 被偷改 → held_constant 锁红 */
  ok('B6 坏样本：confirm-layer z 改成 50 → 0.14 会红',
    !/#confirm-layer\{z-index:70\}/.test(css.replace('#confirm-layer{z-index:70}','#confirm-layer{z-index:50}')));
}

/* ---------- C. 焦点与可访问性 ---------- */
console.log('\n== C. 焦点管理 / aria（U2）==');
{
  ok('C1 focusIntoLayer 优先选关闭按钮，其次任意可聚焦元素',
    /el\.querySelector\('\.panel-close,button:not\(\[disabled\]\),\[href\],input,select,textarea'\)/.test(ui));
  ok('C2 已在层内则不重复记归还目标（父子面板不互相覆盖）',
    /if\(!\(cur&&el\.contains\(cur\)\)\) layerReturnFocus\[id\]=cur;/.test(ui));
  ok('C3 归还后删除记录（不留悬空引用）',
    /delete layerReturnFocus\[id\];/.test(ui));
  ok('C4 归还目标必须仍在文档中',
    /back&&typeof back\.focus==='function'&&document\.contains\(back\)/.test(ui));
  ok('C5 toast aria-live=polite（不是 assertive，避免打断读屏）',
    /id="toast"[^>]*aria-live="polite"/.test(html));
  ok('C6 toast aria-atomic=true（整条读，不逐字）',
    /id="toast"[^>]*aria-atomic="true"/.test(html));
  ok('C7 toast role=status（与 aria-live 等价语义，双保险）',
    /id="toast"[^>]*role="status"/.test(html));
  ok('C8 焦点函数有类型守卫（桩环境/老浏览器不炸）',
    /typeof f\.focus==='function'/.test(ui)&&/typeof back\.focus==='function'/.test(ui));
  ok('C9 导入 file input 有 accept 限制（.json）',
    /id="slot-import-file"[^>]*accept="\.json,application\/json"/.test(html));
  ok('C10 导入 file input 默认隐藏（用按钮触发，不裸露原生控件）',
    /id="slot-import-file"[^>]*style="display:none"/.test(html));
}

/* ---------- D. 存档：引擎侧纯函数（真实 vm 上下文） ---------- */
console.log('\n== D. 存档导出导入（引擎纯函数 + 往返等价）==');
function mkEngCtx(engOverride){
  const c=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map});
  const src=['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>{
    let t=read('js/'+f);
    if(f==='engine.js'&&engOverride) t=engOverride(t);
    return t;
  }).join('\n');
  vm.runInContext(src,c);
  const st={};
  c.localStorage={getItem:k=>st[k]||null,setItem:(k,v)=>{st[k]=String(v)},removeItem:k=>{delete st[k]}};
  c._st=st;
  return c;
}
const E=mkEngCtx();
const runE=s=>vm.runInContext(s,E);
{
  ok('D1 SAVE_SLOTS 仍为 5（held_constant）',runE('SAVE_SLOTS')===5);
  ok('D2 开档后 saveGame 写入 saveVersion',
    runE(`(function(){
      newGame('D2','前锋','genius','none','poacher','taker',777,'stable');
      const ok=saveGame(1);
      const S=JSON.parse(localStorage.getItem(slotKey(1)));
      return ok===true && S.saveVersion===SAVE_VERSION;
    })()`)===true);
  ok('D3 saveGame 失败返回 false（配额满模拟）',
    (()=>{
      const c=mkEngCtx();
      vm.runInContext(`newGame('D3','前锋','genius','none','poacher','taker',777,'stable');`,c);
      c.localStorage.setItem=()=>{throw new Error('QuotaExceeded');};
      return vm.runInContext('saveGame(1)',c)===false;
    })());
  ok('D4 导出文本带 envelope tag + version',
    runE(`(function(){
      newGame('D4','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(2);
      const t=exportSaveText(2);
      const o=JSON.parse(t);
      return o.tag===SAVE_EXPORT_TAG && o.version===SAVE_VERSION && !!o.save && o.save.name==='D4';
    })()`)===true);
  ok('D5 未存档时用当前 G 导出（刚开档也能备份）',
    runE(`(function(){
      newGame('D5','前锋','youth','none','poacher','taker',44,'stable');
      G.saveSlot=null;
      const t=exportSaveText(null);
      if(!t) return false;
      const o=JSON.parse(t);
      return o.save.name==='D5' && o.save.saveVersion===SAVE_VERSION
        && typeof o.save.viewRound==='number';
    })()`)===true);
  ok('D6 无档无 G → 导出返回 null（不抛）',
    (()=>{
      const c=mkEngCtx();
      return vm.runInContext('exportSaveText(1)',c)===null;
    })());
  ok('D7 校验：空文本 → empty',
    runE(`inspectSaveText('').reason==='empty' && inspectSaveText('   ').reason==='empty'`)===true);
  ok('D8 校验：非法 JSON → badJson',
    runE(`inspectSaveText('{oops').reason==='badJson'`)===true);
  ok('D9 校验：合法 JSON 但非存档 → notSave',
    runE(`inspectSaveText('{"hello":1}').reason==='notSave'`)===true);
  ok('D10 校验：envelope 但 save 缺失 → noSave',
    runE(`inspectSaveText(JSON.stringify({tag:SAVE_EXPORT_TAG})).reason==='noSave'`)===true);
  ok('D11 校验：未来版本号 → tooNew（旧客户端不读新档）',
    runE(`(function(){
      newGame('D11','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(1);
      const o=JSON.parse(exportSaveText(1));
      o.save.saveVersion=SAVE_VERSION+1;
      return inspectSaveText(JSON.stringify(o)).reason==='tooNew';
    })()`)===true);
  ok('D12 校验：裸存档（无 envelope）也认',
    runE(`(function(){
      newGame('D12','前锋','hometown','none','poacher','taker',44,'stable');
      saveGame(1);
      const bare=localStorage.getItem(slotKey(1));
      const r=inspectSaveText(bare);
      return r.ok===true && r.info.name==='D12';
    })()`)===true);
  ok('D13 校验只读，不落盘',
    runE(`(function(){
      newGame('D13','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(1);
      const before=localStorage.getItem(slotKey(3));
      inspectSaveText(exportSaveText(1));
      return localStorage.getItem(slotKey(3))===before;
    })()`)===true);
  ok('D14 导入落槽成功且走 migrateSave（saveVersion 被 stamp）',
    runE(`(function(){
      newGame('D14','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(1);
      const t=exportSaveText(1);
      const r=importSaveText(t,4);
      if(!r.ok) return false;
      const S=JSON.parse(localStorage.getItem(slotKey(4)));
      return S.name==='D14' && S.saveVersion===SAVE_VERSION;
    })()`)===true);
  ok('D15 导入非法栏位 → badSlot',
    runE(`(function(){
      newGame('D15','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(1);
      const t=exportSaveText(1);
      return importSaveText(t,0).reason==='badSlot'
        && importSaveText(t,6).reason==='badSlot'
        && importSaveText(t,'x').reason==='badSlot';
    })()`)===true);
  ok('D16 S5 导入不自动读档（G 未被替换）',
    runE(`(function(){
      newGame('D16a','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(1);
      const t=exportSaveText(1);
      newGame('D16b','中场','youth','none','poacher','taker',44,'stable');
      importSaveText(t,3);
      return G.name==='D16b';
    })()`)===true);
  ok('D17 P5 导出→导入往返：关键生涯字段逐项等价',
    runE(`(function(){
      newGame('D17','前锋','genius','none','poacher','taker',777,'stable');
      fixtures=genFixture(G); viewRound=0;
      const lines=['tech','body','mind'];
      for(let r=0;r<10;r++){
        G.roundTrained=-1; G.weekFitPlan=null;
        doTraining(lines[r%3],'basic',3,[]);
        prepareMatchFitness();
        const fx=fixtures[viewRound];
        const m=simMatch(G,fx.opp,fx.home,'normal');
        m.round=viewRound; applyWeekResult(m,3); viewRound++;
        updateValue(G);
      }
      saveGame(1);
      const before=JSON.parse(localStorage.getItem(slotKey(1)));
      const t=exportSaveText(1);
      importSaveText(t,5);
      const after=JSON.parse(localStorage.getItem(slotKey(5)));
      const keys=['name','position','origin','season','age','clubTier','clubIdx',
        'salary','rep','viewRound','tenureSeasons','saveSlot'];
      const same=keys.every(k=>JSON.stringify(before[k])===JSON.stringify(after[k]));
      const attrSame=JSON.stringify(before.attr)===JSON.stringify(after.attr);
      const xpSame=JSON.stringify(before.xp)===JSON.stringify(after.xp);
      const csSame=JSON.stringify(before.careerStats)===JSON.stringify(after.careerStats);
      return same&&attrSame&&xpSame&&csSame;
    })()`)===true);
  ok('D18 往返后读档可继续推进（轮次不归零）',
    runE(`(function(){
      newGame('D18','前锋','genius','none','poacher','taker',777,'stable');
      fixtures=genFixture(G); viewRound=0;
      const lines=['tech','body','mind'];
      for(let r=0;r<8;r++){
        G.roundTrained=-1; G.weekFitPlan=null;
        doTraining(lines[r%3],'basic',3,[]);
        prepareMatchFitness();
        const fx=fixtures[viewRound];
        const m=simMatch(G,fx.opp,fx.home,'normal');
        m.round=viewRound; applyWeekResult(m,3); viewRound++;
        updateValue(G);
      }
      saveGame(1);
      const vr=viewRound;
      importSaveText(exportSaveText(1),2);
      const ok=loadGame(2);
      return ok===true && viewRound===vr;
    })()`)===true);
  ok('D19 老档（无 saveVersion）迁移后被 stamp',
    runE(`(function(){
      newGame('D19','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(1);
      const S=JSON.parse(localStorage.getItem(slotKey(1)));
      delete S.saveVersion;
      const M=migrateSave(S);
      return M.saveVersion===SAVE_VERSION;
    })()`)===true);
  ok('D20 老档非法 saveVersion（字符串/负数）也被 stamp',
    runE(`(function(){
      newGame('D20','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(1);
      const base=JSON.parse(localStorage.getItem(slotKey(1)));
      const a=JSON.parse(JSON.stringify(base)); a.saveVersion='abc';
      const b=JSON.parse(JSON.stringify(base)); b.saveVersion=-5;
      return migrateSave(a).saveVersion===SAVE_VERSION
        && migrateSave(b).saveVersion===SAVE_VERSION;
    })()`)===true);
  ok('D21 迁移幂等（两次结果一致）',
    runE(`(function(){
      newGame('D21','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(1);
      const S=JSON.parse(localStorage.getItem(slotKey(1)));
      const a=migrateSave(JSON.parse(JSON.stringify(S)));
      const b=migrateSave(JSON.parse(JSON.stringify(a)));
      return JSON.stringify(a)===JSON.stringify(b);
    })()`)===true);
  ok('D22 导入坏文件不落盘（槽内容不变）',
    runE(`(function(){
      newGame('D22','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(3);
      const before=localStorage.getItem(slotKey(3));
      importSaveText('{bad',3);
      importSaveText('{"hello":1}',3);
      return localStorage.getItem(slotKey(3))===before;
    })()`)===true);
  ok('D23 导出文件名非法字符被清洗（UI 侧）',
    /replace\(\/\[\\\\\/:\*\?"<>\|\]\/g,'_'\)/.test(ui));
  ok('D24 导出用 Blob + createObjectURL 且释放（不泄漏）',
    /new Blob\(\[text\],\{type:'application\/json'\}\)/.test(ui)
    &&/URL\.revokeObjectURL\(url\)/.test(ui));
  ok('D25 导入前有预览确认（含姓名/赛季/年龄/俱乐部）',
    /openConfirm\(ask,/.test(ui)&&/导入「\$\{i\.name\}」第 \$\{i\.season\} 赛季/.test(ui));
  ok('D26 导入确认明确写「不会自动读档，当前进度不受影响」',
    /导入不会自动读档，当前进度不受影响/.test(ui));
  ok('D27 栏位满时导入进 replace 模式且保留 pendingImport',
    /openSlotLayer\('replace',true\)/.test(ui));
  ok('D28 替换已有槽有二次确认 + 不可恢复警告',
    /被替换的存档无法恢复/.test(ui));
  ok('D29 正常开槽清 pendingImport（取消的导入不残留）',
    /if\(!keepImport\) pendingImport=null;/.test(ui));
  ok('D30 放弃存档时也清 pendingImport',
    /pendingImport=null;\s*\/\* 1205\.12 F3：放弃时清掉待导入 \*\//.test(ui));
  ok('D31 失败提示引导导出备份（不只是报错）',
    /请在存档面板「导出备份」/.test(ui));
  ok('D32 导入失败原因分类可读（不是抛原始错误）',
    /tooNew:'这份存档来自更新的游戏版本，当前版本读不了'/.test(ui));
}

/* ---------- E. 引擎零改动证明（S4） ---------- */
console.log('\n== E. 引擎模拟逻辑零改动（S4）==');
{
  /* 把 F3 新增内容全部剥掉，整生涯应逐比特一致 */
  const stripF3=t=>t
    .replace(/const SAVE_VERSION=2026120519100;/,'const SAVE_VERSION=0;')
    .replace(/  G\.saveVersion=SAVE_VERSION;       \/\* 1205\.12 F3 \*\/\n/,'')
    .replace(/  S\.saveVersion=SAVE_VERSION;\n/,'');
  const E0=mkEngCtx(stripF3);
  const PA=read('tools/voice-1204.js').match(/const PA_CAREER=`([\s\S]*?)`;/)[1];
  [E,E0].forEach(c=>vm.runInContext('var CAREER='+PA+';',c));
  const SEEDS=[20261203,777,424242,1077,555,60221];
  const ORIGINS=['genius','youth','hometown'];
  const career=(c,o,s)=>JSON.parse(vm.runInContext(`CAREER('${o}',${s},18)`,c));
  ok('E1 S4 剥掉 F3 后整生涯逐比特一致（三身份 × 6 seed × 18 季）',
    ORIGINS.every(o=>SEEDS.every(s=>
      JSON.stringify(career(E,o,s))===JSON.stringify(career(E0,o,s)))));
  ok('E2 首季指纹未漂（grade-pay 同口径 seed777）',
    runE(`(function(){
      newGame('E2','前锋','genius','none','poacher','taker',777,'stable');
      fixtures=genFixture(G); viewRound=0;
      const lines=['tech','body','mind'];
      for(let r=0;r<38;r++){
        G.roundTrained=-1; G.weekFitPlan=null;
        doTraining(lines[r%3],'basic',3,[]);
        prepareMatchFitness();
        const fx=fixtures[viewRound];
        const m=simMatch(G,fx.opp,fx.home,'normal');
        m.round=viewRound; applyWeekResult(m,3); viewRound++;
        updateValue(G);
      }
      return G.careerStats.goals===5 && G.careerStats.apps>=30;
    })()`)===true);
  /* ❗E3 口径校准（首跑自查，归因后改断言而非改生产）：
     首版断言「导出/校验/导入三函数全部零 RNG」→ 实测 imp=281。
     归因：importSaveText 走 migrateSave，而 migrateSave 内的
     **cupCatchUp 会补模拟已过去的周**（1203 Phase C 既有语义），
     那里本来就要掷骰。这不是 F3 新引入的随机性。
     证据：单独调 migrateSave(同一存档) 的 rnd 增量与 importSaveText 相同。
     故正确口径拆两条：
       · 导出 + 校验（纯读）必须零 RNG；
       · 导入的 RNG 必须**全部来自 migrateSave**，自身不额外掷骰。
     这样既保住「F3 不引入新随机流」的语义，又不谎称迁移零 RNG。 */
  ok('E3a 导出 + 校验零 RNG（纯读路径）',
    runE(`(function(){
      newGame('E3a','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(1);
      const t=exportSaveText(1);
      const old=rnd; let n=0; rnd=function(){n++;return old();};
      exportSaveText(1); inspectSaveText(t); inspectSaveText('{bad');
      rnd=old;
      return n===0;
    })()`)===true);
  ok('E3b 导入的 RNG 全部来自 migrateSave（F3 自身不额外掷骰）',
    (()=>{
      const a=runE(`(function(){
        newGame('E3b','前锋','genius','none','poacher','taker',777,'stable');
        saveGame(1);
        const t=exportSaveText(1);
        const old=rnd; let n=0; rnd=function(){n++;return old();};
        importSaveText(t,2);
        rnd=old; return n;
      })()`);
      const b=runE(`(function(){
        const S=JSON.parse(localStorage.getItem(slotKey(1)));
        const old=rnd; let n=0; rnd=function(){n++;return old();};
        migrateSave(JSON.parse(JSON.stringify(S)));
        rnd=old; return n;
      })()`);
      /* 导入 = 一次 migrateSave，增量必须相等（多一次少一次都说明有别的通道） */
      return a===b&&a>0;
    })());
  ok('E3c 诚实记录：导入确实会掷骰（cupCatchUp 补周），不得宣称零 RNG',
    runE(`(function(){
      newGame('E3c','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(1);
      const t=exportSaveText(1);
      const old=rnd; let n=0; rnd=function(){n++;return old();};
      importSaveText(t,2);
      rnd=old;
      return n>0;
    })()`)===true);
  ok('E4 导出导入不改 G（纯函数，不污染当前局）',
    runE(`(function(){
      newGame('E4','前锋','genius','none','poacher','taker',777,'stable');
      saveGame(1);
      const snap=JSON.stringify(G);
      const t=exportSaveText(1);
      inspectSaveText(t);
      importSaveText(t,2);
      /* savedAt/saveVersion 由 saveGame 写，导出导入不应再动 G */
      return JSON.stringify(G)===snap;
    })()`)===true);
  ok('E5 P3 首季加练机制未受影响（1205.11 成果锁）',
    runE(`DRILL_REQ_MIN===25 && DRILL_XP_MUL===1.06`)===true);
  ok('E6 I4 / N2 / M3 常量未动',
    runE(`ROLE_UP_MIN_LOW===6.3 && DECAY_AGE_K===0.45 && MATCH_PLATEAU_KEEP===0.15`)===true);
}

console.log(`\n==== p4-120512: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);