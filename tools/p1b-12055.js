/* ============================================================
   1205.5 · P1 批二守卫（M1 生涯声望接入转会兴趣，单变量）
   ------------------------------------------------------------
   病因：G.rep 只在退役 legacy 分（×0.8）与 repLabel 被消费，
   interestBase 的 rep 分量是 grade 算的「表现分」，与生涯声望无关。
   管理层约谈奖惩（+6/−4）、前三声望（+3/+4）、升级（+5）对转会零影响
   —— 探针实测 rep 2→100 兴趣差值 = 0，约谈激励闭环断裂。

   修法（单变量）：interestBase 的 rep 分量追加生涯声望加分
     bonus = min(12, max(0, (G.rep−2)×0.15))
   起点 2 = 开档基准（genius/youth 2、hometown 1 → bonus 0），
   K=0.15 与传奇加成同量级（+12 封顶），clamp(0,35) 不动。
   确定性，零 RNG，fit/need/listed/传奇加成/跨级衰减全部不动。

   信号注册（跑前写死，事后不追认）：
     pass  = 本套件全绿 + interest/grade-pay/coach 及其余全量套件全绿
     fail  = 任一守卫红（接入未生效 / 误伤既有地形）
     confounded = 基线套件红但本套件绿 → 停下归因，禁止加码
     stop  = 首季天才对 t1~t3 仍全灭被打破（max≥60，首季乱签）/
             英甲天才恐怖赛季跨级护栏被绕过（≥60）/
             interestBase 消耗 RNG / approachClub rnd 次数变化
             → 回滚 M1
   released_variables：1 个 —— interestBase rep 分量的生涯声望加分
   held_constant：fit/need 公式 / INTEREST_THRESHOLD=60 / 传奇加成 /
     listed +12 / 跨级衰减 / 年龄折扣 / clamp(0,35) / rnd 调用次数 /
     grade-pay stable 三季指纹（该路径无示好，interestBase 不进 RNG）

   运行：node tools/p1b-12055.js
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
const eng=read('js/engine.js'),ui=read('js/ui.js');

/* ---------- 0. 结构锁 ---------- */
console.log('== 0. 结构锁 ==');
ok('M1: 生涯声望加分常量存在（K=0.15 / 封顶 12 / 基准 2）',
  /const REP_INTEREST_K=0\.15;/.test(eng)&&/const REP_INTEREST_CAP=12;/.test(eng)
  &&/const REP_INTEREST_BASE=2;/.test(eng));
ok('M1: interestBase 接入生涯声望（rep 分量，clamp 35 不动）',
  /repInterestBonus/.test(eng)&&/rep=clamp\(rep\+repInterestBonus\(gg\),0,35\);/.test(eng));
ok('held_constant: fit/need/传奇/listed/阈值未动',
  /const fit=clamp\(25\+\(st-3-req\)\*12\.5,0,50\);/.test(eng)
  &&/const INTEREST_THRESHOLD=60;/.test(eng)
  &&/const listed=boardListed\(gg\)\?BOARD_LIST_DISCOUNT:0;/.test(eng)
  &&/if\(overRatio>1\) rep\+=Math\.min\(12,\(overRatio-1\)\*12\);/.test(eng));
ok('M1: UI 兴趣分解条披露声望分量（rep 条已含，无需新容器）',
  /ap-result-bar/.test(ui)&&/class="rep"/.test(ui));

/* ---------- 引擎上下文 ---------- */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
const MK=read('tools/interest-1204.js').match(/const MK=`([\s\S]*?)`;/)[1];

