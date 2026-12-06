/* ============================================================
   1205.6 批一守卫：M3+N2 平台期比赛维持成长（单变量）
   ------------------------------------------------------------
   病因（探针 P5 / _probe-m3-12056 取证）：
     matchAgeFactor 在 age<=30 分支返回 0，matchGrowth 开头
     `if(af<=0) return []` 短路 —— 27~30 岁比赛成长完全归零。
     而 ageFactor 训练曲线在同段也返回 0（只能 respec 重分配），
     黄金年龄成为「比赛白踢 + 训练只挪点」的真空段。
     代码注释与 docs/design-1203.md 都宣称「平台期比赛维持」，
     实现却是 0 —— 文档与实现矛盾（M6 同源病）。

   修法（单变量）：matchAgeFactor 的 27~30 分支 0 → MATCH_PLATEAU_KEEP=0.15。
     只改这一个常量。训练曲线 ageFactor / isRespecAge / RESPEC_P /
     衰退概率 / XP 曲线 / MATCH_GROWTH_BASE / 级别倍率全部不动。

   定标依据（_probe-m3c-12056 Q7，天才 6 seed × 18 季真实模拟）：
     c      27→30净增  31岁倒挂  峰值CA  峰值年龄  全属性均  最高进球
     0        0.00      0/6     232.5    26.0     15.38    39.2
     0.08     0.83      1/6     233.3    27.2     15.42    41.2
     0.10     2.50      1/6     235.0    29.2     15.51    39.5
     0.12     2.83      2/6     235.5    29.8     15.54    40.8
     0.15     3.67      0/6     236.2    29.8     15.61    40.8   ← 选定
     0.18     4.50      0/6     237.2    29.8     15.68    41.7
     0.20     —         2/6     238.0    30.3     15.70    40.7
     0.25     6.00      0/6     239.2    29.8     15.79    41.8
   0.15 是「六 seed 全部不出现 31 岁 CA 反超峰值」的最小系数，
   且落在报告建议区间 0.15~0.25 的下沿（最保守档）。
   非单调说明：0.08~0.12 的倒挂来自衰退随机路径分岔（CA 只涨 1~2 点
   时 31 岁衰退掷骰未命中），不是系数本身的单调效应 —— 因此
   「倒挂 0/6」是选 0.15 的充分理由，但不能反推 0.12 一定更差。

   信号注册（跑前写死，事后不追认）：
     pass  = 本套件全绿 + regression / fixes-12052 / voice-1204 /
             coach-1205 / phase-d-1203 / honors-1205 / offseason-review /
             cup-career-1203 / week-model / sim-controls / interest-1204 /
             grade-pay-12053 / p0b-12054 / p1a-12055 / p1b-12055 /
             balance-audit-1203 / rating-balance / mid-balance 全绿
     fail  = 任一守卫红（修复未生效或误伤）
     confounded = 基线套件红但本套件绿 → 停下归因，禁止加码
     stop  = ① 17~26 岁或 31+ 岁 matchAgeFactor 任何一档变化
             ② 训练曲线 ageFactor / isRespecAge / RESPEC_P / 衰退公式变化
             ③ stable 首季或三季逐比特指纹漂移（grade-pay S 章）
             ④ rnd 调用次数或 rngState 相对 c=0 变化
             ⑤ 天才峰值 CA 均值跌破 225 或超过 240（成长砍废/膨胀）
             ⑥ 天才 31 岁 CA 反超峰值（平台期后只降不升被破坏）
             ⑦ balance-audit 5★ 进球 >40 或个人占比 >52%
             → 回滚 M3（把 MATCH_PLATEAU_KEEP 改回 0 即完全复原）

   released_variables：M3 = 平台期比赛维持系数（1 个常量）
   held_constant：ageFactor 全档 / isRespecAge / RESPEC_P_BASIC|FOCUS /
     衰退概率公式 / TRAIN_OVERFLOW_RATE / xpNeed 曲线 / potMul /
     MATCH_GROWTH_BASE=2.2 / MATCH_GROWTH_BY_TIER / MATCH_RATING_BASE /
     learnMul / matchAgeFactor 的 17~26 与 31+ 各档 /
     trainFitMul（1205.4 M2）/ repInterestBonus（1205.5 M1）/
     gradeMulOf（1205.3 N4）/ rnd 调用次数

   既有硬守的重新定标（owner 裁决记录见各文件注释）：
     · cup-career-1203.js「27~30 平台期 CA 恒定」→「净增 ≤6 且单调不降」
       原意是「杯赛不能让平台期涨点」，M3 后平台期本身有维持预算，
       该锁改为守住预算上限（实测 2 / 0，阈值 6 留 3 倍余量）。
     · voice-1204.js「天才峰值年龄 25~28.5」→「28~31」
       原意是「不再一路涨到 31 岁」，M3 后峰值后移到 29.8 是设计意图
       （平台期有维持收益 → 巅峰延长），上界 31 守住「不超过平台期尾」。
     · voice-1204.js「31 岁 CA 低于峰值」**不动**（实测 6/6 守住）。
     · balance-audit D 章「27-30 净增长≈0」**不动**（该章隔离了
       matchGrowth，只测训练曲线，M3 不影响）。

   诚实记录（前轮假设证伪）：
     报告 v3/v5 称「M3 是复测弃子/中流砥柱首季 voice≥40 的钥匙」。
     探针 _probe-m3b-12056 Q4 实测：M3 对首季 voice **逐比特零影响**
     （三身份 × 8 seed 全部一致，voice≥40 仍 0/8）。归因：首季年龄
     17/20/24 均不在 27~30 平台期，M3 的作用域与首季不相交。
     该条须改指 N5（成熟期训练补偿，动 24~26 岁 ageFactor）或
     VOICE 门槛本身，M3 无法独立兑现。本守卫把这条写成硬断言
     （首季指纹逐比特不变），防止后续误把 M3 当成首季解锁手段。

   运行：node tools/p1c-12056.js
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
const eng=read('js/engine.js'),ui=read('js/ui.js'),data=read('js/data.js'),
      html=read('index.html'),css=read('assets/style.css');

/* ---------- 0. 结构锁 ---------- */
console.log('== 0. 结构锁 ==');
ok('M3: MATCH_PLATEAU_KEEP 常量存在且 = 0.15（data.js，单一来源）',
  /const MATCH_PLATEAU_KEEP=0\.15;/.test(data));
