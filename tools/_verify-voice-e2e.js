/* 1204.4 端到端验收：真实生涯路径下的话语权体验 */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
/* moneyWk 在 ui.js（本沙箱只加载引擎），这里按同口径本地格式化：千欧/周 */
const moneyWk=v=>v>=1000?(v/1000).toFixed(1)+'M欧':v+'k欧';
console.log('=== 生涯 A：小球队鸡头（全国联赛出身，一路留队）===');
run(`newGame('鸡头','前锋','genius','tech','poacher','none',20261205)`);
for(let s=0;s<8;s++){
  const info=JSON.parse(run(`(function(){
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){prepareMatchFitness();const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');m.round=viewRound;applyWeekResult(m,0);viewRound++;G.fitness=fitMax(G);}
    updateValue(G);
    const before={tier:G.clubTier,club:myClubName(G),salary:G.salary};
    const res=advanceSeason();
    const v=voiceScore(G);
    return JSON.stringify({retired:res.retired,before:before,season:G.season,age:G.age,
      tier:G.clubTier,club:myClubName(G),salary:G.salary,voice:v.total,pay:v.pay,tenure:v.tenure,form:v.form,
      tenureSeasons:G.tenureSeasons,boost:G.clubBoost,fac:G.facilityTier,
      standing:res.summary?res.summary.standing:null,promoted:res.summary?!!res.summary.promoted:null});
  })()`));
  if(info.retired){console.log('第'+info.season+'季 退役');break;}
  console.log(`S${info.season} ${info.age}岁 L${info.tier} ${info.club} 名次${info.standing}${info.promoted?'(升)':''} 周薪${moneyWk(info.salary)} 话语权${info.voice.toFixed(0)}(薪${info.pay.toFixed(0)}+资${info.tenure}+表${info.form}) 留队${info.tenureSeasons}季`);
  /* 每季提一个要求（够门槛就提补强） */
  const d=JSON.parse(run(`(function(){
    const v=voiceScore(G);
    const kind=v.total>=70?'facility':v.total>=55?'tactics':v.total>=40?'reinforce':null;
    if(!kind) return JSON.stringify({skip:true,voice:v.total});
    const r=makeDemand(G,kind);
    return JSON.stringify({kind:kind,ok:r.ok,granted:r.granted,reason:r.reason||null,
      chance:r.rec?r.rec.chance:null,boost:G.clubBoost,fac:G.facilityTier,tilt:G.tacticsTilt});
  })()`));
  if(!d.skip) console.log(`   要求 ${d.kind} → ${d.granted?'答应':'拒绝'}(${d.chance}%) 补强${d.boost} 设施${d.fac} 倾斜${d.tilt}`);
  else console.log(`   话语权 ${d.voice.toFixed(0)} 不够门槛，本季无要求`);
}
console.log('\n=== 生涯 B：豪门凤尾（直接去英超争冠队）===');
run(`newGame('凤尾','前锋','genius','tech','poacher','none',20261205)`);
run(`G.clubTier=1; G.clubIdx=0; G.clubName=clubName(1,0); G.clubCrestKey='1-0';
  G.league=createLeague(1,0,null,calcCA(G)); G.league.teams[0].name=G.clubName;`);
for(let s=0;s<5;s++){
  const info=JSON.parse(run(`(function(){
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){prepareMatchFitness();const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');m.round=viewRound;applyWeekResult(m,0);viewRound++;G.fitness=fitMax(G);}
    updateValue(G);
    const res=advanceSeason();
    const v=voiceScore(G);
    return JSON.stringify({retired:res.retired,season:G.season,age:G.age,tier:G.clubTier,
      salary:G.salary,top:v.top,voice:v.total,pay:v.pay,tenure:v.tenure,form:v.form,tenureSeasons:G.tenureSeasons});
  })()`));
  if(info.retired){console.log('退役');break;}
  console.log(`S${info.season} ${info.age}岁 L${info.tier} 周薪${moneyWk(info.salary)}/顶薪${moneyWk(info.top)} 话语权${info.voice.toFixed(0)}(薪${info.pay.toFixed(0)}+资${info.tenure}+表${info.form}) 留队${info.tenureSeasons}季`);
}
console.log('\n=== 关键对照：同一球员在小球队 vs 豪门的话语权 ===');
console.log('（小球队顶薪低→薪资地位分易满；豪门顶薪高→地位分难满，但绝对收入高）');
