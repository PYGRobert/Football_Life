/* ============================================================
   1203.9：杯赛抽签动画冒烟验证
   ------------------------------------------------------------
   玩家口径：「杯赛开始前一周加入一个抽签的动画，生成对阵详情」。
   验证四件事：
     1) cupDrawRound 整轮抽签：配对数守恒、玩家那场在其中、轮空正确
     2) 一致性：动画公布的对阵 = pending = 实际结算的对阵（不能抽两套）
     3) 随机流隔离：抽签只动 st.aiRng，不动主流 G.rngState
     4) doWeek 接入抽签过场；cupDrawsNextWeek 查的是下一周
   运行：node tools/cup-draw-1203.js
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map,
  setTimeout,clearTimeout,setInterval,clearInterval,Promise,requestAnimationFrame:f=>f()});
const mkEl=()=>({style:{setProperty:()=>{}},classList:{add:()=>{},remove:()=>{},toggle:()=>{},contains:()=>false},
  addEventListener:()=>{},setAttribute:()=>{},getAttribute:()=>null,appendChild:()=>{},
  querySelector:()=>null,querySelectorAll:()=>[],innerHTML:'',textContent:'',dataset:{}});
ctx.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],
  createElement:()=>mkEl(),addEventListener:()=>{},body:mkEl()};
ctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400};
ctx.location={reload:()=>{}};
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js'].map(load).join('\n'),ctx);
const run=s=>vm.runInContext(s,ctx);

let pass=0,fail=0;
const ok=(name,cond,detail)=>{
  if(cond){pass++;console.log('PASS',name,detail||'');}
  else{fail++;console.log('FAIL',name,detail||'');}
};

/* ---------- 1. 整轮抽签结构 ---------- */
const draw=run(`(function(){
  newGame('抽签','前锋','genius','tech','poacher','taker',20261203);
  /* 第 5 级：足总杯资格赛 week2 进场。推进 viewRound 到 week1（索引0），
     下一周 week2 正好是资格赛 —— cupDrawsNextWeek 应命中。 */
  fixtures=genFixture(G); viewRound=0;
  const before=G.rngState;
  const draws=cupDrawsNextWeek(G);
  const after=G.rngState;
  if(!draws.length) return {empty:true};
  const e=draws[0], d=e.draw, st=e.st;
  const parts=cupParticipants(st,e.rIdx);
  const me=parts.find(t=>t.isPlayer);
  const inPairs=d.pairs.some(pr=>pr.h===me||pr.a===me);
  const covered=d.pairs.length*2+(d.bye?1:0);
  /* 重复调用不重抽（缓存） */
  const aiBefore=st.aiRng;
  const again=cupDrawRound(st,e.rIdx);
  const cached=(again===d)&&(st.aiRng===aiBefore);
  /* 下周查询不动主流 */
  const mainSafe=(before===after);
  return {empty:false,cupId:e.id,roundName:e.rd.name,week:d.week,
    parts:parts.length,pairs:d.pairs.length,bye:!!d.bye,covered,
    meInPairs:inPairs,myPair:!!d.myPair,myBye:!!(d.myPair&&d.myPair.bye),
    cached,mainSafe,
    view:cupDrawView(e)};
})()`);
ok('下周有杯赛可抽（第5级足总杯资格赛）', !draw.empty, draw.cupId+' '+draw.roundName);
if(!draw.empty){
  ok('抽签周 = 下一周（week2）', draw.week===2, 'week '+draw.week);
  ok('配对数守恒（2×配对 + 轮空 = 参赛队）', draw.covered===draw.parts,
    `${draw.pairs} 场 ×2 + ${draw.bye?1:0} = ${draw.covered} / ${draw.parts} 队`);
  ok('玩家那队在配对或轮空里', draw.meInPairs||draw.myBye);
  ok('重复调用走缓存不重抽', draw.cached);
  ok('抽签不动主流（G.rngState 不变）', draw.mainSafe);
  ok('cupDrawView 输出可渲染', draw.view&&Array.isArray(draw.view.pairs)&&draw.view.pairs.length===draw.pairs);
}

