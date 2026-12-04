/* ============================================================
   1204.7 叙事风格（NARRATIVE）回归
   ------------------------------------------------------------
   P1 只落地「字段 + 创建 UI」，drama/brutal 的玩法在 P2/P3 实装。
   本套件锁三件事：
     A 结构锁：配置表三档齐全、已实装档 enabled / 未实装档置灰、newGame 第 8 参、
               migrateSave 兜底、向导第 6 步与 DOM/CSS 入口
     B 行为：非法/未实装值一律回落 stable；stable 档 RNG 零漂移
     C UI 实调：列表渲染、置灰档点击不生效、确认页展示风格名
   实装进度：1204.7 只开 stable；1205.0 起 drama 也开（brutal 留 P3）。
   本套件的断言随实装进度跟进，但意图不变 —— 未实装的档位永远开不出来。
   运行：node tools/narrative-1204.js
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
const html=read('index.html'),ui=read('js/ui.js'),css=read('assets/style.css'),
      eng=read('js/engine.js');

/* ---------- A 章 · 结构锁 ---------- */
console.log('-- A 结构锁 --');
ok('NARRATIVE 配置表三档齐全',
  /const NARRATIVE=\{/.test(eng)
  &&/stable:\{/.test(eng)&&/drama:\{/.test(eng)&&/brutal:\{/.test(eng));
/* 1205.1：三档全部实装解锁（brutal 五参数已接真实计算点）。
   本条跟随实装进度，但**意图不变**：未实装的档位必须 enabled:false。
   当前无未实装档 —— 三档都 enabled:true。 */
ok('已实装档可选（1205.1：stable+drama+brutal 全开）',
  /id:'stable', name:'稳定发挥', tag:'推荐', enabled:true,/.test(eng)
  &&/id:'drama', name:'戏剧性', tag:'[^']+', enabled:true,/.test(eng)
  &&/id:'brutal', name:'残酷挑战', tag:'[^']+', enabled:true,/.test(eng));
ok('stable 全部参数取「不改变现有行为」的值',
  /coachSystem:false,\s*\/\*[^*]*\*\/\s*\n\s*injuryEvents:false,/.test(eng)
  &&/squadDrift:false,/.test(eng)
  &&/transferGateAdd:0, tierGapMul:1, formVarMul:1, sackLineShift:0, injuryBudgetMul:1/.test(eng));
ok('P2/P3 挂钩参数齐全（教练/伤病/漂移/转会门槛/强弱/方差/下课/预算）',
  ['coachSystem','injuryEvents','squadDrift','transferGateAdd','tierGapMul',
   'formVarMul','sackLineShift','injuryBudgetMul'].every(k=>new RegExp(k+':').test(eng)));
ok('brutal 参数确实加压（门槛+18 / 方差×1.5 / 下课差1档 / 伤病×1.4）',
  /transferGateAdd:18, tierGapMul:1\.05, formVarMul:1\.5, sackLineShift:1, injuryBudgetMul:1\.4/.test(eng));
ok('NARRATIVE_ORDER / NARRATIVE_DEFAULT / narrativeCfg 存在',
  /const NARRATIVE_ORDER=\['stable','drama','brutal'\];/.test(eng)
  &&/const NARRATIVE_DEFAULT='stable';/.test(eng)
  &&/function narrativeCfg\(g\)\{/.test(eng));
ok('newGame 第 8 参 narrative + 非法值回落 stable',
  /function newGame\(name, pos, originId, traitId, fieldRoleId, spTaskId, seed, narrative\)\{/.test(eng)
  &&/narrative:\(NARRATIVE\[narrative\]&&NARRATIVE\[narrative\]\.enabled\)\?narrative:NARRATIVE_DEFAULT,/.test(eng));
ok('migrateSave 兜底：老档与未实装档位都回落 stable',
  /if\(!NARRATIVE\[S\.narrative\]\|\|!NARRATIVE\[S\.narrative\]\.enabled\) S\.narrative=NARRATIVE_DEFAULT;/.test(eng));
ok('向导新增第 6 步（定位球之后、确认页之前）',
  /const WIZ_PAGES=\['wp-origin','wp-pos','wp-role','wp-trait','wp-setpiece','wp-narrative','wp-confirm'\];/.test(ui)
  &&/'定位球任务','叙事风格','确认生成'\];/.test(ui));
/* 属性讲解（了解属性弹窗）时机：特点步弹出，不是定位球步。
   玩家反馈「在定位球前弹出不对，应该在上一步的特点前弹出」——
   三个特点就是三条线的起点加成，讲解必须跟着特点走。 */
ok('属性讲解触发在特点步（step 3），定位球步不再弹',
  /if\(wiz\.step===3\)\{\s*\n\s*renderTraitList\(\);[\s\S]{0,260}if\(!wiz\.linesSeen\)\{ wiz\.linesSeen=true; setTimeout\(\(\)=>showLineGuide\(\),160\); \}/.test(ui)
  &&/if\(wiz\.step===4\) renderSpList\(\);/.test(ui));
ok('重新走向导时讲解标记重置（linesSeen=false）',
  /wiz\.preview=null; wiz\.linesSeen=false;/.test(ui));
ok('HTML 有 wp-narrative 页与列表/说明容器',
  /id="wp-narrative"/.test(html)&&/id="narr-list"/.test(html)&&/id="narr-desc"/.test(html));
ok('HTML 中叙事页排在定位球与确认页之间',
  html.indexOf('id="wp-setpiece"')<html.indexOf('id="wp-narrative"')
  &&html.indexOf('id="wp-narrative"')<html.indexOf('id="wp-confirm"'));
ok('UI：renderNarrList + 点击绑定 + 未实装拦截',
  /function renderNarrList\(\)\{/.test(ui)
  &&/\$\('#narr-list'\)\.addEventListener/.test(ui)
  &&/if\(!cfg\|\|!cfg\.enabled\)\{ toast\(/.test(ui));
ok('UI：wizNextEnabled 第 6 步要求已选可用风格',
  /if\(wiz\.step===5\) return !!\(NARRATIVE\[wiz\.narrative\]&&NARRATIVE\[wiz\.narrative\]\.enabled\);/.test(ui));
ok('UI：两处 newGame 都传 narrative',
  (ui.match(/newGame\(name,wiz\.pos,wiz\.origin,wiz\.trait,wiz\.fieldRole,wiz\.spTask,null,wiz\.narrative\)/g)||[]).length===2);
ok('UI：确认页展示叙事风格名',
  /叙事风格：\$\{\(NARRATIVE\[preview\.narrative\]\|\|NARRATIVE\.stable\)\.name\}/.test(ui));
ok('CSS：未实装档位置灰样式',
  /\.opt-box\.locked\{/.test(css)&&/cursor:not-allowed/.test(css));
ok('全游戏零 emoji（叙事文案也守规矩）',
  !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(
    eng.slice(eng.indexOf('const NARRATIVE={'),eng.indexOf('function newGame'))));

/* ---------- 沙箱 ---------- */
const ctx={console,Math,JSON,Date,setTimeout,clearTimeout};
ctx.window=ctx; ctx.globalThis=ctx; vm.createContext(ctx);
for(const f of ['leagues','data','league','cups','engine'])
  vm.runInContext(read('js/'+f+'.js'),ctx);
const run=s=>vm.runInContext(s,ctx);

/* ---------- B 章 · 行为 ---------- */
console.log('\n-- B 行为（回落 + RNG 零漂移）--');
ok('narrativeCfg 三档都能取到',
  run('NARRATIVE_ORDER.map(id=>narrativeCfg({narrative:id}).id).join(",")')==='stable,drama,brutal');
ok('narrativeCfg 非法值回落 stable',
  run('narrativeCfg({narrative:"hacker"}).id')==='stable'
  &&run('narrativeCfg({}).id')==='stable');
ok('不传 narrative 开档 → stable',
  run('(function(){newGame("N","前锋","genius","tech","poacher","none",424242);return G.narrative;})()')==='stable');
/* 1205.1：三档全部实装 → 传任何已实装档位都正常生效。
   意图不变：未实装档位永远开不出来（当前无未实装档）。 */
ok('传已实装档位正常生效（1205.1：三档全开）',
  run('(function(){newGame("N","前锋","genius","tech","poacher","none",424242,"drama");return G.narrative;})()')==='drama'
  &&run('(function(){newGame("N","前锋","genius","tech","poacher","none",424242,"brutal");return G.narrative;})()')==='brutal');
ok('传非法字符串 → 回落 stable',
  run('(function(){newGame("N","前锋","genius","tech","poacher","none",424242,"xxx");return G.narrative;})()')==='stable');
/* RNG 零漂移：stable 开档与不传第 8 参必须逐比特一致 */
const snap=n=>JSON.parse(run(`(function(){
  newGame("N","前锋","genius","tech","poacher","none",424242${n?',"'+n+'"':''});
  return JSON.stringify({rng:G.rngState,ca:calcCA(G),attr:G.attr,clubIdx:G.clubIdx,pot:G.potential});
})()`));
const s0=snap(null), s1=snap('stable');
ok('stable 与不传参数逐比特一致（RNG 零漂移）',
  JSON.stringify(s0)===JSON.stringify(s1), `rng ${s0.rng} / ${s1.rng}`);
/* 整季模拟也必须一致（叙事字段不能悄悄改变任何随机消耗） */
const season=n=>JSON.parse(run(`(function(){
  newGame("N","前锋","genius","tech","poacher","none",20260407${n?',"'+n+'"':''});
  G.clubTier=1; G.clubIdx=8; G.roleId='key';
  G.league=createLeague(1,8,null,calcCA(G)); fixtures=genFixture(G); viewRound=0;
  let g=0,a=0,gf=0;
  for(let r=0;r<38;r++){
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++; G.fitness=fitMax(G);
    g+=m.goals; a+=m.assists; gf+=m.score[0];
  }
  return JSON.stringify({g,a,gf,rng:G.rngState});
})()`));
const q0=season(null), q1=season('stable');
ok('stable 整季产量与 RNG 状态逐比特一致',
  JSON.stringify(q0)===JSON.stringify(q1), `${q0.g}球${q0.a}助 / ${q1.g}球${q1.a}助`);
/* 读档兜底 */
const mig=JSON.parse(run(`(function(){
  const base={attrVersion:5,position:'前锋',clubTier:1,clubIdx:8,attr:{},xp:{},
    season:3,age:24,seed:1,fieldRoleId:'poacher',contractYears:2,salary:50,marketValue:500};
  const a=migrateSave(JSON.parse(JSON.stringify(base)));
  const b=migrateSave(Object.assign(JSON.parse(JSON.stringify(base)),{narrative:'brutal'}));
  const c=migrateSave(Object.assign(JSON.parse(JSON.stringify(base)),{narrative:'stable'}));
  const d=migrateSave(Object.assign(JSON.parse(JSON.stringify(base)),{narrative:'乱码'}));
  const e=migrateSave(Object.assign(JSON.parse(JSON.stringify(base)),{narrative:'drama'}));
  return JSON.stringify({a:a.narrative,b:b.narrative,c:c.narrative,d:d.narrative,e:e.narrative});
})()`));
ok('老档无 narrative → stable', mig.a==='stable', JSON.stringify(mig));
ok('老档写着非法值 → 回落 stable（brutal 1205.1 已实装 → 保留）', mig.b==='brutal'&&mig.d==='stable');
ok('老档已是 stable → 原样保留', mig.c==='stable');
ok('老档已是 drama（1205.0 已实装）→ 原样保留', mig.e==='drama');
/* 存档往返 */
ok('narrative 随存档往返不丢',
  run('(function(){newGame("N","前锋","genius","tech","poacher","none",424242);const S=migrateSave(JSON.parse(JSON.stringify(G)));return S.narrative;})()')==='stable');

/* ---------- C 章 · UI 实调（DOM 桩） ---------- */
console.log('\n-- C UI 实调 --');
{
  /* 极简 DOM 桩：够 renderNarrList 用（innerHTML + querySelectorAll + dataset） */
  const mkEl=id=>({id,innerHTML:'',textContent:'',className:'',dataset:{},
    children:[],classList:{add(){},remove(){},toggle(){}},
    addEventListener(){},querySelectorAll(){return [];},appendChild(){}});
  const els={'narr-list':mkEl('narr-list'),'narr-desc':mkEl('narr-desc')};
  const uctx={console,Math,JSON,Date,setTimeout,clearTimeout,
    document:{querySelector:s=>els[s.replace('#','')]||null,
      querySelectorAll:()=>[],createElement:()=>mkEl('x'),addEventListener(){}},
    toast:()=>{}};
  uctx.window=uctx; uctx.globalThis=uctx; vm.createContext(uctx);
  /* 只取需要的片段：NARRATIVE 表 + renderNarrList + wiz */
  const nStart=eng.indexOf('const NARRATIVE={');
  const nEnd=eng.indexOf('function newGame');
  vm.runInContext(eng.slice(nStart,nEnd),uctx);
  vm.runInContext(`const wiz={narrative:'stable'};
    const $=s=>document.querySelector(s);`,uctx);
  const fStart=ui.indexOf('function renderNarrList()');
  const fEnd=ui.indexOf('\n}',ui.indexOf("$('#narr-desc').innerHTML",fStart))+2;
  vm.runInContext(ui.slice(fStart,fEnd),uctx);
  vm.runInContext('renderNarrList()',uctx);
  const listHtml=els['narr-list'].innerHTML;
  ok('渲染三个风格按钮', (listHtml.match(/class="opt-box/g)||[]).length===3, String((listHtml.match(/class="opt-box/g)||[]).length));
  ok('stable 默认选中', /opt-box active" data-id="stable"/.test(listHtml));
  ok('三档全部已实装，无 locked 类（1205.1）',
    !/opt-box locked" data-id="brutal"/.test(listHtml)
    &&!/opt-box locked" data-id="drama"/.test(listHtml)
    &&!/opt-box locked" data-id="stable"/.test(listHtml));
  ok('无 aria-disabled（1205.1：三档全开）',
    (listHtml.match(/aria-disabled="true"/g)||[]).length===0);
  ok('说明区展示风格名与描述',
    els['narr-desc'].innerHTML.includes('稳定发挥')
    &&els['narr-desc'].innerHTML.includes('成绩由实力与决策决定'));
  /* 1205.1 P3：brutal 已实装解锁 —— 三档均为有效选择。
     保留原意图的另一半：非法档位（不在 NARRATIVE 表内）不可选。 */
  ok('三档均可作为有效选择（1205.1 全开）',
    vm.runInContext('!!(NARRATIVE["brutal"]&&NARRATIVE["brutal"].enabled)',uctx)===true
    &&vm.runInContext('!!(NARRATIVE["stable"]&&NARRATIVE["stable"].enabled)',uctx)===true
    &&vm.runInContext('!!(NARRATIVE["drama"]&&NARRATIVE["drama"].enabled)',uctx)===true);
  ok('非法档位不可作为有效选择',
    vm.runInContext('!!(NARRATIVE["chaos"]&&NARRATIVE["chaos"].enabled)',uctx)===false);
}

/* ---------- D 章 · 属性讲解弹窗时机（DOM 实调） ----------
   玩家反馈：讲解弹在定位球步不对，应在特点步弹出。
   这里把 renderWizard 整段搬进沙箱实调：特点步弹一次、
   定位球步不弹、回退再进不重弹。 */
console.log('\n-- D 属性讲解时机 --');
{
  const mkEl=id=>{
    const el={id,innerHTML:'',textContent:'',value:'',disabled:false,dataset:{},children:[],
      _cls:new Set(),style:{},
      classList:{add:c=>el._cls.add(c),remove:c=>el._cls.delete(c),contains:c=>el._cls.has(c),
        toggle:(c,f)=>{const on=f===undefined?!el._cls.has(c):!!f;on?el._cls.add(c):el._cls.delete(c);return on;}},
      addEventListener(){},querySelectorAll:()=>[],querySelector:()=>null,appendChild(){},click(){}};
    return el;
  };
  const ids=['wiz-step','wiz-next','wiz-back','wp-origin','wp-pos','wp-role','wp-trait','wp-setpiece',
    'wp-narrative','wp-confirm','origin-list','origin-desc','role-list','role-desc','trait-list','trait-desc',
    'sp-list','sp-desc','narr-list','narr-desc','confirm-card','ov-lines','line-list','line-desc','btn-lines-ok'];
  const els={}; ids.forEach(id=>els[id]=mkEl(id));
  const uctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,Set,Map,
    setTimeout:fn=>{fn();return 0;},clearTimeout:()=>{},
    document:{getElementById:id=>els[id]||null,
      querySelector:s=>(s&&s[0]==='#')?(els[s.slice(1)]||null):null,
      querySelectorAll:()=>[],createElement:()=>mkEl('x'),addEventListener(){}}});
  uctx.window=uctx;
  for(const f of ['leagues','data','league','cups','engine'])
    vm.runInContext(read('js/'+f+'.js'),uctx);
  /* 只搬向导相关片段（wiz 状态 → renderSpList 结束），避免整份 ui.js 的 DOM 依赖 */
  const wStart=ui.indexOf('const wiz={');
  const wEnd=ui.indexOf('\n}',ui.indexOf("$('#sp-desc').innerHTML",wStart))+2;
  vm.runInContext(ui.slice(wStart,wEnd),uctx);
  vm.runInContext(`const $=s=>document.querySelector(s);
    function renderConfirm(){} function wizNextEnabled(){return true;}
    function readName(){return '';} function keyAttrsOf(){return {key:[],strong:[]};}
    function crestHtml(){return '';} function clubName(){return '';} function tierName(){return '';}
    function starsText(){return '';} function caStars(){return 0;} function pctText(){return '';}
    function bindAttrLegend(){} function spName(){return null;}`,uctx);
  const urun=s=>vm.runInContext(s,uctx);
  const shown=()=>els['ov-lines']._cls.has('show');

  /* 特点步：首次进入弹出讲解 */
  urun('wiz.step=3; renderWizard();');
  ok('特点步首次进入：了解属性弹窗弹出', shown()===true);
  ok('进入特点步即置 linesSeen（防重弹标记）', urun('wiz.linesSeen')===true);
  ok('弹窗内容：三条线按钮 + 说明',
    (els['line-list'].innerHTML.match(/opt-box/g)||[]).length===3
    &&els['line-desc'].innerHTML.length>0);
  urun("document.getElementById('btn-lines-ok').onclick();");
  ok('点「明白了」关弹窗', shown()===false);

  /* 定位球步：不再弹（linesSeen 保持首次进入时的 true，真实流程口径） */
  urun('wiz.step=4; renderWizard();');
  ok('定位球步不弹讲解', shown()===false);
  /* 结构锁已保证 step 4 分支只调 renderSpList；这里再验标记未被定位球步污染 */
  ok('定位球步不改动 linesSeen 标记', urun('wiz.linesSeen')===true);

  /* 回退再进特点步：不重弹（linesSeen 已在首次进入时置位） */
  urun('wiz.step=2; renderWizard(); wiz.step=3; renderWizard();');
  ok('回退再进特点步不重弹（每次向导只讲一次）', shown()===false);

  /* 重新走向导（bindCreate 重置口径）：标记清零后再次弹出 */
  urun('wiz.linesSeen=false; wiz.step=3; renderWizard();');
  ok('新一轮向导特点步重新弹出', shown()===true);
}

console.log(`\n==== narrative-1204: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);