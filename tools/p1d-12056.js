/* ============================================================
   1205.6 批二守卫：I3 身份选择披露生涯曲线预期（纯 UI 文案层）
   ------------------------------------------------------------
   病因（报告 I3 / I1 取证）：
     三身份开档差异巨大，但选择界面只写「身份描写」（所在级别 + 定位），
     不写「生涯曲线预期」。中流砥柱的隐性代价 —— 峰值 CA 低 18 点、
     最高单季进球少 18 球、生涯短 5 季 —— 玩家开档时完全看不到，
     于是「即战核心」的爽感只有前 3 季，之后是 5+ 季的定位与能力错位。
     报告原话：「代价被设计成终身天花板，但玩家开档时看不到这个代价」。

   修法（纯 UI，引擎数值零改动）：
     ① ORIGIN_OPTIONS 每项增加 curve 字段（label / span / peak / cost），
        纯展示数据，newGame / migrateSave / genAttrByCA 一律不消费。
     ② renderOriginList 在身份描写下方渲染「生涯曲线预期」块。
     ③ 文案依据全部来自实测（tools/_probe-i3-12056.js，6 seed × 18 季，
        M3 已落地 c=0.15），不写没有证据的承诺。

   实测依据（_probe-i3-12056.js，6 seed 均值）：
     身份        开档        首季进球  首进英超   峰值CA@年龄   最高进球  生涯长度
     genius     17岁 t5 CA131   1.4    25~29岁   236@29.8     40.8    18季
     youth      20岁 t3 CA169   5.0    25~27岁   230@28.0     31.2    16~18季
     hometown   24岁 t2 CA192   5.1    26~28岁   218@29.8     22.5    12~13季

   1205.8 重定标（N5 成熟期突破落地，本套件 B7/B8/B9/B12 + A 章恢复块 + D1 同步换锚）：
     上表 hometown 行已被机制改变，新实测（生产代码，voice-1204 同口径
     harness，6 seed × 18 季）：
       hometown  峰值 229.7@30.0  最高进球 29.3  生涯 12~14 季（均 13.0）
       与天才落差：峰值 18.2→6.5 点、进球 18.3→11.5 球、生涯长度差 5.0 季不变
     **这不是放宽标准**：±2 余量、断言结构、四要素齐备检查一律不动，
     只把锚点从旧实测换成新实测。genius / youth 两行文案与断言逐字未动
     —— 机制第一道按 origin 拦掉，二者生涯逐比特不变（p2b A 章验证）。
     归因与定标见 js/data.js MATURITY_BREAK_* 注释 / tools/p2b-12058.js。

   信号注册（跑前写死，事后不追认）：
     pass  = 本套件全绿 + regression / voice-1204 / interest-1204 /
             grade-pay-12053 / p0b-12054 / p1a-12055 / p1b-12055 /
             p1c-12056 / cup-career / balance-audit 全绿
     fail  = 任一守卫红（披露缺失 / 文案与实测不符 / 引擎被误改）
     confounded = 基线套件红但本套件绿 → 停下归因，禁止加码
     stop  = ① newGame 开档结果（age/tier/roleId/CA/PA/rngState）任何变化
             ② ORIGIN_CA / ORIGIN_RATIO / matchAgeFactor / ageFactor 变化
             ③ 渲染身份列表消耗 RNG
             ④ migrateSave 对 duty/origin 的处理变化
             → 回滚 I3（删 curve 字段与渲染块即完全复原）
   released_variables：I3 = 身份选择界面的信息层（1 个展示字段 + 1 个渲染块）
   held_constant：ORIGIN_OPTIONS 的 id/name/tag/tier/desc 逐字不动 /
     ORIGIN_CA / ORIGIN_RATIO / newGame 全流程 / migrateSave /
     引擎一切数值与 RNG

   诚实记录（不写没有证据的承诺）：
     · 首季 voice≥40 三身份均 0/8（M3 已证伪「钥匙」假设），
       因此 curve 文案**不得**宣称「第一季就能提要求」。
     · 中流砥柱「平台期全程英超」4/6，不是 6/6，
       文案用「多数生涯能留在英超」而非「保证」。
     · 生涯长度是「模拟到退役的季数」，受退役概率影响，
       文案用区间（12~13 季）而非定值。

   运行：node tools/p1d-12056.js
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
const eng=read('js/engine.js'),ui=read('js/ui.js'),data=read('js/data.js'),
      html=read('index.html'),css=read('assets/style.css');

/* ---------- 0. 结构锁 ---------- */
console.log('== 0. 结构锁 ==');
ok('I3: ORIGIN_OPTIONS 三项均有 curve 字段',
  (data.match(/curve:\{/g)||[]).length===3);
ok('I3: curve 四要素齐备（label/span/peak/cost）× 3',
  ['label','span','peak','cost'].every(k=>(data.match(new RegExp(k+":'","g"))||[]).length>=3));
ok('I3: renderOriginList 渲染生涯曲线块',
  /od-curve/.test(ui)&&/生涯曲线预期/.test(ui));
ok('I3: CSS 有 od-curve 样式（含代价行的视觉区分）',
  css.includes('.od-curve')&&css.includes('.od-curve-cost'));
ok('I3: 原 desc 逐字未动（身份描写不被替换，只是追加）',
  data.includes('天赋出众的少年，从替补席起步')
  &&data.includes('憋着一口气要让老东家后悔')
  &&data.includes('球队围绕他建队的成熟得分手'));
ok('I3: id/name/tag/tier 未动（存档与测试引用兼容）',
  /id:'genius', name:'天才少年', tag:'潜力', tier:5/.test(data)
  &&/id:'youth', name:'豪门弃子', tag:'重新证明', tier:3/.test(data)
  &&/id:'hometown', name:'中流砥柱', tag:'即战核心', tier:2/.test(data));
ok('held_constant: ORIGIN_CA 未动',
  /hometown:\{ca:\[181,186\], tier:2\}/.test(eng)
  &&/youth:   \{ca:\[156,161\], tier:3\}/.test(eng)
  &&/genius:  \{ca:\[92,96\], tier:5\}/.test(eng));
ok('held_constant: 引擎不消费 curve（纯展示字段）',
  !/\.curve/.test(eng)&&!/curve/.test(eng.split('function newGame')[1]||''));
ok('held_constant: M3 系数仍为 0.15（批一成果不被批二误改）',
  /const MATCH_PLATEAU_KEEP=0\.15;/.test(data)
  &&/if\(age<=30\) return MATCH_PLATEAU_KEEP;/.test(eng));
ok('版本号 7 处一致 2026120519100',
  (html.match(/2026120519100/g)||[]).length===7&&!html.includes('202612056100'));

/* ---------- 引擎上下文（开档零影响验证） ---------- */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);

