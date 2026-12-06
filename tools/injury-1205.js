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
ok('advanceSeason 重置伤病状态与本季配额（跨季重新掷 0/1/2）',
  /* 1205.2：跨季不再恢复常量预算 2，而是 resetInjuryQuota 重掷配额。 */
  /G_\.playerInjury=null; resetInjuryQuota\(G_\);/.test(eng)
  &&/function resetInjuryQuota\(g\)\{/.test(eng));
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

/* ---------- A2 章 · 1205.0d 关键事件 + 观战转播 + 死循环热修 ----------
   玩家原话：「模拟过程中如果遭遇伤病会卡住，这个应该加入到模拟的
   关键战逻辑中（更名关键事件），遇到伤病是否停下，同时现在遇到伤病时，
   比赛画面太粗糙，且继续不减少伤病时间，进入死循环」。
   四件事各上一道结构锁，端到端实调在 F/G 章。 */
console.log('\n-- A2 关键事件与观战转播 --');
ok('normalizeSimPlan 新增 stopInjury（默认开、旧档兼容）',
  /stopInjury: p\.stopInjury!==false/.test(eng));
ok('stopInjury 用 !==false 而非 !!（旧档缺字段必须迁移成开）',
  !/stopInjury: !!p\.stopInjury/.test(eng));
ok('面板更名「关键事件前停下」，旧标题「关键战前停下」已不在',
  html.includes('关键事件前停下')&&!html.includes('<h4>关键战前停下</h4>'));
ok('面板两个开关组齐全（stop / stopInjury）',
  html.includes('data-ss="stop"')&&html.includes('data-ss="stopInjury"'));
ok('两个开关都有说明文案（伤病停下讲清「训练照常 + 关闭则跑完」）',
  /data-ss="stopInjury"[\s\S]{0,400}训练照常/.test(html)
  &&/data-ss="stopInjury"[\s\S]{0,400}模拟继续跑完/.test(html));
ok('openSimSeason 布尔键集中列表（新增开关不用改两处判断）',
  /const SS_BOOL_KEYS=\['stop','stopInjury'\]/.test(ui)
  &&/SS_BOOL_KEYS\.indexOf\(key\)>=0/.test(ui));
ok('队医报告层 z-index 高于模拟过场（否则点不到「知道了」→ 模拟卡死）',
  (function(){
    const inj=(css.match(/#inj-layer\{z-index:(\d+)\}/)||[])[1];
    const cine=(css.match(/\.sim-cine\{z-index:(\d+)\}/)||[])[1];
    const cf=(css.match(/#confirm-layer\{z-index:(\d+)\}/)||[])[1];
    return inj&&cine&&cf&&+inj>+cine&&+inj<+cf;
  })(), (css.match(/#inj-layer\{z-index:(\d+)\}/)||['无'])[0]);
ok('模拟循环把伤病纳入停下判定（plan.stopInjury → exitReason=injury）',
  /if\(plan\.stopInjury\)\{[\s\S]{0,160}exitReason='injury';/.test(ui));
ok('伤病停下有独立收尾分支且在 endSeason 之前 return',
  (function(){
    const s=ui.indexOf('async function runSimSeason');
    const seg=ui.slice(s,ui.indexOf('/* ---------- 通用确认弹层 ---------- */'));
    const a=seg.indexOf("if(exitReason==='injury'&&stoppedInj)");
    const b=seg.lastIndexOf('endSeason()');
    return a>0&&b>a&&seg.slice(a,b).includes('return');
  })());
ok('伤病停下不触发赛季结算（剩下的伤缺周交给玩家）',
  /模拟已暂停：第 \$\{stoppedInj\.round\} 轮后遭遇/.test(ui));
ok('伤缺观战走真实播放路径（不再用 showMatchLayer 置空 matchState）',
  (function(){
    const s=ui.indexOf('function playMatch(');
    const seg=ui.slice(s,s+3000);
    const a=seg.indexOf('if(playerInjured(G))');
    const b=seg.indexOf('预生成两版比赛');
    const branch=seg.slice(a,b>a?b:a+1200);
    return branch.includes('startMatchPlayback(mi,fx,roundNo')
      &&branch.includes('spectateTimeline(mi,fx)')
      &&!branch.includes('showMatchLayer(');
  })());
ok('观战时间轴生成器快照/恢复 rngState（纯表现层零引擎消耗）',
  (function(){
    const s=ui.indexOf('function spectateTimeline(');
    const e=ui.indexOf('function renderSpectateFinal(');
    const seg=ui.slice(s,e>s?e:s+4000);
    return /const snap=\(G&&typeof G\.rngState==='number'\)\?G\.rngState:0;/.test(seg)
      &&/G\.rngState=snap;/.test(seg);
  })());
ok('观战复用 BG_EVENTS 球队文案（不写具体人名、场边视角）',
  (function(){
    const s=ui.indexOf('function spectateTimeline(');
    const seg=ui.slice(s,s+4000);
    return ['BG_EVENTS.teamGoal','BG_EVENTS.oppGoal','BG_EVENTS.teamMiss','BG_EVENTS.oppMiss']
      .every(t=>seg.includes(t));
  })());
ok('观战终场卡独立（伤情 + 康复进度，不摆个人数据宫格）',
  /function renderSpectateFinal\(m\)\{/.test(ui)
  &&/renderSpectateFinal\(matchState\.m\)/.test(ui)
  &&/renderSpectateFinal\(m\)/.test(ui));
ok('观战 HUD 第三格写「伤缺」而不是假评分',
  html.includes('id="mh-rating-label"')&&/rtLab\.textContent='伤缺'/.test(ui));
ok('观战半场拍带 spectate 标记（不给战术选择权）',
  /if\(b\.spectate\)\{[\s\S]{0,300}ht-coach-line/.test(ui));
ok('CSS 观战终场卡齐全（sp-inj / sp-inj-head / sp-inj-note / ss-sub）',
  ['.sp-inj','.sp-inj-head','.sp-inj-note','.ss-sub'].every(c=>css.includes(c)));
ok('1205.0d 新增文案零 emoji',
  !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(
    ui.slice(ui.indexOf('1205.0d · 伤缺观战转播'),ui.indexOf('async function runMatchBeats'))));

/* 观战时间轴：各比分下进球数/终场比分/分钟序/随机流守恒（纯函数级） */
{
  const tctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map,Promise,
    setTimeout:()=>0,clearTimeout:()=>{},setInterval:()=>0,clearInterval:()=>{},requestAnimationFrame:()=>0});
  tctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
  tctx.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],
    createElement:()=>({style:{},classList:{add(){},remove(){},toggle(){}},appendChild(){},setAttribute(){}}),
    addEventListener:()=>{},body:{}};
  tctx.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  tctx.location={reload:()=>{}};
  vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js']
    .map(f=>read('js/'+f)).join('\n'),tctx);
  const trun=x=>vm.runInContext(x,tctx);
  const res=JSON.parse(trun(`(function(){
    newGame('T','前锋','genius','tech','poacher','none',99,'drama');
    G.clubTier=1; G.clubIdx=8;
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
    fixtures=genFixture(G); viewRound=0;
    G.playerInjury={weeks:3,total:3,minor:false,name:'腿筋撕裂',note:'x',week:1,reported:true};
    const out=[];
    [[0,0],[1,0],[0,2],[3,3],[5,2],[7,6]].forEach(sc=>{
      const before=G.rngState;
      const m={score:sc,win:sc[0]>sc[1],draw:sc[0]===sc[1]};
      const bs=spectateTimeline(m,{opp:'X',home:true});
      const gs=bs.filter(b=>b.type==='bg'&&!b.near);
      const ft=bs[bs.length-1];
      const mins=bs.filter(b=>typeof b.minute==='number').map(b=>b.minute);
      const dup=gs.map(b=>b.minute).filter((v,i,a)=>a.indexOf(v)!==i);
      out.push({sc:sc.join('-'),
        countOk:gs.filter(b=>b.side===0).length===sc[0]&&gs.filter(b=>b.side===1).length===sc[1],
        ftOk:ft.score[0]===sc[0]&&ft.score[1]===sc[1],
        rngOk:G.rngState===before, dupOk:dup.length===0,
        orderOk:mins.every((v,i)=>i===0||v>=mins[i-1]),
        htOk:bs.some(b=>b.type==='halftime'&&b.spectate)});
    });
    return JSON.stringify(out);
  })()`));
  ok('观战时间轴：六种比分进球数都对得上', res.every(r=>r.countOk), JSON.stringify(res.map(r=>r.sc)));
  ok('观战时间轴：终场比分 = 引擎掷定的比分', res.every(r=>r.ftOk));
  ok('观战时间轴：零引擎随机消耗（六种比分逐一守恒）', res.every(r=>r.rngOk));
  ok('观战时间轴：进球分钟不重复（同分钟两球读起来像 bug）', res.every(r=>r.dupOk));
  ok('观战时间轴：分钟单调不减（含半场 45 与终场 90）', res.every(r=>r.orderOk));
  ok('观战时间轴：0-0 也有内容（射失镜头，不是空画面）',
    trun(`(function(){
      const bs=spectateTimeline({score:[0,0],win:false,draw:true},{opp:'X',home:true});
      return bs.filter(b=>b.type==='bg'&&b.near).length>=1;
    })()`)===true);
}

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
  ok('stable 整季球员伤病恒 null、配额与预算恒 0',
    /* 1205.2：stable 走 resetInjuryQuota 的 !injuryEvents 分支 ——
       quota=0 / budget=0，整季零掷骰。旧断言 budget===2 已不适用。 */
    a.inj===0&&a.budget===0, `inj ${a.inj} / budget ${a.budget}`);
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
        rows.push({age:G.age,rng:G.rngState,ca:calcCA(G),goals:G.seasonStats.goals,apps:G.seasonStats.apps,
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
    /* 1205.6 M3 重定标（owner 裁决：保留 M3 并重定基线）
       ------------------------------------------------------------
       原锁：6 组 stable 用例 × 12 季与 1205.0b 基线整段逐比特一致。
       M3 释放 27~30 平台期比赛维持系数（0 → 0.15），差异落在第 11~12 季
       （天才 27~28 岁）。归因见 tools/_probe-m3attr-12056.js：
       强制回 0 后 6/6 逐比特复原（M3 单变量 high）、双跑 6/6 一致
       （确定性未破坏）、27 岁前零差异（作用域严格）。
       改为四锁：① 27 岁前逐比特 = 基线 ② 强制回 0 后整段 = 基线
       ③ 双跑一致 ④ 27~30 CA 漂移 ≤8。
       本套件另有的「stable 整季零伤病零 RNG」锁不受影响（M3 零 RNG）。 */
    const pre27=s=>JSON.stringify(JSON.parse(s).rows.filter(r=>r.age<27));
    cases.forEach(c=>{
      const query=`${SEASON_BASE}(${c[4]===null?'null':"'"+c[4]+"'"},${c[0]},${c[1]},8,'${c[2]}','${c[3]}',12)`;
      const oldS=OLD(query), newS=run(query);
      const tag=`${c[2]}/${c[3]} T${c[1]} ${c[4]||'不传'} seed${c[0]}`;
      /* 1205.10 I4：M3 三锁改在「I4 回滚口径」下判定 ——
         语义未放宽（仍要求 M3 是 27~30 段的唯一变量），
         只是把 I4 这个已知的第二变量先按住。
         I4 自身的单变量证明由下方「I4归因」锁 + p2d-120510 承担。 */
      const i4Src0=read('js/engine.js').replace('const ROLE_UP_MIN_LOW=6.3;','const ROLE_UP_MIN_LOW=6.5;');
      const i4Ctx0=mkCtx([read('js/leagues.js'),read('js/data.js'),read('js/league.js'),read('js/cups.js'),i4Src0]);
      const I4R=q=>vm.runInContext(q,i4Ctx0);
      const newS0=I4R(query);
      ok(`M3作用域 ${tag} · 27岁前逐比特 = 基线（I4 回滚口径）`, pre27(oldS)===pre27(newS0));
      ok(`M3确定性 ${tag} · 同 seed 双跑逐比特一致`, newS===run(query));
      const ro=JSON.parse(oldS).rows, rn=JSON.parse(newS0).rows;
      const maxD=Math.max.apply(null,ro.map((r,i)=>(r.age>=27&&r.age<=30)?Math.abs(r.ca-rn[i].ca):0).concat([0]));
      ok(`M3预算 ${tag} · 27~30 CA 漂移 ≤8（维持量级）`, maxD<=8, `最大 ${maxD}`);
      I4R(`(function(){const _m=matchAgeFactor;
        matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0; return _m(a); };})()`);
      const zeroS=I4R(query);
      ok(`M3归因 ${tag} · 强制27~30回0后整段逐比特 = 基线（单变量证明，I4 回滚口径）`,
        oldS===zeroS,
        oldS===zeroS?'':`首个差异季 ${JSON.parse(oldS).rows.findIndex((r,i)=>JSON.stringify(r)!==JSON.stringify(JSON.parse(zeroS).rows[i]))+1}`);
      /* ---- 1205.10 I4 归因维度（不删原锁，加一层）----
         I4 把 t4/t5 升先发门槛 6.5 → 6.3（js/engine.js ROLE_UP_MIN_LOW）。
         T3 seed777 用例开档 t3，但赛季中定位下滑会降到 t4/t5，
         落进 I4 射程 → 「27 岁前逐比特 = 1205.0b 基线」不再成立。
         其余 5 用例（t1/t2/t5）不受影响。
         处置：原四锁全部保留，另加 I4 归因锁 —— 把 ROLE_UP_MIN_LOW
         与 matchAgeFactor 同时回旧值后必须整段逐比特复原。
         这比「推进快照」强：证明漂移是 I4+M3 两个已知变量，
         第三个变量（误改训练曲线/随机流）会被这条锁抓住。 */
      const I4RUN=I4R;
      I4RUN(`(function(){const _m=matchAgeFactor;
        matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0; return _m(a); };})()`);
      const bothS=I4RUN(query);
      ok(`I4归因 ${tag} · 门槛回6.5 + 27~30回0 后整段逐比特 = 基线（双变量证明）`,
        oldS===bothS,
        oldS===bothS?'':`首个差异季 ${JSON.parse(oldS).rows.findIndex((r,i)=>JSON.stringify(r)!==JSON.stringify(JSON.parse(bothS).rows[i]))+1}`);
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
  /* 1205.2 重定标（第 2 问：drama 必须有健康赛季）。
     旧口径「每季必伤 1~2 次」把零伤赛季压到 20%，用户实测「没有健康赛季」。
     新实现季初掷配额 0/1/2（权重 22/40/38），落地约 0.85 次/季、
     零伤赛季约 39%。以下阈值按 24 seed × 12 季真实路径实测反推，
     不是拍脑袋 —— 改权重必须同步改这里，否则护栏失去意义。 */
  ok('288 季平均伤病次数落在配额档 [0.65, 1.10]（约 0~2 次/季）',
    avg('cnt')>=0.65&&avg('cnt')<=1.10, avg('cnt').toFixed(2));
  ok('硬上限：没有任何一季超过 2 次', over===0, `超预算 ${over} 季`);
  ok('零伤赛季占比 [28%, 52%]（健康赛季是常态之一，不是罕见事件）',
    zero>=0.28&&zero<=0.52, (zero*100).toFixed(1)+'%');
  ok('0/1/2 三档配额都真实出现（不是只掷 1 和 2）',
    cnts.includes(0)&&cnts.includes(1)&&cnts.includes(2),
    JSON.stringify([0,1,2].map(k=>k+':'+cnts.filter(c=>c===k).length)));
  ok('轻伤占比 [60%, 80%]（1~2 周为主）',
    mi/(mi+ma)>=0.60&&mi/(mi+ma)<=0.80, (mi/(mi+ma)*100).toFixed(1)+'%');
  ok('平均伤缺周数 [1.2, 2.6]（不掐断成长曲线）',
    avg('weeksLost')>=1.2&&avg('weeksLost')<=2.6, avg('weeksLost').toFixed(2));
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
ok('预算守恒：新增次数 + 剩余预算 = 季初配额（每季，1205.2 配额制）',
  run(`(function(){
    let bad=0;
    for(let sd=0;sd<20;sd++){
      newGame('I','前锋','genius','tech','poacher','none',7000+sd*17,'drama');
      const q0=G.injuryQuota;
      let used=0;
      for(let w=0;w<38;w++){
        const f=advancePlayerInjury(G,38-w);
        if(f.fresh) used++;
        if(f.recovered) G.playerInjury=null;
      }
      if(used+G.injuryBudgetPlayer!==q0) bad++;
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

  /* 伤缺观战转播（手动路径）
     1205.0d：旧版走 showMatchLayer 三行文字，且该函数把 matchState 置 null，
     closeMatchLayer 的结算闸门 `pendingSettle && matchState` 恒 false ——
     伤缺周永不结算、伤病周数永不递减（玩家实测死循环）。
     现在走真实播放路径：spectate 标记 + 球队级时间轴 + matchState 齐全。 */
  let e4=null;
  try{ urun(`${TO20}('drama');
    G.playerInjury={weeks:2,total:2,minor:true,name:'肌肉拉伤',note:'x',week:20,reported:true};
    G.trainPlan={line:'tech',nature:'basic',days:3,picks:[]};
    playMatch(false);`); }
  catch(e){ e4=e.message; }
  ok('手动伤缺走观战转播层（标题明说伤缺观战）',
    !e4&&els['match-layer']._cls.has('show')
    &&String(els['match-title'].textContent).includes('伤缺观战'), e4||'');
  ok('观战建立真实 matchState（死循环根因已修：关层能结算）',
    urun('!!matchState && !!pendingSettle && matchState.m.spectate===true')===true);
  ok('观战时间轴非空：kickoff + 进球/射失 + 半场 + 终场',
    urun(`(function(){
      const bs=matchState.m.beats;
      return Array.isArray(bs)&&bs.length>=3
        && bs[0].type==='kickoff'
        && bs.some(b=>b.type==='halftime'&&b.spectate)
        && bs[bs.length-1].type==='fulltime';
    })()`)===true);
  ok('观战时间轴进球数 = 比分（逐球累加，终场对得上）',
    urun(`(function(){
      const m=matchState.m, gs=m.beats.filter(b=>b.type==='bg'&&!b.near);
      const my=gs.filter(b=>b.side===0).length, op=gs.filter(b=>b.side===1).length;
      const ft=m.beats[m.beats.length-1];
      return my===m.score[0]&&op===m.score[1]
        && ft.score[0]===m.score[0]&&ft.score[1]===m.score[1];
    })()`)===true);
  ok('观战半场不给战术选择权（你不在场上，喊不了这一嗓子）',
    urun(`matchState.m.beats.filter(b=>b.type==='halftime').every(b=>b.spectate===true)`)===true);
  ok('观战画面零引擎随机消耗（生成前后 rngState 一致）',
    urun(`(function(){
      const before=G.rngState;
      const m2={score:[2,1],win:true,draw:false};
      spectateTimeline(m2,{opp:'X',home:true});
      return G.rngState===before;
    })()`)===true);
  /* 跳过 → 终场卡：伤情 + 康复进度 + 「队友替你踢完 / 训练照常」 */
  urun('skipMatchPlayback();');
  ok('观战终场卡说明「队友替你踢完 + 训练照常」',
    els['match-lines'].innerHTML.includes('队友替你踢完')
    &&els['match-lines'].innerHTML.includes('训练照常'),
    els['match-lines'].innerHTML.slice(0,60));
  ok('观战终场卡带伤情 + 还剩几周 + 康复进度条',
    els['match-lines'].innerHTML.includes('肌肉拉伤')
    &&els['match-lines'].innerHTML.includes('sp-inj')
    &&els['match-lines'].innerHTML.includes('st-inj-bar')
    &&els['match-lines'].innerHTML.includes('康复进度'));
  ok('观战终场不摆个人数据六宫格（0 分钟没有数据可展示）',
    !els['match-lines'].innerHTML.includes('final-grid'));
  /* 死循环回归：关层必须真的结算 —— 联赛轮次推进 + 伤病周数递减 */
  {
    const before=urun(`(function(){
      return JSON.stringify({vr:viewRound,lg:G.league.round,w:G.playerInjury?G.playerInjury.weeks:null});
    })()`);
    const b=JSON.parse(before);
    let e5=null;
    try{ urun('closeMatchLayer();'); }catch(e){ e5=e.message; }
    const a=JSON.parse(urun(`(function(){
      return JSON.stringify({vr:viewRound,lg:G.league.round,w:G.playerInjury?G.playerInjury.weeks:null});
    })()`));
    ok('关层真的结算：联赛已推进到本轮（旧版恒停在上一轮）',
      !e5&&a.lg===b.vr, `${e5||''} lg ${b.lg}→${a.lg} / vr=${b.vr}`);
    ok('关层后伤病周数递减（死循环已修：2 周 → 1 周）',
      !e5&&b.w===2&&a.w===1, `${b.w} → ${a.w}`);
    ok('结算后 pendingSettle 已清（不会重复入账）', urun('pendingSettle')===null);
  }
  /* 连续伤缺两周：第二周照常结算，归零自动康复 */
  {
    let e6=null;
    try{ urun(`G.trainPlan={line:'tech',nature:'basic',days:3,picks:[]};
      G.roundTrained=-1; G.planRound=viewRound;
      playMatch(false); skipMatchPlayback(); closeMatchLayer();`); }
    catch(e){ e6=e.message; }
    ok('伤缺最后一周结算后自动康复（playerInjury 归 null）',
      !e6&&urun('G.playerInjury')===null, e6||'');
    ok('康复消息已写 injuryNews.recovered（UI 弹一次放行提示）',
      urun('!!(G.injuryNews&&G.injuryNews.recovered)')===true);
  }

  /* 表格「伤缺」文案（renderDataPanel 用 createElement 建表，桩里读 children） */
  urun(`G.matchLog=[{round:21,opp:'X',home:true,score:[1,0],rating:6.0,goals:0,assists:0,
    minutes:0,subbed:false,motm:false,played:false,injured:true,impact:0}];
    renderDataPanel();`);
  const logTbl=els['season-log'].children[0];
  const logHtml=logTbl?logTbl.children.map(tr=>tr.innerHTML).join(''):'';
  ok('数据面板最近比赛：伤缺（不是未登场）',
    logHtml.includes('伤缺')&&!logHtml.includes('未登场'), logHtml.slice(0,80));

  /* 主界面现状格：伤缺文案
     —— 上面两周伤缺已结算到康复（这正是死循环修复的证明），
     这里重新置一份在伤状态再测展示层。 */
  urun(`G.playerInjury={weeks:2,total:3,minor:true,name:'肌肉拉伤',note:'x',week:20,reported:true};
    renderTiles();`);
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

/* ---------- G 章 · 模拟关键事件端到端（真跑异步 runSimSeason） ----------
   这一章是「模拟遇到伤病会卡住」的直接回归：
   旧版 #inj-layer 继承 .overlay 的 z-index:50，被 .sim-cine(56) 完全盖住，
   玩家点不到「知道了」→ runSimSeason 里 `await new Promise(res=>showInjuryReport(fi,res))`
   永不 resolve → 模拟卡死。这里用真 setTimeout + 真异步循环验证：
     · 开了 stopInjury：报告弹出 → 点掉 → 模拟停下（不跑满、不结算赛季）
     · 关了 stopInjury：报告弹出 → 点掉 → 模拟继续跑满
   两种情况都必须在有限时间内 resolve（卡死会触发超时判 FAIL）。 */
console.log('\n-- G 模拟关键事件端到端 --');
/* DOM 桩工厂：G 章（模拟）与 H 章（手动双赛周）各建一个**独立上下文**。
   不能共用 —— G 章跑完两次 runSimSeason 后残留 simTestNoWait=true、
   advancePlayerInjury 的强制伤情桩、被改写的 toast/wait，会让 H 章
   「推进到目标周」的循环失控（实测一路冲到第 20 季）。
   而同一上下文里重新加载引擎又会撞 const 重复声明。故抽成工厂。 */
function makeDomCtx(){
  const gctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map,Promise,setTimeout,clearTimeout,
    setInterval,clearInterval,requestAnimationFrame:f=>f()});
  const gels={};
  function gEl(id){
    const el={id,tagName:'DIV',_text:'',_html:'',_cls:new Set(),dataset:{},_attr:{},
      style:{setProperty(){},removeProperty(){},getPropertyValue:()=>''},
      children:[],disabled:false,onclick:null,parentNode:null,
      get textContent(){return this._text;}, set textContent(v){this._text=String(v);},
      get innerHTML(){return this._html;},
      set innerHTML(v){this._html=String(v); if(this._html==='') this.children.length=0;},
      get className(){return [...this._cls].join(' ');},
      set className(v){this._cls=new Set(String(v).split(/\s+/).filter(Boolean));},
      classList:{add:(...c)=>c.forEach(x=>el._cls.add(x)),remove:(...c)=>c.forEach(x=>el._cls.delete(x)),
        contains:c=>el._cls.has(c),
        toggle:(c,on)=>{if(on===undefined)on=!el._cls.has(c);on?el._cls.add(c):el._cls.delete(c);return on;}},
      appendChild:c=>{el.children.push(c);return c;},
      removeChild:c=>{const i=el.children.indexOf(c);if(i>=0)el.children.splice(i,1);return c;},
      remove(){},insertBefore:c=>{el.children.unshift(c);return c;},
      querySelector:sel=>{
        if(!sel) return null;
        if(sel[0]==='#') return gels[sel.slice(1)]||null;
        el._tags=el._tags||{};
        if(!el._tags[sel]) el._tags[sel]=gEl(el.id+'>'+sel);
        return el._tags[sel];
      },
      querySelectorAll:()=>[],addEventListener(){},
      setAttribute:(k,v)=>{el._attr[k]=String(v);el.dataset[k]=String(v);},
      getAttribute:k=>el._attr[k]!=null?el._attr[k]:null,
      removeAttribute:k=>{delete el._attr[k];delete el.dataset[k];},
      focus(){},blur(){},click(){if(el.onclick&&!el.disabled)el.onclick({target:el});},
      closest:()=>null,insertAdjacentHTML(){},scrollTop:0,scrollHeight:0,offsetHeight:0,getContext:()=>null};
    return el;
  }
  [...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{ gels[id]=gEl(id); });
  ['ht-desc','cd-list','btn-attr-legend','btn-newseason'].forEach(id=>{ if(!gels[id]) gels[id]=gEl(id); });
  const gstore={};
  gctx.document={getElementById:id=>gels[id]||null,
    querySelector:sel=>(sel&&sel[0]==='#')?(gels[sel.slice(1)]||null):null,
    querySelectorAll:()=>[],
    createElement:tag=>{const e=gEl('');e.tagName=String(tag).toUpperCase();return e;},
    addEventListener:()=>{},body:gEl('body')};
  gctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
  gctx.localStorage={getItem:k=>(k in gstore?gstore[k]:null),
    setItem:(k,v)=>{gstore[k]=String(v);},removeItem:k=>{delete gstore[k];}};
  gctx.location={reload:()=>{}};
  vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js']
    .map(f=>read('js/'+f)).join('\n'),gctx);
  const grun=s=>vm.runInContext(s,gctx);
  const gtoasts=[];
  gctx.__toasts=gtoasts;
  grun(`(function(){ const _t=toast; toast=function(m){ __toasts.push(String(m)); return _t(m); }; })()`);
  return {gctx,gels,grun,gtoasts};
}
{
  const {gctx,gels,grun,gtoasts}=makeDomCtx();

  /* 造一个「本周必受伤」的局。
     不能简单桩 rnd 的第一次调用 —— 那一次属于 simMatch 的比分泊松，
     不是伤病掷骰（实测一场比赛要消耗 70+ 次随机）。
     正确做法：桩 advancePlayerInjury 本身，先调原函数（保持随机流
     推进量不变），若这一周没掷出新伤就补一份确定性伤情。
     这样「受伤」确定发生，且随机流消耗与真实路径一致。 */
  const setup=`(function(seed){
    newGame('模拟伤病','前锋','genius','tech','poacher','none',seed,'drama');
    G.clubTier=1; G.clubIdx=8; G.roleId='key'; G.attr.stamina=16;
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
    fixtures=genFixture(G); viewRound=0;
    G.fitness=fitMax(G);
    G.trainPlan={line:'tech',nature:'basic',days:3,picks:[]}; G.planRound=0;
    G.saveSlot=1;
    const _adv=advancePlayerInjury; let forced=false;
    advancePlayerInjury=function(g,w){
      const r=_adv(g,w);
      const gg=g||G;
      if(!forced&&!r.fresh&&!r.recovered&&!gg.playerInjury&&(gg.league?gg.league.round:0)>=2){
        forced=true;
        gg.playerInjury={weeks:3,total:3,minor:false,name:'腿筋撕裂',
          note:'需要完整康复周期。',week:1,reported:false};
        gg.injuryBudgetPlayer=Math.max(0,(gg.injuryBudgetPlayer||2)-1);
        return {fresh:gg.playerInjury,recovered:false};
      }
      return r;
    };
  })`;

  /* 跑一次模拟：报告弹出后自动点「知道了」（模拟玩家），
     带 8 秒超时 —— 卡死（Promise 永不 resolve）会在这里被判 FAIL。
     跑满整季时 endSeason 会先弹「整季成长报告」等玩家点确认才归档
     （既有设计），所以这里也要点掉 #rp-ok，否则 history 恒 0。 */
  async function runOnce(stopInjury,seed){
    grun(`${setup}(${seed});`);
    grun('simTestNoWait=true;');
    gtoasts.length=0;
    const p=grun(`runSimSeason(normalizeSimPlan({stop:false,stopInjury:${stopInjury}}))`);
    /* 轮询：报告层亮了就点掉；赛季报告亮了也点掉（模拟玩家一路确认）。
       1205.1 P3：管理层约谈层（board-layer）与队医报告同纪律 ——
       模拟里 await 玩家点掉才继续，不点就卡在第 19 轮。这里一并自动确认。 */
    let clicked=false, waited=0, tailConfirmed=false;
    while(waited<8000){
      if(gels['inj-layer']._cls.has('show')){
        const b=gels['inj-ok']; if(b&&b.onclick) b.onclick({target:b});
        clicked=true;
      }
      if(gels['board-layer']&&gels['board-layer']._cls.has('show')){
        const b=gels['bd-ok']; if(b&&b.onclick) b.onclick({target:b});
      }
      if(gels['ov-report']&&gels['ov-report']._cls.has('show')){
        const b=gels['rp-ok']; if(b&&b.onclick){ b.onclick({target:b}); tailConfirmed=true; }
      }
      if(clicked&&waited>1200) break;
      await new Promise(r=>setTimeout(r,20)); waited+=20;
    }
    let timedOut=false;
    await Promise.race([p,new Promise(r=>setTimeout(()=>{timedOut=true;r();},8000))]);
    /* 收尾提示链是 3400ms 的延迟 toast（与关键战停下同一套节奏），
       等它落定再读，否则第二条提示还没发出来就被判缺失。 */
    await new Promise(r=>setTimeout(r,3600));
    return {clicked,timedOut,tailConfirmed,
      vr:grun('viewRound'),flen:grun('fixtures.length'),
      lgRound:grun('G.league?G.league.round:0'),season:grun('G.season'),
      histApps:grun('G.history.length?G.history[G.history.length-1].apps:0'),
      histCup:grun('G.history.length?(G.history[G.history.length-1].cupApps||0):0'),
      hist:grun('G.history.length'),
      cineShown:gels['sim-cine']._cls.has('show'),
      injShown:gels['inj-layer']._cls.has('show'),
      toasts:gtoasts.slice(),
      shown:Object.keys(gels).filter(k=>gels[k]._cls&&gels[k]._cls.has('show'))};
  }

  (async()=>{
    const on=await runOnce(true,20261205);
    ok('开启「遭遇伤病停下」：队医报告真的弹出（不再被过场层盖住）',
      on.clicked&&!on.timedOut, `clicked=${on.clicked} timeout=${on.timedOut}`);
    ok('点掉报告后模拟自行停下（有限时间内 resolve，不卡死）', !on.timedOut);
    ok('停下时未跑满整季（剩下的伤缺周交给玩家）',
      on.vr<on.flen, `${on.vr}/${on.flen}`);
    ok('停下时未触发赛季结算（不替玩家把赛季做完）', on.hist===0, `history=${on.hist}`);
    ok('停下后过场层已收起、报告层也已收起', !on.cineShown&&!on.injShown);
    ok('停下提示说清「第 N 轮后遭遇伤情 + 预计缺阵几周」',
      on.toasts.some(t=>t.includes('模拟已暂停')&&t.includes('预计缺阵')),
      on.toasts.filter(t=>t.includes('模拟已暂停')).join(' | '));
    ok('停下提示告诉玩家伤期训练照常、剩下几轮自己安排',
      on.toasts.some(t=>t.includes('训练照常')&&t.includes('交给你安排')),
      on.toasts.filter(t=>t.includes('训练照常')).join(' | '));

    const off=await runOnce(false,20261205);
    ok('关闭「遭遇伤病停下」：报告仍弹一次（伤情必须让玩家知道）',
      off.clicked&&!off.timedOut, JSON.stringify({clicked:off.clicked,to:off.timedOut,vr:off.vr,shown:off.shown,tail:off.tailConfirmed}));
    ok('关闭后模拟继续跑满整季（开关真的生效）',
      /* 1205.2 改口径。旧断言用 `histApps>=30` 当「跑满整季」的代理，
         但出场数还受**定位**影响：本种子第 24 轮降为常规先发，
         替补未登场的场次 played=false 不计 apps，实测 apps=27 ——
         赛季其实完整跑完了（history=1 / season=2 / viewRound 归 0）。
         直接锁「赛季真的结算了」而不是锁出场数：
           hist>=1（已归档）+ season 推进 + vr 归 0 + flen 仍是整季 38。
         对照组（开启停下）hist===0 且 vr<flen，两条互斥，判别力不变。 */
      off.hist>=1&&off.season===2&&off.vr===0&&off.flen===38&&off.histApps>0,
      JSON.stringify({apps:off.histApps,hist:off.hist,season:off.season,vr:off.vr,flen:off.flen}));
    ok('关闭后正常走赛季结算', off.hist>=1, `history=${off.hist}`);
    ok('关闭后不弹「模拟已暂停」（那是停下才有的话）',
      !off.toasts.some(t=>t.includes('模拟已暂停')));

    /* 旧档兼容：没有 stopInjury 字段 → 迁移成「开」 */
    ok('旧档 simPlan 缺 stopInjury → 归一化成 true（新功能对老玩家生效）',
      grun(`normalizeSimPlan({line:'avg',half:'normal',stop:false}).stopInjury`)===true);
    ok('显式关闭 stopInjury 保留 false（玩家选择被尊重）',
      grun(`normalizeSimPlan({stopInjury:false}).stopInjury`)===false);
    ok('非法 stopInjury 值按 !==false 处理（只有 false 才关）',
      grun(`normalizeSimPlan({stopInjury:0}).stopInjury`)===true);
    await runH();
    console.log(`\n==== injury-1205: ${pass} PASS / ${fail} FAIL ====`);
    process.exit(fail?1:0);
  })();
}

/* ---------- H 章 · 伤缺 + 双赛周手动路径（1205.2 第 1 问） ----------
   用户实测：「伤病时如果有一周双赛，周中比赛结束后会停住，
   无法继续到周末的联赛」。根因在 playTrainingCinematic 的杯赛分支：
   伤缺时 playCupMatch 走的是「观战结算」路径，它**同步返回 false**
   （没有比赛可播），旧代码却无条件 `return`，于是过场链在杯赛处断掉，
   周末联赛的 playMatch 永远不会被调用 → viewRound 停在原地。
   修法：杯赛分支改成 `if(playCupMatch(false)) return; continue;`
   —— 真播了比赛才交给比赛层续播，观战结算则继续往下走联赛。
   这里用真异步链 + 真 setTimeout 复现整周，卡死会触发超时判 FAIL。
   **独立上下文**：G 章残留 simTestNoWait / 强制伤情桩会污染这里
   （实测共用上下文时「推进到目标周」一路冲到第 20 季）。 */
async function runH(){
  console.log('\n-- H 伤缺双赛周 --');
  const {gels,grun,gtoasts}=makeDomCtx();
  grun(`wait=function(ms){ return new Promise(res=>setTimeout(res,1)); };`);
  const dblSetup=`(function(seed){
      newGame('双赛伤缺','前锋','genius','tech','poacher','none',seed,'drama');
      G.clubTier=2; G.clubIdx=3; G.roleId='key'; G.attr.stamina=16;
      G.league=createLeague(2,3,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
      fixtures=genFixture(G); viewRound=0;
      G.fitness=fitMax(G);
      G.trainPlan={line:'tech',nature:'basic',days:3,picks:[]}; G.planRound=0;
      G.saveSlot=1;
      G.playerInjury={weeks:3,total:3,minor:false,name:'腿筋撕裂',note:'x',week:1,reported:true};
    })`;
    /* 结构锁：杯赛分支必须 continue，不能无条件 return */
    ok('训练过场杯赛分支：观战结算后继续走联赛（不中断过场链）',
      /if\(playCupMatch\(false\)\) return;\s*\n\s*continue;/.test(ui),
      (ui.match(/if\(playCupMatch\(false\)\) return;/g)||[]).length+' 处');

    const dblWeeks=JSON.parse(grun(`(function(){
      ${dblSetup}(20261204);
      const out=[];
      for(let w=1;w<=38;w++){ if(isDoubleWeek(w,G)) out.push(w); }
      return JSON.stringify(out);
    })()`));
    ok('英冠档存在双赛周（场景可复现）', dblWeeks.length>0, JSON.stringify(dblWeeks));

    async function driveDoubleWeek(target){
      grun(`${dblSetup}(20261204);`);
      /* 用引擎结算推进到目标周前（endSeason 同款时序），再注入 3 周伤 */
      grun(`(function(){
        while(viewRound<${target-1}){
          const p=G.trainPlan;
          if(!weekTrained(G)) doTraining(p.line,p.nature,p.days,p.picks||[]);
          const shieldWk=shieldPending(G);
          if(cupWeekPreview(G)) cupPlayWeek(cupAutoAppearance(G),G);
          if(shieldWk) continue;
          prepareMatchFitness();
          const fx=fixtures[viewRound];
          const m=simMatch(G,fx.opp,fx.home,'normal');
          const days=weekTrained(G)?(G.trainDays||0):0;
          viewRound++;
          applyWeekResult(m,days);
        }
        G.playerInjury={weeks:3,total:3,minor:false,name:'腿筋撕裂',note:'x',week:1,reported:true};
        G.trainPlan={line:'tech',nature:'basic',days:3,picks:[]}; G.planRound=viewRound;
      })()`);
      const pre=JSON.parse(grun(`JSON.stringify({vr:viewRound,dbl:isDoubleWeekNow(G),
        cw:!!cupWeekPreview(G),trained:weekTrained(G)})`));
      gtoasts.length=0;
      grun('doWeek()');
      const t0=Date.now();
      let lastVr=pre.vr, lastChange=Date.now(), done=false;
      while(Date.now()-t0<20000){
        ['inj-ok','rp-ok','bd-ok','demote-ok','cd-ok'].forEach(id=>{
          const lay={'inj-ok':'inj-layer','rp-ok':'report-layer','bd-ok':'board-layer',
            'demote-ok':'demote-layer','cd-ok':'cup-draw-layer'}[id];
          const L=gels[lay], b=gels[id];
          if(L&&L._cls.has('show')&&b&&b.onclick) b.onclick({target:b});
        });
        /* 比赛层只在「继续」态点掉（播放中不点，模拟真实玩家等播完） */
        const ml=gels['match-layer'], mc=gels['btn-match-close'];
        if(ml&&ml._cls.has('show')&&mc&&mc.onclick&&mc.textContent==='继续') mc.onclick({target:mc});
        const vr=grun('viewRound');
        if(vr!==lastVr){ lastVr=vr; lastChange=Date.now(); }
        if(vr>=target){ done=true; break; }
        if(Date.now()-lastChange>6000) break;   /* 6 秒无推进 = 卡死 */
        await new Promise(r=>setTimeout(r,40));
      }
      const st=JSON.parse(grun(`JSON.stringify({vr:viewRound,
        injury:G.playerInjury?G.playerInjury.weeks:null,
        pendingSettle:!!pendingSettle,pendingCup:!!pendingCupSettle,
        trainCine:document.querySelector('#train-cine').classList.contains('show'),
        cupPending:!!cupWeekPreview(G)})`));
      return {pre,done,st,toasts:gtoasts.slice()};
    }

    if(dblWeeks.length){
      const d=await driveDoubleWeek(dblWeeks[0]);
      ok('伤缺双赛周：进入时确实是双赛 + 有杯赛 + 在伤',
        d.pre.dbl===true&&d.pre.cw===true, JSON.stringify(d.pre));
      ok('伤缺双赛周：周中杯赛结束后联赛照常推进（不再卡死）',
        d.done&&d.st.vr>=dblWeeks[0], JSON.stringify(d.st));
      ok('伤缺双赛周：杯赛已结算、不再挂着待办',
        d.st.cupPending===false, JSON.stringify(d.st));
      ok('伤缺双赛周：杯赛走伤缺观战（有播报、无个人数据）',
        d.toasts.some(t=>t.includes('伤缺')), d.toasts.filter(t=>t.includes('伤缺')).join(' | '));
      ok('伤缺双赛周：训练过场层已收起（链没断在中途）',
        d.st.trainCine===false, JSON.stringify(d.st));
    }
}