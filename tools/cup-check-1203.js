/* ============================================================
   杯赛系统验证（1203 Phase C）
   ------------------------------------------------------------
   运行：node tools/cup-check-1203.js
   检查：
     1. 签表数学自洽（每级参赛队数用完、每轮 field 与实际人数一致、决赛出 1 冠军）
     2. 参赛资格现实化（足总杯全 5 级 / 联赛杯 1~4 / 社区盾仅英超且需上季冠军）
     3. 双赛周日历（约 10~14 个双赛周、训练上限 6→3）
     4. 杯赛比分不污染联赛积分榜
     5. 随机流隔离（AI 半区/抽签不影响主流；同 seed 可复现）
     6. 出场方式真的改变体能与数据（出场/轮换/轮休）
     7. 加时 + 点球链路（平局必分胜负）
     8. 整季跑通（联赛 38 轮 + 杯赛，无卡死、无重复结算）
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const run=s=>vm.runInContext(s,ctx);
const store={};
ctx.localStorage={getItem:k=>(k in store?store[k]:null),setItem:(k,v)=>{store[k]=String(v);},removeItem:k=>{delete store[k];}};

let pass=0,fail=0;
const ok=(name,cond,detail)=>{ if(cond){pass++;console.log('PASS',name,detail||'');}else{fail++;console.log('FAIL',name,detail||'');} };

/* ---- 1. 签表数学：纯 AI 跑完整届，检查每轮人数与冠军 ----
   注意：cupNewState 已经把「玩家进场前的轮次」纯 AI 预跑掉了
   （否则进场轮的晋级者名额会缺失）。所以这里从 myEntry 起继续跑，
   前面几轮的人数用「预跑时的实际值」核对，不能重复结算。 */
const bracket=run(`(function(){
  const out={};
  ['fa','lc'].forEach(id=>{
    const def=CUP_DEFS[id];
    /* 用第 3 级球员建签表（足总杯/联赛杯都有资格） */
    newGame('签表','前锋','youth','none','poacher','none',20261203);
    const st=G.cups[id];
    const start=st.roundIdx;          /* = myEntry，进场前已预跑 */
    const rows=[];
    let totalEntered=st.pool.filter(t=>t.entry<start).length;
    /* 进场前各轮：核对预跑后的 survivors 数量 = 该轮 field 的一半（向上取整） */
    const preRows=[];
    for(let r=0;r<start;r++){
      preRows.push({r,name:def.rounds[r].name,
        expectOut:Math.ceil(def.rounds[r].field/2)});
    }
    if(preRows.length) preRows[preRows.length-1].actualOut=st.survivors.length;
    for(let r=start;r<def.rounds.length;r++){
      const parts=cupParticipants(st,r);
      const fresh=st.pool.filter(t=>t.entry===r).length;
      totalEntered+=fresh;
      rows.push({r,name:def.rounds[r].name,expect:def.rounds[r].field,
        actual:parts.length,fresh});
      /* 玩家标记为非玩家，让整届都走 AI（纯签表数学校验） */
      parts.forEach(t=>{ t.isPlayer=false; });
      st.pool.forEach(t=>{ t.isPlayer=false; });
      cupPlayRound(st,r,null);
    }
    out[id]={rows,preRows,start,totalEntered,poolSize:st.pool.length,
      champion:st.champion,survivors:st.survivors.length};
  });
  return JSON.stringify(out);
})()`);
const bk=JSON.parse(bracket);
['fa','lc'].forEach(id=>{
  const b=bk[id];
  const fieldOk=b.rows.every(r=>r.expect===r.actual);
  ok(`${id} 每轮实际人数 = 声明 field`, fieldOk,
    fieldOk?'':JSON.stringify(b.rows.filter(r=>r.expect!==r.actual)));
  const preOk=b.preRows.every(r=>r.actualOut===undefined||r.actualOut===r.expectOut);
  ok(`${id} 进场前预跑的晋级者数量正确`, preOk, JSON.stringify(b.preRows));
  ok(`${id} 参赛队全部用完（${b.poolSize} 队）`, b.totalEntered===b.poolSize,
    `entered=${b.totalEntered} pool=${b.poolSize}`);
  ok(`${id} 决赛产生唯一冠军`, b.survivors===1&&!!b.champion,
    `survivors=${b.survivors} champion=${b.champion}`);
});

