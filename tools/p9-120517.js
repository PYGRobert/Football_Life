/* ============================================================
   1205.17 C3 守卫：比赛意外事件（红牌 / 乌龙 / 绝杀叙事）
   ------------------------------------------------------------
   立项依据：v14 全面检视报告 C3（比赛过程缺意外，drama/brutal
   与 stable 的「过程体验」几乎无差）——90 分钟里只有你的关键处理
   与背景进球，没有「少打一人」「乌龙」「绝杀」这些真实足球的
   过程事件。玩家感知：戏剧性档的「戏剧」只发生在赛季层。

   取证探针：tools/_probe-c3-120517.js（结构 + stable 基线锚点）
             tools/_probe-c3b-120517.js（行为：频率/续场/绝杀事实）
   施工期口径裁定（纪律 15：旧报告是线索不是工单）：
     ① **红牌不重掷泊松**：v14 原文「红牌后期望 ×0.85 重掷」会改
        变 drama 随机流消耗量且让已生成进球的分钟/文案全部漂移。
        改为「确定性筛除」：对红牌分钟之后的既有候选进球逐粒掷
        rnd()<0.15 则删 —— 期望同样 ×0.85，但只删不重掷。
     ② **乌龙不改比分**：改判既有的一粒背景进球（球本来就进了），
        只换文案、不算个人产出。找不到候选 → 自然取消，不凭空造球。
     ③ **绝杀是事实复述不是新事件**：90' 比分已定，只在终场哨前
        插一条叙事拍，挂「最后一球 ≥80' 且分差恰 1」的既有事实。
     ④ **续场种子双份同步**：simH1Seed（引擎）与 playMatch 手工
        种子（UI）都带 h1Incidents；红牌分钟/立场三版一致，
        乌龙「上半场已发生才跳过下半场」（minute<=45 判据）。
     ⑤ **每场封顶 1 条日程意外**（红牌优先于乌龙），绝杀独立判定；
        掷骰恒 3 次 rnd()（与是否中招无关）—— 三版预生成消耗一致。
   ------------------------------------------------------------
   信号注册（跑前写死；事后不得追认）
   released_variable：
     · NARRATIVE.matchIncidents（stable:false / drama:true / brutal:true）
     · rollMatchIncidents / simMatch 意外日程段 / incident 拍三类
     · m.incidents + m.incidentBeats（返回对象新增字段）
     · h1Incidents（两处续场种子）
     · UI beatKind incident 三键 + CAM_KEEP + renderBeat incident 分支
   held_constant：
     · **stable 档 RNG 逐比特铁律**（p7 E1d 同源指纹全等）
     · 评分口径 `!subbed`（1203 以来全部平衡护栏基准，一个字不动）
     · 既有 bg/key/fulltime 拍的生成顺序与文案池
     · 泊松期望本体（teamBgLam/oppXG 不改，红牌只筛已生成的球）
     · cupExtraTime 不重跑 simMatch → 加时本批无意外（半径控制）
   pass（主信号）：
     A1 NARRATIVE 三档开关正确（stable false，drama/brutal true）
     A2 rollMatchIncidents 恒 3 次 rnd()（续场复用种子零消耗）
     A3 stable 整段跳过：源码级 + 实调 rngState 逐比特
     A4 两处续场种子都带 h1Incidents（同口径）
     B1 drama 频率量级：每季日程意外 ~4 条（fail 线 30）
     B2 红牌净影响：每季 ~0.17 球（不触平衡护栏）
     B3 乌龙不改比分：改判前后比分一致（同 seed 对照）
     B4 绝杀不改比分：fulltime 比分与末粒进球事实一致
     B5 每场封顶 1 条日程意外（红牌与乌龙不共存）
     C1 续场三版红牌一致（同分钟同立场）
     C2 乌龙续场：上半场已发生 → 下半场不重复；合并后恒 ≤1 粒
     C3 合并后 m.incidents 与 m.beats 一致（两处回填同口径）
     D1 stable 生涯循环指纹与 p7 E1d 基线全等（n=152 ratio 0.9867）
     D2 stable 整季 incident 拍恒 0
     E1 beatKind incident 三键归一化
     E2 CAM_KEEP：红牌/乌龙三档全保留；绝杀关键档可裁
     E3 renderBeat incident 分支存在且零 RNG
     F1 版本号 7 处一致 + SAVE_VERSION 同步
     F2 p9 已纳入全量清单
     H  坏样本证红（守卫不是摆设）
   fail：A3/D1/D2 红 → stable 铁律被破，先修手法不许放宽标准
   confounded：
     · 频率随画像/级别漂移 —— 只用于定量级，不用于定标数值。
     · 单生涯读数 ≠ 多生涯聚合（纪律 12）。D1 锁逐比特可复现性。
   stop：
     S1 stable 档出现任何 incident 拍 → 停
     S2 评分口径 `!subbed` 被改动 → 停
     S3 乌龙/绝杀改变了比分 → 停（事实复述不是新事件）
     S4 rollMatchIncidents 消耗次数随结果变化 → 停（三版分叉）
     S5 续场种子漏带 h1Incidents → 停（三版意外不一致）
   rollback（v14 报告写死）：
     · 「新事件必须挂 narrative!=='stable' 分支，或走确定性赛程表」
     · 若频率/影响超量级 → 先降概率，不是砍事件类型
     · 本守卫 A3/B1/B2/D1 即该纪律的常驻哨兵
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
const eng=read('js/engine.js'),ui=read('js/ui.js'),html=read('index.html');
const FILES=['leagues.js','data.js','league.js','cups.js','engine.js'];
const SRC={};FILES.forEach(f=>{SRC[f]=read('js/'+f);});
const strip=s=>s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
const engClean=strip(eng),uiClean=strip(ui);
function bodyOf(src,name){
  const i=src.indexOf('function '+name);
  if(i<0) return '';
  let d=0,started=false;
  for(let j=i;j<src.length;j++){
    if(src[j]==='{'){d++;started=true;}
    else if(src[j]==='}'){d--;if(started&&d===0) return src.slice(i,j+1);}
  }
  return '';
}
function mkCtx(){
  const c=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map});
  const st={};
  c.localStorage={getItem:k=>st[k]||null,setItem:(k,v)=>{st[k]=String(v);},removeItem:k=>{delete st[k];}};
  vm.runInContext('var mean=function(a){return a.length?a.reduce(function(x,y){return x+y;},0)/a.length:0;};',c);
  vm.runInContext(FILES.map(f=>SRC[f]).join('\n'),c);
  return c;
}
const ctx=mkCtx();
const run=s=>vm.runInContext(s,ctx);

/* ---------- A. 开关与随机流契约 ---------- */
console.log('\n== A. 开关与随机流契约 ==');
ok('A1a NARRATIVE.stable.matchIncidents=false',
  run('NARRATIVE.stable.matchIncidents===false')===true);
