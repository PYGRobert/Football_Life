/* ============================================================
   足球人生 · 确定性回归套件（P2）
   ------------------------------------------------------------
   依赖种子 RNG（engine.js rnd / mulberry32）：同一个 seed 开档、
   同一串操作，结果必须逐位一致。任何一条 FAIL 都说明有人改动了
   仿真逻辑或随机流 —— 要么是有意的数值调整（更新基线），要么是 bug。

   运行：node tools/regression.js
   覆盖：
     1. 开档确定性（同 seed 两次 newGame 全字段一致）
     2. 单场确定性（同状态 simMatch 两次逐拍一致）
     3. 整季确定性（38 轮训练+比赛+结算，两次全程一致）
     4. 存档往返确定性（读档后续踢与不读档续踢一致）
     5. 战术分支不污染随机流（快照恢复后主流不变）
     6. 旧档迁移补 rngState
     7. 数值护栏（场均进球 / 关键点数量 / starter 换人区间）
     8. 模拟赛季（策略确定性 / 体能预留 / 半场偏好 / 月报跳过）
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const run=s=>vm.runInContext(s,ctx);

/* localStorage mock */
const store={};
ctx.localStorage={getItem:k=>(k in store?store[k]:null),setItem:(k,v)=>{store[k]=String(v);},removeItem:k=>{delete store[k];}};

let pass=0,fail=0;
const ok=(name,cond,detail)=>{ if(cond){pass++;console.log('PASS',name,detail||'');}else{fail++;console.log('FAIL',name,detail||'');} };

/* 整季模拟：返回可比较的摘要字符串（不依赖对象引用） */
const SEASON_SIM=`(function(seed){
  newGame('回归','前锋','hometown','none','poacher','none',seed);
  G.roleId='key'; G.attr.stamina=17;
  viewRound=0;
  const log=[];
  for(let r=0;r<38;r++){
    doTraining('tech','basic',3,[]);
    prepareMatchFitness();
    const fx=genFixture(G)[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++;
    applyWeekResult(m,3);
    log.push([m.score.join('-'),m.rating,m.minutes,m.goals,m.assists,
      G.fitness,G.attr.finishing,G.attr.pace,
      G.pendingReport?1:0].join('|'));
    if(G.pendingReport) G.pendingReport=null;
  }
  return JSON.stringify({
    ca:calcCA(G), value:G.marketValue, rep:G.rep,
    stats:{apps:G.seasonStats.apps,goals:G.seasonStats.goals,assists:G.seasonStats.assists},
    table:G.league.teams.map(t=>t.pts+':'+t.gf+':'+t.ga).join(','),
    rngState:G.rngState, log
  });
})`;

/* ---- 1. 开档确定性 ---- */
run(`var _g1=(function(){newGame('回归','前锋','hometown','none','poacher','none',20261202);
  return JSON.stringify({attr:G.attr,clubIdx:G.clubIdx,potential:G.potential,seed:G.seed,rngState:G.rngState});})()`);
run(`var _g2=(function(){newGame('回归','前锋','hometown','none','poacher','none',20261202);
  return JSON.stringify({attr:G.attr,clubIdx:G.clubIdx,potential:G.potential,seed:G.seed,rngState:G.rngState});})()`);
ok('同 seed 开档逐位一致', run('_g1===_g2'));
run(`var _g3=(function(){newGame('回归','前锋','hometown','none','poacher','none',99);
  return JSON.stringify({attr:G.attr,clubIdx:G.clubIdx,potential:G.potential});})()`);
ok('不同 seed 开档不同', run('_g1!==_g3'));

/* ---- 2. 单场确定性 ---- */
const matchTwice=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',777);
  G.roleId='starter'; G.attr.stamina=17; G.fitness=fitMax(G);
  const snap=G.rngState;
  const a=simMatch(G,'利物浦',true,'normal');
  G.rngState=snap; G.fitness=fitMax(G);
  const b=simMatch(G,'利物浦',true,'normal');
  return JSON.stringify(a.beats)===JSON.stringify(b.beats)
    && JSON.stringify(a.score)===JSON.stringify(b.score)
    && a.rating===b.rating && a.minutes===b.minutes;
})()`);
ok('同状态单场仿真逐拍一致', matchTwice===true);

/* ---- 3. 整季确定性 ---- */
run(`var _s1=${SEASON_SIM}(424242)`);
run(`var _s2=${SEASON_SIM}(424242)`);
ok('38 轮整季两次全程一致', run('_s1===_s2'));
const s1=JSON.parse(run('_s1'));
ok('整季日志非空且含 38 轮', s1.log.length===38);

/* ---- 4. 存档往返确定性：第 10 轮存档 → 读档续踢 vs 不读档续踢 ---- */
const saveDet=run(`(function(){
  function playTo(rounds,seed,saveAt){
    newGame('回归','前锋','hometown','none','poacher','none',seed);
    G.roleId='key'; G.attr.stamina=17; viewRound=0;
    /* 注意：必须初始化全局 fixtures：doTraining 的「赛季已结束」守卫读的是
       fixtures.length，而 newGame 不写它（真实 UI 由 startSeason 写）。
       漏了这行，A 组每周训练都被拒；B 组读档时 restoreSeason 补上了
       fixtures，于是两组从读档那一轮起分叉 —— 旧版 lump-sum 体能一律
       钳到上限，把这个 harness bug 掩盖了，1203.10 按日计算后才暴露。 */
    fixtures=genFixture(G);
    const log=[];
    for(let r=0;r<rounds;r++){
      if(saveAt===r){ G.saveSlot=1; saveGame(1); loadGame(1); }
      doTraining('tech','basic',3,[]);
      prepareMatchFitness();
      const fx=genFixture(G)[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,3);
      log.push(m.score.join('-')+'|'+m.rating+'|'+m.minutes);
      if(G.pendingReport) G.pendingReport=null;
    }
    return log.join(';')+'#'+G.rngState;
  }
  const a=playTo(20,31337,-1);
  const b=playTo(20,31337,10);
  return a===b;
})()`);
ok('读档续踢与不读档逐位一致', saveDet===true);

/* ---- 5. 战术分支不污染主流（playMatch 的快照恢复逻辑） ---- */
const branchDet=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',555);
  G.roleId='key'; G.attr.stamina=17; G.fitness=fitMax(G);
  const mT=simMatch(G,'利物浦',true,'normal');
  const snap=G.rngState;
  /* 模拟 UI：预生成两个战术分支后恢复流状态 */
  simMatch(G,'利物浦',true,'tempo'); G.rngState=snap;
  simMatch(G,'利物浦',true,'cautious'); G.rngState=snap;
  const afterBranch=G.rngState;
  /* 不预生成分支、直接续踢 */
  newGame('回归','前锋','hometown','none','poacher','none',555);
  G.roleId='key'; G.attr.stamina=17; G.fitness=fitMax(G);
  simMatch(G,'利物浦',true,'normal');
  const direct=G.rngState;
  return afterBranch===snap && snap===direct;
})()`);
ok('战术预生成后主流状态不变', branchDet===true);

/* ---- 6. 旧档迁移补 rngState ---- */
const migRng=run(`(function(){
  const S=migrateSave({attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
    attr:{finishing:10,pace:10,stamina:10},xp:{},season:1,age:20,seed:12345});
  const T=migrateSave({attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
    attr:{finishing:10,pace:10,stamina:10},xp:{},season:1,age:20});
  return JSON.stringify({s:S.rngState===12345, t:typeof T.rngState==='number'&&T.rngState>0,
    seedOk:S.seed===12345});
})()`);
const mr=JSON.parse(migRng);
ok('旧档迁移补 seed/rngState', mr.s&&mr.t&&mr.seedOk, migRng);