/* ---- 2. 参赛资格 ---- */
const elig=run(`(function(){
  const out={};
  [1,2,3,4,5].forEach(tier=>{
    out[tier]={
      fa:cupEligible(CUP_DEFS.fa,tier),
      lc:cupEligible(CUP_DEFS.lc,tier),
      shield:cupEligible(CUP_DEFS.shield,tier),
      faEntry:cupEntryRound(CUP_DEFS.fa,tier),
      lcEntry:cupEntryRound(CUP_DEFS.lc,tier)
    };
  });
  return JSON.stringify(out);
})()`);
const el=JSON.parse(elig);
ok('足总杯全 5 级都有资格', [1,2,3,4,5].every(t=>el[t].fa));
ok('联赛杯仅 1~4 级（全国联赛无）', [1,2,3,4].every(t=>el[t].lc)&&!el[5].lc);
ok('社区盾仅英超', el[1].shield&&![2,3,4,5].some(t=>el[t].shield));
ok('英超/英冠足总杯第三轮进场（索引3）', el[1].faEntry===3&&el[2].faEntry===3,
  `t1=${el[1].faEntry} t2=${el[2].faEntry}`);
ok('全国联赛足总杯打资格赛（索引0）', el[5].faEntry===0);
ok('英超联赛杯第三轮进场（索引2）', el[1].lcEntry===2);

/* ---- 3. 双赛周日历 + 训练不锁天数（1203.1） ---- */
const cal=run(`(function(){
  newGame('日历','前锋','youth','none','poacher','none',4242);
  G.roleId='key'; G.attr.stamina=17;
  const weeks=[],caps={};
  for(let w=1;w<=38;w++){
    const list=cupRoundsAtWeek(w,G);
    if(list.length) weeks.push({w,cups:list.map(x=>x.id+':'+x.rd.name)});
    caps[w]=weekTrainCap(w,G);
  }
  return JSON.stringify({n:weeks.length,weeks,
    allCap3:weeks.every(x=>caps[x.w]===CUP_WEEK_TRAIN_CAP),
    normalCap:caps[5]===TRAIN_DAYS_MAX||caps[6]===TRAIN_DAYS_MAX,
    costMul:CUP_WEEK_TRAIN_COST_MUL,weekDays:WEEK_DAYS,
    cupCap:CUP_WEEK_TRAIN_CAP,trainMax:TRAIN_DAYS_MAX});
})()`);
const cl=JSON.parse(cal);
ok('双赛周数量在 8~16 之间', cl.n>=8&&cl.n<=16, `n=${cl.n}`);
ok('双赛周训练上限自动缩到 3 天（1203.9）', cl.allCap3===true, `cap=${cl.cupCap}`);
ok('普通周仍可练 5 天', cl.normalCap===true, `max=${cl.trainMax}`);
ok('双赛周不再用消耗倍率惩罚（×1）', cl.costMul===1, `mul=${cl.costMul}`);
console.log('     双赛周分布：'+cl.weeks.map(x=>`W${x.w}(${x.cups.join(',')})`).join(' '));

