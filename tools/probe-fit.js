const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','engine.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
console.log(vm.runInContext(`(function(){
  newGame('探测','前锋','hometown','none','poacher','none',999);
  G.attr.stamina=17;
  const rows=[];
  [100,80,60,50,40,30,20,10].forEach(pct=>{
    G.fitness=Math.round(fitMax(G)*pct/100);
    const r={start:pct};
    ['full','balance','rest'].forEach(fit=>{
      const d=simTrainDays(normalizeSimPlan({fit}),'tech');
      r[fit]=d+'d/'+weekFitnessPreview(findTrainModule('tech','basic'),d).afterPct+'%';
    });
    rows.push(r);
  });
  const nat={};
  ['basic','focus','intense'].forEach(n=>{
    G.fitness=fitMax(G);
    const pv=weekFitnessPreview(findTrainModule('tech',n),1);
    nat[n]={cost:findTrainModule('tech',n).cost,netPerDay:pv.netPerDay};
  });
  return JSON.stringify({rows,nat,REC_TRAIN:FIT_RECOVER_TRAIN,REC_REST:FIT_RECOVER_REST,COST_MUL:TRAIN_COST_MUL,EXTRA:FIT_TRAIN_DAY_EXTRA},null,1);
})()`,ctx));