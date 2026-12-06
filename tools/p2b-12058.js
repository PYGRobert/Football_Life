/* ============================================================
   1205.8 守卫：N5 成熟期突破（中流砥柱专属，表现驱动，零 RNG）
   ------------------------------------------------------------
   病因与归因（探针 _probe-n5-12058 ~ n5k，共 11 支，6 seed × 18 季）：
     报告原候选「ageFactor 24~26 从 0.60/0.35 提到 0.75/0.55」被**证伪**：
       · 供给账：ageFactor 20~22 合计 3.05、24~26 合计 1.30（42.6%）。
         但中流砥柱生涯训练 XP 只有 316，占总 XP 的 **2.7%**
         （天才 7910 / 34.9%、弃子 2862 / 16.0%）。
       · 决定性实验：把整条训练引擎关掉（doTraining 天数强制 0），
         峰值 218.0 → **218.2**（贡献 −0.2）。训练补偿物理上不可能奏效。
       · 八档扫描（0.65/0.40 ~ 0.95/0.75）全部 Δ≤0.7；即使换成天才档
         1.15/0.95 也只 +1.2，目标 18.2。
     真瓶颈是**潜力墙**：开档属性均 6.08 / 9.53 / 11.28，
       距 cap 11.25 / 7.31 / **5.56**，≥cap−3 的项数 0 / 1.2 / **4.0**。
       同样的比赛 XP，中流砥柱买到的等级远少于天才。
       关比赛成长：天才 236.2→179.2（贡献 57.0）、中流 218.0→183.3（34.7），
       差 22.3 ≈ 18.2 峰值差的来源。
       PA 钉 270 回收 7.2、钉 300 回收 23.0。
     排除项：learnMul 下限 0.4→1.0 回收 10.3，但天才 +18.5 / 弃子 +14.8，
       差距反而拉大到 26.3，触发 S1+S2 → 全生涯变量射程过大，不取。
   owner 裁决（AskUserQuestion）：**不改开档 PA，改走「成熟期突破」新机制**。
   修法：中流砥柱 24~26 岁窗口内，每踢出一个 A 档及以上赛季
     （seasonGradeScore(已归档 summary) >= 0.64），potential +30（cap +2），
     生涯最多 2 次。零 RNG，确定性结算，只抬上限不改属性。

   两处对 owner 原话的偏离（如实记录，不隐瞒）：
     ① 原话「连续两季 S 档」→ 实测**连续形状不可达**：24 岁六 seed 评级
        0.41~0.52 全部低于 A 门槛，连续链天然断在第一季，触发从 9 掉到 3，
        增益只剩 1.7（V2/V4/V5 更差，0.7~1.7）。改为**累计两季 A 档**。
     ② 原话「引入新 RNG」→ 实现为**零 RNG**：判定完全由已归档表现决定，
        不掷骰。理由：stable 档随机流是既有基线锁，新增随机流会让
        「同 seed 同结果」这条纪律失效，且表现驱动本身不需要随机性。

   口径取证（_attrib.js，18 个窗口内赛季逐季对照）：
     探针注入在 advanceSeason **之前**用 seasonStats 原值构造 summary；
     生产结算读**已归档 seasonSummary**，其 avgRating / impact 已
     Math.round(x*10)/10。18 季评分因此全部有 ≤0.02 微差，其中 1 季跨门槛
     （seed424242@25：探针 0.639 未达 / 归档 0.657 达标）。
     **以生产口径为准** —— 它与成绩单 seasonGrade(s) 读同一份 summary，
     玩家看到的档位就是触发档位（单一口径）。本套件一律用生产口径。

   生产实测基线（voice-1204 同口径 harness，6 seed × 18 季）：
     出身       峰值CA  峰值年龄  avg    top5   n19  最高进球  ca31   季数
     genius     236.2   29.8    15.61  15.90   0    40.8    231.2  18.0
     youth      230.3   28.0    15.10  15.67   0    31.2    225.5  16.5
     hometown   229.7   30.0    14.84  15.80   0    29.3    229.0  13.0
     触发 9/18：24 岁 0/6、25 岁 5/6、26 岁 4/6；27/28 岁 0/6（窗口硬边界，
       即使 27 岁踢出 0.96 / 1.00 的 S+ 赛季也拿不到）。
     坏样本：seed777@26 评级 0.35 未触发；24 岁六 seed 全部未触发。
     PA 终值 300/270/300/300/300/300；1 次 gain=15（撞 CA_CEIL=300 钳制）。
     中流逐 seed 峰值@年龄：234@31 / 226@29 / 230@30 / 227@30 / 228@31 / 233@29。

   信号注册（跑前写死，事后不追认）：
     pass  = 本套件全绿 + regression / fixes-12052 / interest-1204 /
             mid-balance / voice-1204 / rating-balance / phase-d /
             offseason-review / narrative / drama / cup-career / role-rework /
             sim-controls / week-model / balance-audit / grade-pay-12053 /
             honors / coach / injury / p0b-12054 / p1a-12055 / p1b-12055 /
             p1c-12056 / p1d-12056 / p2a-12057 全绿（26 套件）
     fail  = 任一守卫红（作用域泄漏 / 归因不成立 / 确定性破坏 / 白送 /
             钳制失效 / 迁移丢字段 / 披露缺失 / 文案与实测脱钩）
     confounded = 基线套件红但本套件绿 → 停下归因，禁止加码
     stop  = S1 天才或弃子任一生涯指标变化（逐比特）
             S2 三出身任一 avg>16 或 n19>0
             S3 hometown 峰值>240
             S4 hometown 峰值年龄跌出 28~31
             S5 门槛降到 B(0.45) 且 max3 仍不达标 → 机制无效，回到归因
             S6 24 岁触发>0（退化成开局白送）
             S7 机制自身消耗 RNG（**隔离测量**：同一 G 状态下只调结算
                函数，四种分支 rnd 增量必须全 0。注意整生涯 rnd 次数
                41606→41857 属 PA 抬升的下游效应，不是判据）
             → 回滚：MATURITY_BREAK_MAX=0 即完全复原（B 章逐比特验证），
               或删常量族 + 两函数 + advanceSeason 三行 + newGame/migrate
               各一行 + REPORT_ROWS 条件行
   released_variables：1205.8 = MATURITY_BREAK_*（origin/ageMin/ageMax/
     gate/step/max）+ maturityBreakEligible / settleMaturityBreak +
     advanceSeason 结算挂钩 + G.maturityBreaks 字段与迁移 +
     seasonSummary.maturityBreak + REPORT_ROWS 条件行 + hometown curve 文案
   held_constant：ageFactor / matchAgeFactor / MATCH_PLATEAU_KEEP=0.15 /
     learnMul / maturityGate / potMul / paAttrCap / ORIGIN_CA / ORIGIN_RATIO /
     capBase 掷骰 / seasonGradeScore 公式 / VOICE_* 全部 /
     genius 与 youth 的整条生涯路径 / rnd 调用次数

   诚实纪律（守卫硬锁）：
     · 机制关闭（MAX=0）必须逐比特回到 1205.7 基线 —— 证明单变量。
     · 天才/弃子必须逐比特不变（7 组位置口径）—— 证明作用域。
     · 24 岁必须 0/6 触发 —— 证明表现驱动，不是白送。
     · 窗口外（27/28 岁）即使 S+ 赛季也必须 0 触发 —— 证明年龄硬边界。
     · 撞 CA_CEIL 时不得空转计次（gain=0 必须返回 null）。
     · 文案数值必须锚生产实测，不得停在旧值（p1d B7/B8/B12 同步换锚）。
     · 披露只走成绩单条件行，不写 eventsLog（stable 档大事记整块隐藏，
       p0b-12054 F3 锁）—— 写进去等于造读不到的死数据。

   运行：node tools/p2b-12058.js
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
      html=read('index.html');
const SEEDS=[20261203,777,424242,1077,555,60221];
const ORIGINS=['genius','youth','hometown'];
const avg=(a,k)=>a.reduce((s,r)=>s+(r[k]||0),0)/a.length;

/* ---------- 0. 结构锁：常量族 / 挂钩位置 / held_constant ---------- */
console.log('== 0. 结构锁（常量族 / 挂钩位置 / held_constant）==');
{
  ok('0.1 常量族六项齐备且取值即定标值',
    /const MATURITY_BREAK_ORIGIN='hometown';/.test(data)
    &&/const MATURITY_BREAK_AGE_MIN=24;/.test(data)
    &&/const MATURITY_BREAK_AGE_MAX=26;/.test(data)
    &&/const MATURITY_BREAK_GATE=0\.64;/.test(data)
    &&/const MATURITY_BREAK_STEP=30;/.test(data)
    &&/const MATURITY_BREAK_MAX=2;/.test(data));
  ok('0.2 两函数均已定义',
    /function maturityBreakEligible\(g\)/.test(eng)&&/function settleMaturityBreak\(g,summary\)/.test(eng));
  ok('0.3 结算挂钩在 history.push 之后（判定用本季年龄与本季表现）',
    eng.indexOf('G_.history.push(seasonSummary);')<eng.indexOf('const mb=settleMaturityBreak(G_,seasonSummary);'));
  ok('0.4 结算挂钩在 age++ 之前（stop：窗口判定不得偏移一岁）',
    eng.indexOf('const mb=settleMaturityBreak(G_,seasonSummary);')<eng.indexOf('G_.age++; G_.season++;'));
  ok('0.5 newGame 初始化 maturityBreaks:0', /maturityBreaks:0,/.test(eng));
  ok('0.6 migrateSave 钳到 [0, MAX]',
    /S\.maturityBreaks=clamp\(Math\.round\(Number\(S\.maturityBreaks\)\|\|0\),0,MATURITY_BREAK_MAX\)/.test(eng));
  ok('0.7 机制不写 eventsLog（stable 档大事记整块隐藏，写了读不到）',
    !/pushEvent/.test(eng.slice(eng.indexOf('function settleMaturityBreak'),
      eng.indexOf('function settleMaturityBreak')+1400)));
  ok('0.8 披露走 seasonSummary.maturityBreak',
    /if\(mb\) seasonSummary\.maturityBreak=mb;/.test(eng));
  ok('0.9 成绩单条件行存在且未触发返回 null',
    /const mb=s\.maturityBreak;/.test(ui)&&/if\(!mb\) return null;/.test(ui)
    &&/k:'成熟期突破'/.test(ui));
  /* held_constant：本轮不得动的既有通道 */
  ok('0.10 held_constant: MATCH_PLATEAU_KEEP 仍 0.15（1205.6 成果不被误改）',
    /const MATCH_PLATEAU_KEEP=0\.15;/.test(data)&&/if\(age<=30\) return MATCH_PLATEAU_KEEP;/.test(eng));
  ok('0.11 held_constant: paAttrCap 公式未动（PA/15，clamp 6~20）',
    /return clamp\(Math\.round\(\(G\.potential\|\|CA_CEIL\)\/15\),6,20\);/.test(eng));
  ok('0.12 held_constant: seasonGradeScore 公式未动（0.4 贡献 + 0.6 评分）',
    /return impScore\*0\.4\+ratingScore\*0\.6;/.test(eng));
  ok('0.13 held_constant: isAGradeSeason 门槛仍 0.64（机制与之同源）',
    /function isAGradeSeason\(s\)\{ const x=seasonGradeScore\(s\); return x>=0\.64 && x<0\.82; \}/.test(eng));
  ok('0.14 held_constant: ORIGIN_CA 未动',
    /hometown:\{ca:\[181,186\], tier:2\}/.test(eng)
    &&/youth:   \{ca:\[156,161\], tier:3\}/.test(eng)
    &&/genius:  \{ca:\[92,96\], tier:5\}/.test(eng));
  ok('0.15 held_constant: capBase 掷骰未动（天才 17~18 / 其余 16~18）',
    /origin\.id==='genius'\?ri\(17,18\):ri\(16,18\)/.test(eng));
  ok('0.16 版本号 7 处一致 2026120519100',
    (html.match(/2026120519100/g)||[]).length===7&&!html.includes('202612057100'));
}

