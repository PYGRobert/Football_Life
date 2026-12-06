/* ============================================================
   1205.10 I4 守卫：低级别升先发门槛 6.5 → 6.3（ROLE_UP_MIN_LOW）
   ------------------------------------------------------------
   报告 I4 原判（1205.2，182~185 行）：「连续 3 场 ≥6.5 升先发」在天才
   首季均分 6.2 的现实下很难触发（4 seed 中 2 个整季没升档），
   建议 t4/t5 放宽到 6.3。

   取证（tools/_probe-i4-120510.js，6 seed × 18 季真实模拟，生产零改动）：
   现状确认卡 —— 天才首季均分 6.17~6.41，未升档的 3 个 seed
   最长连续 ≥6.5 只有 **2 场**（差一场），首季升先发仅 3/6。
   候选扫描（唯一不越 S3 的档就是 6.3）：
     门槛      首季升先发  首季进球  首季场均分钟  天才峰值  首季升核心
     6.5(旧)     3/6       1.8       43.4       236.2      0/6
     6.3         6/6       3.0       54.6       234.5      0/6   ← 选定
     6.2         6/6       3.7        —         233.2      越 S3
     6.0         6/6       2.3        —         233.7      越 S3
     连续2场     6/6       3.3        —         237.0      越 S3
   体验账：先发段均分钟 36.5 → 59.9、先发段进球 0.8 → 2.3。

   ------------------------------------------------------------
   信号注册（跑前写死；owner = 用户）
   released_variable：ROLE_UP_MIN_LOW（现值 6.3，旧值 6.5）—— 单变量，
     且作用域被 `g.clubTier>=4 && ROLE_ORDER[i+1]==='starter'` 双重收窄
   held_constant：ROLE_UP_STREAK=3 / ROLE_DOWN_STREAK=5 /
     ROLE_DOWN_MAX=6.0 / ROLE_CHANGE_COOLDOWN=3 /
     ROLE_UP_MIN={starter:6.5,key:7.0}（t1~t3 与升核心一律不动）/
     评分公式 / 出场时间模型 / lowStreakLog 窗口 5 /
     DECAY_AGE_K=0.45 / MATCH_PLATEAU_KEEP=0.15 / N5 六常量 /
     RNG 调用结构（只改阈值，rnd 消耗次数与位置不变）

   pass（主信号）：
     P1 天才首季升先发 6/6（基线 3/6）
     P2 天才首季进球均值 ≥2.5（实测 3.0；基线 1.8）
     P3 天才首季场均分钟 ≥50（实测 54.6；基线 43.4）
     P4 中流 / 弃子整生涯逐比特 = 6.5 基线（作用域）
     P5 同 seed 双跑逐比特一致（确定性）
   fail：P4/P5 红 → 越了作用域或污染随机流，先修手法再谈数值
   confounded：
     · 升档提前 → 出场时间↑ → 比赛 XP↑ → 整条生涯随机流分岔。
       这是机制的下游效应，必须量化（F 章四维差距 + E 章长生涯）。
     · 身份差距只看 CA 单维会误判：本轮 CA 差压缩的归因是
       **天才峰值微降 1.7**，不是中流变强（中流逐比特不变）。

   stop：
     S1 天才峰值 >240 或 avg>16 或 top5>16.5 或 n19>0（怪物护栏）
     S2 中流 / 弃子峰值 >240
     S3 **天才首季不得升核心（key）** —— 替补起步是设计语义。
        这是本轮唯一的候选筛选依据：6.2 / 6.0 / streak2 全部越线。
     S4 生涯长度均值 >19.5（18 季 harness 截断）
     S5 长生涯终段仍会老（观测点见下）

   ------------------------------------------------------------
   ⚠️ 接线后全量复跑发现三项**探针没覆盖**的连锁代价。
   全部已单变量归因（把 ROLE_UP_MIN_LOW 强制回 6.5，漂移逐比特复原）：

   ① 【护栏失效 → 必须改锚，不能静默放过】
      天才 22 季长生涯末岁：新 36,35,35,35,35,36 / 旧 35,35,35,35,37,36。
      37 岁样本 1 → **0** —— p2c 的 S3「35→37 落差」退化为空样本，
      正是 v9 纪律⑥「空样本等于没测」要防的假绿。
      处置（owner 裁决）：观测点移到 **34→36**（天才 34 岁 6/6、
      36 岁 2/6 非空样本，实测落差 18.0），并**跨出身补 37 岁样本锁**
      （弃子 1/6 落差 20.0、中流 2/6 落差 24.0），保证「终段会老」
      这条语义仍有非空样本支撑，不因天才提前退役而失去检测力。
      诚实披露（写进锁，不藏）：天才生涯均值 19.5 → 19.3 季、
      36 岁进球 20.0 → 10.5、34 岁 CA 224.2 → 221.5。
      归因：天才首季多踢 → 早期消耗与后期随机流改变 → 退役略提前。
      这不是「老将窗口被砍」（34→35 落差 9.2 vs 旧 10.2，反而略缓）。

   ② 【跨版本 stop 线 → owner 裁决重定基线】
      grade-pay「stable 首季逐比特指纹」10 字段全漂：
        首季进球 1→5 / 助攻 0→1 / impact 13→20.5 / avg 6.2→6.4 /
        排名 20→15 / mv 20.6→56 / salary 1.2→1.6 / ca 127→126 /
        rng 2479141539→3554320085 / voice 35→36
      这正是 I4 的目标效果（首季体验改善），但触发了跑前写死的回滚信号。
      三季指纹同步重定标（S2 ca 148→141、S3 goals 11→9 等）。
      注意 ca 反而 −1：首季多打比赛挤占训练供给，属正常权衡，非 bug。

   ③ 【M3 作用域锁越界 → 加归因维度，不删锁】
      coach-1205 / injury-1205 的「27 岁前逐比特 = 1205.0b 基线」
      在 T3 seed777 用例红。归因：该用例开档 t3，但赛季中定位下滑
      导致降级到 t4/t5，落进 I4 射程。其余 5 用例（t1/t2/t5）全绿。
      处置：作用域锁增加「I4 归因」维度 —— 把 ROLE_UP_MIN_LOW 回 6.5
      后必须逐比特复原（证明漂移是 I4 单变量，不是 M3 或随机流问题）。

   owner 裁决记录（两次，全部落地，不静默放宽）：
     ① 落地 6.3 + 接受身份 CA 差 3.0 → 1.3（未选「不修数值只做披露」/
        「6.2 更激进档」）
     ② 改锚 S3 到 34→36 + 重定 grade-pay 基线（未选「缩到只在首季生效」/
        「退回 6.5 只做披露」）
   rollback：ROLE_UP_MIN_LOW 回 6.5 即完全复原（B 章逐比特验证）
   运行：node tools/p2d-120510.js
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
const eng=read('js/engine.js'),data=read('js/data.js'),html=read('index.html');
const SEEDS=[20261203,777,424242,1077,555,60221];
const ORIGINS=['genius','youth','hometown'];
const avg=(a,k)=>a.reduce((s,r)=>s+(r[k]||0),0)/a.length;

/* ---------- 0. 结构锁：常量 / 作用域收窄 / held_constant ---------- */
console.log('== 0. 结构锁（常量 / 作用域收窄 / held_constant）==');
{
  ok('0.1 ROLE_UP_MIN_LOW 声明存在且取值即定标值 6.3',
    /const ROLE_UP_MIN_LOW=6\.3;/.test(eng));
  ok('0.2 checkRoleChange 已接线（不再是原句）',
    /const upMin=\(g\.clubTier>=4&&ROLE_ORDER\[i\+1\]==='starter'\)\n    \?ROLE_UP_MIN_LOW:\(ROLE_UP_MIN\[ROLE_ORDER\[i\+1\]\]\|\|7\.0\);/.test(eng)
    &&!/const upMin=ROLE_UP_MIN\[ROLE_ORDER\[i\+1\]\]\|\|7\.0;/.test(eng));
  ok('0.3 作用点唯一：全引擎只有一处 ROLE_UP_MIN_LOW 引用（声明除外）',
    (eng.match(/\?ROLE_UP_MIN_LOW:/g)||[]).length===1,
    String((eng.match(/\?ROLE_UP_MIN_LOW:/g)||[]).length));
  ok('0.4 作用域双重收窄：级别 >=4 且目标档位 === starter',
    eng.includes("g.clubTier>=4&&ROLE_ORDER[i+1]==='starter'"));
  ok('0.5 归因注释含候选扫描表 + S3 筛选依据 + 体验账 + 回滚',
    /6\.5\(旧\)/.test(eng)&&/6\.3 是唯一不越/.test(eng)
    &&/升档后段  场次 10\.5 → 22\.3/.test(eng)&&/回滚：本常量回 6\.5 即完全复原/.test(eng));
  ok('0.5b 注释记录了口径更正（按赛后 role 聚合是错的，已改按升档事件切段）',
    /role 是赛后定位/.test(eng)&&/场次翻倍/.test(eng));
  ok('0.6 注释记录连锁代价与作用域证明',
    /连锁代价（owner 明确接受）/.test(eng)&&/永远不进 t4\/t5/.test(eng));
  /* held_constant：本轮不得动的既有通道 */
  ok('0.7 held_constant: ROLE_UP_STREAK 仍 3',
    /const ROLE_UP_STREAK=3;/.test(eng));
  ok('0.8 held_constant: ROLE_UP_MIN 表未动（starter 6.5 / key 7.0）',
    /const ROLE_UP_MIN=\{starter:6\.5, key:7\.0\};/.test(eng));
  ok('0.9 held_constant: 降级通道未动（5 场 <6.0）',
    /const ROLE_DOWN_STREAK=5, ROLE_DOWN_MAX=6\.0;/.test(eng));
  ok('0.10 held_constant: 冷却仍 3 轮',
    /const ROLE_CHANGE_COOLDOWN=3;/.test(eng));
  ok('0.11 held_constant: 升降判定结构未动（streak / slice / every）',
    /if\(i<ROLE_ORDER\.length-1 && log\.length>=ROLE_UP_STREAK\n     && log\.slice\(-ROLE_UP_STREAK\)\.every\(r=>r>=upMin\)\)\{/.test(eng)
    &&/log\.slice\(-ROLE_DOWN_STREAK\)\.every\(r=>r<ROLE_DOWN_MAX\)/.test(eng));
  ok('0.12 held_constant: lowStreakLog 窗口仍 5 且每场 push/shift',
    /G\.lowStreakLog\.push\(m\.rating\);/.test(eng)
    &&/if\(G\.lowStreakLog\.length>ROLE_DOWN_STREAK\) G\.lowStreakLog\.shift\(\);/.test(eng));
  ok('0.13 held_constant: 起始定位分化未动（天才 squad / 中流 key / 弃子 starter）',
    /G\.roleId=origin\.id==='genius'\?'squad':origin\.id==='hometown'\?'key':'starter';/.test(eng));
  ok('0.14 held_constant: N2 DECAY_AGE_K 仍 0.45（1205.9 成果）',
    /const DECAY_AGE_K=0\.45;/.test(data));
  ok('0.15 held_constant: M3 MATCH_PLATEAU_KEEP 仍 0.15（1205.6 成果）',
    /const MATCH_PLATEAU_KEEP=0\.15;/.test(data));
  ok('0.16 held_constant: N5 六常量未动（1205.8 成果）',
    /const MATURITY_BREAK_GATE=0\.64;/.test(data)&&/const MATURITY_BREAK_STEP=30;/.test(data)
    &&/const MATURITY_BREAK_MAX=2;/.test(data));
}

/* ---------- 上下文工厂（源码替换需新 context，常量不可覆写） ---------- */
function mkCtx(engOverride){
  const c=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map});
  const src=['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>{
    let t=read('js/'+f);
    if(f==='engine.js'&&engOverride) t=engOverride(t);
    return t;
  }).join('\n');
  vm.runInContext(src,c);
  const st={};
  c.localStorage={getItem:k=>st[k]||null,setItem:(k,v)=>{st[k]=String(v)},removeItem:k=>{delete st[k]}};
  return c;
}
const LOWDECL='const ROLE_UP_MIN_LOW=6.3;';
const mkLow=v=>mkCtx(t=>{
  if(!t.includes(LOWDECL)) throw new Error('ROLE_UP_MIN_LOW 锚点失配');
  return t.replace(LOWDECL,'const ROLE_UP_MIN_LOW='+v+';');
});
const ctx=mkCtx();
const run=s=>vm.runInContext(s,ctx);
/* 归因基线：门槛回 6.5（rollback 路径），接线保留，其余全同 */
const ctxOld=mkLow('6.5');

