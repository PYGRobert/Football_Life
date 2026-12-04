/* ============================================================
   1205.0c · 球员伤病回归（队医报告 + 伤缺观战）
   ------------------------------------------------------------
   用户需求原话：
     「这个伤病的逻辑不太符合预期，首先是在模拟赛季里一直出信息
       太乱了，而且写的还是伤停，这太吓人了。我觉得还不如改成针对
       球员的伤病逻辑，出现伤病时，弹出一个窗口，队医的报告，然后
       多少周无法上场，但可以训练，此时继续就是看比赛但不能上场，
       直到康复。模拟也只是弹出一次遭遇了伤病，然后后面的比赛显示
       伤缺。」
   拍板口径：球队伤病彻底移除；真实档每季约 1~2 次（预算上限 2）。

   本套件锁六件事：
     A 结构锁：球队伤病五函数/常量/字段零残留；球员伤病常量与函数齐全；
               simMatch 入口拦截在掷 form 之前；杯赛伤缺分支；UI/CSS 齐全
     B stable 铁律：整季零伤病零 RNG；与 1205.0b 基线（ba21157）逐比特一致
     C 伤缺观战：played:false + injured:true；球队强度剔除球员份额；
               属性/体能/训练不受影响；定位不因伤缺降档；杯赛同口径
     D 频率与时长：24 种子 × 12 季真实路径（训练+比赛+周结算+赛季推进），
               平均 ≈1.4 次/季、硬上限 2、轻伤 1~2 周 / 重伤 3~4 周、
               医疗中心缩短、康复当周不掷新伤、预算守恒
     E 存档兼容：老档球队伤病字段清除；playerInjury 结构校验；
               stable 清伤；drama 往返保留；跨版本不弹旧伤报告
     F UI 实调（DOM 桩）：队医报告只弹一次（reported 防重复）；
               现状块康复进度；过场伤缺行/康复行；表格「伤缺」文案；
               继续按钮伤期文案；全游戏零 emoji
   运行：node tools/injury-1205.js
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
      eng=read('js/engine.js'),cups=read('js/cups.js');

/* ---------- A 章 · 结构锁 ---------- */
console.log('-- A 结构锁 --');
ok('球队伤病系统零残留（五函数 + 常量 + 字段）',
  !/function (applyInjuries|advanceInjuries|injuryListOf|injuryMulOf|injuryReport)\(/.test(eng)
  &&!/INJURY_BUDGET_BASE|INJURY_WEEKS_MIN|INJURY_WEEKS_MAX|INJURY_ATK_HIT|INJURY_DEF_HIT|INJURY_CORE_RATE|INJURY_MED_HIT/.test(eng)
  &&!/injuries:\{\}|injuryBudget:\{\}|injuryNews:\[\]/.test(eng));
ok('球员伤病常量齐全（上限 2 / 目标 1.4 / 系数 1.25 / 轻伤 70% / 医疗 ×0.7）',
  /const PLAYER_INJURY_BUDGET = 2;/.test(eng)
  &&/const PLAYER_INJURY_TARGET = 1\.4;/.test(eng)
  &&/const PLAYER_INJURY_HIT_RATE = 1\.25;/.test(eng)
  &&/const PLAYER_INJURY_MINOR_RATE = 0\.70;/.test(eng)
  &&/const PLAYER_INJURY_MED_WEEKS = 0\.7;/.test(eng));
ok('伤情文案两组各三条（轻伤/重伤，队医报告用）',
  /const PLAYER_INJURY_MINOR = \[/.test(eng)&&/const PLAYER_INJURY_MAJOR = \[/.test(eng)
  &&(eng.slice(eng.indexOf('PLAYER_INJURY_MINOR = ['),eng.indexOf('PLAYER_INJURY_MAJOR')).match(/name:'/g)||[]).length===3
  &&(eng.slice(eng.indexOf('PLAYER_INJURY_MAJOR = ['),eng.indexOf('/* 当前是否在伤')).match(/name:'/g)||[]).length===3);
ok('核心函数齐全（playerInjured/teamBaseOnly/spectateResult/advancePlayerInjury/applyClubBoost）',
  /function playerInjured\(g\)\{/.test(eng)&&/function teamBaseOnly\(t\)\{/.test(eng)
  &&/function spectateResult\(g,score,extra\)\{/.test(eng)
  &&/function advancePlayerInjury\(g,weeksLeft\)\{/.test(eng)
  &&/function applyClubBoost\(g\)\{/.test(eng));
ok('simMatch 入口伤缺拦截在掷 form / 事件之前（预览与稳定流不受污染）',
  (function(){
    const s=eng.indexOf('function simMatch');
    const seg=eng.slice(s,s+2400);
    const a=seg.indexOf('playerInjured(G_)'), b=seg.indexOf('playerFormRoll');
    return a>=0&&(b<0||a<b);
  })());
ok('观战比分走 leagueMatchLambda + leaguePoisson（与 AI 路径同口径）',
  (function(){
    const s=eng.indexOf('function simMatch');
    const seg=eng.slice(s,s+2400);
    return /leagueMatchLambda\(h,a\)/.test(seg)&&/leaguePoisson\(lam\.h\)/.test(seg)
      &&/teamBaseOnly\(myT\)/.test(seg);
  })());
ok('杯赛伤缺分支：强制 rest + 剔除球员份额 + 体能不补满',
  /const injured=playerInjured\(gg\);/.test(cups)
  &&/if\(injured\) app='rest';/.test(cups)
  &&/if\(injured\)\{ m\.rested=false; m\.injured=true; m\.fitAfter=gg\.fitness;/.test(cups));
ok('applyWeekResult 在联赛结算之后推进球员伤病',
  (function(){
    const s=eng.indexOf('function applyWeekResult');
    const seg=eng.slice(s,s+4600);
    const a=seg.indexOf('leaguePlayRound'), b=seg.indexOf('advancePlayerInjury');
    return a>=0&&b>a;
  })());
ok('advanceSeason 重置伤病状态与预算（跨季满血开打）',
  /G_\.playerInjury=null; G_\.injuryBudgetPlayer=PLAYER_INJURY_BUDGET/.test(eng));
ok('转会不清伤不重置预算（伤病跟着人走，预算按季不按队）',
  /伤病是「你这个人」的状态，跟着你走/.test(eng));
ok('UI 入口齐全（队医报告层 + 现状块 + 过场行 + 康复行）',
  ['inj-layer','inj-name','inj-note','inj-weeks','inj-plan','inj-ok'].every(id=>html.includes('id="'+id+'"'))
  &&/id="st-injury" style="display:none"/.test(html)
  &&/function showInjuryReport\(inj,onDone\)\{/.test(ui)
  &&/function maybeShowInjury\(\)\{/.test(ui)
  &&/simCineRow\('inj'/.test(ui)&&/simCineRow\('inj ok'/.test(ui));
ok('每周播报已移除（injuryNewsBrief 不存在，过场只有一行伤缺/康复）',
  !/function injuryNewsBrief/.test(ui)&&!/伤停消息/.test(ui)&&!/伤停 R/.test(ui));
ok('CSS 齐全（康复进度条 / 队医报告 / 过场伤缺行 / 康复行）',
  ['.st-inj-bar','.inj-panel','.inj-title','.inj-weeks','.inj-note','.inj-plan',
   '.inj-plan-row','.inj-plan-med','.sim-row.inj','.sim-row.inj.ok'].every(c=>css.includes(c)));
ok('1205.0c 新增文案零 emoji',
  !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(
    eng.slice(eng.indexOf('1205.0c · 球员伤病'),eng.indexOf('function newGame'))));

/* ---------- 引擎沙箱 ---------- */
const mkCtx=srcs=>{
  const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
  vm.runInContext(srcs.join('\n'),ctx);
  const store={};
  ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
  return ctx;
};
const ctx=mkCtx(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)));
const run=s=>vm.runInContext(s,ctx);

/* 真实整季路径（训练 + 比赛 + 周结算），与 drama-1205 同款 */
const SEASON=`(function(narr,seed,stopAt,tier,idx){
  newGame('I','前锋','genius','tech','poacher','none',seed,narr);
  G.clubTier=tier==null?1:tier; G.clubIdx=idx==null?8:idx; G.roleId='key';
  G.league=createLeague(G.clubTier,G.clubIdx,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
  fixtures=genFixture(G); viewRound=0;
  const stop=stopAt==null?38:stopAt;
  for(let r=0;r<stop;r++){
    if(!weekTrained(G)) doTraining('tech','basic',3,[]);
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++; applyWeekResult(m,3);
    G.fitness=fitMax(G);
  }
  updateValue(G);
  return JSON.stringify({rng:G.rngState,ca:calcCA(G),round:viewRound,
    goals:G.seasonStats.goals,apps:G.seasonStats.apps,
    inj:G.playerInjury?G.playerInjury.weeks:0,
    budget:G.injuryBudgetPlayer});
})`;

/* ---------- B 章 · stable 铁律 ---------- */
console.log('\n-- B stable 铁律 --');
{
  const a=JSON.parse(run(`${SEASON}(null,20260407,38,1,8)`));
  const b=JSON.parse(run(`${SEASON}('stable',20260407,38,1,8)`));
  ok('stable 与不传参数整季逐比特一致（含训练+比赛+周结算）',
    JSON.stringify(a)===JSON.stringify(b), `rng ${a.rng} / ${b.rng}`);
  ok('stable 整季球员伤病恒 null、预算不动',
    a.inj===0&&a.budget===2, `inj ${a.inj} / budget ${a.budget}`);
}
ok('stable 档 advancePlayerInjury 零 RNG 且返回空',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'stable');
    const r0=G.rngState; const f=advancePlayerInjury(G,38);
    return G.rngState===r0 && !f.fresh && !f.recovered && G.playerInjury===null;
  })()`)===true);
ok('stable 档即便手塞 playerInjury 也会被清空（读档安全）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'stable');
    G.playerInjury={weeks:3,total:3,minor:true,name:'x',note:'y',week:1,reported:false};
    const r0=G.rngState; advancePlayerInjury(G,20);
    return G.playerInjury===null && G.rngState===r0;
  })()`)===true);
ok('stable 档 simMatch 不走观战分支（played:true 正常比赛）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'stable');
    fixtures=genFixture(G); viewRound=0;
    const fx=fixtures[0];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    return m.played===true && !m.injured && m.beats.length>0;
  })()`)===true);

/* 与 1205.0b 基线（ba21157）逐比特对照：stable 档 6 组用例 × 12 季。
   基线副本优先读 tools/_baseline-1205b/（honors 套件已导出）；
   没有则 git show ba21157:js/<f> 现导出；都拿不到 → SKIP 明确告知。 */
{
  const FILES=['leagues.js','data.js','league.js','cups.js','engine.js'];
  const baseDir=path.join(ROOT,'tools','_baseline-1205b');
  const BASE_REF='ba21157';
  let src=null, how='';
  if(FILES.every(f=>fs.existsSync(path.join(baseDir,f)))){
    src=f=>read('tools/_baseline-1205b/'+f); how='本地副本';
  }else{
    try{
      const cp=require('child_process');
      const buf={};
      FILES.forEach(f=>{
        buf[f]=cp.execSync(`git show ${BASE_REF}:js/${f}`,{cwd:ROOT,maxBuffer:32*1024*1024}).toString();
      });
      fs.mkdirSync(baseDir,{recursive:true});
      FILES.forEach(f=>fs.writeFileSync(path.join(baseDir,f),buf[f]));
      src=f=>buf[f]; how=`git show ${BASE_REF}`;
    }catch(e){ src=null; }
  }
  if(!src){
    console.log(`SKIP 逐比特基线对照：拿不到 ${BASE_REF} 的引擎副本（无本地文件且 git 不可用）。`);
    console.log('     这一章是本套件最重要的铁律锁，请在能访问 git 的环境重跑。');
  }else{
    console.log(`（基线来源：${how} @ ${BASE_REF}）`);
    const oldCtx=mkCtx(FILES.map(src));
    const OLD=q=>vm.runInContext(q,oldCtx);
    /* 基线 SEASON 不带训练（honors 同款）：两边用同一模板才可比 */
    const SEASON_BASE=`(function(narr,seed,tier,idx,pos,role,seasons){
      newGame('I',pos,'genius','tech',role,'none',seed,narr);
      G.clubTier=tier; G.clubIdx=idx; G.roleId='key';
      G.league=createLeague(G.clubTier,G.clubIdx,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
      const rows=[];
      for(let s=0;s<seasons;s++){
        fixtures=genFixture(G); viewRound=0;
        for(let r=0;r<38;r++){
          prepareMatchFitness();
          const fx=fixtures[viewRound];
          const m=simMatch(G,fx.opp,fx.home,'normal');
          viewRound++; applyWeekResult(m,3);
          G.fitness=fitMax(G);
        }
        updateValue(G);
        rows.push({rng:G.rngState,ca:calcCA(G),goals:G.seasonStats.goals,apps:G.seasonStats.apps,
          standing:leaguePos(G.league,G.clubIdx)});
        advanceSeason();
      }
      return JSON.stringify({rows});
    })`;
    const cases=[
      [20260407,1,'前锋','poacher','stable'],
      [20260407,1,'前锋','poacher',null],
      [777,3,'前锋','poacher','stable'],
      [31337,5,'边锋','winger','stable'],
      [999,1,'中场','playmaker','stable'],
      [4242,2,'后卫','stopper','stable']
    ];
    cases.forEach(c=>{
      const query=`${SEASON_BASE}(${c[4]===null?'null':"'"+c[4]+"'"},${c[0]},${c[1]},8,'${c[2]}','${c[3]}',12)`;
      const a=OLD(query), b=run(query);
      ok(`stable 逐比特一致 ${c[2]}/${c[3]} T${c[1]} ${c[4]||'不传'} seed${c[0]}`, a===b,
        a===b?'':`首个差异赛季 ${JSON.parse(a).rows.findIndex((r,i)=>JSON.stringify(r)!==JSON.stringify(JSON.parse(b).rows[i]))+1}`);
    });
  }
}

/* ---------- C 章 · 伤缺观战 ---------- */
console.log('\n-- C 伤缺观战 --');
ok('伤缺比赛：played:false + injured:true + 0 分钟 + 空 beats',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',555,'drama');
    fixtures=genFixture(G); viewRound=0;
    G.playerInjury={weeks:3,total:3,minor:true,name:'肌肉拉伤',note:'x',week:1,reported:false};
    const fx=fixtures[0];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    return m.played===false && m.injured===true && m.minutes===0 && m.beats.length===0
      && m.goals===0 && m.assists===0 && Array.isArray(m.score);
  })()`)===true);
ok('观战强度 = 基本盘（剔除球员份额），与冬窗「没有你」同口径',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',555,'drama');
    const me=G.league.teams[G.clubIdx];
    const b=teamBaseOnly(me);
    const wT=me.wTeam;
    return Math.abs(b.atk-wT*me.baseAtk)<1e-9 && Math.abs(b.def-wT*me.baseDef)<1e-9
      && b.atk<me.atk;   /* 球员份额是正贡献：剔除后必然更弱 */
  })()`)===true);
ok('伤缺周结算：idleWeeks+1、perfAvg 衰减、不进 recordMatch（apps 不变）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',555,'drama');
    fixtures=genFixture(G); viewRound=0;
    G.playerInjury={weeks:2,total:2,minor:true,name:'x',note:'y',week:1,reported:false};
    const apps0=G.seasonStats.apps;
    const fx=fixtures[0];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++; applyWeekResult(m,3);
    return G.seasonStats.apps===apps0 && G.idleWeeks===1 && G.playerInjury.weeks===1;
  })()`)===true);
ok('伤缺不改属性/体能，训练照常（doTraining ok）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',4321,'drama');
    const snap=JSON.stringify(G.attr), fit0=G.fitness;
    G.playerInjury={weeks:4,total:4,minor:false,name:'腿筋撕裂',note:'x',week:1,reported:false};
    const tr=doTraining('tech','basic',3,[]);
    return JSON.stringify(G.attr)===snap && tr.ok===true;
  })()`)===true);
ok('定位不因伤缺降档（lowStreakLog 不进空场，checkRoleChange 不触发）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',4321,'drama');
    G.roleId='key'; G.lowStreakLog=[5.0,5.0,5.0,5.0];
    G.playerInjury={weeks:3,total:3,minor:true,name:'x',note:'y',week:1,reported:false};
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<3;r++){
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,3);
    }
    return G.roleId==='key' && G.lowStreakLog.length===4;
  })()`)===true);
ok('逐周康复倒数：3 周伤 → 3 周后 recovered，第 4 周正常登场',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',777,'drama');
    fixtures=genFixture(G); viewRound=0;
    G.playerInjury={weeks:3,total:3,minor:true,name:'x',note:'y',week:1,reported:false};
    let rec=false, playedAfter=null;
    for(let r=0;r<4;r++){
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      if(r===3) playedAfter=m.played;
      viewRound++; applyWeekResult(m,3);
      if(G.injuryNews&&G.injuryNews.recovered) rec=true;
    }
    return rec && playedAfter===true && G.playerInjury===null;
  })()`)===true);
ok('杯赛伤缺：走 AI 对局（含加时/点球可能）、played:false、体能不补满',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',888,'drama');
    G.playerInjury={weeks:2,total:2,minor:true,name:'x',note:'y',week:1,reported:false};
    const fit0=G.fitness=40;
    /* 找一场真实杯赛：推进到首个杯赛周 */
    fixtures=genFixture(G); viewRound=0;
    let found=null;
    for(let w=0;w<38&&!found;w++){
      const pv=cupWeekPreview(G);
      if(pv&&!pv.bye){ found=cupPlayWeek(null,G); break; }
      if(pv&&pv.bye){ cupPlayWeek(null,G); continue; }
      fixtures=genFixture(G);
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,3);
    }
    if(!found) return false;
    const m=found.m;
    return m.played===false && m.injured===true && m.rested===false
      && G.fitness<=fit0+1;   /* 没有「轮休补满」 */
  })()`)===true);
