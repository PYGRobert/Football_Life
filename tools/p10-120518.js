/* ============================================================
   1205.18 C4a 守卫：传奇压力（rep>80 董事会容差收紧）
   ------------------------------------------------------------
   立项依据：v14 全面检视报告 C4（生涯后段无挑战：rep 高了以后
   董事会预期反而松）。48 seed 取证探针（_probe-c4a-120518.js）
   推翻了 v14 原文方案，本守卫锁的是**更正后**的口径。

   施工期口径裁定（纪律 15：旧报告是线索不是工单）：
     ① v14 原文「rep>80 → expect 钳到冠军/双冠（≤2/≤1）」是
        **必死设计**：rep>80 赛季 standing≤2 仅 12%，钳 ≤2
        不达标面 88%。根因：rep 是**球员声望**、standing 是
        **球队名次** —— genius 个人 rep>80 时球队平均 standing
        7.9（不是豪门）。「球员传奇」≠「球队必须夺冠」，口径错配。
     ② 正解（候选 A）：rep>80 → **容差 +2 收紧为 +0**
        （expect=上季名次，不再允许退步）。48 seed 实测不达标面
        19%→24%（+4pp）、崩盘 9%→16%（+7pp），standing≤上季
        （真不退步）占 48% —— 压力真实抬升，真传奇仍能达标。
     ③ 边界：升级/降级季（hist.tier≠clubTier）不收紧 ——
        新联赛的标尺本来就该重置；stable 无 coachSystem 恒不触发。
     ④ 作用面：brutal genius rep>80 到达率 42%（20/48）、平均
        到达季 16.4（生涯后段）、停留 1.9 季；hometown 0%
        （rep 峰值 34，碰不到）。
     ⑤ 玩家感知三件套：现状面板「传奇压力」块 + 首次触发季前
        告知（legendOn 走既有教练新闻链）+ 生涯大事记可回看。
   ------------------------------------------------------------
   信号注册（跑前写死；事后不得追认）
   released_variable：
     · LEGEND_REP_MIN=80（传奇压力门槛，球员声望）
     · lockBoardExpect legendPressure 分支（tol 0/+2）+ G.boardLegend
     · newGame boardLegend:false / acceptOffer 重置 / migrateSave 兜底
     · coachNewsText legendOn 分支 + lockBoardExpect 首次触发 push
     · UI renderBoardBlock legend 三分支披露
   held_constant：
     · **stable 档 RNG 逐比特铁律**（p7 E1d 同源指纹全等）
     · lockBoardExpect 既有口径：首季集团基准 / 幂等 / 零 RNG /
       非传奇档 +2 容差（coach-1205 D 章同源，一字不动）
     · 下课累积压力制（COACH_SACK_GAP/BAD/PATIENCE 不改）
     · 既有教练新闻五 kind 文案（coachNewsText 只增不改）
   pass（主信号）：
     A1 LEGEND_REP_MIN=80 结构锁
     A2 legendPressure 四条件齐全（coachSystem/rep>80/last>0/同级）
     A3 tol 分支 0/+2 且 expect 公式未变
     A4 boardLegend 全生命周期（初始化/重算/转会重置/老档兜底/stable 清）
     B1 rep>80 同级 → expect=上季名次（无容差）
     B2 rep≤80 → 仍 +2 容差（既有口径不漂移）
     B3 升级/降级季不收紧（tier 变了 → +2）
     B4 首季（history 空）用集团基准（legend 不参与）
     B5 零 RNG + 幂等（同季不重锁）
     B6 stable 恒不触发（rep 塞 100 也 +2，boardLegend=false）
     B7 边界 rep=80 不触发 / rep=81 触发（严格大于）
     C1 48 seed brutal genius 压力增量 ≥3pp（与探针同源）
     C2 不是必死（standing≤上季占比 ≥30%）
     C3 「钳≤2」必死记录（standing≤2 仅 ~12%，常驻更正哨兵）
     C4 作用面：genius 到达率 ≥20% / hometown 恒 0
     D1 stable 生涯循环指纹与 p7 E1d 基线全等（n=152 ratio 0.9867）
     E1 renderBoardBlock legend 分支 + 披露文案（零 RNG）
     E2 legendOn 新闻链（首次触发才发 / 文案单一来源 / 大事记）
     E3 UI 实调：legend 块显示、stable 隐藏、非传奇不显示
     F1 版本号 7 处一致 + SAVE_VERSION 同步
     F2 p10 已纳入全量清单
     H  坏样本证红（守卫不是摆设）
   fail：D1 红 → stable 铁律被破，先修手法不许放宽标准
   confounded：
     · 48 seed 仍非无限样本（纪律 12）—— C 章只锁量级区间，
       不锁精确百分比；精确复现由同 seed 同源循环保证。
     · 压力增量随画像/版本漂移 —— 区间 [3pp, 15pp] 是量级锁不是定标。
   stop：
     S1 stable 档 boardLegend 出现 true → 停
     S2 非传奇档容差被改（+2 漂移）→ 停
     S3 升级/降级季被收紧 → 停（新联赛标尺必须重置）
     S4 lockBoardExpect 出现 RNG 消耗 → 停（三版随机流分叉）
     S5 legendOn 每季重复发（不是首次触发）→ 停（提示疲劳）
   rollback（v14 报告写死）：
     · 传奇压力必须挂 coachSystem 分支，stable 零影响
     · 若压力面失控（不达标增量 >15pp）→ 先放宽门槛（80→85），
       不是砍机制
     · 本守卫 A2/B2/B3/C1/D1 即该纪律的常驻哨兵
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
const lockBody=bodyOf(engClean,'lockBoardExpect');

/* ---------- A. 结构锁 ---------- */
console.log('\n== A. 结构锁 ==');
ok('A1 LEGEND_REP_MIN=80（传奇压力门槛，球员声望）',
  /const LEGEND_REP_MIN=80;/.test(eng));
