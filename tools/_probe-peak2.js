/* 1203.22 巅峰数据实验 v2：星级精确命中画像 + 生涯曲线对照。
   用法：node tools/_probe-peak2.js */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);

/* ---- 参数注入（与 _probe-peak 同法） ---- */
run(`
var PEAK={convBase:0.20,convSlope:0.040,convCap:0.50,
          bigBase:0.23,bigSlope:0.020,bigCap:0.52,
          succSlopeBig:0.058,persStar:0.62,persMax:0.34,rawMul:1.5,
          matchBase:1.05,trainXp:3};
var _origConv=conversionProb;
conversionProb=function(keys_,weights){
  const w=weights||null;
  const posAttrs=ATTRS_BY_POS[G.position]||[];
  const POS_FIN={前锋:1.00,边锋:1.00,中场:0.85,边后卫:0.55,后卫:0.45};
  const finMul=POS_FIN[G.position]!=null?POS_FIN[G.position]:0.6;
  const attrOf=k=>posAttrs.indexOf(k)>=0?(G.attr[k]||0):leagueMean(k,G.clubTier);
  let v=0,sum=0;
  keys_.forEach((k,i)=>{const wt=w?(w[i]!=null?w[i]:1):1;v+=attrOf(k)*wt;sum+=wt;});
  const mean=sum?v/sum:10;
  let lv=0,ls=0;
  keys_.forEach((k,i)=>{const wt=w?(w[i]!=null?w[i]:1):1;lv+=leagueMean(k,G.clubTier)*wt;ls+=wt;});
  const lmConv=ls?lv/ls:8;
  return clamp((PEAK.convBase+(mean-lmConv)*PEAK.convSlope)*finMul,0.04,PEAK.convCap);
};
persGoalRaw=function(g,oppDef,bigChance){
  const gg=g||G;const tier=gg.clubTier;
  const SHOT_SHARE={前锋:0.46,边锋:0.32,中场:0.26,边后卫:0.08,后卫:0.06};
  const share=SHOT_SHARE[gg.position]!=null?SHOT_SHARE[gg.position]:0.20;
  const need=(ATTRS_BY_POS[gg.position]||[]).indexOf('finishing')>=0
    ?{finishing:6,composure:3,technique:1}:{technique:4,composure:3,decisions:3};
  let ab=0,lm=0,tw=0;
  for(const k in need){ab+=(gg.attr[k]||0)*need[k];lm+=leagueMean(k,tier)*need[k];tw+=need[k];}
  ab=tw?ab/tw:0;lm=tw?lm/tw:10;
  const succ=Math.max(0.07,Math.min(0.96,0.50+(ab-lm)*PEAK.succSlopeBig));
  const oppF=Math.max(0.70,Math.min(1.22,1-(1-(oppDef||1))*0.55));
  const conv=conversionProb(['finishing','composure','technique'],[6,3,1]);
  const spBoost=gg.spTask==='target'?1.05:1.0;
  return Math.max(0.01,10*(bigChance||0.3)*share*succ*oppF*conv*spBoost*PEAK.rawMul);
};
persGoalExpect=function(g,teamXG,oppDef,bigChance){
  const gg=g||G;
  const st=caStars(calcCA(gg),gg.clubTier);
  const t=Math.max(0,Math.min(1,(st-3)/2));
  const cap=PEAK.persMax+(PEAK.persStar-PEAK.persMax)*t;
  return Math.min(persGoalRaw(gg,oppDef,bigChance),teamXG*cap);
};
var _origMatchGrowth=matchGrowth;
matchGrowth=function(m){
  if(!m.played||!(m.minutes>0))return [];
  const af=matchAgeFactor(G.age);
  if(af<=0)return [];
  const tierMul=MATCH_GROWTH_BY_TIER[G.clubTier]||1;
  const keys=ATTRS_BY_POS[G.position]||ATTRS_BY_POS['中场'];
  const base=PEAK.matchBase*(m.rating/(MATCH_RATING_BASE||6.0))*(m.minutes/90)*tierMul*learnMul(G)*af;
  const ups=[];
  keys.forEach(k=>{gainXP(k,base*potMul(k),false,'match').forEach(u=>ups.push(u));});
  return ups;
};
`);
const engSrc=load('engine.js');
function patchBig(base,slope,cap){
  /* 1203.22 后生产代码是进攻/防守分档形式；探针实验统一覆盖两档 */
  const src=engSrc.replace(
    'const bigBase=bigUp?0.26:0.23, bigSlope=bigUp?0.024:0.020, bigCap=bigUp?0.60:0.52;',
    `const bigBase=${base}, bigSlope=${slope}, bigCap=${cap};`);
  if(src===engSrc) throw new Error('bigChance 替换失败');
  const start=src.indexOf('function simMatch(');
  const end=src.indexOf('\nfunction ',start+10);
  vm.runInContext(src.slice(start,end),ctx);
}
/* 训练经验注入：替换 doTraining 里的 TRAIN_DAY_XP 引用 */
function patchTrain(xp){
  const src=engSrc.replace('const base=TRAIN_DAY_XP*mul','const base=PEAK.trainXp*mul');
  if(src===engSrc) throw new Error('trainXp 替换失败');
  const start=src.indexOf('function doTraining(');
  const end=src.indexOf('\nfunction ',start+10);
  vm.runInContext(src.slice(start,end),ctx);
}