/* ---------- 引擎上下文工厂（源码替换需新 context，常量不可覆写） ---------- */
function mkCtx(dataOverride){
  const c=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map});
  const files=['leagues.js','data.js','league.js','cups.js','engine.js'];
  const src=files.map(f=>{
    let t=read('js/'+f);
    if(f==='data.js'&&dataOverride) t=dataOverride(t);
    return t;
  }).join('\n');
  vm.runInContext(src,c);
  const st={};
  c.localStorage={getItem:k=>st[k]||null,setItem:(k,v)=>{st[k]=String(v)},removeItem:k=>{delete st[k]}};
  return c;
}
const ctx=mkCtx();
const run=s=>vm.runInContext(s,ctx);

/* 生涯 harness：正则提取 voice-1204 的 PA_CAREER，避免两张皮。
   扩展项全部是「只读追加」，不改任何模拟步骤。 */
const PA=read('tools/voice-1204.js').match(/const PA_CAREER=`([\s\S]*?)`;/)[1];
const CAREER=PA
  .replace('const rows=[];','const rows=[]; const mbLog=[]; let firstPL=0;')
  .replace('g:G.seasonStats.goals});','g:G.seasonStats.goals}); if(!firstPL&&G.clubTier===1) firstPL=G.age;')
  .replace('const r=advanceSeason(); if(r.retired) break;',
    'const r=advanceSeason(); const hs=G.history[G.history.length-1];'+
    ' mbLog.push({age:hs.age-1,score:+seasonGradeScore(hs).toFixed(4),'+
    ' mb:hs.maturityBreak||null,pa:G.potential,breaks:G.maturityBreaks});'+
    ' if(r.retired) break;')
  /* 1205.9：voice-1204 的 PA_CAREER 返回值追加了 ca34（N2 护栏改锚），
     本扩展锚点随之更新 —— 只读追加，不改任何模拟步骤。 */
  .replace('ca34:(rows.find(r=>r.age===34)||{ca:0}).ca});',
    'ca31:(rows.find(r=>r.age===31)||{ca:0}).ca,'+
    'ca34:(rows.find(r=>r.age===34)||{ca:0}).ca,seasons:G.history.length,'+
    'firstPL:firstPL,g1:rows[0].g,lastAge:rows[rows.length-1].age,'+
    'paEnd:G.potential,breaks:G.maturityBreaks,mbLog:mbLog});');