ok('同 seed 同操作完全可复现（drama 伤缺路径）',
  run(`(function(){
    const a=${SEASON}('drama',60606,38,1,8);
    const b=${SEASON}('drama',60606,38,1,8);
    return a===b;
  })()`)===true);

/* ---------- D 章 · 频率与时长（真实路径探针） ---------- */
console.log('\n-- D 频率与时长 --');
{
  const probe=JSON.parse(run(`(function(){
    const out=[];
    for(let sd=0;sd<24;sd++){
      newGame('P','前锋','genius','tech','poacher','none',1000+sd*77,'drama');
      for(let s=0;s<12;s++){
        fixtures=genFixture(G); viewRound=0;
        let cnt=0, weeksLost=0, minor=0, major=0, late=0;
        for(let r=0;r<38;r++){
          if(!weekTrained(G)) doTraining('tech','basic',3,[]);
          prepareMatchFitness();
          const fx=fixtures[viewRound];
          const m=simMatch(G,fx.opp,fx.home,'normal');
          if(m.injured) weeksLost++;
          viewRound++; applyWeekResult(m,3);
          if(G.injuryNews&&G.injuryNews.fresh){
            cnt++;
            if(G.injuryNews.fresh.minor) minor++; else major++;
            if(r>=32) late++;
          }
          G.fitness=fitMax(G);
        }
        out.push({cnt,weeksLost,minor,major,late});
        advanceSeason();
      }
    }
    return JSON.stringify(out);
  })()`));
  const n=probe.length;
  const avg=k=>probe.reduce((a,x)=>a+x[k],0)/n;
  const cnts=probe.map(x=>x.cnt);
  const zero=cnts.filter(c=>c===0).length/n;
  const over=cnts.filter(c=>c>2).length;
  const mi=probe.reduce((a,x)=>a+x.minor,0), ma=probe.reduce((a,x)=>a+x.major,0);
  ok('288 季平均伤病次数落在真实档 [1.1, 1.7]（约 1~2 次/季）',
    avg('cnt')>=1.1&&avg('cnt')<=1.7, avg('cnt').toFixed(2));
  ok('硬上限：没有任何一季超过 2 次', over===0, `超预算 ${over} 季`);
  ok('零伤赛季占比 [5%, 35%]（不是每季必伤，也不是罕见事件）',
    zero>=0.05&&zero<=0.35, (zero*100).toFixed(1)+'%');
  ok('轻伤占比 [60%, 80%]（1~2 周为主）',
    mi/(mi+ma)>=0.60&&mi/(mi+ma)<=0.80, (mi/(mi+ma)*100).toFixed(1)+'%');
  ok('平均伤缺周数 [2, 4]（不掐断成长曲线）',
    avg('weeksLost')>=2&&avg('weeksLost')<=4, avg('weeksLost').toFixed(2));
  ok('单季伤缺最多 8 周（2 次 × 4 周上限）',
    probe.every(x=>x.weeksLost<=8), String(Math.max(...probe.map(x=>x.weeksLost))));
  ok('末段（最后 6 周）伤病占比 ≤30%（不尾部爆发）',
    probe.reduce((a,x)=>a+x.late,0)/Math.max(1,mi+ma)<=0.30,
    (probe.reduce((a,x)=>a+x.late,0)/(mi+ma)*100).toFixed(1)+'%');
}
ok('轻伤 1~2 周 / 重伤 3~4 周（周数分布锁）',
  run(`(function(){
    const seen={minor:{},major:{}};
    for(let sd=0;sd<40;sd++){
      newGame('I','前锋','genius','tech','poacher','none',3000+sd*13,'drama');
      for(let w=0;w<38;w++){
        const f=advancePlayerInjury(G,38-w);
        if(f.fresh){
          const k=f.fresh.minor?'minor':'major';
          seen[k][f.fresh.total]=(seen[k][f.fresh.total]||0)+1;
          G.playerInjury=null;   /* 立刻康复继续采样 */
        }
      }
    }
    const mk=Object.keys(seen.minor).map(Number), Mk=Object.keys(seen.major).map(Number);
    return mk.every(w=>w>=1&&w<=2)&&Mk.every(w=>w>=3&&w<=4)&&mk.length===2&&Mk.length===2;
  })()`)===true);
