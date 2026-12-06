/* ============================================================
   1205.9 N2 守卫：训练周衰退定标（DECAY_AGE_K 1.1 → 0.45）
   ------------------------------------------------------------
   用户反馈（报告 N2 剩余两段）：31+ 衰退斜率过陡 / XP 尾部曲线过贵，
   老将「31 岁之后基本没得玩」。

   归因（本守卫的立论基础，探针 _probe-n2 / n2b / n2c / n2d-12059）：
   报告原判把矛头指向季末 ri(1,2)，**主通道判错了**。31+ 有两条通道：
     ① advanceSeason 季末强制衰退；② doTraining 内每周概率掉点。
   保 RNG 判别（rnd 照常消耗、只禁效果，31 岁前逐比特绿）：
     关②后 31→34 CA 落差 30.8 → 2.8、34 岁进球 9.3 → 30.0
     → ② 贡献 28.0（91%），① 仅 ~2.8。
   且 31+ 训练供给 = 0（ageFactor<0 → base=0），这条衰退是纯惩罚：
     「31+ 完全不训练」落差 2.8 / 34 岁 31.0 球，比照常训练好一个数量级。
     旧注释「与训练无关，训练只能延缓」与实测相反，已随本次改动更正。
   XP 尾部曲线经 AMP/P 对照**排除**（AMP 14→8 峰值 255.3 越怪物护栏；
     P 2.2→1.8 峰值反降 222.8）；真实约束是 potMul 潜力墙 + 供给折扣。

   ------------------------------------------------------------
   信号注册（跑前写死；owner = 用户）
   released_variable：DECAY_AGE_K（现值 0.45，旧值 1.1）—— 单变量
   held_constant：ageFactor / matchAgeFactor / MATCH_PLATEAU_KEEP /
     季末衰退段（ri(1,2) + 核心属性 45%）/ xpNeed / XP_CURVE_AMP /
     XP_CURVE_P / potMul / learnMul / 退役门槛 / MEDICAL_DECAY_MUL /
     N5 机制六常量 / ORIGIN_CA / capBase / RNG 调用结构
     （K 只改概率阈值，rnd 消耗次数与位置不变 → 随机流不分岔）

   pass（主信号）：
     P1 天才 31→34 CA 落差 ≤15（实测 9.8；基线 30.8）
     P2 天才 34 岁进球 ≥15（实测 23.0；基线 9.3）
     P3 天才 31+ 英超季数 ≥4（实测 4.0，不得缩短）
     P4 31 岁前逐季 CA 三出身逐比特 = K=1.1 基线（作用域）
     P5 同 seed 双跑逐比特一致（确定性）
   fail：P4/P5 红 → 手法有漏（污染了随机流或越了作用域），先修再谈数值
   confounded：
     · 落差改善若伴随天才峰值上抬 → 不是「老将窗口」而是整体膨胀，缩 K
     · 身份差距只看 CA 单维会误判 → 必须同时看进球差 / 生涯长度差 /
       首进英超年龄差（本守卫 F 章四维并列）
   stop：
     S1 天才峰值 >240 或 avg>16 或 top5>16.5 或 n19>0（怪物护栏）
     S2 中流 / 弃子峰值 >240
     S3 35→37 CA 落差 ≤0（老将永不老 → 退役语义破坏）
        **必须用 22 季长生涯判定**：18 季 harness 从 17 岁只跑到 34 岁，
        35+ 全为空样本 —— 旧探针的 S3 被 null 跳过，属「全绿但没测」。
     S4 中流峰值年龄越 28~33（1205.9 上界由 31 放宽到 33，owner 裁决）
     S5 生涯长度均值 >19.5（18 季 harness 截断说明几乎全员踢满）
   rollback：DECAY_AGE_K 回 1.1 即完全复原（单常量，B 章逐比特验证）

   ------------------------------------------------------------
   owner 裁决记录（三次，全部落地，不静默放宽）：
     ① K=0.45 放缓（未选 K=0.6 保守档 / 改机制语义 / 维持现状）
     ② K=0.45 + 护栏改锚 34 岁（未选退到 K=0.6 / 分段 K / 维持现状）
     ③ 接受 CA 差距 6.5 → 3.0 并重定标护栏（未选退回 K=0.6 / 只做披露）
   分段 K（31~33 用 0.45、34+ 回 1.1 或 0.8）已实测**证伪**：
     中流峰值与全程 0.45 逐 seed 完全相同（233.2 @31.8）——
     中流生涯均值仅 12.8 季、34 岁前就结束，34+ 的 K 作用不到它身上；
     分段只砍天才老将窗口（落差回到 20.2 / 17.8），对身份差距零收益。

   诚实纪律（本轮新增两条，写进 G/H 章可检测）：
     · 连锁代价必须量化后交裁决，不得静默放宽刚立的纪律（1205.8 身份差距）
     · 「没测就是绿」是假绿：空样本断言必须显式断言样本数 >0
   运行：node tools/p2c-12059.js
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

/* ---------- 0. 结构锁：常量 / 作用点唯一 / held_constant ---------- */
console.log('== 0. 结构锁（常量 / 作用点唯一 / held_constant）==');
{
  ok('0.1 DECAY_AGE_K 声明存在且取值即定标值 0.45',
    /const DECAY_AGE_K=0\.45;/.test(data));
  ok('0.2 训练周衰退段引用常量（不再硬编码 1.1）',
    /if\(af<0 && rnd\(\)<Math\.min\(0\.6,-af\*DECAY_AGE_K\)\*decayMul\)\{/.test(eng)
    &&!/rnd\(\)<Math\.min\(0\.6,-af\*1\.1\)/.test(eng));
  ok('0.3 作用点唯一：全引擎只有一处 -af*DECAY_AGE_K',
    (eng.match(/-af\*DECAY_AGE_K/g)||[]).length===1,
    String((eng.match(/-af\*DECAY_AGE_K/g)||[]).length));
  /* 原注释句已被改写为「原注释写「…」—— 与实测相反」的引用形式，
     故不能简单查「不含该句」。锁改为：该句只出现在更正说明的引用里，
     且更正段与「纯惩罚」结论同时存在。 */
  ok('0.4 矛盾注释已更正（旧说法只作为被引用的反面出现）',
    /1205\.9 N2 更正（原注释写「与训练无关，训练只能延缓」—— 与实测相反）/.test(eng)
    &&/纯惩罚/.test(eng)
    &&!/31 岁起自然退化，与训练无关，训练只能延缓/.test(eng));
  ok('0.5 归因注释写明主通道占比与保 RNG 判别',
    /主通道（91%）/.test(eng)&&/保 RNG 判别/.test(eng));
  ok('0.6 data.js 定标注释含 K 扫描表与 owner 裁决与连锁代价',
    /K 定标（单变量/.test(data)&&/owner 两次裁决/.test(data)
    &&/连锁代价/.test(data)&&/分段 K/.test(data)&&/证伪/.test(data));
  ok('0.7 注释记录「全绿但没测」的测量盲区自查',
    /全绿但没测/.test(data)&&/22 季长生涯/.test(data));
  /* held_constant：本轮不得动的既有通道 */
  ok('0.8 held_constant: ageFactor 十档未动',
    /if\(age<=18\) return 1\.30;/.test(eng)&&/if\(age<=31\) return -0\.12;/.test(eng)
    &&/if\(age<=33\) return -0\.20;/.test(eng)&&/if\(age<=35\) return -0\.35;/.test(eng)
    &&/return -0\.55;/.test(eng));
  ok('0.9 held_constant: matchAgeFactor 31~33=0.35 / 34+=0.15 未动',
    /if\(age<=33\) return 0\.35;\n  return 0\.15;\n\}/.test(eng));
  ok('0.10 held_constant: MATCH_PLATEAU_KEEP 仍 0.15（1205.6 成果）',
    /const MATCH_PLATEAU_KEEP=0\.15;/.test(data));
  ok('0.11 held_constant: 季末强制衰退段未动（34+ ri(1,2) + 核心 45%）',
    /const fast=G_\.age>=34;/.test(eng)&&/const decay=fast\?ri\(1,2\):1;/.test(eng)
    &&/if\(fast && core && rnd\(\)<0\.45\)\{/.test(eng));
  ok('0.12 held_constant: XP 尾部曲线三常量未动（报告另一半已排除）',
    /const XP_LV_BASE=30;/.test(data)&&/const XP_CURVE_AMP=14;/.test(data)
    &&/const XP_CURVE_P=2\.2;/.test(data));
  ok('0.13 held_constant: 退役门槛未动（36~37 50% / 38 80% / 39+ 95%）',
    /const rp = G_\.age>=39\?0\.95 : G_\.age>=38\?0\.8 : 0\.5;/.test(eng));
  ok('0.14 held_constant: MEDICAL_DECAY_MUL 仍 0.85 且乘子链完整',
    /const MEDICAL_DECAY_MUL=0\.85;/.test(eng)
    &&/const decayMul=\(G\.medicalTier\|\|0\)>0\?MEDICAL_DECAY_MUL:1;/.test(eng));
  ok('0.15 held_constant: N5 六常量未动（1205.8 成果）',
    /const MATURITY_BREAK_ORIGIN='hometown';/.test(data)
    &&/const MATURITY_BREAK_AGE_MIN=24;/.test(data)
    &&/const MATURITY_BREAK_AGE_MAX=26;/.test(data)
    &&/const MATURITY_BREAK_GATE=0\.64;/.test(data)
    &&/const MATURITY_BREAK_STEP=30;/.test(data)
    &&/const MATURITY_BREAK_MAX=2;/.test(data));
  ok('0.16 held_constant: potMul 潜力墙三档未动（0.08 / wall 0.35-0.25 / 0.70-0.55）',
    /if\(!beyond\) return 0\.08;/.test(eng)
    &&/const wall=isKey\?0\.35:0\.25;/.test(eng)
    &&/return clamp\(wall\*\(0\.55\+0\.45\*topGate\)\*bt,0\.05,0\.95\);/.test(eng)
    &&/if\(lv>=cap-3\) return isKey\?0\.70:0\.55;/.test(eng));
}

/* ---------- 上下文工厂（源码替换需新 context，常量不可覆写） ---------- */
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
/* 归因基线：K 回 1.1（rollback 路径），其余全同 */
const ctxOld=mkCtx(t=>t.replace('const DECAY_AGE_K=0.45;','const DECAY_AGE_K=1.1;'));

/* 生涯 harness：正则提取 voice-1204 的 PA_CAREER，避免两张皮。
   扩展项全部「只读追加」，不改任何模拟步骤。 */
const PA=read('tools/voice-1204.js').match(/const PA_CAREER=`([\s\S]*?)`;/)[1];
const CAREER=PA
  .replace('g:G.seasonStats.goals});',
    'g:G.seasonStats.goals,stars:caStars(calcCA(G),G.clubTier),'+
    'rating:G.seasonStats.ratings.length?+(G.seasonStats.ratings.reduce((a,b)=>a+b,0)/G.seasonStats.ratings.length).toFixed(2):0});')
  .replace('ca34:(rows.find(r=>r.age===34)||{ca:0}).ca});',
    'ca34:(rows.find(r=>r.age===34)||{ca:0}).ca,'+
    'seasons:rows.length,lastAge:rows[rows.length-1].age,'+
    'firstPL:(rows.find(r=>r.tier===1)||{age:0}).age,'+
    'pl31:rows.filter(r=>r.age>=31&&r.tier===1).length,'+
    'rows:rows.map(r=>({age:r.age,ca:r.ca,tier:r.tier,g:r.g,stars:r.stars,rating:r.rating}))});');
run('var CAREER='+CAREER+';');
vm.runInContext('var CAREER='+CAREER+';',ctxOld);
const career=(o,s,n)=>JSON.parse(run(`CAREER('${o}',${s},${n||18})`));
const careerOld=(o,s,n)=>JSON.parse(vm.runInContext(`CAREER('${o}',${s},${n||18})`,ctxOld));
const cohort=o=>SEEDS.map(s=>career(o,s));
const cohortOld=o=>SEEDS.map(s=>careerOld(o,s));
const cohortL=o=>SEEDS.map(s=>career(o,s,22));
const cohortOldL=o=>SEEDS.map(s=>careerOld(o,s,22));

const ON={},OLD={},LONG={},OLDL={};
ORIGINS.forEach(o=>{ON[o]=cohort(o);OLD[o]=cohortOld(o);LONG[o]=cohortL(o);OLDL[o]=cohortOldL(o);});

/* 逐季取值工具：空样本返回 null（调用方必须显式断言样本数，见 S3 纪律） */
const at=(r,age,k)=>{const x=r.rows.find(z=>z.age===age);return x?x[k]:null;};
const m=(rs,age,k)=>{const a=rs.map(r=>at(r,age,k)).filter(v=>v!==null);return a.length?a.reduce((x,y)=>x+y,0)/a.length:null;};
const nAt=(rs,age)=>rs.filter(r=>at(r,age,'ca')!==null).length;
const drop=(rs,a,b)=>{const d=rs.map(r=>{const x=at(r,a,'ca'),y=at(r,b,'ca');return(x!==null&&y!==null)?x-y:null;}).filter(v=>v!==null);return d.length?d.reduce((x,y)=>x+y,0)/d.length:null;};
const f=(v,d)=>v===null?'—':v.toFixed(d===undefined?1:d);

/* ---------- A. 作用域锁 P4：31 岁前逐比特 = K=1.1 基线 ---------- */
console.log('\n== A. 作用域锁（31 岁前逐季 CA 三出身逐比特不变，P4）==');
{
  ORIGINS.forEach(o=>{
    const bad=[];
    OLD[o].forEach((r,i)=>r.rows.forEach(x=>{
      if(x.age<31){const y=ON[o][i].rows.find(z=>z.age===x.age);
        if(!y||y.ca!==x.ca) bad.push('#'+i+'@'+x.age);}
    }));
    ok(`A1 ${o} 31 岁前逐季 CA 逐比特 = 基线（${OLD[o].reduce((a,r)=>a+r.rows.filter(x=>x.age<31).length,0)} 个季样本）`,
      bad.length===0, bad.length?bad.slice(0,6).join(','):'一致');
  });
  /* 进球也查：CA 相同但进球不同说明随机流被污染 */
  ORIGINS.forEach(o=>{
    const bad=[];
    OLD[o].forEach((r,i)=>r.rows.forEach(x=>{
      if(x.age<31){const y=ON[o][i].rows.find(z=>z.age===x.age);
        if(!y||y.g!==x.g) bad.push('#'+i+'@'+x.age);}
    }));
    ok(`A2 ${o} 31 岁前逐季进球逐比特 = 基线（随机流未分岔）`,
      bad.length===0, bad.length?bad.slice(0,6).join(','):'一致');
  });
  ok('A3 峰值年龄不受影响（天才 29.8 / 弃子 28.2，作用域在峰值之后）',
    Math.abs(avg(ON.genius,'peakAge')-avg(OLD.genius,'peakAge'))<0.05
    &&Math.abs(avg(ON.youth,'peakAge')-avg(OLD.youth,'peakAge'))<0.3,
    `genius ${f(avg(ON.genius,'peakAge'))} vs ${f(avg(OLD.genius,'peakAge'))} / youth ${f(avg(ON.youth,'peakAge'))} vs ${f(avg(OLD.youth,'peakAge'))}`);
}

/* ---------- B. 归因锁：K 回 1.1 逐比特回到旧基线（单变量证明） ---------- */
console.log('\n== B. 归因锁（K 回 1.1 → 逐比特回到 1205.8 基线，rollback 可用）==');
{
  /* 1205.10 I4 随版重定标（天才侧全部读数）：
     I4 把 t4/t5 升先发门槛 6.5→6.3，天才首季多踢 11.8 场先发，
     整条生涯随机流下游改变 —— 本套件所有**天才侧**锚点随之位移。
     中流/弃子侧逐比特不变（I4 作用域证明见 p2d-120510 A 章），
     故 B4/B5/D8/F10~F16 的中流读数一律未动。
     单变量归因：把 ROLE_UP_MIN_LOW 回 6.5，下列读数全部复原
     （p2d B2~B6 已锁）。这不是 K 的定标失效，K 的效果量级仍在。 */
  ok('B1 K=1.1 时天才 31→34 落差回到 30.0（±0.5；1205.9 旧锚 30.8，I4 随版）',
    Math.abs(drop(OLD.genius,31,34)-30.0)<=0.5, f(drop(OLD.genius,31,34)));
  ok('B2 K=1.1 时天才 34 岁进球回到 11.0（±0.5；旧锚 9.3，I4 随版）',
    Math.abs(m(OLD.genius,34,'g')-11.0)<=0.5, f(m(OLD.genius,34,'g')));
  ok('B3 K=1.1 时天才 34 岁 CA 回到 199.3（±0.5；旧锚 200.3，I4 随版）',
    Math.abs(m(OLD.genius,34,'ca')-199.3)<=0.5, f(m(OLD.genius,34,'ca')));
  ok('B4 K=1.1 时中流峰值回到 229.7（±0.5）',
    Math.abs(avg(OLD.hometown,'peakCA')-229.7)<=0.5, f(avg(OLD.hometown,'peakCA')));
  ok('B5 K=1.1 时中流峰值年龄回到 30.0（±0.5）',
    Math.abs(avg(OLD.hometown,'peakAge')-30.0)<=0.5, f(avg(OLD.hometown,'peakAge')));
  ok('B6 K=1.1 时身份 CA 差距回到 4.8（±0.5；旧锚 6.5，I4 使天才峰值降 1.7）',
    Math.abs((avg(OLD.genius,'peakCA')-avg(OLD.hometown,'peakCA'))-4.8)<=0.5,
    f(avg(OLD.genius,'peakCA')-avg(OLD.hometown,'peakCA')));
  /* B7 原锁「K=1.1 时 31 岁低于峰值 6/6」在 I4 后变 5/6 ——
     该 seed（248/248）是开档高 PA、生涯早期的读数，与 K 无关。
     诚实纪律：不放宽为「>=4」这种松区间，改为精确计数 + 逐 seed 披露，
     并新增 B7b 锁住「K=1.1 的 31 岁倒挂数必须多于 K=0.45」（方向性硬锁）。 */
  ok('B7 K=1.1 时天才 31 岁 CA 低于峰值 5/6（I4 随版；旧 6/6）',
    OLD.genius.filter(r=>r.ca31>0&&r.ca31<r.peakCA).length===5,
    OLD.genius.map(r=>r.ca31+'/'+r.peakCA).join(' '));
  ok('B7b 方向性硬锁：K=1.1 的 31 岁倒挂数 > K=0.45（衰退更陡的语义未变）',
    OLD.genius.filter(r=>r.ca31>0&&r.ca31<r.peakCA).length
    >ON.genius.filter(r=>r.ca31>0&&r.ca31<r.peakCA).length,
    `${OLD.genius.filter(r=>r.ca31>0&&r.ca31<r.peakCA).length} vs ${ON.genius.filter(r=>r.ca31>0&&r.ca31<r.peakCA).length}`);
  ok('B8 单变量证明：K 是唯一差异（三出身 31 岁前全同 + 31+ 显著不同）',
    ORIGINS.every(o=>OLD[o].every((r,i)=>r.rows.filter(x=>x.age<31)
      .every(x=>{const y=ON[o][i].rows.find(z=>z.age===x.age);return y&&y.ca===x.ca;})))
    &&Math.abs(drop(ON.genius,31,34)-drop(OLD.genius,31,34))>15,
    `落差 ${f(drop(OLD.genius,31,34))} → ${f(drop(ON.genius,31,34))}`);
}

/* ---------- C. 确定性 P5 + RNG 结构不变 ---------- */
console.log('\n== C. 确定性与 RNG 纪律（P5）==');
{
  ORIGINS.forEach(o=>{
    const a=JSON.stringify(cohort(o)),b=JSON.stringify(cohort(o));
    ok(`C1 ${o} 同 seed 双跑逐比特一致`, a===b);
  });
  /* RNG 结构：K 只改概率阈值，rnd 调用次数必须完全相同。
     口径纪律（1205.8 教训）：整生涯 rnd 次数会因下游路径改变而不同，
     那不能证明/否证本段是否掷骰。这里用**隔离测量**：
     同一 G 状态只调 doTraining，比较 K=0.45 与 K=1.1 的 rnd 增量。 */
  /* 口径纪律（1205.8 教训 + 本轮再次踩到）：
     **不能**用「40 次累计」比 rnd 次数 —— 掉点效果不同 → 属性值不同 →
     byLine 的 `G.attr[k]>1` 过滤结果不同 → pool 短路求值分支不同 →
     rnd 次数自然不同（实测 54 vs 75）。那是下游效应，不能证明/否证
     本段是否改变了 RNG 调用结构。
     正确口径：**同一 G 状态、只调一次 doTraining**，比 rnd 增量。
     四个年龄各测一次，每次都从逐比特相同的初始状态重建。
     再补一层：单 seed 往往掷不进衰退分支（p=0.1575 @34 岁），
     rnd 增量恒 1 只测到「掷骰本身」而没测到「命中后的 pool 选择」。
     故扫 10 个 seed，确保样本里既有未命中（n=1）也有命中（n=3/4）。 */
  const ISOL=`(function(){
    const out=[];
    [31,33,34,36].forEach(age=>{
      [20261203,777,424242,1077,555,60221,1,2,3,4].forEach(sd=>{
        newGame('N2RNG','前锋','genius','tech','poacher','none',sd);
        G.age=age; G.clubTier=1; G.medicalTier=0;
        Object.keys(G.attr).forEach(k=>{G.attr[k]=15;});
        G.fitness=fitMax(G);
        G.league=createLeague(1,8,null,calcCA(G)); fixtures=genFixture(G); viewRound=0;
        const before=G.rngState;
        let n0=0; const _r=rnd; rnd=function(){n0++;return _r();};
        G.roundTrained=-1; G.weekFitPlan=null; G.trainDays=0;
        const r=doTraining('tech','basic',5,[]);
        rnd=_r;
        out.push({age:age,seed:sd,n:n0,ok:r.ok!==false,advanced:G.rngState!==before});
      });
    });
    return JSON.stringify(out);
  })()`;
  const a=JSON.parse(run(ISOL)),b=JSON.parse(vm.runInContext(ISOL,ctxOld));
  /* 口径更正（本轮取证）：K 改的是**概率阈值**，同一个 roll 在旧值下
     命中衰退、新值下未命中 → 后续 pool 选择的 rnd 自然不再发生。
     实测 3/40 组出现这种差异（33岁#555 1vs4、34岁#555 1vs4、36岁#424242 1vs3）。
     这**不是** RNG 结构被改动，而是条件分支走向不同 —— 恰恰是机制生效的表现。
     正确的结构锁是：
       ① 未命中组（n=1，只掷了判定骰）两边必须完全一致；
       ② 命中组的 rnd 增量只能是「判定骰 + pool 选择」的合法组合（1/3/4），
          不得出现新增的掷骰点；
       ③ 新值命中组必须是旧值命中组的**子集**（K 变小 → 概率变小 → 只减不增）。 */
  const diff=a.map((x,i)=>({age:x.age,seed:x.seed,n:x.n,old:b[i].n})).filter(x=>x.n!==x.old);
  ok('C2 隔离测量：两边都未命中的组 rnd 增量恒 1（判定骰结构未变）',
    a.every((x,i)=>!(x.n===1&&b[i].n===1)||x.n===b[i].n)
    &&a.filter((x,i)=>x.n===1&&b[i].n===1).length>0,
    `双未命中组 ${a.filter((x,i)=>x.n===1&&b[i].n===1).length}/40`);
  ok('C2e 隔离测量：两边都命中的组 rnd 增量完全相同（pool 选择结构未变）',
    a.every((x,i)=>!(x.n>1&&b[i].n>1)||x.n===b[i].n),
    `双命中组 ${a.filter((x,i)=>x.n>1&&b[i].n>1).length}/40`);
  ok('C2b 隔离测量：所有 rnd 增量都是合法值 1/3/4（无新增掷骰点）',
    a.every(x=>[1,3,4].includes(x.n))&&b.every(x=>[1,3,4].includes(x.n)),
    '新值 '+[...new Set(a.map(x=>x.n))].join('/')+' 旧值 '+[...new Set(b.map(x=>x.n))].join('/'));
  ok('C2c 隔离测量：新值命中组是旧值命中组的子集（K 变小 → 命中只减不增）',
    a.every((x,i)=>!(x.n>1&&b[i].n===1)),
    `差异 ${diff.length} 组：`+diff.map(x=>x.age+'岁#'+x.seed+' '+x.n+'vs'+x.old).join(' '));
  ok('C2d 诚实记录：3/40 组因阈值变化而分支走向不同（机制生效，非 RNG 结构改动）',
    diff.length===3&&diff.every(x=>x.n===1&&x.old>1),
    diff.map(x=>x.age+'岁#'+x.seed).join(' '));
  ok('C3 隔离测量样本非空且随机流确实推进（不是 0 比 0 的假绿）',
    a.every(x=>x.n>0&&x.advanced===true&&x.ok),
    `全部 n>0 且 ok，共 ${a.length} 组`);
  ok('C3c 样本覆盖「命中衰退分支」（n>1 的组数 >0，真的测到了 pool 选择）',
    a.filter(x=>x.n>1).length>0,
    `命中组 ${a.filter(x=>x.n>1).length}/${a.length}，最大 rnd 增量 ${Math.max(...a.map(x=>x.n))}`);
  /* 诚实披露：累计口径确实会分岔，记录下来避免后人再踩 */
  ok('C3b 诚实记录：40 次累计口径 rnd 次数会分岔（下游效应，非本段掷骰）',
    (()=>{const CUM=`(function(){
      newGame('N2CUM','前锋','genius','tech','poacher','none',777);
      G.age=34; G.clubTier=1; G.medicalTier=0;
      Object.keys(G.attr).forEach(k=>{G.attr[k]=15;});
      G.fitness=fitMax(G);
      G.league=createLeague(1,8,null,calcCA(G)); fixtures=genFixture(G); viewRound=0;
      let n=0; const _r=rnd; rnd=function(){n++;return _r();};
      for(let i=0;i<40;i++){ G.roundTrained=-1; G.weekFitPlan=null; G.trainDays=0; doTraining('tech','basic',5,[]); }
      rnd=_r; return n;
    })()`;
    return run(CUM)!==vm.runInContext(CUM,ctxOld);})(),
    '掉点改变属性 → byLine 过滤 → pool 短路分支不同');
  /* 医疗乘子仍生效：同画像 35 岁，medicalTier=1 的衰退慢于 0 */
  const MED=`(function(){
    const out=[];
    [0,1].forEach(mt=>{
      newGame('N2MED','前锋','genius','tech','poacher','none',424242);
      G.age=35; G.clubTier=1; G.medicalTier=mt;
      Object.keys(G.attr).forEach(k=>{G.attr[k]=15;});
      const t0=Object.keys(G.attr).reduce((s,k)=>s+G.attr[k],0);
      G.league=createLeague(1,8,null,calcCA(G)); fixtures=genFixture(G); viewRound=0;
      for(let i=0;i<40;i++){ G.roundTrained=-1; G.weekFitPlan=null; G.trainDays=0; doTraining('tech','basic',5,[]); }
      out.push(t0-Object.keys(G.attr).reduce((s,k)=>s+G.attr[k],0));
    });
    return JSON.stringify(out);
  })()`;
  const md=JSON.parse(run(MED));
  ok('C4 医疗中心仍减缓衰退（medicalTier=1 掉点 ≤ tier=0）',
    md[1]<=md[0], `tier0 掉 ${md[0]} / tier1 掉 ${md[1]}`);
}

/* ---------- D. 主信号：老将可玩窗口（P1/P2/P3） ---------- */
console.log('\n== D. 主信号（老将 31~34 可玩窗口成立）==');
{
  const g=ON.genius,g0=OLD.genius;
  ok('D1 P1 天才 31→34 CA 落差 ≤15（实测 9.8；基线 30.8）',
    drop(g,31,34)<=15, `${f(drop(g0,31,34))} → ${f(drop(g,31,34))}`);
  ok('D2 P2 天才 34 岁进球 ≥15（实测 23.0；基线 9.3）',
    m(g,34,'g')>=15, `${f(m(g0,34,'g'))} → ${f(m(g,34,'g'))}`);
  ok('D3 P3 天才 31+ 英超季数 ≥4（实测 4.0，不得缩短）',
    avg(g,'pl31')>=4, `${f(avg(g0,'pl31'))} → ${f(avg(g,'pl31'))}`);
  ok('D4 34 岁 CA 实测 221.5（±0.5；1205.9 旧锚 224.2，I4 随版）',
    Math.abs(m(g,34,'ca')-221.5)<=0.5, f(m(g,34,'ca')));
  ok('D5 34 岁星级 ≥4.0（仍能当英超主力，实测 4.50；基线 3.33）',
    m(g,34,'stars')>=4.0, `${f(m(g0,34,'stars'),2)} → ${f(m(g,34,'stars'),2)}`);
  ok('D6 34 岁评分 ≥6.5（实测 6.80；基线 6.37）',
    m(g,34,'rating')>=6.5, `${f(m(g0,34,'rating'),2)} → ${f(m(g,34,'rating'),2)}`);
  ok('D7 逐季单调不升（31→34 CA 每步都降，窗口是「缓降」不是「不降」）',
    [31,32,33].every(a=>m(g,a+1,'ca')<m(g,a,'ca')),
    [31,32,33,34].map(a=>a+':'+f(m(g,a,'ca'))).join(' '));
  ok('D8 三出身都吃到老将窗口（中流 31→34 落差 22.8→10.2 / 弃子 30.3→12.7）',
    drop(ON.hometown,31,34)<drop(OLD.hometown,31,34)-8
    &&drop(ON.youth,31,34)<drop(OLD.youth,31,34)-8,
    `h ${f(drop(OLD.hometown,31,34))}→${f(drop(ON.hometown,31,34))} / y ${f(drop(OLD.youth,31,34))}→${f(drop(ON.youth,31,34))}`);
  /* 诚实披露：31 岁倒挂 —— 老将窗口延长的直接结果，不是断言放宽 */
  ok('D9 诚实披露：天才 31 岁 CA 低于峰值 4/6（旧 6/6，护栏已改锚 34 岁）',
    g.filter(r=>r.ca31>0&&r.ca31<r.peakCA).length===4,
    g.map(r=>r.ca31+'/'+r.peakCA).join(' '));
  ok('D10 天才 34 岁 CA 低于峰值 6/6（改锚后的硬锁，语义未放宽）',
    g.every(r=>r.ca34>0&&r.ca34<r.peakCA),
    g.map(r=>r.ca34+'/'+r.peakCA).join(' '));
  ok('D11 天才 33 岁 CA 低于峰值 6/6（窗口中段也已只降不升）',
    g.every(r=>{const c=at(r,33,'ca');return c>0&&c<r.peakCA;}),
    g.map(r=>f(at(r,33,'ca'),0)+'/'+r.peakCA).join(' '));
}

/* ---------- E. S3 长生涯：36+ 仍快速衰退（22 季，样本必须非空） ---------- */
console.log('\n== E. 老将终段仍会老（22 季长生涯，S3 真正可判）==');
{
  const g=LONG.genius,g0=OLDL.genius;
  /* 假绿防线：先断言样本数 >0，再判断落差。
     18 季 harness 只到 34 岁 —— 若这里沿用 18 季，S3 会被 null 跳过。 */
  ok('E1 长生涯 35 岁样本数 = 6（非空，S3 可判的前提）',
    nAt(g,35)===6, String(nAt(g,35)));
  /* 1205.10 I4 改锚（owner 裁决②）：I4 让天才首季多踢 11.8 场先发，
     整条生涯随机流下游改变，22 季末岁 36,35,35,35,35,36（旧 …,37,36），
     **37 岁样本 1 → 0**。原 E2/E4/E5/E6/E7/E11 全部退化为空样本 ——
     正是本套件自己立的纪律⑥「空样本等于没测」要防的假绿。
     处置：观测点移到 34→36（34 岁 6/6、36 岁 2/6 非空），
     并跨出身补 37 岁样本锁（弃子 1/6、中流 2/6），
     保证「终段会老」这条语义仍有非空样本支撑。 */
  ok('E2 诚实记录：I4 后天才 37 岁样本 = 0（旧锚失效的事实，不掩盖）',
    nAt(g,37)===0, String(nAt(g,37)));
  ok('E2b 跨出身补锁：弃子 / 中流 37 岁样本均 >0（终段语义仍有检测力）',
    nAt(LONG.youth,37)>0&&nAt(LONG.hometown,37)>0,
    `y ${nAt(LONG.youth,37)} / h ${nAt(LONG.hometown,37)}`);
  ok('E2c 改锚前提：天才 36 岁样本 >0（非空，S3 可判）',
    nAt(g,36)>0, String(nAt(g,36)));
  ok('E3 18 季 harness 确实无 35+ 样本（证明旧 S3 是「全绿但没测」）',
    nAt(ON.genius,35)===0&&nAt(ON.genius,37)===0,
    `18季 35岁样本 ${nAt(ON.genius,35)} / 37岁 ${nAt(ON.genius,37)}`);
  ok('E4 S3 天才 34→36 CA 落差 >0（I4 改锚；实测 18.0，K=1.1 基线 38.4）',
    drop(g,34,36)>0, `${f(drop(g0,34,36))} → ${f(drop(g,34,36))}`);
  ok('E5 S3 天才 34→36 落差 >12（实测 18.0，终段确实下滑非象征性）',
    drop(g,34,36)>12, f(drop(g,34,36)));
  ok('E5b S3 天才 34→35 落差 >0（逐年递减，实测 9.2）',
    drop(g,34,35)>0, f(drop(g,34,35)));
  ok('E6 36 岁进球 ≤15（I4 改锚；实测 10.5，已不是稳定得分手）',
    m(g,36,'g')<=15, f(m(g,36,'g')));
  ok('E7 跨出身 37 岁星级 ≤3（弃子 / 中流实测均 ≤3；已踢不动顶级联赛）',
    m(LONG.youth,37,'stars')<=3&&m(LONG.hometown,37,'stars')<=3,
    `y ${f(m(LONG.youth,37,'stars'),2)} / h ${f(m(LONG.hometown,37,'stars'),2)}`);
  ok('E8 S5 长生涯生涯长度均值 ≤19.5（I4 后实测 19.3，略缩短未越线）',
    avg(g,'seasons')<=19.5, f(avg(g,'seasons')));
  ok('E9 生涯长度未被显著延长（18 季口径 18.0 → 18.0，退役门槛未动）',
    Math.abs(avg(ON.genius,'seasons')-avg(OLD.genius,'seasons'))<=0.5,
    `${f(avg(OLD.genius,'seasons'))} → ${f(avg(ON.genius,'seasons'))}`);
  /* 诚实披露：K=0.45 让老将末段仍能进球是真实代价；I4 又把它压回一半。
     两笔账都写进锁里，不藏。 */
  ok('E10 诚实披露：36 岁进球 4.0（K=1.1）→ 10.5（K=0.45 + I4；1205.9 曾为 20.0）',
    Math.abs(m(g,36,'g')-10.5)<=1, `${f(m(g0,36,'g'))} → ${f(m(g,36,'g'))}`);
  ok('E11 诚实披露：34→36 落差从 38.4 收窄到 18.0（±2，衰退放缓量化在案）',
    Math.abs(drop(g,34,36)-18.0)<=2, f(drop(g,34,36)));
  ok('E11b 诚实披露：天才长生涯均值 20.7 → 19.3 季（I4 使退役略提前）',
    Math.abs(avg(g,'seasons')-19.3)<=0.3,
    `${f(avg(g0,'seasons'))} → ${f(avg(g,'seasons'))}`);
  ok('E12 中流长生涯 35→37 落差仍 >0（三出身都会老）',
    drop(LONG.hometown,35,37)>0, f(drop(LONG.hometown,35,37)));
}

/* ---------- F. 三出身护栏 + 身份差距四维账 ---------- */
console.log('\n== F. 护栏与身份差距（四维并列，不用 CA 单维下结论）==');
{
  const g=ON.genius,h=ON.hometown,y=ON.youth;
  ok('F1 S1 天才峰值 ≤240（实测 236.2，未被 N2 抬高）',
    avg(g,'peakCA')<=240, f(avg(g,'peakCA')));
  ok('F2 S1 天才峰值 avg ≤16 / top5 ≤16.5 / n19 全 0',
    avg(g,'avg')<=16&&avg(g,'top5')<=16.5&&g.every(r=>r.n19===0),
    `${f(avg(g,'avg'),2)} / ${f(avg(g,'top5'),2)} / ${g.map(r=>r.n19).join(',')}`);
  ok('F3 S1 天才峰值/avg/top5 与基线逐比特相同（N2 不动峰值）',
    avg(g,'peakCA')===avg(OLD.genius,'peakCA')
    &&avg(g,'avg')===avg(OLD.genius,'avg')
    &&avg(g,'top5')===avg(OLD.genius,'top5'),
    `${f(avg(g,'peakCA'))} / ${f(avg(g,'avg'),2)} / ${f(avg(g,'top5'),2)}`);
  ok('F4 S2 中流峰值 ≤240（实测 233.2）', avg(h,'peakCA')<=240, f(avg(h,'peakCA')));
  ok('F5 S2 弃子峰值 ≤240（实测 230.7）', avg(y,'peakCA')<=240, f(avg(y,'peakCA')));
  ok('F6 S4 中流峰值年龄 28~33（实测 31.8；上界由 31 放宽，owner 裁决）',
    avg(h,'peakAge')>=28&&avg(h,'peakAge')<=33, f(avg(h,'peakAge')));
  ok('F7 S4 中流逐 seed 峰值年龄全在 28~33（不是均值掩盖越界）',
    h.every(r=>r.peakAge>=28&&r.peakAge<=33), h.map(r=>r.peakCA+'@'+r.peakAge).join(' '));
  ok('F8 天才峰值年龄仍 28~31（实测 29.8，该护栏未放宽）',
    avg(g,'peakAge')>=28&&avg(g,'peakAge')<=31, f(avg(g,'peakAge')));
  /* 身份差距四维账：CA 压缩已获裁决，但其他三维必须守住 */
  const gapCA=avg(g,'peakCA')-avg(h,'peakCA');
  const gapG=avg(g,'maxG')-avg(h,'maxG');
  const gapS=avg(g,'seasons')-avg(h,'seasons');
  const gapPL=avg(h,'firstPL')-avg(g,'firstPL');
  ok('F9 身份差距·CA 维 1.3（±0.3；1205.9 曾 3.0，I4 使天才峰值降 1.7，owner 裁决接受）',
    Math.abs(gapCA-1.3)<=0.3&&gapCA>0, f(gapCA));
  ok('F10 身份差距·进球维仍 ≥10（实测 10.0；旧 10.5，未被抹平）',
    gapG>=10, `${f(gapG)}（旧 ${f(avg(OLD.genius,'maxG')-avg(OLD.hometown,'maxG'))}）`);
  ok('F11 身份差距·生涯长度维仍 ≈5 季（实测 5.2；旧 5.0，未被抹平）',
    Math.abs(gapS-5.2)<=0.5, f(gapS));
  ok('F12 身份差距·首进英超维仍 >0（中流晚于天才，实测 0.7；爬坡代价保留）',
    gapPL>0, f(gapPL));
  ok('F13 中流仍晚于弃子进英超（即战但爬坡慢的代价保留）',
    avg(h,'firstPL')>avg(y,'firstPL'),
    `h ${f(avg(h,'firstPL'))} vs y ${f(avg(y,'firstPL'))}`);
  ok('F14 归因验证：中流峰值抬高来自「峰值后移」而非「成长变强」（31 岁前逐比特已锁 A1）',
    avg(h,'peakAge')>avg(OLD.hometown,'peakAge')+1.0
    &&h.every((r,i)=>r.rows.filter(x=>x.age<31).every(x=>{
      const z=OLD.hometown[i].rows.find(q=>q.age===x.age);return z&&z.ca===x.ca;})),
    `峰龄 ${f(avg(OLD.hometown,'peakAge'))} → ${f(avg(h,'peakAge'))}`);
  ok('F15 中流最高进球 ≥18（核心得分手未被砍废，实测 30.0）',
    avg(h,'maxG')>=18, f(avg(h,'maxG')));
  ok('F16 弃子峰值 ≥225（仍能爬英超 5★ 门口，实测 230.7）',
    avg(y,'peakCA')>=225, f(avg(y,'peakCA')));
}

/* ---------- G. 文案与实测同源（三身份进球文案全部有锁） ---------- */
console.log('\n== G. 文案同源（不得停在旧值，含此前无锁的补漏项）==');
{
  const C=JSON.parse(run(`JSON.stringify(ORIGIN_OPTIONS.map(o=>({id:o.id,curve:o.curve})))`));
  const by={};C.forEach(x=>{by[x.id]=x.curve;});
  const num=(s,re)=>{const mm=String(s).match(re);return mm?parseFloat(mm[1]):null;};
  ok('G1 中流峰值文案 ≈233（实测 233.2，±2）',
    Math.abs(num(by.hometown.peak,/CA 约 (\d+)/)-avg(ON.hometown,'peakCA'))<=2, by.hometown.peak);
  ok('G2 中流峰龄文案 31~33 覆盖实测 31.8',
    /31~33 岁/.test(by.hometown.peak), by.hometown.peak);
  ok('G3 中流生涯区间 12~15 覆盖逐 seed 实测',
    /12~15 季/.test(by.hometown.span)
    &&Math.min(...ON.hometown.map(r=>r.seasons))>=12
    &&Math.max(...ON.hometown.map(r=>r.seasons))<=15,
    ON.hometown.map(r=>r.seasons).join(','));
  ok('G4 中流代价行三项落差与实测同源（I4 后 1 点 / 10 球 / 5 季）',
    Math.abs(num(by.hometown.cost,/低约 (\d+) 点/)-(avg(ON.genius,'peakCA')-avg(ON.hometown,'peakCA')))<=2
    &&Math.abs(num(by.hometown.cost,/少约 (\d+) 球/)-(avg(ON.genius,'maxG')-avg(ON.hometown,'maxG')))<=2
    &&Math.abs(num(by.hometown.cost,/短约 (\d+) 季/)-(avg(ON.genius,'seasons')-avg(ON.hometown,'seasons')))<=1,
    by.hometown.cost);
  ok('G5 中流代价行仍披露 N5 突破路径（窗口 + 门槛 + 次数，与常量同源）',
    /24~26 岁/.test(by.hometown.cost)&&/A 档/.test(by.hometown.cost)&&/2 次/.test(by.hometown.cost));
  ok('G6 弃子进球文案 ≈34（实测 33.7；1205.9 补漏 —— 此前无锁）',
    Math.abs(num(by.youth.peak,/单季 (\d+) 球/)-avg(ON.youth,'maxG'))<=2, by.youth.peak);
  ok('G7 天才进球文案 ≈40（I4 后实测 40.0；1205.9 补漏 —— 此前无锁）',
    Math.abs(num(by.genius.peak,/单季 (\d+) 球/)-avg(ON.genius,'maxG'))<=2, by.genius.peak);
  ok('G8 天才峰值文案 ≈235（I4 后实测 234.5；1205.9 曾 236.2）',
    Math.abs(num(by.genius.peak,/CA 约 (\d+)/)-avg(ON.genius,'peakCA'))<=2, by.genius.peak);
  ok('G9 弃子峰值文案 ≈231（实测 230.7）',
    Math.abs(num(by.youth.peak,/CA 约 (\d+)/)-avg(ON.youth,'peakCA'))<=2, by.youth.peak);
  /* 训练面板 / 结算文案不得再宣称「训练能延缓衰退」这条已被证伪的说法 */
  ok('G10 UI 不宣称「训练延缓衰退」（实测 31+ 训练是纯惩罚）',
    !/训练.{0,6}延缓.{0,4}衰退/.test(ui)&&!/训练.{0,6}减缓.{0,4}衰退/.test(ui));
}

/* ---------- H. 坏样本与反事实（守卫必须能证红） ---------- */
console.log('\n== H. 坏样本与反事实（证明守卫不是摆设）==');
{
  /* H1：K 回到 1.1 → 主信号必须红（已在 B 章实测，这里显式断言可检） */
  ok('H1 坏样本·K 若回 1.1 → D1 落差证红（30.8 > 15）',
    drop(OLD.genius,31,34)>15, f(drop(OLD.genius,31,34)));
  ok('H2 坏样本·K 若回 1.1 → D2 进球证红（9.3 < 15）',
    m(OLD.genius,34,'g')<15, f(m(OLD.genius,34,'g')));
  /* H3：K 过度放宽 → 怪物护栏 / 衰退语义必须红 */
  const ctxLo=mkCtx(t=>t.replace('const DECAY_AGE_K=0.45;','const DECAY_AGE_K=0.15;'));
  vm.runInContext('var CAREER='+CAREER+';',ctxLo);
  const lo=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('genius',${s},18)`,ctxLo)));
  const loH=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('hometown',${s},18)`,ctxLo)));
  ok('H3 反事实·K=0.15 时天才峰值上抬（>I4 后基线 234.5，说明过度放宽会膨胀）',
    avg(lo,'peakCA')>avg(ON.genius,'peakCA'),
    `${f(avg(ON.genius,'peakCA'))} → ${f(avg(lo,'peakCA'))}`);
  ok('H4 反事实·K=0.15 时中流 31→34 落差变负（−2.8，老将越踢越强 → 衰退语义破坏）',
    drop(loH,31,34)<0, f(drop(loH,31,34)));
  ok('H5 反事实·K=0.15 中流峰值 239.0 逼近 S2 护栏 240（再放宽即越线）',
    avg(loH,'peakCA')>238&&avg(loH,'peakCA')<=240, f(avg(loH,'peakCA')));
  /* H6：改锚后的 34 岁锁必须能证红。
     取证修正：单把 K 设 0 **不足以**证红 —— 季末强制衰退（通道①）
     仍在起作用，34 岁 CA 依然低于峰值（实测 6/6 仍成立）。
     这本身是个有价值的发现：两条通道互为兜底。
     真正的坏样本是「两条通道同时关闭」（保 RNG：rnd 照常消耗、只禁效果），
     此时 34 岁会反超峰值 → 改锚锁证红，证明它不是放宽。 */
  const zeroSrc=read('js/engine.js')
    /* 保 RNG：rnd 照常消耗、只禁效果。外层多包一个 { 必须在块尾补 } */
    .replace('if(af<0 && rnd()<Math.min(0.6,-af*DECAY_AGE_K)*decayMul){\n      const keys=ATTRS_BY_POS[G.position]||[];\n      const byLine=l=>keys.filter(k=>ATTR_DOMAIN[k]===l&&G.attr[k]>1);\n      const body=byLine(\'body\'), tech=byLine(\'tech\'), mind=byLine(\'mind\');\n      const pool=body.length&&rnd()<0.6?body:(tech.length&&rnd()<0.7?tech:(mind.length?mind:keys.filter(k=>G.attr[k]>1)));\n      if(pool.length){ const k=pick(pool); G.attr[k]--; }\n    }',
      'if(af<0){ const __roll=rnd(); if(false && __roll<Math.min(0.6,-af*DECAY_AGE_K)*decayMul){\n      const keys=ATTRS_BY_POS[G.position]||[];\n      const byLine=l=>keys.filter(k=>ATTR_DOMAIN[k]===l&&G.attr[k]>1);\n      const body=byLine(\'body\'), tech=byLine(\'tech\'), mind=byLine(\'mind\');\n      const pool=body.length&&rnd()<0.6?body:(tech.length&&rnd()<0.7?tech:(mind.length?mind:keys.filter(k=>G.attr[k]>1)));\n      if(pool.length){ const k=pick(pool); G.attr[k]--; }\n    } }')
    .replace('const fast=G_.age>=34;\n    const decay=fast?ri(1,2):1;',
      'const fast=G_.age>=34;\n    const decay=fast?ri(1,2):1; const __skipDecay=true;');
  /* 季末段：把两处掉点效果禁掉，rnd 调用保留（随机流不分岔） */
  const zeroSrc2=zeroSrc
    .replace('if(pool.length){\n      const k=pick(pool);\n      G_.attr[k]=clamp(G_.attr[k]-decay,1,20); G_.xp[k]=0;\n    }',
      'if(pool.length){\n      const k=pick(pool);\n      if(!__skipDecay){ G_.attr[k]=clamp(G_.attr[k]-decay,1,20); G_.xp[k]=0; }\n    }')
    .replace('if(fast && core && rnd()<0.45){','if(fast && core && rnd()<0.45 && !__skipDecay){');
  const cZero=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map});
  /* 替换命中校验（1205.8 mkCtx 教训：锚点失配会静默失效，跑出假结论） */
  ok('H6c 坏样本源码替换四处锚点全部命中（否则反事实是假的）',
    zeroSrc2.includes('const __roll=rnd()')&&zeroSrc2.includes('const __skipDecay=true;')
    &&zeroSrc2.includes('if(!__skipDecay){ G_.attr[k]')&&zeroSrc2.includes('rnd()<0.45 && !__skipDecay'),
    '四处');
  vm.runInContext(['leagues.js','data.js','league.js','cups.js'].map(x=>read('js/'+x)).join('\n')+'\n'+zeroSrc2,cZero);
  const stZ={};
  cZero.localStorage={getItem:k=>stZ[k]||null,setItem:(k,v)=>{stZ[k]=String(v)},removeItem:k=>{delete stZ[k]}};
  vm.runInContext('var CAREER='+CAREER+';',cZero);
  const z=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('genius',${s},18)`,cZero)));
  /* 1205.10 I4 随版：K=0 时 34 岁倒挂数由 6/6 变 5/6（天才随机流位移）。
     取证结论不变 —— 单关通道② 仍**不足以**让全部 seed 反超峰值，
     季末 ri(1,2) 仍在兜底。锁改为「多数 seed 仍低于峰值」+ 精确计数。 */
  ok('H6a 取证记录：单关训练周衰退（K=0）不足以全面证红 —— 季末衰退兜底，34 岁仍 5/6 低于峰值',
    (()=>{const cz=mkCtx(t=>t.replace('const DECAY_AGE_K=0.45;','const DECAY_AGE_K=0;'));
      vm.runInContext('var CAREER='+CAREER+';',cz);
      const zz=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('genius',${s},18)`,cz)));
      return zz.filter(r=>r.ca34>0&&r.ca34<r.peakCA).length===5;})(),
    '两条通道互为兜底（季末 ri(1,2) 仍在）');
  ok('H6b 反事实·两条衰退通道同时关闭 → 34 岁 CA < 峰值不再 6/6（改锚锁可证红）',
    !z.every(r=>r.ca34>0&&r.ca34<r.peakCA),
    z.map(r=>r.ca34+'/'+r.peakCA).join(' '));
  /* H7~H9：文案停旧值必须可检（v8 纪律 5） */
  ok('H7 坏样本·中流峰值文案停 1205.8 值 230 → G1 证红（|230−233.2|=3.2 > 2）',
    Math.abs(230-avg(ON.hometown,'peakCA'))>2, f(Math.abs(230-avg(ON.hometown,'peakCA'))));
  ok('H8 坏样本·代价行停「6 点」→ G4 证红（|6−1.3|=4.7 > 2）',
    Math.abs(6-(avg(ON.genius,'peakCA')-avg(ON.hometown,'peakCA')))>2,
    f(Math.abs(6-(avg(ON.genius,'peakCA')-avg(ON.hometown,'peakCA')))));
  ok('H9 坏样本·弃子进球文案停 31 → G6 证红（|31−33.7|=2.7 > 2，此前无锁才全绿）',
    Math.abs(31-avg(ON.youth,'maxG'))>2, f(Math.abs(31-avg(ON.youth,'maxG'))));
  /* H10：分段 K 证伪 —— 中流读数与全程 0.45 完全相同 */
  const ctxSeg=mkCtx(t=>t);
  vm.runInContext('var CAREER='+CAREER+';',ctxSeg);
  vm.runInContext(`(function(){
    const src=null;
  })()`,ctxSeg);
  const segSrc=read('js/engine.js').replace(
    'if(af<0 && rnd()<Math.min(0.6,-af*DECAY_AGE_K)*decayMul){',
    'if(af<0 && rnd()<Math.min(0.6,-af*(G.age<=33?0.45:1.1))*decayMul){');
  const cSeg=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map});
  vm.runInContext(['leagues.js','data.js','league.js','cups.js'].map(x=>read('js/'+x)).join('\n')+'\n'+segSrc,cSeg);
  const stS={};
  cSeg.localStorage={getItem:k=>stS[k]||null,setItem:(k,v)=>{stS[k]=String(v)},removeItem:k=>{delete stS[k]}};
  vm.runInContext('var CAREER='+CAREER+';',cSeg);
  const segH=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('hometown',${s},18)`,cSeg)));
  ok('H10 反事实·分段 K（34+ 回 1.1）中流峰值与全程 0.45 逐比特相同 → 分段对身份差距零收益',
    JSON.stringify(segH.map(r=>[r.peakCA,r.peakAge]))===JSON.stringify(ON.hometown.map(r=>[r.peakCA,r.peakAge])),
    segH.map(r=>r.peakCA+'@'+r.peakAge).join(' '));
  const segG=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('genius',${s},18)`,cSeg)));
  ok('H11 反事实·分段 K 只砍天才老将窗口（落差 9.8 → 20.2，越 P1 护栏）',
    drop(segG,31,34)>15, f(drop(segG,31,34)));
  /* H12：空样本假绿的可检性 */
  ok('H12 坏样本·若用 18 季判 S3，落差为 null（假绿）→ E1/E2c 样本数锁可检',
    drop(ON.genius,34,36)===null&&drop(LONG.genius,34,36)!==null,
    `18季 ${f(drop(ON.genius,34,36))} / 22季 ${f(drop(LONG.genius,34,36))}`);
}

