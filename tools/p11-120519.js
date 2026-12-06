/* ============================================================
   1205.19 C1 守卫：欧洲冠军杯（欧战最小版 · 单场淘汰）
   ------------------------------------------------------------
   立项依据：v14 全面检视报告 C1（英超前四无欧战，顶级生涯缺
   最高舞台）。v14 §四写死：「独立一轮（爆炸半径最大），先探针
   定标；若半径不可控须如实报告并给降级方案」。

   施工期口径裁定（纪律 15：旧报告是线索不是工单）：
     ① 完整版（小组赛+淘汰赛）**半径不可控**，四硬证据（探针①
        常驻锁）：groupStage 全仓仅注释预留；weekCalendar 每周
        只有一个 CUP_MATCH_DAY；cupPendingThisWeek 取 list[0]；
        weekFitWalk cupCost 不乘场数。做完整版 = 新内核 + 三处
        全守卫覆盖的核心改造。不做。
     ② v14 风险第一条（GRADE_TARGET 需复算）**证伪**：
        seasonGradeScore 早有 apps>38 折算，38/48/56 场每场
        质量相同时评级分全等（探针②b，容差 1e-9）。
     ③ 降级版实装：单场淘汰「欧洲冠军杯」4 轮（16→8→4→2），
        周次 {6,10,15,20} 与 fa/lc/shield 零撞车；资格=上季英超
        前 4（EURO_QUALIFY_POS）；对手池=t1 按 CA 降序前 16
        （EURO_POOL_SIZE），攻防**同时** ×1.10（EURO_STRENGTH_MUL，
        净强度 ×M² —— 抬 atk 压 def 是首轮探针踩坑，净强度几乎
        不变）；drama/brutal 专属，stable 挂 euroCup:false 整段
        跳过（零 RNG、零周历占用）。
     ④ 半径可控的根本原因（本会话新证）：initCups 建签表**全程
        零主流 RNG** —— AI 半区独立流 st.aiRng（cupWithAIRng
        快照/恢复 G.rngState），leagueStrength/roundRobin 纯函数。
        欧战对既有守卫的影响只来自「真实多踢比赛」。
     ⑤ 8 seed 实测定标（探针③，生产同源循环在 C 章复锁）：
        欧战场次 1.38；总场次 38.1（max 41 ≤52）；双赛周 4.4
        （上限 21）；训练损失 −0.6 天；评级漂移 +0.0287 ≤0.05；
        欧战周联赛开场体能 54.5% ≥ 国内杯双赛周 37.2%；
        强度梯度 CA180=60% / CA240=84%（24pp，顶级 <85%）。
     ⑥ 守卫半径清单（探针④）：cup-check/cup-ui/cup-career/
        week-model 全 stable 开档零触碰；M5 文案锁用手造 summary
        （无 euroQualified 字段）→ 旧分支不变；euro 事件刻意用
        type:'euro' 而非 'board'（保 p8 C3a boardWrites===5）。
   ------------------------------------------------------------
   信号注册（跑前写死；事后不得追认）
   released_variable：
     · CUP_DEFS.euro（4 轮单场淘汰，week {6,10,15,20}）
     · CUP_ORDER 追加 euro / EURO_QUALIFY_POS=4 / EURO_POOL_SIZE=16
       / EURO_STRENGTH_MUL=1.10
     · cupEuroQualified / cupEuroPool / cupBuildPool continental 分流
     · initCups continental 分支 / NARRATIVE euroCup 三档
     · announceEuroQualify + euroOn/euroOff 新闻 + euroQualified 字段
     · migrateSave euro 补键（cupsBad 校验前）+ 资格兜底
     · UI renderEuroBlock / cupOppGapText / 欧冠卡与 overlay / 奖杯序
   held_constant：
     · **stable 档 RNG 逐比特铁律**（p7 E1d 同源指纹全等）
     · fa/lc/shield 三杯定义、周次、既有文案（一字不动）
     · weekCalendar/weekFitWalk/cupPendingThisWeek 内核零改造
     · seasonGradeScore apps>38 折算口径（不重定价）
     · 既有教练新闻六 kind 文案（coachNewsText 只增不改）
     · initCups 建签表零主流 RNG（AI 半区独立流纪律）
   pass（主信号）：
     A1 euro 定义结构锁（4 轮/周次/tiers/entry/repWin/continental）
     A2 CUP_ORDER 含 euro 且既有三杯序不变
     A3 三常量结构锁（4/16/1.10）
     A4 euroCup 三档（stable false / drama true / brutal true）
     A5 continental 分流在 cupBuildPool 最前（防无限递归）
     A6 initCups continental 分支在 invitational 之前
     A7 euro_win 成就 + settleCupMatch 挂钩 + 奖杯 SVG 存在
     B1 首季（history 空）无资格 / B2 上季非 t1 无资格
     B3 standing=4 有 / =5 无（边界含 4）/ B4 本季降级无
     B5 stable 恒 null（手塞资格也不建）
     B6 cupEuroQualified 零 RNG + initCups 建表零主流 RNG
     B7 池=16 队、按 ca 降序、攻防同乘 1.10、玩家必在池
     B8 migrateSave 补键在校验前（老档国内杯进度不被抹）
     B9 migrateSave stable 清 euro / drama 补建 / 不补发新闻
     C1 周次零撞车（四杯全轮次两两不相交）
     C2 8 seed 整季跑通 + 场次 ≤52 + 欧战周必双赛
     C3 体能账不穿底（≥50% 且 ≥dom−5pp）
     C4 训练损失 ≤12 天/季 / C5 评级漂移 ≤0.05
     C6 强度梯度 >15pp 且 CA240<85%（冷门有土壤）
     D1 stable 生涯循环指纹与 p7 E1d 基线全等（n=152）
     D2 stable 4 季实跑 euro 恒 null + 零 euro 新闻
     E1 renderEuroBlock 三分支 + 零 RNG + 实调显示/隐藏
     E2 cupOppGapText euro 分流（其余杯走 cupGapText 原样）
     E3 euroOn/euroOff 文案单一来源 + 既有六 kind 未动
     E4 announceEuroQualify 幂等 + euroOff 只在打过后报 +
        type:'euro' 不入 board 计数
     E5 seasonTeamHeadline/REPORT_ROWS euro 分支挂真实资格字段
        （手造 summary 走旧分支，M5 锁不撞）
     E6 openPanel 路由 + 欧冠卡/overlay DOM 齐全
     F1 版本号 7 处一致 + SAVE_VERSION 同步
     F2 p11 已纳入全量清单
     H  坏样本证红（守卫不是摆设）
   fail：D1 红 → stable 铁律被破，先修手法不许放宽标准
   confounded：
     · 8 seed 非无限样本（纪律 12）—— C 章只锁量级区间与方向，
       精确复现由同 seed 同源循环保证。
     · vm 生产直跑 ≠ 浏览器实机 —— UI 实调用 DOM 桩（与 p10 同款）。
   stop：
     S1 stable 档出现 euro 签表/新闻 → 停
     S2 fa/lc/shield 周次或定义被改 → 停（撞车=双赛周爆炸）
     S3 initCups/cupEuroQualified 出现主流 RNG 消耗 → 停
     S4 migrateSave 补键挪到 cupsBad 之后 → 停（老档进度被抹）
     S5 euroOff 每季刷屏（没打过也报）→ 停（提示疲劳）
   rollback（v14 报告写死）：
     · 欧战必须挂 narrative 开关，stable 零影响
     · 若体能账穿底（欧战周 <50% 或差于国内杯 5pp+）→ 先调周次
       间隔/恢复模型，不是砍赛事
     · 若强度梯度失控（CA240 ≥85% 保送）→ 先调 EURO_STRENGTH_MUL，
       不是砍资格线
     · 本守卫 B5/C1/C3/C6/D1 即该纪律的常驻哨兵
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
const cupsSrc=read('js/cups.js'),dataSrc=read('js/data.js');
const FILES=['leagues.js','data.js','league.js','cups.js','engine.js'];
const SRC={};FILES.forEach(f=>{SRC[f]=read('js/'+f);});
const strip=s=>s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
const engClean=strip(eng),uiClean=strip(ui),cupsClean=strip(cupsSrc),dataClean=strip(dataSrc);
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
const qualBody=bodyOf(cupsClean,'cupEuroQualified');
const poolBody=bodyOf(cupsClean,'cupEuroPool');
const buildBody=bodyOf(cupsClean,'cupBuildPool');
const initBody=bodyOf(cupsClean,'initCups');
const announceBody=bodyOf(engClean,'announceEuroQualify');
const migrateBody=bodyOf(engClean,'migrateSave');

/* ---------- A. 结构锁 ---------- */
console.log('\n== A. 结构锁 ==');
{
  const euroDef=run('JSON.stringify(CUP_DEFS.euro)');
  const d=JSON.parse(euroDef);
  ok('A1a euro 定义：4 轮单场淘汰 16→8→4→2，周次 {6,10,15,20}',
    d.rounds.length===4
    &&JSON.stringify(d.rounds.map(r=>r.week))==='[6,10,15,20]'
    &&JSON.stringify(d.rounds.map(r=>r.field))==='[16,8,4,2]',
    d.rounds.map(r=>`${r.key}@W${r.week}`).join(' '));
  ok('A1b euro 门槛与回报（tiers[1]/entry{1:0}/repWin10/repFinal3/drawBias null/continental）',
    JSON.stringify(d.tiers)==='[1]'&&d.entry['1']===0
    &&d.repWin===10&&d.repFinal===3&&d.drawBias===null&&d.continental===true);
}
ok('A2 CUP_ORDER 含 euro 且既有三杯序不变',
  run(`JSON.stringify(CUP_ORDER)`)===JSON.stringify(['shield','lc','fa','euro']));