/* ---- 7. 数值护栏（种子固定下的统计口径） ---- */
const guard=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',8888);
  G.attr.stamina=17;
  /* key 定位踢满全场：关键点应恒为 10（上 5 + 下 5） */
  G.roleId='key';
  let goals=0,keys=0,n=200;
  for(let i=0;i<n;i++){
    G.fitness=fitMax(G);
    const m=simMatch(G,'利物浦',true,'normal');
    goals+=m.score[0]+m.score[1];
    keys+=m.beats.filter(b=>b.type==='key').length;
  }
  /* starter 定位：65~80 计划换人，下半场关键点按在场时长缩放（<10 属正常） */
  G.roleId='starter';
  let subs=[],keysS=0;
  for(let i=0;i<n;i++){
    G.fitness=fitMax(G);
    const m=simMatch(G,'利物浦',true,'normal');
    keysS+=m.beats.filter(b=>b.type==='key').length;
    const p=m.beats.find(b=>b.type==='sub'&&b.why==='计划');
    if(p) subs.push(p.minute);
  }
  return JSON.stringify({gpm:+(goals/n).toFixed(2), kpm:+(keys/n).toFixed(2),
    kpmStarter:+(keysS/n).toFixed(2),
    subMin:Math.min(...subs), subMax:Math.max(...subs),
    subRate:+(subs.length/n).toFixed(2)});
})()`);
const gd=JSON.parse(guard);
ok('场均进球在 2.0~3.4', gd.gpm>=2.0&&gd.gpm<=3.4, guard);
ok('key 定位每场关键点恒为 10', gd.kpm===10, guard);
ok('starter 关键点按在场时长缩放(5~10)', gd.kpmStarter>=5&&gd.kpmStarter<10, guard);
ok('starter 计划换人全部落 65~80', gd.subMin>=65&&gd.subMax<=80&&gd.subRate>=0.9, guard);

/* ============================================================
   8. 模拟赛季（度假模式）
   ------------------------------------------------------------
   策略执行层在 engine.js，UI 只做编排。这里按 runSimSeason 的
   同一套时序复刻主循环，断言：
     · 同 seed + 同策略，两次跑完整季逐位一致
     · 定位纯表现驱动（1202.7：与手动同规则自动升降）
     · 体能预留反解的天数确实达标
     · 半场偏好只在核心定位生效，adaptive 三态正确
     · 月报全部跳过、赛季汇总仍留在成绩单之前
   ============================================================ */
const SIM_SEASON=`(function(seed,planRaw){
  newGame('回归','前锋','hometown','none','poacher','none',seed);
  G.attr.stamina=17; G.fitness=fitMax(G);
  fixtures=genFixture(G); viewRound=0;
  const plan=normalizeSimPlan(planRaw);
  G.simPlan=plan;
  const log=[],roles=[],arch=[];
  let tailSeen=0;
  while(viewRound<fixtures.length){
    roles.push(G.roleId);
    if(G.roundTrained!==viewRound){
      const line=simTrainLine(plan,viewRound);
      const days=simTrainDays(plan,line);
      if(days>0) doTraining(line,'basic',days,[]);
      G.trainPlan={line,nature:'basic',days,picks:[]};
      G.trainLine=line; G.trainNature='basic'; G.trainDays=days; G.planRound=viewRound;
    }
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const days=(G.roundTrained===viewRound)?(G.trainDays||0):0;
    const m=simMatchWithPlan(plan,fx.opp,fx.home);
    viewRound++;
    applyWeekResult(m,days);
    G.matchLog.push({round:viewRound,score:[m.score[0],m.score[1]],rating:m.rating});
    if(G.matchLog.length>12) G.matchLog.shift();
    updateValue(G); checkAchievements({match:m,season:true});
    if(G.pendingReport && !G.pendingReport.seasonTail){
      G.pendingReport.season=G.season;
      arch.push(G.pendingReport);
      G.pendingReport=null;
    }else if(G.pendingReport && G.pendingReport.seasonTail){ tailSeen++; }
    log.push([m.score.join('-'),m.rating,m.minutes,m.goals,m.assists,
      G.fitness,G.attr.finishing,G.attr.pace].join('|'));
  }
  return JSON.stringify({
    ca:calcCA(G), value:G.marketValue, rep:G.rep,
    stats:{apps:G.seasonStats.apps,goals:G.seasonStats.goals,assists:G.seasonStats.assists},
    table:G.league.teams.map(t=>t.pts+':'+t.gf+':'+t.ga).join(','),
    rngState:G.rngState, arch:arch.length, tailSeen, roles, log
  });
})`;

/* ---- 8a. 同策略两次模拟逐位一致 ---- */
run(`var _p1=${SIM_SEASON}(20261202,{line:'avg',fit:'balance',half:'adaptive'})`);
run(`var _p2=${SIM_SEASON}(20261202,{line:'avg',fit:'balance',half:'adaptive'})`);
ok('同 seed 同策略整季模拟逐位一致', run('_p1===_p2'));
const p1=JSON.parse(run('_p1'));
ok('模拟跑满 38 轮', p1.log.length===38, 'rounds='+p1.log.length);

/* ---- 8b. 策略差异必须真的改变结果（不是摆设） ---- */
run(`var _p3=${SIM_SEASON}(20261202,{line:'tech',fit:'full',half:'normal'})`);
ok('不同策略产生不同整季结果', run('_p1!==_p3'));

/* ---- 8c. 月报跳过 + 赛季汇总时序 ---- */
ok('模拟期间月报全部跳过不弹(9 份)', p1.arch===9, 'arch='+p1.arch);
ok('赛季训练汇总仍在成绩单之前弹出', p1.tailSeen===1, 'tailSeen='+p1.tailSeen);

/* ---- 8d. 定位纯表现驱动（1202.7：替代旧意愿制断言） ----
   连续 3 场达标升一档（1204.8c：升先发 6.5 / 升核心 7.0）；连续 5 场 <6.0 降一档；变动后 3 轮冷却。 */
const roleDrive=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',4242);
  fixtures=genFixture(G); viewRound=0;
  /* 从有用一员起步，连续 3 场 7.0 → 升常规先发 */
  G.roleId='squad'; G.lowStreakLog=[7.0,7.0,7.0]; G.roleChangeCd=0;
  const up1=checkRoleChange(G);
  const afterUp1=G.roleId;
  /* 冷却期内不再变动 */
  G.lowStreakLog=[7.0,7.0,7.0];
  const duringCd=checkRoleChange(G);
  /* 冷却结束再攒 3 场高分 → 升核心 */
  G.roleChangeCd=0; G.lowStreakLog=[7.0,7.0,7.0];
  const up2=checkRoleChange(G);
  const afterUp2=G.roleId;
  /* 核心连续 5 场 <6.0 → 降常规先发 */
  G.roleChangeCd=0; G.lowStreakLog=[5.5,5.5,5.5,5.5,5.5];
  const down1=checkRoleChange(G);
  const afterDown=G.roleId;
  /* 4 场低分不降（窗口不足） */
  G.roleChangeCd=0; G.lowStreakLog=[5.5,5.5,5.5,5.5];
  const noDown=checkRoleChange(G);
  return JSON.stringify({up1:!!up1,afterUp1,duringCd:!!duringCd,
    up2:!!up2,afterUp2,down1:!!down1,afterDown,noDown:!!noDown,
    talkCleared:G.roleTalk===null||typeof G.roleTalk==='object'});
})()`);
const rd=JSON.parse(roleDrive);
ok('连续 3 场 7.0+ 升一档（squad→starter）', rd.up1&&rd.afterUp1==='starter', roleDrive);
ok('冷却期内不再变动', rd.duringCd===false, roleDrive);
ok('冷却后再 3 场高分升核心（starter→key）', rd.up2&&rd.afterUp2==='key', roleDrive);
ok('核心连续 5 场 <6.0 降回先发', rd.down1&&rd.afterDown==='starter', roleDrive);
ok('4 场低分不触发降级（窗口不足）', rd.noDown===false, roleDrive);

/* ---- 8d2. 1204.8c 升级门槛按目标档位分化（用户定案）----
   升常规先发 6.5 / 升核心 7.0。旧版统一 7.0 把均分 6.8 的 5★
   替补卡死在有用一员（替补时间短评分吃亏，凑不出三连 7.0）。 */