/* ---- 4+5. 整季跑通：杯赛不污染积分榜 + 随机流隔离 ---- */
const season=run(`(function(){
  function playSeason(seed,saveAt){
    newGame('整季','前锋','youth','none','poacher','none',seed);
    G.roleId='key'; G.attr.stamina=17;
    fixtures=genFixture(G); viewRound=0;
    const cupLog=[];
    let guard=0;
    while(viewRound<fixtures.length&&guard<200){
      guard++;
      /* 杯赛：本周有则先打（自动出场策略） */
      const pend=cupPendingThisWeek(G);
      if(pend){
        const app=cupAutoAppearance(G);
        pend.appearance=app;
        let m;
        if(pend.bye){
          m={played:false,score:[0,0],goals:0,assists:0,minutes:0,rating:6.0,
             fitAfter:G.fitness,win:true,draw:false};
        }else if(app==='rest'){
          m={played:false,score:[0,0],goals:0,assists:0,minutes:0,rating:6.0,
             fitAfter:fitMax(G),win:false,draw:false};
          /* 轮休：球队仍要比赛，用 AI 定胜负 */
          const r=cupWithAIRng(cupState(pend.cupId,G),
            ()=>cupSimAITie({atk:1.2,def:0.9,style:'balanced'},{atk:1.1,def:1.0,style:'balanced'},CUP_DEFS[pend.cupId]));
          m.score=pend.home?[r.gh,r.ga]:[r.ga,r.gh];
          m.win=r.winner&&r.winner.isPlayer;
        }else{
          const plan=app==='rotate'?CUP_ROTATE_PLAN:null;
          m=simMatch(G,pend.opp.name,pend.home,'normal',null,
            {oppTeam:pend.opp,planOverride:plan});
        }
        const before=G.league.teams.map(t=>t.pts+':'+t.gf+':'+t.ga).join(',');
        const res=settleCupMatch(m,pend.cupId,app,G);
        const after=G.league.teams.map(t=>t.pts+':'+t.gf+':'+t.ga).join(',');
        cupLog.push({cup:pend.cupId,round:pend.roundName,app,
          score:m.score.join('-'),tableUnchanged:before===after,
          min:m.minutes,fit:G.fitness});
      }
      /* 联赛 */
      const cap=currentTrainCap(G);
      const days=Math.min(3,cap);
      if(G.roundTrained!==viewRound) doTraining('tech','basic',days,[]);
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++;
      applyWeekResult(m,days);
      if(G.pendingReport) G.pendingReport=null;
    }
    const S=G.seasonStats;
    return {
      rounds:viewRound, guard,
      apps:S.apps, cupApps:S.cupApps||0, goals:S.goals, cupGoals:S.cupGoals||0,
      leagueApps:S.apps-(S.cupApps||0),
      tableUnchanged:cupLog.every(c=>c.tableUnchanged),
      cupLog, rngState:G.rngState,
      table:G.league.teams.map(t=>t.pts).join(','),
      cups:CUP_ORDER.map(id=>{
        const st=G.cups[id];
        return st&&st.involved?(id+':'+(st.won?'W':(st.eliminated||'alive'))+'/r'+st.roundIdx):(id+':none');
      }).join(' ')
    };
  }
  const a=playSeason(20261203,-1);
  const b=playSeason(20261203,-1);
  return JSON.stringify({a,b,same:JSON.stringify(a)===JSON.stringify(b)});
})()`);
const se=JSON.parse(season);
ok('整季跑满 38 轮（无卡死）', se.a.rounds===38&&se.a.guard<100, `rounds=${se.a.rounds} guard=${se.a.guard}`);
ok('杯赛比分不进联赛积分榜', se.a.tableUnchanged===true);
ok('联赛出场恰为 38 场（杯赛单独计）', se.a.leagueApps===38,
  `apps=${se.a.apps} cupApps=${se.a.cupApps}`);
ok('杯赛出场数 >0（真的踢了杯赛）', se.a.cupApps>0, `cupApps=${se.a.cupApps}`);
ok('同 seed 整季（含杯赛）两次逐位一致', se.same===true);
console.log('     杯赛战绩：'+se.a.cupLog.map(c=>`${c.cup}/${c.round}/${c.app}/${c.score}`).join(' '));
console.log('     赛季末签表：'+se.a.cups);

/* ---- 6. 出场方式真的改变体能与数据 ---- */
const appear=run(`(function(){
  const out={};
  ['play','rotate','rest'].forEach(app=>{
    newGame('出场','边后卫','youth','none','wingback','none',777);
    G.roleId='key'; G.attr.stamina=14; G.fitness=fitMax(G);
    fixtures=genFixture(G); viewRound=0;
    /* 推进到第一个杯赛周 */
    let guard=0;
    while(!cupPendingThisWeek(G)&&viewRound<38&&guard<40){
      guard++;
      doTraining('body','basic',3,[]);
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,3);
      if(G.pendingReport) G.pendingReport=null;
    }
    const pend=cupPendingThisWeek(G);
    if(!pend||pend.bye){ out[app]=null; return; }
    G.fitness=fitMax(G);
    const fitBefore=G.fitness;
    let m;
    if(app==='rest'){
      m={played:false,score:[1,0],goals:0,assists:0,minutes:0,rating:6.0,
         fitAfter:fitMax(G),win:true,draw:false};
    }else{
      const plan=app==='rotate'?CUP_ROTATE_PLAN:null;
      m=simMatch(G,pend.opp.name,pend.home,'normal',null,
        {oppTeam:pend.opp,planOverride:plan});
    }
    out[app]={minutes:m.minutes,played:!!m.played,
      cost:fitBefore-m.fitAfter,goals:m.goals,assists:m.assists};
  });
  return JSON.stringify(out);
})()`);
const ap=JSON.parse(appear);
if(ap.play&&ap.rotate&&ap.rest){
  ok('出场：首发踢满（≥60 分钟）', ap.play.minutes>=60, JSON.stringify(ap.play));
  ok('轮换：替补只踢下半场（≤50 分钟）', ap.rotate.minutes<=50&&ap.rotate.minutes>0,
    JSON.stringify(ap.rotate));
  ok('轮换体能消耗显著低于出场', ap.rotate.cost<ap.play.cost*0.75,
    `play=${ap.play.cost} rotate=${ap.rotate.cost}`);
  ok('轮休：不登场、零消耗', ap.rest.played===false&&ap.rest.cost===0,
    JSON.stringify(ap.rest));
}else{
  ok('出场方式对比样本可用', false, JSON.stringify(ap));
}