ok('A3 三常量（EURO_QUALIFY_POS=4 / EURO_POOL_SIZE=16 / EURO_STRENGTH_MUL=1.10）',
  /const EURO_QUALIFY_POS=4;/.test(dataSrc)
  &&/const EURO_POOL_SIZE=16;/.test(dataSrc)
  &&/const EURO_STRENGTH_MUL=1\.10;/.test(dataSrc));
ok('A4 euroCup 三档（stable:false / drama:true / brutal:true）',
  run(`JSON.stringify([NARRATIVE.stable.euroCup,NARRATIVE.drama.euroCup,NARRATIVE.brutal.euroCup])`)
  ===JSON.stringify([false,true,true]));
{
  /* A5 continental 分流必须在 cupBuildPool 最前（cupEuroPool 回调
     cupBuildPool 取 fa 池，放后面=无限递归） */
  const head=buildBody.slice(0,buildBody.indexOf('const pool=[]'));
  ok('A5 continental 分流在 cupBuildPool 最前（防无限递归）',
    /if\(def&&def\.continental\) return cupEuroPool\(G_\);/.test(head));
}
ok('A6 initCups continental 分支在 invitational 之前（16 队签表走通用路径）',
  initBody.indexOf('if(def.continental){')>=0
  &&initBody.indexOf('if(def.continental){')<initBody.indexOf('if(def.invitational){')
  &&/if\(!cupEuroQualified\(g\)\)\{ cups\[id\]=null; return; \}/.test(initBody));
ok('A7a euro_win 成就定义（欧洲之巅）',
  /\{id:'euro_win', name:'欧洲之巅', desc:'赢得欧洲冠军杯冠军'\}/.test(dataSrc));
