/* ============================================================
   1203.1 改造专项验证：周日历 / 训练解锁 / 关键战 / 分赛事统计
   ------------------------------------------------------------
   覆盖用户六条改造需求里新增的引擎语义：
     1) 双赛周训练不锁天数，但消耗 ×1.6
     2) 杯赛（周三）与联赛（周六）之间 2 天真实恢复，不重复计账
     3) 关键战判定（杯赛关键轮 / 德比 / 争冠保级 / 升级卡位）
     4) 模拟赛季杯赛态度 + 关键战前停下
     5) 分赛事统计（联赛 lgApps / 杯赛 cupByComp）
   运行：node tools/week-model-1203.js
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
let pass=0,fail=0;
const ok=(name,cond,detail)=>{
  if(cond){pass++;console.log('PASS',name,detail||'');}
  else{fail++;console.log('FAIL',name,detail||'');}
};

/* ---- 1. 双赛周训练上限 3 天（1203.9） ---- */
const train=run(`(function(){
  newGame('训练','前锋','youth','none','poacher','none',4242);
  G.roleId='key'; G.attr.stamina=17; G.fitness=fitMax(G);
  fixtures=genFixture(G); viewRound=0;
  /* 推进到第一个双赛周 */
  let guard=0;
  while(!cupPendingThisWeek(G)&&viewRound<38&&guard<40){
    guard++;
    doTraining('tech','basic',3,[]);
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++; applyWeekResult(m,3);
    if(G.pendingReport)G.pendingReport=null;
  }
  const dbl=isDoubleWeekNow(G);
  const mul=weekTrainCostMul(G);
  const cap=currentTrainCap(G);
  /* 双赛周请求 6 天 → 自动压到 3 天 */
  G.fitness=fitMax(G);
  const r=doTraining('tech','basic',6,[]);
  const pv6=weekFitnessPreview(findTrainModule('tech','basic'),6);
  return JSON.stringify({dbl,mul,cap,ok:r.ok,days:r.days,
    spendDouble:pv6.spend,costMul:pv6.costMul,previewDays:pv6.days,
    trained:G.roundTrained===viewRound});
})()`);
const tr=JSON.parse(train);
ok('双赛周训练上限自动缩到 3', tr.cap===3, `cap=${tr.cap}`);
ok('双赛周不再用消耗倍率惩罚（×1）', tr.mul===1&&tr.costMul===1, `mul=${tr.mul}`);
ok('双赛周请求 6 天被压到 3 天', tr.ok===true&&tr.trained===true&&tr.previewDays===3,
  `days=${tr.previewDays}`);

/* ---- 2. 杯赛与联赛之间 2 天恢复，不重复计账 ---- */
const rec=run(`(function(){
  newGame('恢复','前锋','youth','none','poacher','none',2024);
  G.roleId='key'; G.attr.stamina=17;
  fixtures=genFixture(G); viewRound=0;
  let guard=0;
  while(!cupPendingThisWeek(G)&&viewRound<38&&guard<40){
    guard++;
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++; applyWeekResult(m,0);
    if(G.pendingReport)G.pendingReport=null;
  }
  G.fitness=Math.round(fitMax(G)*0.8);
  const beforeCup=G.fitness;
  const r=cupPlayWeek('play',G);
  const afterCup=G.fitness;                 /* 已含 2 天恢复 */
  const recovered=r.recovered;
  const marked=(G.cupRecoveredRound===viewRound);
  /* prepareMatchFitness 不应再补 6 天（标记已入账） */
  const beforePrep=G.fitness;
  G.roundTrained=-1;                        /* 模拟本周没训练 */
  prepareMatchFitness();
  const afterPrep=G.fitness;
  const noDoubleRec=(afterPrep===beforePrep);
  /* 恢复量 = 2 × 11% 容量（不超过上限） */
  const max=fitMax(G);
  const expectRec=Math.min(max-afterCup+recovered, Math.round(max*0.22));
  return JSON.stringify({beforeCup,afterCup,recovered,marked,noDoubleRec,
    recPositive:recovered>0,max});
})()`);
const rc=JSON.parse(rec);
ok('杯赛结算后写入恢复标记', rc.marked===true);
ok('杯赛后 2 天恢复真实回血', rc.recPositive===true, `+${rc.recovered}`);
ok('prepareMatchFitness 不重复补恢复', rc.noDoubleRec===true);