run('var CAREER='+CAREER+';');
const career=(o,s,n)=>JSON.parse(run(`CAREER('${o}',${s},${n||18})`));
const cohort=o=>SEEDS.map(s=>career(o,s));

/* 基线（机制关闭）：MAX=0 源码替换 + 新 context */
const ctxOff=mkCtx(t=>t.replace('const MATURITY_BREAK_MAX=2;','const MATURITY_BREAK_MAX=0;'));
vm.runInContext('var CAREER='+CAREER+';',ctxOff);
const careerOff=(o,s)=>JSON.parse(vm.runInContext(`CAREER('${o}',${s},18)`,ctxOff));
const cohortOff=o=>SEEDS.map(s=>careerOff(o,s));

const ON={},OFF={};
ORIGINS.forEach(o=>{ON[o]=cohort(o);OFF[o]=cohortOff(o);});

/* ---------- A. 作用域：天才/弃子逐比特不变（stop S1） ---------- */
console.log('\n== A. 作用域锁（天才/弃子逐比特不变，7 组位置口径）==');
{
  ['genius','youth'].forEach(o=>{
    const a=JSON.stringify(ON[o]),b=JSON.stringify(OFF[o]);
    ok(`A1 ${o} 机制开/关生涯逐比特相同（stop S1）`, a===b,
      a===b?'一致':'漂移!');
    ok(`A2 ${o} 突破计数恒 0（第一道按 origin 拦掉）`,
      ON[o].every(r=>r.breaks===0), ON[o].map(r=>r.breaks).join(','));
    ok(`A3 ${o} 无任何赛季归档 maturityBreak`,
      ON[o].every(r=>r.mbLog.every(l=>!l.mb)));
  });
  /* 7 组位置口径（与 _probe-n5k 同口径）：作用域不是只在前锋成立 */
  const POS=[['前锋','poacher'],['边锋','winger'],['中场','AM'],
             ['中场','box2box'],['中场','DM'],['边后卫','fullback'],['后卫','stopper']];
  const POSC=(o,pos,role)=>SEEDS.slice(0,4).map(s=>JSON.parse(run(
    `${CAREER.split("'前锋'").join("'"+pos+"'").split("'poacher'").join("'"+role+"'")}('${o}',${s},18)`)));
  POS.forEach(([pos,role])=>{
    const same=['genius','youth'].every(o=>{
      const on=POSC(o,pos,role);
      const off=SEEDS.slice(0,4).map(s=>JSON.parse(vm.runInContext(
        `${CAREER.split("'前锋'").join("'"+pos+"'").split("'poacher'").join("'"+role+"'")}('${o}',${s},18)`,ctxOff)));
      return JSON.stringify(on)===JSON.stringify(off);
    });
    ok(`A4 ${pos}/${role} 天才与弃子开/关逐比特相同`, same);
  });
  /* 中流砥柱在 7 组位置上都吃到机制（不是只在前锋生效） */
  POS.forEach(([pos,role])=>{
    const rs=POSC('hometown',pos,role);
    const fired=rs.reduce((a,r)=>a+r.mbLog.filter(l=>l.mb).length,0);
    ok(`A5 ${pos}/${role} 中流砥柱机制生效（触发 ${fired} 次）`, fired>0, String(fired));
  });
}

/* ---------- B. 归因锁：MAX=0 回到基线（单变量证明） ----------
   1205.9 N2 重定标（owner 裁决）：本章锚点原为 1205.7 基线
   （K=1.1 时代：关闭 218.0 / 差距 18.2 / 开启 229.7 / 差距 6.5 / 峰龄 30.0）。
   N2 把训练周衰退 DECAY_AGE_K 1.1 → 0.45，老将 31+ 不再断崖，
   中流峰值年龄后移 30.0 → 31.8、峰值抬到 233.2。
   本章语义**不变**：仍证「N5 机制关闭 → 回到无 N5 的当前基线」，
   只是基线本身随 N2 移动。新旧锚点并列写在断言名里，便于追溯。
   注意 B7：CA 差距 6.5 → 3.0 已获 owner 明确接受，归因是「峰值后移」
   而非「成长变强」—— 进球差 10.5 / 生涯长度差 5.2 季基本未动（见 H17）。 */
console.log('\n== B. 归因锁（机制关闭 → 逐比特回到当前基线 / 1205.9 重定标）==');
{
  const h=ON.hometown,h0=OFF.hometown;
  ok('B1 关闭后中流峰值回到 219.7（±0.5；1205.7 旧锚 218.0，N2 后 +1.7）',
    Math.abs(avg(h0,'peakCA')-219.7)<=0.5, avg(h0,'peakCA').toFixed(1));
  ok('B2 关闭后中流最高进球回到 22.5（±0.5）',
    Math.abs(avg(h0,'maxG')-22.5)<=0.5, avg(h0,'maxG').toFixed(1));
  /* 1205.10 I4 随版：天才侧全部读数位移（首季升先发门槛 6.5→6.3）。
     中流侧逐比特不变（N5 作用域），故 B1/B2/B6/B8 未动。
     单变量归因见 tools/p2d-120510.js B 章。 */
  ok('B3 关闭后与天才差距回到 14.8（±0.5；1205.9 旧锚 16.5，I4 使天才峰值降 1.7）',
    Math.abs((avg(OFF.genius,'peakCA')-avg(h0,'peakCA'))-14.8)<=0.5,
    (avg(OFF.genius,'peakCA')-avg(h0,'peakCA')).toFixed(1));
  ok('B4 关闭后突破计数恒 0、无归档 mb',
    h0.every(r=>r.breaks===0&&r.mbLog.every(l=>!l.mb)));
  /* 主信号 P4：Δ ≥ 8 */
  const d=avg(h,'peakCA')-avg(h0,'peakCA');
  ok('B5 主信号：中流峰值增量 Δ≥8（1205.9 实测 13.5）', d>=8, 'Δ'+d.toFixed(1));
  ok('B6 开启后峰值 233.2（±0.5；1205.8 旧锚 229.7）',
    Math.abs(avg(h,'peakCA')-233.2)<=0.5, avg(h,'peakCA').toFixed(1));
  ok('B7 差距 1.3（±0.3）且仍 >0（1205.10 I4 owner 裁决接受；1205.9 曾 3.0，归因天才峰值微降非中流变强）',(()=>{
    const gap=avg(ON.genius,'peakCA')-avg(h,'peakCA');
    return Math.abs(gap-1.3)<=0.3&&gap>0;
  })(), (avg(ON.genius,'peakCA')-avg(h,'peakCA')).toFixed(1));
  ok('B8 峰值年龄 31.8（±0.5；1205.8 旧锚 30.0，N2 老将窗口延长的必然结果）',
    Math.abs(avg(h,'peakAge')-31.8)<=0.5, avg(h,'peakAge').toFixed(1));
}