const roleGate=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',4243);
  fixtures=genFixture(G); viewRound=0;
  /* squad 连续 3 场 6.5 → 升 starter（新门槛） */
  G.roleId='squad'; G.lowStreakLog=[6.5,6.6,6.5]; G.roleChangeCd=0;
  const up65=!!checkRoleChange(G); const after65=G.roleId;
  /* starter 连续 3 场 6.5 → 不升核心（核心仍要 7.0） */
  G.roleChangeCd=0; G.lowStreakLog=[6.5,6.6,6.5];
  const no65=!!checkRoleChange(G); const afterNo65=G.roleId;
  /* starter 连续 3 场 7.0 → 升核心 */
  G.roleChangeCd=0; G.lowStreakLog=[7.0,7.1,7.0];
  const up70=!!checkRoleChange(G); const after70=G.roleId;
  /* squad 连续 3 场 6.4 → 不升（差 0.1 也不行，门槛是硬的） */
  G.roleId='squad'; G.roleChangeCd=0; G.lowStreakLog=[6.4,6.4,6.4];
  const no64=!!checkRoleChange(G);
  /* 中间夹一场低分 → 三连断掉不升 */
  G.roleChangeCd=0; G.lowStreakLog=[6.8,6.2,6.9];
  const broken=!!checkRoleChange(G);
  return JSON.stringify({up65,after65,no65,afterNo65,up70,after70,no64,broken,
    minTable:ROLE_UP_MIN});
})()`);
const rg=JSON.parse(roleGate);
ok('squad 连续 3 场 ≥6.5 升常规先发（1204.8c 新门槛）', rg.up65&&rg.after65==='starter', roleGate);
ok('starter 连续 3 场 6.5 不升核心（核心门槛仍 7.0）', rg.no65===false&&rg.afterNo65==='starter', roleGate);
ok('starter 连续 3 场 ≥7.0 升核心', rg.up70&&rg.after70==='key', roleGate);
ok('squad 连续 3 场 6.4 不升（门槛是硬的）', rg.no64===false, roleGate);
ok('三连中间夹低分不升（连续性语义不变）', rg.broken===false, roleGate);
ok('ROLE_UP_MIN 表：starter 6.5 / key 7.0', rg.minTable.starter===6.5&&rg.minTable.key===7.0, roleGate);

/* ---- 8e. 体能分配（1203.21：模拟入口关闭选项，一律专注比赛） ----
   引擎内部保留三档算法（手动玩法/探针仍可用），但 normalizeSimPlan
   强制 fit='focus' —— 旧档 full/balance/rest 全部迁移到专注比赛。
   这里直接构造 plan 对象验证三档算法本身没坏，再验证归一化强制。 */
const fitRes=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',31337);
  G.attr.stamina=17; G.fitness=fitMax(G);
  fixtures=genFixture(G); viewRound=0;
  const out={};
  ['tech','mind','body'].forEach(line=>{
    ['full','balance','focus'].forEach(fit=>{
      const plan={line,fit,half:'normal',stop:true};   /* 绕过归一化，直测算法 */
      const d=simTrainDays(plan,line);
      const pv=weekFitnessPreview(findTrainModule(line,'basic'),d,{stopAt:'league'});
      out[line+'_'+fit]={days:d,after:pv.afterPct};
    });
  });
  /* 低体能状态（50%）：专注比赛档必须真的减天数，否则反解形同虚设 */
  G.fitness=Math.round(fitMax(G)*0.5);
  const low={};
  ['tech','mind','body'].forEach(line=>{
    ['full','balance','focus'].forEach(fit=>{
      const plan={line,fit,half:'normal',stop:true};
      const d=simTrainDays(plan,line);
      const pv=weekFitnessPreview(findTrainModule(line,'basic'),d,{stopAt:'league'});
      low[line+'_'+fit]={days:d,after:pv.afterPct};
    });
  });
  /* 双赛周：把 viewRound 移到一个真实双赛周，三档上限自动缩到 3 */
  let dw=-1;
  for(let w=1;w<=38;w++){ if(isDoubleWeek(w,G)){ dw=w; break; } }
  const dbl={};
  if(dw>0){
    const sv=viewRound, sc=G.doubleWeekCache, svl=G.doubleWeekValue;
    viewRound=dw-1; G.doubleWeekCache=-1; G.fitness=fitMax(G);
    ['full','balance','focus'].forEach(fit=>{
      dbl[fit]=simTrainDays({line:'tech',fit,half:'normal',stop:true},'tech');
    });
    viewRound=sv; G.doubleWeekCache=sc; G.doubleWeekValue=svl;
  }
  /* 1203.21：归一化强制 focus —— 任何输入（含旧档 full/balance/rest/非法值）
     出来的 plan.fit 都必须是 focus */
  const forced=['full','balance','rest','focus','???',undefined].map(f=>
    normalizeSimPlan({line:'tech',fit:f}).fit);
  return JSON.stringify({out,low,dbl,forced});
})()`);
const frAll=JSON.parse(fitRes), fr=frAll.out, frLow=frAll.low, frDbl=frAll.dbl;
/* 全力 = 练满 5 天；平衡 = 休息 1 天 = 4 天；专注比赛 = 满血开场（after≥100） */
const fullOk=['tech','mind','body'].every(l=>fr[l+'_full'].days===5);
const balOk=['tech','mind','body'].every(l=>fr[l+'_balance'].days===4);
const focusOk=['tech','mind','body'].every(l=>fr[l+'_focus'].after>=100);
ok('全力档练满 5 天', fullOk, fitRes);
ok('平衡档休息 1 天（练 4 天）', balOk, fitRes);
ok('专注比赛档满血开场（≥100%）', focusOk, fitRes);
/* 低体能下专注比赛档减天数（full/balance 是固定天数，不受体能影响） */
const lowFocusCut=['tech','mind','body'].every(l=>frLow[l+'_focus'].days<=fr[l+'_focus'].days);
ok('低体能下专注比赛档减天数', lowFocusCut, JSON.stringify(frLow));
/* 三档语义：全力恒 5 / 平衡恒 4（固定休息 1 天）/ 专注比赛按体能反解。
   满血时专注比赛也能练满 5（体能充裕，「保持100%」不限制训练量）——
   这是正确行为，不是旋钮塌缩：三档的区别在低体能/双赛周才显现。 */
const tierDiffOk=['tech','mind','body'].every(l=>
  fr[l+'_full'].days===5 && fr[l+'_balance'].days===4 && fr[l+'_focus'].days<=5);
ok('满体能下全力5/平衡4/专注≤5', tierDiffOk, JSON.stringify(fr));
/* 低体能下专注比赛档必须比全力练得少（反解真的在起作用） */
const focusVsFull=['tech','mind','body'].every(l=>frLow[l+'_focus'].days<frLow[l+'_full'].days);
ok('低体能下专注比赛比全力练得少', focusVsFull, JSON.stringify(frLow));
/* 双赛周三档上限缩到 3：全力 3 / 平衡 2 / 专注 ≤3 */
const dblOk=frDbl.full===3&&frDbl.balance===2&&frDbl.focus<=3;
ok('双赛周三档上限自动缩到 3（3/2/≤3）', dblOk, JSON.stringify(frDbl));
/* 1203.21：模拟入口强制专注比赛 —— 任何 fit 输入归一化后都是 focus */
ok('normalizeSimPlan 强制 fit=focus（full/balance/rest/非法值全迁移）',
  frAll.forced.every(f=>f==='focus'), JSON.stringify(frAll.forced));