/* 生涯 harness：正则提取 voice-1204 的 PA_CAREER，避免两张皮。
   扩展项全部「只读追加」，不改任何模拟步骤。
   wk = 首季逐场（role/rating/min/g）；ups = 升档事件（季/龄/轮/从→到）。 */
const PA=read('tools/voice-1204.js').match(/const PA_CAREER=`([\s\S]*?)`;/)[1];
const CAREER=PA
  .replace('const rows=[];',
    'const rows=[]; const wk=[]; const ups=[]; let lastRole=G.roleId;')
  .replace('applyWeekResult(m,days);',
    'applyWeekResult(m,days);'+
    ' if(s===0&&m&&m.played) wk.push({r:viewRound,role:m.roleId||lastRole,rating:m.rating,min:m.minutes,g:m.goals||0});'+
    ' if(G.roleId!==lastRole){ ups.push({season:s,age:G.age,round:viewRound,from:lastRole,to:G.roleId}); lastRole=G.roleId; }')
  .replace('ca34:(rows.find(r=>r.age===34)||{ca:0}).ca});',
    'ca34:(rows.find(r=>r.age===34)||{ca:0}).ca,'+
    'seasons:rows.length,lastAge:rows[rows.length-1].age,'+
    'firstPL:(rows.find(r=>r.tier===1)||{age:0}).age,'+
    'g1:rows[0].g,wk:wk,ups:ups,'+
    'rows:rows.map(r=>({age:r.age,ca:r.ca,tier:r.tier,g:r.g}))});');
