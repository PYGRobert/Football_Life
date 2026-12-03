/* 1203.23 全位置巅峰数据实验 v3：星级门控（世界级才放开）。
   用户定标：5★ 前锋 35+10 / 边锋与拖后 20+15 / 前腰 10+20。
   低星必须保持旧观感（3.5★ 无 S、4.5★ 少 S、均分 6.1~7.0）。
   用法：node tools/_probe-peak3.js */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
let eng=load('engine.js');
/* 助攻：星级门控 t=(stars-3)/2 */
eng=eng.replace('const base=clamp(0.17+(mean-8)*0.018,0.06,0.40);',
 'const tA=Math.pow(clamp((caStars(calcCA(G),G.clubTier)-3)/2,0,1),PEAK.gateP)*(PEAK.aW[G.fieldRoleId]!=null?PEAK.aW[G.fieldRoleId]:1);const supA=G.fieldRoleId==="poacher"?0.90+(PEAK.supPo-0.90)*tA:G.fieldRoleId==="winger"?1.10+(PEAK.supWi-1.10)*tA:G.fieldRoleId==="AM"?1.15+(PEAK.supAM-1.15)*tA:G.fieldRoleId==="insidef"?1.00+(PEAK.insidefSup-1.00)*tA:assistSupply();const base=clamp((0.17+(mean-8)*0.018)*(1+(PEAK.aBaseMul-1)*tA),0.06,0.40+(PEAK.aCapAdd)*tA);');
eng=eng.replace('return clamp(base*assistSupply()*0.80,0.02,0.50);',
 'return clamp(base*supA*(0.80+(PEAK.aMul-0.80)*tA),0.02,0.50+(PEAK.aOutAdd)*tA);');
/* big：进攻位置门控（角色权重 bW 可对 box2box/DM 的放宽打折） */
eng=eng.replace('const bigBase=bigUp?0.26:0.23, bigSlope=bigUp?0.024:0.020, bigCap=bigUp?0.60:0.52;',
 'const tB=Math.pow(clamp((caStars(calcCA(G_),tier)-3)/2,0,1),PEAK.gateP)*(PEAK.bW[G_.fieldRoleId]!=null?PEAK.bW[G_.fieldRoleId]:1);const bigBase=bigUp?0.26+(PEAK.bigBase-0.26)*tB:0.23, bigSlope=bigUp?0.024+(PEAK.bigSlope-0.024)*tB:0.020, bigCap=bigUp?0.60+(PEAK.bigCap-0.60)*tB:0.52;');
/* conv：门控 + AM 角色终结 */
eng=eng.replace('return clamp((0.20+(mean-lmConv)*0.050)*finMul,0.04,0.62);',
 'const tC=Math.pow(clamp((caStars(calcCA(G),G.clubTier)-3)/2,0,1),PEAK.gateP);return clamp((0.20+(mean-lmConv)*(0.050+(PEAK.convSlope-0.050)*tC))*finMul*(1+(PEAK.amFin-1)*tC*(G.fieldRoleId==="AM"?1:0)),0.04,0.62+(PEAK.convCap-0.62)*tC);');
/* 份额 */
eng=eng.replace('const cap=PERS_SHARE_MAX+(PERS_SHARE_STAR-PERS_SHARE_MAX)*t;',
 'const cap=PERS_SHARE_MAX+(PERS_SHARE_STAR+(PEAK.persStar-PERS_SHARE_STAR)*Math.pow(t,PEAK.persPers||1)-PERS_SHARE_MAX)*t;');
/* succ big 斜率门控 */
eng=eng.replace('const slope=isBig?0.058:0.055;',
 'const tS=Math.pow(clamp((caStars(calcCA(G),G.clubTier)-3)/2,0,1),PEAK.gateP);const slope=isBig?0.058+(PEAK.succBig-0.058)*tS:0.055;');
eng=eng.replace('const succ=Math.max(0.07,Math.min(0.96,0.50+(ab-lm)*0.058));',
 'const tS2=Math.pow(clamp((caStars(calcCA(gg),tier)-3)/2,0,1),PEAK.gateP);const succ=Math.max(0.07,Math.min(0.96,0.50+(ab-lm)*(0.058+(PEAK.succBig-0.058)*tS2)));');
/* winger 射门权重门控 */
eng=eng.replace('insidef:{dribble:1.8,shot:1.5}',
 'insidef:{dribble:1.8,shot:1.5+(PEAK.insidefShot-1.5)*Math.pow(clamp((caStars(calcCA(G_),tier)-3)/2,0,1),PEAK.gateP)}');
eng=eng.replace('winger:{dribble:1.6,shot:0.8,keypass:2.0,cross:1.8,pass:1.3}',
 'winger:{dribble:1.6,shot:0.8+(PEAK.wingerShot-0.8)*Math.pow(clamp((caStars(calcCA(G_),tier)-3)/2,0,1),PEAK.gateP),keypass:2.0,cross:1.8,pass:1.3}');
/* 角色助攻供给表保持原值（门控在 assistConvProb 内做） */
/* 满额随星级放宽（仅中场三角色：5★ 世界级产出期望更高，S 可达但不廉价） */
eng=eng.replace('const tgt=gradeTargetOf(s).impact;',
 'const tgt=gradeTargetOf(s).impact*(["AM","box2box","DM"].indexOf(s.role)>=0?(1+(PEAK.gradeStar-1)*Math.pow(clamp(((s.stars||4)-3)/2,0,1),3)):1);');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