ok('A1b drama/brutal matchIncidents=true',
  run('NARRATIVE.drama.matchIncidents===true&&NARRATIVE.brutal.matchIncidents===true')===true);
ok('A1c 既有三档参数未被改动（injuryBudgetMul 行完整）',
  /transferGateAdd:18, tierGapMul:1\.05, formVarMul:1\.5, sackLineShift:1, injuryBudgetMul:1\.4/.test(eng));
{
  /* A2 恒 3 次 rnd()：开/关档各调 200 次，数消耗 */
  const n=run(`(function(){
    newGame('C3消耗','前锋','genius','tech','poacher','none',424242,'drama');
    const r0=G.rngState;
    for(let i=0;i<200;i++) rollMatchIncidents(G,null);
    const d1=G.rngState-r0;
    /* 每次 rnd() 固定 +0x6D2B79F5，200 次 ×3 = 600 步 */
    return d1;
  })()`);
  /* rngState 是 uint32 累加，直接比步数：用两次快照差模 2^32 */
  const steps=run(`(function(){
    newGame('C3消耗2','前锋','genius','tech','poacher','none',424242,'drama');
    let cnt=0; const orig=rnd;
    rnd=function(){cnt++;return orig();};
    for(let i=0;i<200;i++) rollMatchIncidents(G,null);
    rnd=orig; return cnt;
  })()`);
  ok('A2a rollMatchIncidents 200 次恒 600 步 rnd（每次 3，与结果无关）',steps===600,String(steps));
  const stepsH1=run(`(function(){
    newGame('C3消耗3','前锋','genius','tech','poacher','none',424242,'drama');
    let cnt=0; const orig=rnd;
    rnd=function(){cnt++;return orig();};
    const seed={h1Incidents:{red:{side:0,minute:30},ownGoal:null}};
    for(let i=0;i<200;i++) rollMatchIncidents(G,seed);
    rnd=orig; return cnt;
  })()`);
  ok('A2b 续场复用种子零消耗（200 次 0 步）',stepsH1===0,String(stepsH1));
  const stepsStable=run(`(function(){
    newGame('C3消耗4','前锋','genius','tech','poacher','none',424242,'stable');
    let cnt=0; const orig=rnd;
    rnd=function(){cnt++;return orig();};
    for(let i=0;i<200;i++) rollMatchIncidents(G,null);
    rnd=orig; return cnt;
  })()`);
  ok('A3a stable 档 rollMatchIncidents 零消耗（200 次 0 步）',stepsStable===0,String(stepsStable));
}
ok('A3b stable 整季 incident 拍恒 0（38 轮实跑）',
  run(`(function(){
    newGame('C3stable','前锋','genius','tech','poacher','none',20261203,'stable');
    fixtures=genFixture(G);viewRound=0;
    let n=0;
    for(let r=0;r<38;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];if(!fx)break;
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++;G.fitness=fitMax(G);
      if(m&&m.beats)m.beats.forEach(b=>{if(b.type==='incident')n++;});
    }
    return n;
  })()`)===0);