/* ---- 8f. 半场偏好：非核心无话语权 + adaptive 三态 ---- */
const halfTac=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',555);
  const plan=normalizeSimPlan({half:'adaptive'});
  G.roleId='starter';
  const nonKey=[simHalfTactic(plan,[0,2]),simHalfTactic(plan,[2,0]),simHalfTactic(plan,[1,1])];
  G.roleId='key';
  const behind=simHalfTactic(plan,[0,2]), ahead=simHalfTactic(plan,[2,0]), level=simHalfTactic(plan,[1,1]);
  const fixed=simHalfTactic(normalizeSimPlan({half:'cautious'}),[0,3]);
  return JSON.stringify({nonKey,behind,ahead,level,fixed});
})()`);
const ht=JSON.parse(halfTac);
ok('非核心定位半场恒为 normal', ht.nonKey.every(t=>t==='normal'), halfTac);
ok('adaptive：落后压上/领先收着/平局维持',
  ht.behind==='tempo'&&ht.ahead==='cautious'&&ht.level==='normal', halfTac);
ok('固定偏好优先于比分', ht.fixed==='cautious', halfTac);

/* ---- 8g. 策略只覆盖一季 + 旧档迁移 ---- */
const planLife=run(`(function(){
  const S=migrateSave({attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
    attr:{finishing:10,pace:10,stamina:10},xp:{},season:1,age:20,seed:7,
    simPlan:{line:'mind',fit:'rest',role:'bench',half:'adaptive'}});
  const bad=migrateSave({attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
    attr:{finishing:10,pace:10,stamina:10},xp:{},season:1,age:20,seed:7,
    simPlan:{line:'???',fit:'???',role:'???',half:'???'}});
  /* 1202.5：旧档里的 reportArchive 残留应被清掉（生涯归档已移除） */
  const old=migrateSave({attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
    attr:{finishing:10,pace:10,stamina:10},xp:{},season:1,age:20,seed:7,
    reportArchive:[{idx:1}]});
  /* 1202.7：旧档 simPlan 里的 role（定位意愿）字段应被丢弃 */
  return JSON.stringify({kept:S.simPlan, archGone:!('reportArchive' in old),
    roleGone:!('role' in S.simPlan), fallback:bad.simPlan});
})()`);
const pl=JSON.parse(planLife);
ok('旧档 simPlan 归一化保留（rest→focus 迁移）', pl.kept&&pl.kept.line==='mind'&&pl.kept.fit==='focus', planLife);
ok('非法 simPlan 回落到默认（1203.21：fit 恒 focus）', pl.fallback&&pl.fallback.line==='avg'&&pl.fallback.fit==='focus', planLife);
ok('旧档 reportArchive 残留被清除', pl.archGone===true, planLife);
ok('旧档 simPlan 定位意愿字段被丢弃', pl.roleGone===true, planLife);

/* ============================================================
   9. 1202.4 修复批
   ------------------------------------------------------------
     · 整季成长报告：seasonTail 覆盖 1~38 轮（不是只补最后两周）
     · 报价定位整体下调一级：任何报价都不承诺核心球员
     · 球队名一致性：随队升降级后 myClubName 与积分榜同名
   ============================================================ */

/* ---- 9a. 整季成长报告覆盖全季 ---- */
const seasonRep=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',6060);
  G.roleId='key'; G.attr.stamina=17;
  fixtures=genFixture(G); viewRound=0;
  let tail=null,months=0;
  for(let r=0;r<38;r++){
    doTraining('tech','basic',3,[]);
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++; applyWeekResult(m,3);
    if(G.pendingReport){
      if(G.pendingReport.seasonTail) tail=G.pendingReport; else months++;
      G.pendingReport=null;
    }
  }
  return JSON.stringify({months, from:tail&&tail.fromRound, to:tail&&tail.toRound,
    days:tail&&tail.days, apps:tail&&tail.apps, season:tail&&tail.season,
    growthLen:tail?tail.growth.length:-1,
    xpTotal:tail&&tail.xpTotal, logDays:G.seasonLog.days});
})()`);
const sr=JSON.parse(seasonRep);
ok('整季报告：9 月报 + 1 整季报告', sr.months===9&&sr.from===1&&sr.to===38, seasonRep);
ok('整季报告含全季 114 天训练 / 38 场', sr.days===114&&sr.apps===38&&sr.logDays===114, seasonRep);
ok('整季报告带赛季号与成长明细', sr.season===1&&sr.growthLen>=0&&sr.xpTotal>0, seasonRep);

/* ---- 9b. 1204.3：被动报价市场整体移除（购买报价模块下线） ----
   旧版此处锁「卖方市场地位保底/跳高降档」，那些函数（genOffers/marketRole/
   offerRole 等）已随模块删除。现在锁：生成器不存在 + 结算不产生外部报价。 */
const marketGone=run(`(function(){
  const gone=['genOffers','genEliteBid','genChampionBid','genHeadlinerBids',
    'genUpgradeOffer','genSellOffers','marketRole','offerRole','offerRoleDown','pickClubIdx','seasonFate']
    .every(n=>{try{eval(n);return false;}catch(e){return true;}});
  newGame('回归','前锋','hometown','none','poacher','none',7070);
  G.season=3; G.marketValue=5000; G.salary=200; G.roleId='key'; G.contractYears=3;
  G.league.teams.forEach((t,i)=>{t.pts=i===G.clubIdx?114:0; t.gf=80; t.ga=10; t.pl=38;});
  G.seasonStats.apps=32; G.seasonStats.ratings=new Array(32).fill(7.6);
  G.seasonStats.goals=30; G.seasonStats.assists=12; G.seasonStats.impact=50;
  advanceSeason();
  return JSON.stringify({gone, ext:G.offers.filter(o=>o.kind!=='renew').length,
    total:G.offers.length});
})()`);
const mg=JSON.parse(marketGone);
ok('被动报价生成器与命运事件函数全部移除', mg.gone===true, marketGone);
ok('S 级夺冠赛季结算也不产生外部报价（合同未到期）', mg.ext===0&&mg.total===0, marketGone);

/* ---- 9c. 球队名一致性：升降级后 myClubName == 积分榜我队名 ---- */
const clubSync=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',8080);
  /* 构造升级：把名次压到第 1（tier>1 必升） */
  const before=myClubName(G);
  const tierBefore=G.clubTier;
  /* 直接走 advanceSeason 的升级分支：伪造积分榜排名 */
  G.league.teams.forEach((t,i)=>{t.pts=i===G.clubIdx?114:0; t.gf=i===G.clubIdx?80:10; t.ga=i===G.clubIdx?10:60; t.pl=38;});
  G.seasonStats.apps=30; G.seasonStats.ratings=new Array(30).fill(7.0);
  G.seasonStats.goals=20; G.seasonStats.assists=8;
  const res=advanceSeason();
  const promoted=!!res.summary.promoted;
  const after=myClubName(G);
  const tableMe=G.league.teams[G.clubIdx].name;
  /* 静态池在新级别随机索引上的名字（旧 bug 的来源） */
  const poolName=clubName(G.clubTier,G.clubIdx);
  return JSON.stringify({promoted, tierBefore, tierAfter:G.clubTier,
    before, after, tableMe, poolName,
    consistent:after===tableMe, identityKept:after===before});
})()`);
const cs=JSON.parse(clubSync);
ok('升级后 myClubName 与积分榜我队同名', cs.promoted&&cs.consistent, clubSync);
ok('随队升级保留球队身份名（不随索引漂移）', cs.identityKept, clubSync);

/* ============================================================
   10. 1202.5 修复批
   ------------------------------------------------------------
     · 报价方向与表现挂钩：hot→高级别/同级上游+溢价，cold→低级别+折价
     · 转入新球队不能立即选核心（perfAvg 回退漏洞）
     · 无变动不产生转会新闻；advanceSeason 清旧新闻
     · 生涯成长报告归档移除（reportArchive 链路清干净）
   ============================================================ */

/* ---- 10a. marketForm 表现画像口径 ---- */
const mf=run(`JSON.stringify([
  marketForm({apps:20,avgRating:6.8}),
  marketForm({apps:3,avgRating:7.5}),
  marketForm({apps:20,avgRating:5.5}),
  marketForm({apps:20,avgRating:6.1}),
  marketForm({apps:0,avgRating:0})
])`);
ok('marketForm：hot/cold/cold/warm/warm',
  JSON.parse(mf).join(',')==='hot,cold,cold,warm,warm', mf);

/* ---- 10b. 1204.3：合同到期 → 只有母队续约，不再有外部市场 ----
   1204.4：周薪上限改随俱乐部财力（clubTopPay），英甲顶薪仅 32~60 千欧。
   旧版预设 salary=100 已超出该级财力，advanceSeason 里的 updateValue
   会把它压到顶薪 —— 于是「续约涨薪 > 100」的前提不再成立。
   改为：先让引擎按新财力定薪，再以**那个值**为基准断言续约涨薪。
   这既保住「续约必涨薪」的语义，也顺带锁住「薪水不超俱乐部财力」。 */
const renewOnly=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',9090);
  /* 1204.8 薪资合同化：预设 salary=100 会被「降级兜底」压到本级顶薪 45，
     于是画像变成**已顶薪**，续约报价再被帽子钳回 45 → 涨不动。
     那是正确行为（顶薪球员在本队确实没有加薪空间，只能转会）。
     这里改用未顶薪的合同（20 / 帽 45），测「续约必涨薪」的真实语义。 */
  G.clubTier=3; G.clubIdx=8; G.marketValue=2000; G.salary=20; G.roleId='key';
  G.contractYears=1;   /* 结算后到期 */
  G.league=createLeague(3,8,null,calcCA(G));
  G.seasonStats.apps=30; G.seasonStats.ratings=new Array(30).fill(7.2);
  G.seasonStats.goals=24; G.seasonStats.assists=10; G.seasonStats.impact=45;
  advanceSeason();
  const renew=G.offers.filter(o=>o.kind==='renew');
  const cap=clubTopPay(G);
  return JSON.stringify({total:G.offers.length, renewN:renew.length,
    role:renew[0]&&renew[0].role, salaryUp:renew[0]&&renew[0].salary>G.salary,
    withinCap:G.salary<=cap+1e-9, cap:cap, salary:G.salary,
    club:renew[0]&&renew[0].club===myClubName(G)});
})()`);
const ro=JSON.parse(renewOnly);
ok('到期结算只有 1 份母队续约（无外部报价）', ro.total===1&&ro.renewN===1, renewOnly);
ok('续约保留现定位且涨薪、俱乐部为母队',
  ro.role==='核心球员'&&ro.salaryUp===true&&ro.club===true, renewOnly);