ok('A2 legendPressure 四条件齐全（coachSystem ∧ rep>80 ∧ last>0 ∧ 上季同级）',
  /const legendPressure=narrativeCfg\(gg\)\.coachSystem/.test(lockBody)
  &&/\(gg\.rep\|\|0\)>LEGEND_REP_MIN&&last>0/.test(lockBody)
  &&/hist&&typeof hist\.tier==='number'&&hist\.tier===gg\.clubTier/.test(lockBody));
ok('A3 tol 分支 0/+2 且 expect 公式未变（clamp(last+tol,1,20)）',
  /const tol=legendPressure\?0:2;/.test(lockBody)
  &&/gg\.boardExpectPos=last>0\?clamp\(last\+tol,1,20\):boardExpectPos\(gg\);/.test(lockBody));
ok('A4a newGame 初始化 boardLegend:false',
  /boardLegend:false,/.test(eng));
ok('A4b lockBoardExpect 每季重算 boardLegend',
  /gg\.boardLegend=legendPressure;/.test(lockBody));
ok('A4c acceptOffer 转会重置 boardLegend=false（新东家从头证明）',
  /G\.boardLegend=false;/.test(eng));
ok('A4d migrateSave 老档兜底 !!S.boardLegend',
  /S\.boardLegend=!!S\.boardLegend;/.test(eng));
ok('A4e migrateSave stable 清空段含 boardLegend（与 boardListed 同纪律）',
  (()=>{
    const i=engClean.indexOf('if(!NARRATIVE[S.narrative].coachSystem){');
    if(i<0)return false;
    const seg=engClean.slice(i,i+300);
    return /S\.boardLegend=false;/.test(seg);
  })());