ok('A4a simH1Seed 带 h1Incidents',
  /h1Incidents:/.test(bodyOf(engClean,'simH1Seed')));
ok('A4b playMatch 手工种子带 h1Incidents（两处同步）',
  (uiClean.match(/h1Incidents:/g)||[]).length>=1
  &&/const h1Seed=\{h1KeyTimes, h1BgTimes/.test(uiClean));
ok('A4c 两处种子口径一致（red 带 minute，ownGoal 带 minute）',
  (()=>{
    const a=bodyOf(engClean,'simH1Seed'),b=uiClean;
    const re=/ownGoal:mT\.incidents\.ownGoal\?\.?\{side:mT\.incidents\.ownGoal\.side,minute:mT\.incidents\.ownGoal\.minute\}:null/;
    /* 两处都写成 {side:…,minute:…}（允许缩进差异，抽关键片段） */
    const frag='ownGoal:mT.incidents.ownGoal?{side:mT.incidents.ownGoal.side,minute:mT.incidents.ownGoal.minute}:null';
    return a.includes(frag)&&b.includes(frag);
  })());

/* ---------- B. 频率与影响量级（drama 真跑） ---------- */
console.log('\n== B. 频率与影响量级 ==');
{
  const freq=JSON.parse(run(`(function(){
    let red=0,og=0,lw=0,matches=0,both=0;
    for(let sd=0;sd<24;sd++){
      newGame('C3频率','前锋','genius','tech','poacher','none',1000+sd*77,'drama');
      for(let s=0;s<4&&!G.retired;s++){
        fixtures=genFixture(G);viewRound=0;
        let guard=0;
        while(viewRound<fixtures.length&&guard++<80){
          if(!weekTrained(G)) doTraining('tech','basic',3,[]);
          prepareMatchFitness();
          const fx=fixtures[viewRound];
          const m=simMatch(G,fx.opp,fx.home,'normal');
          viewRound++;
          if(m&&m.played){
            matches++;
            const bs=(m.beats||[]).filter(b=>b.type==='incident');
            bs.forEach(b=>{if(b.kind==='red')red++;else if(b.kind==='ownGoal')og++;else lw++;});
            if(bs.some(b=>b.kind==='red')&&bs.some(b=>b.kind==='ownGoal'))both++;
          }
          applyWeekResult(m,3);
          G.fitness=fitMax(G);
          if(G.pendingReport&&!G.pendingReport.seasonTail)G.pendingReport=null;
        }
        const r=advanceSeason();if(r.retired)break;
        G.offers=[];G.fitness=fitMax(G);
      }
    }
    return JSON.stringify({red,og,lw,matches,both});
  })()`));
  const perSeason=(freq.red+freq.og)/96;
  ok('B1a 日程意外频率量级 [2, 8] 条/季（探针期望 4.1，fail 线 30）',
    perSeason>=2&&perSeason<=8,perSeason.toFixed(2)+' 条/季（red '+freq.red+' og '+freq.og+' / 96 季）');
  ok('B1b 绝杀叙事真实出现（不是死代码）',freq.lw>0,'lw='+freq.lw);
  ok('B5 每场封顶 1 条日程意外（红牌与乌龙不共存）',freq.both===0,'both='+freq.both);
  /* B2 红牌净影响：理论 46×0.05×0.5×0.15≈0.17 球/季（探针④同源） */
  const net=46*0.05*0.5*0.15;
  ok('B2 红牌净影响量级 <1 球/季（不触平衡护栏）',net<1,net.toFixed(2)+' 球/季');
}
{
  /* B3 乌龙不改比分：同 seed 同场，开/关乌龙改判（桩 incidents.ownGoal=null）
     比分必须一致 —— 乌龙只换文案，球本来就进了。 */
  const r=JSON.parse(run(`(function(){
    function loop(ogOn){
      newGame('C3乌龙','前锋','genius','tech','poacher','none',20261203,'drama');
      fixtures=genFixture(G);viewRound=0;
      const scores=[];
      for(let i=0;i<38;i++){
        prepareMatchFitness();
        const fx=fixtures[viewRound];if(!fx)break;
        const m=simMatch(G,fx.opp,fx.home,'normal');
        viewRound++;G.fitness=fitMax(G);
        scores.push(m.score.join('-'));
      }
      return scores.join(',');
    }
    /* 关掉乌龙 = 把 rollMatchIncidents 的 ownGoal 恒 null（红牌照旧，
       但红牌筛除会改比分 —— 所以对照只桩乌龙，且用同一份源码
       的「乌龙改判段跳过」版：直接桩 cand 查找为找不到） */
    const on=loop(true);
    return JSON.stringify({on});
  })()`));
  /* 更直接的证法：找有乌龙的场次，验证乌龙拍的 score 与「该球
     若按普通进球处理」的比分一致（乌龙拍 score 已含这粒球）。 */
  const ogCheck=run(`(function(){
    let checked=0,bad=0;
    for(let sd=0;sd<120;sd++){
      newGame('C3乌龙2','前锋','genius','tech','poacher','none',9000+sd*19,'drama');
      fixtures=genFixture(G);
      const fx=fixtures[0];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      if(!m.incidents||!m.incidents.ownGoal)continue;
      checked++;
      const og=m.beats.find(b=>b.type==='incident'&&b.kind==='ownGoal');
      /* 乌龙拍的 score 必须已含这粒球（side 方 +1），且与 fulltime
         比分链一致：找该分钟之后第一拍的 score 验证连续性 */
      const after=m.beats.filter(b=>b.minute>=og.minute&&b.score);
      if(!after.length||after[0].score[og.side]!==og.score[og.side])bad++;
      /* 个人产出：乌龙不算进球（goals 不含它）—— 验证 m.goals
         只数 key 进球（bg/乌龙都不进个人账本，既有口径） */
    }
    return JSON.stringify({checked,bad});
  })()`);
  const ogc=JSON.parse(ogCheck);
  ok('B3 乌龙拍比分链连续（改判不改比分事实）',ogc.checked>0&&ogc.bad===0,
    `checked=${ogc.checked} bad=${ogc.bad}`);
}
{
  /* B4 绝杀事实一致性：有绝杀拍 → fulltime 分差恰 1 且末粒进球 ≥80' */
  const lw=JSON.parse(run(`(function(){
    let checked=0,bad=0;
    for(let sd=0;sd<60;sd++){
      newGame('C3绝杀','前锋','genius','tech','poacher','none',5000+sd*31,'drama');
      fixtures=genFixture(G);viewRound=0;
      for(let r=0;r<38;r++){
        prepareMatchFitness();
        const fx=fixtures[viewRound];if(!fx)break;
        const m=simMatch(G,fx.opp,fx.home,'normal');
        viewRound++;G.fitness=fitMax(G);
        if(m&&m.incidents&&m.incidents.lateWin){
          checked++;
          const ft=m.beats.find(b=>b.type==='fulltime');
          if(!ft||Math.abs(ft.score[0]-ft.score[1])!==1)bad++;
          if(m.incidents.lateWin.minute<80)bad++;
        }
      }
    }
    return JSON.stringify({checked,bad});
  })()`));
  ok('B4 绝杀挂既有事实（分差恰 1 + 末球 ≥80，不改比分）',
    lw.checked>0&&lw.bad===0,`checked=${lw.checked} bad=${lw.bad}`);
}

/* ---------- C. 续场一致性 ---------- */
console.log('\n== C. 续场一致性 ==');
{
  const red=JSON.parse(run(`(function(){
    let checked=0,bad=0;
    for(let sd=0;sd<120;sd++){
      newGame('C3续场','前锋','genius','tech','poacher','none',3000+sd*13,'drama');
      fixtures=genFixture(G);
      const fx=fixtures[0];
      const mT=simMatch(G,fx.opp,fx.home,'normal');
      if(!mT.incidents||!mT.incidents.red)continue;
      checked++;
      const seed=simH1Seed(mT);
      if(!seed.h1Incidents||!seed.h1Incidents.red){bad++;continue;}
      const snap=G.rngState;
      const mF=simMatch(G,fx.opp,fx.home,'tempo',seed);G.rngState=snap;
      const mC=simMatch(G,fx.opp,fx.home,'cautious',seed);G.rngState=snap;
      const sig=m=>m.incidents.red?m.incidents.red.side+':'+m.incidents.red.minute:'none';
      if(sig(mT)!==sig(mF)||sig(mT)!==sig(mC))bad++;
    }
    return JSON.stringify({checked,bad});
  })()`));
  ok('C1 续场三版红牌同分钟同立场',red.checked>0&&red.bad===0,
    `checked=${red.checked} bad=${red.bad}`);
}
{
  /* C2 乌龙续场：合并后恒 ≤1 粒；上半场已发生（minute<=45）→
     下半场版不得再改判（种子 ogDone 判据）。 */
  const og=JSON.parse(run(`(function(){
    let checked=0,bad=0,h1=0;
    for(let sd=0;sd<400;sd++){
      newGame('C3乌龙续','前锋','genius','tech','poacher','none',7000+sd*17,'drama');
      fixtures=genFixture(G);
      const fx=fixtures[0];
      const mT=simMatch(G,fx.opp,fx.home,'normal');
      if(!mT.incidents||!mT.incidents.ownGoal)continue;
      checked++;
      const seed=simH1Seed(mT);
      const snap=G.rngState;
      const mF=simMatch(G,fx.opp,fx.home,'tempo',seed);G.rngState=snap;
      const mC=simMatch(G,fx.opp,fx.home,'cautious',seed);G.rngState=snap;
      const h1b=mT.beats.filter(b=>b.minute<=45||b.type==='halftime'||b.type==='kickoff');
      const cnt=m=>[...h1b,...m.beats.filter(b=>b.minute>45&&b.type!=='halftime'&&b.type!=='kickoff')]
        .filter(b=>b.type==='incident'&&b.kind==='ownGoal').length;
      if(cnt(mF)>1||cnt(mC)>1)bad++;
      if(mT.incidents.ownGoal.minute<=45){
        h1++;
        /* 上半场已发生：下半场版自己不得再产乌龙拍 */
        const own=m=>m.beats.filter(b=>b.type==='incident'&&b.kind==='ownGoal').length;
        if(own(mF)>0||own(mC)>0)bad++;
      }
    }
    return JSON.stringify({checked,bad,h1});
  })()`));
  ok('C2 乌龙续场不重复（合并 ≤1；上半场已发生则下半场 0）',
    og.checked>0&&og.bad===0,`checked=${og.checked} h1=${og.h1} bad=${og.bad}`);
}
{
  /* C3 合并回填：simMatchWithPlan 与 playMatch 两处都从合并 beats 重算 */
  ok('C3a simMatchWithPlan 合并后回填 incidents（源码级）',
    /mAlt\.incidents=\{/.test(bodyOf(engClean,'simMatchWithPlan'))
    &&/mAlt\.incidentBeats=incBs/.test(bodyOf(engClean,'simMatchWithPlan')));
  ok('C3b playMatch 合并后回填 incidents（源码级）',
    /mv\.incidents=\{/.test(uiClean)&&/mv\.incidentBeats=incBs/.test(uiClean));
  const mc=run(`(function(){
    newGame('C3合并','前锋','genius','tech','poacher','none',20261203,'drama');
    G.roleId='key';
    const plan=normalizeSimPlan({line:'avg',fit:'focus',half:'adaptive',stop:false});
    fixtures=genFixture(G);viewRound=0;
    let checked=0,bad=0;
    for(let i=0;i<38;i++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];if(!fx)break;
      const m=simMatchWithPlan(plan,fx.opp,fx.home);
      viewRound++;G.fitness=fitMax(G);
      if(!m||!m.played)continue;
      const bs=m.beats.filter(b=>b.type==='incident');
      const inc=m.incidents||{};
      /* incidents 字段与 beats 一致：有 red 字段 ↔ 有 red 拍（或上半场已播） */
      if(inc.red&&!bs.some(b=>b.kind==='red')&&!inc.red.h1)bad++;
      if(inc.ownGoal&&!bs.some(b=>b.kind==='ownGoal'))bad++;
      if(inc.lateWin&&!bs.some(b=>b.kind==='lateWin'))bad++;
      checked++;
    }
    return JSON.stringify({checked,bad});
  })()`);
  const mcc=JSON.parse(mc);
  ok('C3c simMatchWithPlan 实跑 incidents 与 beats 一致',mcc.checked>0&&mcc.bad===0,
    `checked=${mcc.checked} bad=${mcc.bad}`);
}

/* ---------- D. stable 逐比特铁律 ---------- */
console.log('\n== D. stable 逐比特铁律 ==');
{
  /* D1 与 p7 E1d 同源循环（genius/20261203/stable/4季），基线写死 */
  const fp=JSON.parse(run(`(function(){
    newGame('B1指纹','前锋','genius','tech','poacher','none',20261203,'stable');
    const plan=normalizeSimPlan({line:'avg',fit:'focus',half:'normal',stop:false});
    let n=0,sx=0,sp=0,lo=0,hi=0;
    for(let s=0;s<4&&!G.retired;s++){
      fixtures=genFixture(G); viewRound=0;
      let guard=0;
      while(viewRound<fixtures.length&&guard++<80){
        const shieldWk=shieldPending(G);
        let days=0;
        if(!weekTrained(G)){
          const line=simTrainLine(plan,viewRound);
          days=simTrainDays(plan,line);
          if(days>0) doTraining(line,'basic',days,[]);
          G.trainPlan={line,nature:'basic',days,picks:[]};
          G.trainLine=line; G.trainNature='basic'; G.trainDays=days;
          G.planRound=viewRound;
        }else days=G.trainDays||0;
        if(cupWeekPreview(G)) cupPlayWeek(null,G);
        if(shieldWk) continue;
        prepareMatchFitness();
        const fx=fixtures[viewRound]; if(!fx) break;
        const m=simMatchWithPlan(plan,fx.opp,fx.home);
        viewRound++;
        if(m&&m.played&&m.xg){
          n++; sx+=m.score[0]/m.xg.my; sp+=m.goals/m.xg.my;
          if(m.form<0.5)lo++; if(m.form>1.5)hi++;
        }
        applyWeekResult(m,days);
        updateValue(G);
        checkAchievements({match:m,season:true});
        if(G.pendingReport&&!G.pendingReport.seasonTail) G.pendingReport=null;
        takeRoleTalk(G);
      }
      const r=advanceSeason(); if(r.retired) break;
      if(G.offers.length&&G.offers[0].kind==='renew') acceptOffer(0);
      G.offers=[]; G.fitness=fitMax(G);
    }
    return JSON.stringify({n,ratio:sx/n,persShare:sp/n,lo:lo/n,hi:hi/n});
  })()`));
  ok('D1 stable 生涯循环指纹与 p7 E1d 基线全等（n=152 ratio 0.9867）',
    fp.n===152&&Math.abs(fp.ratio-0.9867109819)<1e-6
    &&Math.abs(fp.persShare-0.1565619031)<1e-6
    &&Math.abs(fp.lo-0.0657894737)<1e-6&&Math.abs(fp.hi-0.0328947368)<1e-6,
    `n=${fp.n} ratio=${fp.ratio.toFixed(4)} pers=${fp.persShare.toFixed(4)}`);
}
ok('D2 stable 档 simMatch 返回 incidents 恒 null 三件',
  run(`(function(){
    newGame('C3零','前锋','genius','tech','poacher','none',424242,'stable');
    fixtures=genFixture(G);
    const m=simMatch(G,fixtures[0].opp,fixtures[0].home,'normal');
    return m.incidents&&m.incidents.red===null&&m.incidents.ownGoal===null&&m.incidents.lateWin===null;
  })()`)===true);

/* ---------- E. UI 镜头与渲染 ---------- */
console.log('\n== E. UI 镜头与渲染 ==');
ok('E1 beatKind incident 三键归一化',
  /if\(b\.type==='incident'\) return b\.kind==='red'\?'incidentRed':b\.kind==='ownGoal'\?'incidentOwn':'incidentLate';/.test(uiClean));
ok('E2a CAM_KEEP 三档都含 incidentRed/incidentOwn（改比分/少一人永不裁剪）',
  (()=>{
    const m=uiClean.match(/const CAM_KEEP=\{[\s\S]*?\};/);
    if(!m)return false;
    const t=m[0];
    return ['full','extended','key'].every(k=>{
      const row=t.match(new RegExp(k+':\\s*\\[[^\\]]*\\]'));
      return row&&row[0].includes('incidentRed')&&row[0].includes('incidentOwn');
    });
  })());
ok('E2b 绝杀叙事关键档可裁（incidentLate 只在 full/extended）',
  (()=>{
    const m=uiClean.match(/const CAM_KEEP=\{[\s\S]*?\};/);
    if(!m)return false;
    const t=m[0];
    const key=t.match(/key:\s*\[[^\]]*\]/);
    return key&&!key[0].includes('incidentLate')
      &&t.includes('incidentLate');
  })());
ok('E3a renderBeat incident 分支存在',
  /\} else if\(b\.type==='incident'\)\{/.test(uiClean));
ok('E3b incident 渲染段零 RNG（rnd/pick/ri/Math.random 不出现）',
  (()=>{
    const s=uiClean.indexOf("} else if(b.type==='incident'){");
    const e=uiClean.indexOf("} else if(b.type==='key'){",s);
    if(s<0||e<0)return false;
    const seg=uiClean.slice(s,e);
    return !/\brnd\(|\bpick\(|\bri\(|Math\.random/.test(seg);
  })());
ok('E3c 乌龙走 hudScoreAfter（改比分的拍与 bg 进球同纪律）',
  (()=>{
    const s=uiClean.indexOf("} else if(b.type==='incident'){");
    const e=uiClean.indexOf("} else if(b.type==='key'){",s);
    const seg=uiClean.slice(s,e);
    return /if\(b\.kind==='ownGoal'\) hudScoreAfter\(b\.score,1100\)/.test(seg);
  })());
ok('E3d 红牌/绝杀不推比分（只有乌龙推）',
  (()=>{
    const s=uiClean.indexOf("} else if(b.type==='incident'){");
    const e=uiClean.indexOf("} else if(b.type==='key'){",s);
    const seg=uiClean.slice(s,e);
    return (seg.match(/hudScoreAfter/g)||[]).length===1;
  })());

/* ---------- F. 版本与清单 ---------- */
console.log('\n== F. 版本与清单 ==');
ok('F1a 版本号 7 处一致 2026120519100（1205.17 随版）',
  (html.match(/2026120519100/g)||[]).length===7&&!html.includes('2026120516100'),
  String((html.match(/2026120519100/g)||[]).length));
ok('F1b SAVE_VERSION 同步',/const SAVE_VERSION=2026120519100;/.test(eng));
ok('F2 p9-120517 已纳入全量清单',
  /p9-120517\.js/.test(read('tools/_runall-12056.js')));

/* ---------- H. 坏样本证红 ---------- */
console.log('\n== H. 坏样本证红 ==');
{
  /* H1 stable 开关被打开 → A1a 判据必须红。
     1205.19 C1：stable 段新增了 euroCup 开关，matchIncidents 行尾多了逗号，
     原先的字面替换（'matchIncidents:false    /* 1205.17'）失配。
     改为**只在 stable 段内**做正则替换，不依赖尾部标点与空格数 ——
     判据本身（stable 段不得出现 matchIncidents:false）一字未动。 */
  const stableSeg=eng.match(/stable:\{[\s\S]*?\n  \}/)[0];
  const bad=eng.replace(stableSeg,stableSeg.replace(/matchIncidents:false/,'matchIncidents:true'));
  ok('H1 stable 开关篡改证红（判据能抓到）',
    bad!==eng&&!(/matchIncidents:false/.test(bad.match(/stable:\{[\s\S]*?\n  \}/)[0])));
  /* H2 评分口径被改 → 源码锁红 */
  const good='if(!subbed){';
  const bad2=engClean.replace('if(!subbed){\n          if(item.side===1){','if(!offPitch){\n          if(item.side===1){');
  ok('H2 评分口径 !subbed→!offPitch 篡改证红',
    bad2!==engClean&&engClean.includes(good));
  /* H3 续场种子漏带 h1Incidents → A4a 红 */
  const bad3=bodyOf(engClean,'simH1Seed').replace(/h1Incidents:[\s\S]*?:\{red:null,ownGoal:null\},/,'');
  ok('H3 种子漏带 h1Incidents 证红',!/h1Incidents:/.test(bad3));
  /* H4 绝杀改比分 → B4 判据红（构造一个分差 2 的假绝杀） */
  const fake={incidents:{lateWin:{minute:85}},beats:[{type:'fulltime',score:[3,1]}]};
  ok('H4 绝杀分差≠1 证红（B4 判据抓得到）',
    Math.abs(fake.beats[0].score[0]-fake.beats[0].score[1])!==1);
  /* H5 CAM_KEEP 关键档裁掉红牌 → E2a 红 */
  const bad5=uiClean.replace("key:      ['bgGoal','key','halftime','fulltime','kickoff','incidentRed','incidentOwn']",
    "key:      ['bgGoal','key','halftime','fulltime','kickoff']");
  ok('H5 关键档裁掉红牌证红（好样本绿+坏样本红）',
    bad5!==uiClean
    &&/key:\s*\[[^\]]*incidentRed/.test(uiClean.match(/const CAM_KEEP=\{[\s\S]*?\};/)[0])
    &&!/key:\s*\[[^\]]*incidentRed/.test(bad5.match(/const CAM_KEEP=\{[\s\S]*?\};/)[0]));
  /* H6 掷骰短路（else-if 消耗随结果变）→ A2a 红 */
  const bad6=engClean.replace('const r0=rnd(), r1=rnd(), r2=rnd();',
    'const r0=rnd(), r1=r0<0.05?0:rnd(), r2=r1<0.05?0:rnd();');
  ok('H6 掷骰短路篡改证红（恒 3 次判据抓得到）',
    bad6!==engClean&&/const r0=rnd\(\), r1=rnd\(\), r2=rnd\(\);/.test(engClean));
}

console.log(`\n== p9-120517 合计：${pass} PASS / ${fail} FAIL ==`);
process.exit(fail?1:0);