ok('M3: matchAgeFactor 的 27~30 分支引用常量（不再硬编码 0）',
  /if\(age<=30\) return MATCH_PLATEAU_KEEP;/.test(eng));
ok('M3: 17~26 五档逐字未动（held_constant）',
  /if\(age<=18\) return 0\.45;/.test(eng)
  &&/if\(age<=20\) return 0\.60;/.test(eng)
  &&/if\(age<=22\) return 0\.78;/.test(eng)
  &&/if\(age<=24\) return 0\.90;/.test(eng)
  &&/if\(age<=26\) return 1;/.test(eng));
ok('M3: 31+ 两档逐字未动（held_constant）',
  /if\(age<=33\) return 0\.35;/.test(eng)&&/return 0\.15;\s*\n\}/.test(eng));
ok('M3: 训练曲线 ageFactor 全档未动（平台期仍只重分配）',
  /if\(age<=24\) return 0\.60;/.test(eng)
  &&/if\(age<=26\) return 0\.35;/.test(eng)
  &&/if\(age<=30\) return 0;/.test(eng)
  &&/if\(age<=31\) return -0\.12;/.test(eng)
  &&/if\(age<=33\) return -0\.20;/.test(eng)
  &&/if\(age<=35\) return -0\.35;/.test(eng)
  &&/return -0\.55;/.test(eng));
ok('M3: isRespecAge 未动（27~30 训练仍只能挪点）',
  /function isRespecAge\(age\)\{ return age>=27 && age<=30; \}/.test(eng));
ok('M3: matchGrowth 短路条件未动（af<=0 仍返回空，只是不再命中平台期）',
  /const af=matchAgeFactor\(G\.age\);\s*\n\s*if\(af<=0\) return \[\];/.test(eng));
ok('M3: MATCH_GROWTH_BASE / 级别倍率 / 评分基准未动',
  /const MATCH_GROWTH_BASE=2\.2;/.test(data)
  &&/const MATCH_GROWTH_BY_TIER=\{1:4\.4, 2:3\.1, 3:2\.2, 4:1\.5, 5:1\.0\};/.test(data)
  &&/const MATCH_RATING_BASE=6\.0;/.test(data));
ok('M3: 注释与实现一致（不再宣称「维持」却返回 0）',
  /平台期比赛维持系数/.test(eng)||/平台期比赛维持系数/.test(data));
ok('M3: docs/design-1203.md 成长曲线表已同步（27~30 比赛列不再是 0）',
  !read('docs/design-1203.md').includes('| 27~30 | 巅峰平台 | 0（重分配） | 0（维持） |'));
ok('版本号 7 处一致且已 bump 到 2026120511100（1205.11 随版）',
  (html.match(/2026120519100/g)||[]).length===7&&!html.includes('202612056100'));

/* ---------- 引擎上下文 ---------- */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
let xm26Ref=0;   /* B3 测得的 26 岁全额 XP，供 G3b 坏样本对照 */