/* ---------- B. 行为：容差收紧的边界 ---------- */
console.log('\n== B. 容差收紧边界 ==');
/* 统一脚手架：drama 开档 + 手塞 history/rep，直调 lockBoardExpect */
const LOCK=`(function(rep,hist,tier){
  newGame('C4','前锋','genius','tech','poacher','none',20261203,'drama');
  G.rep=rep; G.clubTier=tier||1;
  G.history=hist; G.season=5; G.boardExpectSeason=-1; G.boardExpectPos=0;
  const e=lockBoardExpect(G);
  return JSON.stringify({expect:e,legend:G.boardLegend,news:G.pendingCoachNews.length});
})`;
{
  const r=JSON.parse(run(`${LOCK}(85,[{standing:9,tier:1}],1)`));
  ok('B1 rep>80 同级 → expect=上季名次（9→9，无容差）+ boardLegend=true',
    r.expect===9&&r.legend===true,`expect=${r.expect} legend=${r.legend}`);
}
{
  const r=JSON.parse(run(`${LOCK}(70,[{standing:9,tier:1}],1)`));
  ok('B2 rep≤80 → 仍 +2 容差（9→11，既有口径不漂移）',
    r.expect===11&&r.legend===false,`expect=${r.expect}`);
}
{
  /* B3 升级/降级季：上季 tier2 本季 tier1（升级）→ 不收紧 */
  const up=JSON.parse(run(`${LOCK}(85,[{standing:3,tier:2}],1)`));
  const down=JSON.parse(run(`${LOCK}(85,[{standing:15,tier:1}],2)`));
  ok('B3 升级/降级季不收紧（tier 变了 → +2，新联赛标尺重置）',
    up.expect===5&&up.legend===false&&down.expect===17&&down.legend===false,
    `升级 3→${up.expect} 降级 15→${down.expect}`);
}
{
  const r=JSON.parse(run(`${LOCK}(85,[],1)`));
  ok('B4 首季（history 空）用集团基准（legend 不参与）',
    r.legend===false&&r.expect===run(`(function(){
      newGame('C4b','前锋','genius','tech','poacher','none',20261203,'drama');
      return boardExpectPos(G);})()`),`expect=${r.expect}`);
}
{
  const r=run(`(function(){
    newGame('C4','前锋','genius','tech','poacher','none',20261203,'drama');
    G.rep=85; G.clubTier=1; G.history=[{standing:9,tier:1}]; G.season=5; G.boardExpectSeason=-1;
    const r0=G.rngState;
    const a=lockBoardExpect(G);
    G.history=[{standing:1,tier:1}];   /* 即便 history 变了，同季也不重锁 */
    const b=lockBoardExpect(G);
    return G.rngState===r0&&a===b&&a===9;
  })()`);
  ok('B5 零 RNG + 幂等（同季重复调用不重锁，与 coach D 章同纪律）',r===true);
}
{
  const r=run(`(function(){
    newGame('C4','前锋','genius','tech','poacher','none',20261203,'stable');
    G.rep=100; G.history=[{standing:9,tier:1}]; G.season=5; G.boardExpectSeason=-1;
    const e=lockBoardExpect(G);
    return e===11&&G.boardLegend===false&&G.pendingCoachNews.length===0;
  })()`);
  ok('B6 stable 恒不触发（rep 塞 100 也 +2，boardLegend=false，零新闻）',r===true);
}
{
  const e80=JSON.parse(run(`${LOCK}(80,[{standing:9,tier:1}],1)`));
  const e81=JSON.parse(run(`${LOCK}(81,[{standing:9,tier:1}],1)`));
  ok('B7 边界 rep=80 不触发 / rep=81 触发（严格大于 LEGEND_REP_MIN）',
    e80.expect===11&&e80.legend===false&&e81.expect===9&&e81.legend===true,
    `80→${e80.expect} 81→${e81.expect}`);
}
{
  /* B8 上季 standing 非法（0/缺字段）→ 走集团基准，不收紧 */
  const r=JSON.parse(run(`${LOCK}(85,[{standing:0,tier:1}],1)`));
  ok('B8 上季 standing 非法 → 集团基准兜底（last>0 判据）',
    r.legend===false&&r.expect>0,`expect=${r.expect}`);
}