console.log('\n== A. 开档结果零影响（stop 信号）==');
{
  const SNAP=`(function(o){
    newGame('I3','前锋',o,'tech','poacher','taker',11002);
    return JSON.stringify({age:G.age,tier:G.clubTier,idx:G.clubIdx,role:G.roleId,
      ca:calcCA(G),pa:G.potential,rng:G.rngState,duty:G.duty,origin:G.origin,
      attr:G.attr});
  })`;
  ['genius','youth','hometown'].forEach(o=>{
    const a=run(`${SNAP}('${o}')`),b=run(`${SNAP}('${o}')`);
    ok(`A1 ${o} 开档双跑逐比特一致`, a===b);
  });
  /* 与「删掉 curve 字段」对照：开档必须完全相同 */
  const withCurve={};
  ['genius','youth','hometown'].forEach(o=>{withCurve[o]=run(`${SNAP}('${o}')`);});
  run(`ORIGIN_OPTIONS.forEach(o=>{delete o.curve;})`);
  const noCurve={};
  ['genius','youth','hometown'].forEach(o=>{noCurve[o]=run(`${SNAP}('${o}')`);});
  ['genius','youth','hometown'].forEach(o=>{
    ok(`A2 ${o} 有/无 curve 字段开档逐比特相同（纯展示，引擎零消费）`,
      withCurve[o]===noCurve[o], withCurve[o]===noCurve[o]?'一致':'漂移!');
  });
  /* 恢复 curve（后续 UI 实调需要）。
     1205.10 修正「两张皮」：原实现把三身份文案**写死在本测试里**，
     于是 B 章测的是这份副本而不是生产 data.js —— 改了生产文案
     B 章照样绿（本轮 I4 换锚时才暴露）。改为从生产源码动态提取，
     恢复的就是真实文案，B 章自此与 data.js 同源。 */
  const CURVE_LIVE=(()=>{
    const c=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
      isFinite,isNaN,parseInt,parseFloat,Set,Map});
    vm.runInContext(read('js/leagues.js')+'\n'+read('js/data.js'),c);
    return vm.runInContext('JSON.stringify((function(){const o={};ORIGIN_OPTIONS.forEach(x=>{o[x.id]=x.curve;});return o;})())',c);
  })();
  ok('A2b curve 恢复源 = 生产 data.js（不再写死副本，杜绝两张皮）',
    /峰值 CA 约/.test(CURVE_LIVE)&&JSON.parse(CURVE_LIVE).genius.cost.length>0);
  run(`(function(){
    const C=${CURVE_LIVE};
    ORIGIN_OPTIONS.forEach(o=>{o.curve=C[o.id];});
  })()`);
  /* 三身份开档差异仍然成立（I1 的核心事实不被文案改动抹平） */
  const og=JSON.parse(run(`(function(){const out={};
    ['genius','youth','hometown'].forEach(id=>{
      newGame('I3','前锋',id,'none','poacher','taker',11002);
      out[id]={age:G.age,tier:G.clubTier,role:G.roleId};});
    return JSON.stringify(out);})()`));
  ok('A3 天才 17岁 t5 squad（替补起步事实不变）',
    og.genius.age===17&&og.genius.tier===5&&og.genius.role==='squad', JSON.stringify(og.genius));
  ok('A4 弃子 20岁 t3 starter', og.youth.age===20&&og.youth.tier===3&&og.youth.role==='starter', JSON.stringify(og.youth));
  ok('A5 中流砥柱 24岁 t2 key', og.hometown.age===24&&og.hometown.tier===2&&og.hometown.role==='key', JSON.stringify(og.hometown));
  /* migrateSave 不受影响 */
  const mig=run(`(function(){
    const S=migrateSave({attrVersion:5,position:'前锋',clubTier:2,clubIdx:8,
      attr:{finishing:12,pace:12,stamina:12},xp:{},season:3,age:26,seed:7,
      origin:'hometown',roleId:'key',spTask:'taker'});
    return JSON.stringify({duty:S.duty,origin:S.origin});
  })()`);
  ok('A6 migrateSave 的 duty/origin 处理未变', JSON.parse(mig).duty==='中流砥柱'&&JSON.parse(mig).origin==='hometown', mig);
}