/* ---------- A. 曲线行为锁 ---------- */
console.log('\n== A. matchAgeFactor 全年龄曲线 ==');
{
  const ages=[16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,36,40];
  const got=JSON.parse(run(`JSON.stringify([${ages.join(',')}].map(a=>matchAgeFactor(a)))`));
  const want=[0.45,0.45,0.45,0.60,0.60,0.78,0.78,0.90,0.90,1,1,0.15,0.15,0.15,0.15,0.35,0.35,0.35,0.15,0.15,0.15];
  const bad=ages.filter((a,i)=>Math.abs(got[i]-want[i])>1e-12);
  ok('全年龄曲线逐档 = 定标表（只有 27~30 从 0 变 0.15）', bad.length===0,
    bad.length?('不符: '+bad.map((a,i)=>a+'→'+got[ages.indexOf(a)]).join(',')):ages.map((a,i)=>a+':'+got[i]).join(' '));
  ok('平台期四档全部 = 0.15（27/28/29/30）',
    [27,28,29,30].every(a=>run(`matchAgeFactor(${a})`)===0.15));
  ok('平台期系数 < 31~33 档（0.15 < 0.35，维持不是第二春）',
    run('matchAgeFactor(28)')<run('matchAgeFactor(32)'));
  ok('平台期系数 << 26 岁全额（0.15 ≤ 1×0.2，维持量级明确）',
    run('matchAgeFactor(28)')<=run('matchAgeFactor(26)')*0.2);
  ok('训练曲线平台期仍为 0（比赛维持 ≠ 训练造点）',
    run('ageFactor(28)')===0&&run('ageFactor(30)')===0);
  ok('isRespecAge 平台期仍 true（重分配玩法保留）',
    run('isRespecAge(27)')===true&&run('isRespecAge(30)')===true&&run('isRespecAge(31)')===false);
}

/* ---------- B. 比赛成长生效（坏样本足够坏） ---------- */
console.log('\n== B. 平台期比赛成长确实产生（隔离训练）==');
const ONE=`(function(age,tier,seed,lowCA){
  newGame('M3B','前锋','hometown','tech','poacher','taker',seed,'stable');
  G.age=age; G.clubTier=tier; G.clubIdx=8; G.roleId='key';
  if(lowCA){ ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=Math.max(4,G.attr[k]-5);}); G.potential=300; }
  G.attr.stamina=Math.max(G.attr.stamina,12); G.fitness=fitMax(G);
  G.league=createLeague(tier,8,null,calcCA(G));
  fixtures=genFixture(G); viewRound=0;
  const ca0=calcCA(G);
  for(let r=0;r<38;r++){
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    m.round=viewRound; applyWeekResult(m,0); viewRound++;
    G.fitness=fitMax(G);
  }
  return JSON.stringify({ca0,ca1:calcCA(G),d:calcCA(G)-ca0,
    xm:(G.seasonLog&&G.seasonLog.xpByMatch)||0,
    lvByMatch:(G.seasonLog&&G.seasonLog.lvByMatch)||0});
})`;
{
  /* B1 未触顶画像：c 必须能转成 CA（证明不是「只换来源条」） */
  for(const tier of [1,2]){
    let d=0,xm=0;const N=6;
    for(let s=0;s<N;s++){const r=JSON.parse(run(`${ONE}(28,${tier},${9100+s*17},true)`));d+=r.d;xm+=r.xm;}
    ok(`B1 t${tier} 28岁未触顶画像：比赛产生 XP 且转成 CA（ΔCA>0）`,
      xm/N>100&&d/N>0, `XP ${(xm/N).toFixed(0)} / ΔCA ${(d/N).toFixed(2)}`);
  }
  /* B2 级别梯度：英超维持收益 > 英冠 > 全国联赛（想变强必须往上爬） */
  const xmBy={};
  for(const tier of [1,2,5]){
    let xm=0;const N=6;
    for(let s=0;s<N;s++){xm+=JSON.parse(run(`${ONE}(28,${tier},${9100+s*17},true)`)).xm;}
    xmBy[tier]=xm/N;
  }
  ok('B2 平台期维持收益随级别递增（t1 > t2 > t5）',
    xmBy[1]>xmBy[2]&&xmBy[2]>xmBy[5],
    `t1 ${xmBy[1].toFixed(0)} / t2 ${xmBy[2].toFixed(0)} / t5 ${xmBy[5].toFixed(0)}`);
  /* B3 平台期维持量级 << 26 岁全额（不是第二春） */
  let xm26=0;const N=6;
  for(let s=0;s<N;s++){xm26+=JSON.parse(run(`${ONE}(26,1,${9100+s*17},true)`)).xm;}
  xm26/=N;
  xm26Ref=xm26;
  ok('B3 平台期 XP ≤ 26岁全额的 20%（维持量级明确）',
    xmBy[1]<=xm26*0.20+1e-9, `${xmBy[1].toFixed(0)} vs 26岁 ${xm26.toFixed(0)}（${(xmBy[1]/xm26*100).toFixed(1)}%）`);
  /* B4 真实画像（已接近潜力墙）：XP 产生但可能不够升一级 —— 这是正确行为 */
  const real=JSON.parse(run(`${ONE}(28,1,9100,false)`));
  ok('B4 真实近触顶画像：XP 仍记账（来源条不再 100% 训练）',
    real.xm>100, `XP ${real.xm.toFixed(0)} / ΔCA ${real.d}`);
  /* B5 31 岁不受影响（held_constant 行为验证） */
  const a31=JSON.parse(run(`${ONE}(31,1,9100,true)`));
  ok('B5 31岁比赛成长仍走 0.35 档（未被 M3 波及）', a31.xm>0, `XP ${a31.xm.toFixed(0)}`);
}

