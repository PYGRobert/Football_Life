/* 1203.23 落盘后微调探针：直接改生产源码常量做实验（不再注入 PEAK）。
   用法：node tools/_probe-peak4.js <mode> ["k=v,..."]
   mode: fw(poacher 4.5 mid-seed) | mid(中场24seed) | low(3.5/4.5全位置) | 5(全位置) */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
let eng=load('engine.js');
const kv={};
if(process.argv[3])process.argv[3].split(',').forEach(p=>{const [k,v]=p.split('=');kv[k]=v;});
function rep(a,b){if(!eng.includes(a))throw new Error('MISS: '+a.slice(0,50));eng=eng.replace(a,b);}
if(kv.gateP)rep('return t*t*t;','return Math.pow(t,'+kv.gateP+');');
if(kv.aWbox)rep('const PEAK_ASSIST_W={box2box:0.12,','const PEAK_ASSIST_W={box2box:'+kv.aWbox+',');
if(kv.bWbox)rep('const PEAK_BIG_W={box2box:0.4,','const PEAK_BIG_W={box2box:'+kv.bWbox+',');
if(kv.gradeStar)rep('(1+0.5*tG*tG*tG)','(1+'+kv.gradeStar+'*tG*tG*tG)');
if(kv.persStar)rep('const PERS_SHARE_STAR = 0.85;','const PERS_SHARE_STAR = '+kv.persStar+';');
if(kv.bigBase)rep('bigUp?0.26+0.06*tB','bigUp?0.26+'+kv.bigBase+'*tB');
if(kv.convSlope)rep('(0.050+0.030*tC)','(0.050+'+kv.convSlope+'*tC)');
if(kv.succBig)rep('0.058+0.017*starGate()','0.058+'+kv.succBig+'*starGate()');
if(kv.amFin)rep("(1+0.9*tC)","(1+"+kv.amFin+"*tC)");
if(kv.aMul)rep('(0.80+0.80*tA)','(0.80+'+kv.aMul+'*tA)');
if(kv.supPo)rep('0.90+1.10*tA','0.90+'+kv.supPo+'*tA');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js'].map(load).join('\n')+'\n'+eng,ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
let SEASON=fs.readFileSync(path.join(ROOT,'tools/_probe-mid.js'),'utf8').match(/const SEASON=`([\s\S]*?)`;/)[1];
SEASON=SEASON.replace('cs:m.cleanSheet?1:0,','cs:m.cleanSheet?1:0,gf:m.score[0],');
SEASON=SEASON.replace('const summary={apps','const summary={stars:caStars(realCA,1),apps');
vm.runInContext('const SEASON='+SEASON,ctx);
const avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
const mode=process.argv[2]||'5';
const POS=[['前锋','poacher'],['前锋','target'],['边锋','insidef'],['边锋','winger'],['中场','AM'],['中场','box2box'],['中场','DM'],['边后卫','wingback'],['边后卫','fullback'],['后卫','stopper'],['后卫','ballplaying']];
if(mode==='fw'){
  let g=0,n=0;
  for(let i=0;i<24;i++){const r=JSON.parse(run(`SEASON('前锋','poacher',4.5,${16000+i*131})`));r.rows.forEach(x=>{g+=x.goals;n++;});}
  console.log('poacher 4.5★ mid-seed: '+(g/n).toFixed(3)+' 球/场 '+(g/24).toFixed(1)+' 球/季');
}
if(mode==='mid'){
  for(const role of ['AM','box2box','DM'])for(const st of [4.5,5]){
    let g=0,a=0,fin=0,n=0,s=0,imp=0;
    for(let i=0;i<24;i++){const r=JSON.parse(run(`SEASON('中场','${role}',${st},${16000+i*131})`));imp+=r.summary.impact;if(r.score>=0.82)s++;r.rows.forEach(x=>{g+=x.goals;a+=x.assists;fin+=x.fin;n++;});}
    console.log(`${role} ${st}★: ${(g/24).toFixed(1)}+${(a/24).toFixed(1)} 分${(fin/n).toFixed(3)} imp${(imp/24).toFixed(1)} S${s}/24`);
  }
}
if(mode==='5'||mode==='low'){
  const sts=mode==='5'?[5]:[3.5,4.5];
  for(const st of sts){
    const avgs=[];
    for(const [pos,role] of POS){
      let g=0,a=0,fin=0,n=0,gf=0,s=0,lt5=0;
      for(let i=0;i<8;i++){const r=JSON.parse(run(`SEASON('${pos}','${role}',${st},${20000+i*131})`));if(r.score>=0.82)s++;r.rows.forEach(x=>{g+=x.goals;a+=x.assists;fin+=x.fin;gf+=x.gf;n++;if(x.fin<5)lt5++;});}
      avgs.push(fin/n);
      console.log(`${st}★ ${role.padEnd(11)} ${(g/8).toFixed(1).padStart(5)}+${(a/8).toFixed(1).padStart(4)} 分${(fin/n).toFixed(2)} 占${gf?(g/gf*100).toFixed(0):'-'}% <5:${(lt5/n*100).toFixed(1)}% S${s}`);
    }
    console.log(`  极差 ${(Math.max(...avgs)-Math.min(...avgs)).toFixed(3)}`);
  }
}