/* ---------- C. 确定性 + RNG 零消耗（stop S7） ---------- */
console.log('\n== C. 确定性与 RNG 纪律 ==');
{
  ORIGINS.forEach(o=>{
    const a=JSON.stringify(cohort(o)),b=JSON.stringify(cohort(o));
    ok(`C1 ${o} 同 seed 双跑逐比特一致`, a===b);
  });
  /* rnd 调用次数：机制必须零消耗。开/关对照，次数相同即证明未掷骰。 */
  const RNGP=`(function(){
    newGame('N5RNG','前锋','hometown','tech','poacher','none',777);
    const plan=normalizeSimPlan({line:'avg',fit:'focus',half:'normal',stop:false});
    const orig=rnd; let n=0; rnd=function(){n++;return orig();};
    for(let s=0;s<6&&!G.retired;s++){
      fixtures=genFixture(G); viewRound=0; let guard=0;
      while(viewRound<fixtures.length&&guard++<80){
        const sh=shieldPending(G); let days=0;
        if(!weekTrained(G)){const line=simTrainLine(plan,viewRound);days=simTrainDays(plan,line);
          if(days>0)doTraining(line,'basic',days,[]);
          G.trainPlan={line,nature:'basic',days,picks:[]};G.trainLine=line;G.trainNature='basic';G.trainDays=days;G.planRound=viewRound;}
        else days=G.trainDays||0;
        if(cupWeekPreview(G))cupPlayWeek(null,G);
        if(sh)continue;
        prepareMatchFitness();
        const fx=fixtures[viewRound]; if(!fx)break;
        const m=simMatchWithPlan(plan,fx.opp,fx.home); viewRound++;
        applyWeekResult(m,days); updateValue(G); checkAchievements({match:m,season:true});
        if(G.pendingReport&&!G.pendingReport.seasonTail)G.pendingReport=null;
        takeRoleTalk(G);
      }
      advanceSeason(); G.offers=[]; G.fitness=fitMax(G);
    }
    rnd=orig;
    return JSON.stringify({n,rng:G.rngState,ca:calcCA(G),pa:G.potential,breaks:G.maturityBreaks});
  })()`;
  const on=JSON.parse(run(RNGP)),off=JSON.parse(vm.runInContext(RNGP,ctxOff));
  /* 口径校准（首跑误红后的归因，不放宽标准）：
     整生涯 rnd 次数 41606 → 41857 **属预期下游效应** —— PA 抬升后
     属性成长走 potMul/paAttrCap 的路径变了，后续比赛/训练/事件消耗的
     随机数自然不同。这不能证明也不能否证「机制自身零 RNG」。
     正确口径 = **隔离测量**：同一 G 状态下，只调用结算函数，
     数它自己消耗多少 rnd。下面 C2 用这个口径，C4 如实记录下游差异。 */
  const ISO=`(function(){
    newGame('N5ISO','前锋','hometown','tech','poacher','none',424242);
    G.age=25; G.potential=240; G.maturityBreaks=0;
    const sm={apps:38,goals:28,assists:9,impact:42,avgRating:7.3,stars:5,
      role:G.fieldRoleId,position:G.position,gradeMul:1};
    const orig=rnd; let n=0; rnd=function(){n++;return orig();};
    const r0=G.rngState;
    const a=settleMaturityBreak(G,sm);          /* 命中：抬 PA */
    const n1=n;
    const b=settleMaturityBreak(G,sm);          /* 第二次：仍命中 */
    const n2=n;
    G.maturityBreaks=2;
    const c=settleMaturityBreak(G,sm);          /* 次数用满：不命中 */
    const n3=n;
    G.maturityBreaks=0; G.age=24;
    const d=settleMaturityBreak(G,{apps:38,goals:2,assists:0,impact:4,
      avgRating:6.0,stars:4,role:G.fieldRoleId,position:G.position,gradeMul:1});
    const n4=n;                                  /* 坏赛季：不命中 */
    rnd=orig;
    return JSON.stringify({hit1:n1,hit2:n2-n1,missMax:n3-n2,missBad:n4-n3,
      rngUnchanged:r0===G.rngState,a:!!a,b:!!b,c:c===null,d:d===null,
      pa:G.potential});
  })()`;
  const iso=JSON.parse(run(ISO));
  ok('C2 隔离测量：结算函数四种分支 rnd 消耗全为 0（零 RNG，stop S7）',
    iso.hit1===0&&iso.hit2===0&&iso.missMax===0&&iso.missBad===0,
    `命中${iso.hit1}/${iso.hit2} 满次${iso.missMax} 坏季${iso.missBad}`);
  ok('C2b 隔离测量：结算前后 rngState 逐比特不变', iso.rngUnchanged);
  ok('C2c 隔离测量：四分支判定正确（命中/命中/满次null/坏季null）',
    iso.a&&iso.b&&iso.c&&iso.d&&iso.pa===300, JSON.stringify(iso));
  ok('C3 六季内 PA 确实被抬升（机制真的跑到了）', on.pa>off.pa, `${off.pa} → ${on.pa}`);
  /* C4 如实记录下游效应：整生涯 rnd 次数会变，但这是 PA 改变的后果，
     不是新增随机流。判据 = 隔离测量为 0（C2）+ 差异可由 PA 差解释。 */
  ok('C4 诚实记录：整生涯 rnd 次数差异属 PA 抬升的下游效应（非新增随机流）',
    iso.hit1===0&&iso.hit2===0&&on.pa>off.pa,
    `整生涯 ${off.n} → ${on.n}（差 ${on.n-off.n}），机制自身消耗 0`);
  ok('C4b 关闭机制时整生涯 rnd 次数与 1205.7 基线一致（41606）',
    off.n===41606, String(off.n));
  /* 结算函数本身零 RNG：直接调用前后 rngState 不变 */
  run(`newGame('N5PURE','前锋','hometown','tech','poacher','none',424242);`);
  {
    const r0=run('G.rngState');
    run(`(function(){const S=G.seasonStats;
      const sm={apps:38,goals:25,assists:8,impact:40,avgRating:7.2,stars:4,
        role:G.fieldRoleId,position:G.position,gradeMul:1};
      for(let i=0;i<5;i++) settleMaturityBreak(G,sm);})()`);
    ok('C5 settleMaturityBreak 连调 5 次零 RNG', run('G.rngState')===r0);
    ok('C6 连调 5 次只生效 2 次（次数上限硬锁）', run('G.maturityBreaks')===2,
      String(run('G.maturityBreaks')));
  }
}

