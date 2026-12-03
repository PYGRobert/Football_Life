/* 1203 训练策略对比：验证「均衡/专项不再无脑最优」
   同 seed 同画像，6 种策略各跑 4 季（17~20 岁高速期），比较 CA 成长与关键属性。
   运行：node tools/train-compare-1203.js */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);

/* strategy: 每周返回 {line,nature,days,picks} */
const COMPARE=`(function(seed,stratFnSrc){
  const strat=eval(stratFnSrc);
  newGame('对比','前锋','genius','tech','poacher','taker',seed);
  G.attr.stamina=Math.max(G.attr.stamina,12); G.fitness=fitMax(G);
  const rows=[];
  for(let season=1;season<=4&&!G.retired;season++){
    G.roleId='key';
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){
      const p=strat(r,G);
      doTraining(p.line,p.nature,p.days,p.picks||[]);
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++;
      applyWeekResult(m,p.days);
      if(G.pendingReport)G.pendingReport=null;
      G.fitness=Math.max(G.fitness,fitMax(G)*0.4);
    }
    rows.push({age:G.age,ca:calcCA(G),fin:G.attr.finishing,pace:G.attr.pace,dec:G.attr.decisions});
    const res=advanceSeason();
    if(res.retired)break;
    G.offers=[]; G.fitness=fitMax(G);
  }
  return rows;
})`;

/* 1203.5 起只剩 basic/focus 两性质（专精 intense 已删除），天数 1~5。
   这里比较的是「单线死练 vs 三线轮转」和「宽收益 vs 尖收益」的取舍。 */
const strategies={
  '单线死练·均衡':   `(r,G)=>({line:'tech',nature:'basic',days:3})`,
  '单线死练·专项':   `(r,G)=>({line:'tech',nature:'focus',days:3})`,
  '三线轮转·均衡':   `(r,G)=>({line:['tech','mind','body'][r%3],nature:'basic',days:3})`,
  '三线轮转·专项':   `(r,G)=>({line:['tech','mind','body'][r%3],nature:'focus',days:3})`,
  '轮转+忙周降天数': `(r,G)=>({line:['tech','mind','body'][r%3],nature:'focus',days:r%4===3?1:4})`,
  'U22 满天数均衡':  `(r,G)=>({line:['tech','mind','body'][r%3],nature:'basic',days:5})`,
};
const SEEDS=[20261203,777,4242];
console.log('== 4 季成长对比（17~20 岁，天才前锋，同画像多 seed 平均）==');
for(const [name,src] of Object.entries(strategies)){
  let acc=null;
  for(const seed of SEEDS){
    const rows=run(`${COMPARE}(${seed},${JSON.stringify(src)})`);
    const last=rows[rows.length-1];
    if(!acc){acc={...last};}else{for(const k in acc)acc[k]+=last[k];}
  }
  for(const k in acc)acc[k]=+(acc[k]/SEEDS.length).toFixed(1);
  console.log(name.padEnd(18),`CA ${String(acc.ca).padStart(5)}  射门 ${acc.fin}  速度 ${acc.pace}  决断 ${acc.dec}`);
}