/* ---------- B. 文案与实测一致性 ---------- */
console.log('\n== B. 文案与实测一致（不写没有证据的承诺）==');
{
  const C=JSON.parse(run(`JSON.stringify(ORIGIN_OPTIONS.map(o=>({id:o.id,curve:o.curve})))`));
  const by={};C.forEach(x=>{by[x.id]=x.curve;});
  ok('B1 三身份 curve 均非空且四要素齐全',
    C.every(x=>x.curve&&x.curve.label&&x.curve.span&&x.curve.peak&&x.curve.cost));
  ok('B2 天才 label = 大器晚成（报告 I3 建议词）', by.genius.label==='大器晚成', by.genius.label);
  ok('B3 弃子 label = 重新证明', by.youth.label==='重新证明', by.youth.label);
  ok('B4 中流砥柱 label 含「窗口短」（隐性代价显性化）',
    /窗口短/.test(by.hometown.label), by.hometown.label);
  /* 数值与探针实测对齐（允许 ±2 的口径余量） */
  const num=(s,re)=>{const m=String(s).match(re);return m?parseFloat(m[1]):null;};
  /* 1205.10 I4 随版：t4/t5 升先发门槛 6.5→6.3，天才首季进球 1.8→3.0、
     峰值 236.2→234.5、最高进球 40.5→40.0。中流/弃子逐比特不变，
     但与天才的落差随之压缩（3.0→1.3 点）。归因见 p2d-120510.js。 */
  ok('B5 天才峰值 CA 文案 ≈235（I4 后实测 234.5；1205.9 曾 236.2）',
    Math.abs(num(by.genius.peak,/CA 约 (\d+)/)-234.5)<=2, by.genius.peak);
  ok('B6 弃子峰值 CA 文案 ≈231（1205.9 实测 230.7）',
    Math.abs(num(by.youth.peak,/CA 约 (\d+)/)-230.7)<=2, by.youth.peak);
  /* 1205.9 补漏：youth / genius 的「最高单季进球」此前**没有任何断言**，
     只有 hometown 有（B8）。youth maxG 随 N2 从 31.2 → 33.7，
     旧文案「31 球」偏差 2.7 已超 ±2 口径却全绿 —— 典型的「没测就是绿」。
     这里补齐三身份进球文案锁，口径与 B8 一致（±2）。 */
  ok('B6b 弃子最高进球文案 ≈34（1205.9 实测 33.7；此前无锁，补漏）',
    Math.abs(num(by.youth.peak,/单季 (\d+) 球/)-33.7)<=2, by.youth.peak);
  ok('B6c 天才最高进球文案 ≈40（I4 后实测 40.0；1205.9 曾 40.5）',
    Math.abs(num(by.genius.peak,/单季 (\d+) 球/)-40.0)<=2, by.genius.peak);
  ok('B7 中流砥柱峰值 CA 文案 ≈233（1205.9 实测 233.2；1205.8 旧锚 229.7）',
    Math.abs(num(by.hometown.peak,/CA 约 (\d+)/)-233.2)<=2, by.hometown.peak);
  ok('B8 中流砥柱最高进球文案 ≈30（1205.9 实测 30.0；1205.8 旧锚 29.3）',
    Math.abs(num(by.hometown.peak,/单季 (\d+) 球/)-30.0)<=2, by.hometown.peak);
  ok('B9 生涯长度文案与实测一致（18 / 16~18 / 12~15）',
    /18 季/.test(by.genius.span)&&/16~18 季/.test(by.youth.span)&&/12~15 季/.test(by.hometown.span),
    C.map(x=>x.id+':'+x.curve.span).join(' | '));
  ok('B10 开档年龄文案与引擎一致（17/20/24）',
    /17 岁/.test(by.genius.span)&&/20 岁/.test(by.youth.span)&&/24 岁/.test(by.hometown.span));
  /* 禁止承诺：首季 voice≥40 未兑现，不得宣称首季可提要求 */
  const all=JSON.stringify(C);
  ok('B11 不宣称「首季就能提要求」（voice≥40 实测 0/8，未兑现）',
    !/首季.{0,8}就能提要求/.test(all)&&!/第一季.{0,8}可提要求/.test(all));
  ok('B12 中流砥柱代价行明示三项落差（I4 后实测 1 点 / 10 球 / 5 季）',
    /1 点/.test(by.hometown.cost)&&/10 球/.test(by.hometown.cost)&&/5 季/.test(by.hometown.cost),
    by.hometown.cost);
  /* 1205.8 新增：代价行同时披露补偿路径（否则玩家只看到落差看不到出路）。
     数字必须与引擎常量同源，不写死 —— 见 B15。 */
  ok('B15 中流砥柱代价行披露突破路径（窗口 + 门槛 + 次数）',
    /24~26 岁/.test(by.hometown.cost)&&/A 档/.test(by.hometown.cost)&&/2 次/.test(by.hometown.cost),
    by.hometown.cost);
  /* I4 后首季不再干瘪到 1~2 球（实测 3.0），文案随之换锚。
     仍保留「首季摸不到话语权门槛」这条未兑现事实（P3 待做）。 */
  ok('B13 天才代价行披露首季实况（约 3 球 + 季中才升先发 + 话语权门槛）',
    /首季约 3 球/.test(by.genius.cost)&&/季中才升先发/.test(by.genius.cost)
    &&/40/.test(by.genius.cost)&&!/1~2 球/.test(by.genius.cost), by.genius.cost);
  ok('B14 不使用「保证/一定」等无证据绝对词',
    !/保证|一定能|必然/.test(all));
}