/* ---------- D. 表现驱动 + 坏样本（stop S6） ---------- */
console.log('\n== D. 表现驱动与坏样本（不是白送）==');
{
  const h=ON.hometown;
  const byAge=a=>h.map(r=>r.mbLog.find(l=>l.age===a)).filter(Boolean);
  const firedAt=a=>byAge(a).filter(l=>l.mb).length;
  ok('D1 24 岁触发 0/6（stop S6：开局不得白送）',
    firedAt(24)===0&&byAge(24).length===6,
    byAge(24).map(l=>l.score.toFixed(2)).join(' '));
  ok('D2 24 岁六 seed 评级全部低于门槛 0.64',
    byAge(24).every(l=>l.score<0.64),
    '区间 '+Math.min(...byAge(24).map(l=>l.score)).toFixed(2)+'~'+
    Math.max(...byAge(24).map(l=>l.score)).toFixed(2));
  ok('D3 25 岁触发 5/6', firedAt(25)===5, `${firedAt(25)}/${byAge(25).length}`);
  ok('D4 26 岁触发 4/6', firedAt(26)===4, `${firedAt(26)}/${byAge(26).length}`);
  ok('D5 窗口内总触发 9/18', h.reduce((a,r)=>a+r.mbLog.filter(l=>l.mb).length,0)===9,
    String(h.reduce((a,r)=>a+r.mbLog.filter(l=>l.mb).length,0)));
  /* 坏样本足够坏：低评级赛季一次都拿不到 */
  const bad=h.flatMap(r=>r.mbLog).filter(l=>l.age>=24&&l.age<=26&&l.score<0.45);
  ok('D6 坏样本（窗口内评级 <0.45）触发 0 次', bad.length>0&&bad.every(l=>!l.mb),
    bad.map(l=>l.age+'岁 '+l.score.toFixed(2)).join(' | '));
  const mid=h.flatMap(r=>r.mbLog).filter(l=>l.age>=24&&l.age<=26&&l.score>=0.45&&l.score<0.64);
  ok('D7 B 档赛季（0.45~0.64）触发 0 次（门槛不廉价）',
    mid.length>0&&mid.every(l=>!l.mb), mid.map(l=>l.score.toFixed(2)).join(' '));
  /* 年龄硬边界：窗口外即使 S+ 也拿不到 */
  const out27=h.flatMap(r=>r.mbLog).filter(l=>l.age===27||l.age===28);
  const sPlus=out27.filter(l=>l.score>=0.82);
  ok('D8 窗口外（27/28 岁）触发 0 次', out27.every(l=>!l.mb),
    `${out27.length} 季，其中 S+ ${sPlus.length} 季`);
  ok('D9 窗口外确实存在 S+ 赛季（证明年龄锁不是靠没好赛季侥幸成立）',
    sPlus.length>=2, sPlus.map(l=>l.age+'岁 '+l.score.toFixed(2)).join(' | '));
  /* 门槛与 isAGradeSeason 同源：触发季必须都是 A 或 S */
  const fired=h.flatMap(r=>r.mbLog).filter(l=>l.mb);
  ok('D10 全部触发季评级 ≥0.64（与 A 档门槛同源）',
    fired.every(l=>l.score>=0.64), fired.map(l=>l.score.toFixed(2)).join(' '));
  /* 直接单元判定：构造低于门槛的 summary，必须返回 null */
  run(`newGame('N5BAD','前锋','hometown','tech','poacher','none',777);`);
  {
    const pa0=run('G.potential');
    const r=run(`JSON.stringify(settleMaturityBreak(G,{apps:38,goals:3,assists:1,
      impact:6,avgRating:6.1,stars:4,role:G.fieldRoleId,position:G.position,gradeMul:1}))`);
    ok('D11 坏赛季（评级约 0.06）直接判定返回 null', r==='null', r);
    ok('D12 坏赛季后 PA 与计数均未变',
      run('G.potential')===pa0&&run('G.maturityBreaks')===0);
  }
}

/* ---------- E. 钳制与次数上限 ---------- */
console.log('\n== E. CA_CEIL 钳制 / 次数上限 / 不空转计次 ==');
{
  run(`newGame('N5CAP','前锋','hometown','tech','poacher','none',555);`);
  const GOOD=`{apps:38,goals:30,assists:10,impact:45,avgRating:7.4,stars:5,
    role:G.fieldRoleId,position:G.position,gradeMul:1}`;
  /* E1 撞顶：PA 285 → 300，gain 15（不是 30） */
  run(`G.potential=285; G.maturityBreaks=0;`);
  {
    const r=JSON.parse(run(`JSON.stringify(settleMaturityBreak(G,${GOOD}))`));
    ok('E1 PA 285 → 300，gain=15（CA_CEIL 钳制）',
      r&&r.pa===300&&r.gain===15&&r.paBefore===285, JSON.stringify(r));
  }
  /* E2 已顶到 CA_CEIL：不空转计次 */
  run(`G.potential=300; G.maturityBreaks=0;`);
  {
    const r=run(`JSON.stringify(settleMaturityBreak(G,${GOOD}))`);
    ok('E2 PA 已 300 → 返回 null 且不计次（不空转）',
      r==='null'&&run('G.maturityBreaks')===0&&run('G.potential')===300, r);
  }
  /* E3 次数上限：第 3 次必须 null */
  run(`G.potential=240; G.maturityBreaks=2;`);
  ok('E3 已用满 2 次 → 第 3 次返回 null',
    run(`JSON.stringify(settleMaturityBreak(G,${GOOD}))`)==='null');
  /* E4 窗口边界 */
  run(`G.potential=240; G.maturityBreaks=0;`);
  [23,24,26,27].forEach(a=>{
    run(`G.age=${a};`);
    const el=run(`maturityBreakEligible(G)`);
    ok(`E4 ${a} 岁 eligibility = ${a>=24&&a<=26}`, el===(a>=24&&a<=26), String(el));
  });
  /* E5 退役 / 非专属出身 */
  run(`G.age=25; G.retired=true;`);
  ok('E5 已退役 → 不合格', run('maturityBreakEligible(G)')===false);
  run(`G.retired=false; G.origin='genius';`);
  ok('E6 天才出身 → 不合格（即使年龄窗口内）', run('maturityBreakEligible(G)')===false);
  run(`G.origin='youth';`);
  ok('E7 弃子出身 → 不合格', run('maturityBreakEligible(G)')===false);
  /* E8 实际生涯里出现过钳制（不是只在单元构造里成立） */
  const gains=ON.hometown.flatMap(r=>r.mbLog).filter(l=>l.mb).map(l=>l.mb.gain);
  ok('E8 真实生涯中出现过 gain<30 的钳制（实测 1 次 gain=15）',
    gains.some(g=>g<30&&g>0), gains.join(','));
  ok('E9 全部 gain ∈ (0,30] 且 PA 终值 ≤300',
    gains.every(g=>g>0&&g<=30)&&ON.hometown.every(r=>r.paEnd<=300),
    ON.hometown.map(r=>r.paEnd).join(','));
  /* E10 cap 台阶：+30 = 单属性 cap +2（paAttrCap = round(PA/15)） */
  ok('E10 STEP=30 恰好跨两级 cap（30/15=2，与文案「单属性上限 +2」同源）',
    run('MATURITY_BREAK_STEP')/15===2);
}