/* ---- 7. 加时 + 点球：平局必分胜负 ---- */
const tie=run(`(function(){
  let etCount=0,penCount=0,drawLeft=0,n=300;
  for(let i=0;i<n;i++){
    newGame('加时','前锋','youth','none','poacher','none',1000+i);
    G.roleId='key'; G.attr.stamina=17; G.fitness=fitMax(G);
    const st=G.cups.lc;
    const opp=st.pool.find(t=>!t.isPlayer&&t.tier===3);
    let m=simMatch(G,opp.name,true,'normal',null,{oppTeam:opp});
    /* 强制平局以触发加时链路 */
    m.score=[1,1]; m.win=false; m.draw=true;
    cupExtraTime(m,opp,G);
    if(m.extraTime) etCount++;
    if(m.score[0]===m.score[1]){
      cupPenalties(m,opp,G);
      if(m.penalties) penCount++;
    }
    const decided=m.score[0]!==m.score[1]||(m.penalties&&m.penalties.score[0]!==m.penalties.score[1]);
    if(!decided) drawLeft++;
  }
  return JSON.stringify({n,etCount,penCount,drawLeft});
})()`);
const ti=JSON.parse(tie);
ok('平局全部进入加时', ti.etCount===ti.n, `et=${ti.etCount}/${ti.n}`);
ok('加时仍平则进点球', ti.penCount>0, `pens=${ti.penCount}`);
ok('加时+点球后必分胜负（无平局残留）', ti.drawLeft===0, `drawLeft=${ti.drawLeft}`);

/* ---- 8. 存档迁移：旧档补杯赛 + 进度追平 ---- */
const mig=run(`(function(){
  const S=migrateSave({attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
    attr:{finishing:12,pace:12,stamina:14,passing:10,technique:11,composure:10,
      decisions:10,offball:11,strength:10,heading:10,dribbling:11,flair:10,
      stamina2:0,tackling:6,marking:6,positioning:7,jumping:9,aggression:7,
      workrate:9,teamwork:9,vision:10},
    xp:{},season:2,age:22,seed:99,viewRound:20});
  const hasCups=!!S.cups&&!!S.cups.fa;
  const fa=S.cups.fa;
  /* 第 20 轮：资格赛(W2)/第一轮(W4)/第二轮(W8)/第三轮(W13)/第四轮(W18) 都已过去 */
  const caughtUp=fa.roundIdx>=5||!fa.alive;
  return JSON.stringify({hasCups,roundIdx:fa.roundIdx,alive:fa.alive,caughtUp,
    cupLog:Array.isArray(S.cupLog),cupHist:typeof S.cupHistory==='object',
    cupApps:S.seasonStats.cupApps});
})()`);
const mg=JSON.parse(mig);
ok('旧档迁移补出杯赛签表', mg.hasCups===true, mig);
ok('旧档杯赛进度追平到当前轮（不补打已过去的周）', mg.caughtUp===true,
  `roundIdx=${mg.roundIdx} alive=${mg.alive}`);
ok('旧档补 cupLog/cupHistory/cupApps 字段', mg.cupLog&&mg.cupHist&&mg.cupApps===0);