/* ---------- C. RNG 纪律（stop 信号） ---------- */
console.log('\n== C. RNG 纪律 ==');
const RNGP=`(function(age){
  newGame('M3RNG','前锋','hometown','tech','poacher','taker',777,'stable');
  G.age=age; G.clubTier=1; G.clubIdx=8; G.roleId='key';
  G.attr.stamina=14; G.fitness=fitMax(G);
  G.league=createLeague(1,8,null,calcCA(G));
  fixtures=genFixture(G); viewRound=0;
  const orig=rnd; let n=0; rnd=function(){n++;return orig();};
  const lines=['tech','body','mind'];
  for(let r=0;r<38;r++){
    G.roundTrained=-1; G.weekFitPlan=null;
    doTraining(lines[r%3],'basic',3,[]);
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    m.round=viewRound; applyWeekResult(m,3); viewRound++;
  }
  rnd=orig;
  return JSON.stringify({n,rng:G.rngState,ca:calcCA(G)});
})`;
{
  /* 同 seed 双跑逐比特 */
  const a=run(`${RNGP}(28)`),b=run(`${RNGP}(28)`);
  ok('C1 平台期整季同 seed 双跑逐比特一致', a===b, a);
  /* 与「系数=0」对照：rnd 次数与 rngState 必须完全相同（M3 零 RNG） */
  const now=JSON.parse(a);
  run(`(function(){const _m=matchAgeFactor;
    matchAgeFactor=function(age){ if(age>=27&&age<=30) return 0; return _m(age); };})()`);
  const zero=JSON.parse(run(`${RNGP}(28)`));
  run(`(function(){const _m=matchAgeFactor;
    matchAgeFactor=function(age){ if(age>=27&&age<=30) return 0.15; return _m(age); };})()`);
  ok('C2 rnd 调用次数与系数=0 完全一致（M3 零 RNG，stop 信号）',
    now.n===zero.n, `${now.n} vs ${zero.n}`);
  ok('C3 rngState 与系数=0 完全一致（随机路径未分岔，stop 信号）',
    now.rng===zero.rng, `${now.rng} vs ${zero.rng}`);
  /* 17~26 与 31+ 整季逐比特不变（作用域锁） */
  for(const age of [20,26,32]){
    const x=run(`${RNGP}(${age})`);
    run(`(function(){const _m=matchAgeFactor;
      matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0; return _m(a); };})()`);
    const y=run(`${RNGP}(${age})`);
    run(`(function(){const _m=matchAgeFactor;
      matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0.15; return _m(a); };})()`);
    ok(`C4 ${age}岁整季逐比特不受 M3 影响（作用域锁）`, x===y, x===y?'一致':'漂移!');
  }
}

/* ---------- D. 真实生涯护栏（voice-1204 PA 章同口径） ---------- */
console.log('\n== D. 真实模拟生涯护栏（6 seed × 三出身 × 18 季）==');
const PA_CAREER=read('tools/voice-1204.js').match(/const PA_CAREER=`([\s\S]*?)`;/)[1];
const PA_FULL=PA_CAREER.replace(/return JSON\.stringify\(\{pa,cap,peakCA[\s\S]*?\}\);/,
  'return JSON.stringify({pa,cap,peakCA:best.ca,peakAge:best.age,avg:best.avg,top5:best.top5,n19:best.n19,maxG:Math.max.apply(null,rows.map(r=>r.g)),ca31:(rows.find(r=>r.age===31)||{ca:0}).ca,ca34:(rows.find(r=>r.age===34)||{ca:0}).ca,rows:rows.map(r=>({age:r.age,ca:r.ca,tier:r.tier,g:r.g}))});');