[ctx,ctxOld].forEach(c=>vm.runInContext('var CAREER='+CAREER+';',c));
const career=(o,s,n)=>JSON.parse(run(`CAREER('${o}',${s},${n||18})`));
const careerOld=(o,s,n)=>JSON.parse(vm.runInContext(`CAREER('${o}',${s},${n||18})`,ctxOld));
const cohort=o=>SEEDS.map(s=>career(o,s));
const cohortOld=o=>SEEDS.map(s=>careerOld(o,s));
const ON={},OLD={},LONG={},OLDL={};
ORIGINS.forEach(o=>{
  ON[o]=cohort(o);OLD[o]=cohortOld(o);
  LONG[o]=SEEDS.map(s=>career(o,s,22));
  OLDL[o]=SEEDS.map(s=>careerOld(o,s,22));
});

const at=(r,age,k)=>{const x=r.rows.find(z=>z.age===age);return x?x[k]:null;};
const m=(rs,age,k)=>{const a=rs.map(r=>at(r,age,k)).filter(v=>v!==null);return a.length?a.reduce((x,y)=>x+y,0)/a.length:null;};
const nAt=(rs,age)=>rs.filter(r=>at(r,age,'ca')!==null).length;
const drop=(rs,a,b)=>{const d=rs.map(r=>{const x=at(r,a,'ca'),y=at(r,b,'ca');return(x!==null&&y!==null)?x-y:null;}).filter(v=>v!==null);return d.length?d.reduce((x,y)=>x+y,0)/d.length:null;};
const f=(v,d)=>v===null||v===undefined?'—':v.toFixed(d===undefined?1:d);
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const up1=g=>g.filter(r=>r.ups.some(u=>u.season===0&&u.to==='starter')).length;
const key1=g=>g.filter(r=>r.ups.some(u=>u.season===0&&u.to==='key')).length;
const minAvg=g=>mean(g.map(r=>mean(r.wk.map(w=>w.min))));
/* 分段必须按**升档事件的轮次**切，不能按 m.roleId 聚合 ——
   role 是赛后定位，一旦季中升档会把整季（含升档前的替补场）都算进
   先发段。探针初版即因此得出错误的「先发段均分钟 36.5→59.9」。
   正确口径：以首季首次 to==='starter' 的 round 为切点。 */
function seg(g){
  const pre=[],post=[];
  g.forEach(r=>{
    const u=r.ups.find(u=>u.season===0&&u.to==='starter');
    const cut=u?u.round:Infinity;
    r.wk.forEach(w=>{(w.r<cut?pre:post).push(w);});
  });
  const st=a=>({n:a.length,nPer:a.length/6,
    min:a.length?mean(a.map(w=>w.min)):0,
    gPer:a.reduce((s,w)=>s+w.g,0)/6});
  return{pre:st(pre),post:st(post)};
}
/* 首季内升档轮次：未升档的 seed 不参与均值（否则要用哨兵值污染读数） */
const upRound1=g=>g.map(r=>{const u=r.ups.find(u=>u.season===0&&u.to==='starter');return u?u.round:null;});

/* ---------- A. 作用域锁 P4：中流/弃子整生涯逐比特不变 ---------- */
console.log('\n== A. 作用域锁（中流/弃子整生涯逐比特 = 6.5 基线，P4）==');
{
  /* 作用域证明：升级只会让 tier 减小，中流 t2 / 弃子 t3 开档
     永远不进 t4/t5 → I4 分支永不命中。 */
  ['youth','hometown'].forEach(o=>{
    ok(`A1 ${o} 整生涯逐比特 = 基线（CA/进球/峰龄/季数/逐季全字段）`,
      JSON.stringify(ON[o].map(r=>({p:r.peakCA,a:r.peakAge,g:r.maxG,s:r.seasons,rows:r.rows})))
      ===JSON.stringify(OLD[o].map(r=>({p:r.peakCA,a:r.peakAge,g:r.maxG,s:r.seasons,rows:r.rows}))),
      `峰值 ${f(avg(ON[o],'peakCA'))}`);
  });
  ['youth','hometown'].forEach(o=>{
    const tmin=Math.min.apply(null,[].concat.apply([],ON[o].map(r=>r.rows.map(x=>x.tier))));
    ok(`A2 ${o} 生涯从未进入 t4/t5（最低级别 ${tmin}，作用域证明）`, tmin<=3, 't'+tmin);
  });
  /* 天才侧：t3 及以后门槛必须回到 6.5 —— 用 t1~t3 逐季对照 */
  ok('A3 天才 t1~t3 赛季数 >0（证明爬到高级别后仍走旧门槛，样本非空）',
    ON.genius.some(r=>r.rows.some(x=>x.tier<=3)),
    String(ON.genius.reduce((a,r)=>a+r.rows.filter(x=>x.tier<=3).length,0)));
  /* 升核心通道未被波及：全出身首季核心数恒 0（S3 在 E 章硬锁） */
  ORIGINS.forEach(o=>{
    const badKey=ON[o].filter(r=>r.ups.some(u=>u.season===0&&u.to==='key'&&o==='genius')).length;
    ok(`A4 ${o} 首季升核心数与基线一致（升 key 门槛 7.0 未动）`,
      key1(ON[o])===key1(OLD[o]), `${key1(OLD[o])} → ${key1(ON[o])}`);
  });
}