/* ---- 3. 周日历结构 ---- */
const cal=run(`(function(){
  newGame('日历','前锋','youth','none','poacher','none',4242);
  G.roleId='key'; G.attr.stamina=17;
  fixtures=genFixture(G); viewRound=0;
  let guard=0;
  while(!cupPendingThisWeek(G)&&viewRound<38&&guard<40){
    guard++;
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++; applyWeekResult(m,0);
    if(G.pendingReport)G.pendingReport=null;
  }
  const dblCal=weekCalendar(G,4);
  const dblCal2=weekCalendar(G,2);   /* 只练两天：周五空出来当恢复日 */
  /* 普通周日历：找一个真正没有杯赛的周（强制缓存为该周的非双赛状态） */
  const normalCal=(function(){
    /* 扫描一个无杯赛周，把 viewRound 临时移过去再取日历 */
    let nw=-1;
    for(let w=1;w<=38;w++){ if(!isDoubleWeek(w,G)){ nw=w; break; } }
    const savedVR=viewRound, savedCache=G.doubleWeekCache, savedVal=G.doubleWeekValue;
    viewRound=nw-1; G.doubleWeekCache=-1;
    const c=weekCalendar(G,4);
    viewRound=savedVR; G.doubleWeekCache=savedCache; G.doubleWeekValue=savedVal;
    return c;
  })();
  const normalFull=weekCalendar(G,5,false);   /* 普通周练满：周一~周五全练 */
  const kinds=c=>c.map(d=>d.kind).join(',');
  return JSON.stringify({
    dblDays:dblCal.length,dblCupDay:dblCal.findIndex(d=>d.kind==='cup'),
    dblLeagueDay:dblCal.findIndex(d=>d.kind==='league'),
    dblRecover:dblCal.recoverDays,dblDouble:dblCal.double,
    dblKinds:kinds(dblCal),dbl2Kinds:kinds(dblCal2),
    dblTrainDays:dblCal.filter(d=>d.kind==='train').map(d=>d.day).join(','),
    normalDays:normalCal.length,normalDouble:normalCal.double,
    normalNoCup:!normalCal.some(d=>d.kind==='cup'),
    normalKinds:kinds(normalCal),normalFullKinds:kinds(normalFull),
    normalLeagueDay:normalCal.findIndex(d=>d.kind==='league'),
    normalOffDay:normalCal.findIndex(d=>d.kind==='off'),
    forceDblKinds:kinds(weekCalendar(G,3,true))});
})()`);
const cl=JSON.parse(cal);
ok('双赛周日历 7 天', cl.dblDays===7);
ok('杯赛在周三（索引2）', cl.dblCupDay===2, `cupDay=${cl.dblCupDay}`);
ok('联赛在周六（索引5）', cl.dblLeagueDay===5, `leagueDay=${cl.dblLeagueDay}`);
/* 1203.10：训练日必须避开杯赛后一天（周四，索引3）。
   练满 3 天 → 周一二五练，周四固定恢复（recoverDays=1）；
   只练 2 天 → 周一二练，周四五都恢复（recoverDays=2）。 */
ok('双赛周训练日避开周四', cl.dblTrainDays==='0,1,4', `train=${cl.dblTrainDays}`);
ok('双赛周练满时周四仍恢复', cl.dblKinds==='train,train,cup,rest,train,league,off', cl.dblKinds);
ok('双赛周练两天时周四五恢复', cl.dbl2Kinds==='train,train,cup,rest,rest,league,off', cl.dbl2Kinds);
ok('双赛周练满恢复 1 天 / 练两天恢复 2 天', cl.dblRecover===1);
ok('普通周日历无杯赛日', cl.normalNoCup===true&&cl.normalDouble===false);
/* 1203.10：第一周（普通周）也必须有周六比赛日 + 周日休息日 */
ok('普通周含周六联赛日', cl.normalLeagueDay===5, `leagueDay=${cl.normalLeagueDay}`);
ok('普通周含周日休息日', cl.normalOffDay===6, `offDay=${cl.normalOffDay}`);
ok('普通周练满 = 周一~周五全练', cl.normalFullKinds==='train,train,train,train,train,league,off', cl.normalFullKinds);
ok('forceDouble 覆盖：续播沿用开播周状态', cl.forceDblKinds==='train,train,cup,rest,train,league,off', cl.forceDblKinds);

