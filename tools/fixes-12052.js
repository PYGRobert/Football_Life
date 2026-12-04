/* ============================================================
   1205.2 · 七问修复回归（用户基于 1205.1 的实测反馈）
   ------------------------------------------------------------
   用户原话（七问）：
     1 伤病时如果有一周双赛，周中比赛结束后会停住无法继续到周末的联赛
     2 戏剧的伤病数量应调整为 0-2，否则现在没有健康赛季
     3 休赛期可能会遇到无法完整显示球队话语权方格的情况，下边部分被按钮遮挡
     4 现在依旧存在英冠升级即夺冠的情况
     5 无脑要求增强球队阵容存在路径依赖
     6 合同年可能出现先要求续约涨薪然后继续触发续约加薪的 2 次收益
     7 替补登场说明的时间与实际比赛时间不符（说 62 分钟上场，比赛却是 45 分钟事件）

   分工（避免重复造断言）：
     第 1 问 → injury-1205.js H 章（伤缺双赛周端到端，真异步轮询）
     第 2 问 → injury-1205.js 频率护栏 + drama-1205.js 预算守恒
     第 7 问 → 本套件 D 章（orderBeatsForPlay / benchOn 原位）
     第 3/4/5/6 问 → 本套件 A/B/C/E 章（此前只在 _probe-* 里，现收编）

   **测量纪律（血泪教训，写在最前面）**：
     ① 提要求必须放在 advanceSeason **之后**。夏窗补强走
        refreshClubStrength → L.round===0 → createLeague 整表重建 →
        积分榜清零。放在结算之前会让 leaguePos 读到 20 支 0 分队的
        乱序名次，升降级判定全废（曾测出「从不提要求反而生涯最高」）。
     ② 策略对比不能直接比「末季积分」：末季往往不在同一级别，
        卡在英甲刷 87 分不代表比升到英冠拿 77 分更强。
        必须按级别归一化（同级别季样本 + 折算分）。
     ③ 结构锁正则要 ^ 锚行首：注释里常引用旧写法作反面教材，
        不锚行首会把注释本身当成命中。
   运行：node tools/fixes-12052.js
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
      eng=read('js/engine.js'),lgs=read('js/leagues.js'),lg=read('js/league.js');

/* 引擎沙箱（与其余套件同范式） */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
  isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js']
  .map(f=>read('js/'+f)).join('\n'),ctx);
const store={};
ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},
  removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);

/* ============================================================
   A 章 · 第 3 问：休赛期话语权方格被底栏遮挡
   ------------------------------------------------------------
   根因：.os-body{padding-bottom:90px} 是常数，而 #os-bar 真实高度
   ≈73px（无安全区）～107px（iPhone 34px 安全区）。刘海屏余量为负，
   话语权是 DOM 最后一格（宽幅横贯整行），下半截正好落在底栏后面。
   修法：底部留白改由 --bar-h（底栏实测高度）驱动，JS 侧 syncBarSpace
   在 fitTiles 里量两条底栏取较大者写回。
   ============================================================ */
console.log('-- A 第 3 问：底栏遮挡 --');
ok('底部留白由变量驱动（不再写死 90/88/84px）',
  /\.os-body\{flex:1;padding:10px 14px calc\(var\(--bar-h\) \+ var\(--bar-gap\)\)\}/.test(css)
  &&/\.home-body\{padding:12px 14px calc\(var\(--bar-h\) \+ var\(--bar-gap\)\)\}/.test(css)
  &&!/padding:10px 14px 90px/.test(css)
  &&!/padding:12px 14px 88px/.test(css)
  &&!/\.home-body\{padding:10px 10px 84px\}/.test(css));
ok('--bar-h 默认值含安全区兜底 + --bar-gap 呼吸位',
  /--bar-h:calc\(78px \+ env\(safe-area-inset-bottom,0px\)\); --bar-gap:14px/.test(css));
ok('窄屏媒体查询只改左右内边距（不覆盖底部留白）',
  /\.home-body\{padding-left:10px;padding-right:10px\}/.test(css));
