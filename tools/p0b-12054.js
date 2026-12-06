/* ============================================================
   1205.4 · P0 第二批守卫（M2 低体能训练折扣 / F1 新闻持久化 /
   M5+M6+T5 文案三小修，先注册信号后释放变量）
   ------------------------------------------------------------
   M2（零体能全额训练）：doTraining 的经验供给乘「周均体能系数」
     trainFitMul —— weekFitWalk 逐日 ledger 的训练日开场体能均值，
     ≥60% 恒 1（与 fatigueMul 的 FIT_FRESH_PCT 同锚），60%→0%
     线性降到 0.65。只折经验供给（base），体能账本/重分配/衰退/
     溢出率全部不动。零 RNG。
   F1（关键新闻 toast 串播互相覆盖）：coachNews 文案收敛为单一
     来源 coachNewsText；finishSeason 不再 setTimeout 串播，新闻
     以 rp-row 行并入成绩单（随逐项落下动画持久展示）；eventsLog
     （引擎一直在写、UI 从未消费）在生涯页新增「生涯大事记」永久
     可回看；flushCoachNews（周中袖标路径）保留。
   M5：英超前三/前四~六的「锁定欧战区/欧冠区」文案改为与金字塔
     世界一致的真实回报（声望+3 / 豪门关注）；集团名「欧战区」
     （leagues.js band）是内部实力分层，不动。
   M6：data.js「体能不再影响发挥」过时注释修正（fatigueMul 实际存在）。
   T5：VOICE_REQ_INFO.payrise「250 千欧硬顶」→ 400（SALARY_CEIL 现值）。

   信号注册（跑前写死，事后不追认）：
     pass  = 本套件全绿 + regression/fixes-12052/voice-1204/
             coach-1205/phase-d-1203/honors-1205/offseason-review/
             cup-career/week-model/sim-controls/interest-1204 全绿
     fail  = 任一守卫红（修复未生效或误伤）
     confounded = 基线套件红但本套件绿 → 停下归因，禁止加码
     stop  = 满血路径（周均≥60%）XP 或 RNG 发生任何变化 /
             grade-pay-12053 的 stable 逐比特指纹漂移 /
             voice-1204 真实模拟生涯峰值 CA 均值跌破 225（成长砍废）
             → 回滚 M2
   released_variables：M2=训练经验供给的体能系数（1 个）；
     F1=新闻载体（UI/流程，引擎数值零改动）；文案=3 处字符串。
   held_constant：DAY_XP_GAIN / TRAIN_DAY_XP / ageFactor /
     learnMul / trainLineEff / TRAIN_NATURES /
     体能账本（weekFitWalk 逐日公式）/ RESPEC_P / 衰退概率 /
     TRAIN_OVERFLOW_RATE / fatigueMul / FIT_FRESH_PCT=60 /
     eventsLog 写入语义 / takeCoachNews 取出即清 / rnd 调用次数
   注（1205.6）：matchAgeFactor 已从本列表移出 —— 1205.6 M3 单变量
     释放了它的 27~30 档（0 → MATCH_PLATEAU_KEEP=0.15），
     17~26 与 31+ 各档仍 held_constant，由 tools/p1c-12056.js A/C 章守住。
     本套件（M2 训练折扣）与 M3 作用域不相交：M2 动训练经验供给，
     M3 动比赛成长系数，两者均不改 rnd 调用次数。

   运行：node tools/p0b-12054.js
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
ok('M2: trainFitMul 存在且锚 FIT_FRESH_PCT / FIT_TRAIN_* 常量',
  /function trainFitMul\(w,gg\)\{/.test(eng)
  &&/const FIT_TRAIN_FRESH_PCT=FIT_FRESH_PCT;/.test(data)
  &&/const FIT_TRAIN_XP_MIN=0\.65;/.test(data));
/* 1205.11 P3 随版校准（结构锁，不是放宽标准）：
   本锁原以 `*fitMul;` 结尾，语义是「M2 的体能系数确实乘进了 base」。
   P3 在 base 末尾追加了 `*drillXpMul(G)`（首季加练，未生效恒 1），
   M2 的因子与位置**一字未动**。故把结尾锚改为 `*fitMul`（不带分号），
   并**新增一条**锁住「fitMul 之后只允许跟 drillXpMul」——
   若将来有人在 base 里塞别的乘数，新锁会红。语义比原锁更强。 */
/* 1205.13 U3 随版校准（结构锁，不是放宽标准）：
   本锁原含 `*adapt*`。训练适应度已于 **1203.5** 移除
   （`trainAdaptMul(line){ return 1; }` 恒等 1），该乘数是**死代码**，
   1205.13 U3 经 owner 裁决「不拆文件 + 清死代码」显式删除。
   删除前已确认恒 1 → 逐比特零影响（p5-120513 A1 整生涯 24/24 一致）。
   锁改为不含 adapt，并**新增一条**锁住「eff 之后必须直接跟 youthBasic」——
   若将来有人在这个位置塞别的乘数（包括把 adapt 加回来），新锁会红。
   语义比原锁更强：原锁只要求 adapt 在，新锁要求**没有别的东西在**。
   注意 `trainAdaptMul` 函数本身必须保留（本套件下方仍在调用它）。 */