ctx.PEAK={aBaseMul:1,aCapAdd:0,aMul:0.80,aOutAdd:0,bigBase:0.26,bigSlope:0.024,bigCap:0.60,convSlope:0.050,convCap:0.62,persStar:0.62,succBig:0.058,wingerShot:0.8,insidefShot:1.5,insidefSup:1.00,amFin:1,supPo:0.90,supWi:1.10,supAM:1.15,gateP:1,aW:{},bW:{},gradeStar:1};
vm.runInContext(['leagues.js','data.js','league.js','cups.js'].map(load).join('\n')+'\n'+eng,ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
let SEASON=fs.readFileSync(path.join(ROOT,'tools/_probe-mid.js'),'utf8').match(/const SEASON=`([\s\S]*?)`;/)[1];
SEASON=SEASON.replace('cs:m.cleanSheet?1:0,','cs:m.cleanSheet?1:0,gf:m.score[0],');
SEASON=SEASON.replace('const summary={apps','const summary={stars:caStars(realCA,1),apps');
vm.runInContext('const SEASON='+SEASON,ctx);
const DEF={aBaseMul:1,aCapAdd:0,aMul:0.80,aOutAdd:0,bigBase:0.26,bigSlope:0.024,bigCap:0.60,convSlope:0.050,convCap:0.62,persStar:0.62,succBig:0.058,wingerShot:0.8,insidefShot:1.5,amFin:1,supPo:0.90,supWi:1.10,supAM:1.15,gateP:1};
const POS=[['前锋','poacher'],['前锋','target'],['边锋','insidef'],['边锋','winger'],['中场','AM'],['中场','box2box'],['中场','DM'],['边后卫','wingback'],['边后卫','fullback'],['后卫','stopper'],['后卫','ballplaying']];
function bench(label,cfg,stars,roles){
  run('var PEAK='+JSON.stringify(Object.assign({},DEF,cfg))+';');
  const out=[];const avgs=[];
  for(const [pos,role] of (roles||POS)){
    let gf=0,g=0,a=0,fin=0,n=0,lt5=0;const scores=[];
    for(let i=0;i<8;i++){
      const r=JSON.parse(run(`SEASON('${pos}','${role}',${stars},${20000+i*131})`));
      scores.push(r.score);
      r.rows.forEach(x=>{gf+=x.gf;g+=x.goals;a+=x.assists;fin+=x.fin;n++;if(x.fin<5.0)lt5++;});
    }
    avgs.push(fin/n);
    out.push(`${role.padEnd(11)} ${(g/8).toFixed(1).padStart(5)}+${(a/8).toFixed(1).padStart(4)} 分${(fin/n).toFixed(2)} 占${gf?(g/gf*100).toFixed(0):'-'}% <5:${(lt5/n*100).toFixed(1)}% S${scores.filter(s=>s>=0.82).length} A+${scores.filter(s=>s>=0.64).length}`);
  }
  console.log(`\n== ${label} [${stars}★] 极差${(Math.max(...avgs)-Math.min(...avgs)).toFixed(3)} ==\n  `+out.join('\n  '));
}
const F={aBaseMul:1.3,aCapAdd:0.15,aMul:1.5,aOutAdd:0.20,bigBase:0.32,bigSlope:0.030,bigCap:0.72,convSlope:0.080,convCap:0.95,persStar:0.85,succBig:0.075,wingerShot:1.6,amFin:1.9,supPo:1.35,supWi:0.85,supAM:0.90,aW:{},bW:{},gradeStar:1};
const which=process.argv[2]||'all';
const GP=parseFloat(process.argv[3]||'1');F.gateP=GP;
if(process.argv[4]){const kv=process.argv[4].split(',');kv.forEach(p=>{const [k,v]=p.split('=');if(k==='aW'||k==='bW'){F[k]={};v.split('|').forEach(q=>{const [r,w]=q.split(':');F[k][r]=parseFloat(w);});}else F[k]=parseFloat(v);});}
if(which==='all'||which==='5') bench('F 星级门控',F,5);
if(which==='all'||which==='low'){ bench('F 星级门控',F,3.5); bench('F 星级门控',F,4.5); }
if(which==='fw'){
  run('var PEAK='+JSON.stringify(Object.assign({},DEF,F))+';');
  let g=0,n=0;
  for(let i=0;i<24;i++){
    const r=JSON.parse(run(`SEASON('前锋','poacher',4.5,${16000+i*131})`));
    r.rows.forEach(x=>{g+=x.goals;n++;});
  }
  console.log('poacher 4.5★ (mid seed): '+(g/n).toFixed(3)+' 球/场, '+(g/24).toFixed(1)+' 球/季');
}
if(which==='mid'){
  /* mid-balance 同口径：24 seed，16000+i*131 */
  run('var PEAK='+JSON.stringify(Object.assign({},DEF,F))+';');
  for(const role of ['AM','box2box','DM']){
    for(const st of [4.5,5]){
      let g=0,a=0,fin=0,n=0,s=0,ap=0;
      for(let i=0;i<24;i++){
        const r=JSON.parse(run(`SEASON('中场','${role}',${st},${16000+i*131})`));
        if(r.score>=0.82)s++; if(r.score>=0.64)ap++;
        r.rows.forEach(x=>{g+=x.goals;a+=x.assists;fin+=x.fin;n++;});
      }
      console.log(`${role} ${st}★: ${(g/24).toFixed(1)}+${(a/24).toFixed(1)} 分${(fin/n).toFixed(3)} S${s}/24 A+${ap}/24`);
    }
  }
}