/* ---------- A. 接入生效（rep 敏感性） ---------- */
console.log('\n== A. 声望接入生效 ==');
{
  const sens=JSON.parse(run(`(function(){
    newGame('M1','前锋','genius','tech','poacher','none',4242,'stable');
    G.clubTier=3; G.clubIdx=8;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=12;});
    const s={season:1,club:'X',tier:3,age:22,apps:38,goals:18,assists:6,avgRating:7.1,
      standing:4,impact:30,impactAtk:24,impactOrg:4,impactDef:2,cups:null,stars:4.5,role:'poacher'};
    G.history=[s];
    const out=[];
    [2,10,20,40,60,100].forEach(r=>{ G.rep=r;
      out.push(interestBase(G,1,5,s).total); });
    return JSON.stringify(out);
  })()`));
  ok('rep 2→100 兴趣单调上升（旧口径恒 40.0）',
    sens.every((v,i)=>i===0||v>sens[i-1]), sens.map(v=>v.toFixed(1)).join(','));
  /* 基准值断言用「同画像 rep=2 vs 强制 bonus=0」配对（不硬编码 40.0 ——
     该画像 summary 带 impact，传奇加成会贡献小数尾差，与 M1 无关）。 */
  const base0=run(`(function(){ G.rep=2;
    const _b=repInterestBonus; repInterestBonus=function(){return 0;};
    const t=interestBase(G,1,5,G.history[0]).total;
    repInterestBonus=_b; return t; })()`);
  ok('rep=2（开档基准）零加分（与旧口径配对逐比特）',
    Math.abs(sens[0]-base0)<1e-12, `${sens[0].toFixed(4)} vs ${base0.toFixed(4)}`);
  ok('rep=100 加分封顶 +12（不无限膨胀）',
    Math.abs(sens[5]-sens[0]-12)<1e-9, (sens[5]-sens[0]).toFixed(2));
  ok('rep=40 加分 +5.7（K=0.15 线性段）',
    Math.abs(sens[3]-sens[0]-5.7)<1e-9, (sens[3]-sens[0]).toFixed(2));
  /* 零 RNG */
  const rng0=run('G.rngState');
  run('interestBase(G,1,5,G.history[0]); interestBase(G,2,3,G.history[0]);');
  ok('interestBase 仍零 RNG（预览原则）', run('G.rngState')===rng0);
  /* 老档 rep 缺失 → 基准 2，bonus 0（与 rep=2 配对逐比特） */
  const legacy=run(`(function(){ delete G.rep;
    return interestBase(G,1,5,G.history[0]).total; })()`);
  ok('老档无 rep 字段 → 零加分（回退旧口径）', Math.abs(legacy-sens[0])<1e-12, legacy.toFixed(4));
}

/* ---------- B. 激励闭环（约谈/前三/升级 → 兴趣） ---------- */
console.log('\n== B. 激励闭环 ==');
{
  /* 管理层兑现 +6 → 兴趣 +0.9；失信 −4 → 兴趣 −0.6（同画像配对） */
  const loop=JSON.parse(run(`(function(){
    newGame('M1B','前锋','genius','tech','poacher','none',4242,'stable');
    G.clubTier=3; G.clubIdx=8; G.rep=20;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=12;});
    const s={season:1,club:'X',tier:3,age:22,apps:38,goals:18,assists:6,avgRating:7.1,
      standing:4,impact:30,impactAtk:24,impactOrg:4,impactDef:2,cups:null,stars:4.5,role:'poacher'};
    G.history=[s];
    const t0=interestBase(G,1,5,s).total;
    G.rep=clamp(G.rep+BOARD_REP_OK,0,100);
    const tOk=interestBase(G,1,5,s).total;
    G.rep=20; G.rep=clamp(G.rep-BOARD_REP_FAIL,0,100);
    const tFail=interestBase(G,1,5,s).total;
    return JSON.stringify({t0:t0,tOk:tOk,tFail:tFail});
  })()`));
  ok('兑现承诺（+6 声望）→ 兴趣上升（闭环接通）',
    loop.tOk>loop.t0, `${loop.t0.toFixed(1)} → ${loop.tOk.toFixed(1)}`);
  ok('失信（−4 声望）→ 兴趣下降（奖惩对称）',
    loop.tFail<loop.t0, `${loop.t0.toFixed(1)} → ${loop.tFail.toFixed(1)}`);
  ok('奖惩幅度与 K 一致（+0.9 / −0.6）',
    Math.abs(loop.tOk-loop.t0-0.9)<1e-9&&Math.abs(loop.t0-loop.tFail-0.6)<1e-9,
    `+${(loop.tOk-loop.t0).toFixed(2)} / −${(loop.t0-loop.tFail).toFixed(2)}`);
}