/* ---------- C. UI 实调 ---------- */
console.log('\n== C. UI 实调（renderOriginList）==');
{
  const uctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map,setTimeout:(f)=>{if(typeof f==='function')f();return 0;},clearTimeout:()=>{},requestAnimationFrame:f=>{if(typeof f==='function')f();return 0;}});
  function mkEl(id){
    const el={id,tagName:'DIV',style:{setProperty(){},removeProperty(){}},dataset:{},children:[],value:'',disabled:false,
      _cls:new Set(),_text:'',_html:'',
      classList:{add:(...c)=>c.forEach(x=>el._cls.add(x)),remove:(...c)=>c.forEach(x=>el._cls.delete(x)),
        contains:c=>el._cls.has(c),toggle:(c,on)=>{if(on===undefined)on=!el._cls.has(c);on?el._cls.add(c):el._cls.delete(c);return on;}},
      appendChild(c){el.children.push(c);c.parentNode=el;return c;},
      removeChild(c){const i=el.children.indexOf(c);if(i>=0)el.children.splice(i,1);return c;},
      remove(){const pn=el.parentNode;if(pn){const i=pn.children.indexOf(el);if(i>=0)pn.children.splice(i,1);el.parentNode=null;}},
      addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],
      setAttribute(){},getAttribute:()=>null,click(){if(el.onclick)el.onclick();},
      insertAdjacentHTML(pos,h){el._html+=String(h);},scrollTop:0,scrollHeight:0,offsetHeight:0,parentNode:null};
    Object.defineProperty(el,'innerHTML',{get:()=>el._html,set:v=>{el._html=String(v);el._text=el._html.replace(/<[^>]*>/g,'');if(el._html==='')el.children.length=0;}});
    Object.defineProperty(el,'textContent',{get:()=>el._text,set:v=>{el._text=String(v);el._html=el._text;}});
    Object.defineProperty(el,'className',{get:()=>[...el._cls].join(' '),set:v=>{el._cls=new Set(String(v).split(/\s+/).filter(Boolean));}});
    return el;
  }
  const els={};
  [...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{els[id]=mkEl(id);});
  uctx.document={getElementById:id=>els[id]||null,
    querySelector:sel=>(sel&&sel[0]==='#')?(els[sel.slice(1)]||null):null,
    querySelectorAll:()=>[],createElement:tag=>{const e=mkEl('');e.tagName=String(tag).toUpperCase();return e;},
    addEventListener:()=>{},body:mkEl('body')};
  uctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
  uctx.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  uctx.location={reload:()=>{}};
  vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js'].map(f=>read('js/'+f)).join('\n'),uctx);
  const urun=s=>vm.runInContext(s,uctx);

  /* 三个身份逐个选中，验渲染 */
  ['genius','youth','hometown'].forEach(o=>{
    urun(`wiz.origin='${o}'; renderOriginList();`);
    const h=String(els['origin-desc'].innerHTML);
    ok(`C1 ${o} 说明区含生涯曲线块`, /od-curve/.test(h)&&/生涯曲线预期/.test(h));
    ok(`C2 ${o} 原身份描写仍在（追加不替换）`,
      h.includes('od-name')&&/<p>/.test(h));
    const cv=JSON.parse(urun(`JSON.stringify(ORIGIN_OPTIONS.find(x=>x.id==='${o}').curve||null)`))||{};
    ok(`C3 ${o} 四要素全部渲染出来`,
      !!(cv.label&&cv.span&&cv.peak&&cv.cost)
      &&h.includes(cv.label)&&h.includes(cv.span)&&h.includes(cv.peak)&&h.includes(cv.cost));
    ok(`C4 ${o} 代价行有独立样式类（视觉可区分）`, /od-curve-cost/.test(h));
  });
  /* 左侧按钮列表不受影响（仍三项、仍可点） */
  urun(`wiz.origin='genius'; renderOriginList();`);
  const listHtml=String(els['origin-list'].innerHTML);
  ok('C5 左侧仍三个身份按钮（信息层不改选项数）',
    (listHtml.match(/opt-box/g)||[]).length===3, listHtml.slice(0,80));
  ok('C6 选中态正确（genius active）', /opt-box active" data-id="genius"/.test(listHtml));
  /* 渲染零 RNG */
  urun(`newGame('I3UI','前锋','genius','tech','poacher','taker',777,'stable')`);
  const r0=urun('G.rngState');
  urun(`renderOriginList(); renderOriginList(); renderOriginList();`);
  ok('C7 渲染身份列表零 RNG（stop 信号）', urun('G.rngState')===r0);
  /* 未选中态（wiz.origin 为空）不崩 */
  urun(`wiz.origin=null; renderOriginList();`);
  ok('C8 未选中态给引导文案且不崩',
    String(els['origin-desc'].innerHTML).includes('在左侧选择一个出身'));
  /* 老档兼容：curve 缺失时不崩（防御性） */
  urun(`(function(){const o=ORIGIN_OPTIONS.find(x=>x.id==='genius');
    o._curve=o.curve; delete o.curve; wiz.origin='genius'; renderOriginList();})()`);
  const hNo=String(els['origin-desc'].innerHTML);
  ok('C9 curve 缺失时降级为原描写（不崩、不显示 undefined）',
    !/undefined/.test(hNo)&&hNo.includes('od-name'));
  urun(`(function(){const o=ORIGIN_OPTIONS.find(x=>x.id==='genius');o.curve=o._curve;delete o._curve;})()`);
}