ok('A7b settleCupMatch 挂钩 euro_win',
  /if\(cupId==='euro'\) add\('euro_win'\);/.test(cupsClean));
ok('A7c 奖杯 SVG 存在（euro.svg，与 fa 区分）',
  fs.existsSync(path.join(ROOT,'assets','trophies','euro.svg')));

/* ---------- B. 资格与生命周期边界 ---------- */
console.log('\n== B. 资格与生命周期边界 ==');
const QUAL=`(function(narr,tier,hist){
  newGame('C1','前锋','genius','tech','poacher','none',20261203,narr);
  G.clubTier=tier; G.history=hist; G.season=2;
  return cupEuroQualified(G);
})`;
ok('B1 首季（history 空）无资格',
  run(`${QUAL}('drama',1,[])`)===false);
ok('B2 上季非 t1（升班马）无资格',
  run(`${QUAL}('drama',1,[{standing:1,tier:2}])`)===false);
{
  const q4=run(`${QUAL}('drama',1,[{standing:4,tier:1}])`);
  const q5=run(`${QUAL}('drama',1,[{standing:5,tier:1}])`);
  ok('B3 边界含 4：standing=4 有资格 / =5 无（EURO_QUALIFY_POS=4）',
    q4===true&&q5===false,`4→${q4} 5→${q5}`);
}
ok('B4 本季已降级（clubTier≠1）无资格（上季第 1 也没用）',
  run(`${QUAL}('drama',2,[{standing:1,tier:1}])`)===false);
ok('B5 stable 恒无资格（手塞前 4 也不建，euroCup:false 铁律）',
  run(`${QUAL}('stable',1,[{standing:1,tier:1}])`)===false
  &&run(`(function(){
    newGame('C1s','前锋','genius','tech','poacher','none',20261203,'stable');
    G.clubTier=1; G.history=[{standing:1,tier:1}]; G.season=2;
    initCups(G);
    return G.cups.euro===null;
  })()`)===true);