ok('1204.4 周薪不超俱乐部财力上限（小球队给不起高薪）',
  ro.withinCap===true, `英甲顶薪 ${ro.cap} / 实际 ${ro.salary}`);

/* ---- 10c. 转会 vs 留队（1202.7 重写）：承诺即起点 / 留队保留身份 ----
   谈判层（coachOptions / cycleRatings / coachRoleStale）已整体移除。 */
const freshKey=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',9191);
  G.season=3; G.roleId='key'; G.perfAvg=7.2;
  G.lowStreakLog=[7.0,7.1,7.2]; G.roleChangeCd=2;
  /* ① 同级转会：报价承诺常规先发 → 起始定位就是常规先发 */
  G.offers=[{kind:'approach',club:'测试城',tier:G.clubTier,clubIdx:(G.clubIdx+1)%20,
    band:'safe',role:ROLE_PLAN.starter.name,salary:60,years:3}];
  acceptOffer(0);
  const moved={role:G.roleId,perfAvg:G.perfAvg,logLen:G.lowStreakLog.length,
    cd:G.roleChangeCd,talk:G.roleTalk};
  /* ② 在新球队踢出 3 场 7.0 → 纯表现驱动升回核心 */
  G.lowStreakLog=[7.0,7.0,7.0];
  const talk=checkRoleChange(G);
  const climbed={role:G.roleId,dir:talk&&talk.dir,to:talk&&talk.to};
  /* ③ 留队续约：核心身份原样保留，不重置表现窗 */
  newGame('回归','前锋','hometown','none','poacher','none',9192);
  G.roleId='key'; G.perfAvg=7.2; G.lowStreakLog=[7.0,7.1,7.2];
  G.offers=[{kind:'renew',club:myClubName(G),tier:G.clubTier,clubIdx:G.clubIdx,
    band:'title',role:ROLE_PLAN.starter.name,salary:90,years:4,renew:true}];
  acceptOffer(0);
  const stayed={role:G.roleId,perfAvg:G.perfAvg,logLen:G.lowStreakLog.length,
    newsKind:G.lastTransferNews&&G.lastTransferNews.kind,
    newsSub:G.lastTransferNews&&G.lastTransferNews.sub};
  return JSON.stringify({moved,climbed,stayed,keyName:ROLE_PLAN.key.name});
})()`);
const fk=JSON.parse(freshKey);
ok('转会起始定位=报价承诺，表现窗/冷却/待弹谈话清零',
  fk.moved.role==='starter'&&fk.moved.perfAvg===0&&fk.moved.logLen===0
  &&fk.moved.cd===0&&fk.moved.talk===null, freshKey);
ok('新球队连续 3 场 7.0 后纯表现升回核心',
  fk.climbed.role==='key'&&fk.climbed.dir==='up', freshKey);
ok('留队续约保留核心身份（不按报价重设、不清表现）',
  fk.stayed.role==='key'&&fk.stayed.perfAvg===7.2&&fk.stayed.logLen===3, freshKey);
ok('续约新闻写当前定位而非报价定位',
  fk.stayed.newsKind==='renew'&&String(fk.stayed.newsSub).indexOf(fk.keyName)>=0, freshKey);

/* ---- 10d. 无变动不产生新闻 + 赛季结算清旧新闻 ---- */
const newsGate=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',9292);
  /* 构造一份续约报价并接受 → 应有新闻 */
  G.offers=[{kind:'renew',club:myClubName(G),tier:G.clubTier,clubIdx:G.clubIdx,
    band:'safe',role:ROLE_PLAN.starter.name,salary:40,years:3,renew:true}];
  acceptOffer(0);
  const hasNews=!!(G.lastTransferNews&&G.lastTransferNews.kind==='renew');
  /* 拒绝报价（stay 路径在 UI）：引擎侧 advanceSeason 必须清掉旧新闻 */
  G.seasonStats.apps=20; G.seasonStats.ratings=new Array(20).fill(6.1);
  G.league.teams.forEach((t,i)=>{t.pts=40; t.gf=30; t.ga=30; t.pl=38;});
  advanceSeason();
  const cleared=G.lastTransferNews===null;
  return JSON.stringify({hasNews,cleared});
})()`);
const ng=JSON.parse(newsGate);
ok('接受续约产生续约新闻（kind=renew）', ng.hasNews===true, newsGate);
ok('advanceSeason 清掉上一休赛期新闻', ng.cleared===true, newsGate);

/* ---- 10e. 生涯归档移除：newGame 不再带 reportArchive ---- */
const noArch=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','none',9393);
  return JSON.stringify({gone:!('reportArchive' in G),
    newsNull:G.lastTransferNews===null});
})()`);
const na=JSON.parse(noArch);
ok('newGame 无 reportArchive 字段', na.gone===true, noArch);
ok('newGame 初始无转会新闻', na.newsNull===true, noArch);

/* ============================================================
   11. 1202.6 需求批
   ------------------------------------------------------------
     · 租借逻辑整体移除（onLoan/loan/return 全链路）
     · 边缘球员移除，三档定位（squad/starter/key）
     · 报价上限 10；S 级越级求购（tier-2 保级队，定位有用一员）
     · 开局三身份（1204.8b 定位分化）：天才少年 17 有用一员 / 豪门弃子 20 英甲常规先发 / 中流砥柱 24 英冠中游核心
     · 定位球「不参与」移除
   ============================================================ */

/* ---- 11a. 三档定位 + 无租借字段 ---- */
const roleThree=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','taker',11001);
  return JSON.stringify({
    order:ROLE_ORDER.join(','),
    planKeys:Object.keys(ROLE_PLAN).sort().join(','),
    noLoan:!('onLoan' in G), noParent:!('parentClub' in G),
    spTask:G.spTask
  });
})()`);
const r3=JSON.parse(roleThree);
ok('ROLE_ORDER 三档 squad/starter/key', r3.order==='squad,starter,key', roleThree);
ok('ROLE_PLAN 无 fringe', r3.planKeys==='key,squad,starter', roleThree);
ok('newGame 无 onLoan/parentClub', r3.noLoan&&r3.noParent, roleThree);
ok('定位球默认主罚手（无不参与）', r3.spTask==='taker', roleThree);

/* ---- 11b. 三身份年龄/级别/定位 ---- */
const origins=run(`(function(){
  const out={};
  ['genius','youth','hometown'].forEach(id=>{
    newGame('回归','前锋',id,'none','poacher','taker',11002);
    out[id]={age:G.age,tier:G.clubTier,idx:G.clubIdx,role:G.roleId,
      name:ORIGIN_OPTIONS.find(o=>o.id===id).name};
  });
  return JSON.stringify(out);
})()`);
const og=JSON.parse(origins);
ok('天才少年 17 岁第 5 级有用一员（1204.8b：CA2★ 配替补起步）', og.genius.age===17&&og.genius.tier===5&&og.genius.role==='squad'&&og.genius.name==='天才少年', origins);
ok('豪门弃子 20 岁第 3 级常规先发', og.youth.age===20&&og.youth.tier===3&&og.youth.role==='starter'&&og.youth.name==='豪门弃子', origins);
ok('中流砥柱 24 岁英冠中游核心球员（1204.8b：即战核心）', og.hometown.age===24&&og.hometown.tier===2&&og.hometown.role==='key'&&og.hometown.name==='中流砥柱'&&og.hometown.idx>=6&&og.hometown.idx<=13, origins);