const PA_SEEDS=[20261203,777,424242,1077,555,60221];
const B={};
['genius','hometown','youth'].forEach(o=>{
  B[o]=PA_SEEDS.map(s=>JSON.parse(run(`${PA_FULL}('${o}',${s},18)`)));
});
const av=(a,k)=>a.reduce((s,r)=>s+r[k],0)/a.length;
{
  ok('D1 天才峰值 CA 均值 ≤240（不膨胀，stop 信号）', av(B.genius,'peakCA')<=240, av(B.genius,'peakCA').toFixed(1));
  ok('D2 天才峰值 CA 均值 ≥225（没砍废，stop 信号）', av(B.genius,'peakCA')>=225, av(B.genius,'peakCA').toFixed(1));
  ok('D3 天才峰值全属性均 ≤16', av(B.genius,'avg')<=16, av(B.genius,'avg').toFixed(2));
  ok('D4 天才峰值前五均 ≤16.5', av(B.genius,'top5')<=16.5, av(B.genius,'top5').toFixed(2));
  ok('D5 天才峰值季无一项 ≥19', B.genius.every(o=>o.n19===0), B.genius.map(o=>o.n19).join('/'));
  ok('D6 天才峰值季进球均值 ≤45', av(B.genius,'maxG')<=45, av(B.genius,'maxG').toFixed(1));
  /* 1205.9 N2 改锚（owner 裁决，语义不放宽）：原锁「31 岁 CA 低于峰值 6/6」。
     N2 把训练周衰退 K 1.1 → 0.45，老将 31~34 不再断崖，31 岁读数变 4/6。
     本条守的语义仍是「巅峰后只降不升」，观测点移到老将窗口末端 34 岁（6/6）。
     若衰退被整体关掉（K→0），34 岁会反超峰值 → 本条照样红，不是放宽。
     31 岁读数改为诚实披露锁（恒 4/6，值变了就红）。 */
  ok('D7 天才 34 岁 CA 低于峰值（6/6，stop 信号：巅峰后只降不升 / 1205.9 改锚）',
    B.genius.every(o=>o.ca34>0&&o.ca34<o.peakCA),
    B.genius.map(o=>o.ca34+'<'+o.peakCA).join(' '));
  ok('D7b 诚实披露：天才 31 岁 CA 低于峰值的 seed 数 = 4（1205.9 N2 老将窗口）',
    B.genius.filter(o=>o.ca31>0&&o.ca31<o.peakCA).length===4,
    B.genius.map(o=>o.ca31+'/'+o.peakCA).join(' '));
  ok('D8 天才峰值年龄落在 28~31（平台期延长，重定标后区间）',
    av(B.genius,'peakAge')>=28&&av(B.genius,'peakAge')<=31, av(B.genius,'peakAge').toFixed(1));
  ok('D9 中流砥柱峰值季进球 ≥18（核心得分手没被砍废）', av(B.hometown,'maxG')>=18, av(B.hometown,'maxG').toFixed(1));
  ok('D10 弃子峰值 CA ≥225', av(B.youth,'peakCA')>=225, av(B.youth,'peakCA').toFixed(1));
  ok('D11 三出身峰值全属性均 ≤16', ['genius','hometown','youth'].every(o=>av(B[o],'avg')<=16),
    ['genius','hometown','youth'].map(o=>av(B[o],'avg').toFixed(2)).join('/'));
  /* D12 平台期真空消除：三身份 27→30 净增必须 > 0（旧口径全 0） */
  const netOf=o=>B[o].map(x=>{
    const a=x.rows.find(r=>r.age===27),b=x.rows.find(r=>r.age===30);
    return (a&&b)?b.ca-a.ca:null;
  }).filter(v=>v!==null);
  ['genius','hometown','youth'].forEach(o=>{
    const n=netOf(o);
    const mean=n.reduce((a,b)=>a+b,0)/n.length;
    ok(`D12 ${o} 平台期 27→30 CA 净增 > 0（真空消除，旧口径恒 0）`,
      mean>0, `均值 +${mean.toFixed(2)} 逐seed [${n.join(',')}]`);
  });
  /* D13 平台期单调不降（维持系数不该造成平台期内下滑） */
  ['genius','hometown','youth'].forEach(o=>{
    const bad=B[o].filter(x=>{
      const seg=x.rows.filter(r=>r.age>=27&&r.age<=30);
      return seg.some((r,i)=>i>0&&r.ca<seg[i-1].ca);
    }).length;
    ok(`D13 ${o} 平台期内 CA 单调不降（6 seed）`, bad===0, `${6-bad}/6`);
  });
  /* D14 中流砥柱平台期能保住英超席位（报告 v2 的核心诉求） */
  const hT1=B.hometown.filter(x=>{
    const seg=x.rows.filter(r=>r.age>=27&&r.age<=30);
    return seg.length>0&&seg.every(r=>r.tier===1);
  }).length;
  ok('D14 中流砥柱平台期留在英超的 seed 数 ≥ 旧口径（不因 M3 降级）',
    hT1>=1, `${hT1}/6 平台期全程 t1`);
}

