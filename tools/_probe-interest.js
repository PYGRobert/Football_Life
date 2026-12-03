/* 1204.2 主动示好 + 兴趣值系统：公式校准探针。
   兴趣 = 能力匹配(0~50) + 处境需求(0~25) + 表现声望(0~25) + 掷骰(±8)
   用法：node tools/_probe-interest.js [k=v,...]
   输出：各星级画像 × 各档位球队的兴趣值矩阵 + 报价转化率 */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
const kv={};
if(process.argv[2])process.argv[2].split(',').forEach(p=>{const [k,v]=p.split('=');kv[k]=parseFloat(v);});
/* 公式参数（可命令行覆盖） */
const P=Object.assign({
  fitBase:25, fitSlope:12.5,   /* 能力匹配：25 + (starsInTarget-3-bandReq)*12.5 */
  needTitle:4, needUpper:9, needSafe:15, needReleg:22,  /* 处境需求 */
  gradeW:18, hotBonus:4, upBonus:5, agePen:0.8,  /* 表现声望 */
  jitter:8, threshold:60
},kv);
/* 确定性兴趣值（不含掷骰）：注入引擎后调用 */
vm.runInContext(`
function interestBase(g,tier,clubIdx,summary){
  const st=caStars(calcCA(g),tier);
  const band=bandOf(tier,clubIdx);
  const req=BAND_ROLE_REQ[band]||0;
  const fit=clamp(${P.fitBase}+(st-3-req)*${P.fitSlope},0,50);
  const need={title:${P.needTitle},upper:${P.needUpper},safe:${P.needSafe},releg:${P.needReleg}}[band]||10;
  const grade=summary?seasonGradeScore(summary):0.4;
  const form=summary?marketForm(summary):'warm';
  let rep=grade*${P.gradeW}+(form==='hot'?${P.hotBonus}:form==='cold'?-4:0);
  if(tier<g.clubTier) rep+=${P.upBonus};
  if(g.age>=31) rep-=(g.age-30)*${P.agePen};
  rep=clamp(rep,0,25);
  return {fit,need,rep,total:fit+need+rep,st,band};
}
`,ctx);
/* 构造画像：指定级别+星级 */
const MK=`(function(tier,stars,pos,role,age,grade,seed){
  newGame('兴趣',pos,'genius','tech',role,'none',seed);
  G.clubTier=tier; G.clubIdx=8; G.roleId='key'; G.age=age;
  ATTRS_BY_POS[pos].forEach(k=>{G.attr[k]=8;});
  const ca0=calcCA(G);
  const pct=(stars-3)/5+0.5;
  let zl=-4,zh=4;
  for(let i=0;i<50;i++){const zm=(zl+zh)/2;if(normCdf(zm)<pct)zl=zm;else zh=zm;}
  const targetCA=leagueCAMean(tier)*STAR_BASE_RATIO+((zl+zh)/2)*PLAYER_SPREAD_CA;
  const sc=targetCA/ca0;
  ATTRS_BY_POS[pos].forEach(k=>{G.attr[k]=Math.max(1,Math.min(19,Math.round(G.attr[k]*sc)));});
  G.attr.stamina=Math.max(G.attr.stamina,16);
  G.fitness=fitMax(G); G.potential=300;
  G.league=createLeague(tier,8,null,calcCA(G));
  const summary={apps:38,impact:grade>=0.82?60:grade>=0.64?50:grade>=0.45?40:30,
    avgRating:grade>=0.82?7.3:grade>=0.64?6.9:grade>=0.45?6.5:6.1,
    position:pos,role:role,stars:caStars(calcCA(G),tier)};
  return JSON.stringify({ca:calcCA(G),stars:caStars(calcCA(G),tier),summary});
})`;
console.log('参数:',JSON.stringify(P));
console.log('\n== 兴趣值矩阵（确定性部分，不含掷骰）==');
console.log('画像(级别/星级/年龄/评级) → 目标档位: 兴趣值 [fit+need+rep]');
const cases=[
  [1,5,27,0.85,'英超5★巅峰S'],
  [1,4.5,27,0.70,'英超4.5★A'],
  [1,3.5,27,0.50,'英超3.5★B'],
  [2,5,24,0.85,'英冠5★想升级S'],
  [2,4.5,24,0.70,'英冠4.5★A'],
  [3,5,22,0.85,'英甲5★天才S'],
  [1,5,34,0.75,'英超5★老将34'],
];
for(const [tier,stars,age,grade,label] of cases){
  const r=JSON.parse(run(`${MK}(${tier},${stars},'前锋','poacher',${age},${grade},${1000+tier*7})`));
  ctx.__sum=r.summary;
  const parts=[];
  for(const [tt,band,idx] of [[1,'title',2],[1,'safe',10],[2,'upper',5],[3,'releg',15],[tier===1?2:1,'safe',10]]){
    const b=JSON.parse(run(`JSON.stringify(interestBase(G,${tt},${idx},__sum))`));
    parts.push(`L${tt}${band}:${b.total.toFixed(0)}[${b.fit.toFixed(0)}+${b.need}+${b.rep.toFixed(0)}]`);
  }
  console.log(`${label.padEnd(16)} → ${parts.join('  ')}`);
}
/* 报价转化率：兴趣+掷骰 ≥ threshold 的比例 */
console.log('\n== 报价转化率（1000 次掷骰模拟）==');
for(const base of [40,50,55,60,65,70,80]){
  let hit=0;
  for(let i=0;i<1000;i++){
    const j=(Math.random()*2-1)*P.jitter;
    if(base+j>=P.threshold)hit++;
  }
  console.log(`基础兴趣 ${base} → 报价率 ${(hit/10).toFixed(0)}%`);
}