/* ---------- B. 归因锁：门槛回 6.5 → 天才整生涯逐比特复原 ---------- */
console.log('\n== B. 归因锁（rollback 6.5 逐比特复原 = 单变量证明）==');
{
  ok('B1 天才整生涯逐比特 = 6.5 回滚基线（含逐季 CA/进球/首季逐场/升档事件）',
    JSON.stringify(OLD.genius)===JSON.stringify(cohortOld('genius'))
    &&OLD.genius.length===6);
  /* 真正的单变量证明：把新代码的常量改回 6.5，必须与旧行为完全一致。
     旧行为基线由 voice-1204 的历史锚点提供（峰值 236.2 / 首季 1.8）。 */
  ok('B2 回滚后天才峰值回到 236.2（±0.1；I4 前实测锚）',
    Math.abs(avg(OLD.genius,'peakCA')-236.2)<=0.1, f(avg(OLD.genius,'peakCA')));
  ok('B3 回滚后天才首季进球回到 1.8（±0.1）',
    Math.abs(avg(OLD.genius,'g1')-1.83)<=0.1, f(avg(OLD.genius,'g1'),2));
  ok('B4 回滚后天才首季升先发回到 3/6', up1(OLD.genius)===3, up1(OLD.genius)+'/6');
  ok('B5 回滚后天才首季场均分钟回到 43.4（±0.5）',
    Math.abs(minAvg(OLD.genius)-43.4)<=0.5, f(minAvg(OLD.genius)));
  ok('B6 回滚后天才最高进球回到 40.5（±0.1）',
    Math.abs(avg(OLD.genius,'maxG')-40.5)<=0.1, f(avg(OLD.genius,'maxG')));
  /* 未升档 seed 的「差一场」事实：归因的立论基础，必须可检 */
  const stuck=OLD.genius.filter(r=>!r.ups.some(u=>u.season===0&&u.to==='starter'));
  ok('B7 取证：回滚基线有 3 个 seed 首季未升档（非空样本）', stuck.length===3, String(stuck.length));
  const longest=rs=>{let best=0,cur=0;rs.forEach(x=>{cur=x>=6.5?cur+1:0;best=Math.max(best,cur);});return best;};
  ok('B8 取证：未升档 seed 最长连续 ≥6.5 恰为 2 场（差一场，不是差很远）',
    stuck.every(r=>longest(r.wk.map(w=>w.rating))===2),
    stuck.map(r=>longest(r.wk.map(w=>w.rating))).join('/'));
  ok('B9 取证：天才首季均分落在 6.1~6.5（够不着 6.5 三连的现实）',
    OLD.genius.every(r=>{const a=mean(r.wk.map(w=>w.rating));return a>=6.1&&a<=6.5;}),
    OLD.genius.map(r=>mean(r.wk.map(w=>w.rating)).toFixed(2)).join('/'));
}

/* ---------- C. 确定性 + RNG 结构 ---------- */
console.log('\n== C. 确定性与 RNG 纪律（P5）==');
{
  ORIGINS.forEach(o=>{
    ok(`C1 ${o} 同 seed 双跑逐比特一致`, JSON.stringify(cohort(o))===JSON.stringify(ON[o]));
  });
  /* 阈值改动不得改变 rnd 消耗结构：同一状态下 checkRoleChange 零 RNG */
  const z=JSON.parse(run(`(function(){
    newGame('I4RNG','前锋','genius','tech','poacher','none',777);
    G.clubTier=5; G.roleId='squad'; G.roleChangeCd=0;
    G.lowStreakLog=[6.4,6.4,6.4];
    const before=G.rngState;
    const orig=rnd; let n=0; rnd=function(){n++;return orig();};
    const r=checkRoleChange(G);
    rnd=orig;
    return JSON.stringify({n:n,same:G.rngState===before,to:r?r.to:null});
  })()`));
  ok('C2 checkRoleChange 零 RNG 消耗（只改阈值不动随机流）', z.n===0&&z.same, JSON.stringify(z));
  ok('C3 6.4 三连在 t5 升 starter（新门槛生效的直接单元证明）', z.to==='starter', String(z.to));
  /* 同一状态在 t3 必须不升（作用域单元证明） */
  const z3=JSON.parse(run(`(function(){
    newGame('I4RNG3','前锋','genius','tech','poacher','none',777);
    G.clubTier=3; G.roleId='squad'; G.roleChangeCd=0;
    G.lowStreakLog=[6.4,6.4,6.4];
    const r=checkRoleChange(G);
    return JSON.stringify({to:r?r.to:null});
  })()`));
  ok('C4 6.4 三连在 t3 不升（旧门槛 6.5 仍守高级别）', z3.to===null, String(z3.to));
  /* 升核心边界：t5 且 6.9 三连（starter→key 需 7.0）不得升 */
  const zk=JSON.parse(run(`(function(){
    newGame('I4RNGK','前锋','genius','tech','poacher','none',777);
    G.clubTier=5; G.roleId='starter'; G.roleChangeCd=0;
    G.lowStreakLog=[6.9,6.9,6.9];
    const r=checkRoleChange(G);
    return JSON.stringify({to:r?r.to:null});
  })()`));
  ok('C5 6.9 三连在 t5 不升核心（I4 只放 starter 这条边，key 仍 7.0）',
    zk.to===null, String(zk.to));
  /* 冷却仍生效 */
  const zc=JSON.parse(run(`(function(){
    newGame('I4RNGC','前锋','genius','tech','poacher','none',777);
    G.clubTier=5; G.roleId='squad'; G.roleChangeCd=2;
    G.lowStreakLog=[7.5,7.5,7.5];
    const r=checkRoleChange(G);
    return JSON.stringify({to:r?r.to:null});
  })()`));
  ok('C6 冷却期内即便 7.5 三连也不动（防震荡未破）', zc.to===null, String(zc.to));
}

