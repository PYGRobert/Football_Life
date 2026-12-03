/* 1204.2 兴趣值系统端到端验证（临时） */
'use strict';
const fs=require('fs'),vm=require('vm');
const load=f=>fs.readFileSync('js/'+f,'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
run(`
newGame('示好','前锋','genius','tech','poacher','none',424242);
G.clubTier=1; G.clubIdx=8; G.roleId='key';
ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=17;});
G.attr.stamina=16; G.potential=300; G.fitness=fitMax(G);
G.league=createLeague(1,8,null,calcCA(G));
fixtures=genFixture(G); viewRound=0;
for(let r=0;r<38;r++){
  prepareMatchFitness();
  const fx=fixtures[viewRound];
  const m=simMatch(G,fx.opp,fx.home,'normal');
  m.round=viewRound; applyWeekResult(m,0); viewRound++;
  G.fitness=fitMax(G);
}
`);
const adv=JSON.parse(run('JSON.stringify(advanceSeason())'));
console.log('赛季评级:', run('seasonGradeScore('+JSON.stringify(adv.summary)+')').toFixed(2));
console.log('示好机会:', run('G.approachesLeft'), '记录:', run('G.approachLog.length'));
const rngBefore=run('G.rngState');
const prev=JSON.parse(run('JSON.stringify(interestBase(G,1,2,G.history[G.history.length-1]))'));
console.log('英超争冠队兴趣预览:', prev.total.toFixed(1), 'RNG不变:', run('G.rngState')===rngBefore);
for(const [t,i] of [[1,2],[1,10],[2,5]]){
  const res=JSON.parse(run('JSON.stringify(approachClub(G,'+t+','+i+'))'));
  console.log('示好 L'+t+'#'+i+':', res.ok?('兴趣'+res.interest+(res.offer?' 递报价['+res.offer.role+']':' 婉拒')):('拒绝:'+res.reason));
}
console.log('剩余机会:', run('G.approachesLeft'));
const r4=JSON.parse(run('JSON.stringify(approachClub(G,3,5))'));
console.log('第4次示好:', r4.ok?'意外成功':'正确拒绝('+r4.reason+')');
run('G.approachesLeft=3');
const dup=JSON.parse(run('JSON.stringify(approachClub(G,1,2))'));
console.log('重复示好同一家:', dup.ok?'意外成功':'正确拒绝('+dup.reason+')');
const own=JSON.parse(run('JSON.stringify(approachClub(G,1,8))'));
console.log('向母队示好:', own.ok?'意外成功':'正确拒绝('+own.reason+')');
run('G.approachesLeft=3; G.approachLog=[]');
const res=JSON.parse(run('JSON.stringify(approachClub(G,1,10))'));
if(res.offer){
  const idx=run('G.offers.findIndex(o=>o.kind==="approach")');
  run('acceptOffer('+idx+')');
  console.log('接受示好报价后: 俱乐部', run('G.clubName'), '级别', run('G.clubTier'), '定位', run('G.roleId'), '合同', run('G.contractYears'));
  console.log('转会新闻kind:', run('G.lastTransferNews?G.lastTransferNews.kind:"无"'));
}
// 存档往返
run('saveGame(1)');
const ok=run('loadGame(1)');
console.log('存档往返:', ok, 'approachesLeft:', run('G.approachesLeft'), 'approachLog:', run('G.approachLog.length'));