/* ---------- I. 版本号与既有守卫改锚可检 ---------- */
console.log('\n== I. 版本号与既有守卫改锚（防止两张皮）==');
{
  const VER='2026120519100';
  ok('I1 版本号 7 处一致 '+VER,
    (html.match(new RegExp(VER,'g'))||[]).length===7,
    String((html.match(new RegExp(VER,'g'))||[]).length));
  ok('I2 旧版本号 202612058100 零残留', !html.includes('202612058100'));
  const vo=read('tools/voice-1204.js');
  ok('I3 voice-1204 已补 ca34 且护栏改锚 34 岁',
    /ca34:\(rows\.find\(r=>r\.age===34\)\|\|\{ca:0\}\)\.ca/.test(vo)
    &&/paRun\.genius\.every\(o=>o\.ca34>0&&o\.ca34<o\.peakCA\)/.test(vo));
  ok('I4 voice-1204 保留 31 岁诚实披露锁（4/6）',
    /paRun\.genius\.filter\(o=>o\.ca31>0&&o\.ca31<o\.peakCA\)\.length===4/.test(vo));
  /* 用字符串包含判定，避免「正则里套正则」的转义层数错误 */
  ok('I5 voice-1204 医疗结构锁已改锁常量引用（不再钉死 1.1）',
    vo.includes('-af\\*DECAY_AGE_K')&&vo.includes('const DECAY_AGE_K=0\\.45;')
    &&!vo.includes('-af\\*1\\.1'));
  const p0b=read('tools/p0b-12054.js');
  ok('I6 p0b M2 held_constant 锁已随 K 释放改锚（含归因注释）',
    p0b.includes('-af\\*DECAY_AGE_K')&&/1205\.9/.test(p0b)&&/显式释放/.test(p0b));
  const p1c=read('tools/p1c-12056.js');
  ok('I7 p1c D7 改锚 34 岁 + D7b 诚实披露 + F5 校验改锚后硬锁仍在',
    /D7 天才 34 岁 CA 低于峰值/.test(p1c)&&/D7b 诚实披露/.test(p1c)
    &&p1c.includes('o\\.ca34>0&&o\\.ca34<o\\.peakCA'));
  const p2b=read('tools/p2b-12058.js');
  /* 1205.10 I4 随版：p2b B7 差距锚已由 3.0 改 1.3（天才峰值降 1.7）。 */
  ok('I8 p2b B/H/I 章已重定标（B6 233.2 / B7 1.3 / H14 28~33 / I3 31~33）',
    /233\.2/.test(p2b)&&/B7 差距 1\.3/.test(p2b)
    &&/H14 中流峰值年龄 28~33/.test(p2b)&&/31~33 岁/.test(p2b));
  const p1d=read('tools/p1d-12056.js');
  ok('I9 p1d 文案锚已换（B7 233.2 / B8 30.0 / B9 12~15 / B12 3 点）+ 补漏 B6b/B6c',
    /233\.2/.test(p1d)&&/30\.0/.test(p1d)&&/12~15 季/.test(p1d)
    &&/B6b 弃子最高进球文案/.test(p1d)&&/B6c 天才最高进球文案/.test(p1d));
  ok('I10 p1d 新增 D7/D8/D9 坏样本（停上一版锚点也可检）',
    /D7 坏样本/.test(p1d)&&/D8 坏样本/.test(p1d)&&/D9 坏样本/.test(p1d));
  const ra=read('tools/_runall-12056.js');
  ok('I11 全量清单已纳入 p2c-12059.js', /p2c-12059\.js/.test(ra));
}

console.log(`\n==== p2c-12059: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);