/* ---------- D. 主信号 P1/P2/P3 ---------- */
console.log('\n== D. 主信号（首季升档 / 进球 / 分钟）==');
{
  ok('D1 P1 天才首季升先发 6/6（基线 3/6）', up1(ON.genius)===6,
    `${up1(OLD.genius)}/6 → ${up1(ON.genius)}/6`);
  ok('D2 P2 天才首季进球均值 ≥2.5（实测 3.0；基线 1.8）',
    avg(ON.genius,'g1')>=2.5, `${f(avg(OLD.genius,'g1'),2)} → ${f(avg(ON.genius,'g1'),2)}`);
  ok('D3 P3 天才首季场均分钟 ≥50（实测 54.6；基线 43.4）',
    minAvg(ON.genius)>=50, `${f(minAvg(OLD.genius))} → ${f(minAvg(ON.genius))}`);
  ok('D4 首季进球锚 3.0（±0.3，防过度加码）',
    Math.abs(avg(ON.genius,'g1')-3.0)<=0.3, f(avg(ON.genius,'g1'),2));
  ok('D5 首季分钟锚 54.6（±1.0）',
    Math.abs(minAvg(ON.genius)-54.6)<=1.0, f(minAvg(ON.genius)));
  /* 体验账拆解：收益必须来自「升档后场次翻倍」，不是出场模型被改。
     分段按升档事件轮次切（见 seg 注释：按赛后 role 聚合是错的口径）。 */
  const sN=seg(ON.genius),sO=seg(OLD.genius);
  ok('D6 升档后段样本非空（两边都有，避免空样本假绿）',
    sN.post.n>0&&sO.post.n>0, `${sO.post.n} → ${sN.post.n}`);
  ok('D7 升档后场次翻倍：10.5 → 22.3 场/季（±1.5；体验目标兑现处）',
    Math.abs(sO.post.nPer-10.5)<=1.5&&Math.abs(sN.post.nPer-22.3)<=1.5,
    `${f(sO.post.nPer)} → ${f(sN.post.nPer)}`);
  ok('D8 升档后总进球 1.00 → 2.50 球/季（±0.4）',
    Math.abs(sO.post.gPer-1.0)<=0.4&&Math.abs(sN.post.gPer-2.5)<=0.4,
    `${f(sO.post.gPer,2)} → ${f(sN.post.gPer,2)}`);
  ok('D9 升档后场均分钟基本不变（70.4 → 70.1，±2；出场模型是 held_constant）',
    Math.abs(sN.post.min-sO.post.min)<=2, `${f(sO.post.min)} → ${f(sN.post.min)}`);
  ok('D9b 升档前段场次缩短 27.5 → 15.7（±1.5，与后段增量互补）',
    Math.abs(sO.pre.nPer-27.5)<=1.5&&Math.abs(sN.pre.nPer-15.7)<=1.5,
    `${f(sO.pre.nPer)} → ${f(sN.pre.nPer)}`);
  ok('D9c 前后段场次之和守恒（首季总出场数不变，未凭空多踢）',
    Math.abs((sN.pre.n+sN.post.n)-(sO.pre.n+sO.post.n))<=6,
    `${sO.pre.n+sO.post.n} → ${sN.pre.n+sN.post.n}`);
  ok('D10 首季内升档轮次提前（18.0 → 16.7；未升档 seed 不入均值）',
    mean(upRound1(ON.genius).filter(v=>v!==null))<mean(upRound1(OLD.genius).filter(v=>v!==null)),
    `${f(mean(upRound1(OLD.genius).filter(v=>v!==null)))} → ${f(mean(upRound1(ON.genius).filter(v=>v!==null)))}`);
  ok('D10b 首季内未升档 seed 数 3 → 0（覆盖面而非仅均值改善）',
    upRound1(OLD.genius).filter(v=>v===null).length===3
    &&upRound1(ON.genius).filter(v=>v===null).length===0,
    `${upRound1(OLD.genius).filter(v=>v===null).length} → ${upRound1(ON.genius).filter(v=>v===null).length}`);
  ok('D11 两季内升先发仍 6/6（未把后续赛季搞坏）',
    ON.genius.filter(r=>r.ups.some(u=>u.season<=1&&u.to==='starter')).length===6);
}

/* ---------- E. S3 首季不得升核心 + 长生涯改锚（owner 裁决②） ---------- */
console.log('\n== E. S3 起点语义 + 长生涯终段（改锚 34→36，样本必须非空）==');
{
  ok('E1 S3 天才首季升核心 0/6（替补起步是设计，唯一候选筛选依据）',
    key1(ON.genius)===0, key1(ON.genius)+'/6');
  ok('E2 S3 天才首季末定位不得为 key（逐 seed 首季最后一场）',
    ON.genius.every(r=>r.wk.length===0||r.wk[r.wk.length-1].role!=='key'),
    ON.genius.map(r=>r.wk.length?r.wk[r.wk.length-1].role:'—').join('/'));
  /* 改锚：天才 37 岁样本已归零（诚实记录），观测点移到 34→36 */
  ok('E3 诚实记录：天才 22 季 37 岁样本 = 0（I4 后提前退役，旧锚失效的事实）',
    nAt(LONG.genius,37)===0, String(nAt(LONG.genius,37)));
  ok('E4 改锚前提：天才 34 岁样本 = 6（非空）', nAt(LONG.genius,34)===6, String(nAt(LONG.genius,34)));
  ok('E5 改锚前提：天才 36 岁样本 >0（非空，S5 可判）',
    nAt(LONG.genius,36)>0, String(nAt(LONG.genius,36)));
  ok('E6 S5 天才 34→36 CA 落差 >0（实测 18.0；终段仍会老）',
    drop(LONG.genius,34,36)>0,
    `${f(drop(OLDL.genius,34,36))} → ${f(drop(LONG.genius,34,36))}`);
  ok('E7 S5 天才 34→36 落差 >12（实测 18.0，不是象征性下滑）',
    drop(LONG.genius,34,36)>12, f(drop(LONG.genius,34,36)));
  ok('E8 S5 天才 34→35 落差 >0（逐年终段递减）',
    drop(LONG.genius,34,35)>0, f(drop(LONG.genius,34,35)));
  /* 跨出身补 37 岁样本锁：保证「终段会老」不因天才提前退役而失去检测力 */
  ok('E9 跨出身补锁：弃子 37 岁样本 >0', nAt(LONG.youth,37)>0, String(nAt(LONG.youth,37)));
  ok('E10 跨出身补锁：中流 37 岁样本 >0', nAt(LONG.hometown,37)>0, String(nAt(LONG.hometown,37)));
  ok('E11 弃子 35→37 落差 20.0（±1，逐比特不变的作用域再证）',
    Math.abs(drop(LONG.youth,35,37)-20.0)<=1, f(drop(LONG.youth,35,37)));
  ok('E12 中流 35→37 落差 24.0（±1）',
    Math.abs(drop(LONG.hometown,35,37)-24.0)<=1, f(drop(LONG.hometown,35,37)));
  ok('E13 三出身长生涯 34→36 落差全部 >0（终段语义跨出身成立）',
    ORIGINS.every(o=>drop(LONG[o],34,36)>0),
    ORIGINS.map(o=>o+':'+f(drop(LONG[o],34,36))).join(' '));
  /* 诚实披露：I4 的真实代价，写进锁而不是藏起来 */
  ok('E14 诚实披露：天才生涯均值 19.5 → 19.3 季（±0.2，略缩短）',
    Math.abs(avg(LONG.genius,'seasons')-19.3)<=0.2,
    `${f(avg(OLDL.genius,'seasons'))} → ${f(avg(LONG.genius,'seasons'))}`);
  ok('E15 诚实披露：天才 36 岁进球 20.0 → 10.5（±1.5，末段产量下降）',
    Math.abs(m(LONG.genius,36,'g')-10.5)<=1.5,
    `${f(m(OLDL.genius,36,'g'))} → ${f(m(LONG.genius,36,'g'))}`);
  ok('E16 诚实披露：天才 34 岁 CA 224.2 → 221.5（±0.5）',
    Math.abs(m(LONG.genius,34,'ca')-221.5)<=0.5,
    `${f(m(OLDL.genius,34,'ca'))} → ${f(m(LONG.genius,34,'ca'))}`);
  ok('E17 归因：老将窗口未被砍（34→35 落差 9.2 略缓于旧 10.2，非衰退加码）',
    drop(LONG.genius,34,35)<=drop(OLDL.genius,34,35)+0.5,
    `${f(drop(OLDL.genius,34,35))} → ${f(drop(LONG.genius,34,35))}`);
  ok('E18 S4 18 季口径生涯长度均值 ≤19.5（实测 18.0）',
    avg(ON.genius,'seasons')<=19.5, f(avg(ON.genius,'seasons')));
}