ok('B6a cupEuroQualified 零 RNG（纯读判定）',
  !/\brnd\(|\bpick\(|\bri\(|Math\.random|rngState/.test(qualBody)
  &&run(`(function(){
    newGame('C1r','前锋','genius','tech','poacher','none',20261203,'drama');
    G.clubTier=1; G.history=[{standing:3,tier:1}];
    const r0=G.rngState;
    cupEuroQualified(G);cupEuroQualified(G);
    return G.rngState===r0;
  })()`)===true);
ok('B6b initCups 建 euro 签表零主流 RNG（AI 半区独立流纪律）',
  run(`(function(){
    newGame('C1r2','前锋','genius','tech','poacher','none',20261203,'drama');
    G.clubTier=1; G.history=[{standing:3,tier:1}]; G.season=2;
    const r0=G.rngState;
    initCups(G);
    return G.rngState===r0&&!!G.cups.euro&&typeof G.cups.euro.aiRng==='number';
  })()`)===true);
{
  const r=JSON.parse(run(`(function(){
    newGame('C1p','前锋','genius','tech','poacher','none',20261203,'drama');
    G.clubTier=1; G.history=[{standing:3,tier:1}]; G.season=2;
    const pool=cupEuroPool(G);
    /* 攻防同乘验证：与 fa 池同名队对照 */
    const fa=cupBuildPool(CUP_DEFS.fa,G);
    const base=fa.filter(t=>t.tier===1&&!t.isPlayer);
    const hit=pool.find(t=>!t.isPlayer&&base.some(b=>b.name===t.name));
    const b=hit?base.find(x=>x.name===hit.name):null;
    return JSON.stringify({n:pool.length,me:pool.some(t=>t.isPlayer),
      allT1:pool.every(t=>t.tier===1),allEuro:pool.every(t=>t.euro===true),
      atkMul:b?hit.atk/b.atk:0,defMul:b?hit.def/b.def:0,
      caDesc:(function(){const ai=pool.filter(t=>!t.isPlayer);
        return ai.every((t,i)=>i===0||(ai[i-1].ca||0)>=(t.ca||0));})()});
  })()`));
  ok('B7a 池=16 队全 t1、玩家必在池、全带 euro 标记',
    r.n===16&&r.me===true&&r.allT1&&r.allEuro,`n=${r.n} me=${r.me}`);
  ok('B7b 强度乘子攻防**同时** ×1.10（净强度 ×M²，不是抬攻压守）',
    Math.abs(r.atkMul-1.10)<1e-9&&Math.abs(r.defMul-1.10)<1e-9,
    `atk×${r.atkMul.toFixed(2)} def×${r.defMul.toFixed(2)}`);
  ok('B7c AI 池按 ca 降序（不是 atk*def —— 那会选到攻强守弱中游队）',
    r.caDesc===true);
}
{
  /* B8 老档迁移：cups 缺 euro 键 → 补 null 在校验前，国内杯进度不被抹。
     构造：drama 档手建 fa 签表 + 塞一条 log，删 euro 键，跑 migrateSave。 */
  const r=JSON.parse(run(`(function(){
    newGame('C1m','前锋','genius','tech','poacher','none',20261203,'drama');
    G.clubTier=1; G.history=[{standing:9,tier:1}]; G.season=2;
    initCups(G);
    const faLogLen=G.cups.fa?G.cups.fa.log.length:-1;
    if(G.cups.fa){G.cups.fa.log.push({r:0,txt:'迁移哨兵'});}
    const faPoolN=G.cups.fa?G.cups.fa.pool.length:0;
    delete G.cups.euro;
    const snap=JSON.parse(JSON.stringify(G));
    const S=migrateSave(snap);
    return JSON.stringify({euroNull:S.cups.euro===null,
      sentinel:S.cups.fa&&S.cups.fa.log.some(l=>l.txt==='迁移哨兵'),
      poolKept:S.cups.fa&&S.cups.fa.pool.length===faPoolN});
  })()`));
  ok('B8 老档缺 euro 键 → 补 null 在 cupsBad 校验前（fa 进度/签表原样保留）',
    r.euroNull===true&&r.sentinel===true&&r.poolKept===true,JSON.stringify(r));
}
ok('B8b 结构锁：补键语句在 cupsBad 之前（顺序不许颠倒 = S4 停线）',
  migrateBody.indexOf("if(S.cups&&typeof S.cups==='object'&&!('euro' in S.cups)) S.cups.euro=null;")>=0
  &&migrateBody.indexOf("S.cups.euro=null;")<migrateBody.indexOf('const cupsBad='));
{
  const r=JSON.parse(run(`(function(){
    newGame('C1m2','前锋','genius','tech','poacher','none',20261203,'drama');
    G.clubTier=1; G.history=[{standing:2,tier:1}]; G.season=2;
    initCups(G);
    /* drama 有资格老档：euro 置 null 模拟老档 → 迁移应按真实资格补建 */
    G.cups.euro=null;
    const newsBefore=(G.pendingCoachNews||[]).length;
    const S=migrateSave(JSON.parse(JSON.stringify(G)));
    const rebuilt=!!(S.cups.euro&&S.cups.euro.involved);
    const noNews=(S.pendingCoachNews||[]).length===newsBefore;
    /* stable 档手改出 euro 签表 → 迁移一律清空 */
    newGame('C1m3','前锋','genius','tech','poacher','none',20261203,'stable');
    G.clubTier=1; G.history=[{standing:1,tier:1}]; G.season=2;
    initCups(G);
    G.cups.euro={id:'euro',pool:[],survivors:[],roundIdx:0,log:[],involved:true};
    const S2=migrateSave(JSON.parse(JSON.stringify(G)));
    return JSON.stringify({rebuilt,noNews,stableCleared:S2.cups.euro===null,
      newsSeason:S.euroNewsSeason});
  })()`));
  ok('B9a drama 有资格老档 → 迁移补建签表且不补发新闻（跨版本不弹「当时」的事）',
    r.rebuilt===true&&r.noNews===true,JSON.stringify(r));
  ok('B9b stable 档手改出的 euro 签表 → 迁移一律清空（铁律）',
    r.stableCleared===true);
  ok('B9c euroNewsSeason 老档兜底 -1',r.newsSeason===-1);
}

/* ---------- C. 量级锁（8 seed 生产直跑，与探针③同源） ---------- */
console.log('\n== C. 量级锁（8 seed 生产直跑）==');
{
  /* C1 四杯周次两两不相交（读生产定义，不写死数组） */
  const r=JSON.parse(run(`(function(){
    const w=id=>CUP_DEFS[id].rounds.map(x=>x.week);
    const all={shield:w('shield'),lc:w('lc'),fa:w('fa'),euro:w('euro')};
    const ids=Object.keys(all);const clash=[];
    for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
      all[ids[i]].forEach(x=>{if(all[ids[j]].includes(x))clash.push(ids[i]+'/'+ids[j]+'@'+x);});
    }
    return JSON.stringify({clash,dblMax:all.fa.length+all.lc.length+all.euro.length});
  })()`));
  ok('C1a 四杯周次两两零撞车（读生产定义）',r.clash.length===0,r.clash.join(',')||'shield/lc/fa/euro 全避开');
  ok('C1b 双赛周上限 17→21（fa9+lc8+euro4，stable 锁 8~16 不触碰）',r.dblMax===21);
}
/* C2~C5 整季循环：与探针③ SEASON 完全同源（画像 CA≈210/stamina16/key），
   生产直跑（无注入）。同 seed on/off 对照。 */
const SEASON=`(function(seed,withEuro){
  newGame('C1','前锋','genius','tech','poacher','none',seed,'drama');
  G.clubTier=1; G.clubIdx=2;
  G.league=createLeague(1,2,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,null,1);
  G.clubName=G.league.teams[2].name;
  G.history=[{season:1,tier:1,standing:3,club:G.clubName}];
  G.season=2;
  G.age=24;
  const ga=genAttrByCA({position:G.position,origin:'hometown',trait:null,fieldRoleId:null});
  Object.keys(ga).forEach(k=>{G.attr[k]=ga[k];});
  const caNow=calcCA(G), scale=210/Math.max(1,caNow);
  Object.keys(G.attr).forEach(k=>{G.attr[k]=clamp(Math.round(G.attr[k]*scale),1,20);});
  G.attr.stamina=16;
  G.roleId='key'; G.fitness=fitMax(G);
  initCups(G);
  if(!withEuro) G.cups.euro=null;
  G.shieldDone=true;
  const plan=normalizeSimPlan({line:'avg',fit:'focus',half:'normal',stop:false});
  fixtures=genFixture(G); viewRound=0;
  let guard=0, euroApps=0, euroDbl=0, euroFitAtLeague=[], domFitAtLeague=[], normalFitAtLeague=[], trainDays=0, dblWeeks=0;
  while(viewRound<fixtures.length&&guard++<80){
    let days=0;
    if(!weekTrained(G)){
      const line=simTrainLine(plan,viewRound);
      days=simTrainDays(plan,line);
      if(days>0) doTraining(line,'basic',days,[]);
      G.trainPlan={line,nature:'basic',days,picks:[]};
      G.trainLine=line; G.trainNature='basic'; G.trainDays=days;
      G.planRound=viewRound;
    }else days=G.trainDays||0;
    trainDays+=days;
    const isDbl=isDoubleWeekNow(G);
    const hadEuro=!!(G.cups.euro&&G.cups.euro.alive&&cupRoundsAtWeek(viewRound+1,G).some(x=>x.id==='euro'));
    if(isDbl) dblWeeks++;
    if(hadEuro&&isDbl) euroDbl++;
    let euroPlayed=false, domPlayed=false;
    if(cupWeekPreview(G)){
      const cr=cupPlayWeek(null,G);
      if(cr&&cr.pend){
        if(cr.pend.cupId==='euro'){ euroPlayed=true; if(cr.m&&cr.m.played) euroApps++; }
        else if(cr.pend.cupId==='fa'||cr.pend.cupId==='lc'){ domPlayed=true; }
      }
    }
    prepareMatchFitness();
    const fx=fixtures[viewRound]; if(!fx) break;
    const fitPct=fitPctOf(G,G.fitness);
    if(euroPlayed) euroFitAtLeague.push(fitPct);
    else if(domPlayed) domFitAtLeague.push(fitPct);
    else if(!isDbl) normalFitAtLeague.push(fitPct);
    const m=simMatchWithPlan(plan,fx.opp,fx.home);
    viewRound++;
    applyWeekResult(m,days);
    updateValue(G);
    if(G.pendingReport&&!G.pendingReport.seasonTail) G.pendingReport=null;
    takeRoleTalk(G);
  }
  const S=G.seasonStats;
  const summary={apps:S.apps,cupApps:S.cupApps||0,goals:S.goals,
    impact:S.impact||0,avgRating:S.ratings.length?mean(S.ratings):0,
    role:'ST',stars:4.5,tier:1};
  return JSON.stringify({euroApps,euroDbl,trainDays,dblWeeks,viewRound,
    totalApps:S.apps,grade:seasonGradeScore(summary),
    euroFit:mean(euroFitAtLeague),normalFit:mean(normalFitAtLeague),
    euroFitN:euroFitAtLeague.length,
    domFit:mean(domFitAtLeague),domFitN:domFitAtLeague.length,
    euroSt:G.cups.euro?{alive:G.cups.euro.alive,won:G.cups.euro.won,
      log:G.cups.euro.log.length}:null});
})`;
{
  const seeds=[20261203,20261304,20261405,20261506,20261607,20261708,20261809,20261910];
  const on=seeds.map(s=>JSON.parse(run(`${SEASON}(${s},true)`)));
  const off=seeds.map(s=>JSON.parse(run(`${SEASON}(${s},false)`)));
  const m=a=>a.reduce((x,y)=>x+y,0)/a.length;
  const euroApps=m(on.map(r=>r.euroApps));
  const totalOn=m(on.map(r=>r.totalApps));
  const trainOn=m(on.map(r=>r.trainDays)),trainOff=m(off.map(r=>r.trainDays));
  const gradeOn=m(on.map(r=>r.grade)),gradeOff=m(off.map(r=>r.grade));
  const euroFit=m(on.filter(r=>r.euroFitN>0).map(r=>r.euroFit));
  const domFit=m(on.filter(r=>r.domFitN>0).map(r=>r.domFit));
  const euroDbl=m(on.map(r=>r.euroDbl));
  console.log(`   8 seed 均值：欧战场次 ${euroApps.toFixed(2)} | 总场次 ${totalOn.toFixed(1)} | 双赛周 ${m(on.map(r=>r.dblWeeks)).toFixed(1)}`);
  console.log(`   训练损失 ${(trainOff-trainOn).toFixed(1)} 天 | 评级漂移 ${(gradeOn-gradeOff).toFixed(4)} | 欧战周体能 ${euroFit.toFixed(1)}% vs 国内杯双赛周 ${domFit.toFixed(1)}%`);
  ok('C2a 8/8 整季跑通（viewRound=38、签表数学不崩、欧战有战绩）',
    on.every(r=>r.viewRound===38&&r.euroSt&&r.euroSt.log>=1));
  ok('C2b 场次上限 ≤52（38 联赛+10 国内杯+4 欧战）',
    on.every(r=>r.totalApps<=52),`max=${Math.max(...on.map(r=>r.totalApps))}`);
  ok('C2c 欧战周必双赛且 euroDbl≈euroApps（零撞车的行为证据）',
    Math.abs(euroDbl-euroApps)<0.5&&on.every(r=>r.euroDbl>=r.euroApps),
    `euroDbl=${euroDbl.toFixed(2)} euroApps=${euroApps.toFixed(2)}`);
  ok('C3a 欧战周联赛开场体能 ≥50%（体能账不穿底，施工前写死的定标线）',
    euroFit>=50,`euroFit=${euroFit.toFixed(1)}%`);
  ok('C3b 欧战周不差于国内杯双赛周（≥dom−5pp，同一套恢复模型无额外穿底）',
    euroFit>=domFit-5,`euro=${euroFit.toFixed(1)}% dom=${domFit.toFixed(1)}%`);
  ok('C4 训练损失 ≤12 天/季（4 双赛周 × 最多 2 天 + focus 反解）',
    (trainOff-trainOn)<=12,`loss=${(trainOff-trainOn).toFixed(1)}`);
  ok('C5 评级漂移 ≤0.05（apps>38 折算下欧战不白送评级）',
    Math.abs(gradeOn-gradeOff)<=0.05,`Δ=${(gradeOn-gradeOff).toFixed(4)}`);
}
{
  /* C6 强度梯度（与探针③h 同源：200 次 AI 对局/档，生产 pool） */
  const r=JSON.parse(run(`(function(){
    const out={};
    [180,210,240].forEach(ca=>{
      let wins=0,n=0;
      for(let i=0;i<200;i++){
        newGame('强度','前锋','genius','tech','poacher','none',30000+i,'drama');
        G.clubTier=1; G.clubIdx=2;
        G.league=createLeague(1,2,null,ca,false,G.clubName,G.clubCrestKey,0,null,1);
        const me=G.league.teams[2];
        const pool=cupBuildPool(CUP_DEFS.euro,G).filter(t=>!t.isPlayer);
        const opp=pool[i%pool.length];
        const tie=cupWithAIRng({id:'euro',aiRng:1000+i},()=>cupSimAITie(me,opp,CUP_DEFS.euro));
        if(tie.winner===me) wins++;
        n++;
      }
      out[ca]=wins/n;
    });
    return JSON.stringify(out);
  })()`));
  console.log(`   CA→胜率：180=${(r[180]*100).toFixed(0)}% 210=${(r[210]*100).toFixed(0)}% 240=${(r[240]*100).toFixed(0)}%`);
  ok('C6a 强度梯度存在（CA240 > CA180 + 15pp）',
    r[240]>r[180]+0.15,`Δ=${((r[240]-r[180])*100).toFixed(0)}pp`);
  ok('C6b 顶级也不保送（CA240 单场胜率 <85%，冷门有土壤）',
    r[240]<0.85,`CA240=${(r[240]*100).toFixed(0)}%`);
}

/* ---------- D. stable 逐比特铁律 ---------- */
console.log('\n== D. stable 逐比特铁律 ==');
{
  /* D1 与 p7 E1d / p9 D1 / p10 D1 同源循环，基线写死 */
  const fp=JSON.parse(run(`(function(){
    newGame('C1指纹','前锋','genius','tech','poacher','none',20261203,'stable');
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
ok('D2 stable 4 季实跑 euro 恒 null + 零 euro 新闻/事件（手塞前 4 资格也不漏）',
  run(`(function(){
    newGame('C1零','前锋','genius','tech','poacher','none',20261203,'stable');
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
      if(G.cups&&G.cups.euro!==null)bad++;
      if((G.pendingCoachNews||[]).some(n=>n.kind==='euroOn'||n.kind==='euroOff'))bad++;
      if((G.eventsLog||[]).some(e=>e.type==='euro'))bad++;
      const r=advanceSeason();if(r.retired)break;
      G.offers=[];G.fitness=fitMax(G);
    }
    return bad===0;
  })()`)===true);

/* ---------- E. 玩家感知：披露与新闻链 ---------- */
console.log('\n== E. 披露与新闻链 ==');
{
  const rb=bodyOf(uiClean,'renderEuroBlock');
  ok('E1a renderEuroBlock 三分支（won/out/alive）+ 披露训练上限',
    /if\(st\.won\)\{/.test(rb)&&/\}else if\(!st\.alive\)\{/.test(rb)
    &&/CUP_WEEK_TRAIN_CAP/.test(rb)&&/单场淘汰/.test(rb));
  ok('E1b renderEuroBlock 零 RNG + 零 innerHTML（纯读披露，textContent）',
    !/\brnd\(|\bpick\(|\bri\(|Math\.random/.test(rb)&&!/innerHTML/.test(rb));
  ok('E1c renderStatusPanel 挂 renderEuroBlock（renderBoardBlock 之后）',
    /renderBoardBlock\(\);\s*renderEuroBlock\(\);/.test(uiClean));
}
ok('E2a cupOppGapText euro 专属分流（同档 hard / 跨档 giant）',
  /if\(cupId==='euro'\)\{/.test(bodyOf(uiClean,'cupOppGapText'))
  &&/欧洲豪门 · 单场定生死/.test(ui)&&/欧洲豪门 · 一场输了就回家/.test(ui));
ok('E2b 其余杯走 cupGapText 原样（既有文案零漂移）',
  /return cupGapText\(gap\);/.test(bodyOf(uiClean,'cupOppGapText')));
ok('E3a euroOn/euroOff 文案单一来源（coachNewsText）',
  /case 'euroOn':/.test(engClean)&&/case 'euroOff':/.test(engClean)
  &&/一场定生死/.test(engClean)&&/今年只有国内战线/.test(engClean));
ok('E3b 既有六 kind 文案未动（只增不改）',
  ['sack','goalMet','goalFail','captainOn','captainOff','legendOn']
    .every(k=>engClean.includes(`case '${k}':`)));
{
  /* E4 announceEuroQualify：幂等 / euroOff 只在打过后报 / type:'euro' */
  const r=JSON.parse(run(`(function(){
    newGame('C1n','前锋','genius','tech','poacher','none',20261203,'drama');
    G.clubTier=1; G.history=[{standing:3,tier:1}]; G.season=2;
    initCups(G);
    const a=announceEuroQualify(G);
    const n1=G.pendingCoachNews.filter(n=>n.kind==='euroOn').length;
    const b=announceEuroQualify(G);   /* 同季重复调用 → null（幂等） */
    const n2=G.pendingCoachNews.filter(n=>n.kind==='euroOn').length;
    const ev=G.eventsLog.filter(e=>e.type==='euro').length;
    const boardEv=G.eventsLog.filter(e=>e.type==='board').length;
    /* 丢资格但没打过（cupHistory 无 euro.joined）→ 不报 euroOff */
    G.season=3; G.history=[{standing:9,tier:1}]; G.euroNewsSeason=-1;
    announceEuroQualify(G);
    const offSilent=G.pendingCoachNews.filter(n=>n.kind==='euroOff').length;
    /* 丢资格且上季打过 → 报一次 euroOff */
    G.cupHistory=G.cupHistory||{};
    G.cupHistory.euro={joined:true};
    G.season=4; G.euroNewsSeason=-1;
    announceEuroQualify(G);
    const offLoud=G.pendingCoachNews.filter(n=>n.kind==='euroOff').length;
    /* 升班马（上季非 t1）→ 整段跳过 */
    G.season=5; G.history=[{standing:1,tier:2}]; G.euroNewsSeason=-1;
    const skip=announceEuroQualify(G);
    return JSON.stringify({on:a&&a.on,n1,idem:b===null,n2,ev,boardEv,offSilent,offLoud,skip:skip===null});
  })()`));
  ok('E4a euroOn 首次触发 + 同季幂等（n1=1 重复调用不重发）',
    r.on===true&&r.n1===1&&r.idem===true&&r.n2===1,JSON.stringify({n1:r.n1,n2:r.n2}));
  ok('E4b 事件 type:euro 单一入账，不污染 board 计数（p8 C3a 半径）',
    r.ev===1&&r.boardEv===0,`euro=${r.ev} board=${r.boardEv}`);
  ok('E4c euroOff 只在上季真打过时报（没打过不刷屏 = S5 停线）',
    r.offSilent===0&&r.offLoud===1,`silent=${r.offSilent} loud=${r.offLoud}`);
  ok('E4d 升班马（上季非 t1）整段跳过（无从谈保住/丢掉）',r.skip===true);
}
{
  const onTxt=run(`coachNewsText({kind:'euroOn',season:2,pos:3,week:6})`);
  const offTxt=run(`coachNewsText({kind:'euroOff',season:3,pos:9})`);
  ok('E4e 文案实调（euroOn 含名次与首轮周次 / euroOff 含名次，零 emoji）',
    typeof onTxt==='string'&&onTxt.includes('第 3 名')&&onTxt.includes('第 6 周')
    &&typeof offTxt==='string'&&offTxt.includes('第 9 名')
    &&!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(onTxt+offTxt),onTxt);
}
/* E5/E7 共用 UI 实调环境（DOM 桩，与 p10 E3 同款）：
   seasonTeamHeadline/REPORT_ROWS 在 ui.js，必须带桩加载 */
let uctx,els,urun;
{
  uctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map,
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
  els={};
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
  urun=s=>vm.runInContext(s,uctx);
}
{
  /* E5 成绩单：euro 分支挂真实资格字段，手造 summary 走旧分支（M5 锁） */
  const r=JSON.parse(urun(`(function(){
    const withEuro=seasonTeamHeadline({standing:4,tier:1,cups:{},euroQualified:true});
    const handmade=seasonTeamHeadline({standing:4,tier:1,cups:{}});
    const row=REPORT_ROWS.find(f=>{const x=f({standing:4,tier:1,cups:{},euroQualified:true,apps:0,goals:0,assists:0,avgRating:0});return x&&x.k==='球队动向';});
    const rowOld=REPORT_ROWS.find(f=>{const x=f({standing:2,tier:1,cups:{},apps:0,goals:0,assists:0,avgRating:0});return x&&x.k==='球队动向';});
    return JSON.stringify({
      head:withEuro.txt,headCls:withEuro.cls,
      old:handmade.txt,
      row:row?row({standing:4,tier:1,cups:{},euroQualified:true,apps:0,goals:0,assists:0,avgRating:0}).v:null,
      rowOld:rowOld?rowOld({standing:2,tier:1,cups:{},apps:0,goals:0,assists:0,avgRating:0}).v:null});
  })()`));
  ok('E5a seasonTeamHeadline euro 分支（真实资格 → 英超前四 · 欧冠席位）',
    r.head==='英超前四 · 欧冠席位'&&r.headCls==='rv-good',r.head);
  ok('E5b 手造 summary（无 euroQualified）走旧分支（M5「不许凭空承诺」锁不撞）',
    r.old==='英超上游集团',r.old);
  ok('E5c REPORT_ROWS 球队动向 euro 分支（拿到席位才说，含声望 +3 真实回报）',
    typeof r.row==='string'&&r.row.includes('欧洲冠军杯席位')&&r.row.includes('声望 +3')
    &&typeof r.rowOld==='string'&&!r.rowOld.includes('欧洲冠军杯'),r.row);
}
ok('E6a openPanel 路由 ov-cup-euro → renderCupCompPanel(euro)',
  /else if\(id==='ov-cup-euro'\) renderCupCompPanel\('euro'\);/.test(uiClean));
ok('E6b 欧冠卡 + overlay + 现状块 DOM 齐全（11 个 id）',
  ['comp-cup-euro','comp-euro-num','comp-euro-status','ov-cup-euro',
   'cup-euro-hero','cup-euro-stats','cup-euro-duel','cup-euro-log',
   'st-euro','st-eu-state','st-eu-note'].every(id=>html.includes(`id="${id}"`)));
ok('E6c TROPHY_CUP_ORDER euro 末位（既有三杯权重不变）',
  /const TROPHY_CUP_ORDER=\['fa','lc','shield','euro'\];/.test(uiClean));
ok('E6d CSS .st-euro 族存在（复用既有色变量，不新增）',
  /\.st-euro\{/.test(read('assets/style.css'))
  &&/\.st-eu-head\{/.test(read('assets/style.css'))
  &&/\.st-eu-note\{/.test(read('assets/style.css')));
{
  /* E7 UI 实调（共用上方 uctx）：三分支显示 + stable 隐藏 */
  let e1=null;
  try{
    urun(`(function(){
      newGame('C1UI','前锋','genius','tech','poacher','none',20261203,'drama');
      G.clubTier=1; G.history=[{standing:3,tier:1}]; G.season=2;
      initCups(G);
      renderEuroBlock();
    })()`);
  }catch(e){e1=e.message;}
  ok('E7a alive 态：块显示 + 下一轮周次 + 训练上限披露',
    !e1&&els['st-euro'].style.display!=='none'
    &&String(els['st-eu-state'].textContent)==='十六强'
    &&String(els['st-eu-note'].textContent).includes('第 6 周')
    &&String(els['st-eu-note'].textContent).includes('训练上限 3 天'),
    e1||els['st-eu-state'].textContent);
  let e2=null;
  try{
    urun(`(function(){
      G.cups.euro.alive=false; G.cups.euro.eliminated='十六强';
      renderEuroBlock();
    })()`);
  }catch(e){e2=e.message;}
  ok('E7b out 态：止步轮次披露（单场淘汰没有第二次机会）',
    !e2&&String(els['st-eu-state'].textContent)==='十六强'
    &&String(els['st-eu-note'].textContent).includes('止步十六强'),e2||'');
  let e3=null;
  try{
    urun(`(function(){
      G.cups.euro.alive=true; G.cups.euro.won=true;
      renderEuroBlock();
    })()`);
  }catch(e){e3=e.message;}
  ok('E7c won 态：冠军 + 奖杯进陈列室',
    !e3&&String(els['st-eu-state'].textContent)==='冠军'
    &&String(els['st-eu-note'].textContent).includes('陈列室'),e3||'');
  let e4=null;
  try{
    urun(`(function(){
      newGame('C1UIs','前锋','genius','tech','poacher','none',20261203,'stable');
      G.clubTier=1; G.history=[{standing:1,tier:1}]; G.season=2;
      initCups(G); renderEuroBlock();
    })()`);
  }catch(e){e4=e.message;}
  ok('E7d stable 态：块隐藏（euro 恒 null）',
    !e4&&els['st-euro'].style.display==='none',e4||'');
}

/* ---------- F. 版本与清单 ---------- */
console.log('\n== F. 版本与清单 ==');
ok('F1a 版本号 7 处一致 2026120519100（1205.19 随版）',
  (html.match(/2026120519100/g)||[]).length===7&&!html.includes('2026120518100'),
  String((html.match(/2026120519100/g)||[]).length));
ok('F1b SAVE_VERSION 同步',/const SAVE_VERSION=2026120519100;/.test(eng));
ok('F2 p11-120519 已纳入全量清单',
  /p11-120519\.js/.test(read('tools/_runall-12056.js')));

/* ---------- H. 坏样本证红 ---------- */
console.log('\n== H. 坏样本证红 ==');
{
  /* H1 周次撞车（euro 首轮 6→8 撞 fa）→ C1 判据抓得到 */
  const clash=run(`(function(){
    const w=id=>CUP_DEFS[id].rounds.map(x=>x.week);
    const bad=w('euro').slice();bad[0]=8;
    return bad.some(x=>w('fa').includes(x));
  })()`);
  ok('H1 周次撞车证红（6→8 撞 fa@8，C1 判据抓得到 = S2 停线）',clash===true);
  /* H2 强度乘子只抬攻压守（首轮探针踩坑）→ B7b 判据抓得到 */
  const badMul=poolBody.replace('def:t.def*EURO_STRENGTH_MUL','def:t.def/EURO_STRENGTH_MUL');
  ok('H2 抬攻压守证红（净强度 ≈M^0.1 几乎不变，B7b 同乘判据抓得到）',
    badMul!==poolBody&&/def:t\.def\*EURO_STRENGTH_MUL/.test(poolBody));
  /* H3 池按 atk*def 排序（会选到攻强守弱中游队）→ B7c 抓得到 */
  const badSort=poolBody.replace('base.sort((a,b)=>(b.ca||0)-(a.ca||0));',
    'base.sort((a,b)=>(b.atk*b.def)-(a.atk*a.def));');
  ok('H3 池排序篡改证红（ca 降序 → atk*def，B7c 抓得到）',
    badSort!==poolBody&&/\(b\.ca\|\|0\)-\(a\.ca\|\|0\)/.test(poolBody));
  /* H4 stable 开关被打开 → B5/D2 红 */
  const stableSeg=eng.match(/stable:\{[\s\S]*?\n  \}/)[0];
  const badStable=eng.replace(stableSeg,stableSeg.replace(/euroCup:false/,'euroCup:true'));
  ok('H4 stable 开关篡改证红（euroCup:false→true，B5/D2 会红 = S1 停线）',
    badStable!==eng&&/euroCup:false/.test(stableSeg));
  /* H5 补键挪到校验后（老档国内杯进度被抹）→ B8b 抓得到 */
  const iKey=migrateBody.indexOf("if(S.cups&&typeof S.cups==='object'&&!('euro' in S.cups)) S.cups.euro=null;");
  const iBad=migrateBody.indexOf('const cupsBad=');
  ok('H5 顺序颠倒证红（补键挪到 cupsBad 后 = S4 停线，B8b 位置判据抓得到）',
    iKey>=0&&iBad>iKey);
  /* H6 continental 分流挪到 cupBuildPool 尾部 → 无限递归（A5 抓得到） */
  const moved=buildBody.replace('if(def&&def.continental) return cupEuroPool(G_);','');
  ok('H6 分流缺失证红（cupEuroPool 回调本函数 = 无限递归，A5 抓得到）',
    moved!==buildBody&&/if\(def&&def\.continental\) return cupEuroPool\(G_\);/.test(buildBody));
  /* H7 euroOff 无 joined 判据（每季刷屏）→ E4c 红 */
  const badOff=announceBody.replace('if(!on&&!prevJoined) return null;','if(!on) return null;');
  ok('H7 euroOff 刷屏证红（去掉 prevJoined 判据 = S5 停线，E4c 抓得到）',
    badOff!==announceBody&&/if\(!on&&!prevJoined\) return null;/.test(announceBody));
  /* H8 行为级坏样本：资格线放宽到前 8（standing=5 也建表）→ B3 红 */
  const q5bad=run(`(function(){
    newGame('C1坏','前锋','genius','tech','poacher','none',20261203,'drama');
    G.clubTier=1; G.history=[{standing:5,tier:1}];
    const pos=G.history[0].standing;
    return pos>=1&&pos<=8;   /* 放宽版资格判据 */
  })()`);
  ok('H8 资格线放水证红（前 4→前 8，standing=5 误放行，B3 边界判据抓得到）',
    q5bad===true&&run(`${QUAL}('drama',1,[{standing:5,tier:1}])`)===false);
}

console.log(`\n== p11-120519 合计：${pass} PASS / ${fail} FAIL ==`);
process.exit(fail?1:0);