ok('医疗中心：康复周数 ×0.7 四舍五入（至少 1 周）',
  run(`(function(){
    function trial(med){
      let wk=0,n=0;
      for(let sd=0;sd<30;sd++){
        newGame('I','前锋','genius','tech','poacher','none',5000+sd*31,'drama');
        G.medicalTier=med;
        for(let w=0;w<38;w++){
          const f=advancePlayerInjury(G,38-w);
          if(f.fresh){ wk+=f.fresh.total; n++; G.playerInjury=null; }
        }
      }
      return n?wk/n:0;
    }
    const a=trial(0), b=trial(1);
    return b<a && b>=1 && b/a<0.85;
  })()`)===true);
ok('康复当周不掷新伤（刚复出就再伤是纯负体验）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',999,'drama');
    G.playerInjury={weeks:1,total:1,minor:true,name:'x',note:'y',week:1,reported:false};
    G.injuryBudgetPlayer=2;
    const f=advancePlayerInjury(G,20);
    return f.recovered===true && f.fresh===null && G.playerInjury===null;
  })()`)===true);
ok('在伤不叠加（weeks>0 时只减周，不掷新伤）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',999,'drama');
    G.playerInjury={weeks:3,total:3,minor:false,name:'x',note:'y',week:1,reported:false};
    const r0=G.rngState;
    const f=advancePlayerInjury(G,20);
    return f.fresh===null && G.playerInjury.weeks===2 && G.rngState===r0;
  })()`)===true);
