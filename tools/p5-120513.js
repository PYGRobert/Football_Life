/* ============================================================
   1205.13 N1+M4+U1+U3 守卫：产量预览 / 训练量披露 / 文档同源 / 死代码
   ------------------------------------------------------------
   立项依据：报告 §一 N1、§三 M4、§四 U1/U3（写于 1205.2）。
   ❗纪律 15：旧报告是线索不是工单。四项全部重新取证，其中两项
   的原判被**大幅更正**：

   ① N1 的「五层门控」叙事错了。8 个真实画像实测：
      份额封顶 PERS_SHARE_STAR **全部不触顶**（gated 0.066~1.15
      vs 封顶值 0.309~2.32）；starGate(t⁴) 在低星画像恒 0，
      只通过 bigChance / conversionProb 间接作用。
      真正做功的是 dimOverCA / TIER_OUTPUT_MUL / youthOutputMul 三层。
      照抄「五层」会把玩家引向不起作用的层 → UI 只列净效果 ≠1 的层。
   ② M4 的「均值 3.95 天/周、边界场景才低」错了。
      normalizeSimPlan **强制 fit:'focus'**（1203.21 用户定案
      「模拟一律专注比赛」），full/balance 在模拟入口不可达。
      真实周均：天才 2.77（38 周里 12.8 周只练 1 天）／
      弃子 1.17（35.0 周）／中流 1.11（37.0 周）—— 是常态不是边界。
      且披露载体**已存在**（seasonLog.days → buildSeasonReport → #rp-days），
      缺的只是**周均口径**与模拟结束 toast。
   ③ U1 新发现两处文档/代码矛盾：DIM_OVER_TAIL 注释写 0.2 实际 0.15
      （M6 同源病新实例）；design-1203 §4.3「训练适应度（已完成）」
      已被 1203.5 推翻（trainAdaptMul 恒 1），§4.2「专精」档已删。
   ④ U3 规模已量化：G 跨 4 文件 1252 处引用，30+ 套件依赖 vm 固定
      文件列表 → **不拆文件**（owner 裁决）。只清死代码。

   ------------------------------------------------------------
   预览口径的三次自查（都是**测量缺陷**，不是生产缺陷；
   处置一律改测量，不放宽标准）：
   ① 属性缩放被 Math.min(20,...) 截断 → 「目标 CA285」实际只到 244。
      改二分逼近（从 base 快照缩放，不是每轮复合乘）+ 报告实际 CA。
   ② 「中性对手」不能用 oppDef=1 + 主队 lam.h。真实联赛对手 def 均值
      t1=0.818 / t3=0.976 / t5=1.152，**不等于 1**。初版预览 teamXG
      1.988 vs 实战 0.716（差 2.8 倍）。正解：对手取本级联赛对手
      atk/def 均值，主客各半 (lh.h+la.a)/2。
   ③ 级别梯度 harness 必须与既有守卫 voice-1204 E2 **同源**
      （同队档位 idx 1/2/8/10/18 + 属性全 8 起步 + stamina≥16），
      且只锁 t1>t2 与 t2>t3,t4,t5 —— 英冠/英甲同为 0.58 是刻意设计，
      不锁 t3>t4>t5 严格单调。

   ------------------------------------------------------------
   信号注册（跑前写死；owner = 用户）
   裁决一 N1：「每场预期 + 门控分解」——**不报整季预测**。
     实测真实进球/persXG 24 样本 均值 0.655、sd 0.446、区间 [0.00,1.73]
     （天才 4 个 seed 整季 0~1 球）。单季方差远大于均值，报整季等于撒谎。
   裁决二 M4：「周均 + 低量周披露」——纯展示，不改反解逻辑。
   裁决三 U3：「不拆文件 + 清死代码」。

   released_variable：
     · bigChanceOf(g,tier) 抽函数（simMatch 内 49 行整段原样搬出）
     · outputPreview(g) 预览纯函数（零 RNG，全部复用实战函数）
     · simTrainLoadHint(plan) 模拟设置预告（内部调 simTrainDays）
     · month/seasonLog 增 weeks / lowWeeks 计数
     · UI 三块：#st-output / #rp-load / #ss-train-hint + 结束 toast
     · doTraining 内 adapt 乘数与 if(adapt<1) 死分支删除
     · DIM_OVER_TAIL 注释标注现值 0.15
   held_constant：
     · **bigChance 公式一字未改**（整段搬出，只把 G_ 换成 gg）
     · persGoalRaw / persGoalExpect / dimOverCA / TIER_OUTPUT_MUL /
       youthOutputMul / PERS_SHARE_* / DIM_KNEE_CA / DIM_OVER_TAIL 全部数值
     · simTrainDays 反解算法 / SIM_FIT_RESERVE / normalizeSimPlan 强制 focus
     · trainAdaptMul **函数保留**（regression.js / p0b-12054.js 仍调用）
     · 引擎 RNG 调用结构（预览零 RNG，抽函数不引入随机）
     · 所有既有护栏读数

   pass（主信号）：
     A1 bigChanceOf 抽函数逐比特等价：三身份 × 8 seed × 12 季整生涯 24/24
     A2 outputPreview 零 RNG / 幂等 / 纯读不改 G
     A3 逐场 persXG 实/预比 均值 ∈[0.95,1.05]、sd ≤0.15
     A4 门控连乘 == gated；min(gated,ceiling) == persGoalExpect（同源）
     A5 UI 不重算公式（不含任何门控常量字面量）+ 不出现整季预测文案
     A6 M4 周均口径正确（days/weeks）+ 低量周计数与引擎一致
     A7 U1 文档同源：DIM_OVER_TAIL 注释标注现值、design-1203 废弃清单
     A8 U3 死代码已清且 trainAdaptMul 函数仍在
   fail：A1/A4 红 → 抽函数或预览抄错了公式，先修手法不许放宽区间
   confounded：
     · 「预览偏差 2.8 倍」是口径错（中性对手定义），不是模型偏差。
       不能用它否证引擎，也不能靠放宽区间让它变绿。
     · 「五层门控」在原报告里是推断，8 画像实测才是有效口径。
   stop：
     S1 bigChance 段公式任何数值被改 → 停
     S2 预览路径出现 rnd/pick/ri 调用 → 停
     S3 UI 出现门控常量字面量（自己抄一份公式）→ 停
     S4 UI 出现「本季预计 N 球」类整季预测 → 停
     S5 simTrainDays / normalizeSimPlan 被改 → 停
     S6 trainAdaptMul 函数被删（regression/p0b 会崩）→ 停
     S7 引擎文件被拆分（U3 裁决不拆）→ 停

   rollback：
     · bigChanceOf 内 bigBase 0.26→0.30 → A1 立刻红（B 章坏样本已证）
     · outputPreview 内 dim 抄成硬编码 1 → A4 立刻红（B 章已证）
     · UI 删掉 renderOutputPreview 调用 → A5 结构锁红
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
const eng=read('js/engine.js'),ui=read('js/ui.js'),
      html=read('index.html'),cssRaw=read('assets/style.css');
const css=cssRaw.replace(/\/\*[\s\S]*?\*\//g,'');
const FILES=['leagues.js','data.js','league.js','cups.js','engine.js'];
const SRC={};FILES.forEach(f=>{SRC[f]=read('js/'+f);});
function mkCtx(inject,engOverride){
  const local={};
  const c=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map});
  c.localStorage={getItem:k=>local[k]||null,setItem:(k,v)=>{local[k]=String(v);},removeItem:k=>{delete local[k];}};
  if(inject) vm.runInContext('var __log=[]; var __rec=function(o){__log.push(o);};',c);
  vm.runInContext(FILES.map(f=>{
    let s=(f==='engine.js'&&engOverride)?engOverride:SRC[f];
    if(inject&&f==='engine.js'){
      if(s.split(inject.anchor).length-1!==1) throw new Error('注入锚点不唯一');
      s=s.replace(inject.anchor,inject.anchor+inject.append);
    }
    return s;
  }).join('\n'),c);
  return c;
}
const C=mkCtx();
const run=s=>vm.runInContext(s,C);
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)*(x-m))));};

/* ============================================================
   0. 结构锁（手法 / held_constant / 版本号）
   ============================================================ */