/* ---- 11c. （1204.3 移除：S 级越级求购随被动市场下线，见 9b 移除锁） ---- */

/* ---- 11d. 旧档迁移：fringe→squad / 租借清理 / spTask none→taker ---- */
const mig1206=run(`(function(){
  const base={attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
    attr:{finishing:10,pace:10,stamina:10},xp:{},season:2,age:22,seed:7};
  const S=migrateSave(Object.assign({},base,{roleId:'fringe',spTask:'none',
    onLoan:{tier:2,idx:3},parentClub:{tier:2,idx:3},contractYears:0,
    offers:[{kind:'loan',club:'A',tier:4,clubIdx:1},{kind:'return',club:'B',tier:2,clubIdx:3},
            {kind:'contract',club:'C',tier:3,clubIdx:9}]}));
  return JSON.stringify({role:S.roleId, sp:S.spTask,
    loanGone:!S.onLoan, parentGone:!('parentClub' in S),
    offers:S.offers.map(o=>o.kind).join(','), years:S.contractYears});
})()`);
const m6=JSON.parse(mig1206);
ok('旧档 fringe 并入 squad', m6.role==='squad', mig1206);
ok('旧档 spTask none 转 taker', m6.sp==='taker', mig1206);
ok('旧档租借身份/母队清除', m6.loanGone&&m6.parentGone, mig1206);
ok('旧档 loan/return/contract 报价全部过滤（1204.3 只留 renew/approach）', m6.offers==='', mig1206);
const mig12043=run(`(function(){
  const base={attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
    attr:{finishing:10,pace:10,stamina:10},xp:{},season:2,age:22,seed:7};
  const S=migrateSave(Object.assign({},base,{offers:[
    {kind:'contract',club:'A',tier:3,clubIdx:1},{kind:'upgrade',club:'B',tier:2,clubIdx:3},
    {kind:'sell',club:'C',tier:4,clubIdx:9},{kind:'renew',club:'D',tier:3,clubIdx:5,renew:true},
    {kind:'approach',club:'E',tier:1,clubIdx:2,interest:75}]}));
  return JSON.stringify(S.offers.map(o=>o.kind));
})()`);
ok('旧档只保留 renew/approach 报价', mig12043==='["renew","approach"]', mig12043);
ok('租借中旧档转永久球员保合同', m6.years>=1, mig1206);

/* ---- 11e. 1204.3：现存报价通道只有 renew/approach ---- */
const noLoanKind=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','taker',11004);
  G.clubTier=3; G.clubIdx=8; G.marketValue=1000; G.salary=30;
  const kinds=new Set();
  const r=approachClub(G,1,2);
  G.offers.forEach(o=>kinds.add(o.kind));
  G.offers.push({kind:'renew',club:myClubName(G),tier:3,clubIdx:8,renew:true});
  G.offers.forEach(o=>kinds.add(o.kind));
  return JSON.stringify({kinds:[...kinds].sort().join(','),
    noLoan:!kinds.has('loan'), noReturn:!kinds.has('return'),
    noPassive:!kinds.has('contract')&&!kinds.has('upgrade')&&!kinds.has('sell'),
    approachOk:r.ok===true});
})()`);
const nlk=JSON.parse(noLoanKind);
ok('报价通道无 loan/return/被动 kinds', nlk.noLoan&&nlk.noReturn&&nlk.noPassive, noLoanKind);
ok('示好通道正常产生报价', nlk.approachOk===true, noLoanKind);

/* ============================================================
   12. 1202.7 需求批
   ------------------------------------------------------------
     · 定位纯表现驱动（谈判层移除）+ 主教练谈话事件取出即清
     · 报价现实化：地位保底 / 荣誉加成（夺冠+A 级）/ 宁为鸡头通道
     · 外部报价上限 10（续约不占额度）
     · 旧档谈判字段迁移清理
   ============================================================ */

/* ---- 12a. 赛季评级口径：S ≥0.82 / A 0.64~0.82 ---- */
const gradeGate=run(`(function(){
  const mk=(impact,avg)=>({apps:30,impact,avgRating:avg,position:'前锋'});
  /* 1203：前锋满额 impact=50（三次校准后真实产出定价）：
     impScore=1 → 0.4；1203.16：评分分满额 7.6→7.4，ratingScore=(avg-6)/1.4 */
  const a=mk(50,6.7);      /* 0.4+0.3=0.70 → A */
  const s=mk(50,7.4);      /* 0.4+0.6=1.00 → S */
  const b=mk(25,6.35);     /* 0.2+0.15=0.35 → 非 A 非 S */
  return JSON.stringify({
    aScore:Math.round(seasonGradeScore(a)*100)/100,
    sScore:Math.round(seasonGradeScore(s)*100)/100,
    aIsA:isAGradeSeason(a), aIsS:isSGradeSeason(a),
    sIsS:isSGradeSeason(s), sIsA:isAGradeSeason(s),
    bNeither:!isAGradeSeason(b)&&!isSGradeSeason(b),
    zero:seasonGradeScore({apps:0,impact:0,avgRating:0,position:'前锋'})
  });
})()`);
const gg=JSON.parse(gradeGate);
ok('A 级赛季口径 0.64~0.82（满贡献 6.7 分 = 0.70）',
  gg.aScore===0.7&&gg.aIsA===true&&gg.aIsS===false, gradeGate);
ok('S 级赛季口径 ≥0.82', gg.sScore===1&&gg.sIsS===true&&gg.sIsA===false, gradeGate);
ok('B 级以下不触发荣誉市场', gg.bNeither===true&&gg.zero===0, gradeGate);

/* ---- 12b~12d. （1204.3 移除：荣誉求购/宁为鸡头/10 家上限随被动市场下线）
   替代锁：示好报价与母队续约可并存，接受一份不影响另一份的生成路径。 ---- */
const coexist=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','taker',12001);
  G.clubTier=1; G.clubIdx=0; G.season=3; G.roleId='key';
  G.league=createLeague(1,0,null,calcCA(G));
  G.clubName=G.league.teams[0].name;
  G.marketValue=4000; G.salary=180; G.contractYears=1;
  G.seasonStats.apps=32; G.seasonStats.ratings=new Array(32).fill(7.6);
  G.seasonStats.goals=26; G.seasonStats.assists=10; G.seasonStats.impact=50;
  advanceSeason();   /* 到期 → 母队续约 */
  const renewN=G.offers.filter(o=>o.kind==='renew').length;
  /* 再主动示好一家英超争冠队（5★ 画像兴趣足够） */
  ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=19;});
  const r=approachClub(G,1,1);
  const apN=G.offers.filter(o=>o.kind==='approach').length;
  return JSON.stringify({renewN, apN, ok:r.ok, interest:r.interest,
    total:G.offers.length, firstKind:G.offers[0].kind});
})()`);
const cx=JSON.parse(coexist);
ok('母队续约与示好报价并存（续约不被示好冲掉）',
  cx.renewN===1&&cx.ok===true&&cx.apN===1&&cx.total===2, coexist);
ok('示好报价插到最前（主动出击优先处理）', cx.firstKind==='approach', coexist);