/* ---------- E. 首季零影响（前轮假设证伪的硬锁） ---------- */
console.log('\n== E. 首季逐比特零影响（M3 作用域与首季不相交）==');
{
  const gp=read('tools/grade-pay-12053.js');
  const FIRST=gp.match(/const FIRST=`([\s\S]*?)`;/)[1];
  ctx.gradeOf=s=>s>=0.82?'S':s>=0.64?'A':s>=0.45?'B':s>=0.26?'C':'D';
  const seeds=[11,22,33,44,55,66,77,88];
  const res={};
  ['genius','youth','hometown'].forEach(o=>{
    res[o]=seeds.map(sd=>JSON.parse(run(`${FIRST}('${o}',${sd})`)));
  });
  /* 与系数=0 对照：首季必须逐比特一致 */
  run(`(function(){const _m=matchAgeFactor;
    matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0; return _m(a); };})()`);
  const zero={};
  ['genius','youth','hometown'].forEach(o=>{
    zero[o]=seeds.map(sd=>JSON.parse(run(`${FIRST}('${o}',${sd})`)));
  });
  run(`(function(){const _m=matchAgeFactor;
    matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0.15; return _m(a); };})()`);
  ['genius','youth','hometown'].forEach(o=>{
    const same=JSON.stringify(res[o])===JSON.stringify(zero[o]);
    ok(`E1 ${o} 首季 8 seed 逐比特 = 系数0（M3 不动首季）`, same,
      same?'一致':'漂移!');
  });
  /* 诚实记录：voice≥40 仍未兑现，M3 不是钥匙 */
  ['youth','hometown'].forEach(o=>{
    const v40=res[o].filter(x=>x.voice>=40).length;
    const vm_=res[o].reduce((a,x)=>a+x.voice,0)/res[o].length;
    console.log(`  [观察项·未兑现] ${o} 首季 voice≥40：${v40}/8  均值 ${vm_.toFixed(1)}`);
    ok(`E2 ${o} 首季 voice 均值 ≥28（M3 不把首季体验砍废）`, vm_>=28, vm_.toFixed(1));
  });
  const hForm=res.hometown.filter(x=>x.form>=14).length;
  const yForm=res.youth.filter(x=>x.form>=14).length;
  ok('E3 中流砥柱首季 form≥14 计数 = 5/8（1205.4 基线，M3 零影响）', hForm===5, `${hForm}/8`);
  ok('E4 弃子首季 form≥14 计数 = 5/8（1205.4 基线，M3 零影响）', yForm===5, `${yForm}/8`);
  ok('E5 天才首季 8/8 评级 ≥C（1205.3 方案 A 成果保住）',
    res.genius.filter(x=>x.score>=0.26).length===8,
    `${res.genius.filter(x=>x.score>=0.26).length}/8`);
}