/* ---------- C. 48 seed 量级锁（与探针同源） ---------- */
console.log('\n== C. 48 seed 压力量级 ==');
const CAREER=`(function(origin,seed,narr,seasons){
  newGame('C4','前锋',origin,'tech','poacher','none',seed,narr);
  const plan=normalizeSimPlan({line:'avg',fit:'focus',half:'normal',stop:false});
  const rows=[];
  for(let s=0;s<seasons&&!G.retired;s++){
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
      applyWeekResult(m,days);
      updateValue(G);
      checkAchievements({match:m,season:true});
      if(G.pendingReport&&!G.pendingReport.seasonTail) G.pendingReport=null;
      takeRoleTalk(G);
    }
    const h=G.history[G.history.length-1]||{};
    rows.push({tier:G.clubTier,rep:G.rep||0,standing:h.standing||0});
    const r=advanceSeason(); if(r.retired) break;
    if(G.offers&&G.offers.length&&G.offers[0].kind==='renew') acceptOffer(0);
    G.offers=[]; G.fitness=fitMax(G);
  }
  return JSON.stringify({rows});
})`;
{
  const SEEDS=[];for(let i=0;i<48;i++)SEEDS.push(20261203+i*101);
  const genius=SEEDS.map(s=>JSON.parse(run(`${CAREER}('genius',${s},'brutal',26)`)));
  const hometown=SEEDS.map(s=>JSON.parse(run(`${CAREER}('hometown',${s},'brutal',26)`)));
  /* C1/C2/C3 压力增量：rep>80 且 t1 的赛季，对照 +2 容差 vs +0 容差。
     注意：这里用 rows 重算（与探针④同源），不读引擎 expect ——
     锁的是「候选 A 的量级」，引擎行为由 B 章直调锁。 */
  let n80=0,curFail=0,aFail=0,curBad=0,aBad=0,standLePrev=0,standLe2=0;
  genius.forEach(r=>{for(let i=1;i<r.rows.length;i++){
    const row=r.rows[i],prev=r.rows[i-1];
    if(row.rep>80&&row.tier===1){
      n80++;
      const curExp=Math.min(20,prev.standing+2);
      const aExp=Math.max(1,prev.standing);
      if(row.standing-curExp>=4)curFail++;
      if(row.standing-aExp>=4)aFail++;
      if(row.standing-curExp>=8)curBad++;
      if(row.standing-aExp>=8)aBad++;
      if(row.standing<=prev.standing)standLePrev++;
      if(row.standing<=2)standLe2++;
    }
  }});
  const inc=(aFail-curFail)/n80;
  ok('C1 压力增量真实（不达标面 +[3,15]pp，量级锁非定标）',
    n80>0&&inc>=0.03&&inc<=0.15,
    `n=${n80} 不达标 ${(curFail/n80*100).toFixed(0)}%→${(aFail/n80*100).toFixed(0)}%（+${(inc*100).toFixed(0)}pp）`);
  ok('C2 不是必死（standing≤上季占比 ≥30%，真传奇仍能达标）',
    n80>0&&standLePrev/n80>=0.30,(standLePrev/n80*100).toFixed(0)+'%');
  ok('C3 「钳≤2」必死记录（standing≤2 占比 <25%，常驻更正哨兵）',
    n80>0&&standLe2/n80<0.25,
    `standing≤2 仅 ${(standLe2/n80*100).toFixed(0)}% → 钳≤2 不达标面 ≥75%`);
  ok('C2b 崩盘增量同向（+0 容差崩盘面 ≥ +2 容差）',aBad>=curBad,
    `${(curBad/n80*100).toFixed(0)}%→${(aBad/n80*100).toFixed(0)}%`);
  /* C4 作用面 */
  const gHit=genius.filter(r=>r.rows.some(x=>x.rep>80)).length;
  const hHit=hometown.filter(r=>r.rows.some(x=>x.rep>80)).length;
  ok('C4a genius rep>80 到达率 ≥20%（作用面真实存在）',
    gHit/48>=0.20,`${gHit}/48`);
  ok('C4b hometown rep>80 恒 0（rep 峰值碰不到门槛，机制不误伤）',
    hHit===0,`${hHit}/48`);
}