/* ---- 12e. 谈话事件取出即清 + 旧档谈判字段迁移 ---- */
const talkMig=run(`(function(){
  newGame('回归','前锋','hometown','none','poacher','taker',12004);
  G.roleId='squad'; G.lowStreakLog=[7.2,7.1,7.0];
  const t1=checkRoleChange(G);
  const first=takeRoleTalk(G);
  const second=takeRoleTalk(G);
  const base={attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
    attr:{finishing:10,pace:10,stamina:10},xp:{},season:4,age:25,seed:9,
    roleId:'key',cycleRatings:[7,7,7],coach:{mood:2},coachCycle:1,
    coachRoleStale:true,roleDemoted:true};
  const S=migrateSave(base);
  return JSON.stringify({changed:!!t1, role:G.roleId,
    firstOk:!!first, secondNull:second===null,
    cd:G.roleChangeCd, logCleared:G.lowStreakLog.length,
    eventLogged:G.eventsLog.some(e=>e.type==='coach'),
    keptRole:S.roleId, cd2:S.roleChangeCd, talk2:S.roleTalk,
    /* 1205.1 P3：coach 字段语义已变 —— 旧周期谈判的 coach:{mood} 被清除，
       但 P3 教练实体复用同名字段：stable 档置 null（键仍在），
       drama/brutal 档重建为合法实体。这里旧档无 narrative → stable → coach===null。
       其余四个旧周期字段必须物理删除。 */
    gone:['cycleRatings','coachCycle','coachRoleStale','roleDemoted']
      .every(k=>!(k in S)) && S.coach===null});
})()`);
const tm=JSON.parse(talkMig);
ok('定位变动生成谈话事件并记入生涯日志',
  tm.changed&&tm.firstOk===true&&tm.eventLogged===true, talkMig);
ok('谈话事件取出即清（不重复弹）', tm.secondNull===true, talkMig);
ok('变动后写入 3 轮冷却并清空评分窗', tm.cd===3&&tm.logCleared===0, talkMig);
ok('旧档谈判字段全部清除、定位原样保留',
  tm.gone===true&&tm.keptRole==='key'&&tm.cd2===0&&tm.talk2===null, talkMig);

/* ============================================================
   13. 训练重做批（1203.5 口径，取代 1203 三性质表）
   ------------------------------------------------------------
     · 只剩均衡 / 专项，专精已移除
     · 两者体能消耗相同（cost 3）、总经验相同（3.4）
       区别只在分布：4 项均分 0.85 vs 2 项高权重 1.70
     · 适应度衰减已移除：trainAdaptMul 恒等 1（补短板不再被惩罚）
     · 天数 1~5：0 抬到 1、6 压到 5
     · U22 均衡加成 ×1.15 保留
     · 旧档 intense → focus、越界天数迁移
   ============================================================ */
const train1203=run(`(function(){
  newGame('回归','前锋','genius','tech','poacher','taker',12005);
  G.clubTier=3; G.league=createLeague(3,8,null,calcCA(G));
  fixtures=genFixture(G); viewRound=0;
  const totals=TRAIN_NATURES.map(n=>+(n.xp*n.picks).toFixed(2));
  const costs=TRAIN_NATURES.map(n=>n.cost);
  const ids=TRAIN_NATURES.map(n=>n.id);
  /* 连续同线 5 周：效率必须恒为 1（适应度已移除） */
  const muls=[];
  for(let w=0;w<5;w++){
    muls.push(+trainAdaptMul('tech').toFixed(3));
    doTraining('tech','basic',3,[]);
    viewRound++; G.roundTrained=-1; G.fitness=fitMax(G);
  }
  const afterSwitch=+trainAdaptMul('body').toFixed(3);
  /* 天数钳制：传 0 → 1，传 6 → 当周上限（普通周 5 / 双赛周 3） */
  viewRound=0; G.roundTrained=-1; G.fitness=fitMax(G);
  doTraining('tech','basic',0,[]);
  const daysAt0=G.trainDays;
  viewRound++; G.roundTrained=-1; G.fitness=fitMax(G);
  const capNow=currentTrainCap(G);
  doTraining('tech','basic',6,[]);
  const daysAt6=G.trainDays;
  const youthAge=G.age;
  /* 旧档迁移：intense → focus，days 9 → 5 */
  const S=migrateSave({attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
    attr:{finishing:10,pace:10,stamina:10},xp:{},season:4,age:25,seed:9,roleId:'key',
    trainNature:'intense',trainDays:9,trainLine:'tech'});
  /* 旧档 days 0 → 1 */
  const S0=migrateSave({attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
    attr:{finishing:10,pace:10,stamina:10},xp:{},season:4,age:25,seed:9,roleId:'key',
    trainNature:'basic',trainDays:0,trainLine:'tech'});
  return JSON.stringify({totals,costs,ids,muls,afterSwitch,daysAt0,daysAt6,capNow,youthAge,
    migratedNature:S.trainNature,migratedDays:S.trainDays,migrated0:S0.trainDays,
    moduleOk:!!findTrainModule('tech',S.trainNature),
    youthMul:TRAIN_YOUTH_BASIC_MUL,
    dmin:TRAIN_DAYS_MIN,dmax:TRAIN_DAYS_MAX,
    respec:[RESPEC_P_BASIC,RESPEC_P_FOCUS]});
})()`);
const t3=JSON.parse(train1203);
ok('只剩均衡/专项两种性质（专精已移除）',
  t3.ids.length===2&&t3.ids[0]==='basic'&&t3.ids[1]==='focus', train1203);
ok('两性质总经验相等且各为 3.4（只改分布不改总量）',
  t3.totals[0]===3.4&&t3.totals[1]===3.4, train1203);
ok('两性质体能消耗拉平（cost 相同）',
  t3.costs[0]===t3.costs[1], train1203);
ok('适应度衰减已移除（连续同线效率恒为 1）',
  t3.muls.every(v=>v===1)&&t3.afterSwitch===1, train1203);
ok('训练天数收窄到 1~5，双赛周自动缩到 3（0→1、6→当周上限）',
  t3.dmin===1&&t3.dmax===5&&t3.daysAt0===1&&t3.daysAt6===t3.capNow&&(t3.capNow===3||t3.capNow===5), train1203);
ok('平台期重分配两档（均衡 25% / 专项 50%）',
  t3.respec[0]===0.25&&t3.respec[1]===0.50, train1203);
ok('旧档 intense 迁移为 focus 且天数越界被钳制',
  t3.migratedNature==='focus'&&t3.migratedDays===5&&t3.migrated0===1&&t3.moduleOk===true, train1203);
ok('U22 均衡加成 ×1.15 保留',
  t3.youthAge<=22&&t3.youthMul===1.15, train1203);