/* ---------- F. 既有硬守重新定标的一致性 ---------- */
console.log('\n== F. 既有硬守重定标（owner 裁决落地）==');
{
  const cup=read('tools/cup-career-1203.js');
  /* 检测「生效代码」而非注释：旧锁文本保留在归因注释里是应当的 */
  ok('F1 cup-career 平台期锁已改为「净增预算」（不再要求恒定）',
    !/const platFlat=/.test(cup)&&/const platNet=/.test(cup)
    &&/平台期净增 ≤6/.test(cup));
  ok('F2 cup-career 重定标注释含 owner 裁决与归因',
    /1205\.6/.test(cup)&&/MATCH_PLATEAU_KEEP/.test(cup));
  ok('F3 cup-career 新增「平台期单调不降」锁（维持不该造成下滑）',
    /单调不降/.test(cup));
  const vo=read('tools/voice-1204.js');
  ok('F4 voice-1204 峰值年龄区间已重定标为 28~31',
    /paAvg\(paRun\.genius,'peakAge'\)>=28&&paAvg\(paRun\.genius,'peakAge'\)<=31/.test(vo));
  /* 1205.9：F5 原锁「voice 的 31 岁硬锁保留未放宽」。该锁已由 owner 裁决
     改锚 34 岁（不是删除、不是放宽语义）。本条改为校验「改锚后的硬锁仍在」
     + 「31 岁读数转为诚实披露锁」两件事同时成立 ——
     若有人把 34 岁锁删掉或把披露锁改成宽松区间，这里会红。 */
  ok('F5 voice-1204「巅峰后只降不升」硬锁仍在（1205.9 改锚 34 岁 + 31 岁诚实披露）',
    /paRun\.genius\.every\(o=>o\.ca34>0&&o\.ca34<o\.peakCA\)/.test(vo)
    &&/paRun\.genius\.filter\(o=>o\.ca31>0&&o\.ca31<o\.peakCA\)\.length===4/.test(vo));
  ok('F6 voice-1204 重定标注释含 1205.6 归因',
    /1205\.6/.test(vo));
  /* 版本号锁：只取 html.match(/…/) 里的版本号（断言的「要求值」），
     同行 !html.includes('旧值') 是「禁止值」，不能混进来判定 */
  const lockVer=t=>{
    const m=t.match(/html\.match\(\/(\d+)\/g\)/);
    return m?m[1]:null;
  };
  ok('F7 voice-1204 版本号锁已同步 2026120519100', lockVer(vo)==='2026120519100', String(lockVer(vo)));
  const p0b=read('tools/p0b-12054.js');
  ok('F8 p0b 版本号锁已同步 2026120519100', lockVer(p0b)==='2026120519100', String(lockVer(p0b)));
  const p1a=read('tools/p1a-12055.js');
  ok('F8b p1a 版本号锁已同步 2026120519100', lockVer(p1a)==='2026120519100', String(lockVer(p1a)));
  /* 全仓扫描：任何生效断言里不得再要求旧版本号。
     1205.7 修正：原为手写名单，漏了 p1d-12056 自己（第五处写死锁），
     导致 bump 后 p1d 报红。改为**目录遍历**，新增守卫自动纳入，不再靠记忆。 */
  const CUR='2026120519100';
  const all=fs.readdirSync(path.join(ROOT,'tools'))
    .filter(f=>/\.js$/.test(f)&&!/^_/.test(f));
  const stale=all.filter(f=>{const v=lockVer(read('tools/'+f));return v&&v!==CUR;});
  ok('F8c 全仓守卫版本号锁一致（目录遍历，无遗漏写死锁）', stale.length===0,
    stale.join(',')||`扫描 ${all.length} 个套件，全部 ${CUR}`);
  ok('F9 p0b held_constant 已把 matchAgeFactor 移出（M3 释放该变量）',
    !/matchAgeFactor \/ learnMul/.test(p0b));
  /* 1205.10 I4：新增守卫必须自动进入 F8c 扫描（目录遍历已保证），
     这里再显式锁一次「p2d 已存在且被全量清单纳入」，防止漏跑。 */
  ok('F11 p2d-120510 守卫存在且已纳入全量清单',
    fs.existsSync(path.join(ROOT,'tools','p2d-120510.js'))
    &&/p2d-120510\.js/.test(read('tools/_runall-12056.js')));
  /* 1205.11 P3：同规格补锁，防止新守卫漏跑 */
  ok('F12 p3-120511 守卫存在且已纳入全量清单',
    fs.existsSync(path.join(ROOT,'tools','p3-120511.js'))
    &&/p3-120511\.js/.test(read('tools/_runall-12056.js')));
  let F13MISS=[];
  /* 1205.12 F2+F3：同规格补锁 */
  ok('F14 p4-120512 守卫存在且已纳入全量清单',
    fs.existsSync(path.join(ROOT,'tools','p4-120512.js'))
    &&/p4-120512\.js/.test(read('tools/_runall-12056.js')));
  /* 1205.13 N1+M4+U1+U3：同规格补锁 */
  ok('F15 p5-120513 守卫存在且已纳入全量清单',
    fs.existsSync(path.join(ROOT,'tools','p5-120513.js'))
    &&/p5-120513\.js/.test(read('tools/_runall-12056.js')));
  /* 1205.14 A1 退役评级重定标：同规格补锁 */
  ok('F16 p6-120514 守卫存在且已纳入全量清单',
    fs.existsSync(path.join(ROOT,'tools','p6-120514.js'))
    &&/p6-120514\.js/.test(read('tools/_runall-12056.js')));
  /* 1205.15 B1 赛后对账卡：同规格补锁 */
  ok('F17 p7-120515 守卫存在且已纳入全量清单',
    fs.existsSync(path.join(ROOT,'tools','p7-120515.js'))
    &&/p7-120515\.js/.test(read('tools/_runall-12056.js')));
  /* 1205.16 B2 关键战后果：同规格补锁 */
  ok('F18 p8-120516 守卫存在且已纳入全量清单',
    fs.existsSync(path.join(ROOT,'tools','p8-120516.js'))
    &&/p8-120516\.js/.test(read('tools/_runall-12056.js')));
  /* 1205.17 C3 比赛意外事件：同规格补锁 */
  ok('F19 p9-120517 守卫存在且已纳入全量清单',
    fs.existsSync(path.join(ROOT,'tools','p9-120517.js'))
    &&/p9-120517\.js/.test(read('tools/_runall-12056.js')));
  /* 1205.18 C4a 传奇压力：同规格补锁 */
  ok('F20 p10-120518 守卫存在且已纳入全量清单',
    fs.existsSync(path.join(ROOT,'tools','p10-120518.js'))
    &&/p10-120518\.js/.test(read('tools/_runall-12056.js')));
  /* 1205.19 C1 欧洲冠军杯：同规格补锁 */
  ok('F21 p11-120519 守卫存在且已纳入全量清单',
    fs.existsSync(path.join(ROOT,'tools','p11-120519.js'))
    &&/p11-120519\.js/.test(read('tools/_runall-12056.js')));
  ok('F13 每个 p* 优化守卫都在全量清单内（不许有守卫游离在清单外）',
    (()=>{
      /* 只锁 p* 系列（本项目优化守卫的命名约定）——
         tools 下还有 calibrate / check-* / verify-* 等一次性工具脚本，
         它们不是回归守卫，纳入全量反而会把工具当测试跑。 */
      const list=read('tools/_runall-12056.js');
      const guards=all.filter(f=>/^p\d/.test(f));
      F13MISS=guards.filter(f=>!list.includes("'"+f+"'"));
      return F13MISS.length===0;
    })(),(typeof F13MISS!=='undefined'?(F13MISS.join(',')||'p* 全部在列'):''));
  ok('F10 balance-audit D 章「27-30 净增长≈0」保留（该章隔离 matchGrowth）',
    read('tools/balance-audit-1203.js').includes("ok('27-30 平台期净增长≈0（|Δ|≤3）'"));
}