/* ---------- C. 护栏（stop 信号） ---------- */
console.log('\n== C. 护栏（stop 信号）==');
{
  /* 首季天才（真实 38 周）对 t1~t3 仍全灭 */
  const first=JSON.parse(run(`(function(){
    newGame('M1弱','前锋','genius','tech','poacher','none',11,'stable');
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,0); viewRound++;
      G.fitness=fitMax(G); updateValue(G);
    }
    advanceSeason();
    const s=G.history[G.history.length-1];
    const maxs=[];
    for(let t=1;t<=3;t++){
      let mx=0; for(let i=0;i<20;i++){ const b=interestBase(G,t,i,s); if(b.total>mx)mx=b.total; }
      maxs.push(mx);
    }
    return JSON.stringify({rep:G.rep,maxs:maxs});
  })()`));
  ok('首季天才对 t1~t3 仍全灭（max<60，首季不乱签）',
    first.maxs.every(v=>v<60), `rep=${first.rep} max=[${first.maxs.map(v=>v.toFixed(1)).join(',')}]`);
  /* 英甲天才恐怖赛季跨级护栏 */
  run(`${MK}(3,5,22,777)`);
  run(`(function(){const h=G.history[G.history.length-1];
    h.apps=48;h.goals=74;h.assists=42;h.avgRating=8.6;h.impact=167;h.stars=5;})()`);
  const plM=run('interestBase(G,1,2,G.history[G.history.length-1]).total');
  ok('英甲天才恐怖赛季仍够不着英超争冠（跨级衰减不被声望绕过）',
    plM<60, plM.toFixed(1));
  /* 恐怖赛季区分度仍在（interest B2 同口径） */
  run(`${MK}(1,5,27,424242)`);
  const normalS=JSON.parse(run('JSON.stringify(interestBase(G,1,2,G.history[G.history.length-1]))'));
  run(`(function(){const h=G.history[G.history.length-1];
    h.apps=48;h.goals=74;h.assists=42;h.avgRating=8.6;h.impact=167;h.stars=5;})()`);
  const monster=JSON.parse(run('JSON.stringify(interestBase(G,1,2,G.history[G.history.length-1]))'));
  ok('恐怖赛季 > 普通 S（区分度不被声望抹平）',
    monster.total>normalS.total+5, `${monster.total.toFixed(1)} vs ${normalS.total.toFixed(1)}`);
  ok('普通 S rep 仍受控（≤28+声望加分，不批发核心）',
    normalS.rep<=28+12, normalS.rep.toFixed(1));
  /* approachClub rnd 次数不变（成功路径 3 次：jitter+浮动+年限） */
  const rndN=run(`(function(){
    newGame('M1R','前锋','genius','tech','poacher','none',4242,'stable');
    G.clubTier=5; G.clubIdx=8; G.rep=50;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=17;});
    G.league=createLeague(5,8,null,calcCA(G));
    fixtures=genFixture(G); viewRound=0;
    const s={season:1,club:'X',tier:5,age:22,apps:38,goals:30,assists:10,avgRating:7.8,
      standing:1,impact:60,impactAtk:48,impactOrg:8,impactDef:4,cups:null,stars:5,role:'poacher'};
    G.history=[s];
    let n=0; const _rnd=rnd; rnd=function(){n++;return _rnd();};
    const res=approachClub(G,5,10);
    rnd=_rnd;
    return JSON.stringify({n:n,ok:res.ok});
  })()`);
  const rn=JSON.parse(rndN);
  ok('approachClub rnd 次数不变（接入不新增随机）', rn.n===3||rn.n===1, rndN);
}

/* ---------- D. 真实生涯地形（三身份配对） ---------- */
console.log('\n== D. 真实生涯地形 ==');
{
  /* 同 seed 配对：M1 生效 vs 强制 bonus=0（旧口径），
     首季兴趣地形必须逐比特一致（首季 rep≤4，bonus≤0.3 —— 允许微差但方向一致）；
     三季后高 rep 画像兴趣必须上升（闭环在长线生效）。 */
  const PAIR=`(function(origin,seed){
    newGame('M1D','前锋',origin,'none','poacher','none',seed,'stable');
    const out=[];
    for(let s=0;s<3;s++){
      fixtures=genFixture(G); viewRound=0;
      for(let r=0;r<38;r++){
        prepareMatchFitness();
        const fx=fixtures[viewRound];
        const m=simMatch(G,fx.opp,fx.home,'normal');
        m.round=viewRound; applyWeekResult(m,0); viewRound++;
        G.fitness=fitMax(G); updateValue(G);
      }
      advanceSeason();
      const h=G.history[G.history.length-1];
      let mx=0;
      for(let t=1;t<=5;t++) for(let i=0;i<20;i++){
        if(t===G.clubTier&&i===G.clubIdx) continue;
        const b=interestBase(G,t,i,h); if(b.total>mx)mx=b.total;
      }
      out.push({rep:G.rep,max:mx});
      if(G.offers.length) acceptOffer(0);
    }
    return JSON.stringify(out);
  })`;
  const a=JSON.parse(run(`${PAIR}('hometown',11)`));
  run(`repInterestBonus=function(){return 0;};`);
  const b=JSON.parse(run(`${PAIR}('hometown',11)`));
  ok('首季兴趣地形逐比特 = 旧口径（rep=2 零加分）',
    Math.abs(a[0].max-b[0].max)<1e-9, `${a[0].max.toFixed(2)} vs ${b[0].max.toFixed(2)}`);
  ok('三季后高 rep 画像兴趣上升（长线闭环生效）',
    a[2].max>b[2].max&&a[2].rep>b[2].rep-1,
    `rep ${a[2].rep} max ${a[2].max.toFixed(1)} > 旧 ${b[2].max.toFixed(1)}`);
  /* 恢复真实 bonus（上面强制 0 是旧口径对照） */
  run(`repInterestBonus=function(gg){
    return Math.min(REP_INTEREST_CAP,Math.max(0,(((gg||G).rep||REP_INTEREST_BASE)-REP_INTEREST_BASE)*REP_INTEREST_K));
  };`);
  ok('同 seed 双跑逐比特一致（确定性）',
    JSON.stringify(a)===run(`${PAIR}('hometown',11)`));
}

console.log(`\n== p1b-12055: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);