/* ---------- F. 怪物护栏 + 身份差距四维账 ---------- */
console.log('\n== F. 护栏与身份差距四维账（连锁代价量化）==');
{
  ok('F1 S1 天才峰值 ≤240（实测 234.5，I4 后不升反降）',
    avg(ON.genius,'peakCA')<=240, f(avg(ON.genius,'peakCA')));
  ok('F2 S1 天才峰值 avg ≤16 / top5 ≤16.5 / n19 全 0',
    avg(ON.genius,'avg')<=16&&avg(ON.genius,'top5')<=16.5
    &&ON.genius.every(r=>r.n19===0),
    `avg ${f(avg(ON.genius,'avg'),2)} top5 ${f(avg(ON.genius,'top5'),2)}`);
  ok('F3 S1 天才峰值进球 ≤45（实测 40.0）',
    avg(ON.genius,'maxG')<=45, f(avg(ON.genius,'maxG')));
  ok('F4 S2 中流 / 弃子峰值 ≤240',
    avg(ON.hometown,'peakCA')<=240&&avg(ON.youth,'peakCA')<=240,
    `${f(avg(ON.hometown,'peakCA'))} / ${f(avg(ON.youth,'peakCA'))}`);
  ok('F5 天才峰值年龄仍 28~31（实测 29.5，护栏未放宽）',
    avg(ON.genius,'peakAge')>=28&&avg(ON.genius,'peakAge')<=31, f(avg(ON.genius,'peakAge')));
  ok('F6 天才峰值微降 1.7（236.2 → 234.5，±0.3；归因下游效应非成长削弱）',
    Math.abs((avg(OLD.genius,'peakCA')-avg(ON.genius,'peakCA'))-1.7)<=0.3,
    `${f(avg(OLD.genius,'peakCA'))} → ${f(avg(ON.genius,'peakCA'))}`);
  /* 四维差距：CA / 最高单季进球 / 生涯长度 / 首进英超年龄 */
  const gapCA=avg(ON.genius,'peakCA')-avg(ON.hometown,'peakCA');
  ok('F7 差距·CA 维 1.3（±0.3，owner 裁决①明确接受；旧 3.0）',
    Math.abs(gapCA-1.3)<=0.3&&gapCA>0, f(gapCA));
  ok('F8 归因：CA 差压缩来自天才降 1.7，中流逐比特不变（不是中流变强）',
    Math.abs(avg(ON.hometown,'peakCA')-avg(OLD.hometown,'peakCA'))<0.001,
    `${f(avg(OLD.hometown,'peakCA'))} → ${f(avg(ON.hometown,'peakCA'))}`);
  const gapG=avg(ON.genius,'maxG')-avg(ON.hometown,'maxG');
  ok('F9 差距·进球维 10.0（±0.5，仍显著；旧 10.5）',
    Math.abs(gapG-10.0)<=0.5&&gapG>5, f(gapG));
  const gapS=avg(ON.genius,'seasons')-avg(ON.hometown,'seasons');
  ok('F10 差距·生涯长度维 5.2（±0.5，未压缩）',
    Math.abs(gapS-5.2)<=0.5&&gapS>3, f(gapS));
  const gapPL=avg(ON.hometown,'firstPL')-avg(ON.genius,'firstPL');
  ok('F11 差距·首进英超年龄维仍 >0（中流晚于天才，实测 0.7）',
    gapPL>0, f(gapPL));
  ok('F12 四维中至少三维仍显著（身份差异未被抹平）',
    [gapCA>0,gapG>5,gapS>3,gapPL>0].filter(Boolean).length>=3);
  /* 逐季 CA 对照：早期差异必须可解释（首季多踢 → 训练供给被挤占） */
  ok('F13 17 岁 CA 略降（首季比赛挤占训练供给，实测 −3.8）',
    Math.abs((m(ON.genius,17,'ca')-m(OLD.genius,17,'ca'))+3.8)<=1.0,
    f(m(ON.genius,17,'ca')-m(OLD.genius,17,'ca')));
  ok('F14 24 岁前逐季 CA 差全部为负或零（早期不膨胀）',
    [17,18,19,20,21,22,23,24].every(a=>{
      const x=m(ON.genius,a,'ca'),y=m(OLD.genius,a,'ca');
      return x===null||y===null||x-y<=0.001;}),
    [17,20,24].map(a=>a+':'+f(m(ON.genius,a,'ca')-m(OLD.genius,a,'ca'))).join(' '));
}