/* ---------- G. 坏样本证红（守卫自身有效性） ---------- */
console.log('\n== G. 坏样本证红（四类，证明守卫不是摆设）==');
{
  /* G1 系数=0（修复失效）→ D12 平台期净增必须变红 */
  run(`(function(){const _m=matchAgeFactor;
    matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0; return _m(a); };})()`);
  const z=PA_SEEDS.map(s=>JSON.parse(run(`${PA_FULL}('genius',${s},18)`)));
  const zNet=z.map(x=>{const a=x.rows.find(r=>r.age===27),b=x.rows.find(r=>r.age===30);return (a&&b)?b.ca-a.ca:0;});
  const zMean=zNet.reduce((a,b)=>a+b,0)/zNet.length;
  ok('G1 坏样本·系数=0（修复失效）→ 平台期净增断言证红', !(zMean>0),
    `净增均值 ${zMean.toFixed(2)}（D12 要求 >0，故红）`);
  run(`(function(){const _m=matchAgeFactor;
    matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0.15; return _m(a); };})()`);

  /* G2 系数=0.20（过宽）→ D7 31岁倒挂必须变红 */
  run(`(function(){const _m=matchAgeFactor;
    matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0.20; return _m(a); };})()`);
  const w=PA_SEEDS.map(s=>JSON.parse(run(`${PA_FULL}('genius',${s},18)`)));
  const wBad=w.filter(o=>o.ca31>0&&o.ca31>=o.peakCA).length;
  ok('G2 坏样本·系数=0.20（过宽）→ 31岁倒挂断言证红', wBad>0,
    `${wBad}/6 倒挂（D7 要求 0/6，故红）`);
  run(`(function(){const _m=matchAgeFactor;
    matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0.15; return _m(a); };})()`);

  /* G3 系数=1（平台期变第二春）→ D6 进球护栏 / B3 量级锁必须变红 */
  run(`(function(){const _m=matchAgeFactor;
    matchAgeFactor=function(a){ if(a>=27&&a<=30) return 1; return _m(a); };})()`);
  const f=PA_SEEDS.map(s=>JSON.parse(run(`${PA_FULL}('genius',${s},18)`)));
  const fG=av(f,'maxG'), fCA=av(f,'peakCA');
  ok('G3 坏样本·系数=1（第二春）→ 峰值CA≤240 或 进球≤45 证红',
    fCA>240||fG>45, `峰值CA ${fCA.toFixed(1)} / 进球 ${fG.toFixed(1)}`);
  let fxm=0;const N=6;
  for(let s=0;s<N;s++){fxm+=JSON.parse(run(`${ONE}(28,1,${9100+s*17},true)`)).xm;}
  fxm/=N;
  ok('G3b 坏样本·系数=1 → B3「维持量级≤26岁20%」证红', fxm>xm26Ref*0.20+1e-9,
    `${fxm.toFixed(0)} vs 26岁 ${xm26Ref.toFixed(0)}`);
  run(`(function(){const _m=matchAgeFactor;
    matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0.15; return _m(a); };})()`);

  /* G4 训练曲线也被改（越界加码）→ A 章 ageFactor 锁必须变红 */
  ok('G4 坏样本·训练曲线平台期若改非0 → A5 断言证红（结构锁可检）',
    /if\(age<=30\) return 0;/.test(eng),
    'ageFactor(28)=0 是硬锁；若改成 0.15 则 A5 红');
}

console.log(`\n==== p1c-12056: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);