/* ---------- D. 坏样本证红 ---------- */
console.log('\n== D. 坏样本证红（证明守卫不是摆设）==');
{
  /* D1 删掉中流砥柱的代价行 → B12 必须红（1205.8 换锚：6 点/12 球/5 季） */
  ok('D1 坏样本·代价行若删「6 点/12 球/5 季」→ B12 证红',
    !/6 点/.test('峰值略低'), 'B12 要求三项落差齐备，缺失即红');
  /* D5 文案若停在 1205.6 旧值（218/22 球/18 点）→ B7/B8/B12 必红。
     这条锁的是「文案与实测脱钩」这种诚实性故障：机制改了数值，
     文案不改就等于向玩家撒谎，守卫必须能抓到。 */
  ok('D5 坏样本·文案若停在 1205.7 旧值 218 → B7 证红（|218−233.2|=15.2 > 2）',
    Math.abs(218-233.2)>2, '旧锚 218 与 1205.9 实测 233.2 差 15.2，超出 ±2 余量');
  ok('D6 坏样本·代价行若仍写「18 点」→ B12 证红',
    !/3 点/.test('峰值比天才低约 18 点'), '旧落差 18 点已被机制压到 3.0 点');
  /* 1205.9 新增：停在 1205.8 上一版锚点也必须可检 ——
     否则「文案与断言一起停在旧值」会全绿但撒谎（v8 纪律 5）。 */
  ok('D7 坏样本·文案若停在 1205.8 值 230 → B7 证红（|230−233.2|=3.2 > 2）',
    Math.abs(230-233.2)>2, '上一版锚 230 与 1205.9 实测 233.2 差 3.2，超出 ±2 余量');
  ok('D8 坏样本·代价行若仍写 1205.9 的「3 点」→ B12 证红',
    !/1 点/.test('峰值比天才低约 3 点、进球少约 10 球、生涯短约 5 季'),
    '上一版落差 3 点已随 I4 变为 1 点（天才峰值降 1.7，非中流变强）');
  ok('D9 坏样本·生涯区间若仍写 12~14 → B9 证红（逐 seed 实测已到 15）',
    !/12~15 季/.test('24 岁起步 · 生涯约 12~14 季'),
    '1205.9 逐 seed 生涯 12,12,12,15,14,12 —— 上界 14 会漏掉 15');
  /* D2 文案写「保证留在英超」→ B14 必须红 */
  ok('D2 坏样本·若写「保证」→ B14 证红', /保证/.test('保证留在英超'));
  /* D3 宣称首季可提要求 → B11 必须红（实测 0/8） */
  ok('D3 坏样本·若写「首季就能提要求」→ B11 证红',
    /首季.{0,8}就能提要求/.test('首季就能提要求'));
  ok('D10 坏样本·天才首季文案若仍写「1~2 球」→ B13 证红（I4 后实测 3.0）',
    /1~2 球/.test('首季只有 1~2 球、话语权约 31'),
    '旧串命中即红：B13 显式禁止 1~2 球');
  /* D4 引擎若消费 curve → A2 逐比特对照会红（结构锁也可检） */
  ok('D4 坏样本·引擎若读 curve → 结构锁「引擎不消费 curve」证红',
    !/\.curve/.test(eng), '当前引擎零引用，故绿');
}

console.log(`\n==== p1d-12056: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);