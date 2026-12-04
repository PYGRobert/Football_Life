/* 1203.5 四项改动验收：训练两性质 / 战术互捅 / 低级别天才 / 过场信息
   运行：node tools/verify-1203-5.js */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const files=['leagues.js','data.js','league.js','cups.js','engine.js'];
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(files.map(f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8')).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
let pass=0,fail=0;
const ok=(n,c,d)=>{ if(c){pass++;console.log('PASS',n,d||'');}else{fail++;console.log('FAIL',n,d||'');} };
const av=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;

/* ---- 1. 训练：均衡 vs 专项（同消耗、同总量、分布不同） ---- */
console.log('== 1. 训练两性质：宽 vs 尖 ==');
const TR=`(function(nature,seed){
  newGame('训练','前锋','genius','tech','poacher','taker',seed);
  G.clubTier=3; G.league=createLeague(3,8,null,calcCA(G));
  fixtures=genFixture(G); viewRound=0;
  const a0=JSON.parse(JSON.stringify(G.attr));
  const ca0=calcCA(G);
  for(let r=0;r<20;r++){
    doTraining('tech',nature,3,['finishing','technique']);
    viewRound++; G.roundTrained=-1; G.fitness=fitMax(G);
  }
  const keys=ATTRS_BY_POS['前锋'].filter(k=>ATTR_DOMAIN[k]==='tech');
  const deltas=keys.map(k=>({k,d:G.attr[k]-a0[k]}));
  return JSON.stringify({ca:calcCA(G)-ca0,deltas,
    fin:G.attr.finishing-a0.finishing});
})`;
{
  const seeds=[11,222,3333,44444,555,6666];
  const B=seeds.map(s=>JSON.parse(run(`${TR}('basic',${s})`)));
  const F=seeds.map(s=>JSON.parse(run(`${TR}('focus',${s})`)));
  const bCA=av(B.map(r=>r.ca)), fCA=av(F.map(r=>r.ca));
  const bFin=av(B.map(r=>r.fin)), fFin=av(F.map(r=>r.fin));
  console.log(`  均衡 20 轮：CA +${bCA.toFixed(1)}，射门 +${bFin.toFixed(1)}`);
  console.log(`  专项 20 轮：CA +${fCA.toFixed(1)}，射门 +${fFin.toFixed(1)}`);
  ok('总收益接近（CA 差 ≤25%，纯分布取舍）', Math.abs(bCA-fCA)<=Math.max(bCA,fCA)*0.25,
    `${bCA.toFixed(1)} vs ${fCA.toFixed(1)}`);
  ok('专项把重点练得更尖（射门增量 >均衡 1.3 倍）', fFin>bFin*1.3,
    `+${fFin.toFixed(1)} vs +${bFin.toFixed(1)}`);
  ok('均衡覆盖更广（有增量的属性数 >专项）',
    av(B.map(r=>r.deltas.filter(d=>d.d>0).length))>av(F.map(r=>r.deltas.filter(d=>d.d>0).length)),
    `${av(B.map(r=>r.deltas.filter(d=>d.d>0).length)).toFixed(1)} vs ${av(F.map(r=>r.deltas.filter(d=>d.d>0).length)).toFixed(1)} 项`);
  const costs=JSON.parse(run('JSON.stringify(TRAIN_NATURES.map(n=>n.cost))'));
  ok('两性质体能消耗相同', costs[0]===costs[1], costs.join('/'));
}

/* ---- 2. 战术：体能换节奏，成功率双方同向 ---- */
console.log('\n== 2. 战术互捅（中场画像，各 200 场）==');
const TAC=`(function(tac){
  let gf=0,ga=0,fit=0,pc=0,n=0;
  for(let sd=0;sd<200;sd++){
    newGame('战术','中场','youth','none','box2box','none',1000+sd*13);
    G.clubTier=1; G.clubIdx=8; G.roleId='key';
    G.attr.stamina=12; G.fitness=fitMax(G);
    G.league=createLeague(1,8,null,calcCA(G));
    fixtures=genFixture(G); viewRound=0;
    const fx=fixtures[0];
    const m=simMatch(G,fx.opp,fx.home,tac);
    gf+=m.score[0]; ga+=m.score[1]; pc+=m.concededPersonal||0;
    fit+=m.fitAfter!=null?m.fitAfter:0; n++;
  }
  return JSON.stringify({gf:gf/n,ga:ga/n,tot:(gf+ga)/n,pc:pc/n,fit:fit/n});
})`;
{
  const R={};
  ['normal','tempo','cautious'].forEach(t=>{ R[t]=JSON.parse(run(`${TAC}('${t}')`)); });
  Object.keys(R).forEach(t=>console.log(`  ${t}: 我方${R[t].gf.toFixed(2)} 对手${R[t].ga.toFixed(2)} 总${R[t].tot.toFixed(2)} 失误丢球${R[t].pc.toFixed(2)} 剩余体能${R[t].fit.toFixed(1)}`));
  ok('加快节奏 = 双方进球都更多（互捅）',
    R.tempo.ga>R.normal.ga&&R.tempo.tot>R.normal.tot,
    `对手 ${R.tempo.ga.toFixed(2)}>${R.normal.ga.toFixed(2)}`);
  ok('保持耐心 = 双方进球都更少',
    R.cautious.ga<R.normal.ga&&R.cautious.tot<R.normal.tot,
    `总 ${R.cautious.tot.toFixed(2)}<${R.normal.tot.toFixed(2)}`);
  ok('加快节奏最耗体能、保持耐心最省',
    R.tempo.fit<R.normal.fit&&R.normal.fit<R.cautious.fit,
    `${R.tempo.fit.toFixed(0)}/${R.normal.fit.toFixed(0)}/${R.cautious.fit.toFixed(0)}`);
  ok('个人失误丢球随节奏同向（互捅的另一半）',
    R.tempo.pc>R.normal.pc&&R.normal.pc>R.cautious.pc,
    `${R.tempo.pc.toFixed(2)}/${R.normal.pc.toFixed(2)}/${R.cautious.pc.toFixed(2)}`);
}

/* ---- 3. 低级别天才：替补起步 → 靠表现升档 → 统治低级别 ----
   1204.8b/8c 口径更新：天才少年 CA92~96（第 5 级别 2★），起始定位是
   **有用一员**（45' 替补登场），不再是常规先发。所以「首季就 11+ 球」
   这个 1203 时代的断言已经不成立 —— 首季 2~3 球是设计意图，不是回归。
   现在守护的是曲线形状：首季替补有贡献但不统治 → 靠评分升出替补席 →
   六季内出现统治级赛季（≥18 球）。 */
console.log('\n== 3. 低级别天才个人数据（12 seed × 6 季）==');
const CAREER=`(function(seed,nSeason){
  newGame('生涯','前锋','genius','tech','poacher','taker',seed);
  const rows=[]; const lines=['tech','mind','body'];
  for(let season=1;season<=nSeason&&!G.retired;season++){
    let myG=0,myA=0,gf=0,rS=0,n=0,mins=0;
    const role0=G.roleId;
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){
      if(cupWeekPreview(G)) cupPlayWeek(cupAutoAppearance(G),G);
      doTraining(lines[r%3],'basic',3,[]);
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      myG+=m.goals||0; myA+=m.assists||0; gf+=m.score[0]; rS+=m.rating; n++;
      mins+=m.minutes||0;
      viewRound++; applyWeekResult(m,3);
      if(G.pendingReport)G.pendingReport=null;
      G.fitness=Math.max(G.fitness,fitMax(G)*0.5);
    }
    const sorted=leagueSort(G.league.teams);
    rows.push({tier:G.clubTier,stars:caStars(calcCA(G),G.clubTier),
      standing:sorted.findIndex(t=>t.idx===G.league.clubIdx)+1,
      role0,role1:G.roleId,mpg:mins/n,
      myG,myA,rating:rS/n,gf});
    const res=advanceSeason();
    if(res.retired)break;
    G.offers=[]; G.fitness=fitMax(G);
  }
  return JSON.stringify(rows);
})`;
{
  /* 1203.6：球员发挥引入每场波动后，单季方差显著变大。
     4 个 seed 的首季均值会在 9~18 球之间跳（实测），断言测到的是抽样噪声
     而不是模型期望。扩到 12 个 seed 让均值稳定。 */
  const all=[7,11,222,3333,1000,1077,1154,1231,555,4242,8888,60221]
    .map(s=>JSON.parse(run(`${CAREER}(${s},6)`)));
  for(let s=0;s<6;s++){
    const R=all.map(a=>a[s]).filter(Boolean);
    console.log(`  S${s+1} L${av(R.map(r=>r.tier)).toFixed(1)} ${av(R.map(r=>r.stars)).toFixed(1)}★: ${av(R.map(r=>r.myG)).toFixed(1)}球 ${av(R.map(r=>r.myA)).toFixed(1)}助 ${av(R.map(r=>r.rating)).toFixed(2)}分 第${av(R.map(r=>r.standing)).toFixed(1)} ${av(R.map(r=>r.mpg)).toFixed(0)}分钟`);
  }
  const s1=all.map(a=>a[0]), s2=all.map(a=>a[1]);
  /* 首季：替补身份，场均 30 多分钟。守护「有贡献、不被压成 0」，
     同时守护「不是一上来就统治」—— 否则起始定位下调等于没生效。 */
  ok('首季替补起步有贡献（进球 ≥1，不被压成 0）', av(s1.map(r=>r.myG))>=1,
    `${av(s1.map(r=>r.myG)).toFixed(1)} 球`);
  ok('首季场均分钟 <60（有用一员的替补计划生效）', av(s1.map(r=>r.mpg))<60,
    `${av(s1.map(r=>r.mpg)).toFixed(0)} 分钟`);
  ok('首季评分 ≥6.0（替补评分不吃亏到垫底）', av(s1.map(r=>r.rating))>=6.0,
    av(s1.map(r=>r.rating)).toFixed(2));
  /* 升档通道：1204.8c 把升常规先发的门槛降到 6.5（升核心仍 7.0），
     解掉「替补→低分→升不了→继续替补」的死循环。两季内必须升出替补席。 */
  ok('两季内升出替补席（≥10/12 seed 第二季已是先发或核心）',
    all.filter(a=>a[1] && a[1].role1!=='squad').length>=10,
    `${all.filter(a=>a[1] && a[1].role1!=='squad').length}/12`);
  /* 统治级赛季仍然存在，只是挪到升档之后（实测 S4~S6 20~25 球）。 */
  ok('六季内出现统治级赛季（≥18 球，5★ 统治低级别）',
    av(all.map(a=>Math.max(...a.map(r=>r.myG))))>=18,
    `峰值均值 ${av(all.map(a=>Math.max(...a.map(r=>r.myG)))).toFixed(1)} 球`);
  ok('助攻未被压成 0（六季均值 ≥0.6）',
    av(all.map(a=>av(a.map(r=>r.myA))))>=0.6,
    av(all.map(a=>av(a.map(r=>r.myA)))).toFixed(2));
}

console.log(`\n== verify-1203-5: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);