/* ---------- 2. 一致性：动画对阵 = pending = 实际结算 ---------- */
const cons=run(`(function(){
  newGame('抽签一致性','前锋','genius','tech','poacher','taker',777);
  fixtures=genFixture(G); viewRound=0;
  const draws=cupDrawsNextWeek(G);
  if(!draws.length) return {empty:true};
  const e=draws[0], d=e.draw;
  const mp=d.myPair;
  const announced=mp&&!mp.bye?{opp:(mp.h.isPlayer?mp.a:mp.h).name,home:mp.h.isPlayer}:null;
  /* 进入杯赛周（week2 → viewRound=1），生成 pending */
  viewRound=1;
  const pend=cupPendingThisWeek(G);
  const pendMatch=pend&&announced&&pend.opp&&pend.opp.name===announced.opp&&pend.home===announced.home;
  /* 实际结算：cupPlayWeek 后日志里的对手必须与公布一致 */
  const r=cupPlayWeek(null,G);
  const log=r&&r.res?r.res:null;
  const playedOpp=r&&r.pend&&r.pend.opp?r.pend.opp.name:null;
  const playMatch=announced&&playedOpp===announced.opp;
  /* 结算后 drawnRound 清空 */
  const cleared=e.st.drawnRound===null;
  return {empty:false,announced,pendOpp:pend&&pend.opp?pend.opp.name:null,
    pendHome:pend?pend.home:null,pendMatch,playedOpp,playMatch,cleared};
})()`);
ok('一致性场景可构造', !cons.empty);
if(!cons.empty){
  ok('pending 与动画公布对阵一致', cons.pendMatch,
    `公布 ${cons.announced?cons.announced.opp:'—'} / pending ${cons.pendOpp}`);
  ok('实际结算对手与公布一致', cons.playMatch, `公布 ${cons.announced?cons.announced.opp:'—'} / 实踢 ${cons.playedOpp}`);
  ok('结算后签表缓存清空', cons.cleared);
}

/* ---------- 3. 同 seed 可复现 ---------- */
const rep=run(`(function(){
  const grab=(seed)=>{
    newGame('复现','前锋','genius','tech','poacher','taker',seed);
    fixtures=genFixture(G); viewRound=0;
    const draws=cupDrawsNextWeek(G);
    return draws.map(e=>e.draw.pairs.map(pr=>pr.h.name+'|'+pr.a.name).join(';')).join('#');
  };
  const a=grab(4242), b=grab(4242), c=grab(4243);
  return {same:a===b,diff:a!==c};
})()`);
ok('同 seed 抽签结果完全一致', rep.same);
ok('不同 seed 抽签结果不同', rep.diff);

/* ---------- 4. UI 接入（静态检查） ---------- */
const ui=fs.readFileSync(path.join(ROOT,'js','ui.js'),'utf8');
const css=fs.readFileSync(path.join(ROOT,'assets','style.css'),'utf8');
const stripComments=s=>s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
const uiClean=stripComments(ui);
const bodyOf=(name)=>{
  const i=uiClean.indexOf('function '+name+'(');
  if(i<0) return '';
  let d=0,started=false;
  for(let j=i;j<uiClean.length;j++){
    if(uiClean[j]==='{'){d++;started=true;}
    else if(uiClean[j]==='}'){d--; if(started&&d===0) return uiClean.slice(i,j+1);}
  }
  return '';
};
ok('doWeek 接入抽签过场', bodyOf('doWeek').includes('cupDrawsNextWeek')&&bodyOf('doWeek').includes('playCupDrawCine'));
ok('抽签标记按周缓存（cupDrawShownWeek）', bodyOf('doWeek').includes('cupDrawShownWeek'));
ok('抽签过场复用 os-cine 层', bodyOf('playCupDrawCine').includes('os-cine'));
ok('抽签过场纯展示（不调 cupPlayWeek）', !bodyOf('playCupDrawCine').includes('cupPlayWeek'));
ok('对阵列表 CSS 存在', css.includes('.cd-list')&&css.includes('.cd-row.mine'));
ok('下周预告显示已抽对阵', bodyOf('renderNextWeekPreview').includes('drawnRound'));

console.log(`\n== cup-draw: ${fail?fail+' failed':'all passed'} (${pass} passed) ==`);
process.exit(fail?1:0);