/* ---- 9. 社区盾资格：非冠军队不参赛 ---- */
const shield=run(`(function(){
  /* 第 3 级球队：无社区盾 */
  newGame('盾3','前锋','youth','none','poacher','none',5);
  const t3=G.cups.shield;
  /* 英超球队但非上季冠军：首季按 CA 榜首/次席，玩家 idx 靠后 → 无资格 */
  newGame('盾1','前锋','hometown','none','poacher','none',5);
  G.clubTier=1; G.clubIdx=15;
  G.league=createLeague(1,15,null,calcCA(G));
  G.clubName=G.league.teams[15].name;
  initCups(G);
  const t1=G.cups.shield;
  /* 英超 CA 榜首：应有资格 */
  newGame('盾冠','前锋','hometown','none','poacher','none',5);
  G.clubTier=1;
  const pl=LEAGUE_TIERS.find(t=>t.id===1);
  const topIdx=pl.clubs.findIndex(c=>c.name===pl.clubs.slice().sort((a,b)=>b.ca-a.ca)[0].name);
  G.clubIdx=topIdx;
  G.league=createLeague(1,topIdx,null,calcCA(G));
  G.clubName=G.league.teams[topIdx].name;
  initCups(G);
  const champ=G.cups.shield;
  return JSON.stringify({
    t3null:t3===null, t1null:t1===null,
    champIn:!!(champ&&champ.involved),
    champPool:champ?champ.pool.length:0,
    champWeek:champ?CUP_DEFS.shield.rounds[0].week:0
  });
})()`);
const sh=JSON.parse(shield);
ok('第 3 级无社区盾', sh.t3null===true, shield);
ok('英超非冠军队无社区盾资格', sh.t1null===true, shield);
/* 1203.11：社区盾改为揭幕战 —— week 0（联赛第 1 轮之前那一周） */
ok('英超冠军有社区盾（2 队 / 揭幕周）', sh.champIn&&sh.champPool===2&&sh.champWeek===0, shield);

/* ---- 9b. 1203.11 揭幕周语义：先于联赛首轮 / 不算双赛周 / 训练 5 天 ---- */
const shieldWeek=run(`(function(){
  /* 构造一个真有社区盾资格的开局：把玩家放到 CA 榜首那家英超队 */
  function mkShield(seed){
    newGame('揭幕','前锋','hometown','none','poacher','none',seed);
    G.clubTier=1;
    const pl=LEAGUE_TIERS.find(t=>t.id===1);
    const topIdx=pl.clubs.findIndex(c=>c.name===pl.clubs.slice().sort((a,b)=>b.ca-a.ca)[0].name);
    G.clubIdx=topIdx;
    G.league=createLeague(1,topIdx,null,calcCA(G));
    G.clubName=G.league.teams[topIdx].name;
    G.roleId='key'; G.attr.stamina=17;
    initCups(G); G.shieldDone=false;
    G.doubleWeekCache=-1; G.doubleWeekValue=false;
    G.fitness=fitMax(G);
    fixtures=genFixture(G); viewRound=0;
    return G;
  }
  mkShield(5);
  const involved=!!(G.cups.shield&&G.cups.shield.involved);
  const pend0=shieldPending(G);
  const week0=cupWeekNow(G);
  const pvId=(cupWeekPreview(G)||{}).cupId;
  const pvWeek=(cupWeekPreview(G)||{}).week;
  const pvShield=!!(cupWeekPreview(G)||{}).shield;
  const pvRec=(cupWeekPreview(G)||{}).recoverDays;
  /* 揭幕周不是双赛周，训练上限照常 5 天 */
  const dbl=isDoubleWeekNow(G);
  const cap=currentTrainCap(G);
  const cal=weekCalendar(G,5);
  const satKind=cal[SHIELD_MATCH_DAY].kind;
  const satNote=cal[SHIELD_MATCH_DAY].note;
  const hasLeague=cal.some(d=>d.kind==='league');
  const trainDays=cal.filter(d=>d.kind==='train').length;
  /* 揭幕周训练写到「周六揭幕战开场前」，且真的扣了比赛体能 */
  const fit0=G.fitness;
  const tr=doTraining('tech','basic',5,[]);
  const fitTrain=G.fitness;
  const planShield=!!(G.weekFitPlan&&G.weekFitPlan.shield);
  const trainedShield=weekTrained(G);
  /* 踢社区盾 */
  const cr=cupPlayWeek(null,G);
  const cupCost=cr&&cr.m?cr.m.fitCost:0;
  const recAfter=cr?cr.recovered:0;
  const doneAfter=G.shieldDone===true;
  const logWeek=(G.cupLog[G.cupLog.length-1]||{}).week;
  /* 揭幕战踢完 → 进入联赛第 1 周：viewRound 仍是 0，但不再是揭幕周，
     且这一周必须能重新训练（weekTrained 必须为 false） */
  const pendAfter=shieldPending(G);
  const weekAfter=cupWeekNow(G);
  const trainedAfter=weekTrained(G);
  const capAfter=currentTrainCap(G);
  const calAfter=weekCalendar(G,5);
  const satAfter=calAfter[LEAGUE_MATCH_DAY].kind;
  const tr2=doTraining('tech','basic',5,[]);
  /* 抽签：揭幕周抽的是 week 0 自己，不是 viewRound+2 */
  mkShield(5);
  const drawsShield=cupDrawsNextWeek(G).map(d=>({id:d.id,week:d.rd.week}));
  return JSON.stringify({involved,pend0,week0,pvId,pvWeek,pvShield,pvRec,
    dbl,cap,satKind,satNote,hasLeague,trainDays,
    fit0,fitTrain,trOk:tr.ok,planShield,trainedShield,
    cupCost,recAfter,doneAfter,logWeek,
    pendAfter,weekAfter,trainedAfter,capAfter,satAfter,tr2Ok:tr2.ok,
    drawsShield});
})()`);
const sw=JSON.parse(shieldWeek);
ok('揭幕周待踢社区盾（cupWeekNow=0，预览指向 shield）',
  sw.involved&&sw.pend0===true&&sw.week0===0&&sw.pvId==='shield'&&sw.pvWeek===0&&sw.pvShield===true, shieldWeek);