ok('预算守恒：新增次数 + 剩余预算 = 2（每季）',
  run(`(function(){
    let bad=0;
    for(let sd=0;sd<20;sd++){
      newGame('I','前锋','genius','tech','poacher','none',7000+sd*17,'drama');
      let used=0;
      for(let w=0;w<38;w++){
        const f=advancePlayerInjury(G,38-w);
        if(f.fresh) used++;
        if(f.recovered) G.playerInjury=null;
      }
      if(used+G.injuryBudgetPlayer!==2) bad++;
    }
    return bad;
  })()`)===0);

/* ---------- E 章 · 存档兼容 ---------- */
console.log('\n-- E 存档兼容 --');
const BASE_SAVE=`{attrVersion:5,position:'前锋',clubTier:1,clubIdx:8,attr:{},xp:{},
  season:3,age:24,seed:1,fieldRoleId:'poacher',contractYears:2,salary:50,marketValue:500}`;
ok('老档球队伤病字段（injuries/injuryBudget/injuryNews 数组）一律清除',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',
      injuries:{3:{weeks:5,core:true,atk:0.1,def:0.08}},injuryBudget:{3:2},
      injuryNews:[{idx:3,name:'X',weeks:4}]}));
    return !('injuries' in S)&&!('injuryBudget' in S)&&S.injuryNews===null;
  })()`)===true);
ok('stable 老档带着 playerInjury 也会被清空',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'stable',
      playerInjury:{weeks:5,total:5,minor:false,name:'x',note:'y',week:2,reported:true}}));
    return S.playerInjury===null && S.injuryNews===null;
  })()`)===true);