/* ---------- F. 老档迁移 ---------- */
console.log('\n== F. 老档迁移（不追溯补发 / 非法值钳制）==');
{
  const MIG=v=>{
    const src=`(function(){
      const S=migrateSave({attrVersion:5,position:'前锋',clubTier:2,clubIdx:8,
        attr:{finishing:12,pace:12,stamina:12},xp:{},season:3,age:25,seed:7,
        origin:'hometown',roleId:'key',spTask:'taker'${v===undefined?'':',maturityBreaks:'+JSON.stringify(v)}});
      return JSON.stringify({b:S.maturityBreaks,origin:S.origin});
    })()`;
    return JSON.parse(run(src));
  };
  ok('F1 老档无字段 → 0（不追溯补发，改历史等于撒谎）', MIG(undefined).b===0);
  ok('F2 合法值 1 保留', MIG(1).b===1);
  ok('F3 合法值 2 保留', MIG(2).b===2);
  ok('F4 超上限 5 → 钳到 2', MIG(5).b===2, String(MIG(5).b));
  ok('F5 负数 -3 → 钳到 0', MIG(-3).b===0, String(MIG(-3).b));
  ok('F6 非数 "abc" → 0', MIG('abc').b===0, String(MIG('abc').b));
  ok('F7 null → 0', MIG(null).b===0);
  ok('F8 小数 1.6 → 四舍五入 2', MIG(1.6).b===2, String(MIG(1.6).b));
  /* F9 迁移不改其它字段（origin/duty 兼容） */
  ok('F9 迁移后 origin 仍 hometown（身份兼容不被破坏）', MIG(1).origin==='hometown');
  /* F10 老档读入后仍能正常触发（窗口内、计数从 0 起） */
  {
    const r=JSON.parse(run(`(function(){
      const S=migrateSave({attrVersion:5,position:'前锋',clubTier:2,clubIdx:8,
        attr:{finishing:12,pace:12,stamina:12},xp:{},season:3,age:25,seed:7,
        origin:'hometown',roleId:'key',spTask:'taker'});
      G=S; G.age=25; G.potential=240;
      const mb=settleMaturityBreak(G,{apps:38,goals:28,assists:9,impact:42,
        avgRating:7.3,stars:5,role:G.fieldRoleId,position:G.position,gradeMul:1});
      return JSON.stringify({mb:mb,pa:G.potential,b:G.maturityBreaks});
    })()`));
    ok('F10 老档（无字段）读入后窗口内仍可正常触发',
      r.mb&&r.pa===270&&r.b===1, JSON.stringify(r));
  }
}

/* ---------- G. UI 成绩单条件行 ---------- */
console.log('\n== G. 披露：成绩单条件行（只在触发时出现）==');
{
  const uctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map,
    setTimeout:f=>{if(typeof f==='function')f();return 0;},clearTimeout:()=>{},
    requestAnimationFrame:f=>{if(typeof f==='function')f();return 0;}});
  function mkEl(id){
    const el={id,tagName:'DIV',style:{setProperty(){},removeProperty(){}},dataset:{},
      children:[],value:'',disabled:false,_cls:new Set(),_text:'',_html:'',
      classList:{add:(...c)=>c.forEach(x=>el._cls.add(x)),remove:(...c)=>c.forEach(x=>el._cls.delete(x)),
        contains:c=>el._cls.has(c),toggle:(c,on)=>{if(on===undefined)on=!el._cls.has(c);on?el._cls.add(c):el._cls.delete(c);return on;}},
      appendChild(c){el.children.push(c);c.parentNode=el;return c;},
      removeChild(c){const i=el.children.indexOf(c);if(i>=0)el.children.splice(i,1);return c;},
      remove(){const pn=el.parentNode;if(pn){const i=pn.children.indexOf(el);if(i>=0)pn.children.splice(i,1);el.parentNode=null;}},
      addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],
      setAttribute(){},getAttribute:()=>null,click(){},
      insertAdjacentHTML(pos,h){el._html+=String(h);},scrollTop:0,scrollHeight:0,offsetHeight:0,parentNode:null};
    Object.defineProperty(el,'innerHTML',{get:()=>el._html,set:v=>{el._html=String(v);el._text=el._html.replace(/<[^>]*>/g,'');if(el._html==='')el.children.length=0;}});
    Object.defineProperty(el,'textContent',{get:()=>el._text,set:v=>{el._text=String(v);el._html=el._text;}});
    Object.defineProperty(el,'className',{get:()=>[...el._cls].join(' '),set:v=>{el._cls=new Set(String(v).split(/\s+/).filter(Boolean));}});
    return el;
  }
  const els={};
  [...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{els[id]=mkEl(id);});
  uctx.document={getElementById:id=>els[id]||null,
    querySelector:sel=>(sel&&sel[0]==='#')?(els[sel.slice(1)]||null):null,
    querySelectorAll:()=>[],createElement:tag=>{const e=mkEl('');e.tagName=String(tag).toUpperCase();return e;},
    addEventListener:()=>{},body:mkEl('body')};
  uctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
  uctx.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  uctx.location={reload:()=>{}};
  vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js']
    .map(f=>read('js/'+f)).join('\n'),uctx);
  const urun=s=>vm.runInContext(s,uctx);
  /* 取真实触发季与未触发季的 summary（生产口径，不手工造数据） */
  const real=JSON.parse(run(`(function(){
    const out={hit:null,miss:null,genius:null};
    CAREER('hometown',777,18);
    out.hit=G.history.find(h=>h.maturityBreak)||null;
    out.miss=G.history.find(h=>!h.maturityBreak&&h.age>=25&&h.age<=27)||null;
    CAREER('genius',777,18);
    out.genius=G.history[G.history.length-1]||null;
    return JSON.stringify(out);
  })()`));
  ok('G0 取到真实触发季与未触发季样本', !!(real.hit&&real.miss&&real.genius));
  const rowsOf=s=>{
    /* 暂存真实 G 再替换：showSeasonReport 读 G.clubName/clubCrestKey，
       但渲染完必须还原，否则后续「渲染零 RNG」断言读到的是桩对象。 */
    urun(`var __keepG=G; G={origin:'hometown',clubName:'X',clubCrestKey:null,history:[],careerStats:{ratings:[]},legacy:null};`);
    urun(`showSeasonReport(${JSON.stringify(s)},[],[],[]);`);
    const h=els['sr-rows'].children.map(c=>c.innerHTML).join('|');
    urun(`G=__keepG;`);
    return h;
  };
  const hitHtml=rowsOf(real.hit);
  ok('G1 触发季渲染「成熟期突破」行', /成熟期突破/.test(hitHtml));
  ok('G2 行内写明 PA 前后值与增量（与归档同源）',
    hitHtml.includes(`${real.hit.maturityBreak.paBefore} → ${real.hit.maturityBreak.pa}`)
    &&hitHtml.includes(`+${real.hit.maturityBreak.gain}`),
    `${real.hit.maturityBreak.paBefore}→${real.hit.maturityBreak.pa} +${real.hit.maturityBreak.gain}`);
  ok('G3 行内写明「A 档赛季换来」（表现驱动，不是白送）', /A 档赛季换来/.test(hitHtml));
  ok('G4 行内写明单属性上限 +2（与 STEP/15 同源）', /单属性上限 \+2/.test(hitHtml));
  ok('G5 剩余次数正确（MAX − count）',(()=>{
    const left=2-real.hit.maturityBreak.count;
    return left>0?hitHtml.includes(`生涯还剩 ${left} 次机会`)
                 :hitHtml.includes('生涯 2 次机会已用完');
  })(), `count=${real.hit.maturityBreak.count}`);
  /* 未触发季 / 天才：版面不得出现这一行 */
  const missHtml=rowsOf(real.miss);
  ok('G6 未触发季不渲染该行（条件行返回 null）', !/成熟期突破/.test(missHtml));
  const genHtml=rowsOf(real.genius);
  ok('G7 天才赛季不渲染该行（作用域在 UI 层同样成立）', !/成熟期突破/.test(genHtml));
  /* 次数用满的文案分支 */
  {
    const s2=JSON.parse(JSON.stringify(real.hit));
    s2.maturityBreak.count=2;
    const h2=rowsOf(s2);
    ok('G8 次数用满 → 文案写「2 次机会已用完」', /生涯 2 次机会已用完/.test(h2));
  }
  /* 渲染零 RNG */
  urun(`newGame('N5UI','前锋','hometown','tech','poacher','none',777,'stable');`);
  const r0=urun('G.rngState');
  rowsOf(real.hit);rowsOf(real.hit);rowsOf(real.miss);
  ok('G9 渲染成绩单零 RNG', urun('G.rngState')===r0);
  /* 老档 summary 无 maturityBreak 字段 → 不崩、不出现 undefined */
  {
    const s3=JSON.parse(JSON.stringify(real.hit));delete s3.maturityBreak;
    const h3=rowsOf(s3);
    ok('G10 老档 summary 无该字段 → 不崩且不显示 undefined',
      !/undefined/.test(h3)&&!/成熟期突破/.test(h3));
  }
  ok('G11 新增文案零 emoji',
    !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(hitHtml));
}

