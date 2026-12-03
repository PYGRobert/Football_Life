/* 1203 校准：攻防平衡 + 五阶段成长曲线
   1) 各位置/角色的赛季进球、助攻、评分、零封分布（多 seed 平均）
   2) 生涯模拟：天才 17 岁起步，看 CA 峰值年龄与到英超 5★ 的时间
   运行：node tools/calibrate-1203.js */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);

/* ---- 1. 单季分布：固定能力画像，多 seed 跑 38 轮 ---- */
const SEASON=`(function(pos,role,seed,tier,attrLv){
  newGame('校准',pos,'youth','none',role,'taker',seed);
  G.clubTier=tier; G.clubIdx=8; G.roleId='key';
  G.league=createLeague(tier,8,null,calcCA(G));
  /* 统一画像：全属性 attrLv（顶级=17，中游=13） */
  (ATTRS_BY_POS[pos]||[]).forEach(k=>{G.attr[k]=attrLv;});
  G.attr.stamina=16; G.fitness=fitMax(G);
  G.potential=300;
  fixtures=genFixture(G); viewRound=0;
  let goals=0,assists=0,tackles=0,cs=0,rSum=0,motm=0,apps=0,impA=0,impO=0,impD=0;
  for(let r=0;r<38;r++){
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++;
    /* 不 applyWeekResult（避免成长污染画像），只记数据 */
    G.fitness=fitMax(G);
    goals+=m.goals; assists+=m.assists; tackles+=m.tackles;
    if(m.cleanSheet) cs++;
    rSum+=m.rating; if(m.motm) motm++; apps++;
    impA+=m.contribution.atk; impO+=m.contribution.org; impD+=m.contribution.def;
  }
  return {goals,assists,tackles,cs,avg:+(rSum/apps).toFixed(2),motm,
    impA:+impA.toFixed(1),impO:+impO.toFixed(1),impD:+impD.toFixed(1),
    imp:+(impA+impO+impD).toFixed(1)};
})`;

console.log('== 单季分布（38 场，key 定位，多 seed 平均）==');
const cases=[
  ['前锋','poacher',1,17,'顶级前锋@英超'],
  ['前锋','poacher',1,13,'中游前锋@英超'],
  ['边锋','insidef',1,17,'顶级内锋@英超'],
  ['中场','AM',1,17,'顶级组织核心@英超'],
  ['中场','box2box',1,17,'顶级全能中场@英超'],
  ['中场','DM',1,17,'顶级后腰@英超'],
  ['边后卫','wingback',1,17,'顶级翼卫@英超'],
  ['边后卫','fullback',1,17,'顶级边后卫@英超'],
  ['后卫','stopper',1,17,'顶级中卫@英超'],
  ['后卫','ballplaying',1,17,'顶级拖后中卫@英超'],
  ['前锋','poacher',3,13,'中游前锋@英甲'],
];
for(const [pos,role,tier,lv,label] of cases){
  const N=12; let acc=null;
  for(let s=0;s<N;s++){
    const r=run(`${SEASON}('${pos}','${role}',${1000+s*77},${tier},${lv})`);
    if(!acc){acc=r;}else{for(const k in acc)acc[k]+=r[k];}
  }
  for(const k in acc)acc[k]=+(acc[k]/N).toFixed(2);
  console.log(label.padEnd(16),
    `球 ${String(acc.goals).padStart(5)}  助 ${String(acc.assists).padStart(5)}`,
    ` 抢断 ${String(acc.tackles).padStart(5)}  零封 ${String(acc.cs).padStart(5)}`,
    ` 评分 ${acc.avg}  MOTM ${acc.motm}  贡献 ${acc.imp} (攻${acc.impA}/策${acc.impO}/守${acc.impD})`);
}

/* ---- 2. 生涯模拟：天才 17 岁全国联赛起步，自动升级路径 ---- */
console.log('\n== 生涯曲线（天才 17 岁起步，每周 3 天轮转训练，key 定位）==');
const CAREER=`(function(seed){
  newGame('生涯','前锋','genius','tech','poacher','taker',seed);
  G.attr.stamina=Math.max(G.attr.stamina,10); G.fitness=fitMax(G);
  const rows=[];
  const lines=['tech','mind','body'];
  for(let season=1;season<=16&&!G.retired;season++){
    G.roleId='key';
    fixtures=genFixture(G); viewRound=0;
    let goals=0,assists=0,rSum=0,apps=0;
    for(let r=0;r<38;r++){
      doTraining(lines[r%3],'basic',3,[]);
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++;
      applyWeekResult(m,3);
      if(G.pendingReport)G.pendingReport=null;
      goals+=m.goals;assists+=m.assists;rSum+=m.rating;apps++;
      G.fitness=Math.max(G.fitness,fitMax(G)*0.5); /* 保证不被体能锁死 */
    }
    const ca=calcCA(G);
    const st=caStars(ca,G.clubTier);
    rows.push({season,age:G.age,tier:G.clubTier,ca,stars:st,goals,assists,
      avg:+(rSum/apps).toFixed(2)});
    /* 赛季结算（简化：直接 advanceSeason，不处理报价） */
    const res=advanceSeason();
    if(res.retired)break;
    G.offers=[];
    G.fitness=fitMax(G);
  }
  return rows;
})`;
for(const seed of [20261203, 777]){
  const rows=run(`${CAREER}(${seed})`);
  console.log(`-- seed ${seed} --`);
  rows.forEach(r=>console.log(
    `S${String(r.season).padStart(2)} ${r.age}岁 L${r.tier} CA${String(r.ca).padStart(3)} ${r.stars}★`,
    `球${String(r.goals).padStart(2)} 助${String(r.assists).padStart(2)} 评分${r.avg}`));
}