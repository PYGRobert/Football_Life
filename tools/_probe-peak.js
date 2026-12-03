/* 1203.22 巅峰数据探针：只读实验，不改源码。
   在 vm 沙箱里加载引擎后，用「包装函数」注入候选参数，
   跑与 calibrate/balance-audit 同口径的画像，对比基线。
   用法：node tools/_probe-peak.js */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);

/* 候选参数注入：包装 conversionProb / eventSuccessProb / persGoalExpect，
   以及 bigChance 公式里的三个常量（源码字符串替换后重定义函数）。
   这里用最简单的办法：直接替换 simMatch 源码里的常量再 eval 重定义。 */
const PATCH=`
var _origConv=conversionProb;
var _origSucc=eventSuccessProb;
var _origPersExpect=persGoalExpect;
var _origPersRaw=persGoalRaw;
var PEAK={convBase:0.20,convSlope:0.040,convCap:0.50,
          bigBase:0.23,bigSlope:0.020,bigCap:0.52,
          succSlopeBig:0.058,persStar:0.62,persMax:0.34,
          rawMul:1.5};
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
  const raw=10*(bigChance||0.3)*share*succ*oppF*conv*spBoost*PEAK.rawMul;
  return Math.max(0.01,raw);
};
persGoalExpect=function(g,teamXG,oppDef,bigChance){
  const gg=g||G;
  const st=caStars(calcCA(gg),gg.clubTier);
  const t=Math.max(0,Math.min(1,(st-3)/2));
  const cap=PEAK.persMax+(PEAK.persStar-PEAK.persMax)*t;
  return Math.min(persGoalRaw(gg,oppDef,bigChance),teamXG*cap);
};
`;
run(PATCH);
/* bigChance 在 simMatch 内部是局部常量 —— 用源码替换重定义 simMatch */
const engSrc=load('engine.js');
function patchBig(base,slope,cap){
  /* 1203.22 后生产代码是进攻/防守分档形式；探针实验统一覆盖两档 */
  const src=engSrc
    .replace('const bigBase=bigUp?0.26:0.23, bigSlope=bigUp?0.024:0.020, bigCap=bigUp?0.60:0.52;',
      `const bigBase=${base}, bigSlope=${slope}, bigCap=${cap};`);
  if(src===engSrc) throw new Error('bigChance 替换失败');
  /* 只重定义 simMatch：截取函数体到下一个顶层 function 之前 */
  const start=src.indexOf('function simMatch(');
  const end=src.indexOf('\nfunction ',start+10);
  vm.runInContext(src.slice(start,end),ctx);
}

const SEASON=`(function(pos,role,seed,tier,attrLv,idx){
  newGame('探针',pos,'youth','none',role,'taker',seed);
  G.clubTier=tier; G.clubIdx=idx!=null?idx:8; G.roleId='key';
  G.league=createLeague(tier,G.clubIdx,null,calcCA(G));
  (ATTRS_BY_POS[pos]||[]).forEach(k=>{G.attr[k]=attrLv;});
  G.attr.stamina=16; G.fitness=fitMax(G); G.potential=300;
  fixtures=genFixture(G); viewRound=0;
  let goals=0,assists=0,rSum=0,apps=0,gf=0,motm=0;
  for(let r=0;r<38;r++){
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++; G.fitness=fitMax(G);
    goals+=m.goals;assists+=m.assists;rSum+=m.rating;apps++;gf+=m.score[0];
    if(m.motm)motm++;
  }
  return {goals,assists,avg:+(rSum/apps).toFixed(2),gf,motm,
    share:+(goals/Math.max(1,gf)).toFixed(2)};
})`;
function bench(label,cfg){
  run(`PEAK.convBase=${cfg.convBase};PEAK.convSlope=${cfg.convSlope};PEAK.convCap=${cfg.convCap};`
    +`PEAK.succSlopeBig=${cfg.succSlopeBig};PEAK.persStar=${cfg.persStar};PEAK.persMax=${cfg.persMax};PEAK.rawMul=${cfg.rawMul};`);
  patchBig(cfg.bigBase,cfg.bigSlope,cfg.bigCap);
  const cases=[
    ['前锋','poacher',1,17,'顶级前锋@英超'],
    ['前锋','poacher',1,13,'中游前锋@英超'],
    ['边锋','insidef',1,17,'顶级内锋@英超'],
    ['中场','AM',1,17,'顶级前腰@英超'],
    ['前锋','poacher',3,13,'中游前锋@英甲'],
    ['前锋','poacher',5,17,'低级别球王@全国'],
  ];
  console.log('\n== '+label+' ==');
  for(const [pos,role,tier,lv,lab] of cases){
    const N=8;let acc=null;
    for(let s=0;s<N;s++){
      const r=run(`${SEASON}('${pos}','${role}',${1000+s*77},${tier},${lv})`);
      if(!acc)acc=r;else for(const k in acc)acc[k]+=r[k];
    }
    for(const k in acc)acc[k]=+(acc[k]/N).toFixed(2);
    console.log(lab.padEnd(16),`球 ${String(acc.goals).padStart(5)} 助 ${String(acc.assists).padStart(5)} 评分 ${acc.avg} MOTM ${acc.motm} 占队 ${(acc.share*100).toFixed(0)}%`);
  }
}
const BASE={convBase:0.20,convSlope:0.040,convCap:0.50,bigBase:0.23,bigSlope:0.020,bigCap:0.52,succSlopeBig:0.058,persStar:0.62,persMax:0.34,rawMul:1.5};
bench('基线（当前源码）',BASE);
bench('A：转化率峰值放宽（convCap 0.50→0.62，斜率 0.040→0.050）',
  Object.assign({},BASE,{convCap:0.62,convSlope:0.050}));
bench('B：A + big 供给放宽（0.23/0.020/0.52 → 0.26/0.024/0.60）',
  Object.assign({},BASE,{convCap:0.62,convSlope:0.050,bigBase:0.26,bigSlope:0.024,bigCap:0.60}));
bench('C：B + 成功率斜率 0.058→0.068',
  Object.assign({},BASE,{convCap:0.62,convSlope:0.050,bigBase:0.26,bigSlope:0.024,bigCap:0.60,succSlopeBig:0.068}));
bench('D：C + 份额上限 5★ 0.62→0.72',
  Object.assign({},BASE,{convCap:0.62,convSlope:0.050,bigBase:0.26,bigSlope:0.024,bigCap:0.60,succSlopeBig:0.068,persStar:0.72}));