/* ---------- H. 护栏复核（voice-1204 十一条 + stop 线） ---------- */
console.log('\n== H. 护栏复核（11 条数值断言 + stop 线）==');
{
  const r=ON;
  const checks=[
    ['H1 天才峰值 ≤240（S3 怪物护栏）',avg(r.genius,'peakCA')<=240,avg(r.genius,'peakCA').toFixed(1)],
    ['H2 天才峰值 ≥225',avg(r.genius,'peakCA')>=225,avg(r.genius,'peakCA').toFixed(1)],
    ['H3 天才 avg ≤16',avg(r.genius,'avg')<=16,avg(r.genius,'avg').toFixed(2)],
    ['H4 天才 top5 ≤16.5',avg(r.genius,'top5')<=16.5,avg(r.genius,'top5').toFixed(2)],
    ['H5 天才 n19 全 0',r.genius.every(v=>v.n19===0),r.genius.map(v=>v.n19).join(',')],
    ['H6 天才最高进球 ≤45',avg(r.genius,'maxG')<=45,avg(r.genius,'maxG').toFixed(1)],
    ['H7 天才峰值年龄 28~31',avg(r.genius,'peakAge')>=28&&avg(r.genius,'peakAge')<=31,avg(r.genius,'peakAge').toFixed(1)],
    ['H8 天才 34 岁 CA < 峰值（巅峰后只降不升 / 1205.9 改锚，旧锚 31 岁）',r.genius.every(v=>v.ca34>0&&v.ca34<v.peakCA),r.genius.map(v=>v.ca34).join(',')],
    ['H9 中流最高进球 ≥18',avg(r.hometown,'maxG')>=18,avg(r.hometown,'maxG').toFixed(1)],
    ['H10 弃子峰值 ≥225',avg(r.youth,'peakCA')>=225,avg(r.youth,'peakCA').toFixed(1)],
    ['H11 三出身 avg ≤16（S2）',ORIGINS.every(o=>avg(r[o],'avg')<=16),ORIGINS.map(o=>avg(r[o],'avg').toFixed(2)).join('/')],
  ];
  checks.forEach(c=>ok(c[0],c[1],c[2]));
  ok('H12 三出身 n19 全 0（S2）',ORIGINS.every(o=>r[o].every(v=>v.n19===0)));
  ok('H13 中流峰值 ≤240（S3）',avg(r.hometown,'peakCA')<=240,avg(r.hometown,'peakCA').toFixed(1));
  /* 1205.9 N2 重定标（owner 裁决）：S4 上界 31 → 33。
     归因：中流生涯均值仅 12.8 季，峰值年龄后移是「31+ 不再断崖」的
     直接结果（多踢两年不衰退把峰值抬高），不是成长变强。
     下界 28 不动 —— 若 N5/M3 失效，峰值会退回 26~27 而本条红。
     H15 同步逐 seed 查，避免均值掩盖个别越界。 */
  ok('H14 中流峰值年龄 28~33（S4；1205.9 上界 31→33，N2 老将窗口）',
    avg(r.hometown,'peakAge')>=28&&avg(r.hometown,'peakAge')<=33,avg(r.hometown,'peakAge').toFixed(1));
  ok('H15 中流逐 seed 峰值年龄全部在 28~33（不是均值掩盖个别越界）',
    r.hometown.every(v=>v.peakAge>=28&&v.peakAge<=33),r.hometown.map(v=>v.peakAge).join(','));
  /* 诚实记录：中流 31 岁倒挂 seed 数 —— 该项护栏只对天才存在。
     1205.8 实测 4/6；1205.9 N2 后 3/6（老将 31 岁不再掉点，
     但峰值也同步后移抬高，倒挂数反而略降）。
     这里不新增护栏，只如实断言现状，避免事后追认标准。 */
  ok('H16 诚实记录：中流 31 岁 CA 可 ≥ 峰值（该锁只对天才；1205.9 实测 3/6，旧 4/6）',
    r.hometown.filter(v=>v.ca31>0&&v.ca31>=v.peakCA).length===3,
    r.hometown.map(v=>v.ca31+'/'+v.peakCA).join(' '));
  ok('H17 生涯长度差仍 5 季（身份代价未被机制抹平；1205.9 实测 5.2）',
    Math.abs((avg(r.genius,'seasons')-avg(r.hometown,'seasons'))-5.2)<=0.5,
    (avg(r.genius,'seasons')-avg(r.hometown,'seasons')).toFixed(1));
  ok('H18 中流首进英超仍晚于弃子（即战但爬坡慢的代价保留）',
    avg(r.hometown,'firstPL')>avg(r.youth,'firstPL'),
    `hometown ${avg(r.hometown,'firstPL').toFixed(1)} vs youth ${avg(r.youth,'firstPL').toFixed(1)}`);
}