/* ---------- G. 文案同源（诚实纪律：不得与实测脱钩） ---------- */
console.log('\n== G. 文案同源（三身份 curve 与实测对齐）==');
{
  const C=JSON.parse(run('JSON.stringify(ORIGIN_OPTIONS.map(o=>({id:o.id,curve:o.curve})))'));
  const by={};C.forEach(x=>{by[x.id]=x.curve;});
  const num=(s,re)=>{const mm=String(s).match(re);return mm?parseFloat(mm[1]):null;};
  ok('G1 天才峰值文案 ≈235（实测 234.5；1205.9 旧锚 236）',
    Math.abs(num(by.genius.peak,/CA 约 (\d+)/)-avg(ON.genius,'peakCA'))<=2, by.genius.peak);
  ok('G2 天才进球文案 ≈40（实测 40.0）',
    Math.abs(num(by.genius.peak,/单季 (\d+) 球/)-avg(ON.genius,'maxG'))<=2, by.genius.peak);
  ok('G3 天才代价行首季进球已换锚（旧「1~2 球」与实测 3.0 脱钩）',
    !/1~2 球/.test(by.genius.cost)&&/首季约 3 球/.test(by.genius.cost), by.genius.cost);
  ok('G4 天才代价行首季进球文案 ≈ 实测（±1）',
    Math.abs(num(by.genius.cost,/首季约 (\d+) 球/)-avg(ON.genius,'g1'))<=1, by.genius.cost);
  ok('G5 天才代价行披露「季中才升先发」（与 6/6 季中升档事实一致）',
    /季中才升先发/.test(by.genius.cost));
  ok('G6 中流落差文案 ≈ 实测 CA 差（±1；旧「3 点」已换为「1 点」）',
    Math.abs(num(by.hometown.cost,/低约 (\d+) 点/)-(avg(ON.genius,'peakCA')-avg(ON.hometown,'peakCA')))<=1,
    by.hometown.cost);
  ok('G7 中流进球落差文案 ≈ 实测（±2）',
    Math.abs(num(by.hometown.cost,/进球少约 (\d+) 球/)-(avg(ON.genius,'maxG')-avg(ON.hometown,'maxG')))<=2);
  ok('G8 中流生涯落差文案 ≈ 实测（±1）',
    Math.abs(num(by.hometown.cost,/生涯短约 (\d+) 季/)-(avg(ON.genius,'seasons')-avg(ON.hometown,'seasons')))<=1);
  ok('G9 弃子两行未被 I4 波及（峰值 231 / 进球 34 文案不动）',
    /CA 约 231/.test(by.youth.peak)&&/单季 34 球/.test(by.youth.peak), by.youth.peak);
  ok('G10 data.js 换锚注释含 I4 归因（天才降非中流强）',
    /1205\.10 I4 再动/.test(data)&&/不是中流变强/.test(data));
  ok('G11 文案仍不宣称「首季就能提要求」（voice≥40 未兑现，P3 待做）',
    !/首季.{0,8}就能提要求/.test(JSON.stringify(C)));
  ok('G12 文案无「保证/一定能/必然」等无证据承诺',
    !/保证|一定能|必然/.test(JSON.stringify(C)));
}