ok('M2: doTraining 经验供给乘周均体能系数（base 公式）',
  /const base=TRAIN_DAY_XP\*mul\*module\.xp\*lm\*eff\*youthBasic\*Math\.max\(0,ageFactor\(G\.age\)\)\*fitMul/.test(eng));
ok('M2: eff 之后只允许跟 youthBasic（1205.13 U3 清死代码后加强，防止 base 被塞乘数）',
  /\*lm\*eff\*youthBasic\*/.test(eng)&&!/\*adapt\*/.test(eng));
ok('M2: fitMul 之后只允许跟 P3 的 drillXpMul（1205.11 新增，防止 base 被塞别的乘数）',
  /Math\.max\(0,ageFactor\(G\.age\)\)\*fitMul\*drillXpMul\(G\);/.test(eng));
ok('M2: 系数取训练日开场体能均值（ledger.from），非单点',
  /const fitMul=trainFitMul\(prev,G\);/.test(eng)
  &&/d\.kind==='train'/.test(eng.slice(eng.indexOf('function trainFitMul'),eng.indexOf('function trainFitMul')+900)));
/* 1205.9 N2 归因：本锁原写死 `-af*1.1`，当时的 held_constant 语义是
   「1205.4 M2 只改训练供给折扣，不碰衰退公式」。该变量已由 1205.9 N2
   经 owner 裁决**显式释放**（K 1.1 → 0.45，提取为 DECAY_AGE_K）。
   锁改为「衰退段结构完整 + 引用常量 + 常量值可查」——
   仍然守住 M2 的原意（体能账本/重分配/成本公式未被改动），
   但不再把已释放的 K 值钉死在旧数字上。定标见 data.js DECAY_AGE_K。 */
ok('M2: 体能账本/重分配/成本公式未被改动（held_constant；衰退 K 已由 1205.9 释放）',
  /const pRespec=module\.nature==='focus'\?RESPEC_P_FOCUS:RESPEC_P_BASIC;/.test(eng)
  &&/if\(af<0 && rnd\(\)<Math\.min\(0\.6,-af\*DECAY_AGE_K\)\*decayMul\)/.test(eng)
  &&/const DECAY_AGE_K=0\.45;/.test(data)
  &&/const OVERFLOW_RATE=TRAIN_OVERFLOW_RATE;/.test(eng)
  &&/cost=max\*\(module\.cost\*TRAIN_COST_MUL\+FIT_TRAIN_DAY_EXTRA\*trainIdx\)\*costMul\/100;/.test(eng));
ok('M2: 结算 msg 与训练面板在折扣生效时披露（可解释性）',
  /if\(fitMul<1\) msg\+=/.test(eng)&&/tp-fitdisc/.test(ui));