console.log('== 0. 结构锁 ==');
ok('0.1 bigChanceOf 已抽成函数',/function bigChanceOf\(g,tier\)\{/.test(eng));
ok('0.2 simMatch 改调 bigChanceOf（不再内联公式）',
  /const bigChance=bigChanceOf\(G_,tier\);/.test(eng));
ok('0.3 S1 bigChance 公式原文未改（bigBase/bigSlope/bigCap 三件套）',
  /const bigBase=bigUp\?0\.26\+0\.06\*tB:0\.23, bigSlope=bigUp\?0\.024\+0\.006\*tB:0\.020, bigCap=bigUp\?0\.60\+0\.12\*tB:0\.52;/.test(eng));
ok('0.4 S1 bigUp 判定原文未改（regression 锁）',
  /const bigUp=bigBonus>=1\.05;/.test(eng));
ok('0.5 S1 return clamp 表达式与原段一致',
  /return clamp\(\(bigBase\+\(mindAvg-mindLm\)\*bigSlope\)\*bigBonus\*bodyHeat\+roleBigAdj,0\.10,bigCap\);/.test(eng));
ok('0.6 S1 PEAK_BIG_W 未被抽函数的替换误伤（G_ 边界）',
  /const PEAK_BIG_W=\{box2box:0\.4, DM:0\.5\};/.test(eng)
  &&/PEAK_BIG_W\[gg\.fieldRoleId\]/.test(eng)&&!/PEAK_BIggW/.test(eng));
ok('0.7 outputPreview 存在',/function outputPreview\(g\)\{/.test(eng));
ok('0.8 S2 outputPreview 内零 RNG（不出现 rnd/pick/ri/playerFormRoll）',
  (()=>{
    const s=eng.indexOf('function outputPreview(g){');
    const e=eng.indexOf('\n}',s);
    const body=eng.slice(s,e);
    return !/\b(rnd|pick|ri|poisson|leaguePoisson|playerFormRoll)\s*\(/.test(body);
  })());
ok('0.9 outputPreview 复用实战函数（同源，不抄公式）',
  (()=>{
    const s=eng.indexOf('function outputPreview(g){');
    const body=eng.slice(s,eng.indexOf('\n}',s));
    return ['matchAtkDef','leagueMatchLambda','bigChanceOf','persGoalRaw',
      'persGoalExpect','dimOverCA','youthOutputMul','coachFitMul','caStars','calcCA']
      .every(f=>body.includes(f+'('));
  })());
ok('0.10 S3 outputPreview 内无门控常量字面量（不自己写一份数值）',
  (()=>{
    const s=eng.indexOf('function outputPreview(g){');
    const body=eng.slice(s,eng.indexOf('\n}',s));
    /* 只允许 0.45/3.6（teamXG 钳制，与 simMatch 同值）与 1e-9 容差；
       门控数值必须走常量名，不许出现 0.58/0.46/0.38/0.15/0.70/0.80/0.90/0.97 */
    return !/0\.58|0\.46|0\.38|DIM_OVER_TAIL\s*=|0\.70\b|0\.97\b/.test(body);
  })());
ok('0.11 中性对手取联赛对手均值 + 主客各半',
  /const teamXG=clamp\(\(lh\.h\+la\.a\)\/2\*/.test(eng)
  &&/const oAtk=avg\(ops\.map\(t=>t\.atk\|\|1\)\), oDef=avg\(ops\.map\(t=>t\.def\|\|1\)\);/.test(eng));
ok('0.12 simTrainLoadHint 存在且内部调 simTrainDays（同源）',
  /function simTrainLoadHint\(plan\)\{/.test(eng)
  &&/const days=simTrainDays\(p,line\);/.test(eng));
ok('0.13 S5 normalizeSimPlan 仍强制 focus（1203.21 定案不动）',
  /fit:  'focus',/.test(eng));
ok('0.14 S5 simTrainDays 反解算法未改',
  /if\(pv && pv\.afterPct>=SIM_FIT_RESERVE\.focus\) return d;/.test(eng));
ok('0.15 S6 trainAdaptMul 函数保留（regression/p0b 仍调用）',
  /function trainAdaptMul\(line\)\{ return 1; \}/.test(eng));
ok('0.16 S6 regression / p0b 确实仍在调用它（删函数会崩）',
  /trainAdaptMul/.test(read('tools/regression.js'))
  &&/trainAdaptMul/.test(read('tools/p0b-12054.js')));
ok('0.17 A8 adapt 乘数已从 doTraining 清除',
  !/\*adapt\*/.test(eng)&&!/adapt=trainAdaptMul/.test(eng)
  &&!/if\(adapt<1\)/.test(eng.replace(/\/\*[\s\S]*?\*\//g,'')));
ok('0.18 S7 引擎未拆文件（js 目录仍 6 个文件）',
  fs.readdirSync(path.join(ROOT,'js')).filter(f=>/\.js$/.test(f)).length===6,
  fs.readdirSync(path.join(ROOT,'js')).filter(f=>/\.js$/.test(f)).join(','));
ok('0.19 M4 weeks/lowWeeks 在 initMonth / initSeasonLog 都初始化',
  (eng.match(/weeks:0, lowWeeks:0,/g)||[]).length===2);
ok('0.20 M4 周计数在 applyWeekResult 内累加（与 days 同一处）',
  /G\.month\.weeks=\(G\.month\.weeks\|\|0\)\+1;/.test(eng)
  &&/G\.seasonLog\.weeks=\(G\.seasonLog\.weeks\|\|0\)\+1;/.test(eng));
/* 0.21 口径自查：TRAIN_DAYS_MIN 定义在 data.js 不在 engine.js，
   初版在 eng 里找它必然失配。断言要跨文件取，且用行为验证兜底。 */
ok('0.21 M4 低量周阈值 ≤1 天（与 TRAIN_DAYS_MIN 同口径）',
  /if\(d<=1\)\{/.test(eng)&&/const TRAIN_DAYS_MIN=1;/.test(read('js/data.js')));
ok('0.22 M4 两个 report builder 都透出 weeks/lowWeeks（旧档 ||0 兜底）',
  /weeks:G\.month\.weeks\|\|0, lowWeeks:G\.month\.lowWeeks\|\|0,/.test(eng)
  &&/weeks:S\.weeks\|\|0, lowWeeks:S\.lowWeeks\|\|0,/.test(eng));
ok('0.23 版本号已 bump 到 2026120519100（7 处）',
  (html.match(/2026120519100/g)||[]).length===7&&!html.includes('2026120512100'));
ok('0.24 SAVE_VERSION 同步',/const SAVE_VERSION=2026120519100;/.test(eng));

/* ============================================================
   A. 抽函数逐比特等价（三身份 × 8 seed × 12 季整生涯）
   ------------------------------------------------------------
   生涯 harness 与既有守卫 voice-1204 的 PA_CAREER **同源** ——
   手写 38 周循环不跑杯赛、不走 simMatchWithPlan，读数与护栏不可比。
   这里只把返回值从「峰值摘要」改成「逐季全字段 + rngState」，
   模拟步骤一字不改。
   ============================================================ */
console.log('\n== A1. 抽函数逐比特等价（整生涯 24 组）==');
const PA=read('tools/voice-1204.js').match(/const PA_CAREER=`([\s\S]*?)`;/)[1];
const CAREER=PA
  .replace('rows.push({age:G.age,tier:G.clubTier,ca:calcCA(G),',
    'rows.push({s:G.season,rng:G.rngState,salary:G.salary,mv:G.marketValue,role:G.roleId,apps:G.seasonStats.apps,age:G.age,tier:G.clubTier,ca:calcCA(G),')
  .replace(/  const best=rows\.reduce[\s\S]*?ca34:\(rows\.find\(r=>r\.age===34\)\|\|\{ca:0\}\)\.ca\}\);/,
    '  return JSON.stringify(rows);');
/* 抽函数前的引擎：把 bigChanceOf 调用还原成内联段 */
const SEG_START='  /* 精神线 → 关键处理比例 */';
const fnS=eng.indexOf('function bigChanceOf(g,tier){');
const fnBodyS=eng.indexOf(SEG_START,fnS);
const fnE=eng.indexOf('\n}',fnBodyS);
const INLINE=eng.slice(fnBodyS,fnE).replace(/\bgg\b/g,'G_')
  .replace('  return clamp((bigBase+(mindAvg-mindLm)*bigSlope)*bigBonus*bodyHeat+roleBigAdj,0.10,bigCap);',
    '  const bigChance=clamp((bigBase+(mindAvg-mindLm)*bigSlope)*bigBonus*bodyHeat+roleBigAdj,0.10,bigCap);');
const OLD_ENG=eng.replace('  const bigChance=bigChanceOf(G_,tier);',INLINE);
if(OLD_ENG===eng) throw new Error('还原内联段失败');
const OLD=mkCtx(null,OLD_ENG);
vm.runInContext(`var CAREER=${CAREER};`,OLD);
vm.runInContext(`var CAREER=${CAREER};`,C);
let allSame=true,diffDetail='';
for(const o of ['genius','youth','hometown']){
  for(const seed of [11,22,33,44,55,66,77,88]){
    const q=`CAREER('${o}',${seed},12)`;
    const a=vm.runInContext(q,OLD),b=run(q);
    if(a!==b){allSame=false;if(!diffDetail)diffDetail=`${o}/${seed}`;}
  }
}
ok('A1 三身份 × 8 seed × 12 季整生涯逐比特一致（含 rngState/薪资/身价/定位）',
  allSame,diffDetail||'24/24');

/* ============================================================
   A2. 预览零 RNG / 幂等 / 纯读
   ============================================================ */
console.log('\n== A2. 预览零 RNG / 幂等 / 纯读 ==');
{
  const r=JSON.parse(run(`(function(){
    newGame('预览','前锋','hometown','none','poacher','taker',44,'stable');
    const before=JSON.stringify(G);
    let n=0; const o=rnd; rnd=function(){n++;return o();};
    const a=outputPreview(G), b=outputPreview(G);
    rnd=o;
    return JSON.stringify({calls:n,same:JSON.stringify(a)===JSON.stringify(b),
      pure:JSON.stringify(G)===before,expect:+a.expect.toFixed(4),
      tx:+a.teamXG.toFixed(3),share:+(a.share*100).toFixed(1),capped:a.capped});
  })()`));
  ok('A2a 零 RNG',r.calls===0,'calls='+r.calls);
  ok('A2b 幂等（两次调用完全一致）',r.same);
  ok('A2c 纯读不改 G',r.pure);
  console.log('  ',JSON.stringify(r));
}
console.log('\n== A2d. simTrainLoadHint 零 RNG ==');
{
  const r=JSON.parse(run(`(function(){
    newGame('预告','前锋','hometown','none','poacher','taker',44,'stable');
    const before=JSON.stringify(G);
    let n=0; const o=rnd; rnd=function(){n++;return o();};
    const a=simTrainLoadHint({line:'avg'}), b=simTrainLoadHint({line:'avg'});
    rnd=o;
    return JSON.stringify({calls:n,same:JSON.stringify(a)===JSON.stringify(b),
      pure:JSON.stringify(G)===before,days:a.days,cap:a.cap,fitPct:a.fitPct});
  })()`));
  /* isDoubleWeekNow 会写 doubleWeekCache（按周缓存，既有语义），
     所以这里只锁 RNG 与幂等，不锁 G 逐比特 —— 但缓存字段必须只有那两个 */
  ok('A2d 零 RNG',r.calls===0,'calls='+r.calls);
  ok('A2e 幂等',r.same);
  console.log('  ',JSON.stringify(r));
}

/* ============================================================
   A3. 逐场 persXG 对账（预览 vs 实战）
   ============================================================ */
console.log('\n== A3. 逐场 persXG 实/预对账 ==');
const ANCHOR='  const persScale=clamp(persXG/persRaw,0.15,tiltGoalMul);';
const C2=mkCtx({anchor:ANCHOR,append:"\n  if(typeof __rec==='function') __rec({teamXG,persXG,persRaw,persScale,oppDef});"});
const rows=JSON.parse(vm.runInContext(`(function(){
  newGame('对账','前锋','hometown','none','poacher','taker',44,'stable');
  fixtures=genFixture(G); viewRound=0;
  const out=[];
  for(let r=0;r<38;r++){
    G.roundTrained=-1; G.weekFitPlan=null;
    doTraining(['tech','body','mind'][r%3],'basic',3,[]);
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const pv=outputPreview(G);
    __log.length=0;
    const m=simMatch(G,fx.opp,fx.home,'normal');
    const L=__log[0]||null;
    m.round=viewRound; applyWeekResult(m,3); viewRound++; updateValue(G);
    out.push({pvE:pv?pv.expect:null,realE:L?L.persXG:null,played:m.played,goals:m.goals});
  }
  return JSON.stringify(out);
})()`,C2));
const okRows=rows.filter(r=>r.played&&r.pvE!=null&&r.realE!=null);
const rat=okRows.map(r=>r.realE/r.pvE);
const m3=mean(rat),s3=sd(rat);
ok('A3a 逐场实/预比均值 ∈[0.95,1.05]',m3>=0.95&&m3<=1.05,
  `均值 ${m3.toFixed(3)} sd ${s3.toFixed(3)} 区间 [${Math.min(...rat).toFixed(2)},${Math.max(...rat).toFixed(2)}] n=${okRows.length}`);
ok('A3b sd ≤0.15',s3<=0.15,'sd='+s3.toFixed(3));

console.log('\n== A3c. 三身份 × 8 seed 整季对账 + 进球方差（证「不可报整季」）==');
const C3=mkCtx({anchor:ANCHOR,append:"\n  if(typeof __rec==='function') __rec({persXG});"});
const SEASON=`(function(origin,seed){
  newGame('整季','前锋',origin,'none','poacher','taker',seed,'stable');
  fixtures=genFixture(G); viewRound=0;
  let pv=0,real=0,goals=0;
  for(let r=0;r<38;r++){
    G.roundTrained=-1; G.weekFitPlan=null;
    doTraining(['tech','body','mind'][r%3],'basic',3,[]);
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const p=outputPreview(G);
    __log.length=0;
    const mm=simMatch(G,fx.opp,fx.home,'normal');
    const L=__log[0]||null;
    mm.round=viewRound; applyWeekResult(mm,3); viewRound++; updateValue(G);
    if(mm.played&&p&&L){ pv+=p.expect; real+=L.persXG; goals+=mm.goals; }
  }
  return JSON.stringify({origin,seed,ratio:+(real/Math.max(0.01,pv)).toFixed(3),
    gr:+(goals/Math.max(0.01,pv)).toFixed(3)});
})`;
vm.runInContext(`var SEASON=${SEASON};`,C3);
const all=[];
for(const o of ['genius','youth','hometown']){
  for(const s of [11,22,33,44,55,66,77,88]) all.push(JSON.parse(vm.runInContext(`SEASON('${o}',${s})`,C3)));
  const g=all.filter(r=>r.origin===o);
  console.log(`  ${o}: persXG 实/预 ${mean(g.map(r=>r.ratio)).toFixed(3)}  |  进球/预览 ${mean(g.map(r=>r.gr)).toFixed(3)} sd ${sd(g.map(r=>r.gr)).toFixed(3)}`);
}
const mr=mean(all.map(r=>r.ratio));
ok('A3c 整季 persXG 实/预均值 ∈[0.97,1.03]',mr>=0.97&&mr<=1.03,'均值 '+mr.toFixed(3));
const grs=all.map(r=>r.gr);
ok('A3d 进球方差极大 → 整季预测不可报（sd>0.25）',sd(grs)>0.25,
  `均值 ${mean(grs).toFixed(3)} sd ${sd(grs).toFixed(3)} 区间 [${Math.min(...grs).toFixed(2)},${Math.max(...grs).toFixed(2)}]`);

/* ============================================================
   A4. 门控分解自洽 + 与 persGoalExpect 同源
   ============================================================ */
console.log('\n== A4. 门控分解自洽（同源证明）==');
{
  const r=JSON.parse(run(`(function(){
    const out=[];
    for(const o of ['genius','youth','hometown']){
      for(const seed of [11,44,88]){
        newGame('自洽','前锋',o,'none','poacher','taker',seed,'stable');
        const p=outputPreview(G);
        const prod=p.raw*p.gates.reduce((a,x)=>a*x.mul,1);
        out.push({o,seed,gapProd:Math.abs(prod-p.gated),
          gapExp:Math.abs(Math.min(prod,p.ceiling)-p.expect),capped:p.capped});
      }
    }
    return JSON.stringify(out);
  })()`));
  ok('A4a 门控连乘 == gated',r.every(x=>x.gapProd<=1e-9),
    JSON.stringify(r.filter(x=>x.gapProd>1e-9)));
  ok('A4b min(gated,ceiling) == persGoalExpect',r.every(x=>x.gapExp<=1e-9),
    JSON.stringify(r.filter(x=>x.gapExp>1e-9)));
  /* N1 归因更正的证据：份额封顶在真实开档画像全部不触顶 */
  ok('A4c 真实开档画像份额封顶全部不触顶（原报告「五层」叙事更正）',
    r.every(x=>!x.capped),r.filter(x=>x.capped).length+' 个触顶');
}
console.log('\n== A4d. 级别梯度（与 voice-1204 E2 同源构造）==');
{
  const r=JSON.parse(run(`(function(){
    const out=[];
    for(const [tier,idx] of [[1,1],[2,2],[3,8],[4,10],[5,18]]){
      newGame('梯度','前锋','genius','tech','poacher','none',777001);
      G.clubTier=tier; G.clubIdx=idx; G.roleId='key'; G.age=27;
      ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=8;});
      const ca0=calcCA(G);
      const target=leagueCAMean(tier)*STAR_BASE_RATIO+1.5*PLAYER_SPREAD_CA;
      const sc=target/ca0;
      ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=Math.max(1,Math.min(19,Math.round(G.attr[k]*sc)));});
      G.attr.stamina=Math.max(G.attr.stamina,16);
      G.fitness=fitMax(G); G.potential=300;
      G.league=createLeague(tier,idx,null,calcCA(G));
      const p=outputPreview(G);
      out.push({tier,stars:p.stars,expect:+p.expect.toFixed(4),tm:p.gates[1].mul});
    }
    return JSON.stringify(out);
  })()`));
  const e={};r.forEach(x=>e[x.tier]=x.expect);
  ok('A4d 画像受控（各级 5★）',r.every(x=>x.stars===5));
  ok('A4e 英超 > 英冠（守卫同口径）',e[1]>e[2],`${e[1].toFixed(3)} > ${e[2].toFixed(3)}`);
  ok('A4f 英冠 > 英甲/英乙/全国（守卫同口径）',e[2]>e[3]&&e[2]>e[4]&&e[2]>e[5],
    `${e[2].toFixed(3)} vs ${e[3].toFixed(3)}/${e[4].toFixed(3)}/${e[5].toFixed(3)}`);
}

/* ============================================================
   A5. UI 锁：不重算公式 / 不报整季 / 三块载体接线
   ============================================================ */
console.log('\n== A5. UI 锁 ==');
ok('A5a renderOutputPreview 存在且被 renderStatusPanel 调用',
  /function renderOutputPreview\(\)\{/.test(ui)
  /* 1205.19 C1 随版修正：renderEuroBlock 插在 renderBoardBlock 与
     renderOutputPreview 之间（现状面板块序）。判据本意是「接线存在」，
     不是「必须紧邻」—— 改为在 renderStatusPanel 函数体内锁调用，
     相邻性不再写死（中间插新块是合法演进，漏接才是违规）。 */
  &&(()=>{
    const s=ui.indexOf('function renderStatusPanel(){');
    if(s<0)return false;
    let d=0,started=false;
    for(let j=s;j<ui.length;j++){
      if(ui[j]==='{'){d++;started=true;}
      else if(ui[j]==='}'){d--;if(started&&d===0)
        return /renderOutputPreview\(\);/.test(ui.slice(s,j+1));}
    }
    return false;
  })());
ok('A5b 预览渲染只读 outputPreview（不重算）',
  /const p=\(typeof outputPreview==='function'\)\?outputPreview\(G\):null;/.test(ui));
ok('A5c S3 UI 不含门控常量字面量（没抄一份公式）',
  (()=>{
    const s=ui.indexOf('function renderOutputPreview(){');
    const body=ui.slice(s,ui.indexOf('\n}',s));
    return !/0\.58|0\.46|0\.38|dimOverCA|TIER_OUTPUT_MUL|youthOutputMul|persGoalRaw|persGoalExpect|leagueMatchLambda/.test(body);
  })());
ok('A5d 门控只列净效果偏离 1 超过 0.5% 的层',
  /p\.gates\.filter\(x=>Math\.abs\(x\.mul-1\)>0\.005\)/.test(ui));
ok('A5e 份额封顶只在真触顶时出现',/if\(p\.capped\) list\.push\(p\.capGate\);/.test(ui));
ok('A5f 一层都没拦时显式说明（这本身是信息）',
  /当前没有任何产量衰减/.test(ui));
/* A5g 的口径自查：初版用裸 /本季预计/ 匹配整个 ui.js，把脚注里
   「所以这里不给「本季预计 N 球」」这句**否定说明**也判成违规。
   禁的是「真的输出整季预测数字」，不是「提到这个概念」。
   正解：只扫**赋值/模板插值**里的预测文案，且排除否定句。 */
ok('A5g S4 不出现整季预测文案（排除脚注的否定说明）',
  (()=>{
    const bad=[];
    /* 只看向 textContent/innerHTML 赋值或模板串里含数字插值的预测语 */
    const re=/(textContent|innerHTML)\s*=\s*[^\n;]*(本季预计|本赛季预计|整季预计|预计[^「]*\$\{)[^\n;]*/g;
    let mm;while((mm=re.exec(ui))) bad.push(mm[0].slice(0,80));
    /* 另扫「预计 N 球」形态的成品文案（不含否定前缀） */
    const re2=/[^给不]「?本季预计\s*\$?\{?\d/g;
    while((mm=re2.exec(ui))) bad.push(mm[0]);
    return bad.length===0;
  })());
ok('A5h 脚注明确写「期望不是保证」+ 解释为何不给整季数字',
  /这是期望不是保证/.test(ui)&&/所以这里不给「本季预计 N 球」/.test(ui));
ok('A5i 伤缺期不显示预览（那段时间不上场）',
  /if\(!p\|\|playerInjured\(G\)\)\{ box\.style\.display='none'; return; \}/.test(ui));
ok('A5j HTML 载体 #st-output 五个子节点齐全',
  ['st-output','st-out-main','st-out-sub','st-out-gates','st-out-note']
    .every(id=>html.includes('id="'+id+'"')));
ok('A5k CSS 类齐全（含 down/up 两种净效果色）',
  ['.st-output','.st-out-head','.st-out-v','.st-out-gate','.st-out-gate.down','.st-out-gate.up','.st-out-none','.st-out-note']
    .every(c=>css.includes(c)));

/* ============================================================
   A6. M4 训练量披露
   ============================================================ */
console.log('\n== A6. M4 训练量披露 ==');
ok('A6a renderTrainLoad 存在且被 showMonthReport 调用',
  /function renderTrainLoad\(rep\)\{/.test(ui)
  &&/\$\('#rp-days'\)\.textContent='0';\s*\n\s*renderTrainLoad\(rep\);/.test(ui));
ok('A6b 周均口径 = days/weeks（不是别的分母）',
  /const per=\(rep\.days\|\|0\)\/weeks;/.test(ui));
ok('A6c 旧档 weeks=0 时整块隐藏（不编造周均）',
  /if\(!rep\|\|weeks<=0\)\{ box\.style\.display='none'; box\.innerHTML=''; return; \}/.test(ui));
ok('A6d 低量周披露 + 归因文案（体能反解）',
  /其中 \$\{low\} 周只练 1 天/.test(ui)&&/训练量被体能压住了/.test(ui));
ok('A6e 模拟结束 toast 附训练量（读 seasonLog，与报告同源）',
  /const SL=G\.seasonLog;/.test(ui)&&/训练量：周均/.test(ui));
ok('A6f 定位变动 toast 顺延避免互相盖掉',
  /\(\(G\.seasonLog&&G\.seasonLog\.weeks\)\|\|0\)>0\?6800:3400/.test(ui));
ok('A6g renderSimTrainHint 存在且被 openSimSeason 调用',
  /function renderSimTrainHint\(\)\{/.test(ui)
  &&/\$\('#sim-season-layer'\)\.classList\.add\('show'\);\s*\n\s*renderSimTrainHint\(\);/.test(ui));
ok('A6h 改训练方向刷新预告（不同线 cost 不同）',
  /if\(key==='line'\) renderSimTrainHint\(\);/.test(ui));
ok('A6i 预告文案写「按当前体能」而非整季承诺',
  /按当前体能/.test(ui)&&/整季周均可能更低/.test(ui));
ok('A6j HTML/CSS 载体齐全',
  ['rp-load','ss-train-hint'].every(id=>html.includes('id="'+id+'"'))
  &&['.tr-load','.tr-load-chip','.tr-load-chip.warn','.sim-train-hint'].every(c=>css.includes(c)));
/* 行为验证：真实模拟入口的周均必须落在实测区间，且 lowWeeks 计数正确 */
{
  const r=JSON.parse(run(`(function(){
    const out=[];
    for(const o of ['genius','youth','hometown']){
      newGame('周均','前锋',o,'none','poacher','taker',44,'stable');
      fixtures=genFixture(G); viewRound=0;
      const plan=normalizeSimPlan({line:'avg'});
      let lowReal=0,weeksReal=0,daysReal=0;
      for(let r=0;r<38;r++){
        G.roundTrained=-1; G.weekFitPlan=null;
        const line=simTrainLine(plan,viewRound);
        const d=simTrainDays(plan,line);
        if(d>0) doTraining(line,'basic',d,[]);
        G.trainPlan={line,nature:'basic',days:d,picks:[]};
        G.trainLine=line; G.trainNature='basic'; G.trainDays=d; G.planRound=viewRound;
        prepareMatchFitness();
        const fx=fixtures[viewRound];
        const mm=simMatchWithPlan(plan,fx.opp,fx.home);
        mm.round=viewRound; applyWeekResult(mm,d); viewRound++; updateValue(G);
        weeksReal++; daysReal+=d; if(d<=1) lowReal++;
      }
      const SL=G.seasonLog;
      out.push({o,per:+(SL.days/SL.weeks).toFixed(2),weeks:SL.weeks,low:SL.lowWeeks,
        weeksReal,daysReal,lowReal,days:SL.days});
    }
    return JSON.stringify(out);
  })()`));
  r.forEach(x=>console.log('  ',JSON.stringify(x)));
  ok('A6k weeks 计数 == 真实结算周数',r.every(x=>x.weeks===x.weeksReal));
  ok('A6l days 累计 == 真实训练天数',r.every(x=>x.days===x.daysReal));
  ok('A6m lowWeeks 计数 == 真实 ≤1 天的周数',r.every(x=>x.low===x.lowReal));
  ok('A6n 真实入口周均远低于报告说的 3.95（证实 M4 原判需更正）',
    r.every(x=>x.per<3.5),r.map(x=>x.o+':'+x.per).join(' '));
}

/* ============================================================
   A7. U1 文档同源
   ============================================================ */
console.log('\n== A7. U1 文档同源 ==');
ok('A7a DIM_OVER_TAIL 常量仍是 0.15（held_constant）',
  /const DIM_OVER_TAIL=0\.15;/.test(eng));
ok('A7b 注释已标注现值 0.15（不再让读者以为是 0.2）',
  /当前值已是\s*\n?\s*0\.15/.test(eng)||/【1205\.13 U1 更正】[\s\S]{0,200}0\.15/.test(eng));
ok('A7c 注释明确指出这是 M6 同源病',/同源病/.test(eng));
{
  const d1203=read('docs/design-1203.md');
  ok('A7d design-1203 有「已被推翻条目」清单',
    /已被推翻|已废弃|推翻条目/.test(d1203));
  ok('A7e 清单点名训练适应度（1203.5 推翻）',
    /训练适应度/.test(d1203)&&/1203\.5/.test(d1203));
  ok('A7f 清单点名「专精」档已删',/专精/.test(d1203));
  const cl=read('docs/CHANGELOG.md');
  ok('A7g CHANGELOG 补齐 1202.2~1202.7',
    ['1202.2','1202.3','1202.4','1202.5','1202.6','1202.7'].every(v=>cl.includes(v)));
  ok('A7h CHANGELOG 补齐 1203 大版本',/##\s*\[?1203/.test(cl)||/1203\.0/.test(cl));
  ok('A7i CHANGELOG 有 1205.13 条目',/1205\.13/.test(cl));
  const rm=read('README.md');
  ok('A7j README 已更新到 1205（不再停在 1202.7）',/1205/.test(rm));
}

/* ============================================================
   B. 坏样本（证明主信号不是空转门）
   ============================================================ */
console.log('\n== B. 坏样本证红 ==');
{
  /* B1：抽函数内改一个数 → A1 必须红 */
  const badEng=eng.replace('bigUp?0.26+0.06*tB:0.23','bigUp?0.30+0.06*tB:0.23');
  if(badEng===eng) throw new Error('B1 锚点未命中');
  const BAD=mkCtx(null,badEng);
  vm.runInContext(`var CAREER=${CAREER};`,BAD);
  const a=vm.runInContext(`CAREER('hometown',44,12)`,OLD);
  const b=vm.runInContext(`CAREER('hometown',44,12)`,BAD);
  ok('B1 bigBase 0.26→0.30 → 整生涯指纹不再一致（A1 非空转）',a!==b);
}
{
  /* B2：预览内 dim 抄成硬编码 1（模拟「UI 自己抄一份公式抄错了」）
     → A4 必须红。坏样本必须足够坏：画像 dim 必须真的 <1。 */
  const badEng=eng.replace('  const dim=dimOverCA(ca,tier);','  const dim=1;');
  if(badEng===eng) throw new Error('B2 锚点未命中');
  const BUILD=`(function(){
    newGame('坏','前锋','genius','none','poacher','taker',44,'stable');
    G.age=28;
    const keys=ATTRS_BY_POS['前锋'];
    const base={}; keys.forEach(k=>{base[k]=G.attr[k];});
    let lo=0.2,hi=6;
    for(let i=0;i<40;i++){
      const mid=(lo+hi)/2;
      keys.forEach(k=>{G.attr[k]=Math.max(1,Math.min(20,Math.round(base[k]*mid)));});
      if(calcCA(G)<285) lo=mid; else hi=mid;
    }
    keys.forEach(k=>{G.attr[k]=Math.max(1,Math.min(20,Math.round(base[k]*hi)));});
    G.league=createLeague(1,G.clubIdx,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,null,1);
    return G;
  })()`;
  const g0=JSON.parse(run(`(function(){const g=${BUILD};const p=outputPreview(g);
    return JSON.stringify({ca:calcCA(g),dim:p.gates[0].mul});})()`));
  ok('B2a 坏样本足够坏（真画像 dim<1，门有东西可拦）',g0.dim<0.99,JSON.stringify(g0));
  const BAD=mkCtx(null,badEng);
  const r=JSON.parse(vm.runInContext(`(function(){
    const g=${BUILD};
    const p=outputPreview(g);
    const prod=p.raw*p.gates.reduce((a,x)=>a*x.mul,1);
    return JSON.stringify({gapProd:Math.abs(prod-p.gated),
      gapExp:Math.abs(Math.min(prod,p.ceiling)-p.expect)});
  })()`,BAD));
  ok('B2b 预览抄错公式 → A4 自洽门红',r.gapProd>1e-6||r.gapExp>1e-6,JSON.stringify(r));
}
{
  /* B3：中性对手退回 oppDef=1 + 只取主队 lam.h（初版的口径错误）
     → A3 必须红。这条证明「对账区间」不是宽到随便什么口径都能过。 */
  const badEng=eng.replace(
    '  const teamXG=clamp((lh.h+la.a)/2*(gg.tacticsTilt?TILT_TEAM_XG:1)*captainXgMul(gg),0.45,3.6);',
    '  const teamXG=clamp(lh.h*(gg.tacticsTilt?TILT_TEAM_XG:1)*captainXgMul(gg),0.45,3.6);')
    .replace('  const expect=persGoalExpect(gg,teamXG,oDef,big);',
      '  const expect=persGoalExpect(gg,teamXG,1,big);');
  if(badEng===eng) throw new Error('B3 锚点未命中');
  const BAD=mkCtx({anchor:ANCHOR,append:"\n  if(typeof __rec==='function') __rec({persXG});"},badEng);
  const rr=JSON.parse(vm.runInContext(`(function(){
    newGame('坏口径','前锋','hometown','none','poacher','taker',44,'stable');
    fixtures=genFixture(G); viewRound=0;
    let pv=0,real=0;
    for(let r=0;r<38;r++){
      G.roundTrained=-1; G.weekFitPlan=null;
      doTraining(['tech','body','mind'][r%3],'basic',3,[]);
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const p=outputPreview(G);
      __log.length=0;
      const mm=simMatch(G,fx.opp,fx.home,'normal');
      const L=__log[0]||null;
      mm.round=viewRound; applyWeekResult(mm,3); viewRound++; updateValue(G);
      if(mm.played&&p&&L){ pv+=p.expect; real+=L.persXG; }
    }
    return JSON.stringify({ratio:+(real/Math.max(0.01,pv)).toFixed(3)});
  })()`,BAD));
  ok('B3 中性口径退回 oppDef=1 + 只取主队 → A3 对账红（区间非摆设）',
    rr.ratio<0.95||rr.ratio>1.05,JSON.stringify(rr));
}

console.log(`\n合计 ${pass} PASS / ${fail} FAIL`);
process.exit(fail?1:0);