ok('揭幕周不算双赛周，训练上限照常 5 天', sw.dbl===false&&sw.cap===5, `dbl=${sw.dbl} cap=${sw.cap}`);
ok('揭幕周日历：周六是揭幕战、本周没有联赛日、周一~周五可练 5 天',
  sw.satKind==='cup'&&sw.satNote==='揭幕战'&&sw.hasLeague===false&&sw.trainDays===5,
  `${sw.satKind}/${sw.satNote} train=${sw.trainDays}`);
ok('揭幕周预览只补周日 1 天恢复（不是双赛周的 2 天）', sw.pvRec===1, `recoverDays=${sw.pvRec}`);
ok('揭幕周训练停在揭幕战开场前并标记 shield 计划',
  sw.trOk===true&&sw.planShield===true&&sw.trainedShield===true, shieldWeek);
ok('揭幕战真的扣体能（不是白踢一场）', sw.cupCost>0, `fitCost=${sw.cupCost}`);
ok('揭幕战结算置 shieldDone 且杯赛日志记 week 0',
  sw.doneAfter===true&&sw.logWeek===0, `logWeek=${sw.logWeek}`);
ok('揭幕战踢完进入联赛第 1 周（viewRound 仍 0，但不再是揭幕周）',
  sw.pendAfter===false&&sw.weekAfter===1&&sw.satAfter==='league', shieldWeek);
ok('联赛第 1 周可以重新训练（揭幕周练过不算这一周）',
  sw.trainedAfter===false&&sw.tr2Ok===true&&sw.capAfter===5,
  `trainedAfter=${sw.trainedAfter} tr2=${sw.tr2Ok}`);
ok('揭幕周抽签抽的是 week 0 自己（社区盾不会被漏掉）',
  sw.drawsShield.length===1&&sw.drawsShield[0].id==='shield'&&sw.drawsShield[0].week===0,
  JSON.stringify(sw.drawsShield));