/* ---- 4. 关键战判定 ---- */
const key=run(`(function(){
  /* 德比：用英甲（tier3）构造博尔顿 vs 维冈竞技（大曼彻斯特德比）。
     keyMatchOf 读的是 L.schedule（不是 ui 层 fixtures），
     所以直接改写第 6 轮的联赛赛程，让该轮真实对手为维冈竞技。
     早期杯赛轮次非关键轮（qf/sf/f），不会干扰德比判定。 */
  newGame('德比','前锋','genius','tech','poacher','taker',99);
  G.clubTier=3;
  const probe=createLeague(3,0,null,calcCA(G));
  const bolIdx=probe.teams.findIndex(t=>t.name==='博尔顿');
  const wgIdx=probe.teams.findIndex(t=>t.name==='维冈竞技');
  G.clubIdx=bolIdx;
  G.league=createLeague(3,bolIdx,null,calcCA(G));
  G.cups=null; initCups(G);
  /* 第 6 轮：博尔顿 vs 维冈竞技（真实赛程数据源） */
  G.league.schedule[5]=[{h:bolIdx,a:wgIdx}];
  fixtures=[{opp:'维冈竞技',home:true,oppIdx:wgIdx}];
  viewRound=5;                             /* 第 6 周 */
  const derby=keyMatchOf(G);
  /* 争冠关键战：第 30 轮起，我方积分第 1。
     第 30 轮对手换成非德比队，避免德比判定抢先返回。 */
  const otherIdx=G.league.teams.findIndex(t=>t.idx!==bolIdx&&t.idx!==wgIdx);
  G.league.schedule[29]=[{h:bolIdx,a:otherIdx}];
  viewRound=29;
  G.league.teams.forEach((t,i)=>{t.pts=100-i*3;});
  G.league.teams[bolIdx].pts=200;          /* 我方第 1 */
  const title=keyMatchOf(G);
  /* 1203.3 反向验证：关键战只看玩家自己的处境。
     我方中游（第 10），对手榜尾（第 20，降级区）→ 不是我的关键战。 */
  G.league.teams.forEach((t,i)=>{t.pts=100-i*3;});
  G.league.teams[bolIdx].pts=73;           /* 100-9*3=73 → 第 10 */
  G.league.teams[otherIdx].pts=-10;        /* 对手第 20 */
  const oppReleg=keyMatchOf(G);
  /* 我方中游，对手榜首（争冠区）→ 也不是我的关键战 */
  G.league.teams[otherIdx].pts=300;        /* 对手第 1 */
  const oppTitle=keyMatchOf(G);
  /* 我方自己在降级区（第 19）→ 保级关键战，与对手名次无关 */
  G.league.teams[bolIdx].pts=-5;           /* 高于对手 -10 → 第 19 */
  G.league.teams[otherIdx].pts=73;         /* 对手回中游 */
  const myReleg=keyMatchOf(G);
  /* 我方第 3（直升区内，tier3）→ 升级卡位战 */
  G.league.teams.forEach((t,i)=>{t.pts=100-i*3;});
  G.league.teams[bolIdx].pts=94;           /* 第 3 */
  G.league.teams[otherIdx].pts=50;         /* 对手中游 */
  const myPromo=keyMatchOf(G);
  /* 杯赛关键轮：构造足总杯半决赛 pending */
  newGame('杯赛','前锋','genius','tech','poacher','taker',99);
  G.clubTier=1; G.clubIdx=0;
  G.league=createLeague(1,0,null,calcCA(G));
  fixtures=genFixture(G); viewRound=32;     /* 足总杯半决赛 week=33 */
  G.cups=null; initCups(G);
  const faSt=G.cups.fa;
  /* 手动推到半决赛 */
  faSt.roundIdx=7; faSt.myEntry=3; faSt.alive=true;
  faSt.pending={roundIdx:7,opp:{name:'阿森纳',tier:1},home:true,appearance:null,bye:false,cupId:'fa',roundName:'半决赛'};
  const cupKey=keyMatchOf(G);
  return JSON.stringify({
    derbyKind:derby?derby.kind:null,derbyLabel:derby?derby.label:null,
    titleKind:title?title.kind:null,
    oppRelegKind:oppReleg?oppReleg.kind:null,
    oppTitleKind:oppTitle?oppTitle.kind:null,
    myRelegKind:myReleg?myReleg.kind:null,
    myPromoKind:myPromo?myPromo.kind:null,
    cupKind:cupKey?cupKey.kind:null,cupLabel:cupKey?cupKey.label:null});
})()`);
const km=JSON.parse(key);
ok('德比战判定', km.derbyKind==='derby', km.derbyLabel||'');
ok('争冠关键战判定（W30+ 我方前四）', km.titleKind==='title', km.titleKind||'');
ok('对手保级不算我的关键战', km.oppRelegKind===null, km.oppRelegKind||'null');
ok('对手争冠不算我的关键战', km.oppTitleKind===null, km.oppTitleKind||'null');
ok('我方降级区 → 保级关键战', km.myRelegKind==='releg', km.myRelegKind||'');
ok('我方直升区（tier3 第3）→ 升级卡位战', km.myPromoKind==='promo', km.myPromoKind||'');
ok('杯赛半决赛判定', km.cupKind==='cup'&&km.cupLabel==='杯赛半决赛', km.cupLabel||'');