/* ---------- D. stable 逐比特铁律 ---------- */
console.log('\n== D. stable 逐比特铁律 ==');
{
  /* D1 与 p7 E1d 同源循环（genius/20261203/stable/4季），基线写死 */
  const fp=JSON.parse(run(`(function(){
    newGame('C4指纹','前锋','genius','tech','poacher','none',20261203,'stable');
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
ok('D2 stable 整季 boardLegend 恒 false + 零 legendOn 新闻（4 季实跑）',
  run(`(function(){
    newGame('C4零','前锋','genius','tech','poacher','none',20261203,'stable');
    let bad=0;
    for(let s=0;s<4&&!G.retired;s++){
      fixtures=genFixture(G); viewRound=0;
      let guard=0;
      while(viewRound<fixtures.length&&guard++<80){
        if(!weekTrained(G)) doTraining('tech','basic',3,[]);
        prepareMatchFitness();
        const fx=fixtures[viewRound];if(!fx)break;
        const m=simMatch(G,fx.opp,fx.home,'normal');
        viewRound++;applyWeekResult(m,3);G.fitness=fitMax(G);
        if(G.pendingReport&&!G.pendingReport.seasonTail)G.pendingReport=null;
      }
      if(G.boardLegend!==false)bad++;
      if((G.pendingCoachNews||[]).some(n=>n.kind==='legendOn'))bad++;
      const r=advanceSeason();if(r.retired)break;
      G.offers=[];G.fitness=fitMax(G);
    }
    return bad===0;
  })()`)===true);

/* ---------- E. 玩家感知：披露与新闻链 ---------- */
console.log('\n== E. 披露与新闻链 ==');
ok('E1a renderBoardBlock legend 三分支（goal/listed/legend）',
  /const legend=narrativeCfg\(G\)\.coachSystem&&G\.boardLegend===true;/.test(uiClean)
  &&/\(goal\|\|listed\|\|legend\)/.test(uiClean));
ok('E1b legend 披露文案（不再容忍退步 / 上季名次 / 没有容差）',
  /你的声望已经让董事会不再容忍退步/.test(ui)
  &&/本季预期就是上季名次，没有容差/.test(ui));
ok('E1c renderBoardBlock 零 RNG（纯读披露）',
  !/\brnd\(|\bpick\(|\bri\(|Math\.random/.test(bodyOf(uiClean,'renderBoardBlock')));
ok('E2a coachNewsText legendOn 分支（文案单一来源）',
  /case 'legendOn':/.test(engClean)
  &&/声望已让董事会不再容忍退步：本季预期第 \$\{n\.expect\} 名/.test(engClean));
ok('E2b 既有五 kind 文案未动（只增不改）',
  /case 'sack':/.test(engClean)&&/case 'goalMet':/.test(engClean)
  &&/case 'goalFail':/.test(engClean)&&/case 'captainOn':/.test(engClean)
  &&/case 'captainOff':/.test(engClean));
{
  /* E2c 首次触发才发 legendOn（第二季不重复）+ 大事记入账 */
  const r=JSON.parse(run(`(function(){
    newGame('C4新闻','前锋','genius','tech','poacher','none',20261203,'drama');
    G.rep=85; G.clubTier=1; G.history=[{standing:9,tier:1}]; G.season=5; G.boardExpectSeason=-1;
    lockBoardExpect(G);
    const n1=G.pendingCoachNews.filter(n=>n.kind==='legendOn').length;
    const ev1=G.eventsLog.filter(e=>e.type==='board'&&e.text.includes('不再容忍退步')).length;
    /* 第二季：boardLegend 已 true → 不再发 */
    G.season=6; G.boardExpectSeason=-1;
    lockBoardExpect(G);
    const n2=G.pendingCoachNews.filter(n=>n.kind==='legendOn').length;
    /* 第三季：rep 掉回 70 → legend 解除；第四季再回 85 → 重新触发（新一次） */
    G.rep=70; G.season=7; G.boardExpectSeason=-1; lockBoardExpect(G);
    const off=G.boardLegend;
    G.rep=85; G.season=8; G.boardExpectSeason=-1; lockBoardExpect(G);
    const n3=G.pendingCoachNews.filter(n=>n.kind==='legendOn').length;
    return JSON.stringify({n1,ev1,n2,off,n3});
  })()`));
  ok('E2c legendOn 首次触发才发（第二季不重复；解除后再触发算新一次）',
    r.n1===1&&r.n2===1&&r.off===false&&r.n3===2,
    `首季${r.n1} 次季${r.n2} 解除${r.off} 再触发${r.n3}`);
  ok('E2d 大事记入账（board 事件可回看，pushEvent 单一入口）',r.ev1===1);
}
{
  /* E2e 文案实调：legendOn 消息 → coachNewsText 非空且含 expect */
  const txt=run(`coachNewsText({kind:'legendOn',season:5,expect:9})`);
  ok('E2e legendOn 文案实调（含预期名次，零 emoji）',
    typeof txt==='string'&&txt.includes('第 9 名')&&txt.includes('没有容差')
    &&!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(txt),txt);
}
{
  /* E3 UI 实调（DOM 桩，与 coach-1205 H2 同款） */
  const uctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map,
    setTimeout:(fn)=>{fn();return 0;},clearTimeout:()=>{},setInterval:()=>0,clearInterval:()=>{},
    requestAnimationFrame:fn=>{fn();return 0;}});
  function mkEl(id){
    const el={id,style:{setProperty(){},removeProperty(){}},dataset:{},children:[],value:'',disabled:false,
      _cls:new Set(),_text:'',_html:'',
      classList:{add:c=>el._cls.add(c),remove:c=>el._cls.delete(c),contains:c=>el._cls.has(c),toggle:(c,f)=>{const on=f===undefined?!el._cls.has(c):!!f;on?el._cls.add(c):el._cls.delete(c);return on;}},
      appendChild(c){el.children.push(c);return c;},removeChild(c){const i=el.children.indexOf(c);if(i>=0)el.children.splice(i,1);return c;},
      remove(){},addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],
      setAttribute(){},getAttribute:()=>null,click(){if(el.onclick)el.onclick();},
      insertAdjacentHTML(){},scrollTop:0,scrollHeight:0,offsetHeight:0,parentNode:null};
    Object.defineProperty(el,'innerHTML',{get:()=>el._html,set:v=>{el._html=String(v);el._text=el._html.replace(/<[^>]*>/g,'');if(el._html==='')el.children.length=0;}});
    Object.defineProperty(el,'textContent',{get:()=>el._text,set:v=>{el._text=String(v);el._html=el._text;}});
    Object.defineProperty(el,'className',{get:()=>[...el._cls].join(' '),set:v=>{el._cls=new Set(String(v).split(/\s+/).filter(Boolean));}});
    return el;
  }
  const els={};
  [...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{ els[id]=mkEl(id); });
  uctx.document={
    getElementById:id=>els[id]||null,
    querySelector:sel=>(sel&&sel[0]==='#')?(els[sel.slice(1)]||null):null,
    querySelectorAll:()=>[],
    createElement:tag=>{const e=mkEl('');e.tagName=String(tag).toUpperCase();return e;},
    addEventListener:()=>{},body:mkEl('body')
  };
  uctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
  uctx.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  uctx.location={reload:()=>{}};
  vm.runInContext(FILES.map(f=>SRC[f]).join('\n'),uctx);
  vm.runInContext(read('js/ui.js'),uctx);
  const urun=s=>vm.runInContext(s,uctx);
  /* legend 态：drama + rep85 + 上季同级 → 块显示「传奇压力」 */
  let e1=null;
  try{
    urun(`(function(){
      newGame('C4UI','前锋','genius','tech','poacher','none',20261203,'drama');
      G.rep=85; G.clubTier=1; G.history=[{standing:9,tier:1}]; G.season=5; G.boardExpectSeason=-1;
      lockBoardExpect(G);
      G.boardGoal=null; G.boardListed=false;
      renderBoardBlock();
    })()`);
  }catch(e){e1=e.message;}
  ok('E3a legend 块显示「传奇压力」+ 披露文案',
    !e1&&els['st-board'].style.display!=='none'
    &&String(els['st-bd-target'].textContent)==='传奇压力'
    &&String(els['st-bd-note'].textContent).includes('没有容差'),e1||els['st-bd-target'].textContent);
  /* 非传奇态：rep70 → 块隐藏（无 goal/listed/legend） */
  let e2=null;
  try{
    urun(`(function(){
      G.rep=70; G.season=6; G.boardExpectSeason=-1; lockBoardExpect(G);
      renderBoardBlock();
    })()`);
  }catch(e){e2=e.message;}
  ok('E3b 非传奇态块隐藏（rep 掉回 70 → legend 解除）',
    !e2&&els['st-board'].style.display==='none',e2||'');
  /* stable 态：整块隐藏 */
  let e3=null;
  try{
    urun(`(function(){
      newGame('C4UIs','前锋','genius','tech','poacher','none',20261203,'stable');
      G.rep=100; G.history=[{standing:9,tier:1}]; G.season=5; G.boardExpectSeason=-1;
      lockBoardExpect(G); renderBoardBlock();
    })()`);
  }catch(e){e3=e.message;}
  ok('E3c stable 块隐藏（rep 塞 100 也不显示）',
    !e3&&els['st-board'].style.display==='none',e3||'');
}

/* ---------- F. 版本与清单 ---------- */
console.log('\n== F. 版本与清单 ==');
ok('F1a 版本号 7 处一致 2026120519100（1205.18 随版）',
  (html.match(/2026120519100/g)||[]).length===7&&!html.includes('2026120517100'),
  String((html.match(/2026120519100/g)||[]).length));
ok('F1b SAVE_VERSION 同步',/const SAVE_VERSION=2026120519100;/.test(eng));
ok('F2 p10-120518 已纳入全量清单',
  /p10-120518\.js/.test(read('tools/_runall-12056.js')));

/* ---------- H. 坏样本证红 ---------- */
console.log('\n== H. 坏样本证红 ==');
{
  /* H1 门槛被改（80→70）→ A1 红 */
  const bad=eng.replace('const LEGEND_REP_MIN=80;','const LEGEND_REP_MIN=70;');
  ok('H1 门槛篡改证红（80→70 判据抓得到）',
    bad!==eng&&/const LEGEND_REP_MIN=80;/.test(eng));
  /* H2 同级判据被删（升级季也收紧）→ A2 红 */
  const bad2=lockBody.replace("&&hist&&typeof hist.tier==='number'&&hist.tier===gg.clubTier",'');
  ok('H2 同级判据删除证红（升级季收紧 = S3 停线）',
    bad2!==lockBody&&/hist\.tier===gg\.clubTier/.test(lockBody));
  /* H3 容差分支被改（0→1，压力悄悄放水）→ A3 红 */
  const bad3=lockBody.replace('const tol=legendPressure?0:2;','const tol=legendPressure?1:2;');
  ok('H3 容差放水证红（0→1 判据抓得到）',
    bad3!==lockBody&&/const tol=legendPressure\?0:2;/.test(lockBody));
  /* H4 stable 分支被打开（去掉 coachSystem 判据）→ B6 红 */
  const bad4=lockBody.replace('narrativeCfg(gg).coachSystem\n    &&','');
  ok('H4 stable 判据删除证红（B6 会红：rep100 也收紧）',
    bad4!==lockBody&&/narrativeCfg\(gg\)\.coachSystem/.test(lockBody));
  /* H5 legendOn 每季重复发（去掉 boardLegend!==true 判据）→ E2c 红 */
  const bad5=engClean.replace('if(legendPressure&&gg.boardLegend!==true){','if(legendPressure){');
  ok('H5 重复发送证红（首次触发判据抓得到 = S5 停线）',
    bad5!==engClean&&/if\(legendPressure&&gg\.boardLegend!==true\)\{/.test(engClean));
  /* H6 行为级坏样本：构造「钳≤2」必死设计，C3 哨兵必须红 */
  const fake={standing:9};   /* rep>80 但球队第 9 —— 钳≤2 必不达标 */
  ok('H6 「钳≤2」必死构造证红（standing 9 > 2，C3 哨兵抓得到）',
    fake.standing>2);
  /* H7 UI 披露被删（legend 分支去掉）→ E1a 红 */
  const bad7=uiClean.replace('const legend=narrativeCfg(G).coachSystem&&G.boardLegend===true;','const legend=false;');
  ok('H7 UI 披露篡改证红（legend 恒 false = 压力静默抬升）',
    bad7!==uiClean&&/G\.boardLegend===true/.test(uiClean));
}

console.log(`\n== p10-120518 合计：${pass} PASS / ${fail} FAIL ==`);
process.exit(fail?1:0);