/* ---- 13a. 1203.22/23 巅峰数据上调：参数结构锁 ----
   1203.22：bigChance 供给放宽 + conversionProb 斜率/封顶 + 成长 BASE 2.2。
   1203.23 全位置巅峰定标（用户：前锋 35+10 / 边锋与拖后 20+15 / 前腰 10+20）：
     · 星级门控 starGate t=((stars-3)/2)^4 —— 只有 5★ 吃满放宽
     · bigChance 进攻档再放宽 0.26→0.32 / 0.024→0.030 / 0.60→0.72（门控内）
     · conversionProb 斜率 0.050→0.080、封顶 0.62→0.95、AM 终结 ×1.9（门控内）
     · assistConvProb 基础 ×1.3 / 乘数 0.80→1.60 / 封顶 0.50→0.80（门控内）
     · 份额 PERS_SHARE_STAR 0.62→0.85（t² 曲线，1204.6 保持不动）
     · 中场满额 5★ ×1.5（S 可达但不廉价）
   护栏全绿；这里锁参数本身，防止无声回退。
   1204.6 追加：CA 锚点 gate（dimOverCA）压「碾压本级联赛」段膨胀。 */
{
  const eng=load('engine.js'), data=load('data.js');
  ok('starGate 星级门控 t^4（只有 5★ 吃满巅峰放宽）',
    /function starGate\(g\)\{/.test(eng) && /return t\*t\*t\*t;/.test(eng));
  ok('bigChance 进攻/防守分档 + 巅峰门控放宽',
    /const bigUp=bigBonus>=1\.05;/.test(eng)
    && /const bigBase=bigUp\?0\.26\+0\.06\*tB:0\.23, bigSlope=bigUp\?0\.024\+0\.006\*tB:0\.020, bigCap=bigUp\?0\.60\+0\.12\*tB:0\.52;/.test(eng));
  ok('conversionProb 斜率 0.080 封顶 0.95 + AM 终结门控',
    /return clamp\(\(0\.20\+\(mean-lmConv\)\*\(0\.050\+0\.030\*tC\)\)\*finMul\*amFin,0\.04,0\.62\+0\.33\*tC\);/.test(eng));
  /* 1204.6 产量膨胀平衡：CA 锚点 gate（dimOverCA）——「碾压本级联赛」段
     边际递减。挂在 persGoalExpect 的 raw（persXG 分子）上，不挂属性差值
     （属性差值会误伤 5★ 角色画像，见 engine.js dimOverCA 注释）。 */
  ok('dimOverCA 锚点 gate（knee 10 / tail 0.15，锚点随级别）',
    /const DIM_KNEE_CA=10;/.test(eng) && /const DIM_OVER_TAIL=0\.15;/.test(eng)
    && /const anchor=leagueCAMean\(tier\)\*STAR_BASE_RATIO\+1\.5\*PLAYER_SPREAD_CA;/.test(eng)
    && /raw\*=dimOverCA\(calcCA\(gg\),gg\.clubTier\);/.test(eng));
  ok('assistConvProb 巅峰门控（助攻整体上调的主杠杆）',
    /const base=clamp\(\(0\.17\+\(mean-8\)\*0\.018\)\*\(1\+0\.3\*tA\),0\.06,0\.40\+0\.15\*tA\);/.test(eng)
    && /return clamp\(base\*supA\*\(0\.80\+0\.80\*tA\),0\.02,0\.50\+0\.30\*tA\);/.test(eng));
  ok('比赛成长 BASE=2.2（巅峰期 26~28 岁到英超 5★）',
    /const MATCH_GROWTH_BASE=2\.2;/.test(data));
  /* 行为锁：全 17 顶级前锋画像（英超中游队 idx8）单季进球必须
     够得着「大杀四方」（≥20），且低星画像不被带飞（3★ 档 ≤18 由
     balance-audit 分桶断言覆盖，这里只锁巅峰下限）。 */
  const peak=JSON.parse(run(`(function(){
    newGame('巅峰','前锋','genius','tech','poacher','none',424242);
    G.clubTier=1; G.clubIdx=8; G.roleId='key';
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=17;});
    G.attr.stamina=16; G.potential=300; G.fitness=fitMax(G);
    const ca=calcCA(G);
    G.league=createLeague(1,8,null,ca);
    fixtures=genFixture(G); viewRound=0;
    let goals=0,rSum=0;
    for(let r=0;r<38;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; goals+=m.goals; rSum+=m.rating;
      G.fitness=fitMax(G);
    }
    return JSON.stringify({goals,avg:+(rSum/38).toFixed(2),stars:caStars(ca,1)});
  })()`));
  ok('全 17 顶级前锋英超单季 ≥20 球（巅峰球王数据下限）',
    peak.goals>=20, `${peak.goals} 球 / ${peak.avg} 分 / ${peak.stars}★`);
  ok('巅峰画像评分 ≥6.9（数据与评分同步上调）',
    peak.avg>=6.9, `${peak.avg}`);
}

/* ---- 13b. 1203.23 全位置巅峰定标：用户硬指标行为锁 ----
   用户定标（5★ 世界级，英超中游队 idx8，8 seed 平均）：
     前锋 poacher 35+10 / 边锋与拖后 20+15 / 前腰 10+20。
   阈值取定标的 ~90%（容忍 seed 噪声），实测值见 detail。
   这是「玩的不爽」诉求的最终验收口径，任何回退都会在这里 FAIL。 */
{
  const probeSrc=fs.readFileSync(path.join(ROOT,'tools/_probe-mid.js'),'utf8');
  let SEASON=probeSrc.match(/const SEASON=`([\s\S]*?)`;/)[1];
  SEASON=SEASON.replace('const summary={apps','const summary={stars:caStars(realCA,1),apps');
  vm.runInContext('const PEAK_SEASON='+SEASON,ctx);
  const avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
  const bench=(pos,role)=>{
    let g=0,a=0;
    for(let i=0;i<8;i++){
      const r=JSON.parse(run(`PEAK_SEASON('${pos}','${role}',5,${20000+i*131})`));
      g+=avg(r.rows.map(x=>x.goals))*38; a+=avg(r.rows.map(x=>x.assists))*38;
    }
    return {goals:g/8,assists:a/8};
  };
  const pch=bench('前锋','poacher'), tgt=bench('前锋','target');
  const ins=bench('边锋','insidef'), wgr=bench('边锋','winger');
  const am=bench('中场','AM');
  const f1=x=>x.toFixed(1);
  ok('5★ 前锋 ≥32 球 ≥9 助（定标 35+10）',
    pch.goals>=32&&pch.assists>=9, `${f1(pch.goals)}+${f1(pch.assists)}`);
  ok('5★ 拖后中锋 ≥22 球 ≥13 助（定标 20+15）',
    tgt.goals>=22&&tgt.assists>=13, `${f1(tgt.goals)}+${f1(tgt.assists)}`);
  ok('5★ 内锋 ≥18 球 ≥13 助（定标 20+15）',
    ins.goals>=18&&ins.assists>=13, `${f1(ins.goals)}+${f1(ins.assists)}`);
  ok('5★ 边锋 ≥17 球 ≥15 助（定标 20+15）',
    wgr.goals>=17&&wgr.assists>=15, `${f1(wgr.goals)}+${f1(wgr.assists)}`);
  ok('5★ 前腰 ≥9 球 ≥19 助（定标 10+20）',
    am.goals>=9&&am.assists>=19, `${f1(am.goals)}+${f1(am.assists)}`);
}

/* ---- 13c. 1204.6 极端画像护栏：全19「碾压联赛」段不得膨胀 ----
   用户实测：全 19 属性（CA285）英超争冠队单季 74 球 42 助 ——
   英超单季进球纪录 34~36，两倍纪录即膨胀。dimOverCA 把「CA 超出
   本级定标锚点 +10」的部分按 20% 计价后，极端工况（争冠 idx2 +
   满补强 24 + 战术倾斜）8 seed 平均 ~38 球。
   上限 48：纪录档（36）之上留 seed 噪声与「爽感」余量，但远低于
   旧值 77。下限 25：全19 仍须明显强于 4.5★（~17 球），星级单调性。
   任何让极端画像重新飙到 50+ 的改动都会在这里 FAIL。 */
{
  const EXTREME=`(function(idx,seed,boost,tilt){
    newGame('极端','前锋','genius','tech','poacher','none',seed);
    G.clubTier=1; G.clubIdx=idx; G.roleId='key';
    /* 1204.8：本组测的是「全19 属性极端画像」的产量护栏，必须显式成年。
       genius 默认 17 岁会吃年轻球员产出折扣（youthOutputMul 0.70），
       测出来的就不是属性膨胀而是年龄折扣。 */
    G.age=27;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=19;});
    G.fitness=fitMax(G); G.potential=300;
    G.clubBoost=boost; G.tacticsTilt=!!tilt;
    const ca=calcCA(G);
    G.league=createLeague(1,idx,null,ca,false,null,null,G.clubBoost);
    fixtures=genFixture(G); viewRound=0;
    let goals=0,assists=0;
    for(let r=0;r<38;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; G.fitness=fitMax(G);
      goals+=m.goals; assists+=m.assists;
    }
    return JSON.stringify({goals,assists});
  })`;
  vm.runInContext('const EXTREME_SEASON='+EXTREME,ctx);
  const bench=(idx,boost,tilt)=>{
    let g=0,a=0;
    for(let i=0;i<8;i++){
      const r=JSON.parse(run(`EXTREME_SEASON(${idx},${20000+i*131},${boost},${tilt?1:0})`));
      g+=r.goals; a+=r.assists;
    }
    return {goals:g/8,assists:a/8};
  };
  const f1=x=>x.toFixed(1);
  const champ=bench(2,0,false), worst=bench(2,24,true);
  ok('全19 争冠队单季 ≤48 球（旧值 76，纪录档护栏）',
    champ.goals<=48, `${f1(champ.goals)}球+${f1(champ.assists)}助`);
  ok('全19 争冠+满补强+倾斜 ≤48 球（用户实测 74 球的工况）',
    worst.goals<=48, `${f1(worst.goals)}球+${f1(worst.assists)}助`);
  ok('全19 仍明显强于 4.5★（≥25 球，星级单调性）',
    worst.goals>=25, `${f1(worst.goals)}`);
}

console.log(`\n== regression: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);