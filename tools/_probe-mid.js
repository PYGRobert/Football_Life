/* 1203.16 探针：全能中场 / 后腰为什么数据一般、难拿 S
   复用 rating-balance 的 SEASON 脚手架，但额外累积 impact 三维与赛季评级。
   只读分析，不改任何游戏代码。 */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;

const SEASON=`(function(pos,role,targetStars,seed){
  newGame('探针',pos,'genius','tech',role,'none',seed);
  G.clubTier=1; G.clubIdx=8; G.roleId='key';
  /* 1204.8：本探针测的是**巅峰角色定标**（5★ 各角色的球助分配），
     必须显式设成年。genius 出身默认 17 岁，会吃年轻球员产出折扣
     （youthOutputMul 0.70），测出来的就不是角色差异而是年龄折扣。 */
  G.age=27;
  ATTRS_BY_POS[pos].forEach(k=>{G.attr[k]=8;});
  const ca0=calcCA(G);
  const pct=(targetStars-3)/5+0.5;
  let zl=-4,zh=4;
  for(let i=0;i<50;i++){const zm=(zl+zh)/2;if(normCdf(zm)<pct)zl=zm;else zh=zm;}
  const targetCA=leagueCAMean(1)*STAR_BASE_RATIO+((zl+zh)/2)*PLAYER_SPREAD_CA;
  const base={}; ATTRS_BY_POS[pos].forEach(k=>{base[k]=G.attr[k];});
  const w=weightsOf(G);
  const sc=targetCA/ca0;
  const fl={};
  ATTRS_BY_POS[pos].forEach(k=>{fl[k]=base[k]*sc;});
  fl.stamina=Math.max(fl.stamina,16);
  const apply=()=>{ATTRS_BY_POS[pos].forEach(k=>{G.attr[k]=Math.max(1,Math.min(19,Math.round(fl[k])));});return calcCA(G);};
  const step=dir=>{
    let best=null,bd=-1,bv=0;
    ATTRS_BY_POS[pos].forEach(k=>{
      const cur=Math.round(fl[k]);
      if(dir>0&&cur>=19)return;
      if(dir<0&&(cur<=2||k==='stamina'))return;
      const nv=cur+dir;
      const d=Math.abs(nv-fl[k]);
      const gain=(w[k]||0)/20*300;
      const s2=gain/(d+0.05);
      if(s2>bd){bd=s2;best=k;bv=nv;}
    });
    if(!best)return false;
    fl[best]=bv;apply();return true;
  };
  apply();
  for(let guard=0;guard<60;guard++){
    const s=caStars(calcCA(G),1);
    if(s===targetStars)break;
    if(!step(s<targetStars?1:-1))break;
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
    m.round=viewRound;
    applyWeekResult(m,0);
    viewRound++;
    G.fitness=fitMax(G);
    rows.push({fin:m.rating,goals:m.goals,assists:m.assists,kp:m.keyPasses||0,
      tackles:m.tackles,cs:m.cleanSheet?1:0,
      atk:m.contribution?m.contribution.atk:0,
      org:m.contribution?m.contribution.org:0,
      def:m.contribution?m.contribution.def:0});
  }
  const S=G.seasonStats;
  const summary={apps:S.apps,impact:S.impact,impactAtk:S.impactAtk,impactOrg:S.impactOrg,impactDef:S.impactDef,
    avgRating:S.ratings.reduce((a,b)=>a+b,0)/S.ratings.length,position:pos,role:role};
  const score=seasonGradeScore(summary);
  const grade=score>=0.82?'S':score>=0.64?'A':score>=0.45?'B':score>=0.26?'C':'D';
  return JSON.stringify({stars:caStars(realCA,1),rows,summary,score,grade});
})`;

const POS=[
  ['前锋','poacher'],['边锋','insidef'],
  ['中场','AM'],['中场','box2box'],['中场','DM'],
  ['边后卫','wingback'],['边后卫','fullback'],
  ['后卫','stopper'],['后卫','ballplaying']
];
const N=12;
for(const st of [3.5,4.5]){
  console.log(`\n===== ${st}★ 英超 · ${N} seed × 38 场 =====`);
  console.log('位置/角色        均分   球/季  助/季  关键传/季 抢断/季 零封率  impact(攻/策/防)      评级分  S率   A率    grade分布');
  for(const [pos,role] of POS){
    const all=[],scores=[],grades=[];
    let impA=0,impO=0,impD=0,impT=0;
    for(let i=0;i<N;i++){
      const r=JSON.parse(run(`${SEASON}('${pos}','${role}',${st},${12000+i*131})`));
      all.push(...r.rows);
      scores.push(r.score);grades.push(r.grade);
      impA+=r.summary.impactAtk;impO+=r.summary.impactOrg;impD+=r.summary.impactDef;impT+=r.summary.impact;
    }
    const fin=all.map(r=>r.fin);
    const gPer=avg(all.map(r=>r.goals))*38, aPer=avg(all.map(r=>r.assists))*38;
    const kpPer=avg(all.map(r=>r.kp))*38, tkPer=avg(all.map(r=>r.tackles))*38;
    const csRate=avg(all.map(r=>r.cs));
    const gc={S:0,A:0,B:0,C:0,D:0};grades.forEach(g=>gc[g]++);
    const tgt=run(`GRADE_TARGET['${pos}'].impact`);
    console.log(
      (pos+'/'+role).padEnd(16)+
      avg(fin).toFixed(2).padStart(5)+
      gPer.toFixed(1).padStart(7)+aPer.toFixed(1).padStart(7)+
      kpPer.toFixed(0).padStart(8)+tkPer.toFixed(0).padStart(8)+
      (csRate*100).toFixed(0).padStart(6)+'%'+
      ('  '+(impT/N).toFixed(1)+'('+(impA/N).toFixed(0)+'/'+(impO/N).toFixed(0)+'/'+(impD/N).toFixed(0)+') tgt'+tgt).padEnd(24)+
      avg(scores).toFixed(2).padStart(6)+
      (gc.S/N*100).toFixed(0).padStart(5)+'%'+(gc.A/N*100).toFixed(0).padStart(5)+'%'+
      '   S'+gc.S+' A'+gc.A+' B'+gc.B+' C'+gc.C+' D'+gc.D);
  }
}
/* 中场内部细分：每场事件构成（4.5★，单 seed 深看） */
console.log('\n===== 4.5★ 中场三角色 · 单场事件均值（12 seed 汇总）=====');
for(const role of ['AM','box2box','DM']){
  const all=[];
  for(let i=0;i<N;i++){
    const r=JSON.parse(run(`${SEASON}('中场','${role}',4.5,${12000+i*131})`));
    all.push(...r.rows);
  }
  console.log(role.padEnd(9),
    '球'+avg(all.map(r=>r.goals)).toFixed(2),
    '助'+avg(all.map(r=>r.assists)).toFixed(2),
    '关键传'+avg(all.map(r=>r.kp)).toFixed(2),
    '抢断'+avg(all.map(r=>r.tackles)).toFixed(2),
    '零封'+(avg(all.map(r=>r.cs))*100).toFixed(0)+'%',
    'atk'+avg(all.map(r=>r.atk)).toFixed(2),
    'org'+avg(all.map(r=>r.org)).toFixed(2),
    'def'+avg(all.map(r=>r.def)).toFixed(2));
}