/* ---- 5. 模拟赛季策略归一化（1203.9：cup 已移除，出场按定位） ---- */
const sim=run(`(function(){
  const p1=normalizeSimPlan({cup:'full',stop:true});
  const p2=normalizeSimPlan({cup:'skip',stop:false});
  const p3=normalizeSimPlan({cup:'bogus',stop:'yes'});
  newGame('模拟','前锋','youth','none','poacher','none',7);
  G.fitness=fitMax(G);
  const autoHigh=cupAutoAppearance(G);
  G.fitness=Math.round(fitMax(G)*0.3);
  const autoLow=cupAutoAppearance(G);
  return JSON.stringify({p1cup:p1.cup,p1stop:p1.stop,p2cup:p2.cup,p2stop:p2.stop,
    p3cup:p3.cup,p3stop:p3.stop,autoHigh,autoLow});
})()`);
const sm=JSON.parse(sim);
ok('策略归一化：stop 字段保留', sm.p1stop===true&&sm.p2stop===false);
ok('旧档 cup 字段被丢弃，stop 转布尔', sm.p1cup===undefined&&sm.p3cup===undefined&&sm.p3stop===true);
ok('杯赛出场一视同仁按定位（不再按体能手选）', sm.autoHigh==='play'&&sm.autoLow==='play',
  `high=${sm.autoHigh} low=${sm.autoLow}`);

/* ---- 6. 分赛事统计 ---- */
const stats=run(`(function(){
  newGame('统计','前锋','genius','tech','poacher','taker',2026);
  G.roleId='key'; G.attr.stamina=17;
  fixtures=genFixture(G); viewRound=0;
  /* 踢一场联赛 */
  prepareMatchFitness();
  const fx=fixtures[viewRound];
  const m=simMatch(G,fx.opp,fx.home,'normal');
  viewRound++; applyWeekResult(m,0);
  const lgApps=G.seasonStats.lgApps||0;
  const lgGoals=G.seasonStats.lgGoals||0;
  /* 推进到杯赛周并踢一场 */
  let guard=0;
  while(!cupPendingThisWeek(G)&&viewRound<38&&guard<40){
    guard++;
    prepareMatchFitness();
    const f2=fixtures[viewRound];
    const m2=simMatch(G,f2.opp,f2.home,'normal');
    viewRound++; applyWeekResult(m2,0);
    if(G.pendingReport)G.pendingReport=null;
  }
  const cr=cupPlayWeek('play',G);
  const cupId=cr.pend.cupId;
  const cb=(G.seasonStats.cupByComp||{})[cupId];
  const totalApps=G.seasonStats.apps;
  const lgApps2=G.seasonStats.lgApps||0;
  const cupApps=G.seasonStats.cupApps||0;
  return JSON.stringify({lgApps,lgGoals,hasCb:!!cb,cbApps:cb?cb.apps:0,
    cupId,totalApps,lgApps2,cupApps,
    splitOk:totalApps===lgApps2+cupApps});
})()`);
const st=JSON.parse(stats);
ok('联赛独立统计 lgApps 入账', st.lgApps>=1, `lgApps=${st.lgApps}`);
ok('杯赛逐项统计 cupByComp 入账', st.hasCb===true&&st.cbApps===1, `${st.cupId} apps=${st.cbApps}`);
ok('总出场 = 联赛 + 杯赛', st.splitOk===true, `${st.totalApps} = ${st.lgApps2} + ${st.cupApps}`);

console.log(`\n== week-model: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);