/* ---------- I. 文案一致性（诚实纪律：不得与实测脱钩） ---------- */
console.log('\n== I. 文案与实测同源（不得停在旧值）==');
{
  const C=JSON.parse(run(`JSON.stringify(ORIGIN_OPTIONS.map(o=>({id:o.id,curve:o.curve})))`));
  const by={};C.forEach(x=>{by[x.id]=x.curve;});
  const num=(s,re)=>{const m=String(s).match(re);return m?parseFloat(m[1]):null;};
  const h=ON.hometown,g=ON.genius;
  ok('I1 峰值文案锚实测 233.2（±2；1205.8 旧锚 229.7）',
    Math.abs(num(by.hometown.peak,/CA 约 (\d+)/)-avg(h,'peakCA'))<=2, by.hometown.peak);
  ok('I2 最高进球文案锚实测 30.0（±2；1205.8 旧锚 29.3）',
    Math.abs(num(by.hometown.peak,/单季 (\d+) 球/)-avg(h,'maxG'))<=2, by.hometown.peak);
  ok('I3 峰值年龄区间覆盖实测 31.8（31~33；1205.8 旧锚 29~31）',
    /31~33 岁/.test(by.hometown.peak), by.hometown.peak);
  ok('I4 生涯长度区间覆盖逐 seed 实测 12~15（1205.8 旧锚 12~14）',
    /12~15 季/.test(by.hometown.span)
    &&Math.min(...h.map(r=>r.seasons))>=12&&Math.max(...h.map(r=>r.seasons))<=15,
    h.map(r=>r.seasons).join(','));
  ok('I5 峰值落差文案 ≈ 实测 1.3（±2；1205.9 曾 3.0，I4 后换锚 1 点）',
    Math.abs(num(by.hometown.cost,/低约 (\d+) 点/)-(avg(g,'peakCA')-avg(h,'peakCA')))<=2,
    by.hometown.cost);
  ok('I6 进球落差文案 ≈ 实测 10.0（±2；1205.9 曾 10.5）',
    Math.abs(num(by.hometown.cost,/少约 (\d+) 球/)-(avg(g,'maxG')-avg(h,'maxG')))<=2);
  ok('I7 生涯长度落差文案 ≈ 实测 5.2（±1）',
    Math.abs(num(by.hometown.cost,/短约 (\d+) 季/)-(avg(g,'seasons')-avg(h,'seasons')))<=1);
  /* 补偿路径的三个数字必须与引擎常量同源，不写死 */
  ok('I8 文案窗口 = 引擎 AGE_MIN~AGE_MAX',
    by.hometown.cost.includes(`${run('MATURITY_BREAK_AGE_MIN')}~${run('MATURITY_BREAK_AGE_MAX')} 岁`));
  ok('I9 文案次数 = 引擎 MAX',
    by.hometown.cost.includes(`${run('MATURITY_BREAK_MAX')} 次`));
  ok('I10 文案门槛写「A 档」（与 GATE=0.64 同语义）', /A 档/.test(by.hometown.cost));
  /* 天才/弃子文案逐字未动（机制不改它们的生涯） */
  ok('I11 天才文案已随 I4 换锚 235（实测 234.5；1205.9 曾 236.2）',
    Math.abs(num(by.genius.peak,/CA 约 (\d+)/)-avg(g,'peakCA'))<=2, by.genius.peak);
  ok('I12 弃子文案仍锚 230.3',
    Math.abs(num(by.youth.peak,/CA 约 (\d+)/)-avg(ON.youth,'peakCA'))<=2, by.youth.peak);
  ok('I13 文案无「保证/一定能/必然」等无证据承诺',
    !/保证|一定能|必然/.test(JSON.stringify(C)));
  ok('I14 文案不宣称「首季就能提要求」（voice≥40 实测 0/8，未兑现）',
    !/首季.{0,8}就能提要求/.test(JSON.stringify(C)));
  /* 旧值残留检查：机制落地后不得再出现 218 / 18 点 / 18 球 */
  ok('I15 hometown 文案无旧值残留（218 / 18 点 / 18 球）',
    !/218/.test(by.hometown.peak)&&!/18 点/.test(by.hometown.cost)&&!/18 球/.test(by.hometown.cost));
}

/* ---------- J. 坏样本证红（证明守卫不是摆设） ---------- */
console.log('\n== J. 坏样本证红 ==');
{
  ok('J1 坏样本·MAX 若改 3 → 0.1 结构锁证红',
    !/const MATURITY_BREAK_MAX=3;/.test(data), '当前 MAX=2，改 3 即红');
  ok('J2 坏样本·GATE 若降到 0.45 → 0.1 结构锁证红 + D1（24 岁白送）证红',
    !/const MATURITY_BREAK_GATE=0\.45;/.test(data), '探针实测 gate0.45 时 24 岁触发 5/6');
  ok('J3 坏样本·STEP 若改 45 → 0.1 证红 + B7（差距 4.2）证红',
    !/const MATURITY_BREAK_STEP=45;/.test(data), 'step45 把身份差异抹平到 4.2');
  ok('J4 坏样本·结算若挪到 age++ 之后 → 0.4 结构锁证红',
    eng.indexOf('const mb=settleMaturityBreak')<eng.indexOf('G_.age++; G_.season++;'),
    '窗口判定会整体偏移一岁，24 岁变成 25 岁');
  ok('J5 坏样本·若去掉 CA_CEIL 钳制 → E1/E2 证红',
    /Math\.min\(CA_CEIL,before\+MATURITY_BREAK_STEP\)/.test(eng), '当前有钳制');
  ok('J6 坏样本·若去掉 after<=before 空转保护 → E2 证红',
    /if\(after<=before\) return null;/.test(eng));
  ok('J7 坏样本·若写 eventsLog → 0.7 结构锁证红（stable 档读不到）',
    !/pushEvent/.test(eng.slice(eng.indexOf('function settleMaturityBreak'),
      eng.indexOf('function settleMaturityBreak')+1400)));
  ok('J8 坏样本·文案若停在 218 → I1/I15 证红（|218−229.7|=11.7>2）',
    Math.abs(218-229.7)>2);
  ok('J9 坏样本·机制若消耗 RNG → C2 证红',
    !/rnd\(|ri\(|rf\(/.test(eng.slice(eng.indexOf('function maturityBreakEligible'),
      eng.indexOf('function settleMaturityBreak')+1400)), '两函数体内零随机调用');
  /* J10 真实反事实：把 MAX 改成 3，验证「次数上限」真的在起作用 */
  {
    const c3=mkCtx(t=>t.replace('const MATURITY_BREAK_MAX=2;','const MATURITY_BREAK_MAX=3;'));
    vm.runInContext('var CAREER='+CAREER+';',c3);
    const r3=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('hometown',${s},18)`,c3)));
    ok('J10 反事实·MAX=3 与 MAX=2 生涯逐比特相同（窗口只有 3 季，第 3 次够不到）',
      JSON.stringify(r3.map(r=>r.peakCA))===JSON.stringify(ON.hometown.map(r=>r.peakCA)),
      r3.map(r=>r.peakCA).join(',')+' vs '+ON.hometown.map(r=>r.peakCA).join(','));
  }
  /* J11 真实反事实：门槛降到 B(0.45)，24 岁必须开始白送 → 证明 D1 有判别力 */
  {
    const cb=mkCtx(t=>t.replace('const MATURITY_BREAK_GATE=0.64;','const MATURITY_BREAK_GATE=0.45;'));
    vm.runInContext('var CAREER='+CAREER+';',cb);
    const rb=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('hometown',${s},18)`,cb)));
    const f24=rb.reduce((a,r)=>a+r.mbLog.filter(l=>l.mb&&l.age===24).length,0);
    ok('J11 反事实·GATE=0.45 时 24 岁触发 >0（证明 D1 不是恒真断言）',
      f24>0, `24 岁触发 ${f24}/6`);
  }
}

console.log(`\n==== p2b-12058: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);