ok('drama 老档无 playerInjury → null + 预算兜底 2',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama'}));
    return S.playerInjury===null && S.injuryBudgetPlayer===2;
  })()`)===true);
ok('playerInjury 结构校验：周数钳 1~8、total≥weeks、缺文案兜底',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',
      playerInjury:{weeks:99,total:0,week:3}}));
    const pi=S.playerInjury;
    return pi.weeks===8 && pi.total>=pi.weeks && typeof pi.name==='string'
      && typeof pi.note==='string' && pi.reported===false;
  })()`)===true);
ok('非法 playerInjury（weeks≤0 / 非对象）→ null',
  run(`(function(){
    const a=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',playerInjury:{weeks:0}}));
    const b=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',playerInjury:'x'}));
    return a.playerInjury===null && b.playerInjury===null;
  })()`)===true);
ok('预算钳在 [0, 2]（手改存档不超支）',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',injuryBudgetPlayer:99}));
    const T=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',injuryBudgetPlayer:-5}));
    return S.injuryBudgetPlayer===2 && T.injuryBudgetPlayer===0;
  })()`)===true);
ok('drama 存档往返：playerInjury 原样保留（含 reported）',
  run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    G.playerInjury={weeks:2,total:3,minor:true,name:'脚踝扭伤',note:'x',week:19,reported:true};
    const inj=JSON.stringify(G.playerInjury);
    const S=migrateSave(JSON.parse(JSON.stringify(G)));
    return JSON.stringify(S.playerInjury)===inj && S.narrative==='drama';
  })()`)===true);