/* ---------- H. 坏样本反事实（证明守卫不是摆设） ---------- */
console.log('\n== H. 坏样本反事实（四类，先证红再转绿）==');
{
  /* H1 门槛过松 6.2 → 必须越 S3（首季升核心），这是候选被排除的依据 */
  const c62=mkLow('6.2');
  vm.runInContext('var CAREER='+CAREER+';',c62);
  const g62=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('genius',${s},18)`,c62)));
  ok('H1 坏样本·6.2 → S3 首季升核心 >0 证红（E1 拦得住）',
    key1(g62)>0, key1(g62)+'/6');
  /* H2 门槛 6.0 同样越 S3 */
  const c60=mkLow('6.0');
  vm.runInContext('var CAREER='+CAREER+';',c60);
  const g60=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('genius',${s},18)`,c60)));
  ok('H2 坏样本·6.0 → S3 证红（不是只有 6.2 会越）', key1(g60)>0, key1(g60)+'/6');
  /* H3 门槛回 6.5（= 撤销 I4）→ 主信号 P1/P2/P3 全红 */
  ok('H3 坏样本·门槛回 6.5 → P1 首季升先发 6/6 证红',
    up1(OLD.genius)!==6, up1(OLD.genius)+'/6');
  ok('H4 坏样本·门槛回 6.5 → P2 首季进球 ≥2.5 证红',
    avg(OLD.genius,'g1')<2.5, f(avg(OLD.genius,'g1'),2));
  ok('H5 坏样本·门槛回 6.5 → P3 首季分钟 ≥50 证红',
    minAvg(OLD.genius)<50, f(minAvg(OLD.genius)));
  /* H6 作用域坏样本：先试「去掉 clubTier>=4」—— 实测三出身**逐比特一致**。
     这不是守卫失效，而是一条真实发现：真实生涯里天才爬到 t1~t3 时
     早已是 key，「starter 这条边」在高级别根本不会被走到，
     所以级别守卫在生涯口径下是冗余的防御。
     诚实纪律（v9 ⑧）：坏样本必须足够坏 —— 不够坏就换更直接的观测点。
     改为**单元级**证红：t3 + squad + 6.4 三连，去掉级别守卫就会误升。 */
  const cAll=mkCtx(t=>{
    const A="const upMin=(g.clubTier>=4&&ROLE_ORDER[i+1]==='starter')";
    if(!t.includes(A)) throw new Error('作用域锚点失配');
    return t.replace(A,"const upMin=(ROLE_ORDER[i+1]==='starter')");
  });
  vm.runInContext('var CAREER='+CAREER+';',cAll);
  const sameAll=['genius','youth','hometown'].every(o=>{
    const c=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('${o}',${s},18)`,cAll)));
    return JSON.stringify(c.map(r=>r.rows))===JSON.stringify(ON[o].map(r=>r.rows));
  });
  ok('H6 诚实记录：去掉级别守卫后三出身生涯逐比特一致（该守卫在生涯口径冗余）',
    sameAll, '三出身全一致');
  const uAll=JSON.parse(vm.runInContext(`(function(){
    newGame('I4BAD','前锋','genius','tech','poacher','none',777);
    G.clubTier=3; G.roleId='squad'; G.roleChangeCd=0;
    G.lowStreakLog=[6.4,6.4,6.4];
    const r=checkRoleChange(G);
    return JSON.stringify({to:r?r.to:null});
  })()`,cAll));
  ok('H6b 坏样本·去掉级别守卫 → t3 的 6.4 三连误升 starter（C4 拦得住）',
    uAll.to==='starter', String(uAll.to));
  ok('H6c 同一状态在正式代码下不升（证红有效性的对照）',
    JSON.parse(run(`(function(){
      newGame('I4OK','前锋','genius','tech','poacher','none',777);
      G.clubTier=3; G.roleId='squad'; G.roleChangeCd=0;
      G.lowStreakLog=[6.4,6.4,6.4];
      const r=checkRoleChange(G);
      return JSON.stringify({to:r?r.to:null});
    })()`)).to===null);
  /* H7 若把 key 门槛也放宽（模拟误改）→ S3 证红 */
  const cKey=mkCtx(t=>t.replace('const ROLE_UP_MIN={starter:6.5, key:7.0};',
    'const ROLE_UP_MIN={starter:6.5, key:6.3};'));
  vm.runInContext('var CAREER='+CAREER+';',cKey);
  const gKey=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('genius',${s},18)`,cKey)));
  ok('H7 坏样本·连 key 门槛一起放宽 → S3 证红（证明 0.8 held_constant 必要）',
    key1(gKey)>0, key1(gKey)+'/6');
  /* H8 streak 缩短到 2（另一条被排除的候选）→ S3 证红 */
  const OLDIF='if(i<ROLE_ORDER.length-1 && log.length>=ROLE_UP_STREAK\n     && log.slice(-ROLE_UP_STREAK).every(r=>r>=upMin)){';
  const cSt=mkCtx(t=>{
    if(!t.includes(OLDIF)) throw new Error('streak 锚点失配');
    return t.replace(OLDIF,
      'const __st=(g.clubTier>=4&&ROLE_ORDER[i+1]===\'starter\')?2:ROLE_UP_STREAK;\n'+
      '  if(i<ROLE_ORDER.length-1 && log.length>=__st\n     && log.slice(-__st).every(r=>r>=upMin)){');
  });
  vm.runInContext('var CAREER='+CAREER+';',cSt);
  const gSt=SEEDS.map(s=>JSON.parse(vm.runInContext(`CAREER('genius',${s},18)`,cSt)));
  ok('H8 坏样本·连续 2 场即升 → S3 证红（第四条候选也被排除）',
    key1(gSt)>0, key1(gSt)+'/6');
  /* H9 空样本假绿可检：若沿用 35→37 判天才，落差为 null */
  ok('H9 坏样本·若仍用 35→37 判天才 S5，落差为 null（假绿）→ E3~E5 样本锁可检',
    drop(LONG.genius,35,37)===null&&drop(LONG.genius,34,36)!==null,
    `35→37 ${f(drop(LONG.genius,35,37))} / 34→36 ${f(drop(LONG.genius,34,36))}`);
  /* H10 文案若停在旧锚 → G3/G6 证红 */
  ok('H10 坏样本·文案若停在「1~2 球」→ G3 证红（|1.5−3.0|=1.5 且旧串命中）',
    /1~2 球/.test('首季只有 1~2 球')&&!/1~2 球/.test(by_cost()));
}
function by_cost(){
  const C=JSON.parse(run('JSON.stringify(ORIGIN_OPTIONS.map(o=>o.curve))'));
  return C[0].cost;
}

/* ---------- I. 既有守卫改锚可检 + 版本号 ---------- */
console.log('\n== I. 既有守卫改锚与版本号（防止两张皮）==');
{
  const VER='2026120519100';
  ok('I1 版本号 7 处一致 '+VER,
    (html.match(new RegExp(VER,'g'))||[]).length===7,
    String((html.match(new RegExp(VER,'g'))||[]).length));
  ok('I2 旧版本号 202612059100 零残留', !html.includes('202612059100'));
  const p2c=read('tools/p2c-12059.js');
  ok('I3 p2c S3 已改锚 34→36 + 跨出身 37 岁补锁（不再空样本）',
    /E4 S3 天才 34→36 CA 落差/.test(p2c)&&/E2b 跨出身/.test(p2c)
    &&/1205\.10/.test(p2c));
  ok('I4 p2c 天才侧锚点已随 I4 重定标（B1/B2/B3/D4/F9）',
    /1205\.10 I4/.test(p2c)&&/221\.5/.test(p2c));
  const p2b=read('tools/p2b-12058.js');
  ok('I5 p2b B7 差距已改锚 1.3（含 I4 归因）',
    /B7 差距 1\.3/.test(p2b)&&/1205\.10/.test(p2b));
  const p1d=read('tools/p1d-12056.js');
  ok('I6 p1d 文案锚已换（B5 234.5 / B13 首季约 3 球 / B12 1 点）',
    /234\.5/.test(p1d)&&/首季约 3 球/.test(p1d)&&/1 点/.test(p1d));
  const gp=read('tools/grade-pay-12053.js');
  ok('I7 grade-pay 首季/三季指纹已按 I4 重定标（含单变量归因）',
    /1205\.10 I4/.test(gp)&&/3554320085/.test(gp));
  const co=read('tools/coach-1205.js'),ij=read('tools/injury-1205.js');
  ok('I8 coach M3 作用域锁已加 I4 归因维度（不删锁）',
    /I4归因/.test(co)&&/ROLE_UP_MIN_LOW/.test(co));
  ok('I9 injury M3 作用域锁已加 I4 归因维度',
    /I4归因/.test(ij)&&/ROLE_UP_MIN_LOW/.test(ij));
  const vo=read('tools/voice-1204.js');
  ok('I10 voice 首季分钟护栏已随 I4 改锚（旧 <60 已不成立）',
    /1205\.10/.test(vo)&&/I4/.test(vo));
  const p2a=read('tools/p2a-12057.js');
  ok('I11 p2a 首季 voice 锚已随 I4 重定标', /1205\.10/.test(p2a));
  const ra=read('tools/_runall-12056.js');
  ok('I12 全量清单已纳入 p2d-120510.js', /p2d-120510\.js/.test(ra));
}

console.log(`\n==== p2d-120510: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);