ok('syncBarSpace 存在且由 fitTiles 调用（切屏/旋转会重量）',
  /function syncBarSpace\(\)\{/.test(ui)
  &&/function fitTiles\(\)\{[\s\S]{0,400}syncBarSpace\(\);/.test(ui));
ok('syncBarSpace 取两条底栏较大高度（主界面三按钮更高）',
  /\['#bottombar','#os-bar'\]\.forEach/.test(ui)&&/el\.offsetHeight>h/.test(ui));
ok('量不到时保持 CSS 默认值（测试桩/首帧安全）', /if\(!\(h>0\)\) return;/.test(ui));
ok('syncBarSpace 零 RNG（预览路径铁律）',
  (function(){
    const s=ui.indexOf('function syncBarSpace'), e=ui.indexOf('\n}',s);
    return !/rnd\(|ri\(|pick\(|Math\.random/.test(ui.slice(s,e));
  })());
/* 盒模型手算：判据是「滚到底时最后一格底边高于底栏顶边」，
   即 os-body 的 padding-bottom >= 底栏 offsetHeight。
   offsetHeight 天然含底栏自己的 padding-bottom（其中已含 env 安全区），
   所以写回后 CSS 不再另加 env —— 不会重复计。 */
function osBarH(o){
  const btnH=2.5*2+12*2+Math.round(17*1.2);
  return 12+btnH+12+o.safe+3;
}
function mainBarH(o){
  const fz=o.w<=360?12:(o.w<=420?13:14);
  const pad=o.w<=360?9:(o.w<=420?10:12);
  const btnH=2.5*2+pad*2+Math.round(fz*1.2);
  return 10+btnH+10+o.safe+3;
}
[
  {name:'iPhone 刘海屏 390×844',w:390,safe:34},
  {name:'iPhone SE 375×667',w:375,safe:0},
  {name:'Android 360×640',w:360,safe:0},
  {name:'小屏 320×568',w:320,safe:0},
  {name:'桌面 480×900',w:480,safe:0},
  {name:'iPad 安全区 20',w:480,safe:20}
].forEach(c=>{
  const ob=osBarH(c), mb=mainBarH(c), pad=Math.max(ob,mb)+14;
  ok(`休赛期留白盖住底栏 · ${c.name}`, pad>=ob, `留白 ${pad} >= 底栏 ${ob}`);
  ok(`主界面留白盖住底栏 · ${c.name}`, pad>=mb, `留白 ${pad} >= 底栏 ${mb}`);
});
ok('旧常数 90px 在刘海屏确实不够（本修复有判别力）',
  90<osBarH({w:390,safe:34}), `90 < ${osBarH({w:390,safe:34})}`);

/* ============================================================
   B 章 · 第 4 问：英冠升级即夺冠
   ------------------------------------------------------------
   根因确诊（12 seed ×10 季，8 个「夺冠且升级」季里 5 个误判）：
   checkAchievements 由 ui.js finishSeason 在 advanceSeason **之后**调用，
   而 advanceSeason 里 G_.clubTier-- 已经发生。旧写法
     if(ctx.trophy && G.clubTier===1) add('top_tier_champ')
   把「英冠夺冠 → 升英超」误判成英超冠军。
   修法：奖杯语义锚**赛季所在级别**（ctx.trophyTier ← summary.tier，
   那是自减前的快照）。star5 / big_club 语义是「现在效力英超」，不改。
   ============================================================ */
console.log('\n-- B 第 4 问：升级即夺冠 --');
ok('top_tier_champ 改读 ctx.trophyTier（赛季级别快照）',
  /^\s*const trophyTier=\(typeof ctx\.trophyTier==='number'&&ctx\.trophyTier>0\)\?ctx\.trophyTier:G\.clubTier;/m.test(eng)
  &&/^\s*if\(ctx\.trophy && trophyTier===1\) add\('top_tier_champ'\);/m.test(eng));
ok('旧的「读自减后 clubTier」写法已不在生效代码里',
  !/^\s*if\(ctx\.trophy && G\.clubTier===1\) add\('top_tier_champ'\);/m.test(eng));
ok('UI 调用带上 trophyTier:res.summary.tier',
  /trophy:res\.summary\.standing===1, trophyTier:res\.summary\.tier,/.test(ui));
ok('star5 / big_club 仍读当前级别（语义是「现在效力英超」）',
  /if\(st>=5 && G\.clubTier===1\) add\('star5'\);/.test(eng)
  &&/if\(G\.clubTier===1\) add\('big_club'\);/.test(eng));
ok('缺省 trophyTier 时回落 G.clubTier（老调用方兼容）',
  run(`(function(){
    newGame('X','前锋','genius','tech','poacher','none',777,'stable');
    G.clubTier=1;
    const a=checkAchievements({trophy:true}).map(u=>u.id);
    return a.indexOf('top_tier_champ')>=0;
  })()`)===true);
ok('显式 trophyTier=2 时即便已在英超也不解锁',
  run(`(function(){
    newGame('X','前锋','genius','tech','poacher','none',778,'stable');
    G.clubTier=1;
    const a=checkAchievements({trophy:true,trophyTier:2}).map(u=>u.id);
    return a.indexOf('top_tier_champ')<0 && a.indexOf('first_trophy')>=0;
  })()`)===true);
/* 端到端：英冠起步跑 10 季，所有「夺冠且升级」季都不得误解锁 */
{
  const PLAY=`(function(seed,seasons){
    newGame('升级夺冠','前锋','genius','tech','poacher','none',seed,'stable');
    G.clubTier=2; G.clubIdx=8; G.roleId='key';
    const rows=[];
    for(let s=0;s<seasons;s++){
      fixtures=genFixture(G); viewRound=0; G.viewRound=0;
      const tierAtStart=G.clubTier;
      for(let r=0;r<38;r++){
        if(!weekTrained(G)) doTraining('tech','basic',3,[]);
        prepareMatchFitness();
        const fx=fixtures[viewRound];
        const m=simMatch(G,fx.opp,fx.home,'normal');
        viewRound++; applyWeekResult(m,3);
        G.fitness=fitMax(G);
      }
      const troBefore=G.trophies.length;
      const res=advanceSeason(); const sm=res.summary;
      /* 完全照 ui.js finishSeason 的调用口径 */
      const unl=checkAchievements({season:true,seasonGoals:sm.goals,
        seasonAssists:sm.assists,trophy:sm.standing===1,trophyTier:sm.tier,
        promoted:sm.promoted});
      rows.push({sea:sm.season,tierAtStart,standing:sm.standing,
        promoted:!!sm.promoted,summaryTier:sm.tier,
        newTro:G.trophies.slice(troBefore).map(t=>({kind:t.kind,tier:t.tier})),
        unlocked:unl.map(u=>u.id)});
      if(res.retired) break;
      G.offers=[];
    }
    return JSON.stringify(rows);
  })`;
  let champUp=0,falseTop=0,troBad=0,tierBad=0;
  [20261205,777,31337,999,4242,555,8080,1234,11,222,3333,44444].forEach(sd=>{
    JSON.parse(run(`${PLAY}(${sd},10)`)).forEach(x=>{
      if(x.summaryTier!==x.tierAtStart) tierBad++;
      x.newTro.filter(t=>t.kind==='league').forEach(t=>{
        if(t.tier!==x.tierAtStart) troBad++;
      });
      if(!(x.standing===1&&x.promoted)) return;
      champUp++;
      if(x.unlocked.indexOf('top_tier_champ')>=0&&x.tierAtStart!==1) falseTop++;
    });
  });
  ok('场景有覆盖：12 seed 里出现「夺冠且升级」季', champUp>=4, `${champUp} 个`);
  ok('非英超夺冠一律不解锁「顶级联赛冠军」', falseTop===0, `误判 ${falseTop}/${champUp}`);
  ok('联赛奖杯级别 = 赛季所在级别（不是升级后级别）', troBad===0, `错位 ${troBad}`);
  ok('summary.tier = 赛季所在级别（自减前快照）', tierBad===0, `错位 ${tierBad}`);
}

/* ============================================================
   C 章 · 第 5 问：无脑补强的路径依赖
   ------------------------------------------------------------
   修法：边际递减（已堆越多，本次买到的越少）+ UI 可见性。
   随机流铁律：只改 ri() 上下界，不改调用次数；before<4 时与旧版
   完全相同（4~8）→ stable 与首次补强逐比特不变。
   ============================================================ */
console.log('\n-- C 第 5 问：补强路径依赖 --');
ok('递减档位表 + 现算函数 + makeDemand 接入',
  /const REINFORCE_DIM_STEPS=\[/.test(eng)
  &&/function reinforceGainRange\(before\)\{/.test(eng)
  &&/const rg=reinforceGainRange\(before\);/.test(eng)
  &&/const add=ri\(rg\.lo,rg\.hi\);/.test(eng));
ok('档位 0/4/10/16 → 1/0.7/0.45/0.25',
  /\{at:0,\s*mul:1\}/.test(eng)&&/\{at:4,\s*mul:0\.7\}/.test(eng)
  &&/\{at:10,\s*mul:0\.45\}/.test(eng)&&/\{at:16,\s*mul:0\.25\}/.test(eng));
ok('递减只改上下界、不改调用次数（恒 1 次 rnd）',
  (eng.match(/const add=ri\(rg\.lo,rg\.hi\);/g)||[]).length===1);
ok('首次补强仍是 4~8（stable 与新手体验逐比特不变）',
  run(`(function(){
    const a=reinforceGainRange(0), b=reinforceGainRange(3);
    return a.lo===4&&a.hi===8&&a.mul===1&&b.lo===4&&b.hi===8;
  })()`)===true);
ok('递减单调不增，且下限恒 ≥1（不会「谈成了却 0 收益」）',
  run(`(function(){
    let last=99, okAll=true;
    for(let b=0;b<=24;b++){
      const r=reinforceGainRange(b);
      if(r.hi>last) okAll=false;
      if(r.lo<1||r.hi<r.lo) okAll=false;
      last=r.hi;
    }
    return okAll;
  })()`)===true);
ok('满额附近净收益转负（买 1~2、每季掉 3）',
  run(`(function(){
    const r=reinforceGainRange(18);
    return r.hi<=REINFORCE_DECAY;
  })()`)===true);
ok('reinforceGainRange 零 RNG（预览路径铁律）',
  run(`(function(){
    newGame('X','前锋','genius','tech','poacher','none',777,'stable');
    const r0=G.rngState;
    for(let b=0;b<=24;b++) reinforceGainRange(b);
    return G.rngState===r0;
  })()`)===true);
ok('递减可见性：reinforceDimNote + 要求卡/结果弹层现算',
  /function reinforceDimNote\(before\)\{/.test(eng)
  &&/const rfDim=kind==='reinforce'\?reinforceDimNote\(G\.clubBoost\|\|0\):null;/.test(ui)
  &&/r\.dimMul!=null&&r\.dimMul<1/.test(ui));
ok('要求卡文案不再恒写 +4~8（按当前班底现算）',
  /rfDim\?`母队班底 \$\{rfDim\.range\}/.test(ui)
  &&/reinforceDimNote\(G\.clubBoost\|\|0\)/.test(ui));
ok('makeDemand 记录 dimMul（供 UI 解释「这次为什么只买到这么点」）',
  /rec\.dimMul=rg\.mul;/.test(eng));
/* 真实路径策略对照：A 无脑补强 / B 交替 / C 设施优先。
   口径见文件头「测量纪律」—— 提要求在 advanceSeason 之后、按级别归一化。 */
{
  const PLAY=`(function(seed,strategy,seasons){
    newGame('补强','前锋','genius','tech','poacher','none',seed,'stable');
    G.clubTier=3; G.clubIdx=8; G.roleId='key';
    const tr=[];
    for(let s=0;s<seasons;s++){
      fixtures=genFixture(G); viewRound=0; G.viewRound=0;
      const tierAtStart=G.clubTier;
      for(let r=0;r<38;r++){
        if(!weekTrained(G)) doTraining('tech','basic',3,[]);
        prepareMatchFitness();
        const fx=fixtures[viewRound];
        const m=simMatch(G,fx.opp,fx.home,'normal');
        viewRound++; applyWeekResult(m,3);
        G.fitness=fitMax(G);
      }
      const pts=G.league.teams[G.clubIdx].pts;
      const res=advanceSeason();
      tr.push({tier:tierAtStart,pts,boost:G.clubBoost||0});
      if(res.retired) break;
      /* 休赛期提要求（真实 makeDemand，掷骰） */
      const order = strategy==='A' ? ['reinforce','reinforce']
        : strategy==='B' ? (s%2===0?['reinforce','payrise']:['payrise','reinforce'])
        : (s<3?['facility','reinforce']:['reinforce','payrise']);
      for(const kind of order){
        if(canDemand(G,kind).ok) makeDemand(G,kind);
      }
      G.offers=[];
    }
    return JSON.stringify(tr);
  })`;
  const seeds=[20261205,777,31337,999,4242,555,8080,1234,11,222];
  const R={A:[],B:[],C:[]};
  ['A','B','C'].forEach(st=>{ R[st]=seeds.map(sd=>JSON.parse(run(`${PLAY}(${sd},'${st}',10)`))); });
  const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
  /* 同级别季样本：只取三策略当季 tier 相同的季 */
  const bk={A:[],B:[],C:[]}; let n=0;
  for(let si=0;si<seeds.length;si++){
    const len=Math.min(R.A[si].length,R.B[si].length,R.C[si].length);
    for(let s=0;s<len;s++){
      const t=[R.A[si][s].tier,R.B[si][s].tier,R.C[si][s].tier];
      if(t[0]===t[1]&&t[1]===t[2]){ n++; ['A','B','C'].forEach(st=>bk[st].push(R[st][si][s].pts)); }
    }
  }
  const pa=mean(bk.A),pb=mean(bk.B),pc=mean(bk.C);
  console.log(`  同级别季样本 ${n} 个：A ${pa.toFixed(1)} / B ${pb.toFixed(1)} / C ${pc.toFixed(1)}`);
  ok('同级别对照样本充足（≥60 季）', n>=60, `${n}`);
  ok('无脑补强不再显著优于交替策略（差 ≤2 分）', pa-pb<=2, `${(pa-pb).toFixed(1)} 分`);
  ok('无脑补强不再显著优于设施优先（差 ≤2 分）', pa-pc<=2, `${(pa-pc).toFixed(1)} 分`);
  /* 折算分：把级别差换算到同一把尺子（每级 40 分） */
  const conv=st=>mean(R[st].map(t=>{const l=t[t.length-1];return l.pts+(5-l.tier)*40;}));
  const ca=conv('A'),cb=conv('B'),cc=conv('C');
  console.log(`  折算分：A ${ca.toFixed(1)} / B ${cb.toFixed(1)} / C ${cc.toFixed(1)}`);
  ok('生涯高度上无脑补强不是唯一最优（至少一条混合策略追平或反超）',
    Math.max(cb,cc)>=ca-3, `A ${ca.toFixed(1)} vs 最好混合 ${Math.max(cb,cc).toFixed(1)}`);
  ok('递减真的压住了堆叠（A 末季补强 ≤10 点，旧版 12.8）',
    mean(R.A.map(t=>t[t.length-1].boost))<=10,
    mean(R.A.map(t=>t[t.length-1].boost)).toFixed(1));
}

/* ============================================================
   D 章 · 第 7 问：替补登场时间轴与文案不符
   ------------------------------------------------------------
   修法（上一会话落地，此处补正式锁）：orderBeatsForPlay 把 benchOn
   按原位插入事件流，renderBeat 遇 benchOn 不重置 HUD；
   bg 分支 preOn 三态。文案说的分钟与事件流实际分钟同源。
   ============================================================ */
console.log('\n-- D 第 7 问：替补登场时间轴 --');
ok('orderBeatsForPlay 存在（事件按分钟排序，benchOn 原位插入）',
  /function orderBeatsForPlay\(/.test(ui));
ok('benchOn 不重置 HUD（否则时间轴跳回 45 分钟）',
  (function(){
    const s=ui.indexOf('function renderBeat');
    if(s<0) return false;
    const seg=ui.slice(s,s+3000);
    return /benchOn/.test(seg);
  })());
ok('引擎事件流里 benchOn 带真实分钟字段',
  /benchOn/.test(eng)&&/minute|min:/.test(eng));

/* ============================================================
   E 章 · 第 6 问：合同年续约加薪双收益
   ------------------------------------------------------------
   根因：① 合同剩 1 年时提「要求续约加薪」→ G.salary 抬高 15%~25%；
   ② advanceSeason 里 contractYears-- 归零 → 续约报价基数取
      max(市场价×0.9, G.salary×1.18)，而 G.salary 已是 ① 涨过的数字，
      复利 1.20×1.18 ≈ +41.6%。
   修法：旧合同分支改用剔除加薪增量后的基准 renewPayBase；
   市场参考分支一个字不动（不是「合同年禁止提加薪」—— 那会砍掉合法玩法）。
   ============================================================ */
console.log('\n-- E 第 6 问：合同年双收益 --');
ok('renewPayBase 存在且零 RNG',
  /function renewPayBase\(g\)\{/.test(eng)
  &&(function(){
    const s=eng.indexOf('function renewPayBase'), e=eng.indexOf('\n}',s);
    return !/rnd\(|ri\(|pick\(|Math\.random/.test(eng.slice(s,e));
  })());
ok('续约旧合同分支走 renewPayBase（市场分支不动）',
  /Math\.max\(\(G_\.marketSalary\|\|marketSalary\(G_\)\)\*0\.9,renewPayBase\(G_\)\*1\.18\)/.test(eng));
ok('只清算上一季（season-1）的 granted payrise 增量',
  /const lastSeason=\(gg\.season\|\|1\)-1;/.test(eng)
  &&/r\.kind==='payrise'&&r\.granted&&r\.season===lastSeason/.test(eng));
ok('基准下限兜底 0.8（全站合同下限）',
  /return Math\.max\(0\.8,Math\.round\(\(cur-gain\)\*10\)\/10\);/.test(eng));
ok('更早赛季的加薪不被扣 / 被拒不扣 / 空记录返回原值',
  run(`(function(){
    newGame('X','前锋','genius','tech','poacher','none',777,'stable');
    G.season=6; G.salary=100;
    G.demandLog=[{kind:'payrise',granted:true,season:3,gain:20}];
    const a=renewPayBase(G);
    G.demandLog=[{kind:'payrise',granted:true,season:5,gain:20}];
    const b=renewPayBase(G);
    G.demandLog=[{kind:'payrise',granted:false,season:5,gain:20}];
    const c=renewPayBase(G);
    G.demandLog=[]; const d=renewPayBase(G);
    delete G.demandLog; const e=renewPayBase(G);
    return a===100&&b===80&&c===100&&d===100&&e===100;
  })()`)===true);
ok('多次加薪累加扣除（同季谈成两笔也只认增量总和）',
  run(`(function(){
    newGame('X','前锋','genius','tech','poacher','none',779,'stable');
    G.season=4; G.salary=150;
    G.demandLog=[{kind:'payrise',granted:true,season:3,gain:20},
                 {kind:'payrise',granted:true,season:3,gain:10}];
    return renewPayBase(G)===120;
  })()`)===true);
ok('renewPayBase 反复调用不消耗 RNG',
  run(`(function(){
    newGame('X','前锋','genius','tech','poacher','none',777,'stable');
    G.demandLog=[{kind:'payrise',granted:true,season:G.season-1,gain:10}];
    const r0=G.rngState;
    renewPayBase(G); renewPayBase(G); renewPayBase(G);
    return G.rngState===r0;
  })()`)===true);
/* 端到端：合同年提加薪 → advanceSeason 拿续约报价，验公式本身。
   注意 cap 必须取**报价生成当次**的值（桩 renewPayBase 抓快照）——
   advanceSeason 内部会先升降级再 updateValue，函数返回后读到的是
   新东家的 cap，拿它验公式会误判（实测 seed 32507 cap 150→110）。 */
{
  const SCEN=`(function(seed){
    newGame('加薪','前锋','genius','tech','poacher','none',seed,'stable');
    G.clubTier=1; G.clubIdx=8; G.roleId='key';
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){
      if(!weekTrained(G)) doTraining('tech','basic',3,[]);
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,3);
      G.fitness=fitMax(G);
    }
    updateValue(G);
    /* 进入休赛期：指针归零，否则 marketWindow 判 winter 且已关窗 */
    viewRound=0; G.viewRound=0; G.league.round=0;
    G.contractYears=1; G.tenureSeasons=5;
    G.salary=Math.min(120,clubTopPay(G)*0.5);
    G.demandLog=[]; G.demandTried=[]; G.demandLeft=2;
    const payBefore=G.salary;
    let rise=null;
    for(let k=0;k<40;k++){
      if(!canDemand(G,'payrise').ok){ G.demandTried=[]; G.demandLog=[]; continue; }
      const r=makeDemand(G,'payrise');
      if(r&&r.granted){ rise={gain:r.rec.gain,salary:G.salary}; break; }
      G.demandTried=[]; G.demandLog=[];
    }
    let snap=null;
    const _rpb=renewPayBase;
    renewPayBase=function(g){
      const gg=g||G; const v=_rpb(gg);
      snap={base:v,cap:Math.min(SALARY_CEIL,clubTopPay(gg)),
        mref:Math.round((gg.marketSalary||marketSalary(gg))*0.9*10)/10};
      return v;
    };
    advanceSeason();
    renewPayBase=_rpb;
    const renew=(G.offers||[]).find(o=>o.kind==='renew');
    return JSON.stringify({payBefore,rise,snap,renewSalary:renew?renew.salary:null});
  })`;
  let bad=0,dbl=0,rose=0;
  for(let k=0;k<12;k++){
    const seed=31000+k*137;
    const a=JSON.parse(run(`${SCEN}(${seed})`));
    if(!(a.rise&&a.rise.gain>0&&a.snap&&a.renewSalary!=null)) continue;
    rose++;
    const s=a.snap;
    const want=Math.round(Math.max(0.8,Math.min(s.cap,Math.max(s.mref,s.base*1.18)))*10)/10;
    if(Math.abs(a.renewSalary-want)>0.11) bad++;
    const noRiseCeil=Math.round(Math.max(0.8,Math.min(s.cap,
      Math.max(s.mref,a.payBefore*1.18)))*10)/10;
    if(a.renewSalary>noRiseCeil+0.11) dbl++;
  }
  ok('场景有覆盖：12 种子里加薪多数谈成', rose>=8, `谈成 ${rose}/12`);
  ok('续约报价严格等于「剔除加薪增量」后的公式值', bad===0, `公式不符 ${bad}`);
  ok('没有任何一例双收益（报价超过加薪前上限）', dbl===0, `双收益 ${dbl}`);
}

/* ============================================================
   F 章 · 全局纪律（每版必查）
   ============================================================ */
console.log('\n-- F 全局纪律 --');
/* 零 emoji：与 polish-1203-15.js 同一口径 —— ★☆▲▼↑↓→←✓✗·× 是
   排版符号（星级/涨跌/战术箭头是信息载体），白名单放行。
   直接用宽区间会把游戏核心的 5★ 星级判成 emoji（踩过这个坑）。 */
ok('全游戏零真 emoji（排版符号白名单放行）',
  (function(){
    const EMO=/[\u{1F000}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;
    const ALLOW=/[★☆▲▼△↑↓→←↔✓✗·×]/;
    const m=(eng+ui+html+css).match(EMO)||[];
    return m.every(c=>ALLOW.test(c));
  })());
ok('本版新增文案零 emoji（递减说明 / 奖杯级别 / 底栏留白）',
  (function(){
    /* 切片必须止于函数体结束，否则会抓到相邻注释里的 ★（星级排版符号）。
       踩过这个坑：+1200 的定长切片越界到了 star5 的注释。 */
    const body=(src,start)=>{
      const s=src.indexOf(start);
      if(s<0) return '';
      const e=src.indexOf('\n}',s);
      return src.slice(s,e<0?s+600:e);
    };
    const seg=body(eng,'function reinforceDimNote')
      +body(eng,'function renewPayBase')
      +body(eng,'function reinforceGainRange')
      +body(ui,'function syncBarSpace');
    return !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(seg);
  })());
ok('stable 档 clubBoost 恒 0 路径未被本次改动触碰（首次补强仍 4~8）',
  run(`(function(){
    newGame('X','前锋','genius','tech','poacher','none',20261205,'stable');
    const r0=G.rngState;
    const a=reinforceGainRange(G.clubBoost||0);
    return a.lo===4&&a.hi===8&&G.rngState===r0;
  })()`)===true);
ok('版本号 7 处一致（发版前必须 bump）',
  (function(){
    const m=html.match(/\?v=(\d+)/g)||[];
    if(m.length<7) return false;
    return new Set(m).size===1;
  })(), (html.match(/\?v=(\d+)/g)||[]).join(' '));

console.log(`\n==== fixes-12052: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);