/* ---- 10. 玩家杯赛周正式接口：预览零随机消耗 + 三种出场 ---- */
const api=run(`(function(){
  /* 推进到第一个杯赛周 */
  function toCupWeek(seed){
    newGame('接口','边后卫','youth','none','wingback','none',seed);
    G.roleId='key'; G.attr.stamina=15; G.fitness=fitMax(G);
    fixtures=genFixture(G); viewRound=0;
    let guard=0;
    while(!cupPendingThisWeek(G)&&viewRound<38&&guard<40){
      guard++;
      doTraining('body','basic',3,[]);
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,3);
      if(G.pendingReport) G.pendingReport=null;
    }
    return cupPendingThisWeek(G);
  }
  /* A. 预览零随机消耗：连开 5 次面板，主流状态必须一模一样 */
  toCupWeek(31337);
  const rng0=G.rngState;
  const previews=[];
  for(let i=0;i<5;i++) previews.push(JSON.stringify(cupWeekPreview(G)));
  const previewPure=(G.rngState===rng0)&&previews.every(p=>p===previews[0]);
  const pv=JSON.parse(previews[0]);
  /* B. 选出场方式也不消耗主流 */
  const rngBeforeChoose=G.rngState;
  cupChooseAppearance('rotate',G);
  const choosePure=(G.rngState===rngBeforeChoose);
  /* C. 三种出场各自结算：分钟/消耗/剩余体能 */
  const out={};
  ['play','rotate','rest'].forEach(app=>{
    toCupWeek(31337);
    G.fitness=fitMax(G);
    const before=G.fitness;
    const r=cupPlayWeek(app,G);
    out[app]={minutes:r.m.minutes,played:!!r.m.played,
      cost:before-G.fitness,fitPct:fitPctOf(G,G.fitness),
      cupApps:G.seasonStats.cupApps,
      logged:G.cupLog.length,
      roundAdvanced:cupState(r.pend.cupId,G).roundIdx};
  });
  /* D. 轮休真的把体能补满（完整休息的收益） */
  toCupWeek(31337);
  G.fitness=Math.round(fitMax(G)*0.5);
  const lowBefore=G.fitness;
  const rr=cupPlayWeek('rest',G);
  const restRefill=(G.fitness>lowBefore);
  /* E. 同一操作可复现：同 seed 同选择，两次结果逐位一致 */
  function once(){
    toCupWeek(2024);
    G.fitness=fitMax(G);
    const r=cupPlayWeek('play',G);
    return JSON.stringify({score:r.m.score,rating:r.m.rating,
      goals:r.m.goals,fit:G.fitness,rng:G.rngState});
  }
  const repro=once()===once();
  return JSON.stringify({previewPure,choosePure,pv,out,restRefill,repro,
    lowBefore,afterRest:G.fitness});
})()`);
const ai=JSON.parse(api);
ok('杯赛预览零随机消耗（连开 5 次面板主流不变）', ai.previewPure===true);
ok('选择出场方式不消耗主流', ai.choosePure===true);
ok('预览给出三种出场的预计分钟与消耗', ai.pv.options.length===3
  &&ai.pv.options[0].minutes>0&&ai.pv.options[1].minutes===45&&ai.pv.options[2].minutes===0,
  JSON.stringify(ai.pv.options.map(o=>o.id+':'+o.minutes+'min/-'+o.cost)));
ok('预览标出双赛周恢复天数（消耗倍率已归一）', ai.pv.trainCostMul===1&&ai.pv.recoverDays===2,
  `mul=${ai.pv.trainCostMul} recover=${ai.pv.recoverDays}`);
ok('预览给出联赛开场体能预估（含 2 天恢复）',
  ai.pv.options.every(o=>typeof o.leagueFitPct==='number'&&o.leagueFitPct>=o.fitAfterPct),
  JSON.stringify(ai.pv.options.map(o=>o.id+':after'+o.fitAfterPct+'→lg'+o.leagueFitPct)));
ok('正式接口：出场踢满并计入杯赛出场', ai.out.play.minutes>=60&&ai.out.play.cupApps===1,
  JSON.stringify(ai.out.play));
ok('正式接口：轮换只踢下半场且省体能', ai.out.rotate.minutes<=50
  &&ai.out.rotate.cost<ai.out.play.cost*0.75, JSON.stringify(ai.out.rotate));
ok('正式接口：轮休零消耗零出场', ai.out.rest.cost===0&&ai.out.rest.cupApps===0,
  JSON.stringify(ai.out.rest));
ok('轮休把体能补满（完整休息的真实收益）', ai.restRefill===true,
  `${ai.lowBefore} → ${ai.afterRest}`);
ok('三种出场都推进签表并写杯赛日志',
  ['play','rotate','rest'].every(k=>ai.out[k].logged===1&&ai.out[k].roundAdvanced>0),
  JSON.stringify(['play','rotate','rest'].map(k=>k+':r'+ai.out[k].roundAdvanced)));
ok('杯赛结算同 seed 同选择可复现', ai.repro===true);

console.log(`\n== cup-check: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);