ok('跨版本读档不弹旧伤报告（未报告的 fresh 清除）',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',
      playerInjury:{weeks:2,total:3,minor:true,name:'x',note:'y',week:5,reported:false},
      injuryNews:{fresh:{weeks:3,total:3,minor:false,name:'a',note:'b',week:5,reported:false},recovered:false}}));
    return S.injuryNews===null || S.injuryNews.fresh===null;
  })()`)===true);

/* ---------- F 章 · UI 实调（DOM 桩） ---------- */
console.log('\n-- F UI 实调 --');
{
  const uctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map,
    setTimeout:(fn)=>{fn();return 0;},clearTimeout:()=>{},setInterval:()=>0,clearInterval:()=>{},
    requestAnimationFrame:fn=>{fn();return 0;}});
  function mkEl(id){
    const el={id,style:{setProperty(){},removeProperty(){}},dataset:{},children:[],innerHTML:'',textContent:'',value:'',disabled:false,
      _cls:new Set(),
      classList:{add:c=>el._cls.add(c),remove:c=>el._cls.delete(c),contains:c=>el._cls.has(c),toggle:(c,f)=>{const on=f===undefined?!el._cls.has(c):!!f;on?el._cls.add(c):el._cls.delete(c);return on;}},
      appendChild(c){el.children.push(c);return c;},removeChild(c){const i=el.children.indexOf(c);if(i>=0)el.children.splice(i,1);return c;},
      remove(){},addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],
      setAttribute(){},getAttribute:()=>null,click(){if(el.onclick)el.onclick();},
      insertAdjacentHTML(){},scrollTop:0,scrollHeight:0,offsetHeight:0,parentNode:null};
    Object.defineProperty(el,'className',{get:()=>[...el._cls].join(' '),set:v=>{el._cls=new Set(String(v).split(/\s+/).filter(Boolean));}});
    return el;
  }
  const els={};
  [...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{ els[id]=mkEl(id); });
  ['ht-desc','cd-list','btn-attr-legend','btn-newseason'].forEach(id=>{ if(!els[id]) els[id]=mkEl(id); });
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
  vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js']
    .map(f=>read('js/'+f)).join('\n'),uctx);
  const urun=s=>vm.runInContext(s,uctx);

  const TO20=`(function(narr){
    newGame('UI','前锋','genius','tech','poacher','none',20260407,narr);
    G.clubTier=1; G.clubIdx=8; G.roleId='key';
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<20;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,3);
      G.pendingReport=null; G.injuryNews=null; G.fitness=fitMax(G);
    }
    updateValue(G);
  })`;

  /* stable：零弹窗、伤病块隐藏 */
  let e1=null;
  try{ urun(`${TO20}('stable'); renderInjuryBlock(); renderStatusPanel();`); }
  catch(e){ e1=e.message; }
  ok('stable 渲染无异常且伤病块隐藏', !e1&&els['st-injury'].style.display==='none', e1||'');
  ok('stable maybeShowInjury 恒 false', urun('maybeShowInjury()')===false);
  ok('stable 继续按钮文案不带伤缺', !String(els['btn-continue'].textContent).includes('伤缺'));

  /* drama 在伤：现状块 + 继续按钮 + 观战层 */
  let e2=null;
  try{ urun(`${TO20}('drama');
    G.playerInjury={weeks:2,total:3,minor:true,name:'脚踝扭伤',note:'落地时崴了一下。',week:19,reported:true};
    renderInjuryBlock(); renderStatusPanel(); renderTop();`); }
  catch(e){ e2=e.message; }
  ok('drama 在伤渲染无异常', !e2, e2||'');
  const injHtml=els['st-inj-list'].innerHTML;
  ok('现状块：伤情 + 还缺 2 周 + 康复进度条 1/3',
    els['st-injury'].style.display!=='none'&&injHtml.includes('脚踝扭伤')
    &&injHtml.includes('st-inj-bar')&&injHtml.includes('1/3')
    &&els['st-inj-count'].textContent.includes('2 周'), els['st-inj-count'].textContent);
  ok('现状块文案：照常训练 + 观战', injHtml.includes('照常训练')&&injHtml.includes('观战'));
  ok('伤期教练态度：安心养伤（不拿评分说事）',
    String(els['st-coach'].textContent).includes('安心养伤'), els['st-coach'].textContent);
  ok('预期上场时间 = 0 分钟 · 伤缺 2 周',
    String(els['st-expect'].textContent).includes('0 分钟')&&String(els['st-expect'].textContent).includes('伤缺'),
    els['st-expect'].textContent);
  ok('继续按钮：继续 · 伤缺 2 周',
    String(els['btn-continue'].textContent).includes('伤缺 2 周'), els['btn-continue'].textContent);

  /* 队医报告：只弹一次 */
  let e3=null;
  try{ urun(`G.injuryNews={fresh:{weeks:3,total:3,minor:false,name:'腿筋撕裂',note:'需要完整康复周期。',week:20,reported:false},recovered:false};
    maybeShowInjury();`); }
  catch(e){ e3=e.message; }
  ok('队医报告弹出且 injuryNews 即清', !e3&&els['inj-layer']._cls.has('show')&&urun('G.injuryNews')===null, e3||'');
  ok('报告内容：伤情 + 3 周 + 三条说明（无法上场/照常训练/逐周康复）',
    els['inj-name'].textContent==='腿筋撕裂'&&els['inj-weeks'].textContent==='3 周'
    &&els['inj-plan'].innerHTML.includes('无法上场')
    &&els['inj-plan'].innerHTML.includes('照常训练')
    &&els['inj-plan'].innerHTML.includes('逐周康复'));
  ok('reported 已置 true（防重复弹）', urun('G.playerInjury.reported')===true);
  ok('第二次 maybeShowInjury 不再弹（fresh 已清）', urun('maybeShowInjury()')===false);
  urun("document.getElementById('inj-ok').onclick();");
  ok('点「知道了」关层', !els['inj-layer']._cls.has('show'));

  /* 康复 toast 路径 */
  urun(`G.injuryNews={fresh:null,recovered:true};`);
  ok('康复消息走 maybeShowInjury（返回 true 且清 news）',
    urun('maybeShowInjury()')===true&&urun('G.injuryNews')===null);

  /* 伤缺观战文字层（手动路径） */
  let e4=null;
  try{ urun(`${TO20}('drama');
    G.playerInjury={weeks:2,total:2,minor:true,name:'肌肉拉伤',note:'x',week:20,reported:true};
    G.trainPlan={line:'tech',nature:'basic',days:3,picks:[]};
    playMatch(false);`); }
  catch(e){ e4=e.message; }
  ok('手动伤缺走文字观战层（不播个人转播）',
    !e4&&els['match-layer']._cls.has('show')
    &&String(els['match-title'].textContent).includes('伤缺观战')
    &&els['match-lines'].innerHTML.includes('伤缺'), e4||'');
  ok('观战层说明「队友替你踢完 + 训练照常」',
    els['match-lines'].innerHTML.includes('队友替你踢完')&&els['match-lines'].innerHTML.includes('训练照常'));

  /* 表格「伤缺」文案（renderDataPanel 用 createElement 建表，桩里读 children） */
  urun(`G.matchLog=[{round:21,opp:'X',home:true,score:[1,0],rating:6.0,goals:0,assists:0,
    minutes:0,subbed:false,motm:false,played:false,injured:true,impact:0}];
    renderDataPanel();`);
  const logTbl=els['season-log'].children[0];
  const logHtml=logTbl?logTbl.children.map(tr=>tr.innerHTML).join(''):'';
  ok('数据面板最近比赛：伤缺（不是未登场）',
    logHtml.includes('伤缺')&&!logHtml.includes('未登场'), logHtml.slice(0,80));

  /* 主界面现状格：伤缺文案 */
  urun(`renderTiles();`);
  ok('主界面现状格：伤缺 · 还剩 2 周（定位保留）',
    String(els['tile-minutes'].textContent).includes('伤缺')
    &&String(els['tile-minutes'].textContent).includes('2 周')
    &&String(els['tile-role'].textContent).length>0, els['tile-minutes'].textContent);
  ok('伤期现状格脚注仍写场均出场/还没有出场（不是横线）',
    String(els['tile-play-foot'].innerHTML).includes('出场'), els['tile-play-foot'].innerHTML);

  /* 健康路径回归（1205.0c 热修：初版 else-if 误吞健康分支，
     中流砥柱开局现状格三行全是占位横线 —— 玩家实测反馈）。
     三出身健康开局现状格必须写满：定位 + 预期上场 + 脚注。 */
  ['hometown','youth','genius'].forEach(org=>{
    urun(`newGame('H','中场','${org}','tech','box2box','none',42,'stable');
      fixtures=genFixture(G); viewRound=0; renderTiles();`);
    const role=String(els['tile-role'].textContent);
    const min=String(els['tile-minutes'].textContent);
    const foot=String(els['tile-play-foot'].innerHTML);
    ok(`健康开局现状格写满（${org}）：定位/预期上场/脚注都不是横线`,
      role.length>0&&role!=='—'&&min.includes('预期上场')&&foot.includes('出场')
      &&!min.includes('伤缺'), `${role} / ${min} / ${foot}`);
  });

  /* 赛程日历：伤期说明（训练照常 + 观战 + 还剩几周）
     —— 上面健康开局循环把 G 覆盖成了健康状态，这里先恢复伤期再测 */
  urun(`${TO20}('drama');
    G.playerInjury={weeks:2,total:3,minor:true,name:'脚踝扭伤',note:'x',week:19,reported:true};
    renderFixturePanel();`);
  ok('赛程日历伤期说明：照常训练 + 观战 + 还剩 2 周',
    els['fx-cal-note'].innerHTML.includes('照常训练')
    &&els['fx-cal-note'].innerHTML.includes('观战')
    &&els['fx-cal-note'].innerHTML.includes('2 周'), els['fx-cal-note'].innerHTML.slice(0,60));

  /* 模拟过场：伤缺行 + 康复行（simCineRow 实调） */
  urun(`simCineRow('inj','伤缺 R21','肌肉拉伤 · 预计 2 周无法上场');
        simCineRow('inj ok','康复 R23','队医放行 · 下周重新上场');`);
  ok('过场伤缺行/康复行写入 sim-feed',
    els['sim-feed'].children.length>=2
    &&els['sim-feed'].children.some(c=>String(c.className).includes('inj'))
    &&els['sim-feed'].children.some(c=>String(c.className).includes('ok')));

  /* 零 emoji（新增 UI 文案） */
  ok('队医报告与伤缺文案零 emoji',
    !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(
      ui.slice(ui.indexOf('1205.0c · 队医报告'),ui.indexOf('/* 用指定的比赛对象结算本周'))));
}

console.log(`\n==== injury-1205: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);