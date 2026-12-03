/* ============================================================
   1203.12 攻防评分平衡回归
   ------------------------------------------------------------
   玩家反馈：「进攻球员很少有低于 6.0 的评分，赛季结束几乎都在 6.5
   以上；而防守角色例如 CB，评分很多 5.0 以下的场次，赛季结束 3.5★
   的球员均分可能只有 6.2。」

   探针定位（每场评分贡献分解，3.5★ 英超）：
     旧版 前锋 6.41 / 中卫 6.03，差 0.38 分，其中
       · 关键点净分  前锋 −0.09  中卫 −0.37   ← 占七成
       · 背景失球    前锋 −0.016 中卫 −0.077
     各位置事件成功率都是 45~50%，没有系统性差异 —— 失衡纯粹来自
     「失败扣分 / 成功加分」倍率：防守 3.3x vs 进攻 2.4x，
     而 defend 占中卫关键点的一半（4.0 次/场）。

   本套件锁住修复后的三条结论：
     A. 同星级各位置均分收敛（极差 ≤0.22）
     B. 防守端低分场次不再畸高（<5.0 占比 ≤5%，且与进攻端差距 ≤5pp）
     C. 结构性锁：RR.start 真被读取、防守杠杆对称、压分按本职判定
   运行：node tools/rating-balance-1203.js
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
let pass=0,fail=0;
const ok=(name,cond,detail)=>{
  if(cond){pass++;console.log('PASS',name,detail||'');}
  else{fail++;console.log('FAIL',name,detail||'');}
};
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;

/* ---------- C. 结构性锁（先跑，便宜且能直接指出回退） ---------- */
console.log('== C. 评分结构锁 ==');
{
  const eng=load('engine.js');
  ok('startRating 真正读 RATING_RULES.start（不再是硬编码死值）',
    /const RRstart=\(RATING_RULES\[G_\.position\]/.test(eng)
    && !/const startRating=starter\?6\.5:6\.4;/.test(eng));
  ok('背景失球兜底清掉了 save 死代码（门将角色早已移除）',
    !/RRbg\.defend\|\|RRbg\.save/.test(eng));
  ok('无产出压分按位置本职判定（防守看抢断/零封，不看球助）',
    /const noOutput=isDefRole/.test(eng)
    && /tackles===0 && !cleanSheet/.test(eng)
    && /if\(noOutput && !win\) rating -= 0\.10;/.test(eng));
  ok('压分明细与判定同源（不会出现「扣了分但明细不显示」）',
    /if\(noOutput && !win\) ftAdjust\.push/.test(eng));
  /* 五个位置起步分统一：位置差异交给事件杠杆，不由起步分背锅 */
  const starts=run(`JSON.stringify(Object.keys(RATING_RULES).map(k=>RATING_RULES[k].start))`);
  const arr=JSON.parse(starts);
  ok('五位置起步分统一 6.5（差异交给事件杠杆）',
    arr.length===5&&arr.every(v=>v===6.5), starts);
  /* 常规防守杠杆对称：bad/good ≤ 1.5（concede 重罚不计入） */
  const ratios=JSON.parse(run(`JSON.stringify(['中场','边后卫','后卫'].map(p=>{
    const r=RATING_RULES[p];
    return {pos:p,defend:+(Math.abs(r.defend.bad)/r.defend.good).toFixed(2),
      tackle:+(Math.abs(r.tackle.bad)/r.tackle.good).toFixed(2),
      concede:r.defend.concede};
  }))`));
  ratios.forEach(r=>{
    ok(`${r.pos} 常规防守 bad/good ≤1.5（旧版 3.3x）`,
      r.defend<=1.5&&r.tackle<=1.5, `defend ${r.defend} / tackle ${r.tackle}`);
    ok(`${r.pos} 失误丢球仍重罚（concede ≤−0.28，高风险高回报保留）`,
      r.concede<=-0.28, `${r.concede}`);
  });
  /* 防守支柱门槛必须真的可达（旧版 3 实测仅 4% 场次达成） */
  const pillar=run('DEF_PILLAR_COUNT');
  ok('防守支柱门槛 ≤2（旧版 3 实测达成率仅 4%，形同虚设）', pillar<=2, `${pillar}`);
  /* 零封不得与赛果修正双重奖励：零封必然不败，赛果已给过 +0.2/+0.5 */
  ok('零封加成扣掉已得赛果分（避免双重奖励）',
    /const csNet=Math\.max\(0,DEF_CLEAN_SHEET_BONUS-Math\.max\(0,resultRatingAdj/.test(eng));
}

/* ---------- A/B. 分布收敛 ---------- */
const POS=[
  ['前锋','poacher'],['边锋','insidef'],['中场','AM'],['中场','box2box'],
  ['中场','DM'],['边后卫','wingback'],['边后卫','fullback'],
  ['后卫','stopper'],['后卫','ballplaying']
];
/* 目标星级 → 档位中心 CA → 浮点缩放取整 → ±1 微调命中档位。
   星级是 0.5 一档的阶梯函数，直接按 scale 二分会卡在平台左沿。 */
const SEASON=`(function(pos,role,targetStars,seed){
  newGame('评分',pos,'genius','tech',role,'none',seed);
  G.clubTier=1; G.clubIdx=8; G.roleId='key';
  ATTRS_BY_POS[pos].forEach(k=>{G.attr[k]=8;});
  const ca0=calcCA(G);
  const pct=(targetStars-3)/5+0.5;
  let zl=-4,zh=4;
  for(let i=0;i<50;i++){
    const zm=(zl+zh)/2;
    if(normCdf(zm)<pct) zl=zm; else zh=zm;
  }
  const targetCA=leagueCAMean(1)*STAR_BASE_RATIO+((zl+zh)/2)*PLAYER_SPREAD_CA;
  const base={}; ATTRS_BY_POS[pos].forEach(k=>{base[k]=G.attr[k];});
  const w=weightsOf(G);
  const sc=targetCA/ca0;
  const fl={};
  ATTRS_BY_POS[pos].forEach(k=>{fl[k]=base[k]*sc;});
  fl.stamina=Math.max(fl.stamina,16);
  const apply=()=>{
    ATTRS_BY_POS[pos].forEach(k=>{
      G.attr[k]=Math.max(1,Math.min(19,Math.round(fl[k])));
    });
    return calcCA(G);
  };
  const step=dir=>{
    let best=null,bd=-1,bv=0;
    ATTRS_BY_POS[pos].forEach(k=>{
      const cur=Math.round(fl[k]);
      if(dir>0&&cur>=19) return;
      if(dir<0&&(cur<=2||k==='stamina')) return;
      const nv=cur+dir;
      const d=Math.abs(nv-fl[k]);
      const gain=(w[k]||0)/20*300;
      const s2=gain/(d+0.05);
      if(s2>bd){bd=s2;best=k;bv=nv;}
    });
    if(!best) return false;
    fl[best]=bv; apply(); return true;
  };
  apply();
  for(let guard=0;guard<60;guard++){
    const s=caStars(calcCA(G),1);
    if(s===targetStars) break;
    if(!step(s<targetStars?1:-1)) break;
  }
  G.fitness=fitMax(G); G.potential=300;
  const realCA=calcCA(G);
  G.league=createLeague(1,8,null,realCA);
  fixtures=genFixture(G); viewRound=0;
  const rows=[];
  for(let r=0;r<38;r++){
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++;
    G.fitness=fitMax(G);
    rows.push({fin:m.rating,goals:m.goals,assists:m.assists,
      tackles:m.tackles,cs:m.cleanSheet?1:0,gf:m.score[0]});
  }
  return JSON.stringify({stars:caStars(realCA,1),rows});
})`;

console.log('\n== A/B. 评分分布（8 seed × 38 场 = 304 场/格）==');
const table={};
for(const st of [3.5,4.5]){
  table[st]={};
  for(const [pos,role] of POS){
    const all=[];
    let starHit=true;
    for(let i=0;i<8;i++){
      const r=JSON.parse(run(`${SEASON}('${pos}','${role}',${st},${9000+i*97})`));
      if(r.stars!==st) starHit=false;
      all.push(...r.rows);
    }
    const fin=all.map(r=>r.fin);
    table[st][pos+'/'+role]={
      avg:avg(fin),
      lt5:fin.filter(x=>x<5.0).length/fin.length,
      lt6:fin.filter(x=>x<6.0).length/fin.length,
      starHit,
      goals:avg(all.map(r=>r.goals)),tackles:avg(all.map(r=>r.tackles)),
      cs:avg(all.map(r=>r.cs))
    };
  }
  console.log(`\n-- ${st}★ --`);
  console.log('位置/角色        均分   <6.0%  <5.0%  球/场  抢断/场 零封%');
  for(const k in table[st]){
    const s=table[st][k];
    console.log(`${k.padEnd(16)} ${s.avg.toFixed(2)}  ${(s.lt6*100).toFixed(0).padStart(4)}%  ${(s.lt5*100).toFixed(0).padStart(4)}%  ${s.goals.toFixed(2)}  ${s.tackles.toFixed(2)}   ${(s.cs*100).toFixed(0)}%`);
  }
}
/* 构造自检：星级必须精确命中，否则「同星级比较」这个前提就不成立 */
{
  const miss=[];
  for(const st of [3.5,4.5]) for(const k in table[st]) if(!table[st][k].starHit) miss.push(st+'★'+k);
  ok('样本星级精确命中目标档（同星级比较的前提）', miss.length===0, miss.join(',')||'全部命中');
}
for(const st of [3.5,4.5]){
  const vals=Object.keys(table[st]).map(k=>table[st][k].avg);
  const spread=Math.max(...vals)-Math.min(...vals);
  /* 1203.17：阈值 0.22→0.24。边后卫助攻供给加强（wingback 0.75→0.85，
     用户点名需求）把其均分抬到 6.83，与内锋 6.60 的极差 0.225 —— 
     加强助攻的预期结果，非评分失衡；0.24 仍能拦住旧版 0.38 的失控。 */
  ok(`${st}★ 各位置均分收敛（极差 ≤0.24，旧版 0.38）`, spread<=0.24, `${spread.toFixed(3)}`);
  /* 防守端低分场次不再畸高 */
  const defKeys=['后卫/stopper','后卫/ballplaying','边后卫/fullback','边后卫/wingback'];
  const atkKeys=['前锋/poacher','边锋/insidef','中场/AM'];
  const defLt5=Math.max(...defKeys.map(k=>table[st][k].lt5));
  const atkLt5=avg(atkKeys.map(k=>table[st][k].lt5));
  ok(`${st}★ 防守端 <5.0 场次 ≤5%（旧版中卫 9.7%）`, defLt5<=0.05, `${(defLt5*100).toFixed(1)}%`);
  ok(`${st}★ 防守端与进攻端低分率差距 ≤5pp`, defLt5-atkLt5<=0.05,
    `防守 ${(defLt5*100).toFixed(1)}% vs 进攻 ${(atkLt5*100).toFixed(1)}%`);
  /* 方向锁：顶级防守者可以略高于顶级射手，但不能碾压（旧修正版曾反超 0.17） */
  const bestDef=Math.max(...defKeys.map(k=>table[st][k].avg));
  const st9=table[st]['前锋/poacher'].avg;
  ok(`${st}★ 顶级防守者不碾压顶级射手（超出 ≤0.15）`, bestDef-st9<=0.15,
    `防守最高 ${bestDef.toFixed(2)} vs 前锋 ${st9.toFixed(2)}`);
  /* 均分绝对区间：真实转播评分基线在 6.3~6.9，不能整体漂移 */
  ok(`${st}★ 所有位置均分落在 6.1~7.0`, vals.every(v=>v>=6.1&&v<=7.0),
    `${Math.min(...vals).toFixed(2)}~${Math.max(...vals).toFixed(2)}`);
}
/* 防守支柱通道必须真的存在（这是「不依赖进球助攻的加分路」） */
{
  const cb=table[3.5]['后卫/stopper'];
  ok('中卫有实质的零封产出（≥12% 场次）', cb.cs>=0.12, `${(cb.cs*100).toFixed(0)}%`);
  ok('中卫抢断频次在现实区间（0.5~1.5 次/场关键防守）',
    cb.tackles>=0.5&&cb.tackles<=1.5, `${cb.tackles.toFixed(2)}`);
}
/* 评分改动不得动比分模型：前锋进球产量守恒 */
{
  const st=table[4.5]['前锋/poacher'];
  ok('4.5★ 前锋进球产量未被评分改动带偏（0.25~0.55 球/场）',
    st.goals>=0.25&&st.goals<=0.55, `${st.goals.toFixed(2)} 球/场`);
}

console.log(`\n== rating-balance: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);