/* ---- 星级精确命中画像（复用 _probe-mid 脚手架） ---- */
const probeSrc=fs.readFileSync(path.join(ROOT,'tools/_probe-mid.js'),'utf8');
const SEASON=probeSrc.match(/const SEASON=`([\s\S]*?)`;/)[1];
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
function starBench(label,cfg){
  run(`Object.assign(PEAK,${JSON.stringify(cfg)});`);
  patchBig(cfg.bigBase,cfg.bigSlope,cfg.bigCap);
  console.log('\n== '+label+' ==');
  for(const [pos,role] of [['前锋','poacher'],['边锋','insidef'],['中场','AM']]){
    for(const st of [3.5,4.5,5]){
      const N=8;const rows=[],scores=[];
      for(let i=0;i<N;i++){
        const r=JSON.parse(run(`${SEASON}('${pos}','${role}',${st},${20000+i*131})`));
        rows.push(...r.rows);scores.push(r.score);
      }
      const g=avg(rows.map(r=>r.goals))*38, a=avg(rows.map(r=>r.assists))*38;
      const fin=avg(rows.map(r=>r.fin)), sc=avg(scores);
      const sN=scores.filter(s=>s>=0.82).length, aN=scores.filter(s=>s>=0.64).length;
      console.log(`${pos}/${role} ${st}★: 球 ${g.toFixed(1)} 助 ${a.toFixed(1)} 评分 ${fin.toFixed(2)} 评级分 ${sc.toFixed(2)} S ${sN}/${N} A+ ${aN}/${N}`);
    }
  }
}
const BASE={convBase:0.20,convSlope:0.040,convCap:0.50,bigBase:0.23,bigSlope:0.020,bigCap:0.52,succSlopeBig:0.058,persStar:0.62,persMax:0.34,rawMul:1.5,matchBase:1.05,trainXp:3};
starBench('基线',BASE);
starBench('P1：big 0.26/0.024/0.60 + conv 斜率 0.050 封顶 0.62',
  Object.assign({},BASE,{bigBase:0.26,bigSlope:0.024,bigCap:0.60,convSlope:0.050,convCap:0.62}));
starBench('P2：P1 + 成功率斜率 0.068 + 份额 5★ 0.72',
  Object.assign({},BASE,{bigBase:0.26,bigSlope:0.024,bigCap:0.60,convSlope:0.050,convCap:0.62,succSlopeBig:0.068,persStar:0.72}));

/* ---- 生涯曲线：比赛成长加速 ---- */
const CAREER=`(function(seed){
  newGame('生涯','前锋','genius','tech','poacher','taker',seed);
  G.attr.stamina=Math.max(G.attr.stamina,10); G.fitness=fitMax(G);
  const rows=[];const lines=['tech','mind','body'];
  for(let season=1;season<=16&&!G.retired;season++){
    G.roleId='key';
    fixtures=genFixture(G); viewRound=0;
    let goals=0,assists=0,rSum=0,apps=0;
    for(let r=0;r<38;r++){
      doTraining(lines[r%3],'basic',3,[]);
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++;applyWeekResult(m,3);
      if(G.pendingReport)G.pendingReport=null;
      goals+=m.goals;assists+=m.assists;rSum+=m.rating;apps++;
      G.fitness=Math.max(G.fitness,fitMax(G)*0.5);
    }
    const ca=calcCA(G);
    rows.push({season,age:G.age,tier:G.clubTier,ca,stars:caStars(ca,G.clubTier),
      goals,assists,avg:+(rSum/apps).toFixed(2)});
    const res=advanceSeason();
    if(res.retired)break;
    G.offers=[];G.fitness=fitMax(G);
  }
  return rows;
})`;
function careerBench(label,cfg){
  run(`Object.assign(PEAK,${JSON.stringify(cfg)});`);
  patchBig(cfg.bigBase,cfg.bigSlope,cfg.bigCap);
  patchTrain(cfg.trainXp);
  console.log('\n== 生涯：'+label+' ==');
  for(const seed of [20261203,777]){
    const rows=run(`${CAREER}(${seed})`);
    console.log('-- seed '+seed+' --');
    rows.forEach(r=>console.log(
      `S${String(r.season).padStart(2)} ${r.age}岁 L${r.tier} CA${String(r.ca).padStart(3)} ${r.stars}★ 球${String(r.goals).padStart(2)} 助${String(r.assists).padStart(2)} 评分${r.avg}`));
  }
}
careerBench('基线',BASE);
careerBench('G1：比赛成长 1.05→1.8',Object.assign({},BASE,{matchBase:1.8}));
careerBench('G2：比赛成长 1.05→2.6',Object.assign({},BASE,{matchBase:2.6}));
careerBench('G3：比赛成长 2.6 + 训练 3→3.6',Object.assign({},BASE,{matchBase:2.6,trainXp:3.6}));