ok('F1: coachNewsText 单一文案来源（engine）',
  /function coachNewsText\(n\)\{/.test(eng));
ok('F1: finishSeason 不再 setTimeout 串播新闻',
  !/setTimeout\(\(\)=>toast\(txt\),1200\+i\*2600\)/.test(ui));
ok('F1: showSeasonReport 第 4 参收新闻并渲染 rp-row 行',
  /function showSeasonReport\(s,unl,pendingOffers,news\)\{/.test(ui)
  &&/rp-news/.test(ui));
ok('F1: 生涯页大事记容器 + renderCareer 消费 eventsLog',
  html.includes('id="career-events"')&&/function renderCareerEvents\(\)\{/.test(ui)
  &&/G\.eventsLog/.test(ui.slice(ui.indexOf('function renderCareerEvents'),ui.indexOf('function renderCareerEvents')+1200)));
ok('F1: flushCoachNews 保留且走 coachNewsText（周中袖标路径）',
  /function flushCoachNews\(\)\{/.test(ui)
  &&/coachNewsText\(n\)/.test(ui.slice(ui.indexOf('function flushCoachNews'),ui.indexOf('function flushCoachNews')+700)));
ok('F1: eventsLog 容量封顶 200 + migrateSave 兜底',
  /const EVENTS_LOG_CAP=200;/.test(eng)
  &&/function pushEvent\(/.test(eng)
  &&/if\(!Array\.isArray\(S\.eventsLog\)\) S\.eventsLog=\[\];/.test(eng));
ok('M5: 成绩单/封面不再出现「锁定欧战区/欧冠区」假承诺',
  !ui.includes('锁定欧战区')&&!ui.includes('欧战区边缘')
  &&!/'欧冠区'/.test(ui)&&!/'欧战区'/.test(ui));
ok('M5: 集团名「欧战区」（leagues.js band）保持不动',
  read('js/leagues.js').includes("name:'欧战区'"));
ok('M6: data.js 过时注释已修正（不再写「不再影响发挥」）',
  !data.includes('体能只决定「还能踢多久」，不再影响发挥'));
ok('T5: payrise 文案硬顶 400（=SALARY_CEIL），250 残留清零',
  /受俱乐部顶薪与 400 千欧硬顶约束/.test(eng)
  &&!eng.includes('250 千欧硬顶'));
ok('版本号 7 处一致且已 bump 到 2026120511100（1205.11 随版）',
  (html.match(/2026120519100/g)||[]).length===7&&!html.includes('202612055100'));

/* ---------- 引擎上下文 ---------- */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);

/* 训练 XP 增量测量：重置周训练标记后练 3 天技术均衡，返回总投入经验 */
const XPGAIN=`(function(fitPct){
  G.roundTrained=-1; G.weekFitPlan=null;
  G.fitness=fitMax(G)*fitPct/100;
  const x0=JSON.stringify(G.xp);
  const r=doTraining('tech','basic',3,[]);
  let gain=0; const old=JSON.parse(x0);
  Object.keys(G.xp).forEach(k=>{gain+=G.xp[k]-(old[k]||0);});
  return JSON.stringify({ok:r.ok,gain:gain,msg:r.msg,peek:r.peek});
})`;

/* ---------- M1. 恒等路径：满血/高体能周逐比特不变 ---------- */
console.log('\n== M1. 恒等路径（周均体能 ≥60%）==');
{
  run(`newGame('M2','前锋','genius','tech','poacher','none',4242,'stable');
       fixtures=genFixture(G); viewRound=0;`);
  const full=JSON.parse(run(`${XPGAIN}(100)`));
  /* 旧口径参照：同一状态下把系数强制 1 的公式重算（数学恒等） */
  const legacy=run(`(function(){
    const module=findTrainModule('tech','basic');
    const prev=weekFitnessPreview(module,3,{stopAt:'league'});
    const mul=dayXpGain(3), lm=learnMul(G);
    const eff=trainLineEff(G,'tech'), adapt=trainAdaptMul('tech');
    const youthBasic=(G.age<=TRAIN_YOUTH_BASIC_AGE)?TRAIN_YOUTH_BASIC_MUL:1;
    const base=TRAIN_DAY_XP*mul*module.xp*lm*eff*adapt*youthBasic*Math.max(0,ageFactor(G.age));
    const target=moduleAttrs(module,G,[]);
    let sent=0; target.forEach(k=>{sent+=base*potMul(k,paAttrCap(),TRAIN_BREAKTHROUGH);});
    return sent;
  })()`);
  ok('满血周 XP 投入 = 旧公式逐比特（系数恒 1）',
    Math.abs(full.gain-legacy)<1e-9, `${full.gain} vs ${legacy}`);
  ok('满血周 msg 不出现折扣披露', !full.msg.includes('体能不足'), full.msg.slice(0,60));
  /* 60% 边界：开场 60%，普通周训练日恢复 9%/天 − 消耗，周均 ≥60 → 仍恒 1。
     校准（探针 _probe-fit2 A 实证）：viewRound++ 后 round1 恰是双赛周，
     杯赛日消耗（−35 点）把周均拉到 51.4%<60 —— 那是「真实疲惫」而非
     「60% 数学边界」的测试意图。强制 double:false 走普通周日历，
     隔离杯赛消耗，纯测边界不惩罚。 */
  run(`viewRound++;`);
  const at60=JSON.parse(run(`${XPGAIN}(60)`));
  const fm60=run(`trainFitMul(weekFitnessPreview(findTrainModule('tech','basic'),3,{double:false,stopAt:'league'}),G)`);
  ok('开场 60% 普通周周均仍 ≥60% → 系数 1（边界不惩罚）', fm60===1, `fitMul=${fm60}`);
  /* RNG 纪律：满血与低体能两次训练消耗次数一致（折扣零 RNG） */
  const rngTest=run(`(function(){
    newGame('M2R','前锋','genius','tech','poacher','none',777,'stable');
    fixtures=genFixture(G); viewRound=0;
    G.roundTrained=-1; G.weekFitPlan=null; G.fitness=fitMax(G);
    const r0=G.rngState; doTraining('tech','basic',3,[]); const n1=(function(){let c=0;const _r=rnd;return c;})();
    const s1=G.rngState;
    viewRound++; G.roundTrained=-1; G.weekFitPlan=null; G.fitness=0;
    doTraining('tech','basic',3,[]);
    return JSON.stringify({s1:s1,changed1:s1!==r0,changed2:G.rngState!==s1});
  })()`);
  const rt=JSON.parse(rngTest);
  ok('stable 成长期训练零 RNG（满血与零体能路径一致）',
    rt.changed1===false&&rt.changed2===false, rngTest);
}

/* ---------- M2. 折扣生效：低体能周经验被打折（坏样本足够坏） ---------- */
console.log('\n== M2. 折扣生效（低体能坏样本）==');
{
  /* 零体能开场：训练日净 +5.4%/天（恢复 9 − 消耗 3.6），
     三天开场均值 ~5% → 系数贴近下限 0.65 */
  run(`newGame('M2B','前锋','genius','tech','poacher','none',4242,'stable');
       fixtures=genFixture(G); viewRound=0;`);
  const zero=JSON.parse(run(`${XPGAIN}(0)`));
  run(`viewRound++;`);
  const full2=JSON.parse(run(`${XPGAIN}(100)`));
  const ratio=zero.gain/full2.gain;
  ok('零体能周 XP ≈ 满血周 ×0.65~0.72（旧口径恒 1.00）',
    ratio>=0.60&&ratio<=0.75, `ratio=${ratio.toFixed(3)}`);
  ok('零体能训练仍 ok（不是禁止训练，是打折）', zero.ok===true);
  ok('折扣披露进 msg（玩家可解释）',
    zero.msg.includes('体能不足')&&zero.msg.includes('×0.6'), zero.msg.slice(-90));
  /* 数学恒等：gain = 旧公式 × trainFitMul（精确生效，不是近似） */
  const ident=run(`(function(){
    newGame('M2I','前锋','genius','tech','poacher','none',4242,'stable');
    fixtures=genFixture(G); viewRound=0;
    G.fitness=0;
    const module=findTrainModule('tech','basic');
    const prev=weekFitnessPreview(module,3,{stopAt:'league'});
    const fm=trainFitMul(prev,G);
    const mul=dayXpGain(3), lm=learnMul(G);
    const eff=trainLineEff(G,'tech'), adapt=trainAdaptMul('tech');
    const youthBasic=(G.age<=TRAIN_YOUTH_BASIC_AGE)?TRAIN_YOUTH_BASIC_MUL:1;
    const base=TRAIN_DAY_XP*mul*module.xp*lm*eff*adapt*youthBasic*Math.max(0,ageFactor(G.age))*fm;
    let sent=0; moduleAttrs(module,G,[]).forEach(k=>{sent+=base*potMul(k,paAttrCap(),TRAIN_BREAKTHROUGH);});
    const x0=JSON.stringify(G.xp);
    doTraining('tech','basic',3,[]);
    let gain=0; const old=JSON.parse(x0);
    Object.keys(G.xp).forEach(k=>{gain+=G.xp[k]-(old[k]||0);});
    return JSON.stringify({fm:fm,sent:sent,gain:gain});
  })()`);
  const id=JSON.parse(ident);
  ok('数学恒等：实际投入 = 旧公式 × trainFitMul（逐比特）',
    Math.abs(id.gain-id.sent)<1e-9&&id.fm<0.75, ident);
  /* 中间档：开场 30% → 周均 ~33% → 系数 ~0.82（线性，不是悬崖） */
  const mid=run(`(function(){
    newGame('M2M','前锋','genius','tech','poacher','none',4242,'stable');
    fixtures=genFixture(G); viewRound=0; G.fitness=fitMax(G)*0.3;
    const prev=weekFitnessPreview(findTrainModule('tech','basic'),3,{stopAt:'league'});
    return trainFitMul(prev,G);
  })()`);
  ok('开场 30% 系数落 0.75~0.90（线性过渡，无悬崖）',
    mid>0.75&&mid<0.90, `fitMul=${mid.toFixed(3)}`);
  /* 单调性：0% < 30% < 60% ≤ 100% */
  const mono=run(`(function(){
    newGame('M2S','前锋','genius','tech','poacher','none',4242,'stable');
    fixtures=genFixture(G); viewRound=0;
    const f=p=>{G.fitness=fitMax(G)*p/100;
      return trainFitMul(weekFitnessPreview(findTrainModule('tech','basic'),3,{stopAt:'league'}),G);};
    return JSON.stringify([f(0),f(30),f(60),f(100)]);
  })()`);
  const mo=JSON.parse(mono);
  ok('系数随体能单调不减且封顶 1', mo[0]<mo[1]&&mo[1]<mo[2]&&mo[2]===1&&mo[3]===1, mono);
  /* 体能账本不被折扣改动：preview.after 与 ledger 与旧口径一致 */
  const ledger=run(`(function(){
    newGame('M2L','前锋','genius','tech','poacher','none',4242,'stable');
    fixtures=genFixture(G); viewRound=0; G.fitness=0;
    const prev=weekFitnessPreview(findTrainModule('tech','basic'),3,{stopAt:'league'});
    const r=doTraining('tech','basic',3,[]);
    return JSON.stringify({after:prev.after,real:G.fitness,rec:prev.rec,spend:prev.spend});
  })()`);
  const lg=JSON.parse(ledger);
  ok('体能账本零改动（折扣只作用于经验，preview=结算）',
    lg.after===lg.real&&lg.rec===34&&lg.spend===11, ledger);
  /* 平台期（27~30）重分配不受折扣影响：base=0 本来就不产经验，
     respec 掷骰路径与概率不变 */
  const respec=run(`(function(){
    newGame('M2P','前锋','genius','tech','poacher','none',99,'stable');
    fixtures=genFixture(G); viewRound=0; G.age=28; G.fitness=0;
    const r0=G.rngState;
    const r=doTraining('tech','basic',3,[]);
    return JSON.stringify({ok:r.ok,rngMoved:G.rngState!==r0});
  })()`);
  ok('平台期零体能训练路径正常（重分配掷骰不被折扣吞掉）',
    JSON.parse(respec).ok===true, respec);
}

/* ---------- M3. 真实周路径：健康开局不受影响，连续苦练被折 ---------- */
console.log('\n== M3. 真实周路径（38 周整季）==');
{
  /* 校准（探针 _probe-fit2 B/C 实证，归因记录）：
     ① 原 harness 用默认 squad 定位 + 低 stamina 天才：比赛分钟 22~44，
        消耗远低于恢复，体能从不跌进折扣区（grind minMean 64.3%>60），
        grind==healthy 逐比特 → 「权衡存在」断言必红（坏样本不够坏）。
        真实坏样本是 key 定位满场 90 分钟（英超满场消耗 65 点 vs 容量
        70~100）：探针 C 实测周均训练日开场体能 4.3%、赛后 0%，
        连续苦练稳态贴折扣下限。改 key + 英超画像。
     ② 原阈值「grind ≥85% healthy」与 0.65 设计下限失配，但实测
        grind/healthy=91.5% 而非 ~67% —— 归因（探针 _probe-fit3）：
        零体能 → fatigueMul 0.88 → 评分低 → checkRoleChange 把 key
        降到 starter 再降到 squad（r4/r26），分钟数从 90 跌到 23~44，
        消耗减少 → 周均体能回升（r35~37 达 40%+，fm 0.885~0.904）。
        这是**真实反馈环**：苦练→疲惫→表现差→降定位→少踢→恢复，
        系统自我调节，不是折扣失效。整季 91.5% 是 38 周混合均值
        （前段重折 0.675 + 后段轻折 0.9），合理。
        重标：grind/healthy ∈ [0.85,0.98] —— 既证明权衡真实存在
        （<1），又反映反馈环的温和净效应（不是砍废）。单周深度折扣
        已由 M2 坏样本（ratio 0.675）独立守护。
     ③ healthy 每周回满 → 周均 ≥60 恒 1 → 与旧口径逐比特（stop 信号）。 */
  const SEASON_XP=`(function(seed,refill){
    newGame('M2S','前锋','genius','tech','poacher','none',seed,'stable');
    G.clubTier=1; G.clubIdx=8; G.roleId='key'; G.attr.stamina=10;
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
    fixtures=genFixture(G); viewRound=0;
    const lines=['tech','body','mind'];
    let xpTotal=0;
    for(let r=0;r<38;r++){
      G.roundTrained=-1; G.weekFitPlan=null;
      if(refill) G.fitness=fitMax(G);
      const x0=JSON.stringify(G.xp);
      doTraining(lines[r%3],'basic',3,[]);
      const old=JSON.parse(x0);
      Object.keys(G.xp).forEach(k=>{xpTotal+=G.xp[k]-(old[k]||0);});
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,3); viewRound++;
      updateValue(G);
      if(G.pendingReport)G.pendingReport=null;
      takeRoleTalk(G);
    }
    return JSON.stringify({xpTotal:xpTotal,ca:calcCA(G),rng:G.rngState,
      goals:G.seasonStats.goals,apps:G.seasonStats.apps});
  })`;
  const healthy=JSON.parse(run(`${SEASON_XP}(20261205,true)`));
  /* 旧口径参照：同 seed 同路径，但把 trainFitMul 强制 1（探针内覆盖） */
  run(`const _tfm=trainFitMul; trainFitMul=function(){return 1;};`);
  const legacy=JSON.parse(run(`${SEASON_XP}(20261205,true)`));
  run(`trainFitMul=_tfm;`);
  ok('健康开局整季 XP/CA/RNG/产量逐比特 = 旧口径（stop 信号）',
    healthy.xpTotal===legacy.xpTotal&&healthy.ca===legacy.ca
    &&healthy.rng===legacy.rng&&healthy.goals===legacy.goals,
    `xp ${healthy.xpTotal.toFixed(1)} ca ${healthy.ca} rng ${healthy.rng}`);
  /* 连续苦练不回满（真实「养生 vs 苦练」权衡）：体能会跌进折扣区，
     整季 XP 必须低于健康开局，且 RNG 序列不因折扣改变（零 RNG） */
  const grind=JSON.parse(run(`${SEASON_XP}(20261205,false)`));
  ok('连续苦练整季 XP 低于健康开局（权衡真实存在）',
    grind.xpTotal<healthy.xpTotal,
    `${grind.xpTotal.toFixed(1)} < ${healthy.xpTotal.toFixed(1)}（${(grind.xpTotal/healthy.xpTotal*100).toFixed(1)}%）`);
  ok('苦练路径净效应温和（0.85~0.98，反馈环自我调节，不是砍废）',
    grind.xpTotal/healthy.xpTotal>=0.85&&grind.xpTotal/healthy.xpTotal<0.98,
    `${(grind.xpTotal/healthy.xpTotal*100).toFixed(1)}%`);
  /* 同 seed 双跑逐比特一致（确定性） */
  const again=JSON.parse(run(`${SEASON_XP}(20261205,false)`));
  ok('苦练路径同 seed 双跑逐比特一致',
    again.xpTotal===grind.xpTotal&&again.rng===grind.rng&&again.ca===grind.ca);
}

/* ---------- F1. 新闻文案单一来源 ---------- */
console.log('\n== F1. coachNewsText 单一来源 ==');
{
  const cases=[
    [{kind:'sack',old:'徐建国',name:'韩卫东',style:'高位压迫',roleTo:'starter'},['徐建国下课','韩卫东上任','高位压迫','常规先发']],
    [{kind:'sack',old:'徐建国',name:'韩卫东',style:'高位压迫',roleTo:null},['徐建国下课','韩卫东上任']],
    [{kind:'goalMet',pos:8,target:10},['第 8 名','兑现','声望 +6']],
    [{kind:'goalFail',pos:15,target:10},['第 15 名','第 10 名','转会名单']],
    [{kind:'captainOn',season:2,round:5},['队长袖标','+10']],
    [{kind:'captainOff',season:2,round:0},['袖标交给了别人']],
    [{kind:'unknown'},[]]
  ];
  cases.forEach(([n,frags])=>{
    const txt=run(`coachNewsText(${JSON.stringify(n)})`);
    const hit=frags.every(f=>txt.includes(f));
    ok(`文案 ${n.kind}${n.roleTo===null?'（无定位变动）':''}`,
      n.kind==='unknown'?txt==='':hit, txt);
  });
  /* 与旧 flushCoachNews 文案逐字一致（迁移不改变玩家已熟悉的措辞） */
  const capOn=run(`coachNewsText({kind:'captainOn',season:1,round:5})`);
  ok('袖标授予文案与旧版逐字一致',
    capOn==='教练把队长袖标交给了你：话语权 +10，队友为你多跑一步', capOn);
  const goalMet=run(`coachNewsText({kind:'goalMet',pos:8,target:10})`);
  ok('目标达成文案与旧版逐字一致',
    goalMet==='赛季末第 8 名，兑现了对管理层的承诺（声望 +6）', goalMet);
}

/* ---------- F2. eventsLog 容量与迁移 ---------- */
console.log('\n== F2. eventsLog 持久化账本 ==');
{
  const cap=run(`(function(){
    newGame('F2','前锋','genius','tech','poacher','none',4242,'drama');
    for(let i=0;i<260;i++) pushEvent(G,{type:'coach',season:1,round:i%38,text:'事件'+i});
    return JSON.stringify({n:G.eventsLog.length,first:G.eventsLog[0].text,last:G.eventsLog[G.eventsLog.length-1].text});
  })()`);
  const cp=JSON.parse(cap);
  ok('容量封顶 200（防存档膨胀），保留最新',
    cp.n===200&&cp.first==='事件60'&&cp.last==='事件259', cap);
  const mig=run(`(function(){
    const S=migrateSave({attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
      attr:{finishing:10,pace:10,stamina:10},xp:{},season:4,age:25,seed:9,roleId:'key'});
    const S2=migrateSave({attrVersion:5,position:'前锋',clubTier:3,clubIdx:5,
      attr:{finishing:10,pace:10,stamina:10},xp:{},season:4,age:25,seed:9,roleId:'key',
      eventsLog:[{type:'coach',season:1,round:3,text:'旧事件'},null,{bad:1}]});
    return JSON.stringify({empty:Array.isArray(S.eventsLog)&&S.eventsLog.length===0,
      kept:S2.eventsLog.length,txt:S2.eventsLog[0]&&S2.eventsLog[0].text});
  })()`);
  const mg=JSON.parse(mig);
  ok('老档迁移补空数组；非法条目剔除、合法保留',
    mg.empty===true&&mg.kept===1&&mg.txt==='旧事件', mig);
  /* 引擎写入语义不变：定位变动仍记 eventsLog（regression 12e 同口径） */
  const role=run(`(function(){
    newGame('F2R','前锋','hometown','none','poacher','none',12004);
    G.roleId='squad'; G.lowStreakLog=[7.2,7.1,7.0];
    checkRoleChange(G);
    return G.eventsLog.some(e=>e.type==='coach');
  })()`);
  ok('定位变动仍写 eventsLog（写入语义 held_constant）', role===true);
}

/* ---------- F3. UI 实调：成绩单新闻行 + 生涯大事记 ---------- */
console.log('\n== F3. UI 实调（DOM 桩）==');
{
  const uctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map,Promise,
    setTimeout:(fn)=>{fn();return 0;},clearTimeout:()=>{},setInterval:()=>0,clearInterval:()=>{},
    requestAnimationFrame:fn=>{fn();return 0;}});
  function mkEl(id){
    const el={id,tagName:'DIV',style:{setProperty(){},removeProperty(){}},dataset:{},children:[],value:'',disabled:false,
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
  vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js']
    .map(f=>read('js/'+f)).join('\n'),uctx);
  const urun=s=>vm.runInContext(s,uctx);

  /* 成绩单：带新闻 → rp-news 行持久展示；不带 → 无新闻行 */
  urun(`newGame('F3','前锋','genius','tech','poacher','none',4242,'drama');
    G.clubTier=1; G.clubIdx=8;
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
    fixtures=genFixture(G); viewRound=0;`);
  const s=JSON.parse(urun(`JSON.stringify((function(){
    return {season:1,club:'利物浦',tier:1,age:19,apps:38,goals:22,assists:5,
      cupApps:0,cupGoals:0,cupAssists:0,avgRating:7.2,standing:3,impact:52,
      impactAtk:40,impactOrg:8,impactDef:4,cups:null,promoted:false,relegated:false,
      motm:8,cleanSheets:0,minutes:3300,stars:4.5,value:45};
  })())`));
  const news=[{kind:'sack',season:1,old:'徐建国',name:'韩卫东',style:'高位压迫',roleTo:'starter'},
              {kind:'captainOff',season:1,round:0}];
  let e1=null;
  try{ urun(`showSeasonReport(${JSON.stringify(s)},[],[],${JSON.stringify(news)})`); }catch(e){ e1=e.message; }
  ok('showSeasonReport（带新闻）无异常', !e1, e1||'');
  /* DOM 桩的 className 走 _cls Set，不进 innerHTML —— 读 className
     才能拿到 rp-news 标记（生产代码 row.className='rp-row rp-news'）。 */
  const rowsHtml=(els['sr-rows']?els['sr-rows'].children:[]).map(c=>c.className+'|'+c.innerHTML).join('');
  ok('新闻以 rp-row 行并入成绩单（两条，含换帅与袖标）',
    (rowsHtml.match(/rp-news/g)||[]).length===2
    &&rowsHtml.includes('徐建国下课')&&rowsHtml.includes('韩卫东上任')
    &&rowsHtml.includes('袖标交给了别人'), rowsHtml.slice(0,120));
  ok('新闻行带「更衣室动态」标签（可识别，不与数据行混淆）',
    rowsHtml.includes('更衣室动态'));
  ok('M5: 成绩单英超前三动向 = 真实回报（豪门关注/声望），无欧战假承诺',
    rowsHtml.includes('豪门关注')&&!rowsHtml.includes('欧战区'), rowsHtml.slice(-160));
  /* M5 封面 headline：seasonTeamHeadline 定义在 ui.js，必须走含 ui 的 urun */
  const h4=JSON.parse(urun(`JSON.stringify(seasonTeamHeadline({standing:3,tier:1,cups:{}}))`));
  const h6=JSON.parse(urun(`JSON.stringify(seasonTeamHeadline({standing:6,tier:1,cups:{}}))`));
  ok('封面英超前三 → 豪门关注（rv-good 保留）',
    h4.txt.includes('豪门关注')&&h4.cls==='rv-good', JSON.stringify(h4));
  ok('封面英超前六 → 上游集团（rv-good 保留）',
    h6.txt.includes('上游')&&h6.cls==='rv-good', JSON.stringify(h6));
  const h1=JSON.parse(urun(`JSON.stringify(seasonTeamHeadline({standing:1,tier:1,cups:{}}))`));
  ok('冠军优先级不受文案改动影响', h1.txt==='联赛冠军', JSON.stringify(h1));
  /* 无新闻：不渲染空行 */
  let e2=null;
  try{ urun(`showSeasonReport(${JSON.stringify(s)},[],[])`); }catch(e){ e2=e.message; }
  const rowsHtml2=(els['sr-rows']?els['sr-rows'].children:[]).map(c=>c.innerHTML).join('');
  ok('无新闻时成绩单不出现空新闻行', !e2&&!rowsHtml2.includes('rp-news'), e2||'');
  /* 生涯大事记：renderCareer 消费 eventsLog，倒序 + 赛季轮次 */
  urun(`G.eventsLog=[
    {type:'coach',season:1,round:5,text:'教练把你升为常规先发。'},
    {type:'coachChange',season:2,round:0,text:'徐建国下课了。新帅韩卫东上任。'},
    {type:'captain',season:2,round:9,text:'教练把队长袖标交给了你。'}];`);
  let e3=null;
  try{ urun('renderCareer()'); }catch(e){ e3=e.message; }
  ok('renderCareer（含大事记）无异常', !e3, e3||'');
  const evHtml=els['career-events']?els['career-events'].innerHTML:'';
  ok('大事记渲染全部 3 条（永久可回看）',
    evHtml.includes('升为常规先发')&&evHtml.includes('韩卫东上任')&&evHtml.includes('队长袖标'),
    evHtml.slice(0,100));
  ok('大事记倒序（最新在前）+ 赛季轮次标注',
    evHtml.indexOf('队长袖标')<evHtml.indexOf('韩卫东上任')
    &&evHtml.includes('S2')&&evHtml.includes('R9'), evHtml.slice(0,140));
  /* 空账本：占位文案，不报错 */
  urun(`G.eventsLog=[];`);
  let e4=null;
  try{ urun('renderCareer()'); }catch(e){ e4=e.message; }
  const evHtml2=els['career-events']?els['career-events'].innerHTML:'';
  ok('空账本显示占位（还没有大事记）', !e4&&evHtml2.includes('还没有'), e4||evHtml2);
  /* stable：大事记区块隐藏（零教练零袖标，不占版面） */
  urun(`newGame('F3S','前锋','genius','tech','poacher','none',4242,'stable'); renderCareer();`);
  const evSt=els['career-events'];
  ok('stable 档大事记区块隐藏（与教练三块同纪律）',
    evSt&&evSt.style.display==='none', evSt?evSt.style.display:'no-el');
  /* flushCoachNews 周中路径保留：袖标 toast 仍播 */
  const toasts=[];
  uctx.__toasts=toasts;
  urun(`(function(){ const _t=toast; toast=function(m){ __toasts.push(String(m)); return _t(m); }; })()`);
  urun(`newGame('F3F','前锋','genius','tech','poacher','none',4242,'drama');
    G.pendingCoachNews=[{kind:'captainOn',season:1,round:5}]; flushCoachNews();`);
  ok('周中袖标 toast 保留（flushCoachNews 不删）',
    toasts.some(t=>t.includes('队长袖标')), toasts.join('|'));
  ok('takeCoachNews 取出即清（语义不变）', urun('G.pendingCoachNews.length')===0);
  /* 训练面板折扣披露：零体能时 tp-fitdisc 出现 */
  urun(`newGame('F3T','前锋','genius','tech','poacher','none',4242,'stable');
    fixtures=genFixture(G); viewRound=0; G.fitness=0;
    trainLine='tech'; trainNature='basic'; trainDays=3; trainPicks=[];
    renderTrainUI();`);
  const tpHtml=els['train-preview']?els['train-preview'].innerHTML:'';
  ok('零体能训练面板披露折扣（tp-fitdisc）',
    tpHtml.includes('tp-fitdisc')&&tpHtml.includes('体能不足'), tpHtml.slice(-120));
  urun(`G.fitness=fitMax(G); renderTrainUI();`);
  const tpHtml2=els['train-preview']?els['train-preview'].innerHTML:'';
  ok('满血训练面板无折扣披露（不制造噪音）', !tpHtml2.includes('tp-fitdisc'));
}

/* ---------- T. 文案三小修行为锁（engine 侧；ui 侧 headline 三条已并入 F3 的 urun 块） ---------- */
console.log('\n== T. 文案行为锁 ==');
{
  /* T5：payrise effect 与 SALARY_CEIL 同源 */
  const eff=run(`VOICE_REQ_INFO.payrise.effect`);
  const ceil=run(`SALARY_CEIL`);
  ok('payrise 文案硬顶 = SALARY_CEIL 现值（400）',
    eff.includes(ceil+' 千欧硬顶')&&ceil===400, eff);
  /* M6：注释修正后 fatigueMul 行为锁仍在（60% 以上无惩罚） */
  const fm=run(`[fatigueMul(60),fatigueMul(40),fatigueMul(20),fatigueMul(0)]`);
  ok('fatigueMul 行为未动（1 / 0.94 / 0.88 / 0.88）',
    fm[0]===1&&Math.abs(fm[1]-0.94)<1e-9&&fm[2]===0.88&&fm[3]===0.88, JSON.stringify(fm));
}

console.log(`\n== p0b-12054: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);